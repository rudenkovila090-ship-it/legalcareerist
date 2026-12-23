import { useState } from 'react'
import { api, getToken } from '../../lib/cabinet'

export type LeadMagnet = {
  id: string; slug: string; title: string; summary: string; description: string; audience: string; benefit: string
  product: string; cover: string; serviceLabel: string; serviceUrl: string; status: string; order: number
  publishedAt: string; updatedAt: string
}

const fields = [
  ['title', 'Название', 160], ['summary', 'Краткое описание', 250], ['description', 'Полное описание', 1500],
  ['audience', 'Аудитория', 300], ['benefit', 'Польза', 500], ['serviceLabel', 'Название действия', 160], ['serviceUrl', 'Адрес услуги', 500],
] as const
const products = [['recruitment', 'Рекрутинг'], ['vacancy', 'Размещение вакансии'], ['consultation', 'Карьерная консультация'], ['community', 'Сообщество']] as const
const field = 'mt-1 block w-full rounded-lg border border-ink/25 bg-white p-2'

export default function LeadMagnetSettings({ material, onSaved }: { material: LeadMagnet; onSaved: () => Promise<void> }) {
  const [item, setItem] = useState(material)
  const [busy, setBusy] = useState(false)
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [status, setStatus] = useState('')
  const [failed, setFailed] = useState(false)
  return (
    <details className="mt-4 border-t border-ink/10 pt-4 text-sm">
      <summary className="cursor-pointer font-semibold">Карточка лид-магнита</summary>
      <p className="mt-3 break-all">ID: {material.id} · /materials/free/{material.slug}</p>
      <p className="mt-1">Публикация: {material.publishedAt.slice(0, 10)} · Обновление: {material.updatedAt.slice(0, 10)}</p>
      <form className="mt-4 grid max-w-2xl gap-3" onSubmit={async event => {
        event.preventDefault()
        if (busy) return
        setBusy(true); setStatus('')
        try {
          const result = await api<{ material: LeadMagnet }>(`/api/account/materials/lead-magnets/${material.slug}`, {
            method: 'PUT', body: JSON.stringify(item),
          })
          setFailed(!result.ok)
          if (!result.ok) { setStatus('Не удалось сохранить карточку. Проверьте заполнение полей и адрес услуги.'); return }
          let saved = result.data.material
          if (coverFile) {
            const cover = await fetch(`/api/account/materials/lead-magnets/${material.slug}/cover`, {
              method: 'PUT', headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'image/jpeg' },
              body: coverFile, signal: AbortSignal.timeout(30000),
            }).then(async response => ({ ok: response.ok, ...await response.json() })).catch(() => ({ ok: false }))
            if (!cover.ok) {
              setItem(saved)
              setFailed(true); setStatus('Карточка сохранена, но обложку загрузить не удалось. Попробуйте JPEG размером до 512 КБ.')
              await onSaved()
              return
            }
            saved = cover.material
          }
          setItem(saved)
          setCoverFile(null)
          setStatus('Карточка сохранена.')
          await onSaved()
        } finally {
          setBusy(false)
        }
      }}>
        {fields.map(([name, label, maxLength]) => <label key={name}>{label}
          {name === 'description' || name === 'benefit'
            ? <textarea className={field} required maxLength={maxLength} rows={3} value={item[name]} onChange={event => setItem({ ...item, [name]: event.target.value })} />
            : <input className={field} required maxLength={maxLength} value={item[name]} onChange={event => setItem({ ...item, [name]: event.target.value })} />}
        </label>)}
        <label>Продукт<select className={field} value={item.product} onChange={event => setItem({ ...item, product: event.target.value })}>{products.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Обложка<select className={field} value={item.cover} onChange={event => setItem({ ...item, cover: event.target.value })}>{item.cover.startsWith('/api/') && <option value={item.cover}>Загруженная обложка</option>}{products.map(([value, label]) => <option key={value} value={`/lead-magnets/${value}.jpg`}>{label}</option>)}</select></label>
        <label>Новая обложка · JPEG до 512 КБ<input className={field} type="file" accept="image/jpeg,.jpg,.jpeg" onChange={event => setCoverFile(event.target.files?.[0] ?? null)} /></label>
        <label>Статус<select className={field} value={item.status} onChange={event => setItem({ ...item, status: event.target.value })}>
          <option value="draft">Черновик</option><option value="published">Опубликован</option><option value="archived">Архив</option>
        </select></label>
        <label>Порядок отображения<input className={field} type="number" required min={0} max={9999} value={item.order} onChange={event => setItem({ ...item, order: event.target.valueAsNumber })} /></label>
        <button type="submit" disabled={busy} className="btn-accent w-fit rounded-full px-5 py-3 font-semibold disabled:opacity-60">Сохранить карточку</button>
        {status && <p role={failed ? 'alert' : 'status'}>{status}</p>}
      </form>
    </details>
  )
}
