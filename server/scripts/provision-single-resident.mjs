// One resident, verified by Telegram ID and an active paid community card.
// Run on the production host; never prints the password or bot token.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { listJoins } from '../lib/store.js'
import { hasAccess } from '../lib/subscriptionAccess.js'
import { getBotUser } from '../lib/botUsers.js'
import { findByTelegram, findByUsername, issueTemporaryPassword, markCredentialsSent, provisionAccount } from '../lib/accountUsers.js'

const [telegramId, username, expectedTelegram] = process.argv.slice(2)
if (!/^\d{5,16}$/.test(telegramId || '') || !/^[a-z0-9][a-z0-9._-]{3,63}$/.test(username || '') || !/^@[a-z0-9_]{5,32}$/i.test(expectedTelegram || '')) throw Error('usage: node server/scripts/provision-single-resident.mjs <telegram-id> <login> <@username>')
const botUser = getBotUser(telegramId)
if (String(botUser?.username || '').toLowerCase() !== expectedTelegram.toLowerCase()) throw Error('bot_identity_mismatch')
const active = listJoins().filter(j => String(j.tgUserId || '') === telegramId && j.paid === true && j.status === 'active' && hasAccess(j))
if (!active.length) throw Error('active_paid_card_not_found')
const name = [...new Set(active.map(j => String(j.name || '').trim()))].find(n => n && n !== '—')
if (!name) throw Error('resident_name_unknown')
let account = findByTelegram(telegramId)
if (account && account.username !== username) throw Error('different_account_already_bound')
if (!account && findByUsername(username)) throw Error('username_taken')
if (account?.credentialsSentAt) { console.log('already_sent', telegramId, username); process.exit(0) }

let token = String(process.env.TELEGRAM_BOT_TOKEN || '')
if (!token) {
  const processes = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' }))
  const bot = processes.find(p => p.name === 'legalcareerist-api')
  token = String(bot?.pm2_env?.TELEGRAM_BOT_TOKEN || bot?.pm2_env?.env?.TELEGRAM_BOT_TOKEN || '')
}
if (!token) throw Error('bot_token_unavailable')
async function telegram(method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) })
  const body = await response.json()
  if (!response.ok || body.ok !== true) throw Error(`telegram_${method}_${response.status}`)
  return body.result
}
const chat = await telegram('getChat', { chat_id: telegramId })
if (chat.type !== 'private' || String(chat.id) !== telegramId || `@${String(chat.username || '').toLowerCase()}` !== expectedTelegram.toLowerCase()) throw Error('telegram_chat_identity_mismatch')

let password
if (!account) {
  password = randomBytes(24).toString('base64url')
  const created = provisionAccount({ username, password, name, tgUserId: telegramId, role: 'resident' })
  if (created.error) throw Error(`provision_${created.error}`)
  account = created.account
} else {
  const issued = issueTemporaryPassword(account.id)
  if (issued.error) throw Error(`password_${issued.error}`)
  password = issued.password
}
await telegram('sendMessage', { chat_id: telegramId, text: `🔐 Доступ в личный кабинет «Карьерный юрист»\n\nЛогин: ${account.username}\nВременный пароль: ${password}\n\nСайт: https://legalcareerist.ru/cabinet\nПосле входа смените временный пароль в настройках.` })
if (!markCredentialsSent(account.id)) throw Error('delivery_record_unavailable')
console.log('sent', telegramId, username)
