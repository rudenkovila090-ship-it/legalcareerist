import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRenewalDelivery, renewalNoticeHoldReason } from '../lib/residentDelivery.js'

const at = Date.parse('2026-11-28T23:06:24+03:00')
const card = overrides => ({ token: 'founder-incident', tgUserId: '900000011', telegram: 'synthetic_member', email: 'synthetic@example.invalid', paid: true, status: 'active',
  payments: [{ kind: 'renewal', at, amount: 1770, orderKey: 'provider-order-2' }],
  renewalNotices: [{ id: 'provider-order-2', amount: 1770, paidAt: at, nextPaymentAt: at + 90 * 86400000, botDone: false, mailDone: false }], ...overrides })
function worker(cards, send = async () => ({ bot: true, mail: true }), env = {}) {
  return createRenewalDelivery({ list: () => cards, patch: (token, patch) => Object.assign(cards.find(card => card.token === token), patch), send, now: () => at + 1000, env })
}
test('lifetime founder cannot receive a renewal confirmation; evidence and access stay intact', async () => {
  const founder = card({ lifetime: true }), before = structuredClone(founder); let sent = 0
  const run = worker([founder], async () => { sent++; return { bot: true, mail: true } })
  await run(); await run()
  assert.equal(sent, 0)
  assert.deepEqual(founder.payments, before.payments)
  assert.equal(founder.lifetime, true); assert.equal(founder.status, 'active')
  assert.deepEqual(founder.renewalNotices, [{ ...before.renewalNotices[0], heldReason: 'lifetime_access', heldAt: at + 1000 }])
})
test('lifetime duplicate is protected by Telegram ID, independently of which card has the queue', async () => {
  const old = card(), free = card({ token: 'free', lifetime: true, renewalNotices: [] }); let sent = 0
  await worker([old, free], async () => { sent++ })()
  assert.equal(sent, 0); assert.equal(old.renewalNotices[0].heldReason, 'lifetime_access')
})
test('configured founder and lifetime identities are protected before they open the bot', () => {
  const old = card(); const n = old.renewalNotices[0]
  for (const env of [{ TELEGRAM_ADMIN_CHAT_ID: old.tgUserId }, { ACCOUNT_TG_ID: old.tgUserId }, { LIFETIME_IDS: `1, ${old.tgUserId}` }, { LIFETIME_USERNAMES: '@Synthetic_Member' }]) assert.equal(renewalNoticeHoldReason(old, n, [old], env), 'lifetime_access')
  assert.equal(renewalNoticeHoldReason({ ...old, telegram: '@Rudenkovrd' }, n, [old], {}), 'lifetime_access')
})
test('a shared email alone does not turn another paying resident into a lifetime founder', () => {
  const paid = card(), other = card({ token: 'other', tgUserId: '900000012', telegram: 'another_member', lifetime: true })
  assert.equal(renewalNoticeHoldReason(paid, paid.renewalNotices[0], [paid, other], {}), null)
})
test('test orders, estimated history and missing or mismatched payments cannot claim a charge', () => {
  for (const prefix of ['TEST-', 'demo:', 'synthetic_']) {
    const c = card(); c.renewalNotices[0].id = prefix + '2'; c.payments[0].orderKey = c.renewalNotices[0].id
    assert.equal(renewalNoticeHoldReason(c, c.renewalNotices[0], [c], {}), 'test_payment')
  }
  for (const payments of [[], [{ amount: 1770, at, orderKey: 'provider-order-2', estimated: true }], [{ amount: 690, at, orderKey: 'provider-order-2' }], [{ amount: 1770, at: at - 1000, orderKey: 'provider-order-2' }]]) {
    const c = card({ payments }); assert.equal(renewalNoticeHoldReason(c, c.renewalNotices[0], [c], {}), 'payment_not_found')
  }
})
test('confirmed orderless renewals can still be delivered', () => {
  const c = card(); c.payments[0].orderKey = null; c.renewalNotices[0].id = `${at}:1770`
  assert.equal(renewalNoticeHoldReason(c, c.renewalNotices[0], [c], {}), null)
})
test('normal renewals retry only the failed channel and leave payment history unchanged', async () => {
  const c = card(), original = structuredClone(c.payments), calls = []
  const run = worker([c], async (_card, _notice, channels) => { calls.push(channels); return { bot: true, mail: calls.length > 1 } })
  await run(); assert.equal(c.renewalNotices[0].botDone, true); assert.equal(c.renewalNotices[0].mailDone, false)
  await run(); assert.deepEqual(c.renewalNotices, []); assert.deepEqual(c.payments, original)
  assert.deepEqual(calls, [{ bot: true, mail: true }, { bot: false, mail: true }])
})
test('a lifetime grant while the previous message is in flight protects the next queued message', async () => {
  const c = card(); c.renewalNotices.push({ ...c.renewalNotices[0], id: 'provider-order-3', paidAt: at + 1000 }); c.payments.push({ ...c.payments[0], orderKey: 'provider-order-3', at: at + 1000 }); let sent = 0
  await worker([c], async () => { sent++; c.lifetime = true; return { bot: true, mail: true } })()
  assert.equal(sent, 1); assert.equal(c.renewalNotices.length, 1); assert.equal(c.renewalNotices[0].heldReason, 'lifetime_access')
})
test('fully delivered leftover notices are removed without sending a duplicate', async () => {
  const c = card(); c.renewalNotices[0].botDone = c.renewalNotices[0].mailDone = true
  await worker([c], async () => { assert.fail('already delivered') })()
  assert.deepEqual(c.renewalNotices, [])
})

test('legacy founder checkout cards are held by lifetime username even with no Telegram binding or name override', async () => {
  const lifetime = card({ token: 'lifetime', lifetime: true, telegram: 'rudenkovrd', renewalNotices: [] })
  for (const tgUserId of [null, '900000099']) {
    const legacy = card({ tgUserId, telegram: '@Rudenkovrd' }), before = structuredClone(legacy); let sent = 0
    await worker([legacy, lifetime], async () => { sent++ }, { LIFETIME_USERNAMES: 'another_lifetime_person' })()
    assert.equal(sent, 0)
    assert.equal(legacy.renewalNotices[0].heldReason, 'lifetime_identity_review')
    assert.deepEqual(legacy.payments, before.payments)
    assert.equal(legacy.lifetime, undefined); assert.equal(legacy.tgUserId, tgUserId)
  }
})
test('an unbound card sharing only the lifetime resident email is not silently treated as that identity', () => {
  const lifetime = card({ token: 'lifetime', lifetime: true, telegram: 'different_member', renewalNotices: [] })
  const legacy = card({ tgUserId: null })
  assert.equal(renewalNoticeHoldReason(legacy, legacy.renewalNotices[0], [legacy, lifetime], {}), null)
})
