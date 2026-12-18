import { partnershipPackages } from '../data/partnershipPackages'

const money = new Intl.NumberFormat('ru-RU')

// Карточки партнёрских пакетов мероприятий (данные — src/data/partnershipPackages.ts). Кнопка «Выбрать» подставляет формат в заявку.
export default function PartnershipPackages({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {partnershipPackages.map((p) => {
        const active = selected === p.id
        return (
          <article data-frame key={p.id} className={`glass flex flex-col items-start rounded-frame p-6 text-left ${active ? 'ring-2 ring-ink/40' : ''}`}>
            <h3 className="text-lg font-semibold leading-snug">{p.title}</h3>
            <p className="mt-2 text-sm text-ink/60">{p.summary}</p>
            <div className="mt-4 text-2xl font-semibold tabular-nums text-ink">{money.format(p.price)} ₽</div>
            <div className="mt-1 text-xs text-ink/55">за пакет партнёрства</div>
            <button
              type="button"
              onClick={() => onSelect(p.id)}
              aria-pressed={active}
              className={`mt-4 w-full rounded-full px-6 py-2.5 text-sm font-semibold transition-colors ${active ? 'bg-ink text-white' : 'border border-ink/15 text-ink/70 hover:text-ink'}`}
            >
              {active ? 'Пакет выбран — заполните заявку ниже' : 'Выбрать пакет и оставить заявку'}
            </button>
            <div className="mt-5 w-full border-t border-ink/10 pt-4 text-xs font-semibold uppercase tracking-wide text-ink/40">В пакет входит</div>
            <ul className="mt-2 w-full space-y-1.5 text-sm text-ink/80">
              {p.includes.map((line) => (
                <li key={line} className="flex gap-2">
                  <span aria-hidden className="mt-0.5 shrink-0 text-gold">✓</span>
                  <span>{line.charAt(0).toUpperCase() + line.slice(1)}</span>
                </li>
              ))}
            </ul>
          </article>
        )
      })}
    </div>
  )
}
