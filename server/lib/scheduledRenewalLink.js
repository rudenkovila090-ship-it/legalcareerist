import { createHash, timingSafeEqual } from 'node:crypto'
import { normalizePhone } from './jsonStore.js'
import { priceEntitlement } from './subscriptionPricing.js'
import { expiryBillingDecision } from './subscriptionExpirySync.js'
import { parseProdamusDate } from './prodamusTiming.js'

export const renewalDispatch = {
  at: Date.parse('2026-12-30T21:00:00+03:00'),
  period: Date.parse('2026-12-27T00:11:55+03:00'),
  recipient: '08108a664aafa46dc7953e1cba9529ff769732c5d7252e97b8ca44f9055f49a2',
  authorizer: '0449dcd1f22618880f11457c50c3ec877cc7804da1d0ae692d9bde0293c193d2',
  amount: 500,
  planId: '2611880',
}

const digest = value => createHash('sha256').update(value).digest('hex')
const text = value => String(value ?? '')
const end = job => job.at + 2 * 60_000
const commercial = card => card.paid && !card.lifetime && !card.ownerAccess && !card.complimentary && !card.eventGift
const paidRows = card => (card.payments || []).filter(x => !x.estimated && Number(x.amount) > 0)
const pendingStates = new Set(['scheduled', 'checking', 'busy'])

export function validRenewalDispatchAuth(header, job = renewalDispatch) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(text(header))
  return Boolean(match && timingSafeEqual(Buffer.from(digest(match[1])), Buffer.from(job.authorizer)))
}

export function renewalRecipientCard(cards, job) {
  const candidates = cards.filter(card => commercial(card) && card.tgUserId && card.prodamusProfileId && card.phone &&
    digest([card.tgUserId, card.prodamusProfileId, normalizePhone(card.phone)].join(':')) === job.recipient)
  return candidates.length === 1 ? candidates[0] : null
}

export function identifyRenewalRecipient(cards, records, job, now) {
  const card = renewalRecipientCard(cards, job)
  if (!card) return { status: 'identity_unconfirmed' }
  const id = text(card.tgUserId), profile = text(card.prodamusProfileId), phone = normalizePhone(card.phone)
  const owned = cards.filter(c => text(c.tgUserId) === id || (profile && text(c.prodamusProfileId) === profile))
  if (owned.some(c => c.tgUserId && text(c.tgUserId) !== id)) return { status: 'identity_unconfirmed' }
  const lastPaid = Number(card.lastPaidAt)
  const alreadyPaid = owned.some(c => commercial(c) &&
    (paidRows(c).some(p => Number(p.at) >= job.period) || (Number(c.nextPaymentAt) > now && paidRows(c).some(p => Number(p.at) >= lastPaid)))) ||
    records.some(({ body }) => {
      const matches = text(body.tg_user_id) === id || text(body.subscription?.profile_id) === profile ||
        normalizePhone(body.customer_phone || body.phone) === phone
      return matches && parseProdamusDate(body.date) > lastPaid
    })
  if (alreadyPaid) return { status: 'already_paid' }
  if (Number(card.nextPaymentAt) !== job.period || !(lastPaid > 0)) return { status: 'period_unconfirmed' }
  const recent = paidRows(card).sort((a, b) => Number(b.at) - Number(a.at))[0]
  const lock = priceEntitlement(card)
  if (Number(recent?.amount) !== job.amount || text(recent.subscriptionId) !== job.planId ||
      lock?.amount !== job.amount || text(lock.subscriptionId) !== job.planId) return { status: 'price_unconfirmed' }
  const provider = card.billingProvider
  const stopped = provider?.verified === true && provider.inactive === true && provider.period === job.period &&
    text(provider.planId) === job.planId && provider.observedAt >= lastPaid
  if (!stopped || card.status !== 'cancelled' ||
      owned.some(c => commercial(c) && !c.supersededBy && expiryBillingDecision(c).stopped !== true)) return { status: 'old_contract_unconfirmed' }
  return { status: 'eligible', card, id }
}

export function createScheduledRenewalLink({ load, save, check, verify, checkout, send, notify, now = Date.now, job = renewalDispatch }) {
  let running = false
  return async function dispatch() {
    if (now() < job.at) return { status: 'scheduled' }
    const previous = load().job || { status: 'scheduled' }
    if (!pendingStates.has(previous.status)) return previous
    if (running) return { status: 'busy' }
    running = true
    const record = state => { save({ job: state }); return state }
    const done = async (status, details = {}) => {
      const result = record({ status, at: now(), ...details })
      try { await notify(result) } catch {}
      return result
    }
    try {
      if (now() >= end(job)) return await done('expired', { reason: previous.reason })
      let prepared
      try {
        const recipient = check()
        if (recipient.status === 'busy') return { status: 'busy' }
        if (recipient.status !== 'eligible') return await done(recipient.status)
        const { id, card } = recipient
        const chat = await verify(id)
        if (chat?.type !== 'private' || text(chat.id) !== id) return await done('identity_unconfirmed')
        const url = new URL(await checkout(card, job))
        if (url.protocol !== 'https:' || url.username || url.password ||
            !(url.hostname === 'payform.ru' || url.hostname.endsWith('.payform.ru'))) return await done('invalid_payment_link')
        const latest = check()
        if (latest.status === 'busy') return { status: 'busy' }
        if (latest.status !== 'eligible') return await done(latest.status)
        if (latest.card.token !== card.token || latest.id !== id) return await done('identity_unconfirmed')
        if (now() >= end(job)) return await done('expired')
        prepared = { url: url.href, id }
      } catch {
        return record({ status: 'checking', reason: 'preflight_unavailable', at: now() })
      }
      // Persist before contacting Telegram. An ambiguous response cannot be retried.
      record({ status: 'sending', attemptedAt: now() })
      let message
      try { message = await send(prepared.id, prepared.url, job.amount) } catch {
        return await done('delivery_unknown')
      }
      if (!Number.isSafeInteger(message?.messageId)) return await done(message?.rejected ? 'telegram_rejected' : 'delivery_unknown')
      return await done('delivered', { messageId: message.messageId })
    } finally {
      running = false
    }
  }
}
