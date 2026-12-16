import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

export async function runSupportFlow({ root, request, hook, read, check, wait }) {
  fs.writeFileSync(path.join(root, 'telegram-ok'), '')
  fs.writeFileSync(path.join(root, 'admin-offline'), '')
  const from = { id: 900008101, first_name: 'Саша' }, chat = { id: from.id, type: 'private' }
  let id = 100
  const calls = () => fs.existsSync(path.join(root, 'telegram-calls.jsonl')) ? fs.readFileSync(path.join(root, 'telegram-calls.jsonl'), 'utf8').trim().split('\n').map(JSON.parse) : []
  const send = async text => { const message = { message_id: ++id, chat, from, text }; await request('/api/telegram/webhook', { update_id: id, message }); await wait(140) }
  const tap = async data => { const message = { message_id: ++id, chat, from }; await request('/api/telegram/webhook', { update_id: id, callback_query: { id: String(id), data, from, message } }); await wait(140) }
  await send('/start'); await tap('u:consent'); await tap('u:g:f'); await tap('u:mail0'); await tap('u:support')
  await send('Как вступить?')
  check('no username leads to a visible request for a contact', () => assert.ok(calls().some(c => c.method === 'sendMessage' && c.body.chat_id === from.id && c.body.text?.includes('номер телефона, email или username'))))
  await send('test@example.invalid')
  await wait(300)
  const initial = Object.values(read('lead-inbox.json')).find(r => r.body.formType === 'telegram_support')
  check('request and number are saved even when the administrator returns 503', () => { assert.equal(initial.body.email, 'test@example.invalid'); assert.equal(initial.body.question, 'Как вступить?'); assert.ok(initial.body.ticketNumber); assert.equal(initial.notifiedAt, null) })
  check('customer receives the saved request number', () => assert.ok(calls().some(c => c.body.chat_id === from.id && c.body.text?.includes(`№${initial.body.ticketNumber}`))))
  fs.unlinkSync(path.join(root, 'admin-offline'))
  await hook('retryLeadNotifications', { clock: initial.nextAttemptAt + 1000 })
  const retried = Object.values(read('lead-inbox.json')).find(r => r.requestId === initial.requestId)
  check('the saved message is delivered and acknowledged on retry', () => { assert.ok(retried.notifiedAt); assert.equal(retried.notification.sentParts, 1) })
  const delivered = calls().filter(c => c.method === 'sendMessage' && String(c.body.chat_id) === '900000099').length
  await hook('retryLeadNotifications', { clock: initial.nextAttemptAt + 100000 })
  check('a successful delivery is not repeated', () => assert.equal(calls().filter(c => c.method === 'sendMessage' && String(c.body.chat_id) === '900000099').length, delivered))
  for (const [offset, input, key, expected] of [[1,'Анна Петрова','name','Анна Петрова'],[2,'+7 900 123-45-67','phone','+7 900 123-45-67'],[3,'@synthetic_user','telegram','@synthetic_user']]) {
    from.id=900008101+offset; chat.id=from.id
    await send('/start'); await tap('u:consent'); await tap('u:g:f'); await tap('u:mail0'); await tap('u:support'); await send('Есть вопрос')
    await send('123')
    check(`invalid contact is rejected before accepting ${key}`,()=>assert.ok(calls().some(c=>c.body.chat_id===from.id&&c.body.text?.includes('Пожалуйста, укажи имя'))))
    await send(input); await wait(100)
    check(`${key} is saved in the support request`,()=>assert.equal(Object.values(read('lead-inbox.json')).find(r=>String(r.body.telegramId)===String(from.id)).body[key],expected))
  }
  await send('Здравствуйте, подскажите, как оформить подписку?')
  check('an unrecognized question receives menu and support options',()=>assert.ok(calls().some(c=>c.body.chat_id===from.id&&c.body.text?.includes('не понял сообщение')&&c.body.reply_markup?.inline_keyboard?.flat().some(b=>b.callback_data==='u:support'))))
}
