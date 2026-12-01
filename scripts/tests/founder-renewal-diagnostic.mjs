import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'founder-audit-test-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))
const repo = fileURLToPath(new URL('../../', import.meta.url)), runtime = path.join(root, 'actual-api'), data = path.join(runtime, 'data'), bin = path.join(root, 'bin')
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(path.join(runtime, 'lib')); fs.mkdirSync(bin)
fs.writeFileSync(path.join(bin, 'pm2'), '#!/bin/sh\nprintf \'%s\\n\' \'[{"name":"legalcareerist-api","pm2_env":{"pm_exec_path":' + JSON.stringify(path.join(runtime, 'index.js')) + ',"status":"online"}}]\'\n', { mode: 0o700 })
fs.writeFileSync(path.join(runtime, '.env'), 'ACCOUNT_TG_ID=900000011\nACCOUNT_EMAIL=owner@example.invalid\nPRODAMUS_SECRET_KEY=never-print-provider-key\nSMTP_PASS=never-print-mail-password\n')
fs.writeFileSync(path.join(runtime, 'lib/residentDelivery.js'), 'export function createRenewalDelivery() {}')
const at = Date.parse('2026-11-28T23:06:24+03:00'), token = 'never-print-private-token', order = 'never-print-private-order', profile = 'never-print-private-profile'
fs.writeFileSync(path.join(data, 'bot-users.json'), JSON.stringify({ '900000011': { id: '900000011', username: 'rudenkovrd' } }))
fs.writeFileSync(path.join(data, 'pending-joins.json'), JSON.stringify({
 [token]: { lifetime: true, paid: true, tgUserId: '900000011', email: 'owner@example.invalid', prodamusProfileId: profile, payments: [{ kind: 'renewal', amount: 1770, at, orderKey: order }], renewalNotices: [{ id: order, amount: 1770, paidAt: at }] },
 unrelated: { tgUserId: '900000012', email: 'never-print-other-resident@example.invalid', payments: [{ amount: 99999 }] },
}))
fs.writeFileSync(path.join(data, 'prodamus-webhooks.jsonl'), JSON.stringify({ receivedAt: at + 500, verified: true, body: { payment_status: 'success', order_id: order, sum: '1770', date: new Date(at).toISOString(), subscription: { profile_id: profile, payment_num: '2' } } }) + '\n')
const files = ['.env','lib/residentDelivery.js','data/bot-users.json','data/pending-joins.json','data/prodamus-webhooks.jsonl']
const before = files.map(name => fs.readFileSync(path.join(runtime, name)))
const command = () => execFileSync(process.execPath, [path.join(repo, 'scripts/diagnose-founder-renewal.mjs'), '--site', path.join(root, 'irrelevant-checkout')], { encoding: 'utf8', env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH }, stdio: ['ignore','pipe','pipe'] })
test('diagnostic finds the actual PM2 runtime and distinguishes a signed local event from proof of a charge', () => {
 const output = command(), report = JSON.parse(output.slice(output.indexOf('{')))
 assert.equal(report.readOnly, true); assert.equal(report.moneyMovementVerified, false)
 assert.equal(report.process.runtime, runtime); assert.equal(report.target.lifetimeCardFound, true); assert.equal(report.target.cards, 1)
 assert.equal(report.cards[0].reportedIncidentPayments.length, 1)
 assert.equal(report.cards[0].reportedIncidentPayments[0].matchingSignedEvents, 1)
 assert.equal(report.journal.events.length, 1); assert.equal(report.code.renewalGuardInstalled, false)
})
test('diagnostic does not expose credentials, full access/order/profile identifiers or unrelated residents', () => {
 const output = command()
 for (const secret of ['never-print-provider-key','never-print-mail-password',token,order,profile,'never-print-other-resident@example.invalid']) assert.equal(output.includes(secret), false, secret)
})
test('diagnostic leaves code, environment and every examined record byte-for-byte intact', () => {
 command()
 files.forEach((name,index) => assert.deepEqual(fs.readFileSync(path.join(runtime,name)), before[index], name))
})
