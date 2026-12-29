import assert from 'node:assert/strict'
import { test } from 'node:test'
import { auditProdamusLog } from '../lib/prodamusAudit.js'
import { chargeFailureDetails, nextProdamusPayment, parseProdamusDate } from '../lib/prodamusTiming.js'
import { verifiedChargeFailure } from '../lib/subscriptionExpirySync.js'
import { chargeFailedText } from '../lib/residentNotices.js'
import { composeChargeFailedMail } from '../lib/subscriptionMail.js'

const due = Date.parse('2026-12-25T09:30:00Z')
const paid = Date.parse('2026-11-25T09:30:00Z')
const attempt = {
  date: '2026-12-25T12:45:00+03:00',
  subscription: { id: '2611878', profile_id: '12345', notification_code: 'auto_payment',
    payment_date: '2026-12-25 12:29:59', error_code: 'system_error', current_attempt: '3' },
}

test('MSK local timestamps agree with explicit offsets and incomplete dates cannot define a schedule', () => {
  assert.equal(parseProdamusDate('2026-12-25T12:30'), due)
  assert.equal(parseProdamusDate('2026-12-25T12:30:00+0300'), due)
  assert.ok(Number.isNaN(parseProdamusDate('2026-12-25')))
  assert.ok(Number.isNaN(parseProdamusDate('2026-02-30 12:30')))
  assert.equal(nextProdamusPayment({ date_next_payment: '', next_payment: '2026-12-25T12:30:00+03:00' }, paid), due)
})

test('a callback received after the due time cannot hide an early attempt or validate a date-only attempt', () => {
  const card = { lastPaidAt: paid, nextPaymentAt: due }
  assert.equal(verifiedChargeFailure(card, attempt, due + 16 * 60_000), null)
  const body = structuredClone(attempt)
  body.subscription.payment_date = '2026-12-25'
  assert.equal(verifiedChargeFailure(card, body, due + 16 * 60_000), null)
  body.subscription.payment_date = '2026-12-25 12:31:00'
  const confirmed = verifiedChargeFailure(card, body, due + 16 * 60_000)
  assert.equal(confirmed.eventAt, due + 60_000)
  assert.equal(confirmed.category, 'system')
  assert.ok(confirmed.blockedUntil > confirmed.eventAt)
})

test('only explicit insufficient funds prompts the resident to check balance', () => {
  const mail = { amount: 350, chargeAt: due, category: 'system', siteUrl: 'https://example.invalid', supportHandle: '@support' }
  assert.match(chargeFailedText(350, due, due + 60_000, 'system'), /системной ошибке/)
  assert.doesNotMatch(composeChargeFailedMail(mail).text, /Проверьте баланс/)
  assert.equal(chargeFailureDetails({ error_code: 'insufficient_funds' }).category, 'funds')
  assert.equal(chargeFailureDetails({ error_code: 'system_error', error: 'Недостаточно средств' }).category, 'system')
  assert.match(composeChargeFailedMail({ ...mail, category: 'funds' }).text, /Проверьте баланс/)
})

test('the audit uses signed earlier schedules, distinguishes retry timing, and deduplicates repeated callbacks', () => {
  const success = { date: new Date(paid).toISOString(), order_id: 'first', payment_status: 'success',
    subscription: { id: '2611878', profile_id: '12345', payment_num: '1', date_next_payment: '2026-12-25 12:30:00' } }
  const initial = { ...attempt, subscription: { ...attempt.subscription,
    current_attempt: '1', date_next_payment: '2026-12-25 20:30:00' } }
  const retry = { ...attempt, date: '2026-12-25T20:40:00+03:00', subscription: { ...attempt.subscription,
    current_attempt: '2', payment_date: '2026-12-25 20:30:00', error_code: 'insufficient_funds' } }
  const entry = (body, verified = true) => JSON.stringify({ verified, receivedAt: Date.parse(body.date) + 10_000, body })
  const journal = [entry(retry), entry(initial), entry(success), entry(initial), entry(attempt, false)].join('\n')
  const result = auditProdamusLog(journal, due + 86_400_000)
  assert.equal(result.failures, 2)
  assert.equal(result.early, 1)
  assert.equal(result.onTime, 1)
  assert.equal(result.compared, 2)
  assert.equal(result.causes.system, 1)
  assert.equal(result.causes.funds, 1)
  const withoutAttemptTime = { ...initial, subscription: { ...initial.subscription, payment_date: undefined } }
  const incomplete = auditProdamusLog([entry(success), entry(withoutAttemptTime)].join('\n'), due + 86_400_000)
  assert.equal(incomplete.failures, 1)
  assert.equal(incomplete.withoutAttemptTime, 1)
  assert.equal(incomplete.compared, 0)
})
