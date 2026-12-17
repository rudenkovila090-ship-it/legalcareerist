import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

export async function runTariffChange({root,request,hook,read,check,wait,pathToFileURL}) {
 const now=Date.parse('2026-12-17T15:00:00+03:00'),start=Date.parse('2026-12-27T15:00:00+03:00'),next=Date.parse('2027-03-27T15:00:00+03:00'),id='900008108',DAY=86400000
 await hook('',{clock:now});fs.writeFileSync(path.join(root,'telegram-ok'),'');fs.writeFileSync(path.join(root,'prodamus-cancel-ok'),'')
 const users=await import(pathToFileURL(path.join(root,'lib/botUsers.js'))),joins=await import(pathToFileURL(path.join(root,'lib/store.js'))),{HmacHelper}=await import(pathToFileURL(path.join(root,'lib/hmac.js'))),{hasAccess,accessUntil}=await import(pathToFileURL(path.join(root,'lib/subscriptionAccess.js')))
 users.touchBotUser({id,first_name:'Synthetic',username:'synthetic_change'});users.giveConsent(id)
 const token=joins.createPendingJoin({tariffId:'1m',name:'Synthetic',telegram:'@synthetic_change'});joins.setTgUserId(token,id)
 const old={payment_status:'success',date:new Date(now-20*86400000).toISOString(),sum:'690',order_id:'change-old',tg_user_id:id,subscription:{id:'2854597',profile_id:'old-contract',payment_num:'1',date_next_payment:new Date(start).toISOString()}}
 await request('/api/prodamus/webhook',old,{sign:HmacHelper.create(old,'test-no-real-provider')});await wait(250)
 let event=600
 const tap=async data=>{event++;await request('/api/telegram/webhook',{update_id:event,callback_query:{id:String(event),data,from:{id:Number(id),first_name:'Synthetic',username:'synthetic_change'},message:{message_id:event,chat:{id:Number(id),type:'private'}}}});await wait(200)}
  const website=await request('/api/community/subscribe',{tariffId:'3m',name:'Synthetic',phone:'+79000000088',email:'change@example.invalid',telegram:'@synthetic_change',consent:{policy:true,processing:true}})
  check('an existing subscriber choosing a new plan on the site is directed to the confirmed bot flow',()=>{assert.equal(website.status,200);assert.equal(website.body.url,'https://t.me/legalcareerist_bot?start=change_3m')})
 await tap('u:change:3m')
 check('preview alone cannot stop the old contract or create a checkout',()=>{assert.equal(fs.existsSync(path.join(root,'prodamus-stop-requests.jsonl')),false);assert.equal(fs.existsSync(path.join(root,'checkout-requests.jsonl')),false)})
 await tap('u:changeok:3m')
 const prepared=read('tariff-change-requests.json')[id],requests=fs.readFileSync(path.join(root,'checkout-requests.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
 check('confirmation creates a quarterly checkout with future start and an expiry',()=>{assert.equal(prepared.startsAt,start);assert.equal(requests.length,1);assert.equal(requests[0].subscription,'3005286');assert.equal(requests[0].subscription_date_start,'2026-12-27 15:00');assert.ok(requests[0].link_expired)})
 check('old paid history remains and the old automatic charge is confirmed stopped',()=>{const j=joins.getJoin(token);assert.equal(j.nextPaymentAt,start);assert.equal(j.payments.length,1);assert.ok(j.billingStops['2854597'].confirmedAt);assert.equal(j.cancellation.source,'tariff_change');assert.equal(hasAccess(j,now),true);assert.equal(joins.getJoin(prepared.token).paid,false)})
 const payment={payment_status:'success',date:new Date(now+1000).toISOString(),sum:'1770',order_id:'change-new',tg_user_id:id,customer_extra:requests[0].customer_extra,subscription:{id:'3005286',profile_id:'new-contract',payment_num:'1',date_next_payment:new Date(next).toISOString()}}
 await request('/api/prodamus/webhook',payment,{sign:HmacHelper.create(payment,'test-no-real-provider')});await wait(250)
 check('prepayment is recorded without starting the new term early',()=>{const j=joins.getJoin(prepared.token);assert.equal(j.paid,true);assert.equal(j.nextPaymentAt,next);assert.equal(j.payments.length,1);assert.equal(hasAccess(j,start-1),false);assert.equal(hasAccess(j,start),true);assert.equal(j.priceLock.amount,1770)})
  const result=await request(`/api/community/access?token=${prepared.token}`)
  check('prepayment return page still offers a personal bot link',()=>assert.equal(result.body.invite.url,`https://t.me/legalcareerist_bot?start=access_${prepared.token}`))
  await tap('r:renew')
  check('the old renewal button cannot create an overlapping checkout after prepayment',()=>assert.equal(fs.readFileSync(path.join(root,'checkout-requests.jsonl'),'utf8').trim().split('\n').length,1))
 await tap('u:changeok:6m')
 check('a second purchase cannot be prepared once the upcoming period is paid',()=>assert.equal(fs.readFileSync(path.join(root,'checkout-requests.jsonl'),'utf8').trim().split('\n').length,1))
  await tap('u:futurecancel')
  check('future cancellation preview preserves the new contract',()=>assert.equal(joins.getJoin(prepared.token).status,'active'))
  await tap('u:futurecancelok')
  check('upcoming automatic renewal can be cancelled while preserving the paid term and start',()=>{const j=joins.getJoin(prepared.token);assert.equal(j.status,'cancelled');assert.equal(j.tariffChange.startsAt,start);assert.equal(j.nextPaymentAt,next);assert.equal(hasAccess(j,start),true);assert.equal(j.payments.length,1)})
 await request('/api/prodamus/webhook',payment,{sign:HmacHelper.create(payment,'test-no-real-provider')});await wait(150)
 check('repeated payment confirmation cannot add another period or payment',()=>{const j=joins.getJoin(prepared.token);assert.equal(j.payments.length,1);assert.equal(j.nextPaymentAt,next)})
  for(const [offset,badSchedule] of [[1,false],[2,true]]) {
    const who=String(Number(id)+offset),oldToken=joins.createPendingJoin({tariffId:'1m',name:'Synthetic '+offset})
    joins.setTgUserId(oldToken,who);users.touchBotUser({id:who,first_name:'Synthetic'});users.giveConsent(who)
    const previous={...old,order_id:'previous-'+offset,tg_user_id:who,subscription:{...old.subscription,profile_id:'previous-'+offset}}
    await request('/api/prodamus/webhook',previous,{sign:HmacHelper.create(previous,'test-no-real-provider')});await wait(150)
    event++;await request('/api/telegram/webhook',{update_id:event,callback_query:{id:String(event),data:'u:changeok:3m',from:{id:Number(who),first_name:'Synthetic'},message:{message_id:event,chat:{id:Number(who),type:'private'}}}});await wait(200)
    const newRequest=read('tariff-change-requests.json')[who],entry=fs.readFileSync(path.join(root,'checkout-requests.jsonl'),'utf8').trim().split('\n').map(JSON.parse).at(-1)
    const received={...payment,order_id:'new-'+offset,tg_user_id:who,customer_extra:entry.customer_extra,subscription:{...payment.subscription,profile_id:'future-'+offset,...(badSchedule?{date_next_payment:new Date(start+30*86400000).toISOString()}:{date_next_payment:undefined})}}
    if(!badSchedule)delete received.subscription.date_next_payment
    await request('/api/prodamus/webhook',received,{sign:HmacHelper.create(received,'test-no-real-provider')});await wait(200)
    check(badSchedule?'an incorrect bank schedule is stopped for review while preserving the purchased term':'a missing bank date uses the requested future start to calculate the paid end',()=>{const j=joins.getJoin(newRequest.token);assert.equal(j.nextPaymentAt,next);if(badSchedule){assert.equal(j.billingScheduleReview.stopConfirmed,true);assert.equal(j.status,'cancelled');assert.equal(j.cancellation.source,'tariff_schedule_review')}})
  }
  const following=Date.parse('2027-06-27T15:00:00+03:00'),renewal={...payment,date:new Date(next+1000).toISOString(),order_id:'change-renewal',subscription:{...payment.subscription,payment_num:'2',date_next_payment:new Date(following).toISOString()}}
  await request('/api/prodamus/webhook',renewal,{sign:HmacHelper.create(renewal,'test-no-real-provider')});await wait(200)
  check('later recurring payment advances the period instead of reusing the original future end',()=>{const j=joins.getJoin(prepared.token);assert.equal(j.nextPaymentAt,following);assert.equal(j.payments.length,2)})
  const cardId='900008115',cardToken=joins.createPendingJoin({tariffId:'1m',name:'Card holder',telegram:'@card_holder'})
  joins.setTgUserId(cardToken,cardId);users.touchBotUser({id:cardId,first_name:'Card',username:'card_holder'});users.giveConsent(cardId)
  const cardOld={...old,order_id:'card-old',tg_user_id:cardId,subscription:{...old.subscription,profile_id:'card-old-contract'}}
  await request('/api/prodamus/webhook',cardOld,{sign:HmacHelper.create(cardOld,'test-no-real-provider')});await wait(200)
  const cardTap=async data=>{event++;await request('/api/telegram/webhook',{update_id:event,callback_query:{id:String(event),data,from:{id:Number(cardId),first_name:'Card',username:'card_holder'},message:{message_id:event,chat:{id:Number(cardId),type:'private'}}}});await wait(200)}
  const oldStops=fs.readFileSync(path.join(root,'prodamus-stop-requests.jsonl'),'utf8').trim().split('\n').length
  await cardTap('r:card')
  check('opening card replacement does not stop recurring charges',()=>assert.equal(fs.readFileSync(path.join(root,'prodamus-stop-requests.jsonl'),'utf8').trim().split('\n').length,oldStops))
  await cardTap('r:cardok')
  const cardRequest=read('tariff-change-requests.json')[cardId],cardCheckout=fs.readFileSync(path.join(root,'checkout-requests.jsonl'),'utf8').trim().split('\n').map(JSON.parse).at(-1)
  check('confirmed same-plan card replacement stops the old charge and schedules the next period',()=>{assert.equal(cardRequest.purpose,'card_change');assert.equal(cardRequest.tariff,'1m');assert.equal(cardRequest.startsAt,start);assert.equal(cardCheckout.subscription,'2854597');assert.equal(cardCheckout.subscription_date_start,'2026-12-27 15:00');assert.equal(joins.getJoin(cardToken).cancellation.source,'card_change');assert.equal(hasAccess(joins.getJoin(cardToken),now),true)})
  const cardNext=Date.parse('2027-01-27T15:00:00+03:00'),cardPayment={...cardOld,order_id:'card-new',date:new Date(now+2000).toISOString(),customer_extra:cardCheckout.customer_extra,subscription:{...cardOld.subscription,profile_id:'card-new-contract',payment_num:'1',date_next_payment:new Date(cardNext).toISOString()}}
  await request('/api/prodamus/webhook',cardPayment,{sign:HmacHelper.create(cardPayment,'test-no-real-provider')});await wait(200)
  check('new card payment is recorded now without replacing old paid access',()=>{const nextCard=joins.getJoin(cardRequest.token),oldCard=joins.getJoin(cardToken);assert.equal(nextCard.paid,true);assert.equal(nextCard.nextPaymentAt,cardNext);assert.equal(hasAccess(nextCard,start-1),false);assert.equal(hasAccess(nextCard,start),true);assert.equal(oldCard.nextPaymentAt,start)})
  const failedId='900008116',failedToken=joins.createPendingJoin({tariffId:'1m',name:'Failed card'})
  joins.setTgUserId(failedToken,failedId);users.touchBotUser({id:failedId,first_name:'Failed'});users.giveConsent(failedId)
  const failedOld={...old,order_id:'failed-card-old',tg_user_id:failedId,subscription:{...old.subscription,profile_id:'failed-card-contract'}}
  await request('/api/prodamus/webhook',failedOld,{sign:HmacHelper.create(failedOld,'test-no-real-provider')});await wait(200)
  await hook('',{clock:start+1000})
  const failure={payment_status:'fail',date:new Date(start+1000).toISOString(),tg_user_id:failedId,subscription:{id:'2854597',profile_id:'failed-card-contract',type:'notification',notification_code:'auto_payment',error_code:'insufficient_funds',current_attempt:'1',last_attempt:'no'}}
  await request('/api/prodamus/webhook',failure,{sign:HmacHelper.create(failure,'test-no-real-provider')});await wait(200)
  check('verified failed automatic charge keeps the three-day access window',()=>{const j=joins.getJoin(failedToken);assert.equal(j.nextPaymentAt,start);assert.equal(j.payments.length,1);assert.equal(j.lastChargeFailure?.verified,true);assert.equal(accessUntil(j),start+3*DAY);assert.equal(hasAccess(j,start+1000),true)})
  const failTap=async data=>{event++;await request('/api/telegram/webhook',{update_id:event,callback_query:{id:String(event),data,from:{id:Number(failedId),first_name:'Failed'},message:{message_id:event,chat:{id:Number(failedId),type:'private'}}}});await wait(200)}
  await failTap('r:card');await failTap('r:cardok')
  const failedRequest=read('tariff-change-requests.json')[failedId]
  check('replacing an empty or inactive card preserves grace until new payment',()=>{const j=joins.getJoin(failedToken);assert.equal(failedRequest.purpose,'card_change');assert.equal(failedRequest.startsAt,null);assert.equal(j.cancellation.source,'card_change');assert.equal(accessUntil(j),start+3*DAY);assert.equal(hasAccess(j,start+2000),true);assert.equal(joins.getJoin(failedRequest.token).paid,false)})
  const failedCheckout=fs.readFileSync(path.join(root,'checkout-requests.jsonl'),'utf8').trim().split('\n').map(JSON.parse).at(-1)
  const recovered={...failedOld,order_id:'failed-card-recovered',date:new Date(start+3000).toISOString(),customer_extra:failedCheckout.customer_extra,subscription:{...failedOld.subscription,profile_id:'failed-card-new-contract',payment_num:'1',date_next_payment:new Date(cardNext).toISOString()}}
  await request('/api/prodamus/webhook',recovered,{sign:HmacHelper.create(recovered,'test-no-real-provider')});await wait(200)
  check('payment from the replacement card starts a new paid period during grace',()=>{const j=joins.getJoin(failedRequest.token);assert.equal(j.paid,true);assert.equal(j.nextPaymentAt,cardNext);assert.equal(j.payments.length,1);assert.equal(hasAccess(j,start+4000),true);assert.equal(joins.getJoin(failedToken).payments.length,1)})
}
