import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'account-username-'))
fs.mkdirSync(path.join(root, 'server/data'), { recursive: true })
fs.cpSync(path.join(repo, 'server/lib'), path.join(root, 'server/lib'), { recursive: true })

try {
  const users = await import(pathToFileURL(path.join(root, 'server/lib/accountUsers.js')))
  const now = Date.now()
  const provisioned = users.provisionAccount({
    username: 'resident_alina_01',
    password: 'Cabinet-Strong-2026!',
    name: 'Алина',
    tgUserId: '900000001',
    role: 'resident',
    now,
  })
  assert.ok(provisioned.account)
  assert.equal(provisioned.account.email, '')
  assert.equal(users.verifyLogin('resident_alina_01', 'Cabinet-Strong-2026!', now).account.id, provisioned.account.id)
  assert.equal(users.verifyLogin('resident_alina_01', 'wrong-password', now).error, 'bad_credentials')
  assert.equal(users.contextOf(provisioned.account).username, 'resident_alina_01')

  const raw = fs.readFileSync(path.join(root, 'server/data/accounts.json'), 'utf8')
  assert.ok(!raw.includes('Cabinet-Strong-2026!'))
  assert.equal(users.provisionAccount({ username: 'bad login', password: 'Cabinet-Strong-2026!', name: 'Bad', now }).error, 'bad_username')
  assert.equal(users.provisionAccount({ username: 'resident_alina_01', password: 'Cabinet-Strong-2026!', name: 'Duplicate', now }).error, 'username_taken')

  const legacy = users.startRegistration({ email: 'legacy@example.invalid', name: 'Legacy', consentAt: now }, now)
  users.consumeToken(legacy.token, 'Legacy-Strong-2026!', now)
  assert.ok(users.verifyLogin('legacy@example.invalid', 'Legacy-Strong-2026!', now).account)
  console.log('PASS generated non-email username login, optional email, secure hash, uniqueness and legacy email login')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
