import { readFileSync } from 'node:fs'
import { chargeAttemptAt, chargeFailureDetails, nextProdamusPayment, parseProdamusDate } from './prodamusTiming.js'
import { preciseMoscowTime } from './subscriptionAccess.js'

const DAY = 86_400_000
const validId = value => /^\d{1,24}$/.test(String(value ?? ''))

export function auditProdamusLog(text, now = Date.now(), days = 5) {
  const since = now - days * DAY
  const report = { since, through: now, malformed: 0, firstSignedReceipt: null, lastSignedReceipt: null,
    success: 0, renewal: 0, failures: 0, systemWithThreeAttempts: 0, causes: { system: 0, funds: 0, block: 0, other: 0, unknown: 0 },
    compared: 0, early: 0, later: 0, onTime: 0, withoutSchedule: 0, withoutAttemptTime: 0, earlyExamples: [] }
  const events = [], seen = new Set()
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let entry
    try { entry = JSON.parse(line) } catch { report.malformed++; continue }
    const body = entry?.body, sub = body?.subscription, received = Number(entry?.receivedAt)
    if (entry?.verified !== true || !sub || !(received > 0 && received <= now)) continue
    report.firstSignedReceipt = Math.min(report.firstSignedReceipt ?? received, received)
    report.lastSignedReceipt = Math.max(report.lastSignedReceipt ?? received, received)
    const kind = body.payment_status === 'success' ? 'success' : sub.notification_code === 'auto_payment' ? 'failure' : null
    if (!kind || String(body.order_id || '').startsWith('TEST-')) continue
    const at = chargeAttemptAt(body, { allowEventDate: kind === 'success' })
    const paidAt = parseProdamusDate(body.date)
    const actual = Number.isFinite(at) && at <= received + 60_000 ? at : null
    const profile = validId(sub.profile_id) && validId(sub.id) ? `${sub.id}/${sub.profile_id}` : null
    const failure = chargeFailureDetails(body)
    const renewal = kind === 'success' && (String(sub.autopayment) === '1' || (sub.autopayment == null && Number(sub.payment_num) > 1))
    const next = nextProdamusPayment(sub, actual ?? received)
    const key = kind === 'success' && body.order_id ? `order:${body.order_id}` :
      JSON.stringify([kind, profile, actual, failure.attempt, failure.category, next, sub.payment_num])
    if ((profile && actual !== null || kind === 'success' && body.order_id) && seen.has(key)) continue
    seen.add(key)
    events.push({ kind, actual, received, paidAt, profile, failure, renewal, next })
  }
  const schedule = new Map()
  for (const event of events.sort((a, b) => (a.actual ?? a.received) - (b.actual ?? b.received) || a.received - b.received)) {
    const { kind, actual, received, paidAt, profile, failure, renewal, next } = event
    const inWindow = (actual ?? received) >= since && (actual ?? received) <= now
    const previous = schedule.get(profile)
    if (inWindow && kind === 'success') { report.success++; if (renewal) report.renewal++ }
    if (inWindow && kind === 'failure') {
      report.failures++
      report.causes[failure.category]++
      if (failure.category === 'system' && failure.attempt >= 3) report.systemWithThreeAttempts++
    }
    if (inWindow && (kind === 'failure' || renewal)) {
      // If a retry is known, use its own deadline. A later attempt without
      // a matching prior retry cannot be compared to the original deadline.
      const first = kind === 'failure' && failure.attempt === 1
      const matchingRetry = previous?.retry && (kind === 'success' || failure.attempt === previous.retry.afterAttempt + 1)
      const canCompareInitial = first || (kind === 'success' && !previous?.failed)
      const due = matchingRetry ? previous.retry.at : canCompareInitial ? previous?.due : null
      if (actual === null) report.withoutAttemptTime++
      else if (!due) report.withoutSchedule++
      else {
        report.compared++
        if (actual < due) {
          report.early++
          if (report.earlyExamples.length < 8) report.earlyExamples.push({ profile, due, actual, kind })
        } else if (actual > due) report.later++
        else report.onTime++
      }
    }
    if (!profile || actual === null) continue
    if (kind === 'success') schedule.set(profile, { due: Number.isFinite(paidAt) ? next : null })
    else schedule.set(profile, { due: previous?.due, failed: true,
      retry: next && !failure.last && failure.attempt ? { at: next, afterAttempt: failure.attempt } : null })
  }
  return report
}

export function prodamusAuditText(file, now = Date.now()) {
  const a = auditProdamusLog(readFileSync(file, 'utf8'), now)
  return [
    `Сверка Prodamus за 5 суток: ${preciseMoscowTime(a.since)} — ${preciseMoscowTime(a.through)}`,
    a.lastSignedReceipt ? `Первое подписанное событие в журнале: ${preciseMoscowTime(a.firstSignedReceipt)}. Последнее: ${preciseMoscowTime(a.lastSignedReceipt)}.` : 'В журнале нет подписанных событий подписок.',
    `Успешных оплат: ${a.success}, из них продлений: ${a.renewal}. Неудачных попыток: ${a.failures}.`,
    `Системные: ${a.causes.system} (попытка №3 и выше: ${a.systemWithThreeAttempts}). Недостаточно средств: ${a.causes.funds}. Временное ограничение: ${a.causes.block}. Другой отказ: ${a.causes.other}. Причина отсутствует: ${a.causes.unknown}.`,
    `Сверено с графиком: ${a.compared}. Раньше указанного времени: ${a.early}. Точно в это время: ${a.onTime}. Позже: ${a.later}. Нет подтверждённой даты графика: ${a.withoutSchedule}. Нет времени попытки: ${a.withoutAttemptTime}.`,
    ...a.earlyExamples.map(e => `План/профиль ${e.profile}: ${e.kind === 'success' ? 'оплата' : 'неудачная попытка'} ${preciseMoscowTime(e.actual)}, в графике ${preciseMoscowTime(e.due)}.`),
    a.malformed ? `Строк журнала, которые не удалось прочитать: ${a.malformed}.` : null,
    'Сверка учитывает уведомления, которые получил сайт. Для проверки событий без графика и уведомлений, не дошедших до сайта, нужен журнал попыток в кабинете Prodamus.',
  ].filter(Boolean).join('\n')
}
