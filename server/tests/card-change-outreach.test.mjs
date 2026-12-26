import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CARD_CHANGE_NOTICE_KEY, cardChangeNoticeRecipient, createCardChangeOutreach } from '../lib/cardChangeOutreach.js'

const id = '900000351', now = Date.parse('2026-12-26T14:00:00Z')
const users = [{ id, username: '@prostodarias' }]
const cards = [{ tgUserId: id, paid: true, nextPaymentAt: now + 2 * 86400000,
  priceLock: { amount: 350, subscriptionId: '2611878' } }]
const tariffs = { '1m': { months: 1, price: 690, subscription: 2854597 } }

test('the address is resolved by unique Telegram identity and a real historical price', () => {
  assert.deepEqual(cardChangeNoticeRecipient(users, cards, tariffs), { id, terms: { tariffId: '1m', amount: 350, months: 1, subscriptionId: '2611878' } })
  assert.throws(() => cardChangeNoticeRecipient([...users, ...users], cards, tariffs), /identity_ambiguous/)
  assert.throws(() => cardChangeNoticeRecipient(users, [], tariffs), /card_plan_unknown/)
})

function fixture({ live = 'prostodarias', send = async () => ({ ok: true, messageId: 42 }) } = {}) {
  let state = {}, sent = 0, notices = 0, clock = now
  const run = createCardChangeOutreach({ load: () => structuredClone(state), save: value => { state = structuredClone(value) },
    users: () => users, cards: () => cards, tariffs, verifyChat: async () => live,
    send: async id => { sent++; return send(id) }, notify: async () => { notices++; return true }, now: () => clock })
  return { run, state: () => state[CARD_CHANGE_NOTICE_KEY], sent: () => sent, notices: () => notices, advance: ms => { clock += ms } }
}

test('a confirmed Telegram message is recorded once and never resent', async () => {
  const f = fixture()
  assert.equal((await f.run()).status, 'delivered')
  assert.equal(f.state().messageId, 42)
  assert.equal((await f.run()).status, 'delivered')
  assert.equal(f.sent(), 1)
  assert.equal(f.notices(), 1)
})

test('a changed live username blocks delivery and alerts the owner once', async () => {
  const f = fixture({ live: 'someone_else' })
  assert.equal((await f.run()).reason, 'card_notice_live_identity_mismatch')
  assert.equal(f.sent(), 0)
  f.advance(3600001)
  await f.run()
  assert.equal(f.notices(), 1)
})

test('an ambiguous network response is not resent automatically', async () => {
  const f = fixture({ send: async () => { throw Error('connection_lost') } })
  assert.equal((await f.run()).status, 'delivery_unknown')
  await f.run()
  assert.equal(f.sent(), 1)
})

test('a definite rejection has bounded retries', async () => {
  const f = fixture({ send: async () => ({ ok: false, definitelyNotSent: true }) })
  for (let i = 0; i < 3; i++) { await f.run(); f.advance(3600001) }
  assert.equal((await f.run()).status, 'send_failed')
  assert.equal(f.sent(), 3)
})
