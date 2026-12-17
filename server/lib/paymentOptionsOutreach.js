const nick = value => String(value || '').trim().replace(/^@/, '').toLowerCase()
const numeric = value => /^\d{5,16}$/.test(String(value || ''))

// A single owner-authorized invitation. The journal is written before any send.
export function createPaymentOptionsOutreach({ load, save, users, cards, chat, prepare, send, adminId, billingStopped, now = Date.now }) {
  const key = 'owner-maria-payment-options-v1'
  let busy = false
  const state = () => load()[key] || {}
  const patch = fields => { const data = load(); data[key] = { ...data[key], ...fields }; save(data); return data[key] }
  async function process() {
    if (busy) return
    busy = true
    try {
      let row = state()
      if (['sent', 'uncertain', 'already_paid', 'erased'].includes(row.state) || row.retryAt > now()) return
      if (row.state === 'sending') { patch({ state:'uncertain', checkedAt:now() }); return }
      const all = cards(), people = users()
      const ids = new Set([...people.filter(u=>nick(u.username)==='vmashik').map(u=>String(u.id)), ...all.filter(j=>nick(j.telegram)==='vmashik').map(j=>String(j.tgUserId || ''))].filter(numeric))
      if (ids.size !== 1) { patch({state:'identity_review',retryAt:now()+60000}); return }
      const id = [...ids][0]
      if (id === String(adminId)) { patch({state:'identity_review',retryAt:now()+60000}); return }
      let person
      try { person = await chat(id) } catch { patch({state:'identity_unavailable',retryAt:now()+60000}); return }
      if (String(person?.id)!==id || person.type!=='private' || nick(person.username)!=='vmashik') { patch({state:'identity_review',retryAt:now()+60000}); return }
      const owned = all.filter(j=>String(j.tgUserId || '')===id || (!j.tgUserId && nick(j.telegram)==='vmashik'))
      const financial = owned.filter(j=>!j.complimentary && !j.eventGift)
      if (financial.some(j=>j.paid && Number(j.nextPaymentAt || j.endsAt)>now() && (j.payments || []).some(p=>!p.estimated && Number(p.amount)>0))) { patch({state:'already_paid',checkedAt:now()}); return }
      if (financial.some(j=>j.paid && !j.oneTime && !j.lifetime && !billingStopped(j))) { patch({state:'billing_review',retryAt:now()+60000}); return }
      if (row.telegramId && row.telegramId!==id) { patch({state:'identity_review',retryAt:now()+60000}); return }
      patch({telegramId:id})
      for (const tariff of ['1m','3m','6m']) {
        row=state()
        if (row.links?.[tariff]?.url) continue
        const link = await prepare(tariff,id,person,row.links?.[tariff], item=>patch({links:{...state().links,[tariff]:item}}))
        patch({links:{...state().links,[tariff]:link},state:'ready'})
      }
      row=state()
      const text='Мария, здравствуйте! Можно выбрать удобный срок участия в сообществе «Карьерный юрист» и оплатить его по одной из кнопок ниже.\n\n1 месяц — 690 ₽\n3 месяца — 1 770 ₽\n6 месяцев — 3 180 ₽\n\nВыберите один тариф. Сумма указана за весь выбранный период. Подписка продлевается автоматически с той же периодичностью. Отключить автопродление можно в личном кабинете. После подтверждения оплаты бот пришлёт ссылку для входа в сообщество.\n\nЕсли вы уже оплатили подписку, повторно оплачивать не нужно — напишите в поддержку.'
      const keyboard=[[{text:'1 месяц · 690 ₽',url:row.links['1m'].url}],[{text:'3 месяца · 1 770 ₽',url:row.links['3m'].url}],[{text:'6 месяцев · 3 180 ₽',url:row.links['6m'].url}],[{text:'Поддержка',callback_data:'u:support'}]]
      patch({state:'sending',attemptedAt:now()})
      let result
      try { result=await send(id,text,keyboard) } catch { patch({state:'uncertain',checkedAt:now()}); return }
      if (result?.ok && result.messageId) patch({state:'sent',messageId:result.messageId,sentAt:now()})
      else patch({state:result?.rejected?'rejected':'uncertain',retryAt:now()+60000,checkedAt:now()})
    } finally { busy=false }
  }
  return { process, status:()=>{try{const row=state();return {state:row.state || 'pending',sentAt:row.sentAt || null}}catch{return {state:'journal_unavailable',sentAt:null}}} }
}
