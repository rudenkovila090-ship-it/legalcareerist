import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import MaterialCover from '../components/MaterialCover'
import PageHero from '../components/PageHero'
import { materials } from '../data/materials'
import { materialKindLabel } from '../lib/materialLabels'
import { inDevelopmentLast, isFreeMaterial, paidFirst } from '../lib/materialOrder'
import { fetchLeadMagnets, leadMagnetPath, type LeadMagnet } from '../lib/leadMagnets'
import { useDocumentTitle } from '../lib/useDocumentTitle'
import { MARKETPLACE_DIRECTIONS, type MaterialItem, type MaterialKind, type MarketplaceDirection } from '../types'
import MarketplaceFooter from './MarketplaceFooter'
import { Stars } from '../components/MaterialRating'
import { combineRating, reviewsWord, useMaterialRatings } from '../lib/materialReviews'
import { TwoColumn } from '../components/layouts'

const money = new Intl.NumberFormat('ru-RU')

const categoryOptions: { id: MaterialKind; label: string }[] = [
  { id: 'guide', label: 'Гайды' },
  { id: 'checklist', label: 'Чек-листы' },
  { id: 'longlist', label: 'Лонг-листы' },
  { id: 'article', label: 'Статьи' },
  { id: 'webinar', label: 'Вебинары' },
  { id: 'presentation', label: 'Презентации' },
]

function useClickOutside(onOutside: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onOutside()
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [onOutside])
  return ref
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

// Категория и Направление — скрытые за раскрывающейся кнопкой блоки с
// мультивыбором (чекбоксы), а не всегда открытый список.
function CollapsibleCheckboxFilter<T extends string>({
  label, options, selected, onToggle,
}: {
  label: string
  options: { id: T; label: string }[]
  selected: Set<T>
  onToggle: (id: T) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useClickOutside(() => setOpen(false))

  return (
    <div ref={ref} className="rounded-2xl border border-ink/10">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-5 py-4 text-left"
      >
        <span className="text-sm font-semibold uppercase tracking-wide text-ink/50">
          {label}{selected.size > 0 ? ` (${selected.size})` : ''}
        </span>
        <Chevron open={open} />
      </button>
      {open && (
        <div className="max-h-72 space-y-2 overflow-y-auto border-t border-ink/10 p-5 pt-4 text-sm">
          {options.map((o) => (
            <label key={o.id} className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={selected.has(o.id)} onChange={() => onToggle(o.id)} />
              {o.label}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}

type MarketplaceMaterial = MaterialItem & { leadMagnet?: true }

function asMarketplaceMaterial(item: LeadMagnet): MarketplaceMaterial {
  return {
    id: item.id,
    slug: item.slug,
    title: item.title,
    cover: item.cover,
    kind: item.product === 'community' ? 'guide' : 'checklist',
    direction: item.product === 'community' ? ['career', 'personal_brand'] : ['career'],
    specialization: [],
    industry: [],
    price: 0,
    description: item.summary,
    forWhom: item.audience,
    leadMagnet: true,
  }
}

function ProductCard({ m }: { m: MarketplaceMaterial }) {
  const total = combineRating(m, useMaterialRatings()[m.slug])
  const free = isFreeMaterial(m)
  const fromPrice = m.sale ? Math.min(...Object.values(m.sale).filter((v): v is number => v !== undefined)) : m.price
  return (
    <Link to={m.leadMagnet ? leadMagnetPath(m.slug) : `/materials/${m.slug}`} className="glass flex flex-col overflow-hidden rounded-xl">
      {m.cover ? <MaterialCover material={m} className="rounded-b-none" /> : <div className="flex h-32 items-center justify-center bg-gradient-to-br from-ink to-gold text-white">
        <span className="text-xs font-semibold uppercase tracking-wide opacity-80">{materialKindLabel[m.kind]}</span>
      </div>}
      <div className="flex flex-1 flex-col p-5">
        <h3 className="font-semibold leading-snug">{m.title}</h3>
        <p className="mt-1.5 line-clamp-2 text-sm text-ink/60">{m.description}</p>

        {/* Рейтинг и отзывы — показываем на каждой карточке для единообразия
            (звезды-пустышки + честная подпись, если у материала пока нет
            реальных отзывов), не только там, где они уже накопились — иначе
            карточки без рейтинга были на строку короче и кнопка "Купить"
            съезжала с общей линии (см. пункт 6 гайда — flex-1-спейсер решает
            это же для карточек с разной длиной текста). */}
        <div className="mt-2 flex items-center gap-2 text-xs text-ink/50">
          <Stars rating={total?.avg ?? 0} size="h-3.5 w-3.5" />
          {total ? (
            <>
              <span>{total.avg.toFixed(1).replace('.', ',')}</span>
              <span>· {total.count} {reviewsWord(total.count)}</span>
            </>
          ) : (
            <span>Пока нет отзывов</span>
          )}
        </div>

        <div className="flex-1" />

        {m.inDevelopment ? (
            <span className="mt-4 rounded-full border border-ink/15 py-2.5 text-center text-sm font-semibold text-ink/70">
            В разработке · {money.format(fromPrice)} ₽
          </span>
        ) : (
          <span className="mt-4 rounded-full bg-ink py-2.5 text-center text-sm font-semibold text-white hover:bg-ink/90">
            {m.freePreview ? 'Посмотреть материал' : free ? 'Бесплатно · Подробнее' : `${money.format(fromPrice)} ₽ · Подробнее`}
          </span>
        )}
      </div>
    </Link>
  )
}

export default function MarketplaceHome() {
  useDocumentTitle('Юридический маркетплейс')
  const [freeMaterials, setFreeMaterials] = useState<MarketplaceMaterial[]>([])
  const [freeMaterialsError, setFreeMaterialsError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    fetchLeadMagnets(request.signal)
      .then(items => setFreeMaterials(items.map(asMarketplaceMaterial)))
      .catch(() => { if (!request.signal.aborted) setFreeMaterialsError(true) })
    return () => request.abort()
  }, [loadAttempt])

  const [category, setCategory] = useState<Set<MaterialKind>>(new Set())
  const [directions, setDirections] = useState<Set<MarketplaceDirection>>(new Set())
  const [priceFrom, setPriceFrom] = useState('')
  const [priceTo, setPriceTo] = useState('')
  const [sort, setSort] = useState<'popular' | 'price_asc' | 'price_desc'>('popular')

  function toggleCategory(id: MaterialKind) {
    setCategory((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleDirection(id: MarketplaceDirection) {
    setDirections((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const isFiltering = category.size > 0 || directions.size > 0 || priceFrom !== '' || priceTo !== ''

  function resetFilters() {
    setCategory(new Set())
    setDirections(new Set())
    setPriceFrom('')
    setPriceTo('')
  }

  const filtered = useMemo(() => {
    const from = Number(priceFrom) || 0
    // «До 0» — это фильтр «только бесплатные», а не «без ограничения»: бесконечность только когда поле пустое.
    const to = priceTo === '' ? Infinity : Number(priceTo)
    const list = [...materials, ...freeMaterials].filter((m) => {
      if (category.size > 0 && !category.has(m.kind)) return false
      if (directions.size > 0 && !m.direction.some((d) => directions.has(d))) return false
      if (m.price < from || m.price > to) return false
      return true
    })
    // При любой сортировке материалы «в разработке» остаются внизу: купить их пока нельзя.
    if (sort === 'price_asc') return inDevelopmentLast([...list].sort((a, b) => a.price - b.price))
    if (sort === 'price_desc') return inDevelopmentLast([...list].sort((a, b) => b.price - a.price))
    // «Популярное» — это порядок каталога по умолчанию: платные материалы сверху, затем бесплатные, внизу — «в разработке»; внутри групп по числу покупок.
    return paidFirst([...list].sort((a, b) => (b.purchases ?? 0) - (a.purchases ?? 0)))
  }, [category, directions, priceFrom, priceTo, sort, freeMaterials])

  return (
    <div>
      <PageHero
        eyebrow="Карьерный Юрист"
        title="Юридический маркетплейс"
        description="Каталог полезных материалов для юридической карьеры: гайды, чек-листы, лонглисты, статьи и вебинары."
        wide
      />

      <div className="container-page py-10">
        {/* схема Two Column: фильтры слева (на телефоне сворачиваются), каталог справа */}
        <TwoColumn collapseLabel="Фильтры" aside={
          <div className="space-y-4">
            <CollapsibleCheckboxFilter label="Категория" options={categoryOptions} selected={category} onToggle={toggleCategory} />
            <CollapsibleCheckboxFilter label="Направление" options={MARKETPLACE_DIRECTIONS} selected={directions} onToggle={toggleDirection} />

            <div data-frame className="rounded-frame border border-ink/10 p-5">
              <div className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink/50">Цена</div>
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Цена от"
                  type="number"
                  min={0}
                  value={priceFrom}
                  onChange={(e) => setPriceFrom(e.target.value)}
                  placeholder="От"
                  className="rounded-lg border border-ink/15 px-3 py-2 text-sm outline-none focus:border-ink/40"
                />
                <input aria-label="Цена до"
                  type="number"
                  min={0}
                  value={priceTo}
                  onChange={(e) => setPriceTo(e.target.value)}
                  placeholder="До"
                  className="rounded-lg border border-ink/15 px-3 py-2 text-sm outline-none focus:border-ink/40"
                />
              </div>
            </div>

            {isFiltering && (
              <button type="button" onClick={resetFilters} className="text-sm text-ink/50 hover:text-ink">
                Сбросить фильтры
              </button>
            )}
          </div>
        }>
          {/* Каталог */}
          <div>
            <div className="mb-1 text-sm font-medium uppercase tracking-wide text-gold">Каталог</div>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <h2 className="text-2xl font-semibold">Каталог материалов</h2>
              <div className="flex flex-wrap items-center gap-3">
                <select aria-label="Сортировка"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as 'popular' | 'price_asc' | 'price_desc')}
                  className="rounded-lg border border-ink/15 px-3 py-2 text-sm"
                >
                  <option value="popular">Популярное</option>
                  <option value="price_asc">По цене, минимальной</option>
                  <option value="price_desc">По цене, максимальной</option>
                </select>
                <span className="shrink-0 text-sm text-ink/50">{filtered.length} материалов</span>
              </div>
            </div>

            {freeMaterialsError && <p role="status" className="mb-4 text-sm text-ink/75">
              Часть материалов не загрузилась.{' '}
              <button type="button" className="underline" onClick={() => { setFreeMaterialsError(false); setLoadAttempt(n => n + 1) }}>Повторить</button>
            </p>}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((m) => <ProductCard key={m.id} m={m} />)}
              {filtered.length === 0 && <p className="text-ink/50">По заданным фильтрам материалов не найдено.</p>}
            </div>
          </div>
        </TwoColumn>
      </div>
      <MarketplaceFooter />
    </div>
  )
}
