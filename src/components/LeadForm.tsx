import { useState, type FormEvent } from 'react'
import { submitLead, uploadDocument, leadSubmissionId, withLeadSubmission } from '../lib/leads'
import PhoneInput from './PhoneInput'
import LeadSuccessCard from './LeadSuccessCard'
import HowHeardField from './HowHeardField'
import ConsentCheck from './ConsentCheck'
import { consentOf } from '../lib/consent'
import type { LeadSourceBlock } from '../types'

interface LeadFormProps {
  sourceBlock: LeadSourceBlock
  formType: string
  title: string
  description?: string
  contactLabel?: string
  interestOptions?: string[]
  /** Показать отдельное поле номера телефона (в дополнение к основному полю контакта). */
  showPhone?: boolean
  /** Показать отдельное поле Telegram-контакта (в дополнение к телефону/почте). */
  showTelegram?: boolean
  /** Показать загрузку файла резюме — файл реально пересылается админу в Telegram документом (см. /api/upload-document). */
  showResumeUpload?: boolean
  /** Показать загрузку мотивационного письма. */
  showMotivationUpload?: boolean
  /** Показать загрузку сопроводительного письма. */
  showCoverLetterUpload?: boolean
  /** Показать загрузку рекомендации — единственное необязательное поле среди загрузок. */
  showRecommendationUpload?: boolean
  /** Все показанные поля (кроме рекомендации) становятся обязательными для отправки. */
  requireAll?: boolean
  /** Slug вакансии — если задан, отклик учитывается в реальном счетчике откликов вакансии. */
  vacancySlug?: string
  /** Название и номер вакансии — попадают в «Услугу» уведомления админу вместо общей подписи формы. */
  vacancyTitle?: string
  /** id кнопки отправки — для целей Яндекс Метрики «клик по кнопке» (селектор #id). */
  submitId?: string
  vacancyNumber?: number
}

// LeadCapture UI — единая форма, переиспользуемая во всех разделах сайта.
// Любая отправка попадает в общую таблицу лидов (см. src/lib/leads.ts),
// вне зависимости от того, с какой страницы она отправлена.
export default function LeadForm({
  sourceBlock,
  formType,
  title,
  description,
  contactLabel = 'Телефон или email',
  interestOptions,
  showPhone = false,
  showTelegram = false,
  showResumeUpload = false,
  showMotivationUpload = false,
  showCoverLetterUpload = false,
  showRecommendationUpload = false,
  requireAll = false,
  vacancySlug,
  vacancyTitle,
  vacancyNumber,
  submitId,
}: LeadFormProps) {
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const [phone, setPhone] = useState('')
  const [telegram, setTelegram] = useState('')
  const [howHeard, setHowHeard] = useState('')
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const [motivationFile, setMotivationFile] = useState<File | null>(null)
  const [coverLetterFile, setCoverLetterFile] = useState<File | null>(null)
  const [recommendationFile, setRecommendationFile] = useState<File | null>(null)
  const [interest, setInterest] = useState<string[]>([])
  const [sent, setSent] = useState(false)
  const [missingFields, setMissingFields] = useState(false)

  function toggleInterest(value: string) {
    setInterest((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setMissingFields(false)
    const consent = consentOf(e)

    const requiredOk =
      name.trim() &&
      contact.trim() &&
      (!requireAll || !showPhone || phone.trim()) &&
      (!requireAll || !showTelegram || telegram.trim()) &&
      (!requireAll || !showResumeUpload || resumeFile) &&
      (!requireAll || !showMotivationUpload || motivationFile) &&
      (!requireAll || !showCoverLetterUpload || coverLetterFile)
      // Рекомендация намеренно не входит в обязательные — даже при requireAll.

    if (!requiredOk) {
      setMissingFields(true)
      return
    }

    const vacancyLabel = vacancyTitle ? `Отклик на вакансию «${vacancyTitle}»${vacancyNumber ? ` №${vacancyNumber}` : ''}` : undefined

    const receipt = await submitLead({
      requestId: leadSubmissionId(e),
      sourceBlock,
      formType,
      goal: formType === 'vacancy_application' ? 'lead_vacancy' : undefined,
      name,
      contact: [contact, phone, telegram].filter(Boolean).join(' / '),
      phone: phone || undefined,
      email: contact.includes('@') && !contact.startsWith('@') ? contact : undefined,
      telegram: telegram || undefined,
      serviceOverride: vacancyLabel,
      howHeard,
      interest: [
        ...interest,
        resumeFile ? 'Резюме — приложено документом ниже' : '',
        motivationFile ? 'Мотивационное письмо — приложено документом ниже' : '',
        coverLetterFile ? 'Сопроводительное письмо — приложено документом ниже' : '',
        recommendationFile ? 'Рекомендация — приложена документом ниже' : '',
      ].filter(Boolean),
      vacancySlug,
      consent,
    })

    // Файлы сохраняются на сервере до подтверждения приёма всей заявки.
    const candidateLabel = [name, vacancyLabel].filter(Boolean).join(' — ')
    await uploadDocument(resumeFile, 'Резюме', candidateLabel, receipt.receiptId)
    await uploadDocument(motivationFile, 'Мотивационное письмо', candidateLabel, receipt.receiptId)
    await uploadDocument(coverLetterFile, 'Сопроводительное письмо', candidateLabel, receipt.receiptId)
    await uploadDocument(recommendationFile, 'Рекомендация', candidateLabel, receipt.receiptId)

    setSent(true)
  }

  if (sent) {
    return <LeadSuccessCard description="Мы получили ваше обращение и свяжемся с вами в ближайшее время." />
  }

  return (
    <form data-frame onSubmit={withLeadSubmission(handleSubmit)} className="glass rounded-frame p-6">
      <div className="font-semibold">{title}</div>
      {description && <p className="mt-1 text-sm text-ink/60">{description}</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <input aria-label="ФИО"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="ФИО"
          required
          className="rounded-lg border border-ink/15 px-3 py-2 text-sm outline-none focus:border-ink/40"
        />
        <input
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder={contactLabel}
          aria-label={contactLabel}
          required
          className="rounded-lg border border-ink/15 px-3 py-2 text-sm outline-none focus:border-ink/40"
        />
      </div>

      {(showPhone || showTelegram) && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {showPhone && (
            <PhoneInput
              value={phone}
              onChange={setPhone}
              required={requireAll}
              className="rounded-lg border border-ink/15 px-3 py-2 text-sm outline-none focus:border-ink/40"
            />
          )}
          {showTelegram && (
            <input aria-label="Telegram-контакт"
              value={telegram}
              onChange={(e) => setTelegram(e.target.value)}
              placeholder="Telegram-контакт"
              required={requireAll}
              className="rounded-lg border border-ink/15 px-3 py-2 text-sm outline-none focus:border-ink/40"
            />
          )}
        </div>
      )}

      {showResumeUpload && (
        <FileField label="Резюме (PDF)" required={requireAll} file={resumeFile} onChange={setResumeFile} />
      )}
      {showMotivationUpload && (
        <FileField label="Мотивационное письмо (PDF)" required={requireAll} file={motivationFile} onChange={setMotivationFile} />
      )}
      {showCoverLetterUpload && (
        <FileField label="Сопроводительное письмо (PDF)" required={requireAll} file={coverLetterFile} onChange={setCoverLetterFile} />
      )}
      {showRecommendationUpload && (
        <FileField label="Рекомендация (необязательно)" required={false} file={recommendationFile} onChange={setRecommendationFile} />
      )}

      {interestOptions && interestOptions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {interestOptions.map((opt) => (
            <button
              type="button"
              key={opt}
              onClick={() => toggleInterest(opt)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                interest.includes(opt)
                  ? 'border-ink bg-ink text-white'
                  : 'border-ink/15 text-ink/60 hover:border-ink/40'
              }`}
            >
              {opt}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3">
        <HowHeardField value={howHeard} onChange={setHowHeard} />
      </div>

      {missingFields && (
        <p className="mt-3 text-sm text-red-600">Заполните все обязательные поля — все, кроме рекомендации.</p>
      )}

      <ConsentCheck className="mt-3" />

      <button
        id={submitId}
        type="submit"
        className="mt-4 w-full rounded-lg bg-ink py-2.5 text-sm font-semibold text-white hover:bg-ink/90"
      >
        Отправить заявку
      </button>
    </form>
  )
}

function FileField({ label, required, file, onChange }: { label: string; required: boolean; file: File | null; onChange: (f: File | null) => void }) {
  return (
    <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-ink/20 px-3 py-2 text-sm text-ink/50 hover:border-ink/40">
      <span>{file ? file.name : required ? `${label} *` : label}</span>
      <span className="shrink-0 rounded-full bg-ink/5 px-3 py-1 text-xs font-semibold text-ink">Выбрать файл</span>
      <input type="file" accept=".pdf" className="hidden" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
    </label>
  )
}
