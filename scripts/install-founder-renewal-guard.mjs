// Standalone, pinned, module-only update. Financial records and environment files are never written.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseEnv } from 'node:util'

process.umask(0o077)
const flags = new Map()
for (let i = 2; i < process.argv.length; i += 2) {
  if (!['--checkout', '--backup-root'].includes(process.argv[i]) || !process.argv[i + 1]) throw Error('INVALID_ARGUMENTS')
  flags.set(process.argv[i], process.argv[i + 1])
}
const checkout = path.resolve(flags.get('--checkout') || '/var/www/legalcareerist')
const backupRoot = path.resolve(flags.get('--backup-root') || '/root/legalcareerist-bot-backups')
const release = '0ea5661a7f376472ffe356c4d07f07c73e2e64c0'
const originalHash = '5bf126acf9ff2abfaff7d50ce248e0ca6dcc46accf6510f42fa350ccbe71ce02'
const previousGuardHash = '9bbd7190ba5d930729d3253d8afad0362e49b5f4e6e88cdb5cd0e1b8e13c1655'
const installedHash = 'e69402041a86491cffb739870d7cb6d275b671da2a1bbf55f73ba971f97857c7'
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const readHash = file => sha(fs.readFileSync(file))
const ensure = (condition, code) => { if (!condition) throw Error(code) }
const plain = file => fs.existsSync(file) && fs.lstatSync(file).isFile() && path.resolve(file) === fs.realpathSync(file)
const inside = (root, file) => file === root || file.startsWith(root + path.sep)
const run = (program, args, extra = {}) => execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000, ...extra })
const atomicWrite = (file, bytes, mode) => {
  const temp = file + '.renewal-' + crypto.randomBytes(5).toString('hex')
  try {
    const fd = fs.openSync(temp, 'wx', mode)
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
    fs.renameSync(temp, file)
  } finally { fs.rmSync(temp, { force: true }) }
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
let phase = 'preflight', stopped = false, written = false, backup, app, moduleFile, previous, previousMode, port
const health = async () => {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500), redirect: 'error' })
    return response.ok && (await response.json()).ok === true
  } catch { return false }
}
const waitHealthy = async () => {
  const until = Date.now() + 20000
  do { if (await health()) return; await delay(300) } while (Date.now() < until)
  throw Error('API_HEALTH_NOT_CONFIRMED')
}
try {
  const payload = run('git', ['-C', checkout, 'show', `${release}:server/lib/residentDelivery.js`])
  ensure(sha(payload) === installedHash, 'RELEASE_HASH_MISMATCH')
  const processes = JSON.parse(run('pm2', ['jlist']))
  const candidates = processes.filter(candidate => candidate.name === 'legalcareerist-api')
  ensure(candidates.length === 1, 'UNIQUE_API_PROCESS_REQUIRED')
  app = candidates[0]
  const state = app.pm2_env
  ensure(state?.status === 'online' && state.exec_mode === 'fork_mode' && plain(state.pm_exec_path), 'RUNNING_FORK_API_REQUIRED')
  const runtime = path.dirname(state.pm_exec_path), indexHash = readHash(state.pm_exec_path)
  ensure(!processes.some(other => other !== app && other.pm2_env?.status === 'online' && other.pm2_env.pm_exec_path && path.dirname(other.pm2_env.pm_exec_path) === runtime), 'SHARED_RUNTIME_REQUIRES_REVIEW')
  ensure(fs.readFileSync(state.pm_exec_path, 'utf8').includes("from './lib/residentDelivery.js'"), 'EXPECTED_MODULE_IMPORT_REQUIRED')
  moduleFile = path.join(runtime, 'lib/residentDelivery.js')
  ensure(plain(moduleFile), 'PLAIN_DELIVERY_MODULE_REQUIRED')
  previous = fs.readFileSync(moduleFile); previousMode = fs.statSync(moduleFile).mode & 0o777
  ensure([originalHash, previousGuardHash, installedHash].includes(sha(previous)), 'UNRECOGNIZED_DELIVERY_MODULE')

  // Resolve Node --env-file arguments without shell evaluation or printing credentials.
  const words = value => String(value || '').match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map(word => word.replace(/^['"]|['"]$/g, '')) || []
  const args = Array.isArray(state.node_args) ? state.node_args : words(state.node_args), envFiles = []
  for (let i = 0; i < args.length; i++) {
    if (/^--env-file(?:-if-exists)?=/.test(args[i])) envFiles.push(path.resolve(state.pm_cwd || runtime, args[i].slice(args[i].indexOf('=') + 1)))
    else if (/^--env-file(?:-if-exists)?$/.test(args[i]) && args[i + 1]) envFiles.push(path.resolve(state.pm_cwd || runtime, args[++i]))
  }
  if (!envFiles.length && fs.existsSync(path.join(runtime, '.env'))) envFiles.push(path.join(runtime, '.env'))
  const envHashes = new Map(), fileEnv = {}
  for (const file of envFiles) {
    ensure(plain(file), 'ENV_FILE_UNREADABLE')
    envHashes.set(file, readHash(file)); Object.assign(fileEnv, parseEnv(fs.readFileSync(file, 'utf8')))
  }
  port = Number(state.PORT ?? state.env?.PORT ?? fileEnv.PORT ?? 3001)
  ensure(Number.isInteger(port) && port >= 1024 && port <= 65535, 'INVALID_API_PORT')
  ensure(await health(), 'API_UNHEALTHY_BEFORE_UPDATE')
  if (sha(previous) === installedHash) {
    console.log('FOUNDER_RENEWAL_GUARD_ALREADY_INSTALLED: API healthy; no restart required')
  } else {
    ensure(!inside(runtime, backupRoot) && !inside(checkout, backupRoot), 'PRIVATE_BACKUP_LOCATION_REQUIRED')
    fs.mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
    ensure(!fs.lstatSync(backupRoot).isSymbolicLink(), 'PLAIN_BACKUP_DIRECTORY_REQUIRED')
    backup = fs.mkdtempSync(path.join(backupRoot, 'founder-renewal-20261201-'))
    fs.chmodSync(backup, 0o700)
    fs.writeFileSync(path.join(backup, 'residentDelivery.js.before'), previous, { mode: 0o600 })
    fs.writeFileSync(path.join(backup, 'state.json'), JSON.stringify({ release, runtime, before: sha(previous), after: installedHash, at: new Date().toISOString() }, null, 2), { mode: 0o600 })
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'renewal-syntax-'))
    try {
      const staged = path.join(temporary, 'residentDelivery.mjs')
      fs.writeFileSync(staged, payload, { mode: 0o600 }); run(process.execPath, ['--check', staged])
    } finally { fs.rmSync(temporary, { recursive: true, force: true }) }
    phase = 'stop'; stopped = true; run('pm2', ['stop', app.name])
    ensure(readHash(moduleFile) === sha(previous) && readHash(state.pm_exec_path) === indexHash, 'CODE_CHANGED_DURING_UPDATE')
    for (const [file, hash] of envHashes) ensure(readHash(file) === hash, 'ENV_CHANGED_DURING_UPDATE')
    phase = 'write'; atomicWrite(moduleFile, payload, previousMode); written = true
    phase = 'restart'; run('pm2', ['restart', app.name]); await waitHealthy()
    ensure(readHash(moduleFile) === installedHash && readHash(state.pm_exec_path) === indexHash, 'INSTALLED_CODE_NOT_CONFIRMED')
    for (const [file, hash] of envHashes) ensure(readHash(file) === hash, 'ENV_CHANGED_DURING_UPDATE')
    stopped = false
    console.log('FOUNDER_RENEWAL_GUARD_INSTALLED: verified module; API healthy')
    console.log('CODE_BACKUP: ' + backup)
  }
} catch (error) {
  let recovered = null
  if (stopped && app) {
    try {
      if (written) {
        ensure(readHash(moduleFile) === installedHash, 'CONCURRENT_CODE_CHANGE_REQUIRES_REVIEW')
        atomicWrite(moduleFile, previous, previousMode)
      }
      run('pm2', ['restart', app.name]); await waitHealthy(); recovered = true
    } catch { recovered = false }
  }
  const code = /^[A-Z_]+$/.test(error.message) ? error.message : 'COMMAND_OR_FILE_CHECK_FAILED'
  console.error(`FOUNDER_RENEWAL_GUARD_NOT_INSTALLED: phase=${phase}; reason=${code}; priorServiceRecovered=${recovered}`)
  if (backup) console.error('CODE_BACKUP: ' + backup)
  process.exitCode = 1
}
