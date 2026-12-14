import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { EVENT_GIFT_CAMPAIGN } from '../lib/eventGiftPolicy.js'
import { HmacHelper } from '../lib/hmac.js'
import { recoveryRequestSignature } from '../lib/subscriptionRecovery.js'

export async function runEventCommunityGifts({root,request,hook,read,check,wait,pathToFileURL}) {
  const start=Date.parse('2026-12-09T18:05:00+03:00'),end=Date.parse('2027-02-09T18:05:00+03:00'),id=900000041,guest=900000042
  await hook('',{clock:start})
  fs.writeFileSync(path.join(root,'telegram-ok'),'')
  fs.writeFileSync(path.join(root,'telegram-members.json'),JSON.stringify({[id]:{status:'left'},[guest]:{status:'member'}}))
  fs.writeFileSync(path.join(root,'data/community-event-campaigns.json'),JSON.stringify({[EVENT_GIFT_CAMPAIGN.id]:EVENT_GIFT_CAMPAIGN}))
  const leads=await import(pathToFileURL(path.join(root,'lib/eventLeads.js')))
  const bot=await import(pathToFileURL(path.join(root,'lib/botUsers.js')))
  const joins=await import(pathToFileURL(path.join(root,'lib/store.js')))
  const users=await import(pathToFileURL(path.join(root,'lib/accountUsers.js')))
  const auth=await import(pathToFileURL(path.join(root,'lib/accountAuth.js')))
  const lines=file=>{try{return fs.readFileSync(path.join(root,file),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)}catch{return []}}
  const messages=(user,pattern)=>lines('telegram-calls.jsonl').filter(c=>['sendMessage','editMessageText'].includes(c.method)&&Number(c.body.chat_id)===user&&pattern.test(c.body.text||''))
  const until=async fn=>{for(let i=0;i<200;i++){if(fn())return;await wait(25)}throw Error('gift state timeout: '+JSON.stringify({rows:fs.existsSync(path.join(root,'data/community-event-redemptions.json'))?read('community-event-redemptions.json'):null,messages:lines('telegram-calls.jsonl').slice(-8)}))}
  const redemptions=()=>Object.values(read('community-event-redemptions.json'))
  const of=user=>redemptions().find(r=>r.telegramId===String(user))
  let nonce=1000
  const message=async(user,text,type='private')=>{const n=++nonce;await request('/api/telegram/webhook',{update_id:n,message:{message_id:n,chat:{id:user,type},from:{id:user,first_name:'Synthetic',username:'synthetic_'+user},text}});await wait(70)}
  const callback=async(user,data)=>{const n=++nonce;await request('/api/telegram/webhook',{update_id:n,callback_query:{id:String(n),from:{id:user,first_name:'Synthetic'},message:{message_id:n,chat:{id:user,type:'private'}},data}});await wait(70)}
  const consent=user=>{bot.touchBotUser({id:user,first_name:'Synthetic'});bot.updateBotUser(user,{consentAt:start-1000,gender:'f'});bot.setMailingConsent(user,user===id)}
  const ticket=user=>{
    const t=leads.createEventLead({kind:'registration',eventSlug:EVENT_GIFT_CAMPAIGN.eventSlug,eventTitle:EVENT_GIFT_CAMPAIGN.eventTitle,name:'Synthetic ticket '+user,email:`gift${user}@example.invalid`,phone:'+79000000000'})
    leads.setEventLeadStatus(t.number,'paid',3990);return t
  }
  consent(id);consent(guest)
  const first=ticket(id)
  await message(id,'/start gift_JAZZ2MONTHS')
  check('shared promo code cannot grant access before a paid ticket is securely linked',()=>{assert.ok(messages(id,/откройте свой оплаченный билет/).length);assert.equal(fs.existsSync(path.join(root,'data/community-event-redemptions.json')),false)})
  await message(id,'/start ticket_'+first.token)
  await until(()=>fs.existsSync(path.join(root,'data/community-event-redemptions.json'))&&of(id)?.welcomeDone)
  const original=of(id),gift=joins.listJoins().find(j=>j.eventGift?.redemptionId===original.id)
  check('opening the paid ticket resumes activation with exactly two calendar months and no payment',()=>{assert.equal(leads.getEventLead(first.number).tgUserId,String(id));assert.equal(original.activatedAt,start);assert.equal(original.until,end);assert.equal(gift.paid,false);assert.deepEqual(gift.payments,[]);assert.equal(gift.nextPaymentAt,null);assert.equal(original.alreadyInChat,false)})
  await message(id,'JAZZ2MONTHS');await message(900000043,'/gift JAZZ2MONTHS')
  check('repeated activation keeps its original end date and strangers cannot redeem it',()=>{assert.equal(redemptions().length,1);assert.equal(of(id).until,end);assert.equal(of(id).activatedAt,start);assert.equal(bot.getBotUser(id).eventGiftPendingCode,undefined)})
  const second=ticket(guest);await message(guest,'/start ticket_'+second.token);await message(guest,'/gift JAZZ2MONTHS');await until(()=>of(guest)?.welcomeDone)
  const account=users.consumeToken(users.startRegistration({email:`gift${id}@example.invalid`,name:'Synthetic Gift',consentAt:start}).token,'Synthetic-Gift-2026!').account
  let headers={Authorization:'Bearer '+auth.startSession('u:'+account.id,start).token}
  let r=await request('/api/account/subscription',undefined,headers)
  check('resident API reports a gift as active without recurring payments',()=>{assert.equal(r.status,200);assert.equal(r.body.subscription.status,'active');assert.equal(r.body.subscription.autoRenew,false);assert.equal(r.body.subscription.until,end)})
  await hook('',{clock:start+1000})
  const joinId=++nonce
  await request('/api/telegram/webhook',{update_id:joinId,chat_join_request:{chat:{id:-100900000001},from:{id,first_name:'Synthetic',username:'synthetic_'+id},user_chat_id:id,date:(start+1000)/1000}})
  await hook('processCommunityAdmission')
  await until(()=>joins.getJoin(gift.token).joinedAt)
  check('gift owner is actually admitted by the existing community gate without marking it paid',()=>{assert.equal(joins.getJoin(gift.token).paid,false);assert.equal(joins.getJoin(gift.token).joinedAt,start+1000);assert.ok(lines('telegram-calls.jsonl').some(c=>c.method==='approveChatJoinRequest'&&Number(c.body.user_id)===id))})
  fs.writeFileSync(path.join(root,'telegram-members.json'),JSON.stringify({[id]:{status:'member'},[guest]:{status:'member'}}))
  await hook('',{clock:end-86400001});await hook('processEventCommunityGifts')
  check('no early expiry reminder is sent',()=>assert.equal(messages(id,/Подарочный доступ после.*закончится/).length,0))
  await hook('',{clock:end-86400000});await hook('processEventCommunityGifts');await hook('processEventCommunityGifts')
  check('last-day reminder is delivered once with 500-ruble offer and marketing preference preserved',()=>{assert.equal(messages(id,/Подарочный доступ после.*закончится/).length,1);assert.ok(messages(id,/Подарочный доступ после.*закончится/)[0].body.text.includes('500'));assert.equal(messages(guest,/Подарочный доступ после.*закончится/).length,1);assert.equal(messages(guest,/Подарочный доступ после.*закончится/)[0].body.text.includes('500'),false)})
  await callback(id,'eg:renew')
  check('renewal does not charge during the remaining free day',()=>assert.equal(lines('checkout-requests.jsonl').length,0))
  await callback(id,'eg:admin:0')
  check('activation tracking is not disclosed to ordinary members',()=>assert.equal(messages(id,/Активировали:/).length,0))
  await callback(900000099,'eg:admin:0')
  check('owner can track activations, actual joining and people already in chat',()=>{const report=messages(900000099,/Активировали:/).at(-1).body.text;assert.ok(report.includes('Активировали: 2'));assert.ok(report.includes('Вступили: 1'));assert.ok(report.includes('Уже были в чате: 1'))})
  await hook('',{clock:end});await hook('processEventCommunityGifts')
  check('gift access ends at its exact boundary and expired members are removed without a permanent ban',()=>{assert.equal(of(guest).accessClosedAt,end);assert.equal(JSON.parse(fs.readFileSync(path.join(root,'telegram-members.json')))[guest].status,'left');assert.equal(joins.getJoin(gift.token).paid,false)})
  headers={Authorization:'Bearer '+auth.startSession('u:'+account.id,end).token}
  r=await request('/api/account/subscription',undefined,headers)
  check('gift access gets no four-day paid grace period or unrelated locked-price payment button',()=>{assert.equal(r.body.subscription.status,'ended');assert.equal(r.body.subscription.canRenewNow,false)})
  await callback(id,'eg:renew')
  const checkout=lines('checkout-requests.jsonl').at(-1),pending=joins.listJoins().find(j=>j.eventGiftContinuation?.redemptionId===original.id)
  check('renewal checkout uses the server-selected 500-ruble recurring plan and binds the recipient',()=>{assert.equal(checkout.subscription,'2611880');assert.equal(checkout.tg_user_id,String(id));assert.ok(checkout.customer_extra.includes('KY_EVENT_GIFT:'+pending.token));assert.equal(pending.paid,false)})
  const payment={payment_status:'success',date:new Date(end+1000).toISOString(),sum:'500',order_id:'synthetic-gift-return',customer_email:`gift${id}@example.invalid`,tg_user_id:String(id),customer_extra:checkout.customer_extra,subscription:{id:'2611880',profile_id:'synthetic-gift-profile',payment_num:'1',date_next_payment:'2027-03-09T18:05:01+03:00'}}
  await hook('',{clock:end+1000});r=await request('/api/prodamus/webhook',payment,{sign:HmacHelper.create(payment,'test-no-real-provider')});assert.equal(r.status,200)
  await until(()=>joins.getJoin(pending.token).paid)
  await hook('processEventCommunityGifts')
  r=await request('/api/account/subscription',undefined,headers)
  check('only a real signed 500-ruble payment records conversion and becomes the active subscription',()=>{assert.equal(r.body.subscription.price,500);assert.equal(r.body.subscription.autoRenew,true);assert.equal(r.body.subscription.status,'active');assert.equal(joins.getJoin(pending.token).payments.length,1);assert.equal(of(id).convertedAt,end+1000);assert.equal(joins.getJoin(gift.token).payments.length,0)})
  await request('/api/prodamus/webhook',payment,{sign:HmacHelper.create(payment,'test-no-real-provider')});await wait(100)
  check('duplicate payment callback cannot duplicate financial history or gift activation',()=>{assert.equal(joins.getJoin(pending.token).payments.length,1);assert.equal(redemptions().length,2)})
  const rosterFile=path.join(root,'data/community-event-attendees.json'),manual=900000044,personal=900000045
  const makeRow=(number,usernames)=>({id:'jazz2-sheet-'+number,version:1,campaignId:EVENT_GIFT_CAMPAIGN.id,eventSlug:EVENT_GIFT_CAMPAIGN.eventSlug,approvalSource:'owner_screenshots_20261209',approved:false,installPending:true,approvedAt:start,
    name:'Synthetic Identical Name',usernames,sourceRows:[number],claimToken:String(number).padStart(24,'0'),linkedTicketTokens:[]})
  const rows=[makeRow(20,['synthetic_'+manual]),makeRow(29,[])]
  fs.writeFileSync(rosterFile,JSON.stringify(Object.fromEntries(rows.map(row=>[row.id,row]))))
  const ticketHistory=fs.readFileSync(path.join(root,'data/event-leads.json'))
  const operation={purpose:'community-subscription-recovery',issuedAt:end+1000,nonce:'a'.repeat(24),operation:'enable_event_roster',send:false,ids:rows.map(row=>row.id)}
  r=await request('/api/internal/event-gift-roster',operation)
  check('organizer approval endpoint rejects unsigned changes',()=>assert.equal(r.status,403))
  const sentBefore=lines('telegram-calls.jsonl').length
  r=await request('/api/internal/event-gift-roster',operation,{'X-Recovery-Signature':recoveryRequestSignature(operation,'test-no-real-provider')})
  check('signed roster enablement does not start free periods or send unsolicited messages',()=>{assert.equal(r.body.approved,2);assert.equal(redemptions().length,2);assert.equal(lines('telegram-calls.jsonl').length,sentBefore)})
  await message(900000099,'/start guest_'+rows[1].claimToken)
  check('founder can preview a guest link without consuming the participant invitation',()=>{assert.equal(redemptions().length,2);assert.equal(JSON.parse(fs.readFileSync(rosterFile))[rows[1].id].telegramId,undefined);assert.ok(messages(900000099,/просмотр организатора/).length)})
  consent(manual);await message(manual,'/gift JAZZ2MONTHS');await until(()=>of(manual)?.welcomeDone)
  check('owner-approved username gets the common promo without a site payment',()=>{assert.equal(of(manual).evidenceSource,'organizer_roster');assert.equal(of(manual).activatedAt,end+1000);assert.equal(joins.listJoins().find(j=>j.tgUserId===String(manual)).paid,false)})
  await message(personal,'/start guest_'+rows[1].claimToken)
  check('private guest invitation remains pending until normal bot consent steps complete',()=>{assert.equal(of(personal),undefined);assert.equal(bot.getBotUser(personal).eventGiftPendingRosterToken,rows[1].claimToken)})
  await callback(personal,'u:consent');await callback(personal,'u:g:f');await callback(personal,'u:mail0');await until(()=>of(personal)?.welcomeDone)
  check('identical names stay distinct and a guest without username can activate a personal invitation',()=>{assert.notEqual(of(personal).beneficiaryId,of(manual).beneficiaryId);assert.equal(redemptions().length,4);assert.equal(bot.getBotUser(personal).eventGiftPendingRosterToken,undefined);assert.deepEqual(fs.readFileSync(path.join(root,'data/event-leads.json')),ticketHistory)})
  await message(900000046,'/start guest_'+rows[1].claimToken)
  consent(900000046);await message(900000046,'/start guest_'+rows[1].claimToken)
  check('forwarding a consumed private invitation cannot create a second gift',()=>{assert.equal(of(900000046),undefined);assert.equal(redemptions().length,4)})
  await callback(personal,'eg:roster:0')
  check('ordinary members cannot read organizer roster or personal invitation tokens',()=>assert.equal(messages(personal,/Список организатора:/).length,0))
  await callback(900000099,'eg:roster:0')
  check('owner can retrieve separate invitations for same-name attendees',()=>{const screen=messages(900000099,/Список организатора:/).at(-1).body.text;assert.ok(screen.includes('guest_'+rows[0].claimToken));assert.ok(screen.includes('guest_'+rows[1].claimToken));assert.ok(screen.includes('строка 20'));assert.ok(screen.includes('строка 29'))})
  const ambassador=900000047,ambassadorOther=900000048,ambassadorToken=joins.createPendingJoin({name:'Synthetic Ambassador'})
  joins.patchJoin(ambassadorToken,{status:'active',paid:false,payments:[],ownerAccess:{source:'owner_access_rescue_20261110',active:true,until:null,kind:'ambassador'},ambassadorInvite:{version:1,requestId:'test-once'}})
  await message(900000099,'/start access_'+ambassadorToken)
  check('owner preview does not consume ambassador invitation',()=>{assert.equal(joins.getJoin(ambassadorToken).tgUserId,null);assert.ok(messages(900000099,/предварительный просмотр/).length)})
  await message(ambassador,'/start access_'+ambassadorToken)
  check('ambassador receives an invitation and indefinite free access without payment',()=>{const j=joins.getJoin(ambassadorToken);assert.equal(String(j.tgUserId),String(ambassador));assert.equal(j.paid,false);assert.deepEqual(j.payments,[]);assert.equal(j.ownerAccess.until,null);assert.ok(messages(ambassador,/подтвердил ваш доступ/).length)})
  await message(ambassadorOther,'/start access_'+ambassadorToken)
  check('second Telegram account cannot reuse the ambassador invitation',()=>{assert.equal(String(joins.getJoin(ambassadorToken).tgUserId),String(ambassador));assert.ok(messages(ambassadorOther,/уже привязана к другому/).length)})
  r=await request('/api/health');check('health identifies the installed gift mechanism',()=>assert.equal(r.body.eventCommunityGifts,1))
}
