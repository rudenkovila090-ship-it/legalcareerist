import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createTariffChange,tariffChangeStart,cardReplacementTerms} from '../lib/tariffChange.js'
import {hasAccess} from '../lib/subscriptionAccess.js'
import {retentionOfferView} from '../lib/subscriptionRetention.js'
import {createAccessEndingReminders} from '../lib/subscriptionRetention.js'
const now=Date.parse('2026-12-17T12:00:00Z'),end=now+10*86400000+22000,id='900008108'
function fixture(extra={}) {
 let journal={},rows=extra.rows||[{token:'old',tgUserId:id,paid:true,tariffId:'1m',status:'active',nextPaymentAt:end,payments:[{amount:690}]}],stops=0,links=0,lastCheckout
 const f=createTariffChange({load:()=>structuredClone(journal),save:v=>journal=structuredClone(v),list:()=>rows,create:v=>{rows.push({...v,token:'new',paid:false});return 'new'},patch:(t,v)=>Object.assign(rows.find(j=>j.token===t),v),stop:async()=>{stops++;return{confirmed:true}},checkout:async v=>{links++;lastCheckout=v;return 'https://payform.ru/test'},tariffs:{'1m':{price:690,months:1,subscription:1},'3m':{price:1770,months:3,subscription:3}},now:()=>now,...extra})
 return{prepare:()=>f(id,'3m',{firstName:'Synthetic'}),choose:(t,options)=>f(id,t,{},options),rows:()=>rows,stops:()=>stops,links:()=>links,checkout:()=>lastCheckout}
}
test('change preserves paid history, starts after paid end and prepares a new unpaid checkout',async()=>{
 const f=fixture(),r=await f.prepare();assert.equal(r.startsAt,Math.ceil(end/60000)*60000);assert.equal(f.stops(),1);assert.equal(f.links(),1);assert.deepEqual(f.rows()[0].payments,[{amount:690}]);assert.equal(f.rows()[0].nextPaymentAt,end);assert.equal(f.rows()[1].paid,false);assert.equal(f.rows()[1].checkoutQuote.amount,1770)
})
test('failed old contract cancellation cannot produce a payment link',async()=>{
 const f=fixture({stop:async()=>({confirmed:false})});await assert.rejects(f.prepare(),/provider_cancellation_unconfirmed/);assert.equal(f.links(),0);assert.equal(f.rows().length,1)
})
test('repeated choice reuses its link while competing tariff is blocked',async()=>{
 const f=fixture();const a=await f.prepare(),b=await f.prepare();assert.equal(a.url,b.url);assert.equal(f.links(),1);await assert.rejects(f.choose('1m'),/checkout_already_prepared/)
})
test('card replacement permits the same tariff but only after explicit confirmation',async()=>{
 const f=fixture();await assert.rejects(f.choose('1m'),/tariff_already_active/)
 assert.equal(f.stops(),0);assert.equal(f.links(),0)
 const r=await f.choose('1m',{purpose:'card_change'})
 assert.equal(r.purpose,'card_change');assert.equal(r.startsAt,Math.ceil(end/60000)*60000)
 assert.equal(f.stops(),1);assert.equal(f.links(),1);assert.equal(f.rows()[0].cancellation.source,'card_change')
 assert.equal(hasAccess(f.rows()[0],now),true);assert.equal(f.rows()[1].paid,false)
})
test('card replacement does not silently reprice a discounted current plan',async()=>{
 const f=fixture({list:()=>[{token:'old',tgUserId:id,paid:true,tariffId:'1m',status:'active',nextPaymentAt:end,priceLock:{amount:350}}]})
 await assert.rejects(f.choose('1m',{purpose:'card_change'}),/card_price_needs_review/)
 assert.equal(f.stops(),0);assert.equal(f.links(),0)
})
test('card replacement preserves a verified historical monthly price even without a public tariff ID',async()=>{
 const rows=[{token:'old',tgUserId:id,paid:true,tariffId:null,status:'active',nextPaymentAt:end,priceLock:{amount:350,subscriptionId:'2611878'},payments:[{amount:350,subscriptionId:'2611878'}]}]
 const tariffs={'1m':{price:690,months:1,subscription:2854597},'3m':{price:1770,months:3,subscription:3005286}}
 assert.deepEqual(cardReplacementTerms(rows,id,tariffs),{tariffId:'1m',amount:350,months:1,subscriptionId:'2611878'})
 const f=fixture({rows,tariffs})
 await f.choose('1m',{purpose:'card_change'})
 assert.equal(f.checkout().lockedPlan.amount,350)
 assert.equal(f.checkout().lockedPlan.subscriptionId,'2611878')
 assert.deepEqual(f.rows()[1].checkoutQuote,{amount:350,months:1,subscriptionId:'2611878',quotedAt:now})
 assert.equal(f.stops(),1)
})
test('card replacement preserves a verified historical three-month price',()=>{
 const rows=[{tgUserId:id,paid:true,nextPaymentAt:end,priceLock:{amount:1350,subscriptionId:'2854589'}}]
 assert.equal(cardReplacementTerms(rows,id,{'1m':{months:1},'3m':{months:3}}).tariffId,'3m')
 assert.equal(cardReplacementTerms(rows,id,{'1m':{months:1},'3m':{months:3}}).amount,1350)
})
test('ambiguous or mismatched historical prices cannot create a replacement charge',async()=>{
 const rows=[{token:'old',tgUserId:id,paid:true,nextPaymentAt:end,priceLock:{amount:350,subscriptionId:'2611880'}}]
 const f=fixture({rows})
 await assert.rejects(f.choose('1m',{purpose:'card_change'}),/card_price_needs_review/)
 assert.equal(f.stops(),0);assert.equal(f.links(),0)
})
test('future paid plan cannot be purchased twice or activated early',()=>{
 const card={paid:true,tgUserId:id,nextPaymentAt:end+90*86400000,status:'active',tariffChange:{startsAt:end}}
 assert.throws(()=>tariffChangeStart([card],id,now),/future_tariff_already_paid/);assert.equal(hasAccess(card,end-1),false);assert.equal(hasAccess(card,end),true)
})
test('unknown paid end blocks a new plan instead of risking overlap',()=>{
 assert.throws(()=>tariffChangeStart([{tgUserId:id,paid:true}],id,now),/subscription_period_unknown/)
})
test('tariff change cannot trigger cancellation retention discount',()=>{
 assert.equal(retentionOfferView({status:'cancelled',cancellation:{confirmed:true,source:'tariff_change'},retentionOffer:{amountMinor:50000}},now),null)
 assert.equal(retentionOfferView({status:'cancelled',cancellation:{confirmed:true,source:'card_change'},retentionOffer:{amountMinor:50000}},now),null)
})
test('a prepaid next period suppresses the old cancellation ending reminder',async()=>{
 let sent=0
 const old={token:'old',tgUserId:id,paid:true,status:'cancelled',nextPaymentAt:end,cancellation:{confirmed:true,source:'tariff_change',accessUntil:end}}
 const future={token:'next',tgUserId:id,paid:true,status:'active',nextPaymentAt:end+90*86400000,tariffChange:{startsAt:end}}
 const run=createAccessEndingReminders({list:()=>[old,future],patch:()=>{},send:async()=>{sent++;return{bot:true}},now:()=>end-3600000})
 await run();assert.equal(sent,0)
})
