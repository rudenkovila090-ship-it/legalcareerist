import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

export async function runResidentRegistry({root,request,hook,check,wait,pathToFileURL}) {
 const now=Date.parse('2026-12-18T12:00:00+03:00'),DAY=86400000
 await hook('',{clock:now});fs.writeFileSync(path.join(root,'telegram-ok'),'')
 const joins=await import(pathToFileURL(path.join(root,'lib/store.js')))
 const token=joins.createPendingJoin({tariffId:'1m',name:'Тестовый резидент',telegram:'@test_resident'})
 joins.patchJoin(token,{tgUserId:'900000111',paid:true,status:'active',inChat:true,nextPaymentAt:now+DAY,firstPaidAt:now-29*DAY,lastPaidAt:now-29*DAY,payments:[{at:now-29*DAY,amount:690,orderKey:'synthetic-registry-first',subscriptionId:'2854597'}]})
 const departed=joins.createPendingJoin({tariffId:'1m',name:'Тестовый ушедший'})
 joins.patchJoin(departed,{tgUserId:'900000112',paid:true,status:'cancelled',inChat:false,leftAt:now-5*DAY,cancelledAt:now-6*DAY,nextPaymentAt:now-10*DAY,firstPaidAt:now-40*DAY,lastPaidAt:now-40*DAY,payments:[{at:now-40*DAY,amount:690,orderKey:'synthetic-registry-old',subscriptionId:'2854597'}],cancellation:{confirmed:true,source:'bot',accessUntil:now-10*DAY}})
 const calls=()=>fs.existsSync(path.join(root,'telegram-calls.jsonl'))?fs.readFileSync(path.join(root,'telegram-calls.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[]
 let update=700
 const messages=()=>calls().filter(call=>call.method==='sendMessage')
 const tap=async(data,from=900000099,chat=from,expectMessage=true)=>{const before=messages().length;update++;const result=await request('/api/telegram/webhook',{update_id:update,callback_query:{id:String(update),data,from:{id:from,first_name:'Owner'},message:{message_id:update,chat:{id:chat,type:chat===from?'private':'supergroup'}}}});for(let n=0;n<30;n++){await wait(100);if(!expectMessage||messages().length>before)break}return result}
 await tap('a:registry:all:0')
 check('the private admin screen shows one current and one departed resident',()=>{const text=messages().at(-1).body.text;assert.match(text,/Учтённых профилей: 2/);assert.match(text,/Тестовый резидент/);assert.match(text,/Тестовый ушедший/);assert.match(text,/Участие в чате показано по последним событиям/)})
 await tap(`a:regcard:${token}`)
 check('the detail shows the amount, paid date and recorded receipts',()=>{const text=messages().at(-1).body.text;assert.match(text,/Сумма за период: 690 ₽/);assert.match(text,/Учтённых оплат: 1/);assert.match(text,/Всего учтено: 690 ₽/)})
 joins.patchJoin(token,{payments:[...joins.getJoin(token).payments,{at:now,amount:690,orderKey:'synthetic-registry-second',subscriptionId:'2854597'}],lastPaidAt:now,nextPaymentAt:now+31*DAY})
 await hook('',{clock:now+2000})
 await tap(`a:regcard:${token}`)
 check('opening the same detail again reads the updated payment ledger',()=>{const text=messages().at(-1).body.text;assert.match(text,/Учтённых оплат: 2/);assert.match(text,/Всего учтено: 1 380 ₽/)})
 await tap('a:registry:left:0')
 check('the departed filter follows chat departure separately from cancellation',()=>{const text=messages().at(-1).body.text;assert.match(text,/Тестовый ушедший/);assert.doesNotMatch(text,/Тестовый резидент/)})
 update++;await request('/api/telegram/webhook',{update_id:update,chat_member:{chat:{id:-100900000001},date:Math.floor((now+2000)/1000),old_chat_member:{status:'member'},new_chat_member:{status:'left',user:{id:900000111,first_name:'Resident'}}}});await wait(150)
 check('a Telegram departure records its event time and removal cause',()=>{const j=joins.getJoin(token);assert.equal(j.inChat,false);assert.equal(j.leftAt,now+2000);assert.equal(j.leftCause,'removed')})
 update++;await request('/api/telegram/webhook',{update_id:update,chat_member:{chat:{id:-100900000001},date:Math.floor((now+4000)/1000),old_chat_member:{status:'left'},new_chat_member:{status:'member',user:{id:900000111,first_name:'Resident'}}}});await wait(150)
 check('a return to the chat clears the previous departure date',()=>{const j=joins.getJoin(token);assert.equal(j.inChat,true);assert.equal(j.leftAt,undefined);assert.equal(j.leftCause,undefined)})
 update++;await request('/api/telegram/webhook',{update_id:update,chat_member:{chat:{id:-100900000001},date:Math.floor((now+5000)/1000),from:{id:900000111},old_chat_member:{status:'member'},new_chat_member:{status:'left',user:{id:900000111,first_name:'Resident'}}}});await wait(150)
 check('self departure is distinguished from moderator removal',()=>assert.equal(joins.getJoin(token).leftCause,'self'))
 const sent=messages().length
 await tap('a:registry:all:0',900000555,900000555,false)
 await tap('a:registry:all:0',900000099,-100900000002,false)
 check('outsiders and group chats cannot receive the private registry',()=>assert.equal(messages().length,sent))
}
