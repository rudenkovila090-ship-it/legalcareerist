import { useState, type FormEvent } from 'react'
import ConsentCheck from './ConsentCheck'
import HowHeardField from './HowHeardField'
import { CONSENT_VERSION, MARKETING_CONSENT_VERSION, consentOf } from '../lib/consent'

const field = 'rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none'

const ERRORS: Record<string, string> = {
  too_many_attempts: 'Слишком много запросов. Попробуйте через час.',
  file_missing: 'Файл материала сейчас недоступен. Попробуйте позже или напишите в поддержку.',
  full_name_required: 'Укажите фамилию и имя.',
  telegram_required: 'Укажите ваш Telegram-ник в формате @username.',
  invalid_email: 'Проверьте адрес электронной почты.',
}

interface Props {
  slug: string
  filename?: string
  linkDays?: number
  onRequested?: () => void
  onDelivered?: () => void
}

export default function FreeMaterialForm({ slug, filename, linkDays = 7, onRequested, onDelivered }: Props) {
  const [name, setName] = useState('')
  const [telegram, setTelegram] = useState('')
  const [email, setEmail] = useState('')
  const [howHeard, setHowHeard] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [downloadUrl, setDownloadUrl] = useState('')
  const [mailSent, setMailSent] = useState(false)
  const [downloaded, setDownloaded] = useState(false)

  async function download(url: string) {
    const response = await fetch(url, { signal: AbortSignal.timeout(60000) })
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'application/pdf') throw Error('download')
    const blob = await response.blob()
    if (!blob.size) throw Error('download')
    const href = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = href
    anchor.download = filename || `${slug}.pdf`
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(href), 30000)
    setDownloaded(true)
    onDelivered?.()
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const consent = consentOf(e)
    if (!consent.policy || !consent.processing || name.trim().split(/\s+/).length < 2 || !telegram.trim()) return
    setBusy(true)
    setError('')
    onRequested?.()
    try {
      const res = await fetch('/api/marketplace/free', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ materialSlug: slug, name, telegram, email, howHeard, consent, consentVersion: CONSENT_VERSION, marketingVersion: MARKETING_CONSENT_VERSION }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; downloadUrl?: string; mailSent?: boolean }
      if (!res.ok || !data.ok || !data.downloadUrl) {
        setError(ERRORS[data.error ?? ''] ?? 'Не получилось выдать материал. Попробуйте ещё раз через минуту.')
        return
      }
      setDownloadUrl(data.downloadUrl)
      setMailSent(data.mailSent === true)
      try { await download(data.downloadUrl) }
      catch { setError('Скачивание не началось. Нажмите кнопку ниже, чтобы повторить.') }
    } catch {
      setError('Не получилось выдать материал. Проверьте интернет и попробуйте ещё раз.')
    } finally {
      setBusy(false)
    }
  }

  if (downloadUrl) {
    return (
      <div className="mt-4 space-y-3" role="status">
        <p className="font-semibold">Материал доступен</p>
        {downloaded && <p className="text-sm text-ink/70">PDF передан браузеру для скачивания.</p>}
        <a className="inline-flex min-h-11 items-center rounded-lg bg-ink px-5 text-sm font-semibold text-white" href={downloadUrl}>Скачать PDF ещё раз</a>
        <p className="text-sm text-ink/70">Ссылка действует {linkDays} дней.{mailSent ? ` Копию ссылки отправили на ${email.trim()}.` : ''}</p>
        {email.trim() && !mailSent && <p className="text-sm text-ink/70">Письмо не отправлено. Скачайте файл здесь.</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-3">
      <input aria-label="ФИО" autoComplete="name" required placeholder="Фамилия Имя Отчество" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={field} />
      <input aria-label="Ник в Telegram" autoComplete="off" required placeholder="Ник в Telegram (@username)" value={telegram} onChange={(e) => setTelegram(e.target.value)} maxLength={33} pattern="@?[A-Za-z0-9_]{5,32}" title="Telegram-ник: 5–32 латинских букв, цифр или подчёркиваний" className={field} />
      <input aria-label="Электронная почта (по желанию)" type="email" autoComplete="email" placeholder="Электронная почта (по желанию)" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} className={field} />
      <HowHeardField value={howHeard} onChange={setHowHeard} className={field} />
      <button id="btn-material-free" type="submit" disabled={busy} className="w-full rounded-lg bg-ink px-6 py-2.5 text-sm font-semibold text-white hover:bg-ink/90 disabled:opacity-60">
        {busy ? 'Выдаём материал…' : 'Получить бесплатно'}
      </button>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <ConsentCheck />
      <p className="text-xs leading-relaxed text-ink/60">После отправки анкеты PDF скачается здесь. Если укажете почту, отправим ссылку и туда; она действует {linkDays} дней.</p>
    </form>
  )
}
