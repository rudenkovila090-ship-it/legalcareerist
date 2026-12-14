import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createOwnerDeadline,OWNER_DEADLINE} from '../lib/ownerDeadline.js'
import {hasAccess} from '../lib/subscriptionAccess.js'
const id='900000071',start=Date.parse('2026-12-14T10:00:00+03:00'),old=Date.parse('2026-12-01T10:00:00+03:00')
function setup(options={}){
 let state={},now=start,member='in',allow=true,wait=false,paymentDuringBan=false
 const cards=[{token:'paid',tgUserId:id,name:'Synthetic',paid:true,status:'active',nextPaymentAt:old,phone:'79000000071',lastChargeFailure:{verified:true,dueAt:old},payments:[{at:old-86400000,amount:690}]}],calls=[]
 const store={load:()=>structuredClone(state),save:v=>state=structuredClone(v),get:key=>structuredClone(state[key])}
 const worker=createOwnerDeadline({store,list:()=>cards,create:fields=>{const token='grant-'+cards.length;cards.push({...fields,token});return token},patch:(token,fields)=>Object.assign(cards.find(c=>c.token===token),fields),
  membership:async()=>member,remove:async()=>{calls.push('remove');member='out';if(paymentDuringBan)cards[0].nextPaymentAt=OWNER_DEADLINE+86400000;return true},releaseBan:async()=>{calls.push('unban');return true},pending:async()=>wait?'pending':null,reconcile:async()=>true,restore:async()=>calls.push('restore'),enabled:()=>allow,now:()=>now,...options})
 return{worker,cards,calls,time:v=>now=v,member:v=>member=v,enable:v=>allow=v,pending:v=>wait=v,race:v=>paymentDuringBan=v}
}
const enroll=f=>f.worker.enroll({telegramId:id,name:'Synthetic',username:'synthetic_user'})
test('deadline is 20 December 2026 at 23:59 Moscow; temporary access has no payment and repeated schedule does not extend it',()=>{
 assert.equal(new Date(OWNER_DEADLINE).toISOString(),'2026-12-20T21:00:00.000Z')
 const f=setup();enroll(f);const grant=f.cards[1];assert.equal(grant.paid,false);assert.deepEqual(grant.payments,[]);assert.equal(hasAccess(grant,OWNER_DEADLINE-1),true);assert.equal(hasAccess(grant,OWNER_DEADLINE),false)
 assert.equal(enroll(f).status,'already_scheduled');assert.equal(f.cards.length,2);assert.equal(f.cards[0].nextPaymentAt,old)
})
test('before the cutoff no removal; afterwards remove once, unban, preserve payment history and close old access',async()=>{
 const f=setup(),payments=structuredClone(f.cards[0].payments);enroll(f);f.time(OWNER_DEADLINE-1);await f.worker.process();assert.deepEqual(f.calls,[])
 f.time(OWNER_DEADLINE);await f.worker.process();await f.worker.process();assert.deepEqual(f.calls,['remove','unban']);assert.equal(f.worker.rows()[0].state,'closed');assert.deepEqual(f.cards[0].payments,payments);assert.equal(f.cards[0].manualAccessClosedFor,old)
})
test('current paid access or new payment since enrolment prevents removal',async()=>{
 for(const type of ['future','recent']){const f=setup();enroll(f);f.time(OWNER_DEADLINE);if(type==='future')f.cards[0].nextPaymentAt=OWNER_DEADLINE+1;else f.cards[0].payments.push({at:start+100,amount:500});await f.worker.process();assert.equal(f.calls.length,0);assert.ok(['paid','review'].includes(f.worker.rows()[0].state))}
})
test('pending payment, administrator, permanent rights and disabled automation prevent removal',async()=>{
 for(const type of ['pending','admin','lifetime','disabled']){const f=setup();enroll(f);f.time(OWNER_DEADLINE);if(type==='pending')f.pending(true);if(type==='admin')f.member('admin');if(type==='lifetime')f.cards.push({token:'forever',tgUserId:id,lifetime:true});if(type==='disabled')f.enable(false);await f.worker.process();assert.equal(f.calls.length,0)}
})
test('absence of evidence of nonpayment cannot trigger removal',async()=>{
 const f=setup();delete f.cards[0].lastChargeFailure;enroll(f);f.time(OWNER_DEADLINE);await f.worker.process();assert.equal(f.calls.length,0);assert.equal(f.worker.rows()[0].result,'nonpayment_unverified');assert.equal(hasAccess(f.cards[1],OWNER_DEADLINE),true)
 f.time(OWNER_DEADLINE+86400000);await f.worker.process();assert.equal(hasAccess(f.cards[1],OWNER_DEADLINE+86400000),false);assert.equal(f.worker.rows()[0].reviewUntil,OWNER_DEADLINE+86400000);assert.equal(f.worker.protectsFromGeneric(id),true)
})
test('generic expiry is blocked only while the specific deadline is unresolved',async()=>{
 const f=setup();assert.equal(f.worker.protectsFromGeneric(id),false);enroll(f);assert.equal(f.worker.protectsFromGeneric(id),true);f.time(OWNER_DEADLINE);await f.worker.process();assert.equal(f.worker.rows()[0].state,'closed');assert.equal(f.worker.protectsFromGeneric(id),false)
})
test('ambiguous unknown paid date or an independent gift is held for review',async()=>{
 for(const extra of [{token:'unknown',tgUserId:id,paid:true,status:'active'}, {token:'other',tgUserId:id,eventGift:{},lifetime:true}]){const f=setup();enroll(f);f.cards.push(extra);f.time(OWNER_DEADLINE);await f.worker.process();assert.equal(f.calls.length,0);assert.equal(f.worker.rows()[0].state,'review')}
})
test('existing temporary owner admission for the named person is withdrawn but founder/ambassador grants stay protected',async()=>{
 const f=setup();f.cards.push({token:'previous-owner',tgUserId:id,ownerAccess:{active:true,source:'owner_access_rescue_20261110',reason:'owner_confirmed_payment'}});enroll(f);f.time(OWNER_DEADLINE);await f.worker.process();assert.equal(f.cards.find(j=>j.token==='previous-owner').ownerAccess.active,false)
 const g=setup();g.cards.push({token:'ambassador',tgUserId:id,ownerAccess:{active:true,source:'owner_roster_20261111',kind:'ambassador',telegramId:id,until:null}});enroll(g);g.time(OWNER_DEADLINE);await g.worker.process();assert.equal(g.calls.length,0)
})
test('payment arriving during removal triggers unban and restored access rather than closing the paid card',async()=>{
 const f=setup();enroll(f);f.time(OWNER_DEADLINE);f.race(true);await f.worker.process();assert.deepEqual(f.calls,['remove','unban','restore']);assert.equal(f.worker.rows()[0].state,'review');assert.equal(f.cards[0].manualAccessClosedFor,undefined)
})
test('an uncertain removal is unbanned on retry even if payment arrives in the meantime',async()=>{
 let f,first=true
 f=setup({remove:async()=>{f.calls.push('remove');if(first){first=false;return false}return true}})
 enroll(f);f.time(OWNER_DEADLINE);await f.worker.process();assert.equal(f.worker.rows()[0].unbanPending,true)
 f.cards[0].nextPaymentAt=OWNER_DEADLINE+86400000;await f.worker.process()
 assert.deepEqual(f.calls,['remove','unban','restore']);assert.equal(f.worker.rows()[0].state,'paid');assert.equal(f.cards[0].manualAccessClosedFor,undefined)
})
