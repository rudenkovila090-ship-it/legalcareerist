import crypto from 'node:crypto'
import { createJsonStore } from './jsonStore.js'
import { hasAccess, preciseMoscowTime } from './subscriptionAccess.js'
import { EVENT_GIFT_SOURCE, normalizeGiftCode, addGiftMonths, eligibleEventTicket, giftEventSource } from './eventGiftPolicy.js'

const DAY = 86400000
const sameUser = (join, id) => String(join.tgUserId || '') === String(id)
export function createEventCommunityGifts({
  campaigns = createJsonStore('community-event-campaigns.json'), redemptions = createJsonStore('community-event-redemptions.json'),
  listTickets, listJoins, createJoin, patchJoin, tag = () => {}, send, inviteUrl, createPaymentLink,
  membership, remove, releaseBan, pendingPayment = async () => false, now = Date.now,
}) {
  let running = false, cursor = 0
  const checkouts = new Map()
  const campaign = code => campaigns.all().find(row => row.active === true && row.code === normalizeGiftCode(code))
  const list = () => Object.entries(redemptions.load()).map(([id,row]) => ({ ...row, id }))
  const patch = (id, values) => { const data = redemptions.load(); if (!data[id]) return null; data[id] = { ...data[id], ...values }; redemptions.save(data); return data[id] }
  const ofUser = id => list().filter(row => row.telegramId === String(id)).sort((a,b) => b.activatedAt - a.activatedAt)[0]
  const grant = row => listJoins().find(join => join.eventGift?.redemptionId === row.id)
  const otherAccess = row => listJoins().some(join => sameUser(join,row.telegramId) && join.eventGift?.redemptionId !== row.id &&
    (hasAccess(join, now()) || (join.paid && ['active','cancelled'].includes(join.status) && !join.nextPaymentAt && !join.endsAt)))
  const ticketOf = row => listTickets().find(ticket => String(ticket.number) === String(row.ticketNumber) && ticket.token === row.ticketToken)
  function ensureGrant(row) {
    let current = grant(row)
    if (current) return current
    const token = createJoin({ tariffId: null, name: row.name, phone: row.phone, email: row.email, telegram: row.username, consentAt: row.consentAt })
    patchJoin(token, { paid: false, status: 'active', tgUserId: row.telegramId, oneTime: true,
      subscriptionName: `Подарочный доступ после ${row.eventTitle}`, endsAt: row.until, nextPaymentAt: null, payments: [],
      eventGift: { version: 1, redemptionId: row.id, campaignId: row.campaignId, code: row.code, eventSlug: row.eventSlug, activatedAt: row.activatedAt, until: row.until },
      ownerAccess: { source: EVENT_GIFT_SOURCE, active: true, telegramId: row.telegramId, redemptionId: row.id, until: row.until, grantedAt: row.activatedAt } })
    current = grant(row)
    if (!current) throw Error('event_gift_grant_not_saved')
    tag(row.telegramId, 'подарочный_доступ'); tag(row.telegramId, 'промокод_'+row.code)
    return current
  }
  function activate(code, user) {
    const selected = campaign(code)
    if (!selected || selected.months !== 2 || selected.renewalAmount !== 500 || String(selected.renewalPlanId) !== '2611880') return { error: 'unknown_code' }
    if (!/^\d{5,16}$/.test(String(user.id)) || !user.consentAt) return { error: 'consent_required' }
    const previous = list().find(row => row.campaignId === selected.id && row.telegramId === String(user.id))
    if (previous) { if (!previous.revokedAt) ensureGrant(previous); return { row: previous, duplicate: true } }
    const ticket = eligibleEventTicket(listTickets(), selected, user.id)
    if (!ticket) return { error: 'paid_ticket_not_linked' }
    if (list().some(row => row.campaignId === selected.id && (row.ticketToken === ticket.token || ticket.beneficiaryId&&
      (row.beneficiaryId===ticket.beneficiaryId||(ticket.beneficiaryTokens||[]).includes(row.ticketToken))))) return { error: 'ticket_already_used' }
    const at = now(), id = crypto.createHash('sha256').update(selected.id+':'+user.id).digest('hex').slice(0,24)
    const row = { id, version: 1, campaignId: selected.id, code: selected.code, eventSlug: selected.eventSlug, eventTitle: selected.eventTitle,
      telegramId: String(user.id), name: [user.firstName,user.lastName].filter(Boolean).join(' ') || ticket.name,
      username: user.username || '', email: ticket.email || '', phone: ticket.phone || '', ticketToken: ticket.token, ticketNumber: ticket.number,
      activatedAt: at, until: addGiftMonths(at,2), consentAt: user.consentAt, welcomeDone: false, reminderDone: false,
      ...(ticket.beneficiaryId?{beneficiaryId:ticket.beneficiaryId}:{}),evidenceSource:ticket.kind==='owner_approved_attendee'?'organizer_roster':'paid_ticket' }
    const data = redemptions.load()
    // No await between uniqueness checks and persistence: duplicate clicks cannot restart the clock.
    if (data[id]) return { row: { ...data[id], id }, duplicate: true }
    data[id] = row; redemptions.save(data); ensureGrant(row)
    return { row, duplicate: false }
  }
  function screen(telegramId) {
    const row = ofUser(telegramId)
    if (!row) return { text: 'Активируйте подарок кодом JAZZ2MONTHS после привязки оплаченного билета к этому Telegram.', keyboard: [[{text:'Поддержка',callback_data:'u:support'}]] }
    const ended = now() >= row.until, available = !row.revokedAt && !otherAccess(row)
    const text = [`Подарок после ${row.eventTitle}`, `Промокод: ${row.code}`, `Активирован: ${preciseMoscowTime(row.activatedAt)}`, `Доступ до: ${preciseMoscowTime(row.until)}`,
      row.revokedAt ? 'Подарок отозван после отмены билета.' : ended ? 'Подарочный период закончился.' : 'Подарочный доступ действует.',
      row.convertedAt ? 'Продление за 500 ₽ в месяц оплачено.' : available ? 'После подарочного периода можно продлить доступ за 500 ₽ в месяц.' : 'Другие действующие права доступа сохраняются.',
      !ended && available ? `Оплата продления откроется ${preciseMoscowTime(row.until)}; до этого действует подарок.` : null].filter(Boolean).join('\n\n')
    const keyboard = []
    if (!ended && !row.revokedAt && inviteUrl()) keyboard.push([{text:'Вступить в сообщество',url:inviteUrl()}])
    if (available && !row.convertedAt) keyboard.push([{text:ended?'Продлить за 500 ₽/мес':'Условия продления за 500 ₽/мес',callback_data:'eg:renew'}])
    keyboard.push([{text:'Личный кабинет',callback_data:'r:menu'}])
    return { text, keyboard }
  }
  async function makeCheckout(telegramId) {
    const row = ofUser(telegramId)
    if (!row || row.revokedAt) return { error: 'gift_not_found' }
    if (now() < row.until) return { error: 'gift_not_finished', screen: screen(telegramId) }
    if (otherAccess(row)) return { error: 'existing_access' }
    const contracts = listJoins().filter(join => sameUser(join,telegramId) && join.paid && !join.lifetime && !join.oneTime &&
      !(join.status === 'cancelled' && join.cancellation?.confirmed) && (join.prodamusProfileId || (join.payments || []).some(p=>p.subscriptionId)))
    if (contracts.length) return { error: 'existing_billing_contract' }
    let pending = listJoins().find(join => join.eventGiftContinuation?.redemptionId === row.id && !join.paid)
    if (!pending) {
      const token = createJoin({ tariffId:'1m',name:row.name,phone:row.phone,email:row.email,telegram:row.username,consentAt:row.consentAt })
      patchJoin(token,{tgUserId:row.telegramId,promoCode:row.code,eventGiftContinuation:{redemptionId:row.id,campaignId:row.campaignId,amount:500,subscriptionId:'2611880',createdAt:now()}})
      pending = listJoins().find(join=>join.token===token)
    }
    if (pending.eventGiftContinuation.url && now()-pending.eventGiftContinuation.urlAt<15*60000) return { url:pending.eventGiftContinuation.url }
    const url = await createPaymentLink({tariffId:'1m',lockedPlan:{subscriptionId:'2611880',amount:500},tgUserId:row.telegramId,phone:row.phone,email:row.email,name:row.name,telegram:row.username,eventGiftToken:pending.token})
    // Another request may have completed payment during do=link; do not overwrite its state.
    if(typeof url!=='string'||!url.startsWith('https://'))throw Error('checkout_url_unavailable')
    const current = listJoins().find(join=>join.token===pending.token)
    if (!current || current.paid) return { error:'payment_already_received' }
    patchJoin(current.token,{eventGiftContinuation:{...current.eventGiftContinuation,url,urlAt:now()}})
    return {url}
  }
  async function checkout(telegramId) {
    const key=String(telegramId)
    if(checkouts.has(key))return checkouts.get(key)
    const promise=makeCheckout(telegramId).catch(()=>({error:'checkout_unavailable'})).finally(()=>checkouts.delete(key))
    checkouts.set(key,promise);return promise
  }
  function confirmPayment(join) {
    const info = join?.eventGiftContinuation, row = info && list().find(row=>row.id===info.redemptionId && row.telegramId===String(join.tgUserId))
    if (!row || !join.paid) return
    const payment = (join.payments||[]).find(p=>!p.estimated && Number(p.amount)===500 && String(p.subscriptionId)==='2611880' && Number(p.at)>=row.until && Number(p.at)>=info.createdAt)
    if (payment && !row.convertedAt) patch(row.id,{convertedAt:payment.at,paidJoin:join.token})
  }
  async function process(onlyId) {
    if (running) return
    running = true
    try {
      const all=list(), start=all.length?cursor%all.length:0
      const batch=onlyId?all.filter(row=>row.id===onlyId):[...all.slice(start),...all.slice(0,start)].slice(0,50)
      if(!onlyId)cursor=all.length?(start+batch.length)%all.length:0
      for (const snapshot of batch) { try {
        let row = list().find(row=>row.id===snapshot.id)
        const ticket = ticketOf(row)
        if (!ticket) continue // Missing/corrupt purchase records never trigger a removal.
        if (!giftEventSource(ticket,{eventSlug:row.eventSlug,id:row.campaignId}) && !row.revokedAt) {
          if (!['cancelled','refunded','revoked'].includes(ticket.status)) continue
          patch(row.id,{revokedAt:now()});const current=grant(row)
          if (current) patchJoin(current.token,{eventGift:{...current.eventGift,revokedAt:now()}})
          row = list().find(row=>row.id===snapshot.id)
        }
        let current = row.revokedAt ? grant(row) : ensureGrant(row)
        if (!current) continue
        const entered=listJoins().filter(join=>sameUser(join,row.telegramId)&&Number(join.joinedAt)>=row.activatedAt).map(join=>Number(join.joinedAt)).sort((a,b)=>a-b)[0]
        if (entered && !row.joinedAt) { patch(row.id,{joinedAt:entered});row=list().find(item=>item.id===row.id) }
        if (!row.memberCheckedAt && !row.joinedAt && !row.revokedAt && now()<row.until) {
          const member=await membership(row.telegramId)
          if(['in','out','admin'].includes(member)) {patch(row.id,{memberCheckedAt:now(),alreadyInChat:member==='in'||member==='admin'});row=list().find(item=>item.id===row.id)}
        }
        for (const paid of listJoins().filter(join=>join.eventGiftContinuation?.redemptionId===row.id)) confirmPayment(paid)
        row = list().find(item=>item.id===row.id)
        if (!row.welcomeDone && !row.revokedAt && now()<row.until) {
          let sent=false;try{sent=await send(row,'welcome',screen(row.telegramId))===true}catch{/* persistent retry */}
          if(sent)patch(row.id,{welcomeDone:true,welcomeAt:now()})
        }
        if (!row.reminderDone && !row.revokedAt && now()>=row.until-DAY && now()<row.until && !row.convertedAt && !otherAccess(row)) {
          const notice={text:`Подарочный доступ после ${row.eventTitle} закончится ${preciseMoscowTime(row.until)}.\n\nПосле его окончания вы можете продлить участие за 500 ₽ в месяц. Оплата оформляется отдельно в боте.`,keyboard:[[{text:'Продление за 500 ₽/мес',callback_data:'eg:renew'}]]}
          let sent=false;try{sent=await send(row,'ending',notice)===true}catch{/* persistent retry */}
          if(sent)patch(row.id,{reminderDone:true,reminderAt:now()})
        }
        if ((now()>=row.until || row.revokedAt) && !row.accessClosedAt && !otherAccess(row)) {
          if (await pendingPayment(current)) continue
          const member=await membership(row.telegramId)
          current=grant(row)
          if (!current || (!row.revokedAt && now()<row.until) || otherAccess(row) || await pendingPayment(current)) continue
          if (member==='admin') { if(!row.adminProtectedAt)patch(row.id,{adminProtectedAt:now()});continue }
          if (!['in','out'].includes(member)) continue
          if (member==='in') {
            patch(row.id,{unbanPending:true})
            if (!await remove(row.telegramId)) continue
          }
          if (row.unbanPending || member==='in') { if(!await releaseBan(row.telegramId))continue }
          if (otherAccess(row) || await pendingPayment(current)) { patch(row.id,{unbanPending:false});continue }
          patchJoin(current.token,{inChat:false});patch(row.id,{accessClosedAt:now(),unbanPending:false})
        }
        if (row.unbanPending && await releaseBan(row.telegramId)) patch(row.id,{unbanPending:false})
      } catch { console.error('[event-community-gifts] participant_processing_failed',snapshot.id) } }
    } finally { running=false }
  }
  function report(page=0) {
    const all=list().sort((a,b)=>b.activatedAt-a.activatedAt),rows=all.slice(page*8,page*8+8)
    const lines=['Подарок покупателям Legal Night Jazz 2','Код: JAZZ2MONTHS',`Активировали: ${all.length} · Вступили: ${all.filter(r=>r.joinedAt||grant(r)?.joinedAt).length} · Уже были в чате: ${all.filter(r=>r.alreadyInChat&&!r.joinedAt).length} · Продлили за 500 ₽: ${all.filter(r=>r.convertedAt).length}`,'',...rows.map(row=>`${row.name} ${row.username}\n${preciseMoscowTime(row.activatedAt)} → ${preciseMoscowTime(row.until)}${row.convertedAt?' · продлил(а)':row.revokedAt?' · билет отменён':''}`)]
    const nav=[];if(page>0)nav.push({text:'Назад',callback_data:`eg:admin:${page-1}`});if((page+1)*8<all.length)nav.push({text:'Далее',callback_data:`eg:admin:${page+1}`})
    return{text:lines.join('\n\n'),keyboard:[...(nav.length?[nav]:[]),[{text:'Сообщество',callback_data:'a:sec:community'}]]}
  }
  return {activate,screen,checkout,process,report,confirmPayment,ofUser,list,campaign}
}
