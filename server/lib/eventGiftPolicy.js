// Event gifts are access grants. They are never bank payments or recurring subscriptions.
export const EVENT_GIFT_SOURCE = 'event_ticket_promo_v1'
export const EVENT_GIFT_CAMPAIGN = {
  id: 'legal-night-jazz-2-20261209', version: 1, code: 'JAZZ2MONTHS',
  eventSlug: 'dzhazovyy-vecher-dlya-yuristov-2', eventTitle: 'Legal Night Jazz 2',
  months: 2, renewalAmount: 500, renewalPlanId: '2611880', active: true,
}
export const normalizeGiftCode = value => typeof value === 'string' && value.length <= 64 ? value.trim().replace(/\s+/g, '').toUpperCase() : ''
export const giftStartCode = value => String(value || '').match(/^gift_([A-Za-z0-9_-]{3,32})$/)?.[1] || null
export function addGiftMonths(at, months) {
  const offset = 3 * 3600000, date = new Date(at + offset), day = date.getUTCDate()
  date.setUTCMonth(date.getUTCMonth() + months)
  if (date.getUTCDate() !== day) date.setUTCDate(0)
  return date.getTime() - offset
}
export function eventGiftAccessAllowed(join, now = Date.now()) {
  const gift = join?.eventGift, grant = join?.ownerAccess
  return Boolean(gift?.version === 1 && gift.redemptionId && gift.campaignId &&
    grant?.source === EVENT_GIFT_SOURCE && grant.active === true && grant.redemptionId === gift.redemptionId &&
    String(grant.telegramId) === String(join.tgUserId) && /^\d{5,16}$/.test(String(join.tgUserId || '')) &&
    Number.isFinite(gift.activatedAt) && gift.activatedAt <= now && gift.until === addGiftMonths(gift.activatedAt, 2) &&
    grant.until === gift.until && now < gift.until && !gift.revokedAt)
}
export const paidEventTicket = (lead, campaign) => lead?.kind === 'registration' && lead.eventSlug === campaign.eventSlug &&
  ['paid', 'attended'].includes(lead.status) && Number(lead.amount) > 0 && !lead.test && !/^TEST[-_:]/i.test(String(lead.paymentRef || ''))
// Explicit organizer approvals are separate evidence; they are never marked as ticket payments.
export const giftEventSource = (lead,campaign) => paidEventTicket(lead,campaign)||Boolean(lead?.kind==='owner_approved_attendee'&&lead.eventSlug===campaign.eventSlug&&
  lead.status==='approved'&&lead.rosterApproval?.version===1&&lead.rosterApproval.campaignId===campaign.id&&
  lead.rosterApproval.approvalSource==='owner_screenshots_20261209'&&lead.rosterApproval.approved===true&&
  Number.isFinite(lead.rosterApproval.approvedAt)&&lead.rosterApproval.claimToken===lead.token&&/^[a-f0-9]{24}$/.test(String(lead.token||'')))
export function eligibleEventTicket(tickets, campaign, telegramId) {
  return tickets.filter(lead => giftEventSource(lead, campaign) && String(lead.tgUserId || '') === String(telegramId)).sort((a,b) => (Number(a.number)||Number.MAX_SAFE_INTEGER)-(Number(b.number)||Number.MAX_SAFE_INTEGER))[0] || null
}
export function resolveEventGiftPayment(body, joins) {
  const token = String(body.customer_extra || '').split(' | ').find(part => part.startsWith('KY_EVENT_GIFT:'))?.slice(14)
  if (!token) return null
  const join = joins.find(join => join.token === token), info = join?.eventGiftContinuation
  if (!info || !/^[a-f0-9]{24}$/.test(token) || body.payment_status !== 'success' ||
      !body.tg_user_id || String(body.tg_user_id) !== String(join.tgUserId) ||
      String(body.subscription?.id) !== '2611880' || Number(body.sum ?? body.subscription?.cost) !== 500) throw Error('event_gift_payment_identity_conflict')
  return { join, isFirst: !join.paid }
}
