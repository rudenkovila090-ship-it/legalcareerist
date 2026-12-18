// Операторский скрипт массового создания кабинетов.
// По умолчанию только проверяет список. Изменения и отправка в Telegram
// требуют явных флагов --apply и --send.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findByUsername, listAccounts, markCredentialsSent, provisionAccount } from '../lib/accountUsers.js'
import { listBotUsers } from '../lib/botUsers.js'

const args = process.argv.slice(2)
const value = (name, fallback = '') => {
  const i = args.indexOf(name)
  return i >= 0 ? String(args[i + 1] ?? '') : fallback
}
const input = value('--input')
if (!input) throw new Error('Укажите --input cabinet-credentials-draft.csv')
const expectedCount = Number(value('--expected-count', '73'))
const apply = args.includes('--apply')
const send = args.includes('--send')
if (send && !apply) throw new Error('--send можно использовать только вместе с --apply')

function parseCsv(text) {
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  const headers = rows.shift().map((h) => h.replace(/^\uFEFF/, ''))
  return rows.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])))
}

const rows = parseCsv(fs.readFileSync(path.resolve(input), 'utf8'))
if (!Number.isInteger(expectedCount) || expectedCount < 1) throw new Error('Некорректный --expected-count')
if (rows.length !== expectedCount) throw new Error(`Ожидалось ${expectedCount} записей, получено ${rows.length}`)
if ((apply || send) && !args.includes('--force') && rows.some((row) => row.review_status !== 'approved')) {
  throw new Error('Сначала поставьте review_status=approved после сверки списка или используйте --force явно')
}

const nick = (v) => String(v ?? '').trim().replace(/^@/, '').toLowerCase()
const botUsers = listBotUsers()
const ownerId = String(process.env.ACCOUNT_TG_ID || process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim()
const resolveTelegram = (row) => {
  if (String(row.tg_id || '').trim()) return String(row.tg_id).trim()
  if (row.category === 'founder_developer') return ownerId || null
  const wanted = nick(row.nickname)
  if (!wanted || wanted === 'не указан' || wanted.startsWith('не указан')) return null
  const matches = botUsers.filter((u) => nick(u.username) === wanted)
  return matches.length === 1 ? String(matches[0].id) : null
}

const status = []
for (const row of rows) {
  const telegramId = resolveTelegram(row)
  const existing = findByUsername(row.login)
  const item = { number: row.number, name: row.name, nickname: row.nickname, login: row.login, telegramId: telegramId || '', status: 'pending', error: '' }
  if (!telegramId) item.status = 'needs_telegram_binding'
  if (existing) item.status = 'existing'
  if (apply && !existing) {
    const created = provisionAccount({ username: row.login, password: row.password, name: row.name, tgUserId: telegramId || '', role: row.category === 'ambassador' ? 'ambassador' : 'resident' })
    if (created.error) { item.status = 'error'; item.error = created.error }
    else { item.status = telegramId ? 'created' : 'created_needs_telegram_binding'; item.accountId = created.account.id }
  } else if (apply && existing) item.accountId = existing.id
  status.push(item)
}

if (send) {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim()
  if (!token) throw new Error('Для --send нужен TELEGRAM_BOT_TOKEN')
  const base = `https://api.telegram.org/bot${token}/sendMessage`
  for (const item of status) {
    if (!item.telegramId || item.status === 'error') continue
    const account = findByUsername(item.login)
    if (!account || account.credentialsSentAt) { item.status = account?.credentialsSentAt ? 'already_sent' : item.status; continue }
    const row = rows.find((r) => r.login === item.login)
    const message = [
      '🔐 Доступ в личный кабинет «Карьерный юрист»',
      '',
      `Логин: ${row.login}`,
      `Пароль: ${row.password}`,
      '',
      'Сайт: https://legalcareerist.ru/cabinet',
      'После первого входа смените пароль в разделе «Настройки».',
    ].join('\n')
    try {
      const response = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: item.telegramId, text: message }) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok || !body.ok) { item.status = 'send_failed'; item.error = String(body.description || `HTTP ${response.status}`).slice(0, 180); continue }
      markCredentialsSent(account.id)
      item.status = 'sent'
    } catch (e) { item.status = 'send_failed'; item.error = String(e?.message || e).slice(0, 180) }
  }
}

const report = value('--report', path.join(path.dirname(path.resolve(input)), `cabinet-provision-status-${Date.now()}.json`))
fs.writeFileSync(report, JSON.stringify({ generatedAt: new Date().toISOString(), applied: apply, sent: send, total: status.length, status }, null, 2), { mode: 0o600 })
fs.chmodSync(report, 0o600)
console.log(JSON.stringify({ applied: apply, sent: send, total: status.length, counts: Object.fromEntries(status.reduce((m, x) => m.set(x.status, (m.get(x.status) || 0) + 1), new Map())), report }, null, 2))
