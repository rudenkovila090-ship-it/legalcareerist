import {test} from 'node:test'
import assert from 'node:assert/strict'
import {residentRegistryEntries,residentRegistryScreen,residentRegistryCard} from '../lib/residentRegistry.js'

const now=Date.parse('2026-12-18T12:00:00+03:00'),DAY=86400000,tariffs={'1m':{period:'1 месяц',price:690},'3m':{period:'3 месяца',price:1770}}
const card=(token,id,extra={})=>({token,tgUserId:id,paid:true,status:'active',tariffId:'1m',name:`Резидент ${id}`,firstPaidAt:now-30*DAY,lastPaidAt:now-30*DAY,nextPaymentAt:now+DAY,inChat:true,joinedAt:now-30*DAY,payments:[{at:now-30*DAY,amount:690,orderKey:token,subscriptionId:'2854597'}],...extra})

test('one person with an old and a prepaid card is counted once, with both confirmed payments',()=>{
 const old=card('a','100001'),next=card('b','100001',{tariffId:'3m',nextPaymentAt:now+91*DAY,tariffChange:{startsAt:now+DAY},payments:[{at:now,amount:1770,orderKey:'prepaid',subscriptionId:'3005286'}]})
 const entries=residentRegistryEntries([old,next],tariffs,now)
 assert.equal(entries.length,1);assert.equal(entries[0].status,'paid');assert.equal(entries[0].amount,690);assert.equal(entries[0].due,now+DAY);assert.equal(entries[0].futureStart,now+DAY);assert.equal(entries[0].verifiedCount,2);assert.equal(entries[0].verifiedTotal,2460)
 const detail=residentRegistryCard(entries,'b').text
 assert.match(detail,/Следующий оплаченный тариф: 3 месяца/);assert.match(detail,/Всего учтено: 2 460 ₽/)
})

test('cancellation is separate from chat departure and paid access',()=>{
 const j=card('c','100002',{status:'cancelled',cancelledAt:now-1000,cancellation:{confirmed:true,source:'bot',accessUntil:now+DAY},inChat:true})
 const entry=residentRegistryEntries([j],tariffs,now)[0]
 assert.equal(entry.status,'paid');assert.equal(entry.membership,'в чате');assert.equal(entry.due,null);assert.equal(entry.cancelledAt,now-1000)
 assert.equal(residentRegistryScreen([entry],{filter:'left',now}).text.includes('Записей нет.'),true)
})

test('failed payment, actual chat exit and expired access have distinct filters',()=>{
 const grace=card('d','100003',{nextPaymentAt:now-DAY,inChat:true})
 const left=card('e','100004',{nextPaymentAt:now-10*DAY,inChat:false,leftAt:now-5*DAY,accessClosedAt:now-4*DAY,status:'cancelled',cancellation:{confirmed:true,source:'automatic_nonpayment',accessUntil:now-7*DAY}})
 const entries=residentRegistryEntries([grace,left],tariffs,now)
 assert.equal(entries.find(e=>e.token==='d').status,'grace');assert.equal(entries.find(e=>e.token==='e').status,'ended')
 assert.match(residentRegistryScreen(entries,{filter:'left',now}).text,/Резидент 100004/)
 assert.doesNotMatch(residentRegistryScreen(entries,{filter:'left',now}).text,/Резидент 100003/)
 assert.match(residentRegistryCard(entries,'e').text,/Вышел\(ла\) из чата:/)
})

test('unverified imports are marked for review and cannot inflate confirmed receipts',()=>{
 const imported=card('f','100005',{payments:[{at:now-30*DAY,amount:690,estimated:true}]})
 const entry=residentRegistryEntries([imported],tariffs,now)[0]
 assert.equal(entry.needsReview,true);assert.equal(entry.verifiedCount,0);assert.equal(entry.verifiedTotal,0);assert.equal(entry.estimatedCount,1)
 assert.match(residentRegistryScreen([entry],{filter:'review',now}).text,/Резидент 100005/)
})
test('a person who never joined is not counted as having left the chat',()=>{
 const never=card('g','100006',{joinedAt:undefined,leftAt:undefined,inChat:false,accessClosedAt:now-5*DAY,nextPaymentAt:now-10*DAY,status:'cancelled',cancellation:{confirmed:true,source:'bot',accessUntil:now-10*DAY}})
 const entry=residentRegistryEntries([never],tariffs,now)[0]
 assert.equal(entry.joinedAt,null)
 assert.match(residentRegistryScreen([entry],{filter:'left',now}).text,/Записей нет/)
})

test('pagination stays bounded and callback buttons use short identifiers',()=>{
 const entries=residentRegistryEntries(Array.from({length:19},(_,i)=>card('t'+i,String(200000+i))),tariffs,now)
 const screen=residentRegistryScreen(entries,{page:99,now})
 assert.match(screen.text,/страница 3\/3/)
 assert.equal(screen.keyboard.filter(row=>row[0].callback_data.startsWith('a:regcard:')).length,3)
 assert.ok(screen.keyboard.flat().every(button=>button.callback_data.length<=64))
})
