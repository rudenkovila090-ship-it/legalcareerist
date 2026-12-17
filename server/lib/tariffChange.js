import {accessUntil} from './subscriptionAccess.js'
const realCards=(cards,id)=>cards.filter(j=>String(j.tgUserId || '')===String(id)&&j.paid&&!j.complimentary&&!j.eventGift&&!j.lifetime)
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
      const plan=tariffs[tariff]
      if(purpose==='card_change'){
        if(!owned.some(j=>j.tariffId===tariff))throw Error('card_plan_unknown')
        if(owned.some(j=>j.tariffId===tariff&&j.priceLock?.amount>0&&Number(j.priceLock.amount)!==Number(plan.price)))throw Error('card_price_needs_review')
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
      const url=await checkout({...staged,id,user,plan})
      const fresh=load();fresh[id]={...staged,url};save(fresh)
      return fresh[id]
    }finally{busy.delete(String(id))}
  }
}
