import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PageHero from '../../components/PageHero'
import { openTelegramBot } from '../../lib/telegram'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { usePaymentGoal } from '../../lib/paymentGoal'

// Страница, на которую Prodamus возвращает человека после успешной оплаты подписки (urlSuccess в server/index.js).
// Токен из адреса связывает оплату с карточкой подписки. Страница опрашивает сервер, пока вебхук Prodamus не подтвердит оплату,
// и показывает ссылку на вступление в закрытый чат (она же уходит на почту и в бота). Ссылка общая: заявку одобряет бот, и только
// оплатившим, опознавая человека по нику, который он указал при оплате. Бот остаётся запасным каналом: Start привязывает подписку к
// аккаунту без ника, дальше он присылает уведомления и открывает кабинет в Telegram.
interface Access {
  known: boolean
  paid: boolean
  joined?: boolean
  telegram?: string
  invite?: { url: string } | null
}

const TOKEN_RE = /^[0-9a-f]{8,64}$/i
const POLL_MS = 3000
const MAX_ATTEMPTS = 40

export default function JoinSuccess() {
  useDocumentTitle('Оплата прошла успешно')
  const [params] = useSearchParams()
  const token = params.get('token')
  const valid = Boolean(token && TOKEN_RE.test(token))
  usePaymentGoal('community', token)

  const [access, setAccess] = useState<Access | null>(null)
  const [gaveUp, setGaveUp] = useState(false)

  useEffect(() => {
    if (!valid) return
    let cancelled = false
    let timer: number | undefined
    let attempts = 0
    const check = async () => {
      attempts += 1
      try {
        const res = await fetch(`/api/community/access?token=${token}`)
        const data = (await res.json()) as Access & { ok?: boolean }
        if (cancelled) return
        if (data.ok !== false) {
          setAccess(data)
          if (!data.known || data.paid) return
        }
      } catch {
        // сеть или сервер недоступны: повторим
      }
      if (cancelled) return
      if (attempts < MAX_ATTEMPTS) timer = window.setTimeout(check, POLL_MS)
      else setGaveUp(true)
    }
    void check()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [token, valid])

  const ghost = 'rounded-full border border-ink/15 px-6 py-2.5 text-sm font-semibold text-ink/70 hover:text-ink'

  let body
  if (!valid || (access && !access.known)) {
    body = <p className="text-sm text-red-600">Не нашли данные об оплате. Если ссылка не сработала, напишите нам в поддержку.</p>
  } else if (!access?.paid) {
    body = (
      <p className="text-sm leading-relaxed text-ink/70" role="status">
        {gaveUp
          ? 'Оплата еще не подтвердилась. Обычно это занимает меньше минуты: ссылка на вступление придет на почту и в бота. Если письма нет, напишите нам в поддержку.'
          : 'Подтверждаем оплату, обычно это занимает меньше минуты…'}
      </p>
    )
  } else if (access.paid) {
    body = (
      <>
        <p className="text-sm leading-relaxed text-ink/70">
          {access.joined ? 'Вы уже в закрытом сообществе. В боте можно открыть личный кабинет.' : 'Оплата подтверждена. Откройте бота по кнопке ниже и нажмите Start. Бот привяжет подписку и пришлёт ссылку для заявки в закрытый чат.'}
        </p>
      </>
    )
  } else {
    body = <p className="text-sm leading-relaxed text-ink/70">Подписка оформлена. Ссылку на вступление в чат пришлет поддержка в ближайшее время. Если ждать не хочется, напишите нам.</p>
  }

  return (
    <div>
      <PageHero eyebrow="Сообщество" title="Оплата прошла успешно" description="Осталось вступить в закрытый чат сообщества, это займет одну минуту." />
      <section className="container-page pb-16">
        <div data-frame className="glass mx-auto max-w-xl rounded-frame p-8 text-center">
          <div className="mb-3 flex justify-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-600">✓</span>
          </div>
          {body}
          {valid && access?.paid && (
            <div className="mt-8 border-t border-ink/10 pt-6">
              <p className="text-xs leading-relaxed text-ink/60">После запуска бот пришлёт ссылку в сообщество, напоминания о списании и откроет кабинет резидента.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-3">
                <button type="button" onClick={() => openTelegramBot(`access_${token}`)} className={ghost}>Открыть бота</button>
                <a href="/cabinet" className={ghost}>Личный кабинет</a>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
