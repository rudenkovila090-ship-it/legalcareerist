import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PageHero from '../../components/PageHero'
import Testimonials from '../../components/Testimonials'
import { consultationTestimonials } from '../../data/testimonials'
import FAQSection from '../../components/FAQSection'
import VacancyCardContent, { vacancyCardClass } from '../../components/VacancyCardContent'
import PhoneInput from '../../components/PhoneInput'
import LeadSuccessCard from '../../components/LeadSuccessCard'
import { submitLead, nextTicketNumber, leadSubmissionId, withLeadSubmission } from '../../lib/leadFormCompatibility'
import { vacancies } from '../../data/vacancies'
import { IndustryFilter, EducationFilter } from '../../components/VacancyFilters'
import {
  SPECIALIZATIONS, EMPLOYMENT_TYPES, WORK_SCHEDULES, EXPERIENCE_BUCKETS,
  type Specialization, type WorkFormat, type EmploymentType, type WorkSchedule,
  type ExperienceBucket, type EducationLevel,
} from '../../types'
import KnowledgeList from '../KnowledgeList'
import CareerReserve from './CareerReserve'
import CareerConsultation from './CareerConsultation'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { pluralRu } from '../../lib/plural'
import { SHOW_PERSONAL_ACCOUNTS } from '../../lib/featureFlags'
import KadryFooter from './KadryFooter'
import HowHeardField from '../../components/HowHeardField'
import ConsentCheck from '../../components/ConsentCheck'
import { consentOf } from '../../lib/consent'


const benefits = [
  { title: 'Подбор работы без лишних хлопот', text: 'Берем переговоры с работодателем на себя и сопровождаем вас от заявки до выхода на позицию.' },
  { title: 'Только юридический рынок', text: 'Понимаем специфику профессии — говорим с вами на одном языке с первого дня.' },
  { title: 'Поддержка на каждом этапе', text: 'От первой заявки до выхода на позицию — или от разбора карьерной ситуации до плана действий.' },
]

const faqItems = [
  { q: 'В чем разница между кадровым резервом и консультацией?', a: 'Кадровый резерв — подбор вакансий под ваш профиль. Консультация — работа с карьерным консультантом: резюме, собеседования, стратегия поиска, карьерные кризисы.' },
  { q: 'Можно воспользоваться и тем, и другим?', a: 'Да, это независимые услуги — можно подать заявку в резерв и отдельно записаться на консультацию.' },
  { q: 'Как быстрее получить доступ к вакансиям?', a: 'Резиденты Сообщества видят новые вакансии первыми — раньше кадрового резерва и открытого рынка.' },
]

function IconHome() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <path d="M4 11.5L12 4l8 7.5" />
      <path d="M6 10v9h12v-9" />
    </svg>
  )
}
function IconList() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <path d="M8 6.5h12M8 12h12M8 17.5h12" />
      <circle cx="3.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="3.5" cy="17.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  )
}
function IconStar() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" />
    </svg>
  )
}
function IconArchive() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <rect x="3.5" y="4.5" width="17" height="4.5" rx="1" />
      <path d="M4.5 9v9a1.5 1.5 0 0 0 1.5 1.5h12A1.5 1.5 0 0 0 19.5 18V9" />
      <path d="M10 13h4" />
    </svg>
  )
}
function IconBook2() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <path d="M4 5.5c1.5-1 4-1.3 6-.5v14c-2-.8-4.5-.5-6 .5v-14z" />
      <path d="M20 5.5c-1.5-1-4-1.3-6-.5v14c2-.8 4.5-.5 6 .5v-14z" />
    </svg>
  )
}
function IconAccountCircle() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="10" r="3" />
      <path d="M6 18.5c1.2-2.3 3.4-3.5 6-3.5s4.8 1.2 6 3.5" />
    </svg>
  )
}

const candidateTabs = [
  { id: 'overview', label: 'Главное', icon: IconHome },
  { id: 'vacancies', label: 'Вакансии', icon: IconList },
  { id: 'consultation', label: 'Карьерная консультация', icon: IconStar },
  { id: 'reserve', label: 'Кадровый резерв', icon: IconArchive },
  { id: 'knowledge', label: 'База знаний', icon: IconBook2 },
  { id: 'account', label: 'Личный кабинет', icon: IconAccountCircle },
] as const

// Раздел «Вакансии» на стороне соискателя — тот же справочник направлений,
// формат/занятость/город/опыт/образование/отрасль компании, что и на доске вакансий.
const vacancySpecIds: Specialization[] = ['inhouse', 'consulting', 'advocacy', 'notary', 'law_enforcement', 'government']
const vacancySpecs = vacancySpecIds.map((id) => SPECIALIZATIONS.find((s) => s.id === id)!)

const CITIES = [...new Set(vacancies.filter(v => v.status === 'open').map(v => v.city))].sort((a, b) => a.localeCompare(b, 'ru'))

const formats: { id: WorkFormat; label: string }[] = [
  { id: 'office', label: 'Офис' },
  { id: 'hybrid', label: 'Гибрид' },
  { id: 'remote', label: 'Дистанционно' },
]

function parseMinSalary(text: string) {
  return Number(text.replace(/\D/g, '')) || 0
}

function filterParam<T extends string>(params: URLSearchParams, key: string, options: readonly T[], fallback: T): T {
  const value = params.get(key) as T
  return options.includes(value) ? value : fallback
}

export default function Candidates() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = candidateTabs.find(item => item.id === searchParams.get('tab'))?.id ?? 'overview'
  function setFilter(key: string, value: string | string[], fallback = '') {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous)
      next.delete(key)
      for (const item of typeof value === 'string' ? [value] : value) if (item && item !== fallback) next.append(key, item)
      return next
    }, { replace: true })
  }
  const setTab = (value: (typeof candidateTabs)[number]['id']) => setFilter('tab', value, 'overview')
  // Сброс скролла наверх при переключении подвкладки — иначе при переходе
  // снизу одной вкладки страница показывала низ следующей.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  // Keep the list context in its URL so browser Back and the detail-page link restore it.
  const spec = filterParam(searchParams, 'spec', ['all', ...vacancySpecIds], 'all')
  const format = filterParam(searchParams, 'format', ['any', ...formats.map(f => f.id)], 'any')
  const schedule = filterParam(searchParams, 'schedule', ['any', ...WORK_SCHEDULES.map(s => s.id)], 'any')
  const employment = filterParam(searchParams, 'employment', ['any', ...EMPLOYMENT_TYPES.map(e => e.id)], 'any')
  const city = searchParams.get('city') ?? ''
  const experience = filterParam(searchParams, 'experience', ['any', ...EXPERIENCE_BUCKETS.map(e => e.id)], 'any')
  const salaryText = searchParams.get('salary') ?? ''
  const educationSel = useMemo(() => new Set(searchParams.getAll('education') as EducationLevel[]), [searchParams])
  const industrySel = useMemo(() => new Set(searchParams.getAll('industry')), [searchParams])
  const setSpec = (value: Specialization | 'all') => setFilter('spec', value, 'all')
  const setFormat = (value: WorkFormat | 'any') => setFilter('format', value, 'any')
  const setSchedule = (value: WorkSchedule | 'any') => setFilter('schedule', value, 'any')
  const setEmployment = (value: EmploymentType | 'any') => setFilter('employment', value, 'any')
  const setCity = (value: string) => setFilter('city', value)
  const setExperience = (value: ExperienceBucket | 'any') => setFilter('experience', value, 'any')
  const setSalaryText = (value: string) => setFilter('salary', value)
  const setEducationSel = (value: Set<EducationLevel>) => setFilter('education', [...value])
  const setIndustrySel = (value: Set<string>) => setFilter('industry', [...value])

  const minSalary = parseMinSalary(salaryText)

  // «Не знаете, с чего начать?» — вместо прямой ссылки в Telegram открывает
  // обычную лид-форму (formType 'support_request', как и в разделе Мероприятий),
  // чтобы заявка уходила в CRM/уведомление админу, а не терялась вне сайта.
  const [supportOpen, setSupportOpen] = useState(false)
  const [supportForm, setSupportForm] = useState({ fio: '', phone: '', email: '', telegram: '', question: '', howHeard: '' })
  const [supportTicket, setSupportTicket] = useState<string | null>(null)
  const [supportMissing, setSupportMissing] = useState(false)

  function closeSupportModal() {
    setSupportOpen(false)
    setSupportForm({ fio: '', phone: '', email: '', telegram: '', question: '', howHeard: '' })
    setSupportTicket(null)
    setSupportMissing(false)
  }

  async function handleSupportSubmit(e: FormEvent) {
    e.preventDefault()
    const consent = consentOf(e)
    setSupportMissing(false)
    if (!supportForm.fio.trim() || !supportForm.phone.trim() || !supportForm.email.trim() || !supportForm.telegram.trim()) {
      setSupportMissing(true)
      return
    }
    const ticketNumber = await nextTicketNumber()
    const received = await submitLead({
      requestId: leadSubmissionId(e),
      sourceBlock: 'kadry',
      formType: 'support_request',
      name: supportForm.fio,
      contact: [supportForm.phone, supportForm.email, supportForm.telegram].filter(Boolean).join(' / '),
      phone: supportForm.phone || undefined,
      email: supportForm.email || undefined,
      telegram: supportForm.telegram || undefined,
      serviceOverride: 'вопрос',
      ticketNumber,
      howHeard: supportForm.howHeard,
      interest: supportForm.question.trim() ? [`Вопрос: ${supportForm.question.trim()}`] : [],
      consent,
    })
    setSupportTicket(received.ticketNumber ?? ticketNumber)
  }
  useDocumentTitle('Кадры — Соискателям')

  const filteredVacancies = useMemo(() => {
    return vacancies.filter((v) => {
      if (v.status !== 'open') return false
      if (spec !== 'all' && !v.specialization.includes(spec)) return false
      if (format !== 'any' && v.format !== format) return false
      if (schedule !== 'any' && v.schedule !== schedule) return false
      if (employment !== 'any' && v.employment !== employment) return false
      if (city && v.city !== city) return false
      if (experience !== 'any' && v.experience !== experience) return false
      if (educationSel.size > 0 && !v.education.some((e) => educationSel.has(e))) return false
      if (industrySel.size > 0 && !v.companyIndustry.some((t) => industrySel.has(t))) return false
      if (minSalary > 0 && (v.salaryFrom ?? 0) < minSalary && (v.salaryTo ?? 0) < minSalary) return false
      return true
    })
  }, [spec, format, schedule, employment, city, experience, educationSel, industrySel, minSalary])

  return (
    <div>
      {/* Вкладки раздела «Соискателям» — закреплены (sticky), остаются на
          экране при скролле. top-16 — сразу под шапкой сайта (h-16). */}
      <div className="sticky top-16 z-20 border-b border-ink/10 bg-white/95 py-3 backdrop-blur-xl [transform:translateZ(0)] [will-change:transform]">
        <div className="container-page">
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-white">Соискателям</span>
          {/* Без flex-wrap — высота панели всегда постоянна (важна для
              top-[Npx] у sticky-формы отклика справа), при нехватке
              ширины вкладки скроллятся по горизонтали, а не переносятся. */}
          <div className="flex min-w-0 flex-1 justify-start gap-2 overflow-x-auto lg:justify-end">
          {candidateTabs.filter((t) => t.id !== 'account' || SHOW_PERSONAL_ACCOUNTS).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                tab === t.id ? 'bg-ink text-white' : 'border border-ink/15 text-ink/60 hover:text-ink'
              }`}
            >
              <t.icon />
              {t.label}
            </button>
          ))}
          </div>
        </div>
        </div>
      </div>

      {tab === 'overview' && (
        <>
          <div id="hero">
            <PageHero
              wide
              eyebrow="Кадровое юридическое агентство"
              title="Ищете работу или карьерный ориентир? Мы рядом на каждом шаге"
              description="Подбор вакансий, карьерные консультации — для студентов, юристов и начинающих специалистов юридического рынка."
            />
          </div>

          {/* Преимущества */}
          <section className="border-y border-ink/10 bg-white py-12">
            <div className="container-page">
              <div className="mb-2 text-sm font-medium uppercase tracking-wide text-gold">Преимущества</div>
              <h2 className="mb-6 text-2xl font-semibold">Почему соискатели обращаются к нам</h2>
              <div className="grid gap-4 sm:grid-cols-3">
                {benefits.map((b) => (
                  <div data-frame key={b.title} className="glass rounded-frame p-5">
                    <div className="font-semibold">{b.title}</div>
                    <p className="mt-2 text-sm text-ink/60">{b.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Отзывы */}
          <Testimonials items={consultationTestimonials} compact />

          {/* FAQ */}
          <FAQSection items={faqItems} title="Частые вопросы" />

          {/* Доп. призыв к действию */}
          <section className="container-page pb-16">
            <div className="rounded-2xl bg-ink px-6 py-10 text-center text-white sm:px-10">
              <div className="text-xl font-semibold">Не знаете, с чего начать?</div>
              <p className="mx-auto mt-2 max-w-lg text-sm text-white/70">
                Напишите нам — подскажем, какая услуга подойдет именно вам.
              </p>
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="mt-5 inline-block rounded-full bg-gold-light px-6 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-white"
              >
                Напишите нам
              </button>
            </div>
          </section>

          {supportOpen && (
            <div
              className="fixed inset-0 z-50 flex items-end justify-center bg-ink/70 p-0 sm:items-center sm:p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) closeSupportModal()
              }}
            >
              <div data-frame className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-frame bg-white p-6 text-ink sm:rounded-frame sm:p-8">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="text-lg font-semibold">Не знаете, с чего начать?</h3>
                  <button type="button" onClick={closeSupportModal} className="text-ink/40 hover:text-ink" aria-label="Закрыть">
                    ✕
                  </button>
                </div>
                {supportTicket ? (
                  <LeadSuccessCard
                    ticket={supportTicket}
                    description="Мы напишем вам в ближайшее время и подскажем, какая услуга подойдет."
                  />
                ) : (
                  <form onSubmit={withLeadSubmission(handleSupportSubmit)} className="grid gap-3">
                    <p className="text-sm text-ink/60">Оставьте контакты — подскажем, какая услуга подойдет именно вам.</p>
                    <input aria-label="ФИО"
                      value={supportForm.fio}
                      onChange={(e) => setSupportForm((s) => ({ ...s, fio: e.target.value }))}
                      placeholder="ФИО"
                      required
                      className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
                    />
                    <PhoneInput
                      value={supportForm.phone}
                      onChange={(v) => setSupportForm((s) => ({ ...s, phone: v }))}
                      required
                      className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
                    />
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input aria-label="Почта"
                        type="email"
                        value={supportForm.email}
                        onChange={(e) => setSupportForm((s) => ({ ...s, email: e.target.value }))}
                        placeholder="Почта"
                        required
                        className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
                      />
                      <input aria-label="Telegram"
                        value={supportForm.telegram}
                        onChange={(e) => setSupportForm((s) => ({ ...s, telegram: e.target.value }))}
                        placeholder="Telegram"
                        required
                        className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
                      />
                    </div>
                    <textarea aria-label="Ваш вопрос (необязательно)"
                      value={supportForm.question}
                      onChange={(e) => setSupportForm((s) => ({ ...s, question: e.target.value }))}
                      placeholder="Ваш вопрос (необязательно)"
                      rows={3}
                      className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none"
                    />
                    <HowHeardField value={supportForm.howHeard} onChange={(v) => setSupportForm((f) => ({ ...f, howHeard: v }))} className="rounded-lg border border-ink/15 px-4 py-2.5 text-sm placeholder:text-ink/40 focus:border-ink/40 focus:outline-none" />
                    {supportMissing && (
                      <p className="text-sm text-red-600">Заполните все поля — ФИО, телефон, почту и Telegram.</p>
                    )}
                    <ConsentCheck />
                    <button
                      type="submit"
                      className="rounded-full bg-ink py-3 text-sm font-semibold text-white transition-colors hover:bg-ink/90"
                    >
                      Отправить
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'vacancies' && (
        <section className="container-page pb-12" aria-label="Поиск вакансий">
          <h1 className="sr-only">Вакансии</h1>
          {/* relative z-20 — у .glass своя изолированная область наложения
              (isolation: isolate), без явного z-index раскрывающиеся списки
              фильтров все равно оказывались под карточками вакансий ниже. */}
          <div data-frame className="glass relative z-20 mb-5 space-y-2 rounded-frame p-2.5">
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              <select aria-label="Направление"
                value={spec}
                onChange={(e) => setSpec(e.target.value as Specialization | 'all')}
                className="h-8 min-w-0 rounded-lg border border-ink/15 bg-white px-2 py-1 text-base sm:h-7 sm:text-xs"
              >
                <option value="all">{spec === 'all' ? 'Направление' : 'Все направления'}</option>
                {vacancySpecs.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
              <IndustryFilter compact value={industrySel} onChange={setIndustrySel} />
              <EducationFilter compact value={educationSel} onChange={setEducationSel} />
              <select aria-label="Город"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="h-8 min-w-0 rounded-lg border border-ink/15 bg-white px-2 py-1 text-base sm:h-7 sm:text-xs"
              >
                <option value="">{!city ? 'Город' : 'Все города'}</option>
                {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select aria-label="Опыт работы"
                value={experience}
                onChange={(e) => setExperience(e.target.value as ExperienceBucket | 'any')}
                className="h-8 min-w-0 rounded-lg border border-ink/15 bg-white px-2 py-1 text-base sm:h-7 sm:text-xs"
              >
                <option value="any">{experience === 'any' ? 'Опыт работы' : 'Любой опыт'}</option>
                {EXPERIENCE_BUCKETS.map((b) => (
                  <option key={b.id} value={b.id}>{b.label}</option>
                ))}
              </select>
              <input aria-label="Заработная плата, ₽ (например, 100 000)"
                value={salaryText}
                onChange={(e) => setSalaryText(e.target.value)}
                placeholder="Зарплата от, ₽"
                className="h-8 min-w-0 rounded-lg border border-ink/15 bg-white px-2 py-1 text-base sm:h-7 sm:text-xs"
              />
              <select aria-label="Формат"
                value={format}
                onChange={(e) => setFormat(e.target.value as WorkFormat | 'any')}
                className="h-8 min-w-0 rounded-lg border border-ink/15 bg-white px-2 py-1 text-base sm:h-7 sm:text-xs"
              >
                <option value="any">{format === 'any' ? 'Формат' : 'Любой формат'}</option>
                {formats.map((f) => (
                  <option key={f.id} value={f.id}>{f.label}</option>
                ))}
              </select>
              <select aria-label="График"
                value={schedule}
                onChange={(e) => setSchedule(e.target.value as WorkSchedule | 'any')}
                className="h-8 min-w-0 rounded-lg border border-ink/15 bg-white px-2 py-1 text-base sm:h-7 sm:text-xs"
              >
                <option value="any">{schedule === 'any' ? 'График' : 'Любой график'}</option>
                {WORK_SCHEDULES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
              <select aria-label="Занятость"
                value={employment}
                onChange={(e) => setEmployment(e.target.value as EmploymentType | 'any')}
                className="h-8 min-w-0 rounded-lg border border-ink/15 bg-white px-2 py-1 text-base sm:h-7 sm:text-xs"
              >
                <option value="any">{employment === 'any' ? 'Занятость' : 'Любая занятость'}</option>
                {EMPLOYMENT_TYPES.map((f) => (
                  <option key={f.id} value={f.id}>{f.label}</option>
                ))}
              </select>
            </div>

            <div className="text-xs text-ink/50">{filteredVacancies.length} {pluralRu(filteredVacancies.length, ['вакансия', 'вакансии', 'вакансий'])}</div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredVacancies.map((v) => (
              <Link
                key={v.id}
                to={`/vacancies/${v.slug}`}
                state={{ vacancyReturnTo: `/kadry/candidates?${searchParams.toString()}` }}
                data-frame className={vacancyCardClass}
              >
                <VacancyCardContent vacancy={v} />
              </Link>
            ))}
            {filteredVacancies.length === 0 && <p className="text-ink/50">По заданным фильтрам вакансий не найдено.</p>}
          </div>
        </section>
      )}

      {tab === 'consultation' && <CareerConsultation embedded />}
      {tab === 'reserve' && <CareerReserve embedded />}

      {tab === 'knowledge' && (
        <section className="container-page pb-16">
          <div className="mb-2 text-sm font-medium uppercase tracking-wide text-gold">База знаний</div>
          <h2 className="mb-6 text-2xl font-semibold">Статьи, чек-листы и глоссарий для соискателей</h2>
          <KnowledgeList
            audience="candidates"
            eyebrow="Кадры · Соискателям"
            title="База знаний"
            compact
          />
        </section>
      )}

      {tab === 'account' && (
        <section className="container-page pb-16">
          <div className="rounded-2xl bg-ink px-6 py-10 text-center text-white sm:px-10">
            <div className="text-sm font-medium uppercase tracking-wide text-gold-light">Личный кабинет</div>
            <h2 className="mt-2 text-2xl font-semibold">Заявки, статусы и документы в одном месте</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-white/70">
              Сквозной личный кабинет для работодателей и соискателей — демо-каркас раздела.
            </p>
            <Link to="/account" className="mt-5 inline-block rounded-full bg-gold-light px-6 py-2.5 text-sm font-semibold text-ink hover:opacity-90">
              Перейти в личный кабинет
            </Link>
          </div>
        </section>
      )}
      <KadryFooter />
    </div>
  )
}
