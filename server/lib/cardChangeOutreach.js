import { cardReplacementTerms } from './tariffChange.js'

export const CARD_CHANGE_NOTICE_KEY = 'prostodarias_card_change_20261226'
const username = value => String(value || '').trim().replace(/^@/, '').toLowerCase()

export function cardChangeNoticeRecipient(users, cards, tariffs) {
  const matched = users.filter(user => username(user.username) === 'prostodarias')
  if (matched.length !== 1 || !/^\d{5,16}$/.test(String(matched[0].id || ''))) throw Error('card_notice_identity_ambiguous')
  const id = String(matched[0].id)
  const terms = cardReplacementTerms(cards, id, tariffs)
  return { id, terms }
}

export function createCardChangeOutreach({ load, save, users, cards, tariffs, verifyChat, send, notify, now = Date.now }) {
  let running = false
  return async function deliver() {
    if (running) return { status: 'busy' }
    running = true
    try {
      const current = load(), previous = current[CARD_CHANGE_NOTICE_KEY] || {}
      if (['delivered', 'sending', 'delivery_unknown'].includes(previous.status)) return previous
      if (previous.status === 'send_failed' && Number(previous.attempt) >= 3) return previous
      if (Number(previous.retryAt) > now()) return previous
      let recipient
      try {
        recipient = cardChangeNoticeRecipient(users(), cards(), tariffs)
        if (username(await verifyChat(recipient.id)) !== 'prostodarias') throw Error('card_notice_live_identity_mismatch')
      } catch (error) {
        const reason = /^[a-z_]+$/.test(error.message) ? error.message : 'card_notice_identity_unavailable'
        const next = { status: 'blocked', reason, checkedAt: now(), retryAt: now() + 3600000, adminNotified: previous.adminNotified === true }
        save({ ...current, [CARD_CHANGE_NOTICE_KEY]: next })
        if (!next.adminNotified) {
          try { if (await notify({ status: 'blocked', reason })) save({ ...load(), [CARD_CHANGE_NOTICE_KEY]: { ...next, adminNotified: true } }) } catch {}
        }
        return next
      }
      const started = { status: 'sending', telegramId: recipient.id, attemptedAt: now(), attempt: (Number(previous.attempt) || 0) + 1 }
      save({ ...load(), [CARD_CHANGE_NOTICE_KEY]: started })
      let outcome
      try { outcome = await send(recipient.id) } catch { outcome = { ok: false, definitelyNotSent: false } }
      const status = outcome?.ok && outcome.messageId ? 'delivered' : outcome?.definitelyNotSent ? 'send_failed' : 'delivery_unknown'
      const next = { ...started, status, ...(status === 'delivered' ? { messageId: outcome.messageId, sentAt: now() } :
        status === 'send_failed' ? { retryAt: now() + 3600000 } : {}) }
      save({ ...load(), [CARD_CHANGE_NOTICE_KEY]: next })
      try { await notify({ status, telegramId: recipient.id, messageId: next.messageId || null }) } catch {}
      return next
    } finally { running = false }
  }
}
