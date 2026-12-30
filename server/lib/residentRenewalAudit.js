// Read-only report for the server console. It never calls the payment provider.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { listJoins } from './store.js'
import { listBotUsers } from './botUsers.js'
import { createJsonStore } from './jsonStore.js'
import { ownerAccessAllowed } from './communityAccessPolicy.js'
import { PERMANENT_MEMBER_IDS } from './subscriptionAutomationPolicy.js'
import { preciseMoscowTime } from './subscriptionAccess.js'
import { chargeAttemptAt, chargeFailureDetails, nextProdamusPayment, parseProdamusDate } from './prodamusTiming.js'

const id = value => String(value ?? '').trim()
const paymentsOf = card => (card.payments || []).filter(p => !p.estimated && Number(p.amount) > 0 && Number(p.at) > 0)
const paidCard = card => card.paid && !card.ownerAccess && !card.lifetime && !card.complimentary && !card.eventGift
const msk = value => Number(value) > 0 ? preciseMoscowTime(Number(value)) : '—'
const knownSources = new Set(['bot', 'website', 'prodamus'])
const residentCancellation = card => card.cancellation?.confirmed === true &&
  knownSources.has(card.cancellation.source) &&
  (card.cancellation.source !== 'prodamus' || card.providerCancellation?.actor === 'resident')
const monthDate = (y, m) => Date.UTC(y, m, 1) - 3 * 3600_000

export function reconcileResidentRenewals({ cards, users = [], journal, deadlines = [], month, now = Date.now() }) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month || '')) throw Error('Укажите месяц в формате ГГГГ-ММ.')
  const [year, number] = month.split('-').map(Number)
  const from = monthDate(year, number - 1), until = monthDate(year, number)
  const inMonth = time => Number(time) >= from && Number(time) < until && Number(time) <= now
  const profiles = new Map(), events = []
  function connect(profile, telegram) {
    if (!profile || !telegram) return
    if (!profiles.has(profile)) profiles.set(profile, new Set())
    profiles.get(profile).add(telegram)
  }
  for (const card of cards) connect(id(card.prodamusProfileId), id(card.tgUserId))
  for (const line of journal.split('\n')) {
    if (!line.trim()) continue
    const row = JSON.parse(line)
    const body = row?.body, sub = body?.subscription
    if (row?.verified !== true || !sub || !(row.receivedAt > 0 && row.receivedAt <= now) || /^TEST-/.test(id(body.order_id))) continue
    const profile = id(sub.profile_id), telegram = id(body.tg_user_id)
    connect(profile, telegram)
    const success = body.payment_status === 'success' && Number(body.sum ?? sub.cost) > 0
    const failed = body.payment_status !== 'success' && sub.notification_code === 'auto_payment'
    const at = failed ? chargeAttemptAt(body, { allowEventDate: false }) : parseProdamusDate(body.date)
    if (!(at > 0 && at <= now && at <= Number(row.receivedAt) + 60_000)) continue
    if (success || failed || sub.type === 'action') events.push({ profile, telegram, plan: id(sub.id), sub, body, at, success, failed })
  }

  function person(telegram, profile) {
    const related = profiles.get(profile)
    if (related?.size > 1 || (telegram && related?.size && !related.has(telegram))) return ''
    if (telegram || related?.size === 1) return 't:' + (telegram || [...related][0])
    return profile ? 'p:' + profile : ''
  }
  const bot = new Map(users.map(user => [id(user.id), user]))
  const groups = Map.groupBy(cards, card => person(id(card.tgUserId), id(card.prodamusProfileId)) || 'unknown:' + card.token)
  const evidence = Map.groupBy(events, e => person(e.telegram, e.profile))
  const output = []
  for (const [key, related] of groups) {
    const dueCards = related.filter(card => paidCard(card) && !card.oneTime && !card.supersededBy && inMonth(card.nextPaymentAt))
    const cancellations = related.filter(card => residentCancellation(card) && inMonth(card.cancellation.confirmedAt))
    if (!dueCards.length && !cancellations.length) continue

    const telegram = key.startsWith('t:') ? key.slice(2) : ''
    const user = bot.get(telegram)
    const ledger = related.filter(paidCard).flatMap(paymentsOf).filter(p => Number(p.at) <= now)
    const history = evidence.get(key) || []
    const lastPayment = [...ledger, ...history.filter(e => e.success).map(e => ({ at: e.at, amount: Number(e.body.sum ?? e.sub.cost) }))]
      .sort((a, b) => Number(b.at) - Number(a.at))[0]
    const protectedAccess = PERMANENT_MEMBER_IDS.includes(telegram) ||
      related.some(c => c.lifetime || ownerAccessAllowed(c, now))
    const deadline = deadlines.find(row => id(row.telegramId) === telegram)
    const latestDue = Math.max(0, ...dueCards.map(c => Number(c.nextPaymentAt)))
    const paidLater = latestDue > 0 && Number(lastPayment?.at) >= latestDue
    const details = dueCards.map(card => {
      const due = Number(card.nextPaymentAt)
      const payment = paymentsOf(card).sort((a, b) => Number(b.at) - Number(a.at))[0]
      const profile = id(card.prodamusProfileId), plan = id(payment?.subscriptionId)
      // Do not treat a retry or stop for another contract as an event for this card.
      const matches = e => profile && plan && e.profile === profile && e.plan === plan
      const action = history.filter(e => matches(e) && e.sub.type === 'action' &&
        ['active', 'active_user', 'active_manager'].some(k => ['0', '1'].includes(id(e.sub[k]))))
        .sort((a, b) => b.at - a.at)[0]
      const inactive = action && ['active', 'active_user', 'active_manager'].some(k => id(action.sub[k]) === '0')
      const cancelled = card.status === 'cancelled' || card.cancellation?.confirmed === true
      const reactivated = action?.sub.action_code === 'reactivation' && !inactive &&
        action.at > Math.max(Number(card.cancelledAt) || 0, Number(card.cancellation?.confirmedAt) || 0)
      const providerStopped = card.billingProvider?.verified === true && card.billingProvider.period === due && card.billingProvider.inactive
      const stopped = Boolean(inactive || (!reactivated && (cancelled || providerStopped)))
      const closed = Number(card.accessClosedFor) === due || Number(card.manualAccessClosedFor) === due ||
        (deadline?.state === 'closed' && Number(deadline.closedAt) >= due)
      const failure = history.filter(e => matches(e) && e.failed && e.at >= due).sort((a, b) => b.at - a.at)[0]
      const stored = card.lastChargeFailure
      const local = stored?.verified && stored.dueAt === due && stored.eventAt >= due && stored.eventAt <= now
        ? { code: stored.code, attempt: stored.attempt, last: stored.last } : null
      const failed = failure ? chargeFailureDetails(failure.body) : local
      const retry = failure && !failed.last ? nextProdamusPayment(failure.sub, failure.at) : null
      return { due, closed, stopped, failed, retry: retry > now ? retry : null }
    })
    let result = 'Нужна сверка договора и оплаты'
    if (key.startsWith('unknown:')) result = 'Нужна сверка личности'
    else if (paidLater) result = 'Оплата после срока подтверждена'
    else if (!details.length || details.every(d => d.stopped)) result = 'Автопродление отключено'
    else if (details.every(d => d.stopped || d.closed)) result = 'Доступ закрыт. Проверить договор в Prodamus'
    else if (protectedAccess) result = 'Особые условия доступа. Оплату проверять отдельно'
    else if (details.some(d => !d.stopped && !d.closed && d.retry)) result = 'Prodamus назначил повторную попытку'
    else if (details.some(d => !d.stopped && !d.closed && d.failed)) result = 'Отказ подтверждён. Новой оплаты не найдено'

    const card = dueCards[0] || cancellations[0]
    output.push({
      'Имя': [user?.firstName, user?.lastName].filter(Boolean).join(' ') || card.name || '—',
      'Telegram': user?.username || card.telegram || '—',
      'ID Telegram': telegram || '—',
      'Профиль Prodamus': id(card.prodamusProfileId) || '—',
      'Сроки (МСК)': details.map(d => msk(d.due)).join(' / ') || '—',
      'Последняя оплата': lastPayment ? msk(lastPayment.at) + ', ' + lastPayment.amount + ' ₽' : '—',
      'Сам отменил в этом месяце': cancellations.length ? 'Да' : 'Нет подтверждения',
      'Особый доступ': protectedAccess ? 'Да' : '—',
      'Подтверждённый отказ': details.filter(d => d.failed).map(d => d.failed.code || 'код не указан').join(' / ') || '—',
      'Статус для сверки': result,
    })
  }
  return output
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const file = join(import.meta.dirname, '../data/prodamus-webhooks.jsonl')
    const rows = reconcileResidentRenewals({ cards: listJoins(), users: listBotUsers(),
      journal: readFileSync(file, 'utf8'), deadlines: createJsonStore('community-owner-deadline-20261220.json').all(),
      month: process.argv[2] })
    console.log('Сверка по карточкам, оплаченным операциям и уведомлениям Prodamus. Время московское.')
    for (const row of rows) console.log(JSON.stringify(row))
    console.log('Всего записей для сверки:', rows.length)
  } catch {
    console.error('Сверка остановлена. Проверьте месяц в формате ГГГГ-ММ и доступ к журналу Prodamus.')
    process.exitCode = 1
  }
}
