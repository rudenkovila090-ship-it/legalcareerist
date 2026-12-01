import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'renewal-install-test-'))
const before = execFileSync('git', ['show', 'cdce3d3^:server/lib/residentDelivery.js'], { cwd: repo })
const after = fs.readFileSync(path.join(repo, 'server/lib/residentDelivery.js'))
const write = (file, bytes) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes) }
async function scenario(kind) {
  const dir = path.join(root, kind), runtime = path.join(dir, 'runtime'), bin = path.join(dir, 'bin'), moduleFile = path.join(runtime, 'lib/residentDelivery.js')
  const envFile = path.join(runtime, '.env'), dataFile = path.join(runtime, 'data/pending-joins.json'), commands = path.join(dir, 'calls.jsonl')
  write(path.join(runtime, 'index.js'), "import { createRenewalDelivery } from './lib/residentDelivery.js'\n")
  write(moduleFile, kind === 'unknown' ? '// owner change: do not overwrite\n' : kind === 'previous-guard' ? execFileSync('git', ['show', 'cdce3d3:server/lib/residentDelivery.js'], { cwd: repo }) : before)
  const initialCode = fs.readFileSync(moduleFile)
  write(envFile, 'PORT=3031\nSMTP_PASS=PRIVATE_TEST_MAIL_PASSWORD\nPRODAMUS_SECRET_KEY=PRIVATE_TEST_PAYMENT_KEY\n')
  const envBefore = fs.readFileSync(envFile)
  write(dataFile, JSON.stringify({ private: { tgUserId: '900000011', lifetime: true, paid: true, payments: [] } }))
  const dataBefore = fs.readFileSync(dataFile)
  const server = http.createServer((_req, res) => {
    const updated = fs.readFileSync(moduleFile).equals(after)
    res.writeHead(kind === 'unhealthy-before' || (kind === 'health-failure' && updated) ? 503 : 200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const app = [{ name: 'legalcareerist-api', pm2_env: { pm_exec_path: path.join(runtime, 'index.js'), pm_cwd: runtime, exec_mode: 'fork_mode', status: 'online', PORT: port } }]
  if (kind === 'shared-runtime') app.push({ ...app[0], name: 'another-api-worker' })
  const stub = `#!/usr/bin/env node
const fs=require('node:fs');const args=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(commands)},JSON.stringify(args)+'\\n');
if(args[0]==='jlist'){process.stdout.write(${JSON.stringify(JSON.stringify(app))});process.exit(0)}
if(!['stop','restart'].includes(args[0])||args[1]!=='legalcareerist-api')process.exit(2);
if(args[0]==='stop'&&${JSON.stringify(kind)}==='env-change')fs.appendFileSync(${JSON.stringify(envFile)},'OWNER_CHANGED=keep-this-change\\n');
if(args[0]==='stop'&&${JSON.stringify(kind)}==='code-change')fs.appendFileSync(${JSON.stringify(moduleFile)},'\\n// simultaneous operator edit\\n');
if(args[0]==='restart'&&${JSON.stringify(kind)}==='restart-failure'&&!fs.existsSync(${JSON.stringify(path.join(dir, 'failed-once'))})){fs.writeFileSync(${JSON.stringify(path.join(dir, 'failed-once'))},'1');process.exit(1)}
if(args[0]==='restart'&&['success','previous-guard','health-failure','restart-failure'].includes(${JSON.stringify(kind)}))fs.writeFileSync(${JSON.stringify(dataFile)},JSON.stringify({newPayment:{amount:690,order:'NEW_PAYMENT_DURING_RESTART'}}));
`
  write(path.join(bin, 'pm2'), stub); fs.chmodSync(path.join(bin, 'pm2'), 0o700)
  const launch = () => new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(repo, 'scripts/install-founder-renewal-guard.mjs'), '--checkout', repo, '--backup-root', path.join(dir, 'backups')], { env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH } })
    let output = ''; child.stdout.on('data', data => output += data); child.stderr.on('data', data => output += data)
    child.on('close', code => resolve({ code, output }))
  })
  try {
    let result = await launch()
    for (const secret of ['PRIVATE_TEST_MAIL_PASSWORD','PRIVATE_TEST_PAYMENT_KEY','900000011']) assert.equal(result.output.includes(secret), false)
    if (['success','previous-guard'].includes(kind)) {
      assert.equal(result.code, 0, result.output); assert.ok(result.output.includes('FOUNDER_RENEWAL_GUARD_INSTALLED'))
      assert.deepEqual(fs.readFileSync(moduleFile), after)
      const earlier = fs.readFileSync(commands, 'utf8'); result = await launch()
      assert.equal(result.code, 0, result.output); assert.ok(result.output.includes('ALREADY_INSTALLED'))
      assert.ok(!fs.readFileSync(commands, 'utf8').slice(earlier.length).includes('restart'))
      const backups = fs.readdirSync(path.join(dir, 'backups')); assert.equal(backups.length, 1)
      const backup = path.join(dir, 'backups', backups[0]); assert.equal(fs.statSync(backup).mode & 0o777, 0o700)
      assert.deepEqual(fs.readFileSync(path.join(backup, 'residentDelivery.js.before')), initialCode)
    } else {
      assert.equal(result.code, 1, result.output); assert.ok(result.output.includes('FOUNDER_RENEWAL_GUARD_NOT_INSTALLED'))
      if (kind === 'code-change') assert.equal(fs.readFileSync(moduleFile, 'utf8'), before.toString()+'\n// simultaneous operator edit\n')
      else assert.deepEqual(fs.readFileSync(moduleFile), initialCode)
      if (['unknown','unhealthy-before','shared-runtime'].includes(kind)) assert.ok(!fs.readFileSync(commands, 'utf8').includes('["stop"'))
      if (['restart-failure','health-failure'].includes(kind)) assert.ok(result.output.includes('priorServiceRecovered=true'), result.output)
    }
    if (['success','previous-guard','restart-failure','health-failure'].includes(kind)) assert.equal(JSON.parse(fs.readFileSync(dataFile)).newPayment.order, 'NEW_PAYMENT_DURING_RESTART')
    else assert.deepEqual(fs.readFileSync(dataFile), dataBefore)
    if (kind === 'env-change') assert.equal(fs.readFileSync(envFile, 'utf8'), envBefore.toString()+'OWNER_CHANGED=keep-this-change\n')
    else assert.deepEqual(fs.readFileSync(envFile), envBefore)
    console.log('PASS renewal installer '+kind+': guarded module, preserved environment/payments and no external calls')
  } finally { await new Promise(resolve => server.close(resolve)) }
}
try {
  for (const kind of (process.argv.length > 2 ? process.argv.slice(2) : ['success','previous-guard','unknown','restart-failure','health-failure','unhealthy-before','env-change','code-change','shared-runtime'])) await scenario(kind)
} finally { fs.rmSync(root, { recursive: true, force: true }) }
