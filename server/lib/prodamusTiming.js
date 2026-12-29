const MINUTE = 60_000

// Prodamus sends local timestamps in MSK and can also include an ISO offset.
// A date without a time cannot establish when an attempt happened.
export function parseProdamusDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(String(value ?? '').trim())
  if (!match) return NaN
  const [, year, month, day, hour, minute, second = '00', fraction = '', zone = '+03:00'] = match
  const calendar = new Date(`${year}-${month}-${day}T00:00:00Z`)
  if (!Number.isFinite(+calendar) || calendar.toISOString().slice(0, 10) !== `${year}-${month}-${day}` || Number(hour) > 23) return NaN
  return Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}${fraction}${zone}`)
}

export function nextProdamusPayment(subscription, paidAt) {
  for (const value of [subscription?.date_next_payment, subscription?.next_payment]) {
    const at = parseProdamusDate(value)
    if (at > paidAt) return at
  }
  return null
}

export function chargeAttemptAt(body, { allowEventDate = true } = {}) {
  const attemptDate = body.subscription?.payment_date ?? body.payment_date
  if (String(attemptDate ?? '').trim()) return parseProdamusDate(attemptDate)
  return allowEventDate ? parseProdamusDate(body.date) : NaN
}

export function chargeTimingProblem(dueAt, at, receivedAt, lastPaidAt = 0) {
  if (!Number.isFinite(at) || at > receivedAt + MINUTE) return 'attempt_time_unverified'
  if (at <= Number(lastPaidAt || 0)) return 'previous_period'
  if (!(dueAt > 0)) return 'schedule_unknown'
  return at < dueAt ? 'before_schedule' : null
}

export function chargeFailureDetails(body) {
  const sub = body.subscription || {}
  const rawCode = String(sub.error_code || body.error_code || '').trim().toLowerCase()
  const code = /^[a-z0-9][a-z0-9_-]{0,79}$/.test(rawCode) ? rawCode : ''
  const rawError = sub.error || body.error
  const error = String(typeof rawError === 'object' ? rawError?.message || '' : rawError || '').trim().slice(0, 240)
  const category = code === 'system_error' ? 'system' :
    /card[_ -]*temporary[_ -]*blocked/i.test(code + ' ' + error) ? 'block' :
    /^(?:insufficient[_-]?(?:funds|balance)|not[_-]?enough[_-]?(?:money|funds))$/.test(code) ||
      /^(?:insufficient funds|недостаточно (?:денежных )?средств)(?:[.!]?$|\s+на карте)/i.test(error) ? 'funds' :
    code || error ? 'other' : 'unknown'
  const attempt = Number(sub.current_attempt || body.attempt)
  return { code, error, category, attempt: Number.isSafeInteger(attempt) && attempt > 0 ? attempt : null,
    last: String(sub.last_attempt ?? '').trim().toLowerCase() === 'yes' }
}

export function chargeFailureExplanation(category) {
  if (category === 'funds') return 'Prodamus сообщил о недостатке средств. Проверьте баланс карты.'
  if (category === 'system') return 'Prodamus сообщил о системной ошибке. По этому коду нельзя определить причину отказа или состояние баланса.'
  if (category === 'block') return 'Prodamus сообщил о временном ограничении на списание по карте.'
  return 'Prodamus не подтвердил оплату. Точную причину можно уточнить в поддержке.'
}
