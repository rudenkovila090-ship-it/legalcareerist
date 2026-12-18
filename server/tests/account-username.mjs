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
  assert.equal(users.changeUsername(provisioned.account.id, 'Cabinet-Strong-2026!', 'alina_cabinet').account.username, 'alina_cabinet')
  assert.equal(users.verifyLogin('resident_alina_01', 'Cabinet-Strong-2026!', now).error, 'bad_credentials')
  assert.equal(users.verifyLogin('alina_cabinet', 'Cabinet-Strong-2026!', now).account.id, provisioned.account.id)
  const temporary = users.issueTemporaryPassword(provisioned.account.id, now + 120000)
  assert.ok(temporary.password)
  assert.equal(users.verifyLogin('alina_cabinet', temporary.password, now + 120000).account.id, provisioned.account.id)

  const raw = fs.readFileSync(path.join(root, 'server/data/accounts.json'), 'utf8')
  assert.ok(!raw.includes('Cabinet-Strong-2026!'))
  assert.equal(users.provisionAccount({ username: 'bad login', password: 'Cabinet-Strong-2026!', name: 'Bad', now }).error, 'bad_username')
  assert.equal(users.provisionAccount({ username: 'alina_cabinet', password: 'Cabinet-Strong-2026!', name: 'Duplicate', now }).error, 'username_taken')

  const legacy = users.startRegistration({ email: 'legacy@example.invalid', name: 'Legacy', consentAt: now }, now)
  users.consumeToken(legacy.token, 'Legacy-Strong-2026!', now)
  assert.equal(users.verifyLogin('legacy@example.invalid', 'Legacy-Strong-2026!', now).error, 'bad_credentials')
  assert.equal(users.isActive(users.findByEmail('legacy@example.invalid')), false)
  console.log('PASS generated username login, secure hash, username/password rotation and disabled legacy email login')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
