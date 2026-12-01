// Retriable payment confirmations. Each channel is acknowledged separately.
const username = value => String(value ?? '').trim().replace(/^@/, '').toLowerCase()
const configured = value => String(value ?? '').split(',').map(value => value.trim()).filter(Boolean)
const testOrder = value => /^(?:test|synthetic|demo)(?:[-_:]|$)/i.test(String(value ?? ''))

/** A free entitlement must not be presented as a paid renewal, even on an older duplicate card. */
export function renewalNoticeHoldReason(join, notice, cards, env = process.env) {
  const tgId = String(join.tgUserId ?? '')
  const lifetimeIds = new Set([...configured(env.LIFETIME_IDS), String(env.TELEGRAM_ADMIN_CHAT_ID ?? ''), String(env.ACCOUNT_TG_ID ?? '')].filter(Boolean))
  const lifetimeNames = new Set(configured(env.LIFETIME_USERNAMES ?? 'rudenkovrd').map(username))
  if (join.lifetime || (tgId && lifetimeIds.has(tgId)) || (username(join.telegram) && lifetimeNames.has(username(join.telegram))) ||
      (tgId && cards.some(card => card.lifetime && String(card.tgUserId ?? '') === tgId))) return 'lifetime_access'
  // Old checkout cards may carry the founder's username without a verified Telegram binding.
  // Hold the conflicting receipt for review; this does not grant lifetime rights to that card.
  if (username(join.telegram) && cards.some(card => card.lifetime && card.tgUserId && username(card.telegram) === username(join.telegram))) return 'lifetime_identity_review'
  if (!join.paid) return 'unpaid_card'
  if (testOrder(notice.id)) return 'test_payment'
  const amount = Number(notice.amount), at = Number(notice.paidAt)
  if (!(amount > 0) || !(at > 0)) return 'invalid_payment'
  const payment = (join.payments ?? []).find(payment => !payment.estimated &&
    Number(payment.amount) === amount && Number(payment.at ?? payment.paidAt) === at &&
    (payment.orderKey ? String(payment.orderKey) === String(notice.id) : String(notice.id) === `${at}:${amount}`))
  if (!payment) return 'payment_not_found'
  if (testOrder(payment.orderKey)) return 'test_payment'
  if (payment.kind && payment.kind !== 'renewal') return 'payment_not_renewal'
  return null
}

export function createRenewalDelivery({ list, patch, send, now = Date.now, env = process.env }) {
  let running = false
  return async function deliver() {
    if (running) return
    running = true
    try {
      for (const snapshot of list()) for (const queued of snapshot.renewalNotices ?? []) {
        // Re-read after every awaited delivery; lifetime rights or this queue may have changed.
        const cards = list(), join = cards.find(card => card.token === snapshot.token)
        const notice = join?.renewalNotices?.find(notice => notice.id === queued.id)
        if (!notice) continue
        if (notice.botDone && notice.mailDone) {
          patch(join.token, { renewalNotices: join.renewalNotices.filter(item => item.id !== notice.id) })
          continue
        }
        const reason = notice.heldReason || renewalNoticeHoldReason(join, notice, cards, env)
        if (reason) {
          // Keep the evidence pending review, without claiming delivery or changing payment history.
          if (!notice.heldReason) patch(join.token, { renewalNotices: join.renewalNotices.map(item => item.id === notice.id ? { ...item, heldReason: reason, heldAt: now() } : item) })
          continue
        }
        let result
        try { result = await send(join, notice, { bot: !notice.botDone, mail: !notice.mailDone }) }
        catch { continue }
        const current = list().find(card => card.token === join.token)
        if (!current) continue
        const notices = (current.renewalNotices ?? []).map(item => item.id === notice.id ? {
          ...item, botDone: item.botDone || result.bot === true || !current.tgUserId,
          mailDone: item.mailDone || result.mail === true || !current.email,
        } : item).filter(item => !item.botDone || !item.mailDone)
        patch(join.token, { renewalNotices: notices })
      }
    } finally { running = false }
  }
}
