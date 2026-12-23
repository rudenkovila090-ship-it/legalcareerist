import {createJsonStore} from './jsonStore.js'
import {hasAccess,paidUntil} from './subscriptionAccess.js'
import {sameSubscriber} from './accessExpiry.js'
import {PERMANENT_MEMBER_IDS} from './subscriptionAutomationPolicy.js'
import {expiredRosterGrant} from './communityAccessPolicy.js'

// The entire minute 23:59 on 20 December remains available to pay.
export const OWNER_DEADLINE=Date.parse('2026-12-21T00:00:00+03:00')
const campaign='owner-deadline-20261220'
const idOf=j=>String(j.tgUserId||'')
export function createOwnerDeadline({store=createJsonStore('community-owner-deadline-20261220.json'),list,create,patch,membership,remove,releaseBan,pending,reconcile,restore,enabled,notify=async()=>true,now=Date.now}){
  let running=false
  const rows=()=>Object.values(store.load())
  const save=(id,values)=>{const data=store.load();if(!data[id])throw Error('deadline_entry_missing');data[id]={...data[id],...values};store.save(data);return data[id]}
  function ensureCourtesy(row){
    let card=list().find(j=>j.ownerDeadline?.campaign===campaign&&idOf(j)===row.telegramId)
    if(!card){const token=create({name:row.name,telegram:'@'+row.username});patch(token,{tgUserId:row.telegramId,status:'active',paid:false,payments:[],ownerDeadline:{campaign},ownerAccess:{source:'owner_roster_20261111',active:true,telegramId:row.telegramId,kind:'free',until:OWNER_DEADLINE,grantedAt:row.createdAt}});card=list().find(j=>j.token===token)}
    if(!card)throw Error('courtesy_not_saved')
    return card
  }
  function enroll({telegramId,username,name}){
    const id=String(telegramId||'')
    if(!/^\d{5,16}$/.test(id)||PERMANENT_MEMBER_IDS.includes(id)||!/^\w{5,32}$/.test(String(username||'')))throw Error('invalid_deadline_identity')
    const data=store.load(),previous=data[id]
    if(previous){if(previous.username.toLowerCase()!==username.toLowerCase())throw Error('deadline_identity_conflict');if(now()<OWNER_DEADLINE)ensureCourtesy(previous);return{status:'already_scheduled'}}
    if(now()>=OWNER_DEADLINE)throw Error('deadline_in_past')
    data[id]={telegramId:id,username,name,createdAt:now(),deadline:OWNER_DEADLINE,state:'scheduled'};store.save(data);ensureCourtesy(data[id]);return{status:'scheduled'}
  }
  function reason(row){
    const all=list(),mine=all.filter(j=>idOf(j)===row.telegramId)
    const related=all.filter(j=>mine.some(m=>j.token===m.token||sameSubscriber(m,j)))
    if(!mine.length)return'identity_missing'
    if(related.some(j=>j.lifetime||PERMANENT_MEMBER_IDS.includes(idOf(j))))return'permanent_access'
    if(related.some(j=>j.paid&&!paidUntil(j)))return'paid_date_unknown'
    if(related.some(j=>j.paid&&paidUntil(j)>now()))return'paid_access_current'
    if(related.some(j=>j.paid&&(j.payments||[]).some(p=>!p.estimated&&Number(p.amount)>0&&Number(p.at||p.paidAt)>=row.createdAt)))return'new_payment_review'
    if(related.some(j=>j.eventGift&&hasAccess(j,now())))return'other_gift_access'
    if(related.some(j=>j.ownerAccess?.active&&!expiredRosterGrant(j,now())&&j.ownerDeadline?.campaign!==campaign&&
      !(j.ownerAccess.source==='owner_roster_20261111'&&!['free','ambassador'].includes(j.ownerAccess.kind))&&
      !(j.ownerAccess.source==='owner_access_rescue_20261110'&&j.ownerAccess.reason==='owner_confirmed_payment')))return'other_owner_access'
    // The absence of a payment webhook alone cannot prove a bank refusal.
    if(!related.some(j=>j.paid&&paidUntil(j)&&(
      j.lastChargeFailure?.verified===true&&Number(j.lastChargeFailure.dueAt)===paidUntil(j)||
      j.billingProvider?.verified===true&&j.billingProvider.inactive===true&&Number(j.billingProvider.period)===paidUntil(j)||
      j.cancellation?.confirmed===true&&['automatic_nonpayment','prodamus'].includes(j.cancellation.source)
    )))return'nonpayment_unverified'
    return null
  }
  async function notifyResult(row){
    if(!['review','closed','paid'].includes(row?.state))return
    const marker=row.state+':'+String(row.result||'')
    if(row.reportedFor===marker)return
    try{if(await notify(row))save(row.telegramId,{reportedFor:marker,reportedAt:now()})}catch{/* retry on next pass */}
  }
  async function review(row,reason){
    // A single fixed review window protects cabinet access while payment is uncertain.
    const until=OWNER_DEADLINE+86400000
    if(now()<until){const card=ensureCourtesy(row);if(card.ownerAccess?.active&&Number(card.ownerAccess.until)<until)patch(card.token,{ownerAccess:{...card.ownerAccess,until}})}
    const saved=save(row.telegramId,{state:'review',result:reason,updatedAt:now(),reviewUntil:until});await notifyResult(saved)
  }
  async function process(){
    if(running||!enabled())return
    running=true
    try{
      for(const snapshot of rows()){try{
        let row=store.get(snapshot.telegramId)
        if(!row)continue
        if(row.state==='closed'||row.state==='paid'){await notifyResult(row);continue}
        if(now()<OWNER_DEADLINE){ensureCourtesy(row);continue}
        if(row.unbanPending){
          if(!await releaseBan(row.telegramId))continue
          row=save(row.telegramId,{unbanPending:false})
          if(reason(row)==='paid_access_current')await restore(row.telegramId)
        }
        // Global reconciliation and in-flight payment checks are repeated before and after Telegram operations.
        if(!await reconcile()){await review(row,'payment_sync_unavailable');continue}
        let why=reason(row)
        if(why){if(why==='paid_access_current'){row=save(row.telegramId,{state:'paid',result:why,updatedAt:now()});await notifyResult(row)}else await review(row,why);continue}
        const related=list().filter(j=>idOf(j)===row.telegramId)
        if(!related.some(j=>j.paid)){await review(row,'no_paid_history');continue}
        if((await Promise.all(related.map(pending))).some(Boolean)){await review(row,'payment_pending');continue}
        const member=await membership(row.telegramId)
        if(!['in','out'].includes(member)){await review(row,member==='admin'?'chat_administrator':'membership_unknown');continue}
        if(reason(row)||(await Promise.all(list().filter(j=>idOf(j)===row.telegramId).map(pending))).some(Boolean))continue
        if(member==='in'){
          save(row.telegramId,{unbanPending:true,state:'removing'})
          if(!await remove(row.telegramId))continue
        }
        row=store.get(row.telegramId)
        if(row.unbanPending&&!await releaseBan(row.telegramId))continue
        if(reason(row)||(await Promise.all(list().filter(j=>idOf(j)===row.telegramId).map(pending))).some(Boolean)){
          row=save(row.telegramId,{unbanPending:false});await review(row,'payment_or_right_changed');await restore(row.telegramId);continue
        }
        for(const card of list().filter(j=>idOf(j)===row.telegramId)){
          const a=card.ownerAccess
          const revocable=a?.active&&(card.ownerDeadline?.campaign===campaign||a.source==='owner_roster_20261111'&&!['free','ambassador'].includes(a.kind)||a.source==='owner_access_rescue_20261110'&&a.reason==='owner_confirmed_payment')
          patch(card.token,{inChat:false,...(card.paid&&paidUntil(card)&&paidUntil(card)<=now()?{manualAccessClosedFor:paidUntil(card)}:{}),...(revocable?{ownerAccess:{...a,active:false,endedAt:now(),endedReason:'owner_deadline_nonpayment_20261220'}}:{})})
        }
        row=save(row.telegramId,{state:'closed',result:member==='out'?'already_absent':'removed',closedAt:now(),unbanPending:false});await notifyResult(row)
      }catch{console.error('[owner-deadline] participant_processing_failed')}
      }
    }finally{running=false}
  }
  function protectsFromGeneric(id){
    const row=store.get(String(id))
    return Boolean(row&&['scheduled','review','removing'].includes(row.state))
  }
  return{enroll,process,rows,reason,protectsFromGeneric}
}
