import { createHash } from 'node:crypto'
import { chargeAttemptAt, chargeFailureDetails, nextProdamusPayment } from './prodamusTiming.js'
import { identifyRenewalRecipient, renewalRecipientCard } from './scheduledRenewalLink.js'

export const renewalSupportTicket = {
  at: Date.parse('2027-01-01T23:17:00+03:00'),
  expiresAt: Date.parse('2027-01-03T00:00:00+03:00'),
  period: Date.parse('2026-12-28T21:28:29+03:00'),
  recipient: '486953e254ec6cce51a10c8a65a0376dd459388af8387b55c8718636b65d1b5d',
  username: '0d88792f01a6f1ab167bbe3d231966d885af14ac34d18b84deb0c6ca00a1b809',
  authorizer: '24a3a24596c170fd637453d44d1b4f92ce6676f0e33561a2b13bf1c3fe8d27bc',
  amount: 690,
  planId: '2854597',
}
const digest = value => createHash('sha256').update(value).digest('hex')
const username = value => String(value || '').trim().replace(/^@/, '').toLowerCase()

export function readRenewalSupportCase({ cards, payments, journal, ticket = renewalSupportTicket, now = Date.now() }) {
  const card = renewalRecipientCard(cards, ticket)
  if (!card) return { status: 'identity_unconfirmed' }
  const eligibility = identifyRenewalRecipient(cards, payments, ticket, now)
  if (eligibility.status === 'identity_unconfirmed') return eligibility
  let last = null
  for (const line of journal.split('\n')) {
    if (!line.trim()) continue
    const { body, verified, receivedAt } = JSON.parse(line)
    const sub = body?.subscription
    if (verified !== true || body?.payment_status === 'success' || sub?.notification_code !== 'auto_payment' ||
        String(sub.profile_id) !== String(card.prodamusProfileId) || String(sub.id) !== ticket.planId ||
        (body.tg_user_id && String(body.tg_user_id) !== String(card.tgUserId))) continue
    const at = chargeAttemptAt(body, { allowEventDate: false })
    if (!(at >= ticket.period && at <= now && at <= Number(receivedAt) + 60_000) || (last && at < last.at)) continue
    const { code, category, attempt, last: finalAttempt } = chargeFailureDetails(body)
    last = { at, code, category, attempt, finalAttempt, next: finalAttempt ? null : nextProdamusPayment(sub, at) }
  }
  const verifiedFailure = card.lastChargeFailure
  if (!last && verifiedFailure?.verified && verifiedFailure.periodBound && verifiedFailure.dueAt === ticket.period) {
    const { code, category, attempt, eventAt: at, last: finalAttempt } = verifiedFailure
    last = { at, code, category, attempt, finalAttempt, next: null }
  }
  const retryAt = last?.next > now && eligibility.status !== 'eligible' ? last.next : null
  return { status: eligibility.status, card, id: String(card.tgUserId), last, retryAt }
}

function sameChat(chat, status, ticket) {
  return chat?.type === 'private' && String(chat.id) === status.id && digest(username(chat.username)) === ticket.username
}

export function createRenewalSupportReply({ load, save, check, verifyChat, checkout, send, now = Date.now, ticket = renewalSupportTicket }) {
  let busy = false
  const details = row => ({ eligibility: row.status, last: row.last, retryAt: row.retryAt,
    paidUntil: row.card?.nextPaymentAt || null, providerInactive: row.card?.billingProvider?.inactive === true })
  return async function reply({ preview = true } = {}) {
    if (now() >= ticket.expiresAt) return { status: 'expired' }
    const current = load().response
    if (current) return current
    if (busy) return { status: 'busy' }
    busy = true
    try {
      const row = check()
      if (!row.card) return { status: row.status }
      if (!sameChat(await verifyChat(row.id), row, ticket)) return { status: 'identity_unconfirmed' }
      if (preview) return { status: 'verified', ...details(row) }
      let url = null
      if (row.status === 'eligible') {
        const candidate = new URL(await checkout(row.card, ticket))
        if (candidate.protocol !== 'https:' || candidate.username || candidate.password ||
          !(candidate.hostname === 'payform.ru' || candidate.hostname.endsWith('.payform.ru'))) return { status: 'invalid_payment_link' }
        url = candidate.href
      }
      const latest = check()
      if (!latest.card) return { status: latest.status }
      if (latest.id !== row.id || latest.card.token !== row.card.token) return { status: 'identity_unconfirmed' }
      // A payment or change of contract while creating the link takes precedence.
      if (latest.status !== 'eligible') url = null
      if (!url && latest.status === 'eligible') return { status: 'busy' }
      const mode = url ? 'payment_link' : latest.status === 'already_paid' ? 'already_paid' :
        latest.status === 'old_contract_unconfirmed' && !latest.retryAt ? 'confirm_in_bot' : 'review_in_bot'
      save({ response: { status: 'sending', mode, ...details(latest) } })
      const result = { status: 'delivery_unknown', mode, ...details(latest) }
      try {
        const delivery = await send(latest.id, { mode, url, retryAt: latest.retryAt, amount: ticket.amount })
        if (Number.isSafeInteger(delivery?.messageId)) {
          result.status = 'delivered'
          result.messageId = delivery.messageId
        } else if (delivery?.rejected) result.status = 'telegram_rejected'
      } catch {
        // An ambiguous Telegram acknowledgement must not create a second reply.
      }
      save({ response: result })
      return result
    } finally {
      busy = false
    }
  }
}
