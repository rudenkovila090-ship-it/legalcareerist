import { eventPriceText } from '../../lib/eventFormat'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { events } from '../../data/events'
import { getPhotoReport } from '../../data/photoReports'
import RelatedContentBlock from '../../components/RelatedContentBlock'
import { getRelatedContent } from '../../lib/related'
import { submitLead, pingEventRegistrationClick , leadSubmissionId, withLeadSubmission } from '../../lib/leadFormCompatibility'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useSocialMeta } from '../../lib/useSocialMeta'
import { useNoindex } from '../../lib/pageMeta'
import PhoneInput from '../../components/PhoneInput'
import LeadSuccessCard from '../../components/LeadSuccessCard'
import EventsFooter from './EventsFooter'
import { SPECIALIZATIONS, INDUSTRIES, type EventTariff } from '../../types'
import { registerForEvent } from '../../lib/eventRegistrations'
import { isFavoriteEvent, toggleFavoriteEvent } from '../../lib/eventFavorites'
import { useEventViews } from '../../lib/useEventViews'
import { getUtm } from '../../lib/utm'
import { eventDateRange, eventTimeRange } from '../../lib/eventTime'
import { eventFormatText } from '../../lib/eventFormat'
import HowHeardField from '../../components/HowHeardField'
import { pluralRu } from '../../lib/plural'
import { eventStories } from '../../data/eventStories'
import { NoirHero, NoirIntro, NoirFacts, NoirAudience, NoirStory, NoirFamily, NoirProgram, NoirSpeakers, NoirNewspaper } from './NoirSections'
import { useNoirScroll } from '../../lib/useNoirScroll'
import ScrollCylinder from '../../components/noir/ScrollCylinder'
import SoundToggle from '../../components/noir/SoundToggle'
import TicketReceipt from '../../components/noir/TicketReceipt'
import CityMap from '../../components/noir/CityMap'
import { NoirGrain } from '../../components/noir/NoirAmbient'
import { useTicketReceipt } from '../../lib/useTicketReceipt'
import { usePaymentGoal } from '../../lib/paymentGoal'
import ConsentCheck from '../../components/ConsentCheck'
import { consentOf } from '../../lib/consent'

const specLabel = new Map(SPECIALIZATIONS.map((s) => [s.id, s.label]))
const industryLabel = new Map(INDUSTRIES.map((i) => [i.id, i.label]))

const eventTypeLabel = { conference: 'Ключевое мероприятие', webinar: 'Вебинар', breakfast: 'Бизнес-завтрак', intensive: 'Интенсив', tour: 'Экскурсия', internship: 'Стажировка', championship: 'Кейс-чемпионат', meeting: 'Бизнес-встреча', course: 'Курс' }

// Крупный фон-афиша вверху детальной страницы — тот же принцип цветового
// кодирования по типу, что и на карточке в афише (posterTone в
// EventsHome.tsx), но не импортируется оттуда, чтобы не тянуть в чанк
// детальной страницы весь список мероприятий и фильтры.
const posterTone: Record<string, string> = {
  conference: 'from-ink to-[#1a2536]',
  webinar: 'from-gold to-ink',
  breakfast: 'from-gold-light to-gold',
  intensive: 'from-ink to-gold',
  tour: 'from-gold-light to-ink',
  internship: 'from-gold-light via-gold to-ink',
  championship: 'from-ink via-gold to-ink',
  meeting: 'from-[#5b20b8] via-[#5017a6] to-[#30105e]',
  course: 'from-ink via-gold to-[#344b70]',
}

function initials(name: string) {
  return name.split(' ').map((p) => p[0]).join('').toUpperCase()
}

// Иконки для карточек «Что вы получите после мероприятия» — по порядку
// пунктов takeaways (запись, чек-лист/материал, доступ к сообществу).
// Минималистичные, тот же стиль обводки (stroke, viewBox 24×24), что и
// иконки на других страницах сайта.
function IconPlay() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5l6 3.5-6 3.5v-7z" />
    </svg>
  )
}
function IconChecklist() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <rect x="4.5" y="3.5" width="15" height="17" rx="2" />
      <path d="M8 8.5l1.3 1.3L11.5 7.5M8 15l1.3 1.3L11.5 14M14 8.5h5.5M14 15h5.5" />
    </svg>
  )
}
function IconChat() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M4 5.5h16v10H9l-4 3.5v-3.5H4z" />
      <circle cx="9" cy="10.5" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="12" cy="10.5" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10.5" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  )
}
const takeawayIcons = [IconPlay, IconChecklist, IconChat]

function IconHeart({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <path d="M12 20.5s-7.5-4.6-9.5-9C1 8 2.5 4.5 6 4.5c2 0 3.4 1 4.5 2.5C11.6 5.5 13 4.5 15 4.5c3.5 0 5 3.5 3.5 7-2 4.4-9.5 9-9.5 9Z" />
    </svg>
  )
}
function IconTelegram() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
      <path d="M21.5 3.5 2.7 11c-.9.36-.9 1.63.02 1.96l4.5 1.62 1.75 5.62c.24.77 1.22.98 1.76.38l2.4-2.65 4.5 3.34c.72.53 1.75.15 1.95-.72l3.4-15.1c.22-.98-.75-1.8-1.68-1.94Z" />
    </svg>
  )
}
function IconVk() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
      <path d="M13.2 17.8c-4.9 0-7.7-3.4-7.8-8.9h2.5c.1 4 1.8 5.7 3.2 6V8.9h2.4v3.5c1.3-.14 2.7-1.7 3.2-3.5h2.4c-.36 2.2-2 3.9-3.1 4.6 1.1.55 3 2 3.7 4.3h-2.6c-.5-1.7-1.8-3-3.6-3.2v3.2Z" />
    </svg>
  )
}
function IconLink() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <path d="M9.5 14.5 14.5 9.5" />
      <path d="M11.5 6.5 13 5a3.5 3.5 0 0 1 5 5l-1.5 1.5" />
      <path d="M12.5 17.5 11 19a3.5 3.5 0 0 1-5-5l1.5-1.5" />
    </svg>
  )
}

/** «Поделиться» — Telegram/VK по прямым ссылкам-шарерам + копирование
 *  ссылки на страницу. Без внешних SDK — просто sharer-URL, как у большинства сайтов. */
function ShareButtons({ title }: { title: string }) {
  const [copied, setCopied] = useState(false)
  const url = typeof window !== 'undefined' ? window.location.href : ''
  const encodedUrl = encodeURIComponent(url)
  const encodedTitle = encodeURIComponent(title)

  function handleCopy() {
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }).catch(() => {})
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs text-white/50">Поделиться:</span>
      <a
        href={`https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}`}
        target="_blank"
        rel="noreferrer"
        aria-label="Поделиться в Telegram"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/30 text-white hover:bg-white/10"
      >
        <IconTelegram />
      </a>
      <a
        href={`https://vk.com/share.php?url=${encodedUrl}&title=${encodedTitle}`}
        target="_blank"
        rel="noreferrer"
        aria-label="Поделиться в VK"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/30 text-white hover:bg-white/10"
      >
        <IconVk />
      </a>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Скопировать ссылку"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/30 text-white hover:bg-white/10"
      >
        <IconLink />
      </button>
      {copied && <span className="text-xs text-white/70">Ссылка скопирована</span>}
    </div>
  )
}

function ticketFormError(code: unknown, fallback = 'Не получилось перейти к оплате. Проверьте соединение и попробуйте еще раз. Заполненные поля сохранены.'): string {
  switch (code) {
    case 'demo_only': case 'demo_shared_account': return 'В демо-кабинете реальные покупки отключены. Для покупки откройте эту страницу в приватном окне браузера или выйдите из демо-кабинета.'
    case 'unknown_event': case 'not_for_sale': case 'unknown_tariff': return 'Не удалось подтвердить доступность билета. Обновите страницу. Если ошибка повторится, обратитесь к организатору.'
    case 'consent_required': return 'Подтвердите ознакомление с политикой и согласие на обработку персональных данных.'
    case 'email_required': return 'Укажите действующую почту — на нее придет билет.'
    case 'name_required': return 'Укажите имя участника.'
    case 'invalid_promo': return 'Такого промокода нет или он больше не действует.'
    default: return fallback
  }
}

export default function EventDetail() {
  const { slug } = useParams()
  const event = events.find((e) => e.slug === slug)
  useDocumentTitle(event?.title ?? 'Мероприятие не найдено')
  useSocialMeta({ title: event?.title, description: event?.description, path: slug ? `/events/${slug}` : undefined })
  useNoindex(!event)
  const views = useEventViews(slug ?? '')
  // Авторское оформление мероприятия (тёмная тема и блоки сюжета) — если для него есть запись в eventStories.
  const story = slug ? eventStories[slug] : undefined
  const noirRef = useRef<HTMLDivElement>(null)
  useNoirScroll(noirRef, Boolean(story))

  const [tariffId, setTariffId] = useState<EventTariff['id']>(event?.tariffs[0]?.id ?? 'light')
  const [form, setForm] = useState({ fio: '', phone: '', email: '', telegram: '', howHeard: '' })
  const [registered, setRegistered] = useState(false)
  const [paying, setPaying] = useState(false)
  // Промокод: цену со скидкой считает сервер (/api/event/:slug/promo), здесь только показываем итог.
  const [promoInput, setPromoInput] = useState('')
  const [promo, setPromo] = useState<{ code: string; label: string; price: number; discount: number } | null>(null)
  const [promoError, setPromoError] = useState('')
  const [promoChecking, setPromoChecking] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)
  // Prodamus возвращает сюда после оплаты (urlSuccess ?paid=1) — показываем подтверждение.
  const [searchParams] = useSearchParams()
  const justPaid = searchParams.get('paid') === '1'
  // Токен заказа из ссылки возврата: по нему сервер подтверждает оплату, и тогда уходит цель pay_ticket (src/lib/paymentGoal.ts).
  usePaymentGoal('ticket', justPaid ? searchParams.get('t') : null)
  // Оформление вечера с «печатающимся» чеком: показываем его, как только сервер подтвердит оплату (по тому же токену).
  const receipt = useTicketReceipt(story && justPaid ? searchParams.get('t') : null)
  const [receiptOpen, setReceiptOpen] = useState(true)
  // Скачать именной билет (PDF): есть только у мероприятий, для которых сервер умеет его рисовать (ответ чека: hasTicket).
  const ticketToken = justPaid ? searchParams.get('t') : null
  const ticketDownloadUrl = receipt.state === 'paid' && receipt.ticket?.hasTicket && ticketToken ? `/api/ticket/pdf?token=${ticketToken}` : undefined
  const receiptEvent = event && story ? {
    title: event.title,
    tagline: story.tagline,
    dateText: new Date(event.dateTime).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow' }).replace(/\s*г\.$/, ''),
    timeText: eventTimeRange(event),
    place: [event.city, story.venue].filter(Boolean).join(', '),
    chat: event.participantsChat,
  } : null
  // Вернулись с оплаты — показываем блок с подтверждением (на телефоне он внизу страницы, иначе его не заметить).
  useEffect(() => {
    if (!justPaid) return
    const timer = window.setTimeout(() => document.getElementById('register')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 900)
    return () => window.clearTimeout(timer)
  }, [justPaid])
  const [favorite, setFavorite] = useState(() => (event ? isFavoriteEvent(event.id) : false))

  async function applyPromoCode(tariffForPromo: EventTariff['id']): Promise<boolean> {
    if (!event) return false
    const code = promoInput.trim()
    if (!code) return true
    setPromoChecking(true)
    setPromoError('')
    try {
      const res = await fetch(`/api/event/${event.slug}/promo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, tariffId: tariffForPromo }) })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        setPromo(null)
        setPromoError(ticketFormError(data.error, res.status === 429 ? 'Слишком много попыток. Попробуйте через несколько минут.' : 'Такого промокода нет или он больше не действует.'))
        return false
      }
      setPromo({ code: data.code, label: data.label, price: data.price, discount: data.discount })
      return true
    } catch {
      setPromoError('Не получилось проверить промокод. Попробуйте еще раз.')
      return false
    } finally {
      setPromoChecking(false)
    }
  }

  function handleToggleFavorite() {
    if (!event) return
    setFavorite(toggleFavoriteEvent(event.id).includes(event.id))
  }

  // «Стать партнером мероприятия» — лид-заявка: пока просто уведомление,
  // что такой-то человек из такой-то компании хочет стать партнером
  // именно этого мероприятия (без логики согласования/статусов).
  const [partnerForm, setPartnerForm] = useState({ fio: '', company: '', phone: '', email: '', howHeard: '' })
  const [partnerSent, setPartnerSent] = useState(false)

  if (!event) {
    return (
      <div>
        <div className="container-page py-16">
          <h1 className="text-2xl font-semibold">Мероприятие не найдено</h1>
          <p className="mt-3"><Link className="underline" to="/events">Все мероприятия</Link></p>
        </div>
        <EventsFooter />
      </div>
    )
  }

  // Только мероприятия и база знаний — без вакансий.
  const related = getRelatedContent(event, 'event', event.id).filter((r) => r.type !== 'vacancy')
  const tariff = event.tariffs.find((t) => t.id === tariffId) ?? event.tariffs[0]

  function scrollToRegister() {
    document.getElementById('register')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault()
    const consent = consentOf(e)
    if (!event || event.status !== 'open' || paying) return
    if (!form.fio.trim() || (!form.phone.trim() && !form.email.trim())) return
    // Платный билет: сервер заводит регистрацию «ждёт оплаты» и отдаёт ссылку Prodamus;
    // оплату фиксирует вебхук (статус «Оплатил», письмо участнику, уведомление админу).
    if (tariff.price > 0 && (!event.registrationLink || event.collectTicketLead)) {
      setPaying(true)
      setPayError(null)
      // Ввели промокод, но не нажали «Применить» — проверяем сами; неверный код не даём «молча» проигнорировать.
      if (promoInput.trim() && !promo && !(await applyPromoCode(tariff.id))) {
        setPaying(false)
        return
      }
      try {
        const res = await fetch(`/api/event/${event.slug}/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tariffId: tariff.id, name: form.fio, phone: form.phone, email: form.email, telegram: form.telegram, howHeard: form.howHeard, promoCode: promo?.code, utm: getUtm(), consent }),
        })
        const data = await res.json()
        if (!res.ok || !data.ok || !data.url) {
          setPayError(typeof data.error === 'string' ? data.error : 'checkout_failed')
          setPaying(false)
          return
        }
        registerForEvent(event.id, event.title)
        window.location.assign(data.url)
      } catch {
        setPaying(false)
        setPayError('checkout_failed')
      }
      return
    }
    await submitLead({
      requestId: leadSubmissionId(e),
      sourceBlock: 'events',
      formType: 'event_registration',
      name: form.fio,
      contact: [form.phone, form.email, form.telegram].filter(Boolean).join(' / '),
      phone: form.phone || undefined,
      email: form.email || undefined,
      telegram: form.telegram || undefined,
      howHeard: form.howHeard,
      interest: [event.title, tariff.name],
      eventSlug: event.slug,
      consent,
    })
    registerForEvent(event.id, event.title)
    setRegistered(true)
  }

  async function handlePartnerSubmit(e: FormEvent) {
    e.preventDefault()
    const consent = consentOf(e)
    if (!event) return
    if (!partnerForm.fio.trim() || !partnerForm.company.trim() || (!partnerForm.phone.trim() && !partnerForm.email.trim())) return
    await submitLead({
      requestId: leadSubmissionId(e),
      sourceBlock: 'events',
      formType: 'event_partner_application',
      name: partnerForm.fio,
      contact: [partnerForm.phone, partnerForm.email].filter(Boolean).join(' / '),
      phone: partnerForm.phone || undefined,
      email: partnerForm.email || undefined,
      howHeard: partnerForm.howHeard,
      interest: [event.title, partnerForm.company],
      eventSlug: event.slug,
      company: partnerForm.company,
      consent,
    })
    setPartnerSent(true)
  }

  return (
    <div className={story ? '' : 'pb-12'}>
      <div ref={noirRef} className={story ? 'theme-noir pb-16' : ''}>
        {story && (
          <>
            <CityMap />
            <NoirGrain />
            <ScrollCylinder />
            <SoundToggle />
            {receiptOpen && receiptEvent && (receipt.state === 'checking' || receipt.state === 'timeout' || receipt.state === 'paid') && (
              <TicketReceipt state={receipt.state} ticket={receipt.ticket} event={receiptEvent} downloadUrl={ticketDownloadUrl} onClose={() => setReceiptOpen(false)} />
            )}
          </>
        )}
      <div className="container-page pt-8">
        <Link to="/events" className="text-sm text-ink/50 hover:text-ink">← Все мероприятия</Link>
      </div>

      {/* Большой фон-афиша: дата, время по Москве, название, описание в два
          предложения, «Сфера» с тегами специализации/отрасли и кнопка
          «Записаться» — скроллит к блоку регистрации ниже. */}
      {story ? (
        <NoirHero
          event={event}
          story={story}
          onBuy={scrollToRegister}
          share={<ShareButtons title={event.title} />}
          views={views !== null ? `${views} ${pluralRu(views, ['просмотр', 'просмотра', 'просмотров'])}` : null}
        />
      ) : (
      <div className={`mt-4 bg-gradient-to-br p-10 text-white sm:p-14 ${posterTone[event.type] ?? posterTone.webinar}`}>
        <div className="container-page">
          <div className={event.cover ? 'grid items-center gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-12' : ''}>
          <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium uppercase tracking-wide text-white/70">{eventTypeLabel[event.type]}</span>
            {event.ageLimit && <span className="rounded-full border border-white/30 px-2.5 py-1 text-xs font-semibold">{event.ageLimit}+</span>}
            {event.partner && (
              <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium">Партнер: {event.partner}</span>
            )}
            {event.international && (
              <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium">Международное</span>
            )}
            {event.language === 'en' && (
              <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium">На английском</span>
            )}
          </div>
          {/* Дата/время/формат — самый заметный акцент на афише: крупнее и
              ярче обычного текста (не text-white/80, а сплошной белый,
              жирным), разделитель — вертикальная линия, не точка. */}
          <div className="mt-5 flex flex-wrap items-center gap-3 text-xl font-bold text-white sm:text-2xl">
            <span>{eventDateRange(event)}</span>
            {eventTimeRange(event) && <>
              <span className="h-6 w-px shrink-0 bg-white/40" aria-hidden="true" />
              <span>{eventTimeRange(event)} по Москве</span>
            </>}
            <span className="h-6 w-px shrink-0 bg-white/40" aria-hidden="true" />
            <span>{eventFormatText(event)}</span>
          </div>
          {/* Без max-w — заголовок и описание растянуты на всю ширину афиши,
              иначе строка обрывается посреди слова («…Карьера в M&A» уходило
              переносом на новую строку некрасиво). */}
          <h1 className="mt-3 text-3xl font-semibold sm:text-4xl">{event.title}</h1>
          {event.description && event.description.split('\n\n').map((para) => <p key={para} className="mt-4 text-white/80">{para}</p>)}

          {/* Свои пилюли, не общий TagRow — тот рассчитан на светлый фон
              (bg-ink/5 text-ink/70), на темной афише был бы нечитаем. */}
          {(event.specialization.length > 0 || event.industry.length > 0) && (
            <div className="mt-6">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/50">Сфера</div>
              <div className="flex flex-wrap gap-1.5">
                {event.specialization.map((s) => (
                  <span key={s} className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-medium text-white">{specLabel.get(s)}</span>
                ))}
                {event.industry.map((i) => (
                  <span key={i} className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/80">{industryLabel.get(i)}</span>
                ))}
              </div>
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-center gap-3">
            {event.status === 'completed' ? (
              <span className="rounded-full border border-white/40 bg-white/10 px-6 py-3 text-sm font-semibold">Мероприятие уже проведено</span>
            ) : event.registrationLink && !event.collectTicketLead ? (
              <a
                href={event.registrationLink}
                target="_blank"
                rel="noreferrer"
                onClick={() => pingEventRegistrationClick(event.slug)}
                className="rounded-full bg-white px-8 py-3 text-sm font-semibold text-ink hover:opacity-90"
              >
                Зарегистрироваться на сайте организатора
              </a>
            ) : (
              <button
                type="button"
                onClick={scrollToRegister}
                className="rounded-full bg-white px-8 py-3 text-sm font-semibold text-ink hover:opacity-90"
              >
                Приобрести билет
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleFavorite}
              aria-pressed={favorite}
              className="flex items-center gap-2 rounded-full border border-white/40 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
            >
              <IconHeart filled={favorite} />
              {favorite ? 'В избранном' : 'В избранное'}
            </button>
            {getPhotoReport(event.slug) && (
              <Link to={`/events/${event.slug}/photos`} className="rounded-full border border-white/40 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10">
                Фотоотчет
              </Link>
            )}
            <ShareButtons title={event.title} />
            {views !== null && <span className="text-sm text-white/60">{views} {pluralRu(views, ['просмотр', 'просмотра', 'просмотров'])}</span>}
          </div>
          </div>
          {event.cover && (
            <img src={event.cover} alt={`Афиша: ${event.title}`} className="w-full rounded-2xl bg-white/10 shadow-2xl ring-1 ring-white/20" />
          )}
          </div>
        </div>
      </div>
      )}

      <div className="container-page mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[2fr_1fr]">
        <div>
          {story && (
            <div className="mb-10 space-y-12">
              <NoirIntro story={story} />
              <NoirFacts story={story} />
              <NoirFamily story={story} />
              <NoirAudience story={story} />
              <NoirStory story={story} />
              <NoirProgram story={story} />
              <NoirSpeakers story={story} event={event} />
              <NoirNewspaper story={story} event={event} />
            </div>
          )}
          {event.keyDates && event.keyDates.length > 0 && (
            <div className="mb-8">
              <h2 className="text-xl font-semibold">Важные даты</h2>
              <ol className="mt-4 space-y-3">
                {event.keyDates.map((d, i) => (
                  <li data-frame key={d.when} className="flex gap-3 rounded-frame border border-ink/10 bg-ink/[0.02] p-4">
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i === 0 ? 'bg-gold-light text-ink' : 'bg-ink text-white'}`} aria-hidden="true">{i + 1}</span>
                    <div className="min-w-0">
                      <div className="font-semibold text-ink">{d.when}</div>
                      <div className="mt-0.5 text-sm text-ink/70">{d.what}</div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {event.directions && event.directions.length > 0 && (
            <div className="mb-8">
              <h2 className="text-xl font-semibold">Направления и компании-кураторы</h2>
              <p className="mt-2 text-sm text-ink/60">Кураторы направлений — крупные компании российского юридического рынка, которые ищут талантливых студентов.</p>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {event.directions.map((d) => (
                  <li data-frame key={d.title} className="rounded-frame border border-ink/10 bg-white p-4">
                    <div className="text-xs font-semibold uppercase tracking-wide text-gold">{d.title}</div>
                    <div className="mt-1 font-semibold text-ink">{d.curator}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {event.participationOptions && event.participationOptions.length > 0 && (
            <section className="mb-8" aria-labelledby="participation-title">
              <h2 id="participation-title" className="text-xl font-semibold">Выберите формат участия</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {event.participationOptions.map((option) => (
                  <div data-frame key={option.title} className="rounded-frame border border-ink/10 bg-white p-5">
                    <h3 className="text-lg font-semibold">{option.title}</h3>
                    <p className="mt-1 text-sm font-medium text-gold">{option.schedule}</p>
                    <p className="mt-2 text-sm text-ink/70">{option.audience}</p>
                    <ul className="mt-3 space-y-2 text-sm text-ink/70">
                      {option.includes.map((item) => <li key={item} className="flex gap-2"><span aria-hidden="true" className="font-semibold text-gold">✓</span>{item}</li>)}
                    </ul>
                    {option.note && <p className="mt-4 rounded-lg bg-ink/[0.04] p-3 text-sm text-ink/70">{option.note}</p>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {event.program.length > 0 && (
            <div>
              <h2 className="text-xl font-semibold">Программа</h2>
              <ul className="mt-3 space-y-2 text-ink/70">
                {event.program.map((p) => (
                  <li key={p} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-ink/40" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {event.audienceFit.length > 0 && (
            <div className="mt-8">
              <h2 className="text-xl font-semibold">Это мероприятие для вас, если</h2>
              <ul className="mt-3 space-y-2 text-ink/70">
                {event.audienceFit.map((a) => (
                  <li key={a} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-ink/40" />
                    {a}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {event.bonuses.length > 0 && (
            <div className="mt-8">
              <h2 className="text-xl font-semibold">Дополнительные бонусы участникам</h2>
              <ul className="mt-3 space-y-2 text-ink/70">
                {event.bonuses.map((b) => (
                  <li key={b} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                    {b}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {event.takeaways.length > 0 && (
            <div className="mt-8">
              <h2 className="text-xl font-semibold">Что вы получите после мероприятия</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                {event.takeaways.map((t, i) => {
                  const Icon = takeawayIcons[i % takeawayIcons.length]
                  return (
                    <div data-frame key={t} className="rounded-frame border border-ink/10 bg-ink/[0.02] p-5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-white">
                        <Icon />
                      </div>
                      <p className="mt-3 text-sm text-ink/70">{t}</p>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {event.documents && event.documents.length > 0 && (
            <div className="mt-8">
              <h2 className="text-xl font-semibold">Документы и ссылки</h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {event.documents.map((d) => (
                  <li key={d.url}>
                    <a
                      href={d.url}
                      {...(d.kind === 'file' ? { download: true } : /^https?:/i.test(d.url) ? { target: '_blank', rel: 'noreferrer' } : {})}
                      className="flex h-full items-start gap-3 rounded-2xl border border-ink/10 bg-white p-4 transition-colors hover:border-ink/30"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-white" aria-hidden="true">{d.kind === 'file' ? 'PDF' : '↗'}</span>
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink">{d.title}</span>
                        {d.note && <span className="mt-0.5 block text-xs text-ink/60">{d.note}</span>}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!story && event.organizer && (
            <div className="mt-8">
              <h2 className="text-xl font-semibold">Организатор</h2>
              <div data-frame className="mt-4 rounded-frame border border-ink/10 bg-ink/[0.02] p-5">
                <div className="font-semibold text-ink">{event.organizer.name}</div>
                {event.organizer.description && <p className="mt-1 text-sm text-ink/70">{event.organizer.description}</p>}
                {event.organizer.site && (
                  <a href={event.organizer.site} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold text-gold underline hover:text-ink">{event.organizer.site.replace(/^https?:\/\//, '')}</a>
                )}
              </div>
            </div>
          )}

          {/* Спикеры — кружок (фото или плейсхолдер), под ним имя и регалии,
              текст выровнен по левому краю колонки. */}
          {event.speakers.length > 0 && (
            <div className="mt-8">
              <h2 className="text-xl font-semibold">Спикеры</h2>
              <div className="mt-4 flex flex-wrap gap-6">
                {event.speakers.map((s) => (
                  <div key={s.name} className="w-40">
                    <div className="relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-ink to-gold text-lg font-semibold text-white/70">
                      {initials(s.name)}
                      {s.photo && <img src={s.photo} alt={s.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover" onError={(ev) => { ev.currentTarget.style.display = 'none' }} />}
                    </div>
                    <div className="mt-3 text-left text-sm font-semibold text-ink">{s.name}</div>
                    <div className="text-left text-xs text-ink/60">{s.title}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Стать партнером мероприятия — лид-заявка: пока просто фиксируем
              отклик (кто и от какой компании хочет стать партнером именно
              этого мероприятия), без логики согласования. */}
          {!event.externalRegistration && (
          <div id="partner" className="mt-8 scroll-mt-24">
            <h2 className="text-xl font-semibold">Стать партнером мероприятия</h2>
            <p className="mt-2 text-sm text-ink/60">
              Оставьте заявку — мы свяжемся, чтобы обсудить формат партнерства для этого мероприятия.{' '}
              <Link to="/events?tab=partner" className="underline hover:no-underline">Форматы партнерства и стоимость</Link>
            </p>
            {partnerSent ? (
              <div className="mt-4">
                <LeadSuccessCard description="Мы свяжемся с вами, чтобы обсудить детали партнерства." />
              </div>
            ) : (
              <form data-frame onSubmit={withLeadSubmission(handlePartnerSubmit)} className="mt-4 grid gap-3 rounded-frame border border-ink/10 bg-ink/[0.02] p-5 sm:grid-cols-2">
                <input aria-label="ФИО"
                  value={partnerForm.fio}
                  onChange={(e) => setPartnerForm((f) => ({ ...f, fio: e.target.value }))}
                  placeholder="ФИО"
                  required
                  className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40"
                />
                <input aria-label="Компания"
                  value={partnerForm.company}
                  onChange={(e) => setPartnerForm((f) => ({ ...f, company: e.target.value }))}
                  placeholder="Компания"
                  required
                  className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40"
                />
                <PhoneInput
                  value={partnerForm.phone}
                  onChange={(value) => setPartnerForm((f) => ({ ...f, phone: value }))}
                  className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40"
                />
                <input aria-label="Почта"
                  type="email"
                  value={partnerForm.email}
                  onChange={(e) => setPartnerForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="Почта"
                  className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40"
                />
                {!story && (
                  <div className="sm:col-span-2">
                    <HowHeardField value={partnerForm.howHeard} onChange={(v) => setPartnerForm((f) => ({ ...f, howHeard: v }))} className="rounded-lg border border-ink/15 px-3 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40" />
                  </div>
                )}
                <ConsentCheck className="sm:col-span-2" />
                <button type="submit" className="rounded-lg bg-ink py-2.5 text-sm font-semibold text-white hover:bg-ink/90 sm:col-span-2">
                  Отправить заявку
                </button>
              </form>
            )}
          </div>
          )}

          {/* «Может быть полезно» — только релевантное теме мероприятия
              (мероприятия/база знаний/вакансии по тем же тегам специализации
              и отрасли), см. getRelatedContent. */}
          <RelatedContentBlock items={related} title="Может быть полезно" />
        </div>

        <aside id="register" className={`scroll-mt-24 ${story ? 'lg:sticky lg:top-6 lg:self-start' : ''}`}>
          <div data-frame className="glass rounded-frame p-6">
            {event.status === 'completed' ? (
              event.sale ? (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-ink/40">Мероприятие завершено — доступно к покупке</div>
                  {event.sale.recording !== undefined && (
                    <button className="flex w-full items-center justify-between rounded-lg border border-ink/15 px-4 py-2.5 text-sm hover:border-ink/30">
                      <span>Запись</span>
                      <span className="font-semibold">{event.sale.recording === 0 ? 'Бесплатно' : `${event.sale.recording.toLocaleString('ru-RU')} ₽`}</span>
                    </button>
                  )}
                  {event.sale.materials !== undefined && (
                    <button className="flex w-full items-center justify-between rounded-lg border border-ink/15 px-4 py-2.5 text-sm hover:border-ink/30">
                      <span>Материалы</span>
                      <span className="font-semibold">{event.sale.materials.toLocaleString('ru-RU')} ₽</span>
                    </button>
                  )}
                  {event.sale.bundle !== undefined && (
                    <button className="flex w-full items-center justify-between rounded-lg bg-ink px-4 py-2.5 text-sm text-white hover:bg-ink/90">
                      <span>Запись + материалы</span>
                      <span className="font-semibold">{event.sale.bundle === 0 ? 'Бесплатно' : `${event.sale.bundle.toLocaleString('ru-RU')} ₽`}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="rounded-lg bg-ink/[0.04] p-3 text-sm text-ink/60">
                  {story ? 'Мероприятие уже проведено' : 'Мероприятие завершено. Запись — в разделе «Полезные материалы».'}
                </div>
              )
            ) : event.externalRegistration ? (
              <>
                <div className="text-sm font-semibold uppercase tracking-wide text-gold">Регистрация</div>
                <h3 className="mt-1 text-lg font-semibold">{event.price === 0 ? 'Участие бесплатное' : event.price !== null ? `Билет — ${eventPriceText(event)}` : 'Регистрация у организатора'}</h3>
                <p className="mt-2 text-sm text-ink/70">
                  {event.registrationNote || (event.type === 'championship' ? 'Регистрация и прием работ проходят на сайте организатора.' : 'Регистрация проходит на сайте организатора.')}
                  {event.keyDates?.[0] && <> Срок: <span className="font-semibold text-ink">{event.keyDates[0].when}</span>.</>}
                </p>
                {event.registrationLink && !event.collectTicketLead && (
                  <a
                    href={event.registrationLink}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => pingEventRegistrationClick(event.slug)}
                    className="mt-4 block rounded-lg bg-ink py-2.5 text-center text-sm font-semibold text-white hover:bg-ink/90"
                  >
                    {event.price !== null && event.price > 0 ? `Приобрести билет — ${eventPriceText(event)}` : 'Зарегистрироваться на сайте организатора'}
                  </a>
                )}
                {event.documents?.filter((d) => d.kind === 'file').map((d) => (
                  <a key={d.url} href={d.url} download className="mt-2 block rounded-lg border border-ink/20 py-2.5 text-center text-sm font-semibold text-ink hover:bg-ink/5">
                    {d.title}
                  </a>
                ))}
              </>
            ) : (
              <>
                <div className="text-sm font-semibold uppercase tracking-wide text-gold">Регистрация</div>
                <h3 className="mt-1 text-lg font-semibold">Выберите тариф участия</h3>

                <div className="mt-4 grid gap-2.5">
                  {event.tariffs.map((t) => {
                    const selected = t.id === tariffId
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setTariffId(t.id)
                          setPromo(null)
                          setPromoError('')
                        }}
                        className={`rounded-xl border p-3.5 text-left transition-colors ${selected ? 'border-ink bg-ink/[0.03]' : 'border-ink/15 hover:border-ink/30'}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 font-semibold text-ink">
                            <span className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 ${selected ? 'border-ink bg-ink' : 'border-ink/30'}`} />
                            {t.name}
                          </span>
                          <span className="font-semibold text-ink">{t.price === 0 ? 'Бесплатно' : `${t.price.toLocaleString('ru-RU')} ₽`}</span>
                        </div>
                        <ul className="mt-2 space-y-0.5 pl-5 text-xs text-ink/60">
                          {t.includes.map((i) => <li key={i}>· {i}</li>)}
                        </ul>
                      </button>
                    )
                  })}
                </div>

                {event.promoCode && (
                  <div className="mt-2 text-xs text-ink/50">Промокод: {event.promoCode}</div>
                )}

                {event.registrationLink && !event.collectTicketLead && (
                  <a
                    href={event.registrationLink}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => pingEventRegistrationClick(event.slug)}
                    className="mt-4 block rounded-lg bg-ink py-2.5 text-center text-sm font-semibold text-white hover:bg-ink/90"
                  >
                    Регистрация на сайте организатора
                  </a>
                )}
                {event.registrationLink && !event.collectTicketLead && (
                  <div className="mt-3 text-center text-xs text-ink/40">или зарегистрируйтесь через тарифы ниже</div>
                )}

                {justPaid && (!story || receipt.state === 'paid') && (
                  <div className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
                    Оплата получена — вы зарегистрированы. Подтверждение придет на почту, за день до мероприятия — напоминание.
                    {receipt.state === 'paid' && !receiptOpen && (
                      <button type="button" onClick={() => setReceiptOpen(true)} className="mt-2 block font-semibold underline">
                        Показать чек
                      </button>
                    )}
                    {ticketDownloadUrl && (
                      <a href={ticketDownloadUrl} download className="mt-2 inline-block rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800">
                        Скачать билет
                      </a>
                    )}
                    {receipt.ticket?.botUrl && <a href={receipt.ticket.botUrl} target="_blank" rel="noopener noreferrer" className="mt-2 block font-semibold underline">Получить билет в Telegram</a>}
                  </div>
                )}
                {registered ? (
                  <div className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Вы зарегистрированы. Напоминание придет заранее.</div>
                ) : (
                  <form onSubmit={withLeadSubmission(handleRegister)} className="mt-4 grid min-w-0 grid-cols-1 gap-2.5">
                    <input aria-label="ФИО"
                      value={form.fio}
                      onChange={(e) => setForm((f) => ({ ...f, fio: e.target.value }))}
                      placeholder="ФИО"
                      required
                      className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40"
                    />
                    <PhoneInput
                      value={form.phone}
                      onChange={(value) => setForm((f) => ({ ...f, phone: value }))}
                      className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40"
                    />
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder={tariff.price > 0 && (!event.registrationLink || event.collectTicketLead) ? 'Почта (пришлем подтверждение)' : 'Почта'}
                      aria-label="Почта"
                      required={tariff.price > 0 && (!event.registrationLink || event.collectTicketLead)}
                      className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40"
                    />
                    <input aria-label="Telegram"
                      value={form.telegram}
                      onChange={(e) => setForm((f) => ({ ...f, telegram: e.target.value }))}
                      placeholder="Telegram"
                      className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40"
                    />
                    {tariff.price > 0 && (!event.registrationLink || event.collectTicketLead) && (
                      <div>
                        <div className="flex gap-2">
                          <input aria-label="Промокод (если есть)"
                            value={promoInput}
                            onChange={(e) => {
                              setPromoInput(e.target.value)
                              setPromo(null)
                              setPromoError('')
                            }}
                            placeholder="Промокод (если есть)"
                            autoCapitalize="characters"
                            className="min-w-0 flex-1 rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm uppercase outline-none placeholder:normal-case placeholder:text-ink/40 focus:border-ink/40"
                          />
                          <button
                            type="button"
                            onClick={() => applyPromoCode(tariff.id)}
                            disabled={!promoInput.trim() || promoChecking}
                            className="shrink-0 rounded-lg border border-ink/20 px-4 py-2.5 text-sm font-semibold text-ink hover:bg-ink/5 disabled:opacity-50"
                          >
                            {promoChecking ? 'Проверяем…' : 'Применить'}
                          </button>
                        </div>
                        {promo && (
                          <div className="mt-2 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-800">
                            Промокод {promo.code} применен ({promo.label}): скидка {promo.discount.toLocaleString('ru-RU')} ₽, к оплате {promo.price.toLocaleString('ru-RU')} ₽.
                          </div>
                        )}
                        {promoError && <div className="mt-2 text-xs text-red-600">{promoError}</div>}
                      </div>
                    )}
                    {!story && <HowHeardField value={form.howHeard} onChange={(v) => setForm((f) => ({ ...f, howHeard: v }))} className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-sm outline-none placeholder:text-ink/40 focus:border-ink/40" />}
                    {payError && <div role="alert" className="text-xs text-red-600">{ticketFormError(payError)}</div>}
                    <ConsentCheck />
                    <button id="btn-ticket-buy" type="submit" disabled={paying} className="mt-1 rounded-lg bg-ink py-2.5 text-sm font-semibold text-white hover:bg-ink/90 disabled:opacity-60">
                      {paying ? 'Переходим к оплате…' : tariff.price === 0 ? 'Приобрести билет' : `Приобрести билет — ${(promo?.price ?? tariff.price).toLocaleString('ru-RU')} ₽`}
                    </button>
                    {event.offerPath && (
                      <p className="text-xs leading-relaxed text-ink/60">
                        Нажимая «Приобрести билет», вы принимаете условия{' '}
                        <Link to={event.offerPath} target="_blank" className="underline hover:text-ink">публичной оферты мероприятия</Link>.
                      </p>
                    )}
                  </form>
                )}
              </>
            )}
          </div>

          {event.format !== 'online' && event.location && (
            <div className="glass mt-4 overflow-hidden rounded-2xl">
              <div className="p-6 pb-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-ink/40">Место проведения</div>
                <div className="mt-1 text-sm text-ink/70">{event.location}</div>
              </div>
              <iframe
                title="Место проведения мероприятия на карте"
                src={`https://yandex.ru/map-widget/v1/?text=${encodeURIComponent([event.city, event.location].filter(Boolean).join(', '))}`}
                className="h-56 w-full border-0"
                loading="lazy"
              />
            </div>
          )}
        </aside>
      </div>

      </div>

      <EventsFooter />
    </div>
  )
}
