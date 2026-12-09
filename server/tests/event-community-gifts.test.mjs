import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEventCommunityGifts } from '../lib/eventCommunityGifts.js'
import { EVENT_GIFT_CAMPAIGN, EVENT_GIFT_SOURCE, addGiftMonths, eventGiftAccessAllowed, resolveEventGiftPayment } from '../lib/eventGiftPolicy.js'
import { hasAccess } from '../lib/subscriptionAccess.js'

const START=Date.parse('2026-12-09T18:24:35+03:00'), ID='900000101'
const memory = initial => {let data=structuredClone(initial);return {load:()=>structuredClone(data),save:next=>{data=structuredClone(next)},all:()=>Object.entries(data).map(([token,row])=>({token,...structuredClone(row)}))}}
function fixture(options={}) {
  let time=START, sequence=0;const joins=[],tickets=[{token:'a'.repeat(24),number:12,kind:'registration',eventSlug:EVENT_GIFT_CAMPAIGN.eventSlug,status:'paid',amount:3990,tgUserId:ID,name:'Synthetic buyer',email:'buyer@example.invalid',phone:'+79000000101'}]
  const redemptions=memory({}),campaigns=memory({[EVENT_GIFT_CAMPAIGN.id]:EVENT_GIFT_CAMPAIGN}),calls={send:[],remove:[],unban:[],links:[]}
  const user={id:ID,username:'@synthetic_buyer',firstName:'Synthetic',consentAt:START-1000}
  const deps={campaigns,redemptions,listTickets:()=>tickets,listJoins:()=>joins,
    createJoin:values=>{const token=(++sequence).toString(16).padStart(24,'0');joins.push({token,...values,createdAt:time,paid:false,status:'pending'});return token},
    patchJoin:(token,values)=>Object.assign(joins.find(row=>row.token===token),values),
    send:async(row,kind,screen)=>{calls.send.push({id:row.id,kind,screen});return true},inviteUrl:()=> 'https://t.me/+synthetic-invite',
    createPaymentLink:async values=>{calls.links.push(values);return 'https://example.invalid/pay/500'},
    membership:async()=> 'in',remove:async id=>{calls.remove.push(id);return true},releaseBan:async id=>{calls.unban.push(id);return true},
    pendingPayment:async()=>false,now:()=>time,...options}
  const app=createEventCommunityGifts(deps)
  const activate=()=>app.activate('jazz2months',user)
  return {app,activate,user,joins,tickets,calls,deps,redemptions,campaigns,setTime:value=>{time=value},newWorker:()=>createEventCommunityGifts(deps)}
}
test('gift is a separate two-calendar-month grant, with no payment or billing schedule',()=>{
 const f=fixture(),result=f.activate(),j=f.joins[0]
 assert.equal(result.row.until,Date.parse('2027-02-09T18:24:35+03:00'))
 assert.equal(j.paid,false);assert.deepEqual(j.payments,[]);assert.equal(j.nextPaymentAt,null)
 assert.equal(j.ownerAccess.source,EVENT_GIFT_SOURCE);assert.equal(hasAccess(j,START),true)
 assert.equal(hasAccess(j,result.row.until-1),true);assert.equal(hasAccess(j,result.row.until),false)
 assert.equal(eventGiftAccessAllowed({...j,ownerAccess:{...j.ownerAccess,telegramId:'900000102'}},START),false)
})
test('calendar maths clamps month ends and preserves Moscow time, including leap February',()=>{
 assert.equal(addGiftMonths(Date.parse('2026-12-31T23:59:00+03:00'),2),Date.parse('2027-02-28T23:59:00+03:00'))
 assert.equal(addGiftMonths(Date.parse('2023-12-31T08:00:00+03:00'),2),Date.parse('2024-02-29T08:00:00+03:00'))
})
test('an unauthenticated code holder or an unbound namesake cannot claim the buyer gift',()=>{
 const f=fixture();f.tickets[0].tgUserId=null
 assert.equal(f.activate().error,'paid_ticket_not_linked')
 assert.equal(f.app.activate('JAZZ2MONTHS',{...f.user,consentAt:null}).error,'consent_required')
 assert.equal(f.app.activate('UNKNOWN',f.user).error,'unknown_code');assert.equal(f.joins.length,0)
})
test('unpaid, cancelled, zero-price, wrong-event and synthetic tickets are rejected',()=>{
 for(const patch of [{status:'registered'},{status:'cancelled'},{amount:0},{eventSlug:'another-event'},{paymentRef:'TEST-check'},{test:true}]){
  const f=fixture();Object.assign(f.tickets[0],patch);assert.equal(f.activate().error,'paid_ticket_not_linked');assert.equal(f.joins.length,0)
 }
})
test('attended paid tickets remain eligible and one code is idempotent across restarts',()=>{
 const f=fixture();f.tickets[0].status='attended';const first=f.activate()
 f.setTime(START+DAY);const again=f.newWorker().activate('JAZZ 2MONTHS',f.user)
 assert.equal(again.duplicate,true);assert.equal(again.row.until,first.row.until);assert.equal(f.joins.length,1)
})
const DAY=86400000
test('one ticket cannot be transferred to another Telegram to obtain a second gift',()=>{
 const f=fixture();f.activate();f.tickets[0].tgUserId='900000102'
 assert.equal(f.app.activate('JAZZ2MONTHS',{...f.user,id:'900000102'}).error,'ticket_already_used')
 assert.equal(f.app.list().length,1)
})
test('unfinished grant persistence is recovered with the original activation clock',()=>{
 const f=fixture(),first=f.activate();f.joins.splice(0);f.setTime(START+DAY)
 f.newWorker().activate('JAZZ2MONTHS',f.user)
 assert.equal(f.joins.length,1);assert.equal(f.joins[0].eventGift.activatedAt,first.row.activatedAt)
})
test('welcome and ending reminders survive a sender failure and send only once on success',async()=>{
 let fail=true;const f=fixture({send:async()=>{if(fail)throw Error('offline');return true}}),row=f.activate().row
 await f.app.process();assert.equal(f.app.list()[0].welcomeDone,false)
 fail=false;await f.app.process();assert.equal(f.app.list()[0].welcomeDone,true)
 f.setTime(row.until-DAY-1);await f.app.process();assert.equal(f.app.list()[0].reminderDone,false)
 f.setTime(row.until-DAY);fail=true;await f.app.process();assert.equal(f.app.list()[0].reminderDone,false)
 fail=false;await f.app.process();const at=f.app.list()[0].reminderAt
 f.setTime(row.until-DAY+1000);await f.newWorker().process();assert.equal(f.app.list()[0].reminderAt,at)
})
test('the last-day notice contains the exact end and the monthly 500 offer',async()=>{
 const f=fixture(),row=f.activate().row;await f.app.process();f.setTime(row.until-DAY);await f.app.process()
 const notice=f.calls.send.find(call=>call.kind==='ending');assert.ok(notice.screen.text.includes('500 ₽'));assert.ok(notice.screen.text.includes('09.02.2027'))
 await f.app.process();assert.equal(f.calls.send.filter(call=>call.kind==='ending').length,1)
})
test('expiry closes gift access exactly at the deadline and removes/unbans once',async()=>{
 const f=fixture(),row=f.activate().row;await f.app.process();f.setTime(row.until);await f.app.process();await f.app.process()
 assert.deepEqual(f.calls.remove,[ID]);assert.equal(f.calls.unban.length,1);assert.equal(f.app.list()[0].accessClosedAt,row.until)
 assert.equal(f.calls.send.filter(call=>call.kind==='ending').length,0)
})
test('existing paid or lifetime rights are preserved and suppress unnecessary ending notices and removals',async()=>{
 for(const type of ['paid','lifetime']){
  const f=fixture(),row=f.activate().row
  const existing={token:'existing',tgUserId:ID,paid:true,status:'active',lifetime:type==='lifetime',nextPaymentAt:row.until+10*DAY,payments:[{amount:690,at:START}]}
  f.joins.push(existing);const before=structuredClone(existing)
  f.setTime(row.until-DAY);await f.app.process();f.setTime(row.until);await f.app.process()
  assert.equal(f.calls.remove.length,0);assert.equal(f.calls.send.filter(call=>call.kind==='ending').length,0);assert.deepEqual(existing,before)
 }
})
test('administrator and unknown Telegram membership never trigger a removal',async()=>{
 for(const membership of ['admin','unknown']){const f=fixture({membership:async()=>membership}),row=f.activate().row;f.setTime(row.until);await f.app.process();assert.equal(f.calls.remove.length,0)}
})
test('payment ingress and a payment during membership lookup block expiry removal',async()=>{
 const held=fixture({pendingPayment:async()=>true}),row=held.activate().row;held.setTime(row.until);await held.app.process();assert.equal(held.calls.remove.length,0)
 let f;f=fixture({membership:async()=>{f.joins.push({token:'new-paid',tgUserId:ID,paid:true,status:'active',nextPaymentAt:row.until+30*DAY});return'in'}})
 const other=f.activate().row;f.setTime(other.until);await f.app.process();assert.equal(f.calls.remove.length,0)
})
test('new rights granted during Telegram removal are unbanned and never marked as closed',async()=>{
 let f;f=fixture({remove:async()=>{f.joins.push({token:'new-paid',tgUserId:ID,paid:true,status:'active',nextPaymentAt:START+100*DAY});return true}})
 const row=f.activate().row;f.setTime(row.until);await f.app.process();assert.equal(f.app.list()[0].accessClosedAt,undefined);assert.equal(f.calls.unban.length,1)
})
test('a failed unban is retried without cancelling provider contracts',async()=>{
 let okay=false;const f=fixture({releaseBan:async()=>okay}),row=f.activate().row;f.setTime(row.until);await f.app.process();assert.equal(f.app.list()[0].unbanPending,true)
 okay=true;await f.app.process();assert.equal(f.app.list()[0].unbanPending,false);assert.ok(f.app.list()[0].accessClosedAt)
})
test('a missing purchase record cannot revoke or remove an existing gift',async()=>{
 const f=fixture(),row=f.activate().row;f.tickets.splice(0);f.setTime(row.until);await f.app.process();assert.equal(f.calls.remove.length,0)
})
test('cancelling the qualifying ticket revokes only its gift while leaving money untouched',async()=>{
 const f=fixture(),row=f.activate().row;f.tickets[0].status='cancelled';await f.app.process()
 assert.ok(f.app.list()[0].revokedAt);assert.equal(hasAccess(f.joins[0],START),false);assert.deepEqual(f.joins[0].payments,[])
 assert.equal(f.activate().duplicate,true);assert.equal(f.joins[0].eventGift.activatedAt,row.activatedAt)
})
test('the renewal offer cannot consume the last free day or start a second active contract',async()=>{
 const f=fixture(),row=f.activate().row;f.setTime(row.until-DAY)
 assert.equal((await f.app.checkout(ID)).error,'gift_not_finished');assert.equal(f.calls.links.length,0)
 f.setTime(row.until);f.joins.push({token:'old-contract',tgUserId:ID,paid:true,status:'active',nextPaymentAt:row.until-10*DAY,prodamusProfileId:'old-bank-profile',payments:[{amount:690,subscriptionId:'2854597'}]})
 assert.equal((await f.app.checkout(ID)).error,'existing_billing_contract');assert.equal(f.calls.links.length,0)
})
test('500 checkout is actor-bound, cached and serialized; it creates no payment by itself',async()=>{
 const f=fixture(),row=f.activate().row;f.setTime(row.until)
 const [a,b]=await Promise.all([f.app.checkout(ID),f.app.checkout(ID)])
 assert.equal(a.url,b.url);assert.equal(f.calls.links.length,1)
 const args=f.calls.links[0];assert.equal(args.lockedPlan.amount,500);assert.equal(args.lockedPlan.subscriptionId,'2611880');assert.equal(args.tgUserId,ID)
 const pending=f.joins.find(join=>join.eventGiftContinuation);assert.equal(pending.paid,false);assert.equal(args.eventGiftToken,pending.token)
 await f.app.checkout(ID);assert.equal(f.calls.links.length,1);assert.equal(f.app.list()[0].convertedAt,undefined)
})
test('conversion attribution requires a corresponding actual 500 payment and keeps original free dates',async()=>{
 const f=fixture(),row=f.activate().row;f.setTime(row.until);await f.app.checkout(ID)
 const pending=f.joins.find(join=>join.eventGiftContinuation);pending.paid=true
 pending.payments=[{amount:690,at:row.until,subscriptionId:'2854597'}];f.app.confirmPayment(pending);assert.equal(f.app.list()[0].convertedAt,undefined)
 pending.payments=[{amount:500,at:row.until,subscriptionId:'2611880'}];f.app.confirmPayment(pending)
 assert.equal(f.app.list()[0].convertedAt,row.until);assert.equal(f.app.list()[0].until,row.until)
})
test('gift checkout callback cannot be redirected by changing the account, amount, plan or token',async()=>{
 const f=fixture(),row=f.activate().row;f.setTime(row.until);await f.app.checkout(ID)
 const pending=f.joins.find(join=>join.eventGiftContinuation)
 const body={payment_status:'success',customer_extra:'Продление | Synthetic | @buyer | KY_EVENT_GIFT:'+pending.token,tg_user_id:ID,sum:'500',subscription:{id:'2611880'}}
 assert.equal(resolveEventGiftPayment(body,f.joins).join.token,pending.token)
 for(const bad of [{...body,tg_user_id:'900000102'},{...body,sum:'690'},{...body,subscription:{id:'2854597'}},{...body,customer_extra:'KY_EVENT_GIFT:'+'f'.repeat(24)}])assert.throws(()=>resolveEventGiftPayment(bad,f.joins),/identity_conflict/)
 assert.equal(resolveEventGiftPayment({...body,customer_extra:'ordinary payment'},f.joins),null)
})
test('the campaign report tracks activations, actual chat joining and paid conversion separately',async()=>{
 const f=fixture(),row=f.activate().row;f.joins[0].joinedAt=START+1000;await f.app.process()
 assert.equal(f.app.list()[0].joinedAt,START+1000)
 const report=f.app.report();assert.ok(report.text.includes('Активировали: 1'));assert.ok(report.text.includes('Вступили: 1'));assert.ok(report.text.includes('Продлили за 500 ₽: 0'))
 assert.equal(row.until,f.app.list()[0].until)
})
