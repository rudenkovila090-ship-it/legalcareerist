// Read-only incident report: no API requests, messages, charges, restarts or data writes.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseEnv } from 'node:util'
import { createInterface } from 'node:readline'

const options = Object.fromEntries(process.argv.slice(2).map((arg, index, all) => arg.startsWith('--') ? [arg.slice(2), all[index + 1]] : []).filter(entry => entry.length))
const site = path.resolve(options.site || '/var/www/legalcareerist')
let runtime = path.join(site, 'server'), processInfo = { found: false }, processEnv = {}
try {
  const apps = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] }))
  const app = apps.find(app => app.name === 'legalcareerist-api')
  if (app?.pm2_env?.pm_exec_path) {
    runtime = path.dirname(app.pm2_env.pm_exec_path)
    processEnv = { ...app.pm2_env.env, ...app.pm2_env }
    processInfo = { found: true, status: app.pm2_env.status, runtime }
  }
} catch { /* The specified checkout can still be examined without PM2. */ }
let fileEnv = {}
try { fileEnv = parseEnv(fs.readFileSync(path.join(runtime, '.env'), 'utf8')) } catch { /* Never print environment contents. */ }
const env = { ...fileEnv, ...processEnv }
const data = path.join(runtime, 'data')
const readMap = name => {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(data, name), 'utf8'))
    if (!value || Array.isArray(value) || typeof value !== 'object') throw Error('bad_shape')
    return value
  } catch (error) { if (error.code === 'ENOENT') return {}; throw Error(`STORE_UNREADABLE:${name}`) }
}
const nick = value => String(value ?? '').trim().replace(/^@/, '').toLowerCase()
const mail = value => String(value ?? '').trim().toLowerCase()
const hash = value => value ? createHash('sha256').update(String(value)).digest('hex').slice(0, 12) : null
const date = value => { const d = new Date(Number(value)); return Number(value) > 0 && Number.isFinite(d.getTime()) ? d.toISOString() : null }
const parseDate = value => { const s = String(value ?? ''); return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ? s.replace(' ', 'T') + '+03:00' : s) }
const isTest = value => /^(?:test|demo|synthetic)(?:[-_:]|$)/i.test(String(value ?? ''))
const users = readMap('bot-users.json'), cards = Object.entries(readMap('pending-joins.json')).map(([token, card]) => ({ ...card, token }))
const targetNick = nick(options.username || 'rudenkovrd')
const ids = new Set([options['telegram-id'], env.ACCOUNT_TG_ID, env.TELEGRAM_ADMIN_CHAT_ID].map(value => String(value ?? '')).filter(value => /^\d+$/.test(value)))
for (const [id, user] of Object.entries(users)) if (nick(user.username) === targetNick) ids.add(String(user.id || id))
const emails = new Set([options.email, env.ACCOUNT_EMAIL].map(mail).filter(Boolean))
// Email is used to find possible duplicates for review, not to grant or infer lifetime access.
for (const card of cards) if (ids.has(String(card.tgUserId)) || nick(card.telegram) === targetNick) { if (mail(card.email)) emails.add(mail(card.email)) }
const selected = cards.filter(card => ids.has(String(card.tgUserId)) || nick(card.telegram) === targetNick || (mail(card.email) && emails.has(mail(card.email))))
const orderKeys = new Set(selected.flatMap(card => [...(card.payments || []).map(p => p.orderKey), ...(card.renewalNotices || []).map(n => n.id)]).filter(Boolean).map(String))
const profiles = new Set(selected.map(card => card.prodamusProfileId).filter(Boolean).map(String))
const report = {
  incident: { reportedAmount: 1770, reportedPaidAt: '2026-11-28T23:06:24+03:00' },
  readOnly: true, checkedAt: new Date().toISOString(), moneyMovementVerified: false,
  note: 'Signed local records can also be produced by an operator test; bank or Prodamus records are needed to prove a real charge.',
  process: processInfo, target: { username: targetNick, configuredIdentityFound: ids.size > 0 || emails.size > 0, lifetimeCardFound: selected.some(card => card.lifetime), cards: selected.length },
  code: {}, cards: [], journal: { present: false, invalidLines: 0, matchingEvents: 0, events: [] },
}
try { report.code.renewalGuardInstalled = fs.readFileSync(path.join(runtime, 'lib/residentDelivery.js'), 'utf8').includes('renewalNoticeHoldReason') } catch { report.code.renewalGuardInstalled = null }
const events = []
const journalFile = path.join(data, 'prodamus-webhooks.jsonl')
if (fs.existsSync(journalFile)) {
  report.journal.present = true
  for await (const line of createInterface({ input: fs.createReadStream(journalFile), crlfDelay: Infinity })) {
    if (!line.trim()) continue
    let record; try { record = JSON.parse(line) } catch { report.journal.invalidLines++; continue }
    const body = record.body || {}, sub = body.subscription || {}
    const order = String(body.order_id || '') || (sub.profile_id && sub.payment_num ? `sub:${sub.id}:${sub.profile_id}:${sub.payment_num}` : null)
    if (!(orderKeys.has(order) || (sub.profile_id && profiles.has(String(sub.profile_id))) || ids.has(String(body.tg_user_id)) || (mail(body.customer_email) && emails.has(mail(body.customer_email))))) continue
    events.push({ record, body, order })
    report.journal.matchingEvents++
    report.journal.events.push({ receivedAt: date(record.receivedAt), paidAt: date(parseDate(body.date)), verified: record.verified === true, status: body.payment_status || null, amount: Number(body.sum ?? sub.cost) || null, order: hash(order), testMarker: isTest(order), profile: hash(sub.profile_id), paymentNumber: Number(sub.payment_num) || null })
    if (report.journal.events.length > 30) report.journal.events.shift()
  }
}
for (const card of selected) {
  const payments = (card.payments || []).map(payment => {
    const matches = events.filter(event => event.body.payment_status === 'success' && event.order === String(payment.orderKey) && Number(event.body.sum ?? event.body.subscription?.cost) === Number(payment.amount))
    return { kind: payment.kind || null, amount: Number(payment.amount) || null, paidAt: date(payment.at ?? payment.paidAt), order: hash(payment.orderKey), estimated: payment.estimated === true, testMarker: isTest(payment.orderKey), matchingSignedEvents: matches.filter(event => event.record.verified === true).length }
  })
  report.cards.push({
    card: hash(card.token), matchedBy: [ids.has(String(card.tgUserId)) ? 'telegram_id' : null, nick(card.telegram) === targetNick ? 'username' : null, mail(card.email) && emails.has(mail(card.email)) ? 'email' : null].filter(Boolean),
    lifetime: card.lifetime === true, paid: card.paid === true, status: card.status || null, tariff: card.tariffId || null,
    profile: hash(card.prodamusProfileId), nextPaymentAt: date(card.nextPaymentAt),
    reportedIncidentPayments: payments.filter(payment => payment.amount === 1770 && Math.abs(Date.parse(payment.paidAt) - Date.parse(report.incident.reportedPaidAt)) < 60000),
    payments: payments.slice(-10),
    renewalQueue: (card.renewalNotices || []).map(notice => ({ order: hash(notice.id), amount: notice.amount, paidAt: date(notice.paidAt), nextPaymentAt: date(notice.nextPaymentAt), botDone: notice.botDone === true, mailDone: notice.mailDone === true, heldReason: notice.heldReason || null, testMarker: isTest(notice.id) })),
  })
}
console.log('FOUNDER_RENEWAL_DIAGNOSTIC_READ_ONLY')
console.log(JSON.stringify(report, null, 2))
