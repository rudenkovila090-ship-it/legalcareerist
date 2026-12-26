import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { renewLockedSubscription, cancelSubscription, claimRetentionOffer, retentionCheckout, fetchEvents, fetchSubscription, linkTelegram, previewCardChange, checkoutCardChange, unlinkTelegram, type CabinetEvent, type CabinetUser, type SubscriptionInfo } from '../../lib/cabinet'
import { events as catalogEvents } from '../../data/events'
import { eventStories } from '../../data/eventStories'
import { eventDateRange, eventEndTimestamp, eventTimeRange } from '../../lib/eventTime'
import { pluralRu } from '../../lib/plural'
import { TELEGRAM_BOT_USERNAME } from '../../lib/telegram'
import { Card, Chip } from './ui'
import { longDate } from './shared'
const subscriptionDate = (ts?: number | null) => ts ? new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(ts)) + ' (мск)' : '—'

// ---- Мероприятия: афиша и мои регистрации ----
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/40'

/** Ближайшие мероприятия сайта: открытые и ещё не закончившиеся, по дате. */
function upcomingEvents() {
  const now = Date.now()
  return catalogEvents
    .filter((e) => e.status === 'open' && eventEndTimestamp(e) >= now)
    .sort((a, b) => Date.parse(a.dateTime) - Date.parse(b.dateTime))
}

function PosterCard({ event }: { event: (typeof catalogEvents)[number] }) {
  const image = eventStories[event.slug]?.cardImage
  const [ru] = event.title.split(' / ')
  const place = [event.city, event.venue || event.location].filter(Boolean).join(', ')
  const picture = event.cover || image
  return <Link to={`/events/${event.slug}`} className={`group flex h-full flex-col overflow-hidden rounded-2xl border border-ink/10 bg-white ${focusRing}`}>
    <div className="h-24 shrink-0 overflow-hidden bg-gradient-to-br from-ink to-indigo-800" style={event.coverColor ? { backgroundColor: event.coverColor } : undefined}>{picture && <img src={picture} alt="" loading="lazy" className={`h-full w-full ${event.cover ? 'object-contain' : 'object-cover'}`} />}</div>
    <div className="flex flex-1 flex-col gap-2 p-3.5">
      <div className="text-[11px] text-ink/55">{eventDateRange(event)}{eventTimeRange(event) && ` · ${eventTimeRange(event)}`}</div>
      <h3 className="text-sm font-semibold leading-snug">{ru}</h3>
      {place && <p className="text-xs text-ink/55">{place}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2"><span className="rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white">{event.price === 0 ? 'Бесплатно' : event.price == null ? 'Цена не указана' : `${event.price.toLocaleString('ru-RU')} ₽`}</span><span className="text-[11px] text-ink/50">{event.externalRegistration ? 'Регистрация у организатора' : 'Подробнее и билеты'}</span></div>
    </div>
  </Link>
}

export function EventsSection() {
  const [events, setEvents] = useState<CabinetEvent[] | null>(null)
  const [failed, setFailed] = useState(false)
  const upcoming = upcomingEvents()

  useEffect(() => {
    let active = true
    fetchEvents().then((r) => {
      if (!active) return
      if (r.ok) setEvents(r.data.events)
      else setFailed(true)
    })
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="space-y-6">
      <div>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink/40">Афиша</h3>
        {upcoming.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {upcoming.map((e) => <PosterCard key={e.id} event={e} />)}
          </div>
        ) : (
          <Card>
            <p className="font-semibold">Ближайшие мероприятия скоро анонсируем</p>
            <p className="mt-1 text-sm text-ink/60">Следите за обновлениями в Telegram-боте и сообществе.</p>
          </Card>
        )}
        <Link to="/events" className={`mt-3 inline-block rounded text-sm font-medium text-gold hover:text-ink ${focusRing}`}>Все мероприятия →</Link>
      </div>

      <div>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink/40">Мои регистрации</h3>
        {failed && <p className="text-sm text-ink/50">Не удалось загрузить регистрации. Обновите страницу.</p>}
        {!failed && !events && <p className="text-sm text-ink/50">Загружаем…</p>}
        {events && events.length === 0 && (
          <Card>
            <p className="font-semibold">Регистраций пока нет</p>
            <p className="mt-1 text-sm text-ink/60">Регистрации находятся по почте кабинета, телефону или нику в Telegram, с которыми вы записывались.</p>
          </Card>
        )}
        {events && events.length > 0 && (
          <ul className="space-y-3">
            {events.map((e, i) => (
              <li data-frame key={`${e.slug}-${i}`} className="glass flex flex-wrap items-center justify-between gap-3 rounded-frame p-5">
                <div>
                  {e.slug ? <Link to={`/events/${e.slug}`} className="font-semibold hover:underline">{e.title}</Link> : <span className="font-semibold">{e.title}</span>}
                  <div className="mt-0.5 text-sm text-ink/60">{longDate(e.date)}{e.tariff ? ` · ${e.tariff}` : ''}{e.amount ? ` · ${e.amount.toLocaleString('ru-RU')} ₽` : ''}</div>
                </div>
                <Chip tone={e.attended || e.status === 'Оплачен' ? 'good' : 'muted'}>{e.status}</Chip>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

// ---- Telegram-бот ----
const SUPPORT_EMAIL = 'info@legalcareerist.ru'

const linkError = (code: string): string =>
  ({
    bad_code: 'Код не подошел: он неверный, просрочен (живет 10 минут) или уже использован. Отправьте боту /link и возьмите новый.',
    telegram_taken: `Этот Telegram уже привязан к другому кабинету. Откройте тот кабинет и отвяжите Telegram там или напишите нам: ${SUPPORT_EMAIL}`,
    already_linked: 'К этому кабинету уже привязан Telegram. Сначала отвяжите его.',
    too_many_attempts: 'Слишком много попыток. Попробуйте через 15 минут.',
    unauthorized: 'Сессия закончилась. Войдите снова.',
    network: 'Не получилось связаться с сервером. Попробуйте еще раз.',
  })[code] ?? 'Не получилось привязать Telegram. Попробуйте еще раз.'

export function TelegramSection({ user, onRefresh }: { user: CabinetUser; onRefresh: () => Promise<void> }) {
  const tg = user.telegram
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmUnlink, setConfirmUnlink] = useState(false)

  async function handleLink(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const r = await linkTelegram(code)
    if (!r.ok) {
      setBusy(false)
      setError(linkError(r.error))
      return
    }
    setCode('')
    await onRefresh()
    setBusy(false)
  }

  async function handleUnlink() {
    setBusy(true)
    setError('')
    const r = await unlinkTelegram()
    if (!r.ok) setError(linkError(r.error))
    setConfirmUnlink(false)
    await onRefresh()
    setBusy(false)
  }

  // Администратор: Telegram задан в настройках сервера, привязывать нечего.
  if (!tg.canLink) {
    return (
      <Card>
        <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${user.telegramLinked ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
          {user.telegramLinked ? 'Бот подключен' : 'Бот не подключен'}
        </span>
        <p className="mt-3 text-lg font-semibold">@{TELEGRAM_BOT_USERNAME}</p>
        <p className="mt-1 max-w-xl text-sm text-ink/60">Telegram администратора задан в настройках сервера: подписка и согласия берутся из карточки в боте.</p>
        <a href={`https://t.me/${TELEGRAM_BOT_USERNAME}`} target="_blank" rel="noreferrer" className="mt-4 inline-block rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white hover:bg-ink/90">
          Открыть бота
        </a>
      </Card>
    )
  }

  if (tg.linked) {
    return (
      <Card>
        <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Telegram привязан</span>
        <p className="mt-3 text-lg font-semibold">{tg.name || 'Ваш Telegram'}</p>
        <p className="mt-1 max-w-xl text-sm text-ink/60">
          {tg.linkedAt ? `Привязан ${longDate(tg.linkedAt)} ` : ''}Подписка и согласия берутся из вашей карточки в @{TELEGRAM_BOT_USERNAME}, бот присылает уведомления и напоминания.
          Если привязали не вы, отвяжите Telegram и смените пароль в разделе «Вход и пароль».
        </p>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a href={`https://t.me/${TELEGRAM_BOT_USERNAME}`} target="_blank" rel="noreferrer" className="rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white hover:bg-ink/90">
            Открыть бота
          </a>
          {!confirmUnlink ? (
            <button type="button" onClick={() => setConfirmUnlink(true)} className="rounded-full border border-ink/15 px-5 py-2.5 text-sm font-semibold text-ink/60 hover:text-ink">Отвязать Telegram</button>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => void handleUnlink()} className="rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">{busy ? 'Отвязываем…' : 'Да, отвязать'}</button>
              <button type="button" onClick={() => setConfirmUnlink(false)} className="text-sm font-medium text-ink/50 hover:text-ink">Отмена</button>
            </>
          )}
        </div>
        {confirmUnlink && <p className="mt-3 text-xs text-ink/50">После отвязки подписка и билеты будут находиться только по почте кабинета.</p>}
      </Card>
    )
  }

  return (
    <Card>
      <span className="inline-block rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">Telegram не привязан</span>
      <p className="mt-3 text-lg font-semibold">Привяжите Telegram по коду из бота</p>
      <p className="mt-1 max-w-xl text-sm text-ink/60">
        Тогда подписка и билеты, оформленные через бота или с другой почтой, появятся в кабинете, а бот сможет присылать уведомления. Пароль и почта при этом не меняются.
      </p>
      <ol className="mt-5 space-y-5 text-sm">
        <li>
          <p className="font-medium">1. Получите код в боте</p>
          <p className="mt-1 text-ink/60">Откройте @{TELEGRAM_BOT_USERNAME} и нажмите Start, бот пришлет код. Если бот уже открыт, отправьте ему команду /link.</p>
          <a href={`https://t.me/${TELEGRAM_BOT_USERNAME}?start=link`} target="_blank" rel="noreferrer" className="mt-3 inline-block rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white hover:bg-ink/90">
            Получить код в боте
          </a>
        </li>
        <li>
          <form onSubmit={handleLink}>
            <label htmlFor="tg-code" className="font-medium">2. Введите код из бота</label>
            <div className="mt-2 flex flex-wrap gap-3">
              <input
                id="tg-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={12}
                required
                placeholder="XXXX-XXXX"
                className="w-44 rounded-lg border border-ink/15 px-4 py-2.5 font-mono text-sm tracking-widest placeholder:text-ink/30 focus:border-ink/40 focus:outline-none"
              />
              <button type="submit" disabled={busy} className="rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white hover:bg-ink/90 disabled:opacity-60">{busy ? 'Привязываем…' : 'Привязать'}</button>
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
          </form>
        </li>
      </ol>
      <p className="mt-5 text-xs text-ink/50">Код действует 10 минут и срабатывает один раз. Никому его не сообщайте: с ним можно привязать ваш Telegram к чужому кабинету.</p>
    </Card>
  )
}

// ---- Статус: подписка на сообщество ----
const money = (n?: number | null) => (n ? `${n.toLocaleString('ru-RU')} ₽` : '—')

export function StatusSection({ user, onRefresh }: { user: CabinetUser; onRefresh: () => Promise<void> }) {
  const [sub, setSub] = useState<SubscriptionInfo | null>(null)
  const [failed, setFailed] = useState(false)
  const [panel, setPanel] = useState<'none' | 'history' | 'cancel' | 'card'>('none')
  const [reason, setReason] = useState('')
  const [reasonCode, setReasonCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ kind: 'cancel' | 'card'; text: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [cardPreview, setCardPreview] = useState<{ amount: number; months: number; startsAt: number | null } | null>(null)

  useEffect(() => {
    let active = true
    fetchSubscription().then((r) => {
      if (!active) return
      if (r.ok) setSub(r.data.subscription)
      else setFailed(true)
    })
    return () => {
      active = false
    }
  }, [])

  if (failed) return <Card><p className="text-sm text-ink/60">Не получилось загрузить данные подписки. Обновите страницу через минуту.</p></Card>
  if (!sub) return <Card><p className="text-sm text-ink/50">Загружаем…</p></Card>

  const status = sub.status
  const lifetime = status === 'lifetime'
  const active = status === 'active'
  const toggle = (next: 'history' | 'cancel' | 'card') => {
    setPanel((p) => (p === next ? 'none' : next))
    setError('')
    setCardPreview(null)
  }

  async function doRenew() {
    setBusy(true); setError('')
    const r = await renewLockedSubscription()
    setBusy(false)
    if (r.ok) window.location.assign(r.data.url)
    else setError(r.error === 'paid_access_remaining' ? 'Текущий оплаченный период еще действует. Новое оформление доступно после его окончания.' : 'Не удалось безопасно подготовить продление по прежней цене. Попробуйте позже или обратитесь в поддержку; новая оплата не создана.')
  }
  async function doCancel() {
    if (!reasonCode || (reasonCode === 'other' && !reason.trim())) { setError('Выберите причину отключения. Для варианта «Другое» напишите короткий ответ.'); return }
    setBusy(true)
    setError('')
    const r = await cancelSubscription(reason, reasonCode)
    setBusy(false)
    if (!r.ok) {
      setError(r.error === 'too_many_attempts' ? 'Слишком много попыток. Попробуйте позже или напишите в чат поддержки.' : r.error === 'already_cancelled' ? 'Подписка уже отключена. Обновите страницу.' : 'Не получилось отключить. Попробуйте еще раз или напишите в чат поддержки.')
      return
    }
    setPanel('none')
    setReason('')
    setReasonCode('')
    if (r.data.confirmed && !r.data.test) {
      setSub((prev) => (prev ? { ...prev, canCancel: false, cancelled: true, autoRenew: false, nextPayment: null } : prev))
    }
    setDone({
      kind: 'cancel',
      text: r.data.test
        ? 'Тест основателя: путь отключения пройден, подписка не изменилась.'
        : r.data.confirmed
          ? `Отключение автопродления подтверждено. Доступ к сообществу сохранится${r.data.endsAt ? ` до ${subscriptionDate(r.data.endsAt)}` : ' до конца оплаченного периода'}.`
          : 'Не удалось подтвердить отключение в платежной системе. Автопродление пока остается включенным. Попробуйте еще раз или обратитесь в чат поддержки.',
    })
    const refreshed = await fetchSubscription()
    if (refreshed.ok) setSub(refreshed.data.subscription)
    await onRefresh()
  }

  async function doRetention(action: 'claim' | 'checkout') {
    setBusy(true); setError('')
    if (action === 'checkout') {
      const result = await retentionCheckout()
      setBusy(false)
      if (result.ok) window.location.assign(result.data.url)
      else setError(result.error === 'paid_access_remaining' ? 'Текущий доступ еще действует. Новый период можно оплатить после его окончания.' : 'Не удалось подготовить оплату по персональной цене. Обратитесь в поддержку; списания не включены.')
    } else {
      const result = await claimRetentionOffer()
      setBusy(false)
      if (result.ok) setSub(prev => prev ? { ...prev, retentionOffer: result.data.offer } : prev)
      else setError('Не удалось сохранить предложение. Обновите страницу или обратитесь в поддержку.')
    }
  }

  async function copyInvite(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // буфер недоступен: ссылка видна на странице
    }
  }

  async function doCardPreview() {
    setBusy(true)
    setError('')
    const r = await previewCardChange()
    setBusy(false)
    if (!r.ok) {
      setError(r.error === 'telegram_link_required' ? 'Для самостоятельной смены карты сначала привяжите Telegram к кабинету.' : r.error === 'future_tariff_already_paid' ? 'Следующий период уже оплачен. Новую подписку оформлять не нужно.' : 'Нужно проверить прежнюю подписку и её цену. Напишите в поддержку — новую оплату мы не создавали.')
      return
    }
    setCardPreview(r.data)
  }

  async function doCardCheckout() {
    setBusy(true)
    setError('')
    const r = await checkoutCardChange()
    setBusy(false)
    if (!r.ok) {
      setError(r.error === 'provider_cancellation_unconfirmed' ? 'Не удалось подтвердить отключение старого автосписания. Новая ссылка не создана — обратитесь в поддержку.' : 'Не удалось подготовить оплату с новой карты. Проверьте подписку в поддержке перед повторной попыткой.')
      return
    }
    window.location.assign(r.data.url)
  }

  const badge =
    status === 'none' ? <Chip>Нет подписки</Chip>
    : lifetime ? <Chip tone="good">Бессрочный резидент</Chip>
    : active ? <Chip tone="good">{sub.cancelled ? 'Подписка активна, автопродление отключено' : 'Подписка активна'}</Chip>
    : <Chip tone="warn">Подписка закончилась</Chip>

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-2">{badge}</div>
        {sub.inGrace && <p className="my-3 rounded-xl bg-gold/10 p-4 text-sm">Оплата ожидается. Дополнительный доступ сохраняется до {subscriptionDate(sub.graceUntil)}. Закрепленная цена: {money(sub.lockedPrice)}.</p>}
        {sub.retentionOffer && <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <h3 className="font-semibold">{sub.retentionOffer.redeemed ? 'Ваша персональная цена сохранена' : 'Оставайтесь за 500 ₽ в месяц'}</h3>
          <p className="mt-2 text-sm">{money(sub.retentionOffer.amount)} в месяц вместо {money(sub.retentionOffer.baseAmount)}. Цена действует на последующие оплаты и сохраняется после перерыва. Повторная отмена не снижает ее еще раз.</p>
          <p className="mt-2 text-sm">{sub.retentionOffer.claimed ? 'Предложение сохранено. ' : ''}Автопродление остается отключенным. {sub.retentionOffer.canCheckout ? 'Оплату и условия автопродления вы подтвердите на странице Prodamus.' : `Новый период можно оплатить после ${subscriptionDate(sub.retentionOffer.checkoutAt)}.`}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!sub.retentionOffer.claimed && <button type="button" disabled={busy} onClick={() => void doRetention('claim')} className="rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">Сохранить цену {money(sub.retentionOffer.amount)}</button>}
            {sub.retentionOffer.canCheckout && <button type="button" disabled={busy} onClick={() => void doRetention('checkout')} className="rounded-full border border-ink/20 px-5 py-2 text-sm font-semibold disabled:opacity-60">Вернуться за {money(sub.retentionOffer.amount)}</button>}
          </div>
        </div>}
        {status === 'none' ? (
          <>
            <p className="mt-3 text-lg font-semibold">Вы пока не резидент сообщества</p>
            <p className="mt-1 text-sm text-ink/60">
              Резидентом можно стать на странице сообщества.
              {!user.telegramLinked && ` Если подписка уже оформлена, привяжите Telegram или откройте @${TELEGRAM_BOT_USERNAME} и нажмите Start: тогда она появится здесь.`}
            </p>
            <a href="/community#join" className="mt-4 inline-block rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white hover:bg-ink/90">Выбрать тариф</a>
          </>
        ) : (
          <>
            <p className="mt-3 text-lg font-semibold">
              {lifetime ? 'Подписка бессрочная' : active ? `Оплаченный период до ${subscriptionDate(sub.until)}` : `Подписка закончилась ${subscriptionDate(sub.until)}`}
            </p>
            {active && typeof sub.daysLeft === 'number' && <p className="mt-1 text-sm text-ink/60">Осталось {sub.daysLeft} {pluralRu(sub.daysLeft, ['день', 'дня', 'дней'])}</p>}
            <dl className="mt-5 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
              <Fact label="Тариф" value={sub.tariff ?? '—'} note={!lifetime && sub.price ? `${money(sub.price)}${sub.period ? ` за ${sub.period}` : ''}` : undefined} />
              <Fact label="Статус" value={lifetime ? 'Активна, без списаний' : active ? (sub.cancelled ? 'Активна до конца периода' : 'Активна') : 'Закончилась'} />
              <Fact label={active ? 'Действует до' : 'Закончилась'} value={lifetime ? (sub.until ? subscriptionDate(sub.until) : 'Бессрочно') : subscriptionDate(sub.until)} />
              <Fact
                label="Следующее списание"
                value={sub.nextPayment ? subscriptionDate(sub.nextPayment) : '—'}
                note={sub.nextPayment ? money(sub.price) : lifetime ? 'списаний нет' : sub.oneTime ? 'разовая подписка, без автопродления' : sub.cancelled ? 'автопродление отключено' : undefined}
              />
              {sub.since && <Fact label="Резидент с" value={subscriptionDate(sub.since)} />}
            </dl>

            {active && !lifetime && sub.invite && (
              <div className="mt-6 rounded-lg border border-ink/10 p-4">
                <h3 className="text-sm font-semibold">Ссылка на вступление в закрытый чат</h3>
                <p className="mt-1 text-sm text-ink/70">
                  {sub.joined ? `Вы в закрытом чате${sub.joinedAt ? ` с ${longDate(sub.joinedAt)}` : ''}. Ссылка нужна, только если вышли из чата и хотите вернуться. ` : ''}
                  Подайте заявку по ссылке, и бот одобрит ее автоматически: подписка у вас оплачена.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2.5">
                  <a href={sub.invite.url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white hover:bg-ink/90">Вступить в сообщество</a>
                  <button type="button" onClick={() => void copyInvite(sub.invite!.url)} className="rounded-full border border-ink/15 px-5 py-2 text-sm font-semibold text-ink/70 hover:text-ink">{copied ? 'Скопировано' : 'Скопировать ссылку'}</button>
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-2.5">
              <ActionButton on={panel === 'history'} onClick={() => toggle('history')}>История оплат</ActionButton>
              {sub.canCancel && <ActionButton on={panel === 'cancel'} onClick={() => toggle('cancel')} danger>Отключить автопродление</ActionButton>}
              {!lifetime && <ActionButton on={panel === 'card'} onClick={() => toggle('card')}>Сменить карту</ActionButton>}
              {!sub.retentionOffer && sub.canRenewNow && (status === 'ended' || sub.inGrace || sub.cancelled || sub.oneTime) && (sub.canRenewLocked
                ? <button type="button" disabled={busy} onClick={() => void doRenew()} className="rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">Продлить по прежней цене {money(sub.lockedPrice)}</button>
                : <Link to="/cabinet/support" className="font-semibold underline">Проверить прежнюю цену в поддержке</Link>)}
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            </div>
          </>
        )}

        {done && (
          <p role="status" className={`mt-4 rounded-xl px-4 py-3 text-sm ${done.kind === 'cancel' ? 'bg-emerald-50 text-emerald-800' : 'bg-ink/[0.05] text-ink/80'}`}>
            {done.text} {done.kind === 'card' && <Link to="/cabinet/support" className="font-semibold underline">Открыть чат</Link>}
          </p>
        )}

        {panel === 'history' && (
          <div className="mt-5 rounded-lg border border-ink/10 p-4">
            <h3 className="text-sm font-semibold">История оплат</h3>
            {sub.payments.length === 0 ? (
              <p className="mt-2 text-sm text-ink/60">Оплат пока нет.</p>
            ) : (
              <ul className="mt-2 divide-y divide-ink/10">
                {sub.payments.map((p, i) => (
                  <li key={`${p.paidAt}-${i}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span>{p.paidAt ? longDate(p.paidAt) : 'Дата неизвестна'}</span>
                    <span className="font-semibold tabular-nums">{p.amount ? money(p.amount) : '—'}{p.estimated && <span className="ml-1 font-normal text-ink/40" title="Сумма оценочная: перенесена из прежней системы">≈</span>}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-ink/50">Чек каждой оплаты приходит на почту, указанную при оплате.</p>
          </div>
        )}

        {panel === 'cancel' && (
          <div className="mt-5 rounded-lg border border-red-200 bg-red-50/50 p-4">
            <h3 className="text-sm font-semibold">Отключить автопродление?</h3>
            <p className="mt-1 text-sm text-ink/70">После подтверждения Prodamus автопродление будет отключено. Доступ сохранится до {subscriptionDate(sub.cancellationEndsAt ?? sub.until)}. Выберите причину и подтвердите отключение.</p>
            <label htmlFor="cancel-reason-code" className="mt-3 block text-sm font-medium text-ink/80">Почему отключаете? Выберите один вариант</label>
            <select id="cancel-reason-code" required value={reasonCode} onChange={e => { setReasonCode(e.target.value); setError('') }} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white px-4 py-3 text-base sm:text-sm">
              <option value="">Выберите причину</option><option value="price">Дорого</option><option value="time">Нет времени</option><option value="content">Не подошел формат</option><option value="payment">Проблема с оплатой</option><option value="other">Другое</option>
            </select>
            {reasonCode === 'other' && <><label htmlFor="cancel-reason" className="mt-3 block text-sm font-medium">Напишите коротко причину</label><textarea id="cancel-reason" required value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} className="mt-1.5 w-full rounded-xl border border-ink/15 bg-white px-4 py-3 text-base focus:border-ink/40 focus:outline-none sm:text-sm" /></>}
            {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button type="button" disabled={busy || !reasonCode || (reasonCode === 'other' && !reason.trim())} onClick={() => void doCancel()} className="rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">{busy ? 'Отключаем…' : 'Подтвердить отключение'}</button>
              <button type="button" onClick={() => setPanel('none')} className="rounded-full border border-ink/15 px-5 py-2 text-sm font-semibold text-ink/70 hover:text-ink">Не отключать</button>
            </div>
          </div>
        )}

        {panel === 'card' && (
          <div className="mt-5 rounded-lg border border-ink/10 p-4">
            <h3 className="text-sm font-semibold">Сменить карту для списаний</h3>
            <p className="mt-1 text-sm text-ink/70">Карту в действующей подписке Prodamus заменить нельзя. Мы проверим вашу закреплённую цену, отключим прежнее автосписание после подтверждения и откроем оплату с новой карты. Номер карты и банковские коды здесь не вводите.</p>
            {cardPreview && <p className="mt-3 text-sm text-ink/80">Списание с новой карты: <strong>{cardPreview.amount.toLocaleString('ru-RU')} ₽</strong> за {cardPreview.months} мес. Новый оплаченный период начнётся {cardPreview.startsAt ? subscriptionDate(cardPreview.startsAt) : 'после подтверждения оплаты'}. Старый оплаченный срок сохраняется. После подтверждения прежнее автосписание будет отключено, даже если вы не завершите новую оплату.</p>}
            {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button type="button" disabled={busy} onClick={() => void (cardPreview ? doCardCheckout() : doCardPreview())} className="rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white hover:bg-ink/90 disabled:opacity-60">{busy ? 'Проверяем…' : cardPreview ? 'Подтвердить и перейти к оплате' : 'Проверить условия'}</button>
              {error && <Link to="/cabinet/support" className="rounded-full border border-ink/15 px-5 py-2 text-sm font-semibold text-ink/70 hover:text-ink">Поддержка</Link>}
              <button type="button" onClick={() => setPanel('none')} className="rounded-full border border-ink/15 px-5 py-2 text-sm font-semibold text-ink/70 hover:text-ink">Отмена</button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-ink/50">{label}</dt>
      <dd className="font-semibold">{value}</dd>
      {note && <dd className="text-xs text-ink/50">{note}</dd>}
    </div>
  )
}

function ActionButton({ on, danger, onClick, children }: { on: boolean; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  const base = 'rounded-full border px-5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink/40'
  const tone = danger
    ? on ? 'border-red-600 bg-red-600 text-white' : 'border-red-200 text-red-700 hover:bg-red-50'
    : on ? 'border-ink bg-ink text-white' : 'border-ink/15 text-ink/70 hover:text-ink'
  return <button type="button" aria-pressed={on} onClick={onClick} className={`${base} ${tone}`}>{children}</button>
}
