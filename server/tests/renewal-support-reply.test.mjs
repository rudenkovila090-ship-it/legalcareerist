import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createRenewalSupportReply, readRenewalSupportCase } from '../lib/renewalSupportReply.js'

const sha = value => createHash('sha256').update(value).digest('hex')
const id = '900000121', profile = '900122', phone = '79000000121'
const when = Date.parse('2027-01-01T23:17:00+03:00'), due = when - 3 * 86400_000
const ticket = { period: due, at: when, expiresAt: when + 86400_000, planId: '2854597', amount: 690,
  recipient: sha([id, profile, phone].join(':')), username: sha('synthetic_resident') }
const lastPaidAt = due - 30 * 86400_000
const card = { token: 'fixture', tgUserId: id, prodamusProfileId: profile, phone, paid: true, status: 'cancelled',
  lastPaidAt, nextPaymentAt: due, payments: [{ amount: 690, at: lastPaidAt, subscriptionId: ticket.planId }],
  billingProvider: { verified: true, inactive: true, planId: ticket.planId, observedAt: due + 900_000, period: due } }

test('the report separates a signed provider error and pending retry from a stopped contract', () => {
  const body = { tg_user_id: id, subscription: { id: ticket.planId, profile_id: profile, notification_code: 'auto_payment',
    current_attempt: '3', error_code: 'system_error', payment_date: new Date(due + 60_000).toISOString(),
    date_next_payment: new Date(when + 3600_000).toISOString() } }
  const journal = JSON.stringify({ body, verified: true, receivedAt: due + 120_000 })
  const stopped = readRenewalSupportCase({ cards: [card], payments: [], journal, ticket, now: when })
  assert.equal(stopped.status, 'eligible')
  assert.equal(stopped.last.code, 'system_error')
  assert.equal(stopped.retryAt, null)
  const active = readRenewalSupportCase({ cards: [{ ...card, status: 'active', billingProvider: null }], payments: [], journal, ticket, now: when })
  assert.equal(active.status, 'old_contract_unconfirmed')
  assert.equal(active.retryAt, when + 3600_000)
})

function replyFixture({ after, chatName = 'synthetic_resident' } = {}) {
  let state = {}, calls = 0
  const outgoing = []
  const reply = createRenewalSupportReply({ ticket, now: () => when, load: () => state, save: value => { state = value },
    check: () => ({ id, card, status: ++calls > 1 && after ? after : 'eligible' }),
    verifyChat: async () => ({ type: 'private', id, username: chatName }),
    checkout: async () => 'https://synthetic.payform.ru/checkout',
    send: async (recipient, payload) => { outgoing.push({ recipient, ...payload }); return { messageId: 53 } },
  })
  return { reply, outgoing }
}

test('preview sends nothing and the actual greeting includes one verified checkout link', async () => {
  const f = replyFixture()
  assert.equal((await f.reply()).status, 'verified')
  assert.equal(f.outgoing.length, 0)
  const result = await f.reply({ preview: false })
  assert.equal(result.status, 'delivered')
  assert.equal(result.mode, 'payment_link')
  assert.equal((await f.reply({ preview: false })).messageId, 53)
  assert.equal(f.outgoing.length, 1)
})

test('a payment during preparation suppresses the generated link, and a different chat is rejected', async () => {
  const paid = replyFixture({ after: 'already_paid' })
  const result = await paid.reply({ preview: false })
  assert.equal(result.mode, 'already_paid')
  assert.equal(paid.outgoing[0].url, null)
  const wrong = replyFixture({ chatName: 'other_chat' })
  assert.equal((await wrong.reply({ preview: false })).status, 'identity_unconfirmed')
  assert.equal(wrong.outgoing.length, 0)
})
