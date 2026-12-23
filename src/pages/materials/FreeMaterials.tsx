import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { getCookieChoice, goal, subscribeCookies } from '../../lib/metrika'
import { isTestTraffic, leadMagnetUtm } from '../../lib/utm'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useNoindex } from '../../lib/pageMeta'
import { useSocialMeta } from '../../lib/useSocialMeta'

const base = '/materials/free'
const indexTitle = 'Бесплатные материалы для юристов и работодателей'
const indexDescription = 'Четыре практических PDF: подбор юриста, описание вакансии, поиск работы и профессиональные связи.'
const action = 'inline-flex min-h-12 items-center justify-center rounded-full px-6 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-4'

type Material = {
  id: string; slug: string; product: string; title: string; filename: string; summary: string
  description: string; audience: string; benefit: string; serviceLabel: string; serviceUrl: string
  version: string | null; cover: string
}

function Cover({ material }: { material: Material }) {
  return <img src={material.cover} alt={`Обложка: ${material.title}`} loading="lazy" width={594} height={840} className="mx-auto aspect-[594/840] w-full max-w-[19rem] rounded-lg border border-ink/15 bg-white object-contain" />
}

function Detail({ material }: { material: Material }) {
  const { search, key } = useLocation()
  const cookie = useSyncExternalStore(subscribeCookies, getCookieChoice, () => null)
  const counted = useRef('')
  const inFlight = useRef(false)
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle')
  const params = { material_id: material.id, material_version: material.version ?? '', product: material.product, ...leadMagnetUtm(search) }

  useEffect(() => {
    if (cookie !== 'accepted' || counted.current === key || isTestTraffic()) return
    const frame = requestAnimationFrame(() => {
      if (goal('lead_magnet_view', { material_id: material.id, material_version: material.version ?? '', product: material.product, ...leadMagnetUtm(search) })) counted.current = key
    })
    return () => cancelAnimationFrame(frame)
  }, [cookie, key, material.id, material.product, material.version, search])

  async function download() {
    if (inFlight.current) return
    inFlight.current = true
    setState('loading')
    goal('lead_magnet_download_click', params)
    try {
      const response = await fetch(`/api/lead-magnets/${material.slug}/download`, { signal: AbortSignal.timeout(60000) })
      if (response.status === 404) { setState('missing'); return }
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'application/pdf') throw Error('download')
      const blob = await response.blob()
      if (!blob.size) throw Error('download')
      const href = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = href
      anchor.download = material.filename
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(href), 30000)
      const version = response.headers.get('X-Material-Version')
      if (version) goal('lead_magnet_download', { ...params, material_version: version })
      setState('ready')
    } catch {
      setState('error')
    } finally {
      inFlight.current = false
    }
  }

  const email = material.serviceUrl.startsWith('mailto:')
  const serviceClass = `${action} border border-ink/20 bg-white text-ink hover:border-ink`
  const serviceClick = () => goal(email ? 'lead_magnet_email_click' : 'lead_magnet_service_click', params)
  return (
    <article className="grid items-start gap-8 md:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)] md:gap-12">
      <div className="row-start-2 rounded-2xl bg-ink/[.04] p-4 md:row-start-1 md:p-6"><Cover material={material} /></div>
      <div>
        <h1 className="text-3xl font-bold leading-tight sm:text-4xl">{material.title}</h1>
        <p className="mt-4 max-w-prose text-base leading-relaxed">{material.description}</p>
        <dl className="mt-6 space-y-4">
          <div><dt className="font-bold">Для кого</dt><dd className="mt-1 text-ink/80">{material.audience}</dd></div>
          <div><dt className="font-bold">Что даст материал</dt><dd className="mt-1 text-ink/80">{material.benefit}</dd></div>
        </dl>
        <button type="button" disabled={state === 'loading'} className={`${action} btn-accent mt-7 disabled:opacity-60`} onClick={() => void download()}>
          {state === 'loading' ? 'Получаем PDF…' : 'Скачать бесплатно'}
        </button>
        <p className="mt-2 text-sm text-ink/75">PDF · без регистрации</p>
        {(!material.version && state === 'idle' || state === 'missing') && <p role="status" className="mt-3 text-sm text-ink">Файл временно недоступен. Попробуйте позже.</p>}
        {state === 'error' && <p role="alert" className="mt-3 text-sm text-red-800">Не удалось получить PDF. Проверьте соединение и попробуйте ещё раз.</p>}
        {state === 'ready' && <p role="status" className="mt-3 text-sm text-ink">PDF получен. Браузер начал скачивание.</p>}
        <section className="mt-7 border-t border-ink/15 pt-5" aria-label="Связанная услуга">
          <p className="mb-3 text-sm text-ink/80">{state === 'ready' ? 'Хотите обсудить следующий шаг?' : 'Связанная услуга'}</p>
          {email ? <a className={serviceClass} href={material.serviceUrl} onClick={serviceClick}>{material.serviceLabel}</a>
            : <Link className={serviceClass} to={material.serviceUrl} onClick={serviceClick}>{material.serviceLabel}</Link>}
        </section>
      </div>
    </article>
  )
}

export default function FreeMaterials() {
  const { slug } = useParams()
  const [materials, setMaterials] = useState<Material[] | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    fetch('/api/lead-magnets', { signal: request.signal })
      .then(async response => {
        if (!response.ok) throw Error('load')
        const data = await response.json() as { materials: Material[] }
        setMaterials(data.materials)
        setError(false)
      })
      .catch(() => { if (!request.signal.aborted) setError(true) })
    return () => request.abort()
  }, [attempt])
  const material = materials?.find(item => item.slug === slug)
  const missing = !!slug && !!materials && !material
  const title = material?.title ?? (missing ? 'Материал недоступен' : indexTitle)
  useDocumentTitle(title)
  useSocialMeta({ title, description: material?.summary ?? indexDescription, path: slug ? `${base}/${slug}` : base, image: material?.cover })
  useNoindex(!!slug && !material)
  return (
    <div className="container-page min-h-[50vh] py-8 sm:py-12" style={{ fontFamily: 'Arial, sans-serif' }}>
      {slug && <Link to={base} className="mb-6 inline-flex min-h-11 items-center text-sm font-semibold text-ink underline underline-offset-4">Все бесплатные материалы</Link>}
      {error ? <div role="alert"><h1 className="text-2xl font-bold">Не удалось загрузить материалы</h1><button type="button" className={`${action} btn-accent mt-4`} onClick={() => { setError(false); setAttempt(n => n + 1) }}>Повторить</button></div>
        : !materials ? <p role="status">Загружаем материалы…</p>
        : missing ? <h1 className="text-2xl font-bold">Материал недоступен</h1>
        : material ? <Detail key={material.id} material={material} />
        : <>
          <h1 className="max-w-3xl text-3xl font-bold leading-tight sm:text-4xl">{indexTitle}</h1>
          <p className="mt-3 max-w-prose text-ink/80">{indexDescription}</p>
          {materials.length === 0 && <p className="mt-8">Материалов пока нет.</p>}
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {materials.map(item => <li key={item.id} className="min-w-0">
              <Link to={`${base}/${item.slug}`} className="flex h-full flex-col gap-3 rounded-2xl border border-ink/15 p-4 hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-4">
                <Cover material={item} /><h2 className="text-lg font-bold">{item.title}</h2><p className="text-sm leading-relaxed text-ink/80">{item.summary}</p>
              </Link>
            </li>)}
          </ul>
        </>}
    </div>
  )
}
