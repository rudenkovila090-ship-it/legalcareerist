// Аккаунты резидентов в личном кабинете на сайте: вход только по сгенерированному
// логину и паролю. Записи — data/accounts.json (id → запись).
// Пароль человек задаёт сам по ссылке из письма либо получает как одноразовый
// доступ от администратора через защищённый канал.
// Ссылка одноразовая, живёт 24 часа (подтверждение почты) или 2 часа (восстановление); на сервере только её sha256.
// Для остальных хранилищ кабинета (профиль, документы, согласия) аккаунт — это логин «u:<id>».
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { hashPassword, verifyPassword, checkNewPassword, DUMMY_HASH } from './password.js'

const DATA_DIR = path.join(import.meta.dirname, '..', 'data')
const FILE = path.join(DATA_DIR, 'accounts.json')

export const ACTIVATE_TTL_MS = 24 * 3600 * 1000
export const RESET_TTL_MS = 2 * 3600 * 1000
const MAIL_GAP_MS = 60 * 1000 // письмо для одного адреса не чаще раза в минуту
const FAIL_LIMIT = 8 // неудачных входов подряд на один логин
const FAIL_WINDOW_MS = 15 * 60 * 1000
const TEMP_PASSWORD_GAP_MS = 60 * 1000

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const normEmail = (v) => String(v ?? '').trim().toLowerCase()
export const validEmail = (v) => {
  const e = normEmail(v)
  return e.length <= 120 && EMAIL_RE.test(e)
}

// Логины кабинета не зависят от почты и Telegram username. Они генерируются
// администратором, поэтому разрешаем только предсказуемый ASCII-набор символов.
export const normUsername = (v) => String(v ?? '').trim().toLowerCase()
export const validUsername = (v) => {
  const u = normUsername(v)
  return u.length >= 4 && u.length <= 64 && /^[a-z0-9][a-z0-9._-]*$/.test(u)
}

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'))
  } catch {
    return {}
  }
}

function save(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const tmp = `${FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, FILE)
}

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex')
// управляющие символы заменяются пробелом (\s их не покрывает), затем пробелы схлопываются
const cleanName = (v) => [...String(v ?? '')].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').replace(/\s+/g, ' ').trim().slice(0, 80)

export const getAccount = (id) => load()[id] ?? null
export const listAccounts = () => Object.values(load())
export const findByEmail = (email) => {
  const e = normEmail(email)
  return e ? listAccounts().find((a) => a.email === e) ?? null : null
}
export const findByUsername = (username) => {
  const u = normUsername(username)
  return u ? listAccounts().find((a) => normUsername(a.username) === u) ?? null : null
}
export const findByLogin = (login) => {
  const raw = String(login ?? '').trim()
  if (!raw) return null
  return findByUsername(raw)
}
/** Подтверждённый аккаунт с сгенерированным логином: старые email-only записи не активны. */
export const isActive = (a) => Boolean(a?.username && validUsername(a.username) && a?.passwordHash && a.verifiedAt && !a.deletedAt)

function newId(data) {
  for (;;) {
    const id = crypto.randomBytes(8).toString('hex')
    if (!data[id]) return id
  }
}

/** Выдаёт одноразовую ссылку-токен вида <id>.<секрет>; в записи остаётся только хэш секрета. */
function issue(data, account, purpose, now) {
  const secret = crypto.randomBytes(32).toString('hex')
  account.pending = { hash: sha(secret), purpose, expiresAt: now + (purpose === 'reset' ? RESET_TTL_MS : ACTIVATE_TTL_MS) }
  account.lastMailAt = now
  data[account.id] = account
  save(data)
  return `${account.id}.${secret}`
}

/**
 * Регистрация: заводит запись (или находит существующую) и выдаёт ссылку для письма.
 * Возвращает { sent: false } (слишком часто, письмо не нужно) или { sent: true, token, purpose, account }:
 * purpose 'activate' — подтвердить почту и задать пароль; 'reset' — у этой почты уже есть аккаунт, ссылка задаёт новый пароль.
 */
export function startRegistration({ email, name, consentAt, consentVersion, marketing, marketingVersion }, now = Date.now()) {
  const e = normEmail(email)
  if (!validEmail(e)) return { error: 'bad_email' }
  const data = load()
  let account = Object.values(data).find((a) => a.email === e)
  if (account && now - (account.lastMailAt ?? 0) < MAIL_GAP_MS) return { sent: false }
  if (!account) {
    account = { id: newId(data), email: e, name: cleanName(name), createdAt: now, consentAt: consentAt ?? now, consentVersion: consentVersion ?? null, marketing: Boolean(marketing), marketingAt: marketing ? now : null, marketingVersion: marketing ? marketingVersion ?? null : null }
  } else if (!isActive(account)) {
    // регистрация не была завершена: обновляем имя и согласия по последней отправленной форме
    Object.assign(account, { name: cleanName(name) || account.name, consentAt: consentAt ?? now, consentVersion: consentVersion ?? account.consentVersion, marketing: Boolean(marketing), marketingAt: marketing ? now : null, marketingVersion: marketing ? marketingVersion ?? null : null })
  }
  const purpose = isActive(account) ? 'reset' : 'activate'
  const token = issue(data, account, purpose, now)
  return { sent: true, token, purpose, account }
}

/** «Забыли пароль»: ссылка есть только у подтверждённого аккаунта с почтой. */
export function startReset(login, now = Date.now()) {
  const data = load()
  const account = findByLogin(login)
  if (!isActive(account) || !validEmail(account.email) || now - (account.lastMailAt ?? 0) < MAIL_GAP_MS) return null
  const token = issue(data, account, 'reset', now)
  return { token, purpose: 'reset', account }
}

function byToken(data, rawToken, now) {
  const [id, secret] = String(rawToken ?? '').split('.')
  if (!/^[0-9a-f]{16}$/.test(id ?? '') || !/^[0-9a-f]{64}$/.test(secret ?? '')) return null
  const account = data[id]
  const p = account?.pending
  if (!p || p.expiresAt <= now) return null
  const a = Buffer.from(sha(secret))
  const b = Buffer.from(p.hash)
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? account : null
}

/** Что за ссылка: { purpose, email } для страницы «задайте пароль» или null, если ссылка недействительна. */
export function peekToken(rawToken, now = Date.now()) {
  const account = byToken(load(), rawToken, now)
  return account ? { purpose: account.pending.purpose, email: account.email, name: account.name } : null
}

/** Задаёт пароль по ссылке из письма: подтверждает почту и гасит ссылку. { account } или { error }. */
export function consumeToken(rawToken, password, now = Date.now()) {
  const data = load()
  const account = byToken(data, rawToken, now)
  if (!account) return { error: 'bad_token' }
  const bad = checkNewPassword(password, account.username || account.email)
  if (bad) return { error: bad }
  account.passwordHash = hashPassword(password)
  account.verifiedAt ??= now
  account.passwordChangedAt = now
  account.fails = []
  delete account.pending
  data[account.id] = account
  save(data)
  return { account }
}

/** Вход только по сгенерированному логину. Старые email-only записи не используются. */
export function verifyLogin(login, password, now = Date.now()) {
  const data = load()
  const raw = String(login ?? '').trim()
  const account = findByLogin(raw)
  const fails = (account?.fails ?? []).filter((t) => now - t < FAIL_WINDOW_MS)
  if (account && fails.length >= FAIL_LIMIT) return { error: 'too_many_attempts' }
  // пароль проверяется всегда (для неизвестной почты и неподтверждённого аккаунта — по пустышке), чтобы время ответа не выдавало, есть ли такой человек
  const ok = verifyPassword(String(password ?? ''), isActive(account) ? account.passwordHash : DUMMY_HASH)
  if (account && isActive(account) && ok) {
    account.fails = []
    account.lastLoginAt = now
    data[account.id] = account
    save(data)
    return { account }
  }
  if (account) {
    account.fails = [...fails, now]
    data[account.id] = account
    save(data)
  }
  return { error: 'bad_credentials' }
}

/** Смена пароля вошедшим: нужен текущий. */
export function changePassword(id, current, next, now = Date.now()) {
  const data = load()
  const account = data[id]
  if (!isActive(account) || !verifyPassword(String(current ?? ''), account.passwordHash)) return { error: 'bad_credentials' }
  const bad = checkNewPassword(next, account.username || account.email)
  if (bad) return { error: bad }
  account.passwordHash = hashPassword(next)
  account.passwordChangedAt = now
  data[id] = account
  save(data)
  return { ok: true }
}

/** Меняет пользовательский логин после проверки текущего пароля. */
export function changeUsername(id, current, next, now = Date.now()) {
  const data = load()
  const account = data[id]
  const u = normUsername(next)
  if (!isActive(account) || !verifyPassword(String(current ?? ''), account.passwordHash)) return { error: 'bad_credentials' }
  if (!validUsername(u)) return { error: 'bad_username' }
  const taken = Object.values(data).some((a) => a.id !== id && normUsername(a.username) === u)
  if (taken) return { error: 'username_taken' }
  account.username = u
  data[id] = account
  save(data)
  return { account }
}

/**
 * Выдаёт новый временный пароль по подтверждённому Telegram-запросу.
 * Исходный пароль восстановить нельзя: в ответе возвращается только новый
 * пароль, а на диске остаётся его scrypt-хэш.
 */
export function issueTemporaryPassword(id, now = Date.now()) {
  const data = load()
  const account = data[id]
  if (!isActive(account)) return { error: 'not_found' }
  if (now - (account.lastTemporaryPasswordAt ?? 0) < TEMP_PASSWORD_GAP_MS) return { error: 'too_many_attempts' }
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%_-'
  let password = ''
  do {
    password = Array.from(crypto.randomBytes(20), (n) => alphabet[n % alphabet.length]).join('')
  } while (checkNewPassword(password, account.username || account.email))
  account.passwordHash = hashPassword(password)
  account.passwordChangedAt = now
  account.lastTemporaryPasswordAt = now
  account.fails = []
  data[id] = account
  save(data)
  return { password, account }
}

/**
 * Создаёт аккаунт с уже сгенерированным логином и паролем.
 * Функция предназначена для авторизованного серверного скрипта импорта.
 * Открытый пароль наружу не сохраняется — в accounts.json остаётся только hash.
 */
export function provisionAccount({ username, password, name, tgUserId, email, role, consentAt, now = Date.now() }) {
  const u = normUsername(username)
  if (!validUsername(u)) return { error: 'bad_username' }
  const bad = checkNewPassword(password, u)
  if (bad) return { error: bad }
  const data = load()
  if (Object.values(data).some((a) => normUsername(a.username) === u || (!a.username && normEmail(a.email) === u))) return { error: 'username_taken' }
  const tg = String(tgUserId ?? '').trim()
  if (tg && Object.values(data).some((a) => String(a.tgUserId ?? '') === tg)) return { error: 'telegram_taken' }
  const id = newId(data)
  const account = {
    id,
    username: u,
    email: validEmail(email) ? normEmail(email) : '',
    name: cleanName(name) || u,
    tgUserId: tg || undefined,
    role: role === 'ambassador' ? 'ambassador' : 'resident',
    createdAt: now,
    consentAt: consentAt ?? now,
    passwordHash: hashPassword(password),
    verifiedAt: now,
    passwordChangedAt: now,
    fails: [],
  }
  data[id] = account
  save(data)
  return { account }
}

/** Отмечает, что первоначальные реквизиты были доставлены через подтверждённый канал. */
export function markCredentialsSent(id, now = Date.now()) {
  const data = load()
  const account = data[id]
  if (!account) return null
  account.credentialsSentAt = now
  data[id] = account
  save(data)
  return account
}

/** Согласие на рекламные сообщения (включить и отозвать можно в любой момент). */
export function setMarketing(id, value, now = Date.now()) {
  const data = load()
  if (!data[id]) return null
  data[id].marketing = Boolean(value)
  data[id].marketingAt = now
  save(data)
  return data[id]
}

/** Аккаунт, к которому привязан этот Telegram, или null. */
export const findByTelegram = (tgUserId) => {
  const id = String(tgUserId ?? '')
  return id ? listAccounts().find((a) => a.tgUserId === id) ?? null : null
}

/**
 * Привязка Telegram к аккаунту (код из бота, lib/telegramLink.js): по ней находятся подписка и карточка в боте.
 * Один Telegram — один аккаунт: если он уже привязан к другому, отказ { error: 'telegram_taken' }.
 */
export function linkTelegram(id, tgUserId, now = Date.now()) {
  const data = load()
  const account = data[id]
  const tg = String(tgUserId ?? '')
  if (!account || !tg) return { error: 'not_found' }
  if (Object.values(data).some((a) => a.id !== id && a.tgUserId === tg)) return { error: 'telegram_taken' }
  account.tgUserId = tg
  account.tgLinkedAt = now
  data[id] = account
  save(data)
  return { account }
}

/** Отвязывает Telegram (из кабинета или командой /unlink в боте). Возвращает прежнего владельца Telegram или null. */
export function unlinkTelegram(id) {
  const data = load()
  const account = data[id]
  if (!account?.tgUserId) return null
  const was = account.tgUserId
  delete account.tgUserId
  delete account.tgLinkedAt
  data[id] = account
  save(data)
  return was
}

/** Когда аккаунтом последний раз пользовались: вход по паролю, смена пароля или создание. По нему считается срок хранения. */
export const lastActivityAt = (a) => Math.max(a.lastLoginAt ?? 0, a.passwordChangedAt ?? 0, a.createdAt ?? 0)

/** Когда регистрацию, которую не довели до пароля, можно удалить: считаем от создания или последнего письма со ссылкой (повторная регистрация продлевает срок). */
export const lastRegistrationAt = (a) => Math.max(a.createdAt ?? 0, a.lastMailAt ?? 0)

/**
 * Имя и телефон для связи (раздел «Профиль и контакты»). Телефон не подтверждается, поэтому по нему подписка и билеты не ищутся
 * (иначе, указав чужой номер, можно было бы увидеть чужие покупки); он нужен только для связи с человеком.
 * Пустое имя и пустой телефон допустимы (стираются). Возвращает { account } или { error: 'bad_phone' | 'not_found' }.
 */
export function updateContact(id, { name, phone }) {
  const data = load()
  const account = data[id]
  if (!account) return { error: 'not_found' }
  const p = String(phone ?? '').trim().replace(/\s+/g, ' ')
  if (p) {
    const digits = p.replace(/\D/g, '').length
    if (!/^\+?[0-9\s().-]{6,25}$/.test(p) || digits < 7 || digits > 15) return { error: 'bad_phone' }
    account.phone = p
  } else delete account.phone
  account.name = cleanName(name)
  data[id] = account
  save(data)
  return { account }
}

/** Подтверждённый адрес для связи; логин и история оплат остаются привязаны к аккаунту. */
export function requestContactEmail(id, email, password, now = Date.now()) {
  const data = load(), account = data[id]
  if (!isActive(account) || !verifyPassword(String(password ?? ''), account.passwordHash)) return { error: 'bad_password' }
  if (!validEmail(email)) return { error: 'bad_email' }
  if (account.contactEmailPending?.sentAt > now - MAIL_GAP_MS) return { error: 'too_many_attempts' }
  const code = String(crypto.randomInt(0, 100_000_000)).padStart(8, '0')
  account.contactEmailPending = { email: normEmail(email), hash: sha(code), expiresAt: now + 10 * 60_000, sentAt: now, attempts: 0 }
  save(data)
  return { email: normEmail(email), code }
}

export function confirmContactEmail(id, code, now = Date.now()) {
  const data = load(), account = data[id], pending = account?.contactEmailPending
  if (!pending || pending.expiresAt <= now || pending.attempts >= 5) return { error: 'bad_code' }
  pending.attempts++
  if (!/^[0-9]{8}$/.test(String(code)) || sha(String(code)) !== pending.hash) { save(data); return { error: 'bad_code' } }
  account.contactEmail = pending.email
  delete account.contactEmailPending
  save(data)
  return { email: account.contactEmail }
}

/** Удаление аккаунта (по запросу на удаление данных). */
export function deleteAccount(id) {
  const data = load()
  if (!data[id]) return false
  delete data[id]
  save(data)
  return true
}

/** Данные вошедшего в том же виде, что у администратора (login, tgId, name, email, phone): с ними работают все разделы кабинета. */
export function contextOf(account) {
  return {
    login: `u:${account.id}`,
    username: account.username || `resident_${account.id.slice(0, 8)}`,
    tgId: account.tgUserId ?? '',
    tgLinkedAt: account.tgLinkedAt ?? null,
    name: account.name || account.username || account.email,
    email: account.email || '',
    contactEmail: account.contactEmail,
    phone: '', // телефон не подтверждён, по нему чужие записи не подтягиваем
    contactName: account.name ?? '',
    contactPhone: account.phone ?? '', // телефон для связи, который человек указал сам: на показ и выгрузку, не на поиск записей
    createdAt: account.createdAt ?? null,
    consentAt: account.consentAt ?? null,
    marketing: typeof account.marketing === 'boolean' ? account.marketing : null,
    marketingAt: account.marketingAt ?? null,
  }
}
