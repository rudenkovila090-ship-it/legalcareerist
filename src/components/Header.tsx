import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useCabinetGreeting } from '../lib/cabinetGreeting'

const nav = [
  { to: '/kadry/employers', label: 'Работодателям' },
  { to: '/kadry/candidates', label: 'Соискателям' },
  { to: '/community', label: 'Сообщество' },
  { to: '/events', label: 'Мероприятия' },
  { to: '/marketplace', label: 'Маркетплейс' },
  { to: '/blog', label: 'Блог' },
]

function IconAccount() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.5 20c0-3.9 3.4-6.5 7.5-6.5s7.5 2.6 7.5 6.5" />
    </svg>
  )
}

function linkClass({ isActive }: { isActive: boolean }) {
  return `shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-ink/[0.08] text-ink' : 'text-ink/60 hover:bg-ink/[0.04] hover:text-ink'
  }`
}

export default function Header() {
  const greeting = useCabinetGreeting()
  const { pathname } = useLocation()
  const headerRef = useRef<HTMLElement>(null)
  const hiddenRef = useRef(false)
  const [hiddenState, setHiddenState] = useState({ pathname: '', hidden: false })
  const headerHidden = hiddenState.pathname === pathname && hiddenState.hidden

  useEffect(() => {
    const header = headerRef.current
    if (!header) return
    hiddenRef.current = false

    // Не меняем привычную закрепленную навигацию на широком экране и в
    // кабинетах/экранах входа. Публичная шапка на телефонах и ноутбуках
    // возвращается по направлению прокрутки.
    const appRoute = pathname.startsWith('/cabinet') || pathname.startsWith('/account') || pathname.startsWith('/auth') ||
      pathname.endsWith('/activate') || pathname.endsWith('/success') || pathname.startsWith('/materials/download') ||
      pathname.startsWith('/materials/thanks')
    let lastY = Math.max(0, window.scrollY)
    let direction = 0
    let distance = 0
    let frame = 0

    const setHeaderHidden = (hidden: boolean) => {
      if (hiddenRef.current === hidden) return
      hiddenRef.current = hidden
      setHiddenState({ pathname, hidden })
    }

    const showHeader = () => {
      setHeaderHidden(false)
      direction = 0
      distance = 0
    }

    const update = () => {
      frame = 0
      const y = Math.max(0, window.scrollY) // Safari rubber-band may report negative scroll.
      const threshold = header.offsetHeight
      if (appRoute || window.innerWidth >= 1280 || y <= threshold) {
        showHeader()
        lastY = y
        return
      }

      const delta = y - lastY
      lastY = y
      if (Math.abs(delta) < 1) return

      const nextDirection = Math.sign(delta)
      if (nextDirection !== direction) {
        direction = nextDirection
        distance = 0
      }
      distance += Math.abs(delta)
      if (distance >= 12) {
        setHeaderHidden(nextDirection > 0)
        distance = 0
      }
    }

    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    const onResize = () => {
      showHeader()
      lastY = Math.max(0, window.scrollY)
      onScroll()
    }
    const onFocus = (event: FocusEvent) => {
      if (header.contains(event.target as Node)) showHeader()
    }
    const onPageShow = () => {
      showHeader()
      lastY = Math.max(0, window.scrollY)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('pageshow', onPageShow)
    header.addEventListener('focusin', onFocus)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('pageshow', onPageShow)
      header.removeEventListener('focusin', onFocus)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [pathname])

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-ink/10 bg-white/70 backdrop-blur-xl transition-transform duration-200 ease-out motion-reduce:transition-none [will-change:transform]"
      style={{ transform: headerHidden ? 'translateY(-100%)' : 'translateY(0)', pointerEvents: headerHidden ? 'none' : 'auto', paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className={`${greeting ? 'container-wide' : 'container-page'} flex h-16 items-center justify-between gap-4`}>
        <NavLink to="/" className="flex shrink-0 items-center gap-1.5">
          {/* На референсе иконка заметно выше двухстрочного текста — выступает
              и сверху, и снизу за его пределы, а не равна ему по высоте.
              viewBox обрезан по содержимому (было 0 0 100 100 с пустым полем
              справа от x=65 до 100) — иначе flex-gap не мог подвинуть текст
              вплотную, потому что упирался в пустой хвост самого SVG-бокса.
              Цвет — жестко #283953 (не currentColor/text-ink), чтобы не
              выцветал ни при каких обстоятельствах. См. legalcareerist-design/SKILL.md. */}
          <svg viewBox="20 0 50 100" className="h-14 w-7 shrink-0" fill="none" stroke="#283953" strokeWidth="3.5" strokeLinecap="round" aria-hidden="true">
            <line x1="26" y1="88" x2="26" y2="48" />
            <line x1="37" y1="78" x2="37" y2="32" />
            <line x1="48" y1="64" x2="48" y2="18" />
            <line x1="59" y1="50" x2="59" y2="4" />
          </svg>
          <span className="font-logo text-base font-bold leading-[1.15] tracking-tight text-ink">
            Карьерный
            <br />
            юрист
          </span>
        </NavLink>

        <nav aria-label="Основная навигация" className={`hidden items-center gap-1 ${greeting ? 'xl:flex' : 'lg:flex'} xl:gap-2`}>
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} className={linkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex min-w-0 items-center gap-3">
          {/* В кабинете: «Личный кабинет · Здравствуйте, Имя» слева от значка (имя записывает сам кабинет). */}
          {greeting && (
            <NavLink to="/cabinet" className="min-w-0 text-right leading-tight">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-gold sm:text-[11px]">Личный кабинет</span>
              <span className="block max-w-[8.5rem] truncate text-[13px] font-semibold text-ink min-[420px]:max-w-[12rem] sm:max-w-[16rem] sm:text-sm">Здравствуйте, {greeting}</span>
            </NavLink>
          )}
          {/* Личный кабинет: значок виден всем, ведёт на /cabinet (посетителям — «раздел в разработке», вход для администратора). */}
          <NavLink
            to="/cabinet"
            aria-label="Личный кабинет"
            title="Личный кабинет"
            className={({ isActive }) =>
              `flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${
                isActive ? 'border-ink bg-ink text-white' : 'border-ink/15 text-ink/70 hover:border-ink/40 hover:text-ink'
              }`
            }
          >
            <IconAccount />
          </NavLink>
        </div>
      </div>
      <div className={`relative ${greeting ? 'xl:hidden' : 'lg:hidden'}`}>
        <nav aria-label="Основная навигация" className="container-page flex items-center gap-1 overflow-x-auto pb-3 pr-10">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} className={linkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        {/* Подсказка, что строка прокручивается вправо — overflow-x-auto на
            тач-устройствах не показывает скроллбар сам, без этой стрелки
            человек не узнает, что справа есть еще пункты меню. */}
        <div className="pointer-events-none absolute inset-y-0 right-0 flex w-10 items-center justify-end bg-gradient-to-l from-white to-transparent pb-3">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-ink/40">
            <path d="M9 6l6 6-6 6" />
          </svg>
        </div>
      </div>
    </header>
  )
}
