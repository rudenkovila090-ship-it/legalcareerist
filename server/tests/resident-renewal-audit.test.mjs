import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reconcileResidentRenewals } from '../lib/residentRenewalAudit.js'

const day = 86_400_000
const due = Date.parse('2026-12-20T19:06:00+03:00')
const now = due + 5 * day
const card = (tg, extra = {}) => ({
  token: 'card-' + tg, name: 'Участница', tgUserId: tg, prodamusProfileId: tg + '1',
  status: 'active', paid: true, nextPaymentAt: due,
  payments: [{ at: due - 30 * day, amount: 350, subscriptionId: '99' }],
  ...extra,
})

test('an old cancelled card with a matching roster duplicate does not become an expected payment', () => {
  const old = card('90010001', { status: 'cancelled', accessClosedAt: due + day, accessClosedFor: due })
  const roster = { ...old, token: 'roster', paid: false, ownerAccess: { active: true, source: 'owner_roster_20261111',
    telegramId: old.tgUserId, until: due }, payments: [] }
  const rows = reconcileResidentRenewals({ cards: [old, roster], journal: '', month: '2026-12', now })
  assert.equal(rows.length, 1)
  assert.equal(rows[0]['Статус для сверки'], 'Автопродление отключено')
  assert.equal(rows[0]['Сам отменил в этом месяце'], 'Нет подтверждения')
})

test('a protected resident, an unnamed cancellation, and a real refusal have independent results', () => {
  const protectedCard = card('1955667679')
  const cancelledCard = card('90010002', { status: 'cancelled', cancellation: { confirmed: true, source: 'bot', confirmedAt: due - day } })
  const refused = card('90010003', { lastChargeFailure: { verified: true, dueAt: due, eventAt: due + 5 * 60_000, code: 'system_error' } })
  const rows = reconcileResidentRenewals({ cards: [protectedCard, cancelledCard, refused], journal: '', month: '2026-12', now })
  assert.equal(rows.length, 3) // Identical names are not an identity match.
  assert.equal(rows[0]['Особый доступ'], 'Да')
  assert.equal(rows[1]['Сам отменил в этом месяце'], 'Да')
  assert.equal(rows[2]['Статус для сверки'], 'Отказ подтверждён. Новой оплаты не найдено')
})

test('a signed success after the due date wins over an earlier refusal', () => {
  const unpaid = card('90010004', { lastChargeFailure: { verified: true, dueAt: due, eventAt: due + 300_000, code: 'system_error' } })
  const date = new Date(due + day).toISOString()
  const body = { date, sum: '350', payment_status: 'success', subscription: { profile_id: unpaid.prodamusProfileId, id: '99' } }
  const journal = JSON.stringify({ body, verified: true, receivedAt: due + day + 1 })
  const rows = reconcileResidentRenewals({ cards: [unpaid], journal, month: '2026-12', now })
  assert.equal(rows[0]['Статус для сверки'], 'Оплата после срока подтверждена')
})
