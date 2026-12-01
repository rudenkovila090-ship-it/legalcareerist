import CommunityPromoField from './CommunityPromoField'
import { useEffect, useState, type FormEvent } from 'react'
import { tariffs, type TariffId } from '../data/tariffs'
import { submitLead, leadSubmissionId, withLeadSubmission } from '../lib/leads'
import HowHeardField from './HowHeardField'
import PhoneInput from './PhoneInput'
import { validateJoinContacts } from '../lib/joinValidation'
import ConsentCheck from './ConsentCheck'
import { consentOf } from '../lib/consent'
import { goal } from '../lib/metrika'

/**
 * Виджет выбора и оплаты тарифа сообщества — та же логика и тот же бэкенд
 * (/api/community/subscribe → Prodamus), что и в блоке «Присоединиться» на
 * /community#join, но в компактном оформлении, подходящем для встраивания
 * в текст статьи (светлая карточка, а не полноширинная темная секция).
 * Используется для CTA внутри статей базы знаний — см. Article.cta.
 */
export default function TariffJoinBlock() {
  const [tariffId, setTariffId] = useState<TariffId>('1m')
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [telegram, setTelegram] = useState('')
  const [howHeard, setHowHeard] = useState('')
  const [promoCode, setPromoCode] = useState('')
  const [promoPrice, setPromoPrice] = useState<number | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(false)
  const [formError, setFormError] = useState('')

  // При возврате кнопкой «Назад» после редиректа на оплату bfcache может
  // восстановить страницу с «замороженной» кнопкой — сбрасываем загрузку.
  useEffect(() => {
    function handlePageShow(e: PageTransitionEvent) {
      if (e.persisted) {
        setSubmitting(false)
        setSubmitError(false)
      }
    }
    window.addEventListener('pageshow', handlePageShow)
    return () => window.removeEventListener('pageshow', handlePageShow)
  }, [])

  const tariff = tariffs.find((t) => t.id === tariffId)!

  function openModal(id: TariffId) {
    setPromoPrice(null)
    setTariffId(id)
    setOpen(true)
  }

  function closeModal() {
    setOpen(false)
    setName('')
    setPhone('')
    setEmail('')
    setTelegram('')
    setHowHeard('')
    setPromoCode('')
    setPromoPrice(null)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const consent = consentOf(e)
    const invalid = validateJoinContacts({ name, phone, email, telegram })
    setFormError(invalid ?? '')
    if (invalid) return

    await submitLead({
      requestId: leadSubmissionId(e),
      sourceBlock: 'community',
      formType: 'community_join',
      name,
      contact: telegram.startsWith('@') ? telegram : `@${telegram}`,
      phone: phone || undefined,
      email: email || undefined,
      telegram: telegram ? (telegram.startsWith('@') ? telegram : `@${telegram}`) : undefined,
      howHeard,
      interest: [tariff.period, ...(promoCode ? [`Промокод: ${promoCode}`] : [])],
      consent,
    })

    // Уходим на настоящую страницу оплаты Prodamus. После оплаты человек
    // вернется на /community/success, откуда перейдет в бота за ссылкой на
    // вступление (бот не может писать первым — нужен Start).
    setSubmitting(true)
    setSubmitError(false)
    try {
      const res = await fetch('/api/community/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tariffId, name, phone, email, telegram, howHeard, promoCode, consent }),
      })
      const data = await res.json()
      if (data.error === 'invalid_promo_code' || data.error === 'promo_not_available') {
        setSubmitting(false)
        setFormError(data.error === 'promo_not_available' ? 'Промокод не найден, выключен или не подходит выбранному тарифу.' : 'Промокод: используйте 3–32 буквы, цифры, дефис или подчеркивание.')
        return
      }
      if (!res.ok || !data.url) throw new Error('subscribe_failed')
      // Цель «заявка в сообщество» — после ответа сервера; переход на оплату ждёт, пока Метрика примет цель.
      goal('lead_community', undefined, () => window.location.assign(data.url))
    } catch {
      setSubmitting(false)
      setSubmitError(true)
    }
  }

  return (
    <div data-frame className="rounded-frame border border-ink/10 bg-ink p-6 text-white sm:p-8">
      <div className="mb-1 text-sm font-bold uppercase tracking-wide text-gold-light">Присоединиться</div>
      <h3 className="text-xl font-semibold">Выберите и оплатите тариф</h3>
      <p className="mt-2 text-sm text-white/60">
        Доступ к закрытому сообществу открывается автоматически в Telegram-боте сразу после оплаты.
      </p>

      <div className="mx-auto mt-6 grid max-w-3xl gap-3 sm:grid-cols-3">
        {tariffs.map((t) => {
          return (
            <div data-frame
              key={t.id}
              className="glass-dark relative flex min-h-60 flex-col items-center rounded-frame p-5 pt-7 text-center"
            >
              <div className="text-xs font-medium uppercase tracking-wide text-white/50">Подписка</div>
              <div className="mt-1 text-base font-semibold">{t.period}</div>
              <div className="mt-2 text-2xl font-semibold text-gold-light">{t.priceLabel}</div>
              <div className="mt-3 flex-1" />
              {t.id === '1m' ? (
                <p className="text-xs leading-relaxed text-white/50">{t.note}</p>
              ) : (
                <span className="rounded-full bg-emerald-400/15 px-3 py-1.5 text-xs font-semibold leading-snug text-emerald-300">
                  {t.note.split(' · ').map((line, i) => (
                    <span key={i} className="block">
                      {line}
                    </span>
                  ))}
                </span>
              )}
              <button
                type="button"
                onClick={() => openModal(t.id)}
                className="mt-4 w-full rounded-lg bg-gold-light py-2.5 text-sm font-semibold text-ink hover:opacity-90"
              >
                Оплатить
              </button>
            </div>
          )
        })}
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/70 p-0 sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal()
          }}
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-6 text-ink sm:rounded-2xl sm:p-8">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold">Тариф «{tariff.period}» — {promoPrice === null ? tariff.priceLabel : `${promoPrice.toLocaleString('ru-RU')} ₽`}</h3>
              <button type="button" onClick={closeModal} className="text-ink/40 hover:text-ink" aria-label="Закрыть">
                ✕
              </button>
            </div>
            <div className="mb-5 flex items-center justify-between rounded-lg bg-ink/[0.04] px-4 py-3 text-sm">
              <span className="text-ink/60">{tariff.period}</span>
              <span className="text-base font-semibold text-ink">{promoPrice === null ? tariff.priceLabel : `${promoPrice.toLocaleString('ru-RU')} ₽`}</span>
            </div>
            <form onSubmit={withLeadSubmission(handleSubmit)} className="grid gap-3">
              <input aria-label="ФИО"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ФИО"
                required
                className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <PhoneInput
                  value={phone}
                  onChange={setPhone}
                  required
                  className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
                />
                <input aria-label="Почта"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Почта"
                  required
                  className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
                />
              </div>
              <input aria-label="Ник в Telegram, например @ivanov"
                value={telegram}
                onChange={(e) => setTelegram(e.target.value)}
                placeholder="Ник в Telegram, например @ivanov"
                required
                className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
              />
              <CommunityPromoField value={promoCode} onChange={setPromoCode} tariffId={tariffId} onPriceChange={setPromoPrice} />
              <HowHeardField value={howHeard} onChange={setHowHeard} className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none" />
              {formError && <p className="text-sm text-red-600">{formError}</p>}
              {submitError && (
                <p className="text-sm text-red-600">Не получилось перейти к оплате — попробуйте еще раз через минуту.</p>
              )}
              <ConsentCheck compact />
              <button
                id="btn-community-join"
                type="submit"
                disabled={submitting}
                className="rounded-full bg-ink py-3 text-sm font-semibold text-white transition-colors hover:bg-ink/90 disabled:opacity-60"
              >
                {submitting ? 'Переходим к оплате…' : 'Перейти к оплате'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
