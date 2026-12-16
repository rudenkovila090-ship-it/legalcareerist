// Sends the existing quest to the configured private administrator chat on request.
// Run on the bot server: node send-newcomer-quest-to-owner.mjs --send
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseEnv } from 'node:util'

function requireValue(condition, message) { if (!condition) throw Error(message) }

async function main() {
  requireValue(process.argv.length === 3 && process.argv[2] === '--send', 'Укажите --send для отправки PDF администратору')
  const apps = JSON.parse(execFileSync('pm2', ['jlist'], { encoding:'utf8', timeout:15000, maxBuffer:16*1024*1024 }))
  const matches = apps.filter(app => app.name === 'legalcareerist-api' && app.pm2_env?.status === 'online' && Number(app.pid) > 0)
  requireValue(matches.length === 1, 'Не найден единственный работающий legalcareerist-api')
  const app = matches[0], state = app.pm2_env
  const runtime = path.dirname(fs.realpathSync(state.pm_exec_path))
  requireValue(path.basename(state.pm_exec_path) === 'index.js', 'Неверный путь процесса')
  let actual = {}
  try { actual = Object.fromEntries(fs.readFileSync(`/proc/${app.pid}/environ`, 'utf8').split('\0').filter(Boolean).map(row => { const i=row.indexOf('=');return [row.slice(0,i),row.slice(i+1)] })) } catch { /* Some hosts hide process environments. */ }
  let file = {}
  try { file = parseEnv(fs.readFileSync(path.join(runtime, '.env'), 'utf8')) } catch { /* PM2 or the process may hold the settings. */ }
  const get = key => actual[key] || state[key] || state.env?.[key] || file[key] || process.env[key]
  const token = get('TELEGRAM_BOT_TOKEN'), chat = String(get('TELEGRAM_ADMIN_CHAT_ID') || '')
  requireValue(token && /^\d+:[A-Za-z0-9_-]+$/.test(token), 'Не найден токен рабочего бота')
  requireValue(/^\d{5,16}$/.test(chat), 'Администратор должен быть настроен как личный Telegram-чат')
  const quest = fs.realpathSync(path.join(runtime, 'data/community-assets/newcomer-quest.pdf'))
  const pdf = fs.readFileSync(quest)
  requireValue(pdf.subarray(0,5).toString() === '%PDF-' && pdf.length <= 45*1024*1024, 'Файл квеста отсутствует, повреждён или слишком велик')
  const hash = crypto.createHash('sha256').update(pdf).digest('hex')
  const form = new FormData()
  form.append('chat_id', chat)
  form.append('caption', 'Текущая версия квеста новичка из работающего бота.')
  form.append('document', new Blob([pdf], {type:'application/pdf'}), 'Квест новичка.pdf')
  let response, result
  try { response = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {method:'POST',body:form,signal:AbortSignal.timeout(45000)}); result=await response.json() }
  catch { throw Error('Не удалось подтвердить отправку в Telegram. Проверьте чат администратора перед повтором.') }
  requireValue(response.ok && result?.ok === true && result.result?.message_id, 'Telegram не подтвердил отправку. Проверьте чат администратора.')
  console.log(`Квест отправлен в личный чат администратора. Путь: ${quest}`)
  console.log(`Размер: ${pdf.length} байт. SHA-256: ${hash}`)
  // Read-only comparison helps identify local server changes before publishing updates.
  try {
    const base = '/var/lib/legalcareerist-release'
    const current = JSON.parse(fs.readFileSync(path.join(base, 'current'), 'utf8'))
    requireValue(/^[a-f0-9]{40}$/.test(current.sha), 'Некорректная версия')
    const files = ['index.js','lib/botFlow.js','lib/dayTasks.js','lib/prodamus.js','lib/subscriptionAccess.js','lib/subscriptionAutomation.js','lib/subscriptionAutomationPolicy.js','lib/subscriptionMail.js']
    const different = files.filter(name => {
      try {
        const expected = execFileSync('git',['--git-dir',path.join(base,'git'),'rev-parse',`${current.sha}:server/${name}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
        const actual = execFileSync('git',['hash-object',path.join(runtime,name)],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()
        return expected !== actual
      } catch { return true }
    })
    console.log(`Проверка файлов обновления: ${different.length ? 'есть отличия или файл не найден: '+different.join(', ') : 'совпадают с принятой версией'}`)
  } catch { console.log('Проверка файлов обновления: не удалось определить принятую версию') }
}

main().catch(error => { console.error(error.message); process.exitCode=1 })
