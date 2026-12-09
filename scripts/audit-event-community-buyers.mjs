// Read-only owner report. No .env, secrets, ticket tokens, payment links or outbound calls.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// oxlint-disable-next-line no-control-regex -- Remove terminal control sequences from registration names.
const clean=value=>String(value??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').trim()
const isId=value=>/^\d{5,16}$/.test(String(value??''))
const moscow=value=>Number.isFinite(value)?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'medium'}).format(new Date(value))+' (мск)':'дата не указана'
function readStore(root,name,required=false){
  const file=path.join(root,name)
  let value
  try{value=JSON.parse(fs.readFileSync(file,'utf8'))}catch(error){if(!required&&error.code==='ENOENT')return{};throw Error('STORE_UNAVAILABLE: '+name)}
  if(!value||Array.isArray(value)||typeof value!=='object'||Object.values(value).some(v=>!v||Array.isArray(v)||typeof v!=='object'))throw Error('INVALID_STORE: '+name)
  return value
}

export async function auditEventCommunityBuyers(runtime,now=Date.now()){
  const root=fs.realpathSync(runtime),data=fs.realpathSync(path.join(root,'data'))
  const policy=await import(pathToFileURL(path.join(root,'lib/eventGiftPolicy.js')))
  const {EVENT_GIFT_CAMPAIGN,paidEventTicket,eligibleEventTicket}=policy
  const terms=EVENT_GIFT_CAMPAIGN,campaigns=readStore(data,'community-event-campaigns.json'),campaign=campaigns[terms.id]
  const configured=Boolean(campaign?.active===true&&campaign.code===terms.code&&campaign.eventSlug===terms.eventSlug&&campaign.months===2&&campaign.renewalAmount===500&&String(campaign.renewalPlanId)==='2611880')
  const tickets=Object.entries(readStore(data,'event-leads.json',true)).map(([token,lead])=>({token,...lead}))
  const users=readStore(data,'bot-users.json'),redemptions=Object.values(readStore(data,'community-event-redemptions.json')).filter(r=>r.campaignId===terms.id)
  // Include the known old event address so an old paid record cannot silently disappear from this check.
  const relevant=tickets.filter(t=>t.kind==='registration'&&[terms.eventSlug,'yuridicheskaya-noch-dzhaza-2'].includes(t.eventSlug))
  const paidTickets=relevant.filter(t=>['paid','attended'].includes(t.status)).sort((a,b)=>Number(a.number)-Number(b.number))
  const organizer=Object.values(readStore(data,'community-event-attendees.json')).filter(row=>row.campaignId===terms.id)
  const covered=new Set(organizer.flatMap(row=>row.linkedTicketTokens||[]))
  const sources=organizer.map(row=>({token:row.claimToken,number:'таблица '+(row.sourceRows||[]).join(', '),kind:'owner_approved_attendee',eventSlug:row.eventSlug,name:row.name,
    telegram:(row.usernames||[]).map(nick=>'@'+nick).join(', '),tgUserId:row.telegramId,status:row.approved?'approved':'revoked',rosterApproval:row,
    beneficiaryId:row.id,beneficiaryTokens:[row.claimToken,...row.linkedTicketTokens||[]]}))
  const paid=[...sources,...paidTickets.filter(t=>!covered.has(t.token))]
  const duplicates=new Map()
  for(const t of paid)if(isId(t.tgUserId))duplicates.set(String(t.tgUserId),(duplicates.get(String(t.tgUserId))||0)+1)
  const rows=paid.map(ticket=>{
    const id=String(ticket.tgUserId||''),user=users[id],owner=ticket.kind==='owner_approved_attendee',allowed=owner?policy.giftEventSource?.(ticket,terms)===true:paidEventTicket(ticket,terms)
    const prior=redemptions.find(r=>id&&r.telegramId===id||owner&&(r.beneficiaryId===ticket.beneficiaryId||(ticket.beneficiaryTokens||[]).includes(r.ticketToken)))
    let state,detail
    if(!allowed){
      state='review'
      detail=owner?'Допуск из списка организатора сейчас неактивен':ticket.eventSlug!==terms.eventSlug?'Старый адрес мероприятия: бот сейчас не примет, нужна проверка':ticket.test||/^TEST[-_:]/i.test(String(ticket.paymentRef||''))?'Тестовая запись: подарок не выдаётся':'Сумма оплаты отсутствует или не положительна: нужна проверка'
    }else if(prior){
      state=prior.revokedAt?'review':'activated';detail=prior.revokedAt?'Подарок был отозван: нужна проверка':prior.until<=now?'Подарок уже использован; повторный код срок не продлит':'Подарок уже активирован до '+moscow(prior.until)
    }else if(!configured){state='code_unavailable';detail='Промокод выключен или условия кампании не совпадают'}
    else if(owner&&!isId(id)){state=ticket.rosterApproval.usernames?.length?'owner_username':'owner_invite';detail=ticket.rosterApproval.usernames?.length?'Допущен организатором: общий код с указанного Telegram-ника; обычные шаги бота сохраняются':'Допущен организатором: нужна персональная ссылка, сохранённая при импорте списка'}
    else if(!isId(id)){state='link_required';detail='Оплата подходит; нужно открыть свой билет в боте по ссылке из письма'}
    else{
      const selected=eligibleEventTicket(tickets,terms,id)
      const used=selected&&redemptions.find(r=>r.ticketToken===selected.token)
      if(used){state='review';detail='Билет уже использован для подарка другим Telegram: нужна проверка'}
      else if(!user?.consentAt||!user.gender||user.mailingConsent===undefined){state='onboarding';detail='Билет привязан; нужно завершить обычные шаги бота и согласия'}
      else{state='ready';detail='Готов к активации по коду'}
    }
    const amount=ticket.amount===null||ticket.amount===undefined||String(ticket.amount).trim()===''?null:Number(ticket.amount)
    return{number:clean(ticket.number)||'без номера',name:clean(ticket.name)||'ФИО не указано',telegram:clean(user?.username||ticket.telegram)||'ник не указан',amount:Number.isFinite(amount)?amount:null,status:owner?'Список организатора':ticket.status==='attended'?'Пришёл':'Оплатил',eligible:allowed,linked:isId(id),state,detail,duplicateTelegram:duplicates.get(id)>1}
  })
  const readyIds=new Set(paid.filter((_,i)=>rows[i].state==='ready').map(t=>String(t.tgUserId)))
  return{readOnly:true,at:now,eventTitle:terms.eventTitle,code:terms.code,codeEnabled:configured,registrations:relevant.length,unpaid:relevant.length-paidTickets.length,paid:paidTickets.length,organizerApproved:organizer.filter(r=>r.approved===true).length,listedPeople:rows.length,
    byUsername:rows.filter(r=>r.state==='owner_username').length,privateInvitation:rows.filter(r=>r.state==='owner_invite').length,
    eligible:rows.filter(r=>r.eligible).length,readyAccounts:readyIds.size,needLink:rows.filter(r=>r.state==='link_required').length,needOnboarding:rows.filter(r=>r.state==='onboarding').length,alreadyActivated:rows.filter(r=>r.state==='activated').length,needReview:rows.filter(r=>r.state==='review').length,rows}
}

export function formatEventCommunityBuyers(report){
  return[
    `${report.eventTitle} — покупатели и проверка доступа`,
    `Снимок: ${moscow(report.at)}`,
    `Код ${report.code}: ${report.codeEnabled?'включён':'недоступен'}`,
    report.organizerApproved?'Учитывается список организатора и отдельные оплаченные регистрации сайта. Допуск организатора не является записью банковского платежа.':'Список по статусам регистраций сайта «Оплатил»/«Пришёл». Банковская выписка отдельно не сверялась.',
    '',
    ...report.rows.map((r,i)=>`${i+1}. ${r.name} | регистрация №${r.number} | ${r.telegram} | ${r.amount===null?'сумма не указана':r.amount.toLocaleString('ru-RU')+' ₽'} | ${r.status}\n   ${r.detail}${r.duplicateTelegram?'\n   Внимание: несколько билетов на один Telegram. Подарок выдаётся один раз на аккаунт.':''}`),
    report.rows.length?'':'Оплаченных регистраций по этим адресам мероприятия не найдено.',
    '',
    `Оплаченных регистраций сайта: ${report.paid}; подходят по условиям допуска: ${report.eligible}.`,
    ...(report.organizerApproved?[`Одобрено организатором: ${report.organizerApproved}; в общем списке без повторения одной и той же регистрации: ${report.listedPeople}.`,`По утверждённому Telegram-нику: ${report.byUsername}; по персональной ссылке: ${report.privateInvitation}. Совпадения ФИО не объединяются.`]:[]),
    `Готовых аккаунтов: ${report.readyAccounts}; нужно привязать билет: ${report.needLink}; завершить шаги бота: ${report.needOnboarding}; подарок уже выдавался: ${report.alreadyActivated}; требуют проверки: ${report.needReview}.`,
    `Заявок сайта без статуса оплаты: ${report.unpaid}. ${report.organizerApproved?'Одобренные организатором участники допущены независимо от этого статуса.':'Они не включены в список покупателей.'}`,
    'Данные, статусы оплаты и сроки доступа не изменялись.',
  ].join('\n')
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2)
    if(args.length&&!(args.length===2&&args[0]==='--runtime'))throw Error('INVALID_ARGUMENTS')
    let runtime=args[1]
    if(!runtime){
      const apps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000,maxBuffer:16*1048576})).filter(p=>p.name==='legalcareerist-api')
      if(apps.length!==1||!apps[0].pm2_env?.pm_exec_path)throw Error('UNIQUE_API_REQUIRED')
      runtime=path.dirname(apps[0].pm2_env.pm_exec_path)
    }
    console.log(formatEventCommunityBuyers(await auditEventCommunityBuyers(runtime)))
  }catch(error){console.error('EVENT_BUYERS_AUDIT_FAILED: '+(/^[A-Z_]+(?:: [\w.-]+)?$/.test(error.message)?error.message:'STORAGE_OR_RUNTIME_UNAVAILABLE'));process.exitCode=1}
}
