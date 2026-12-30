import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createScheduledRenewalLink, identifyRenewalRecipient, validRenewalDispatchAuth } from '../lib/scheduledRenewalLink.js'

const sha = value => createHash('sha256').update(value).digest('hex')
const telegram = '900123456', profile = '900555', phone = '79000000123'
const key = 'a'.repeat(64)
const at = Date.parse('2026-12-30T21:00:00+03:00'), period = at - 3 * 86400_000
const paidAt = period - 30 * 86400_000
const job = { at, period, recipient: sha(telegram + ':' + profile + ':' + phone), authorizer: sha(key), amount: 500, planId: '2611880' }
const card = { token: 'card', tgUserId: telegram, prodamusProfileId: profile, phone, paid: true, status: 'cancelled',
  lastPaidAt: paidAt, nextPaymentAt: period,
  payments: [{ at: paidAt, subscriptionId: job.planId, amount: 500 }],
  billingProvider: { verified: true, inactive: true, period, planId: job.planId, observedAt: period + 1000 } }

test('the scheduled request accepts only its assigned token', () => {
  assert.equal(validRenewalDispatchAuth('Bearer ' + key, job), true)
  assert.equal(validRenewalDispatchAuth('Bearer ' + 'b'.repeat(64), job), false)
  assert.equal(validRenewalDispatchAuth('', job), false)
})

test('a manager-stop record must be credible, and any newly recorded payment suppresses the link', () => {
  assert.equal(identifyRenewalRecipient([card], [], job, at).status, 'eligible')
  assert.equal(identifyRenewalRecipient([{ ...card, billingProvider: undefined }], [], job, at).status, 'old_contract_unconfirmed')
  const body = { customer_phone: '+7 (900) 000-01-23', subscription: { profile_id: profile }, date: new Date(period + 1).toISOString() }
  assert.equal(identifyRenewalRecipient([card], [{ body }], job, at).status, 'already_paid')
  assert.equal(identifyRenewalRecipient([{ ...card, phone: '79999999999' }], [], job, at).status, 'identity_unconfirmed')
})

function fixture(sendResult = { messageId: 12 }) {
  let state = {}, clock = at - 1
  const calls = []
  const deliver = createScheduledRenewalLink({
    job, now: () => clock, load: () => state, save: data => { state = data },
    check: () => ({ status: 'eligible', id: telegram, card }),
    verify: async () => ({ type: 'private', id: telegram }),
    checkout: async () => 'https://example.payform.ru/synthetic',
    send: async (...args) => { calls.push(args); return sendResult },
    notify: async () => true,
  })
  return { deliver, calls, time: value => { clock = value } }
}

test('delivery waits for 21:00 and repetition cannot issue another Telegram message', async () => {
  const f = fixture()
  assert.equal((await f.deliver()).status, 'scheduled')
  assert.equal(f.calls.length, 0)
  f.time(at)
  assert.equal((await f.deliver()).messageId, 12)
  assert.equal((await f.deliver()).status, 'delivered')
  assert.deepEqual(f.calls, [[telegram, 'https://example.payform.ru/synthetic', 500]])
})

test('an ambiguous Telegram result is never resent, and a missed window cannot send late', async () => {
  const f = fixture(null)
  f.time(at)
  assert.equal((await f.deliver()).status, 'delivery_unknown')
  assert.equal((await f.deliver()).status, 'delivery_unknown')
  assert.equal(f.calls.length, 1)
  const late = fixture()
  late.time(at + 120_000)
  assert.equal((await late.deliver()).status, 'expired')
  assert.equal(late.calls.length, 0)
})
