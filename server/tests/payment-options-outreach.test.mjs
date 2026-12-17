import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPaymentOptionsOutreach} from '../lib/paymentOptionsOutreach.js'

function fixture(extra={}) {
 let db={},clock=100000,sends=[],links=0,owned=[]
 const options={load:()=>structuredClone(db),save:v=>db=structuredClone(v),users:()=>[{id:'900000104',username:'vmashik'}],cards:()=>owned,chat:async id=>({id,type:'private',username:'vmashik'}),prepare:async tariff=>{links++;return {url:'https://example.invalid/'+tariff,token:tariff}},send:async(id,text,keyboard)=>{sends.push({id,text,keyboard});return {ok:true,messageId:55}},adminId:'900000099',billingStopped:()=>true,now:()=>clock,...extra}
 const job=()=>createPaymentOptionsOutreach(options)
 return {job:job(),restart:job,sends,setTime:v=>clock=v,setCards:v=>owned=v,links:()=>links,db:()=>db}
}
test('one authorized message offers all three tariffs and never resends after restart',async()=>{
 const f=fixture();await f.job.process();assert.equal(f.sends.length,1);assert.deepEqual(f.sends[0].keyboard.slice(0,3).map(r=>r[0].url),['https://example.invalid/1m','https://example.invalid/3m','https://example.invalid/6m']);assert.match(f.sends[0].text,/продлевается автоматически/);assert.equal(f.job.status().state,'sent');await f.restart().process();assert.equal(f.sends.length,1)
})
test('wrong current username or ambiguous stored identity cannot receive the message',async()=>{
 for(const extra of [{chat:async id=>({id,type:'private',username:'other'})},{users:()=>[{id:'900000101',username:'vmashik'},{id:'900000102',username:'vmashik'}]}]){const f=fixture(extra);await f.job.process();assert.equal(f.sends.length,0);assert.equal(f.links(),0);assert.equal(f.job.status().state,'identity_review')}
})
test('new paid period prevents an unnecessary payment invitation',async()=>{
 const f=fixture();f.setCards([{tgUserId:'900000104',paid:true,nextPaymentAt:200000,payments:[{amount:690}]}]);await f.job.process();assert.equal(f.sends.length,0);assert.equal(f.job.status().state,'already_paid')
})
test('unresolved old recurring billing blocks new payment links',async()=>{
 const f=fixture({billingStopped:()=>false});f.setCards([{tgUserId:'900000104',paid:true,nextPaymentAt:1,payments:[{amount:690}]}]);await f.job.process();assert.equal(f.links(),0);assert.equal(f.job.status().state,'billing_review')
})
test('an owner permission without a payment does not prevent paying voluntarily',async()=>{
 const f=fixture();f.setCards([{tgUserId:'900000104',ownerAccess:{active:true},paid:false}]);await f.job.process();assert.equal(f.sends.length,1)
})
test('timeout after a send attempt is left for review instead of blindly resending',async()=>{
 let attempts=0;const f=fixture({send:async()=>{attempts++;throw Error('timeout')}});await f.job.process();assert.equal(f.job.status().state,'uncertain');await f.restart().process();assert.equal(attempts,1)
})
test('an explicit rejection retries with the existing links',async()=>{
 let attempts=0;const f=fixture({send:async()=>++attempts===1?{rejected:true}:{ok:true,messageId:7}});await f.job.process();assert.equal(f.job.status().state,'rejected');f.setTime(200000);await f.restart().process();assert.equal(f.job.status().state,'sent');assert.equal(f.links(),3)
})
test('an interrupted send remains uncertain across a restart',async()=>{
 const f=fixture();f.db()['owner-maria-payment-options-v1']={state:'sending'};await f.restart().process();assert.equal(f.job.status().state,'uncertain');assert.equal(f.sends.length,0)
})
