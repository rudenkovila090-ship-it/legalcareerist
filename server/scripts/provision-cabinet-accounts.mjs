// Операторский скрипт массового создания кабинетов.
// По умолчанию только проверяет список. Изменения и отправка в Telegram
// требуют явных флагов --apply и --send.
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { findByTelegram, findByUsername, isActive, markCredentialsSent, normUsername, provisionAccount, validUsername } from '../lib/accountUsers.js'
import { listBotUsers } from '../lib/botUsers.js'
import { verifyPassword } from '../lib/password.js'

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
const freshPasswords = args.includes('--fresh-passwords')
if (send && !apply) throw new Error('--send можно использовать только вместе с --apply')
if (freshPasswords && apply && !send) throw new Error('--fresh-passwords требует --send при создании аккаунтов')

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
if (rows.some((row) => !validUsername(row.login)) || new Set(rows.map((row) => normUsername(row.login))).size !== rows.length) {
  throw new Error('Некорректные или повторяющиеся логины в списке')
}
if ((apply || send) && !args.includes('--force') && rows.some((row) => row.review_status !== 'approved')) {
  throw new Error('Сначала поставьте review_status=approved после сверки списка или используйте --force явно')
}

const nick = (v) => String(v ?? '').trim().replace(/^@/, '').toLowerCase()
const botUsers = listBotUsers()
const ownerId = String(process.env.ACCOUNT_TG_ID || '').trim()
const resolveTelegram = (row) => {
  const reviewedId = String(row.tg_id || '').trim()
  if (reviewedId) return /^\d{1,16}$/.test(reviewedId) ? reviewedId : null
  const wanted = nick(row.nickname)
  if (!/^[a-z0-9_]{5,32}$/.test(wanted)) return null
  const matches = botUsers.filter((u) => nick(u.username) === wanted)
  if (matches.length !== 1) return null
  const id = String(matches[0].id)
  if (!/^\d{1,16}$/.test(id) || (row.category === 'founder_developer' && ownerId && ownerId !== id)) return null
  return id
}

const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim()
if (send && !token) throw new Error('Для --send нужен TELEGRAM_BOT_TOKEN')
async function telegram(method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
  })
  const body = await response.json()
  return { accepted: response.ok && body.ok === true, code: response.status, result: body.result }
}

if (send && !(await telegram('getMe', {}).catch(() => null))?.accepted) {
  throw new Error('Не удалось подтвердить подключение Telegram-бота')
}

const assignments = rows.map((row) => ({ row, telegramId: resolveTelegram(row) }))
const assignmentsPerId = new Map()
for (const { telegramId } of assignments) {
  if (telegramId) assignmentsPerId.set(telegramId, (assignmentsPerId.get(telegramId) ?? 0) + 1)
}

async function processRow(row, telegramId, item) {
  if (!telegramId) return 'needs_telegram_binding'
  if (assignmentsPerId.get(telegramId) > 1) return 'telegram_conflict'
  let account = findByUsername(row.login)
  const boundAccount = findByTelegram(telegramId)
  if ((account && (!isActive(account) || String(account.tgUserId) !== telegramId)) || (boundAccount && boundAccount.id !== account?.id)) {
    return 'account_conflict'
  }
  if (account?.credentialsSentAt) return 'already_sent'
  if (!apply) return account ? 'existing' : 'ready'
  if (account && (freshPasswords || !verifyPassword(row.password, account.passwordHash))) return 'existing_needs_review'

  if (send) {
    const chat = await telegram('getChat', { chat_id: telegramId }).catch(() => null)
    if (!chat?.accepted) { item.error = chat ? `telegram_${chat.code}` : 'telegram_unavailable'; return 'telegram_unverified' }
    const wanted = nick(row.nickname)
    if (chat.result?.type !== 'private' || String(chat.result.id) !== telegramId ||
      (/^[a-z0-9_]{5,32}$/.test(wanted) && nick(chat.result.username) !== wanted)) return 'telegram_identity_mismatch'
  }

  const password = freshPasswords ? randomBytes(24).toString('base64url') : row.password
  if (!account) {
    const created = provisionAccount({ username: row.login, password, name: row.name, tgUserId: telegramId, role: row.category === 'ambassador' ? 'ambassador' : 'resident' })
    if (created.error) { item.error = created.error; return 'error' }
    account = created.account
  }
  if (!send) return 'created'

  const message = [
      '🔐 Доступ в личный кабинет «Карьерный юрист»',
      '',
      `Логин: ${account.username}`,
      `Пароль: ${password}`,
      '',
      'Сайт: https://legalcareerist.ru/cabinet',
      'После первого входа смените пароль в разделе «Настройки».',
  ].join('\n')
  const delivery = await telegram('sendMessage', { chat_id: telegramId, text: message }).catch(() => null)
  if (!delivery || delivery.code >= 500) return 'delivery_uncertain'
  if (!delivery.accepted) { item.error = `telegram_${delivery.code}`; return 'send_failed' }
  if (!markCredentialsSent(account.id)) return 'delivery_uncertain'
  return 'sent'
}

const status = []
for (const { row, telegramId } of assignments) {
  const item = { number: row.number, name: row.name, nickname: row.nickname, login: row.login, telegramId: telegramId || '', status: 'pending', error: '' }
  item.status = await processRow(row, telegramId, item)
  status.push(item)
}

const report = value('--report', path.join(path.dirname(path.resolve(input)), `cabinet-provision-status-${Date.now()}.json`))
fs.writeFileSync(report, JSON.stringify({ generatedAt: new Date().toISOString(), applied: apply, sent: send, total: status.length, status }, null, 2), { mode: 0o600 })
fs.chmodSync(report, 0o600)
console.log(JSON.stringify({ applied: apply, sent: send, total: status.length, counts: Object.fromEntries(status.reduce((m, x) => m.set(x.status, (m.get(x.status) || 0) + 1), new Map())), report }, null, 2))
