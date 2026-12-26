import {accessUntil} from './subscriptionAccess.js'
import {HISTORICAL_PLANS,priceEntitlement} from './subscriptionPricing.js'
const realCards=(cards,id)=>cards.filter(j=>String(j.tgUserId || '')===String(id)&&j.paid&&!j.complimentary&&!j.eventGift&&!j.lifetime)
export function cardReplacementTerms(cards,id,tariffs) {
  const owned=realCards(cards,id)
  if(!owned.length)throw Error('card_plan_unknown')
  const latest=Math.max(...owned.map(j=>Number(j.nextPaymentAt)||0))
  const current=owned.filter(j=>Number(j.nextPaymentAt)===latest)
  const plans=current.map(j=>priceEntitlement(j))
  if(plans.some(p=>!p?.subscriptionId||!(Number(p.amount)>0)||p.needsProviderPlanReview))throw Error('card_price_needs_review')
  const distinct=new Set(plans.map(p=>`${p.subscriptionId}:${p.amount}`))
  if(distinct.size!==1)throw Error('card_price_needs_review')
  const locked=plans[0],historical=HISTORICAL_PLANS[String(locked.subscriptionId)]
  if(!historical||Number(historical.price)!==Number(locked.amount))throw Error('card_price_needs_review')
  const tariffId=Object.keys(tariffs).find(key=>Number(tariffs[key].months)===historical.months)
  if(!tariffId)throw Error('card_plan_unknown')
  return {tariffId,amount:Number(locked.amount),months:historical.months,subscriptionId:String(locked.subscriptionId)}
}
export function tariffChangeStart(cards,id,now=Date.now()) {
  const owned=realCards(cards,id)
  if(owned.some(j=>j.tariffChange?.startsAt>now))throw Error('future_tariff_already_paid')
  if(owned.some(j=>!(Number(j.nextPaymentAt)>0)))throw Error('subscription_period_unknown')
  const end=Math.max(now,...owned.map(j=>Number(j.nextPaymentAt)))
  return end>now?Math.ceil(end/60000)*60000:null
}

export function createTariffChange({load,save,list,create,patch,stop,checkout,tariffs,now=Date.now}) {
  const busy=new Set()
  return async function prepare(id,tariff,user,{purpose='tariff_change'}={}) {
    if(!Object.hasOwn(tariffs,tariff))throw Error('tariff_not_available')
    if(!['tariff_change','card_change'].includes(purpose))throw Error('change_purpose_invalid')
    if(busy.has(String(id)))throw Error('change_in_progress')
    busy.add(String(id))
    try {
      const cards=list(),owned=realCards(cards,id),startsAt=tariffChangeStart(cards,id,now()),state=load(),previous=state[id]
      if(previous?.url&&previous.expiresAt>now()){
        if(previous.startsAt!==startsAt)throw Error('billing_period_changed')
        if(previous.tariff!==tariff||previous.purpose&&previous.purpose!==purpose)throw Error('checkout_already_prepared')
        return previous
      }
      const replacement=purpose==='card_change'?cardReplacementTerms(cards,id,tariffs):null
      if(replacement&&replacement.tariffId!==tariff)throw Error('card_plan_unknown')
      const plan=replacement?{...tariffs[tariff],price:replacement.amount,subscription:replacement.subscriptionId}:tariffs[tariff]
      if(purpose==='card_change'){
        if(!owned.length)throw Error('card_plan_unknown')
      }else if(owned.some(j=>j.status==='active'&&j.tariffId===tariff&&j.nextPaymentAt>now()))throw Error('tariff_already_active')
      const expiresAt=Math.floor(Math.min(now()+15*60000,startsAt || Infinity)/60000)*60000
      if(expiresAt-now()<60000)throw Error('paid_period_ending_retry')
      // Only the explicitly confirmed choice reaches this point.
      for(const card of owned) {
        if(!card.oneTime){const result=await stop(card,purpose);if(!result.confirmed)throw Error('provider_cancellation_unconfirmed')}
        patch(card.token,{cancellation:{source:purpose,confirmed:true,confirmedAt:now(),accessUntil:Math.max(Math.ceil(Number(card.nextPaymentAt)/60000)*60000,accessUntil(card)||0)}})
      }
      const record={tgUserId:String(id),tariff,purpose,startsAt,expiresAt,createdAt:now(),sourceTokens:owned.map(j=>j.token)}
      const token=create({tariffId:tariff,name:[user.firstName,user.lastName].filter(Boolean).join(' ')||'Участник',telegram:user.username?'@'+user.username:'',phone:user.phone,email:user.email})
      patch(token,{tgUserId:String(id),tariffChange:record,checkoutQuote:{amount:plan.price,months:plan.months,subscriptionId:String(plan.subscription),quotedAt:now()}})
      const staged={...record,token}
      const current=load();current[id]=staged;save(current)
      const url=await checkout({...staged,id,user,plan,...(replacement?{lockedPlan:{subscriptionId:replacement.subscriptionId,amount:replacement.amount}}:{})})
      const fresh=load();fresh[id]={...staged,url};save(fresh)
      return fresh[id]
    }finally{busy.delete(String(id))}
  }
}
