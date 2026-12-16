import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

export async function runAdmissionFlow({ root, request, read, check, wait, pathToFileURL }) {
  fs.writeFileSync(path.join(root, 'telegram-ok'), '')
  const { HmacHelper } = await import(pathToFileURL(path.join(root, 'lib/hmac.js')))
  const form = {tariffId:'1m',name:'Synthetic Person',phone:'+79000000070',email:'synthetic70@example.invalid',telegram:'@synthetic_70',consent:{policy:true,processing:true,marketing:false}}
  const entries = () => fs.readFileSync(path.join(root, 'checkout-requests.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  let response = await request('/api/community/subscribe', form)
  assert.equal(response.status, 200)
  const first = entries().at(-1), firstToken = new URL(first.urlSuccess).searchParams.get('token')
  response = await request('/api/community/subscribe', form)
  assert.equal(response.status, 200)
  const second = entries().at(-1), secondToken = new URL(second.urlSuccess).searchParams.get('token')
  check('each checkout has a unique marker and personal return link', () => { assert.notEqual(firstToken,secondToken); assert.ok(first.customer_extra.includes(`KY_JOIN:${firstToken}`)); assert.ok(second.customer_extra.includes(`KY_JOIN:${secondToken}`)) })
  const person={id:900008102,first_name:'Synthetic',username:'synthetic_70'},chat={id:person.id,type:'private'}
  await request('/api/telegram/webhook',{update_id:200,message:{message_id:200,from:person,chat,text:`/start access_${firstToken}`}}); await wait(150)
  check('opening the bot before payment binds only the selected pending application',()=>{const cards=read('pending-joins.json');assert.equal(String(cards[firstToken].tgUserId),String(person.id));assert.equal(Boolean(cards[firstToken].paid),false);assert.equal(Boolean(cards[secondToken].tgUserId),false)})
  const now=Date.now(),payment={payment_status:'success',date:new Date(now).toISOString(),sum:'690',order_id:'synthetic-checkout-one',customer_phone:form.phone,customer_email:form.email,customer_extra:first.customer_extra,subscription:{id:'2854597',profile_id:'synthetic-first',payment_num:'1',date_next_payment:new Date(now+30*86400000).toISOString()}}
  response=await request('/api/prodamus/webhook',payment,{sign:'bad'}); assert.equal(response.status,400)
  check('unsigned payment cannot activate access',()=>assert.equal(Boolean(read('pending-joins.json')[firstToken].paid),false))
  response=await request('/api/prodamus/webhook',payment,{sign:HmacHelper.create(payment,'test-no-real-provider')});await wait(450)
  check('signed payment activates the exact checkout rather than the newer same-contact application',()=>{const cards=read('pending-joins.json');assert.equal(cards[firstToken].paid,true);assert.equal(Boolean(cards[secondToken].paid),false);assert.equal(cards[firstToken].payments.length,1)})
  const earlyCalls=fs.readFileSync(path.join(root,'telegram-calls.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
  check('buyer who opened the bot before payment receives the invitation after confirmation',()=>assert.ok(earlyCalls.some(c=>c.method==='sendMessage'&&c.body.chat_id===person.id&&c.body.reply_markup?.inline_keyboard?.flat().some(b=>b.url==='https://t.me/+SYNTHETIC_INVITE'))))
  response=await request(`/api/community/access?token=${firstToken}`)
  check('status endpoint confirms the payment and directs the buyer to the personal bot start link',()=>{assert.equal(response.body.paid,true);assert.equal(response.body.invite?.url,`https://t.me/legalcareerist_bot?start=access_${firstToken}`)})
  await request('/api/telegram/webhook', {update_id:201,message:{message_id:201,from:person,chat,text:`/start access_${firstToken}`}});await wait(200)
  const calls=()=>fs.readFileSync(path.join(root,'telegram-calls.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
  check('paid bot start sends an invitation',()=>assert.ok(calls().some(c=>c.method==='sendMessage'&&c.body.chat_id===person.id&&c.body.reply_markup?.inline_keyboard?.flat().some(b=>b.url==='https://t.me/+SYNTHETIC_INVITE'))))
  fs.writeFileSync(path.join(root,'telegram-members.json'),JSON.stringify({[person.id]:{status:'left',requestPending:true,user:person},900008103:{status:'left',requestPending:true,user:{id:900008103,first_name:'Unpaid'}}}))
  await request('/api/telegram/webhook',{update_id:202,chat_join_request:{chat:{id:-100900000001},from:person,user_chat_id:person.id,date:Math.floor(now/1000)}});await wait(250)
  check('paid applicant is approved',()=>assert.equal(JSON.parse(fs.readFileSync(path.join(root,'telegram-members.json'),'utf8'))[person.id].status,'member'))
  const unpaid={id:900008103,first_name:'Unpaid'}
  await request('/api/telegram/webhook',{update_id:203,chat_join_request:{chat:{id:-100900000001},from:unpaid,user_chat_id:unpaid.id,date:Math.floor(now/1000)}});await wait(200)
  check('unpaid applicant is not approved and receives payment option',()=>{assert.equal(JSON.parse(fs.readFileSync(path.join(root,'telegram-members.json'),'utf8'))[unpaid.id].status,'left');assert.ok(calls().some(c=>c.method==='sendMessage'&&c.body.chat_id===unpaid.id&&c.body.reply_markup?.inline_keyboard?.flat().some(b=>b.url==='https://example.invalid/community#join')))})
  await request('/api/prodamus/webhook',payment,{sign:HmacHelper.create(payment,'test-no-real-provider')});await wait(150)
  check('duplicate payment does not create another payment',()=>assert.equal(read('pending-joins.json')[firstToken].payments.length,1))
  const secondPerson={id:900008104,first_name:'Website First',username:'website_first'},secondChat={id:secondPerson.id,type:'private'}
  const websiteForm={...form,phone:'+79000000074',email:'website-first@example.invalid',telegram:'@website_first'}
  response=await request('/api/community/subscribe',websiteForm);assert.equal(response.status,200)
  const website=entries().at(-1), websiteToken=new URL(website.urlSuccess).searchParams.get('token')
  const websitePayment={...payment,order_id:'synthetic-website-first',customer_phone:websiteForm.phone,customer_email:websiteForm.email,customer_extra:website.customer_extra,subscription:{...payment.subscription,profile_id:'synthetic-website'}}
  await request('/api/prodamus/webhook',websitePayment,{sign:HmacHelper.create(websitePayment,'test-no-real-provider')});await wait(250)
  check('site-first purchase is confirmed before any bot interaction',()=>{const j=read('pending-joins.json')[websiteToken];assert.equal(j.paid,true);assert.equal(Boolean(j.tgUserId),false)})
  await request('/api/telegram/webhook',{update_id:204,message:{message_id:204,from:secondPerson,chat:secondChat,text:`/start access_${websiteToken}`}});await wait(250)
  check('site-first buyer can start the bot and receive their invitation',()=>{assert.equal(String(read('pending-joins.json')[websiteToken].tgUserId),String(secondPerson.id));assert.ok(calls().some(c=>c.method==='sendMessage'&&c.body.chat_id===secondPerson.id&&c.body.reply_markup?.inline_keyboard?.flat().some(b=>b.url==='https://t.me/+SYNTHETIC_INVITE')))})
  const stranger={id:900008105,first_name:'Stranger'},strangerChat={id:stranger.id,type:'private'}
  await request('/api/telegram/webhook',{update_id:205,message:{message_id:205,from:stranger,chat:strangerChat,text:`/start access_${websiteToken}`}});await wait(200)
  check('a different Telegram account cannot take over an already bound purchase',()=>{assert.equal(String(read('pending-joins.json')[websiteToken].tgUserId),String(secondPerson.id));assert.ok(calls().some(c=>c.body.chat_id===stranger.id&&c.body.text?.includes('уже привязана')))})
}
