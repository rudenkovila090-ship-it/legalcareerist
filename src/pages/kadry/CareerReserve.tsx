import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import PageHero from '../../components/PageHero'
import FAQSection from '../../components/FAQSection'
import SectionRail from '../../components/SectionRail'
import { submitLead, uploadDocument, leadSubmissionId, withLeadSubmission } from '../../lib/leads'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import PhoneInput from '../../components/PhoneInput'
import LeadSuccessCard from '../../components/LeadSuccessCard'
import HowHeardField from '../../components/HowHeardField'
import ConsentCheck from '../../components/ConsentCheck'
import { consentOf } from '../../lib/consent'

const proof = [
  { value: '8 000+', label: 'кандидатов в кадровом резерве' },
  { value: '20+', label: 'позиций закрыто' },
  { value: '2 мин', label: 'чтобы подать заявку' },
]

function IconHandshake() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M3.5 12.5l3.7-3.7a2 2 0 0 1 2.83 0l1.47 1.47M20.5 12.5l-3.7-3.7a2 2 0 0 0-2.83 0L12.5 10.3" />
      <path d="M7.2 10.8l-3.7 3.7 3 3a2 2 0 0 0 2.83 0l.5-.5M16.8 10.8l3.7 3.7-3 3a2 2 0 0 1-2.83 0l-3.37-3.37a1.5 1.5 0 0 1 0-2.12v0a1.5 1.5 0 0 1 2.12 0l1.25 1.25" />
    </svg>
  )
}
function IconTarget() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
    </svg>
  )
}
function IconFlagCheck() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M6 21V4" />
      <path d="M6 4.5h12l-3 3.5 3 3.5H6" />
    </svg>
  )
}

const benefits = [
  { icon: IconHandshake, title: 'Подбор без лишних хлопот', text: 'Берем переговоры с работодателем на себя — вам не нужно самим искать вакансии и откликаться.' },
  { icon: IconTarget, title: 'Только релевантные вакансии', text: 'Предлагаем позиции, которые реально подходят под ваш опыт и ожидания — без спама.' },
  { icon: IconFlagCheck, title: 'Сопровождение до оффера', text: 'Готовим к встрече с работодателем и на связи до самого выхода на позицию.' },
]

const steps = [
  { title: 'Подаете заявку на вступление в кадровый резерв', text: 'Специализация, опыт, ожидания по зарплате и формату работы — 2 минуты.' },
  { title: 'Попадаете в кадровый резерв', text: 'Мы держим связь и предлагаем вакансии, которые реально подходят — без спама нерелевантными офферами.' },
  { title: 'Скрининг по релевантной вакансии', text: 'Проводим короткий созвон, если появляется подходящая вакансия и вы отметили, что хотите на нее откликнуться.' },
  { title: 'Собеседование и оффер', text: 'Мы готовим вас к встрече с работодателем и сопровождаем до выхода на позицию.' },
]

const cascade = [
  { title: 'Резиденты Сообщества', text: 'Видят новые вакансии первыми — иногда за несколько дней до открытого рынка.' },
  { title: 'Кадровый резерв', text: 'Следующими получают предложение те, кто уже в нашей базе 8 000+ кандидатов.' },
  { title: 'Открытый рынок', text: 'Если позиция не закрылась резидентами или резервом — публикуем ее в открытом доступе.' },
]

const positions = [
  'Помощник юриста', 'Помощник адвоката', 'Младший юрист', 'Секретарь',
  'Секретарь судебного заседания', 'Секретарь нотариальной конторы',
  'Делопроизводитель', 'Помощник патентного поверенного',
  'Помощник арбитражного управляющего', 'Офис-менеджер', 'Бизнес-ассистент', 'SMM-специалист',
]

const faqItems = [
  { q: 'Сколько это стоит для меня?', a: 'Нисколько — расходы на подбор мы берем на себя.' },
  { q: 'Что если мне ничего не предложат сразу?', a: 'Заявка остается в кадровом резерве — мы возвращаемся к ней, как только появляется подходящая вакансия.' },
  { q: 'Как быстрее получить доступ к вакансиям?', a: 'Резиденты Сообщества видят новые вакансии первыми. Подробнее — на странице «Сообщество».' },
  { q: 'Какой опыт нужен?', a: 'Мы работаем с начинающими и средними специалистами — студентами последних курсов, выпускниками, помощниками с небольшим опытом.' },
]

const railItems = [
  { id: 'hero', label: 'Кадровый резерв' },
  { id: 'how', label: 'Как это работает' },
  { id: 'access', label: 'Доступ к вакансиям' },
  { id: 'positions', label: 'Позиции' },
  { id: 'faq', label: 'FAQ' },
]

export default function CareerReserve({ embedded = false }: { embedded?: boolean }) {
  useDocumentTitle('Кадровый резерв')
  const [form, setForm] = useState({ name: '', email: '', phone: '', telegram: '', position: '', city: '', university: '', howHeard: '' })
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const [sent, setSent] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const consent = consentOf(e)
    if (!form.name.trim() || (!form.email.trim() && !form.phone.trim())) return
    const receipt = await submitLead({
      requestId: leadSubmissionId(e),
      sourceBlock: 'kadry',
      formType: 'candidate_application',
      goal: 'lead_reserve',
      name: form.name,
      contact: [form.email, form.phone, form.telegram].filter(Boolean).join(' / '),
      phone: form.phone || undefined,
      email: form.email || undefined,
      telegram: form.telegram || undefined,
      howHeard: form.howHeard,
      interest: [
        form.position ? `Запрос: ${form.position}` : '',
        form.city.trim() ? `Город: ${form.city.trim()}` : '',
        form.university.trim() ? `Университет: ${form.university.trim()}` : '',
        resumeFile ? 'Резюме — приложено документом ниже' : '',
      ].filter(Boolean),
      consent,
    })
    await uploadDocument(resumeFile, 'Резюме', form.name, receipt.receiptId)
    setSent(true)
  }

  const [priorityForm, setPriorityForm] = useState({ name: '', phone: '', email: '', telegram: '', position: '', city: '', university: '', howHeard: '' })
  const [priorityResumeFile, setPriorityResumeFile] = useState<File | null>(null)
  const [prioritySent, setPrioritySent] = useState(false)

  async function handlePrioritySubmit(e: FormEvent) {
    e.preventDefault()
    const consent = consentOf(e)
    if (!priorityForm.name.trim() || !priorityForm.phone.trim()) return
    const receipt = await submitLead({
      requestId: leadSubmissionId(e),
      sourceBlock: 'kadry',
      formType: 'reserve_join_request',
      goal: 'lead_reserve',
      name: priorityForm.name,
      contact: [priorityForm.phone, priorityForm.email, priorityForm.telegram].filter(Boolean).join(' / '),
      phone: priorityForm.phone || undefined,
      email: priorityForm.email || undefined,
      telegram: priorityForm.telegram || undefined,
      howHeard: priorityForm.howHeard,
      interest: [
        'Запрос: Вступление в кадровый резерв',
        priorityForm.position.trim() ? `Должность: ${priorityForm.position.trim()}` : '',
        priorityForm.city.trim() ? `Город: ${priorityForm.city.trim()}` : '',
        priorityForm.university.trim() ? `Университет: ${priorityForm.university.trim()}` : '',
        priorityResumeFile ? 'Резюме — приложено документом ниже' : '',
      ].filter(Boolean),
      consent,
    })
    await uploadDocument(priorityResumeFile, 'Резюме', priorityForm.name, receipt.receiptId)
    setPrioritySent(true)
  }

  return (
    <div>
      <SectionRail items={railItems} />

      {!embedded && (
        <div id="hero">
          <PageHero
            eyebrow="Кадры · Соискателям"
            title="Кадровый резерв: бесплатный подбор работы для юристов"
            description="Подайте заявку один раз — мы будем предлагать вам релевантные вакансии, пока не найдется подходящая."
          />
        </div>
      )}

      {!embedded && (
        <div className="container-page flex flex-wrap gap-3 pt-8">
          <Link to="/kadry/candidates" className="rounded-full border border-ink/15 px-4 py-1.5 text-sm font-medium text-ink/60 hover:text-ink">
            ← Соискателям
          </Link>
          <span className="rounded-full bg-ink px-4 py-1.5 text-sm font-medium text-white">Кадровый резерв</span>
          <Link to="/kadry/candidates/consultation" className="rounded-full border border-ink/15 px-4 py-1.5 text-sm font-medium text-ink/60 hover:text-ink">
            Карьерная консультация
          </Link>
        </div>
      )}

      {/* Что такое кадровый резерв — вводный блок (текст владельца) */}
      <section className="container-page pt-10">
        <div className="mb-2 text-sm font-medium uppercase tracking-wide text-gold">Что такое кадровый резерв</div>
        <p className="max-w-3xl text-lg leading-relaxed text-ink/80">
          Это закрытая база проверенных кандидатов, которых мы знаем лично или по результатам отбора. Когда работодателю нужен сотрудник, мы предлагаем ему людей из резерва, а не ищем с нуля. Кандидаты узнают о подходящих вакансиях раньше открытой публикации.
        </p>
      </section>

      {/* Соц. доказательства */}
      <section className="container-page py-12">
        <div className="grid gap-3 sm:grid-cols-3">
          {proof.map((p) => (
            <div data-frame key={p.label} className="rounded-frame border border-ink/10 bg-white p-4">
              <div className="text-2xl font-semibold text-ink">{p.value}</div>
              <div className="mt-1 text-sm text-ink/60">{p.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Преимущества */}
      <section className="border-y border-ink/10 bg-white py-12">
        <div className="container-page">
          <div className="mb-2 text-sm font-medium uppercase tracking-wide text-gold">Преимущества</div>
          <h2 className="mb-6 text-2xl font-semibold">Почему стоит вступить в резерв</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {benefits.map((b) => (
              <div data-frame key={b.title} className="glass rounded-frame p-5">
                <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-full bg-gold-light/25 text-ink">
                  <b.icon />
                </div>
                <div className="font-semibold">{b.title}</div>
                <p className="mt-2 text-sm text-ink/60">{b.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Как это работает */}
      <section id="how" className="container-page py-12">
        <div className="mb-2 text-sm font-medium uppercase tracking-wide text-gold">Как это работает</div>
        <h2 className="mb-6 text-2xl font-semibold">От заявки до выхода на работу</h2>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li data-frame key={s.title} className="glass rounded-frame p-5">
              <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-full bg-gold-light/30 text-sm font-semibold text-ink">
                {i + 1}
              </div>
              <div className="font-semibold">{s.title}</div>
              <p className="mt-2 text-sm text-ink/60">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Доступ к вакансиям */}
      <section id="access" className="border-y border-ink/10 bg-white py-12">
        <div className="container-page">
          <div className="mb-2 text-sm font-medium uppercase tracking-wide text-gold">Доступ к вакансиям</div>
          <h2 className="mb-2 text-2xl font-semibold">Кто узнает о новых вакансиях первым</h2>
          <p className="mb-6 text-sm text-ink/60">
            Вакансия открывается по приоритету, прежде чем попасть в открытый доступ — чем раньше вы в нашей базе, тем выше шанс успеть.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            {cascade.map((c, i) => (
              <div data-frame key={c.title} className="glass rounded-frame p-5">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink/40">Приоритет {i + 1}</div>
                <div className="font-semibold">{c.title}</div>
                <p className="mt-2 text-sm text-ink/60">{c.text}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 rounded-2xl bg-ink px-6 py-8 text-white sm:px-10 sm:py-10">
            <div className="text-center">
              <div className="text-xl font-semibold">Хотите попасть в кадровый резерв?</div>
              <p className="mx-auto mt-2 max-w-lg text-sm text-white/70">
                Оставьте контакты — добавим вас в кадровый резерв и будем предлагать релевантные
                вакансии по приоритету, до того как они попадут в открытый доступ.
              </p>
            </div>

            {prioritySent ? (
              <div className="mx-auto mt-6 max-w-md">
                <LeadSuccessCard dark description="Мы свяжемся с вами, чтобы оформить вступление в кадровый резерв." />
              </div>
            ) : (
              <form className="mx-auto mt-6 grid max-w-2xl gap-3 sm:grid-cols-2" onSubmit={withLeadSubmission(handlePrioritySubmit)}>
                <input aria-label="ФИО"
                  className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="ФИО"
                  value={priorityForm.name}
                  onChange={(e) => setPriorityForm((f) => ({ ...f, name: e.target.value }))}
                />
                <PhoneInput
                  className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  value={priorityForm.phone}
                  onChange={(value) => setPriorityForm((f) => ({ ...f, phone: value }))}
                />
                <input aria-label="Почта"
                  className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Почта"
                  value={priorityForm.email}
                  onChange={(e) => setPriorityForm((f) => ({ ...f, email: e.target.value }))}
                />
                <input aria-label="Telegram"
                  className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Telegram"
                  value={priorityForm.telegram}
                  onChange={(e) => setPriorityForm((f) => ({ ...f, telegram: e.target.value }))}
                />
                <input aria-label="Город"
                  className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Город"
                  value={priorityForm.city}
                  onChange={(e) => setPriorityForm((f) => ({ ...f, city: e.target.value }))}
                />
                <input aria-label="Университет"
                  className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Университет"
                  value={priorityForm.university}
                  onChange={(e) => setPriorityForm((f) => ({ ...f, university: e.target.value }))}
                />
                <input aria-label="Должность"
                  className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Должность"
                  value={priorityForm.position}
                  onChange={(e) => setPriorityForm((f) => ({ ...f, position: e.target.value }))}
                />
                <label className="col-span-full flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-white/25 bg-white/5 px-4 py-3 text-sm text-white/60 hover:border-white/40">
                  <span>{priorityResumeFile ? priorityResumeFile.name : 'Загрузить резюме (PDF)'}</span>
                  <span className="shrink-0 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white">Выбрать файл</span>
                  <input
                    type="file"
                    accept=".pdf"
                    className="hidden"
                    onChange={(e) => setPriorityResumeFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <div className="col-span-full">
                  <HowHeardField value={priorityForm.howHeard} onChange={(v) => setPriorityForm((f) => ({ ...f, howHeard: v }))} className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none" />
                </div>
                <ConsentCheck tone="dark" className="col-span-full" />
                <button
                  id="btn-reserve-submit"
                  type="submit"
                  className="col-span-full rounded-full bg-gold-light py-3 text-sm font-semibold text-ink transition-colors hover:bg-white"
                >
                  Вступить в кадровый резерв
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Какие позиции */}
      <section id="positions" className="container-page py-12">
        <div className="mb-2 text-sm font-medium uppercase tracking-wide text-gold">Какие позиции</div>
        <h2 className="mb-6 text-2xl font-semibold">С чем мы чаще всего помогаем</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {positions.map((p) => (
            <div key={p} className="rounded-lg bg-ink/[0.04] px-4 py-3 text-sm font-medium">{p}</div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <div id="faq">
        <FAQSection items={faqItems} title="Вопросы о кадровом резерве" />
      </div>

      {/* Доп. призыв к действию + заявка */}
      <section id="lead-form" className="bg-ink py-16 text-white">
        <div className="container-page grid grid-cols-1 gap-10 lg:grid-cols-2">
          <div>
            <div className="mb-2 text-sm font-medium uppercase tracking-wide text-gold-light">Оставить заявку</div>
            <h2 className="mb-4 text-3xl font-semibold">Расскажите о себе — подберем подходящие вакансии</h2>
            <p className="text-white/70">
              Опишите специализацию и опыт — свяжемся, как только появится подходящая позиция. Подбор для соискателей бесплатный.
            </p>
          </div>

          <div data-frame className="glass-dark rounded-frame p-6 sm:p-8">
            {sent ? (
              <LeadSuccessCard dark description="Мы свяжемся с вами, как только появится подходящая вакансия." />
            ) : (
              <form className="grid gap-3 sm:grid-cols-2" onSubmit={withLeadSubmission(handleSubmit)}>
                <input aria-label="ФИО"
                  className="rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="ФИО"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
                <input aria-label="Специализация / позиция"
                  className="rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Специализация / позиция"
                  value={form.position}
                  onChange={(e) => setForm((f) => ({ ...f, position: e.target.value }))}
                />
                <input aria-label="Почта"
                  className="rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Почта"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
                <PhoneInput
                  className="rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  value={form.phone}
                  onChange={(value) => setForm((f) => ({ ...f, phone: value }))}
                />
                <input aria-label="Telegram"
                  className="rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Telegram"
                  value={form.telegram}
                  onChange={(e) => setForm((f) => ({ ...f, telegram: e.target.value }))}
                />
                <input aria-label="Город"
                  className="rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Город"
                  value={form.city}
                  onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                />
                <input aria-label="Университет"
                  className="rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none"
                  placeholder="Университет"
                  value={form.university}
                  onChange={(e) => setForm((f) => ({ ...f, university: e.target.value }))}
                />
                <label className="col-span-full flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-white/25 bg-white/5 px-4 py-3 text-sm text-white/60 hover:border-white/40">
                  <span>{resumeFile ? resumeFile.name : 'Загрузить резюме (PDF)'}</span>
                  <span className="shrink-0 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white">Выбрать файл</span>
                  <input
                    type="file"
                    accept=".pdf"
                    className="hidden"
                    onChange={(e) => setResumeFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <div className="col-span-full">
                  <HowHeardField value={form.howHeard} onChange={(v) => setForm((f) => ({ ...f, howHeard: v }))} className="rounded-lg border border-white/15 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none" />
                </div>
                <ConsentCheck tone="dark" className="col-span-full" />
                <button
                  id="btn-reserve-request-submit"
                  type="submit"
                  className="col-span-full rounded-lg bg-gold-light py-3 text-sm font-semibold text-ink transition-colors hover:bg-white"
                >
                  Отправить заявку
                </button>
              </form>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
