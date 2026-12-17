import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

export async function runMariaOptions({root,request,hook,read,check,wait,pathToFileURL}) {
  const id=900008107,user={id,first_name:'Synthetic',last_name:'Recipient',username:'vmashik'}
  const bot=await import(pathToFileURL(path.join(root,'lib/botUsers.js')))
  bot.touchBotUser(user)
  fs.writeFileSync(path.join(root,'telegram-ok'),'')
  fs.writeFileSync(path.join(root,'telegram-members.json'),JSON.stringify({[id]:{user,status:'left'}}))
  await hook('processOwnerPaymentOptions')
  const calls=()=>fs.readFileSync(path.join(root,'telegram-calls.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
  const messages=()=>calls().filter(c=>c.method==='sendMessage'&&String(c.body.chat_id)===String(id))
  check('the recipient gets a single message with three payment options',()=>{assert.equal(messages().length,1);assert.equal(messages()[0].body.reply_markup.inline_keyboard.length,4);assert.ok(messages()[0].body.text.includes('продлевается автоматически'))})
  const plans=fs.readFileSync(path.join(root,'checkout-requests.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
  check('all three real tariff IDs are quoted for the verified account',()=>{assert.deepEqual(plans.map(p=>p.subscription),['2854597','3005286','3005289']);assert.ok(plans.every(p=>String(p.tg_user_id)===String(id)&&p.customer_extra.includes('KY_JOIN:')))})
  check('options are pending applications with no invented money or extra access',()=>{const rows=Object.values(read('pending-joins.json'));assert.equal(rows.length,3);assert.ok(rows.every(j=>!j.paid&&String(j.tgUserId)===String(id)&&!j.ownerAccess));assert.deepEqual(rows.map(j=>j.checkoutQuote.amount),[690,1770,3180])})
  await hook('processOwnerPaymentOptions')
  check('later passes cannot send the offer twice',()=>assert.equal(messages().length,1))
  const health=await request('/api/health')
  check('health reports acknowledgement without exposing the recipient or links',()=>{assert.equal(health.body.ownerPaymentOptions.state,'sent');assert.equal(health.body.ownerPaymentOptions.telegramId,undefined);assert.equal(health.body.ownerPaymentOptions.links,undefined)})
}
