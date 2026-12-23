import { eventGiftAccessAllowed, EVENT_GIFT_SOURCE } from './eventGiftPolicy.js'
// Only a dated, identity-bound roster grant can be recognized as expired.
export function expiredRosterGrant(j, now = Date.now()) {
  const g = j?.ownerAccess
  return Boolean(g?.active === true && g.source === 'owner_roster_20261111' && j.tgUserId &&
    g.telegramId === String(j.tgUserId) && Number.isFinite(g.until) && g.until > 0 && g.until <= now)
}
// A roster permission is an owner entitlement, never a fabricated bank payment.
export function ownerAccessAllowed(j, now = Date.now()) {
  const grant = j?.ownerAccess
  if (grant?.source === EVENT_GIFT_SOURCE) return eventGiftAccessAllowed(j, now)
  if (grant?.active !== true) return false
  if (grant.source === 'owner_access_rescue_20261110') return true
  if (grant.source !== 'owner_roster_20261111' || !j.tgUserId || grant.telegramId !== String(j.tgUserId)) return false
  return grant.until === null || (Number.isFinite(grant.until) && grant.until > now)
}
