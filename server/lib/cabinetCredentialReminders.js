// Одноразовые напоминания администратору о рассылке доступов в кабинет.
// Время — московское. Состояние сохраняется, поэтому перезапуск сервера
// не отправляет уже подтверждённые напоминания повторно.
import fs from 'node:fs'
import path from 'node:path'

const DATA_DIR = path.join(import.meta.dirname, '..', 'data')
const FILE = path.join(DATA_DIR, 'cabinet-credential-reminders.json')
const MSK = 'Europe/Moscow'
const DEFAULT_DATE = '2026-12-18'
const DEFAULT_TIMES = ['07:00', '14:00', '20:00']

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { return {} }
}
function save(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const tmp = `${FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, FILE)
}
function mskParts(now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: MSK, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now))
  const out = Object.fromEntries(parts.filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]))
  return { date: `${out.year}-${out.month}-${out.day}`, time: `${out.hour}:${out.minute}` }
}

export function reminderConfig(env = process.env) {
  const date = String(env.CREDENTIALS_REMINDER_DATE || DEFAULT_DATE).trim()
  const times = String(env.CREDENTIALS_REMINDER_TIMES || DEFAULT_TIMES.join(','))
    .split(',').map((v) => v.trim()).filter((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v))
  return { date, times: [...new Set(times)].sort() }
}

export async function process(send, now = Date.now(), env = process.env) {
  const cfg = reminderConfig(env)
  const current = mskParts(now)
  if (current.date !== cfg.date) return { ok: true, due: 0, sent: 0, date: cfg.date }
  const data = load()
  const sent = []
  for (const time of cfg.times) {
    const key = `${cfg.date}T${time}`
    if (data[key] || current.time < time) continue
    const text = `🔔 Напоминание: проверьте рассылку доступов в личный кабинет.\n\nЗапланированное время: ${time} (Москва).\nПолучатели: 73 участника.\nОтправка реквизитов выполняется только после сверки списка.`
    try {
      const result = await send(text)
      if (result === false || result?.ok === false) continue
      data[key] = { sentAt: now }
      sent.push(time)
    } catch { /* следующая проверка повторит доставку */ }
  }
  if (sent.length) save(data)
  return { ok: true, due: cfg.times.filter((time) => current.time >= time).length, sent: sent.length, sentTimes: sent, date: cfg.date }
}
