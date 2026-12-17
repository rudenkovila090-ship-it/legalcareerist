import {accessUntil,hasAccess,paidUntil,preciseMoscowTime} from './subscriptionAccess.js'
import {planAmount} from './adminCabinet.js'

const PAGE_SIZE=8
const FILTERS=new Set(['all','paid','grace','ended','left','review'])
const RUB=value=>`${Math.round(value).toLocaleString('ru-RU')} ₽`
const validDate=value=>Number.isFinite(Number(value))&&Number(value)>0&&Number(value)<8.64e15
const when=value=>validDate(value)?preciseMoscowTime(Number(value)):'неизвестно'
const short=value=>validDate(value)?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(Number(value))):'—'
const latest=(rows,field)=>Math.max(0,...rows.map(row=>Number(row[field])||0))||null
const earliest=(rows,field)=>{const dates=rows.map(row=>Number(row[field])).filter(n=>Number.isFinite(n)&&n>0);return dates.length?Math.min(...dates):null}
const label=row=>[row.name&&row.name!=='—'?row.name:null,row.telegram||null,row.tgUserId?`ID ${row.tgUserId}`:null].filter(Boolean)[0]||row.phone||row.email||'Без имени'
const groupKey=row=>row.tgUserId?`tg:${row.tgUserId}`:row.prodamusProfileId?`provider:${row.prodamusProfileId}`:`card:${row.token}`

export function residentRegistryEntries(cards,tariffs,now=Date.now()) {
  const groups=new Map()
  for(const card of cards){
    if(!card.paid&&!card.lifetime&&!card.ownerAccess?.active&&!card.joinedAt&&!card.inChat)continue
    const key=groupKey(card)
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(card)
  }
  return [...groups].map(([key,rows])=>{
    const sorted=[...rows].sort((a,b)=>(Number(b.lastPaidAt)||Number(b.firstPaidAt)||Number(b.createdAt)||0)-(Number(a.lastPaidAt)||Number(a.firstPaidAt)||Number(a.createdAt)||0))
    const current=sorted.filter(row=>row.paid&&hasAccess(row,now)&&paidUntil(row)>now).sort((a,b)=>(paidUntil(b)||0)-(paidUntil(a)||0))[0]
    const grace=sorted.filter(row=>row.paid&&hasAccess(row,now)&&paidUntil(row)<=now)[0]
    const future=sorted.filter(row=>row.paid&&row.tariffChange?.startsAt>now).sort((a,b)=>a.tariffChange.startsAt-b.tariffChange.startsAt)[0]
    const special=sorted.find(row=>row.lifetime||row.ownerAccess?.active&&hasAccess(row,now))
    const primary=current||grace||special||future||sorted[0]
    const payments=[...new Map(rows.flatMap(row=>(row.payments||[]).filter(p=>Number(p.amount)>0).map(p=>[p.orderKey||`${p.at}:${p.amount}:${p.subscriptionId||''}`,{...p}]))).values()].sort((a,b)=>(Number(b.at)||0)-(Number(a.at)||0))
    const verified=payments.filter(p=>!p.estimated)
    const membership=rows.some(row=>row.inChat===true)?'в чате':rows.some(row=>row.inChat===false)?'вне чата':'не подтверждено'
    const status=current?'paid':grace?'grace':special?'special':future?'future':primary.paid?'ended':'review'
    const amount=primary.paid&&!primary.lifetime?planAmount(primary,tariffs)||null:null
    const due=primary.status==='active'&&!primary.oneTime&&!primary.lifetime&&!primary.cancellation?.confirmed?paidUntil(primary):null
    const leftAt=latest(rows,'leftAt'),closedAt=latest(rows,'accessClosedAt'),cancelledAt=latest(rows,'cancelledAt')
    const needsReview=!primary.tgUserId||primary.paid&&!paidUntil(primary)||primary.paid&&!verified.length||status==='ended'&&membership==='в чате'
    return {key,token:primary.token,cards:rows,primary,name:label(primary),telegram:sorted.map(row=>row.telegram).find(Boolean)||null,phone:sorted.map(row=>row.phone).find(Boolean)||null,email:sorted.map(row=>row.email).find(Boolean)||null,tgUserId:primary.tgUserId||null,status,membership,amount,due,paidThrough:primary.paid?paidUntil(primary):null,accessThrough:primary.paid?accessUntil(primary):null,futureStart:future?.tariffChange?.startsAt||null,futureTariff:future?tariffs[future.tariffId]?.period||future.tariffId:null,tariff:tariffs[primary.tariffId]?.period||primary.payments?.at(-1)?.subscriptionName||null,joinedAt:earliest(rows,'joinedAt'),leftAt,leftCause:rows.find(row=>Number(row.leftAt)===leftAt)?.leftCause||null,closedAt,cancelledAt,verifiedCount:verified.length,estimatedCount:payments.length-verified.length,verifiedTotal:verified.reduce((sum,p)=>sum+Number(p.amount),0),payments,needsReview}
  }).sort((a,b)=>Number(Boolean(b.status==='paid'))-Number(Boolean(a.status==='paid'))||Number(Boolean(b.status==='grace'))-Number(Boolean(a.status==='grace'))||(b.paidThrough||b.closedAt||b.leftAt||0)-(a.paidThrough||a.closedAt||a.leftAt||0)||a.name.localeCompare(b.name,'ru'))
}

const title={all:'Все учтённые',paid:'Оплаченный доступ',grace:'Дополнительное время',ended:'Срок закончился',left:'Вышли из чата',review:'Нужна проверка'}
const matches=(entry,filter)=>filter==='all'||filter==='paid'&&entry.status==='paid'||filter==='grace'&&entry.status==='grace'||filter==='ended'&&entry.status==='ended'||filter==='left'&&entry.membership==='вне чата'&&Boolean(entry.leftAt||entry.joinedAt&&entry.closedAt)||filter==='review'&&entry.needsReview
const statusText={paid:'оплачено',grace:'ожидаем оплату',special:'особый доступ',future:'следующий срок оплачен',ended:'срок закончился',review:'проверка'}

export function residentRegistryScreen(entries,{filter='all',page=0,now=Date.now()}={}) {
  if(!FILTERS.has(filter))filter='all'
  const shown=entries.filter(entry=>matches(entry,filter)),pages=Math.max(1,Math.ceil(shown.length/PAGE_SIZE)),current=Math.min(Math.max(0,Number(page)||0),pages-1),rows=shown.slice(current*PAGE_SIZE,(current+1)*PAGE_SIZE)
  const count=kind=>entries.filter(entry=>matches(entry,kind)).length
  const lines=['📋 Реестр резидентов',`Обновлено: ${when(now)}`,'',`Учтённых профилей: ${entries.length}. Оплаченный доступ: ${count('paid')}. Дополнительное время: ${count('grace')}. Срок закончился: ${count('ended')}. Вышли из чата: ${count('left')}. Нужна проверка: ${count('review')}.`,`Особый доступ: ${entries.filter(entry=>entry.status==='special').length}. Без Telegram ID: ${entries.filter(entry=>!entry.tgUserId).length}.`,'',`${title[filter]} · ${shown.length} · страница ${current+1}/${pages}`]
  if(!rows.length)lines.push('Записей нет.')
  for(const [index,entry] of rows.entries())lines.push('',`${current*PAGE_SIZE+index+1}. ${entry.name} · ${statusText[entry.status]}`,`   ${entry.tariff||'тариф неизвестен'} · ${entry.amount?RUB(entry.amount):'сумма не подтверждена'} · оплачено до ${short(entry.paidThrough)}`,`   Чат: ${entry.membership}${entry.leftAt?`; выход ${short(entry.leftAt)}`:''}${entry.due?`; следующее списание ${short(entry.due)}`:''}`)
  lines.push('','Новые платежи сверяются по полученным подтверждениям Prodamus. Участие в чате показано по последним событиям Telegram. Бот не может получить полный список чата. Профили без Telegram ID могут относиться к одному человеку.')
  const keyboard=rows.map(entry=>[{text:`${entry.name.slice(0,38)} · ${entry.amount?RUB(entry.amount):'—'}`,callback_data:`a:regcard:${entry.token}`}])
  keyboard.push([{text:`Все ${count('all')}`,callback_data:'a:registry:all:0'},{text:`Оплачено ${count('paid')}`,callback_data:'a:registry:paid:0'}],[{text:`Ждём ${count('grace')}`,callback_data:'a:registry:grace:0'},{text:`Истекли ${count('ended')}`,callback_data:'a:registry:ended:0'}],[{text:`Ушли ${count('left')}`,callback_data:'a:registry:left:0'},{text:`Проверка ${count('review')}`,callback_data:'a:registry:review:0'}])
  if(pages>1)keyboard.push([{text:'◀️',callback_data:`a:registry:${filter}:${Math.max(0,current-1)}`},{text:'Обновить',callback_data:`a:registry:${filter}:${current}`},{text:'▶️',callback_data:`a:registry:${filter}:${Math.min(pages-1,current+1)}`}])
  else keyboard.push([{text:'🔄 Обновить',callback_data:`a:registry:${filter}:${current}`}])
  keyboard.push([{text:'🧮 Сверка с чатом',callback_data:'a:x:chataud'}],[{text:'⬅️ Сообщество',callback_data:'a:sec:community'}])
  return{text:lines.join('\n'),keyboard}
}

export function residentRegistryCard(entries,token) {
  const entry=entries.find(row=>row.cards.some(card=>card.token===token))
  if(!entry)return{text:'Карточка не найдена. Обнови реестр.',keyboard:[[{text:'Реестр',callback_data:'a:registry:all:0'}]]}
  const lines=[`👤 ${entry.name}`,`Статус: ${statusText[entry.status]}. Чат: ${entry.membership}.`,entry.telegram?`Telegram: ${entry.telegram}`:null,entry.tgUserId?`Telegram ID: ${entry.tgUserId}`:'Telegram ID не привязан',entry.phone?`Телефон: ${entry.phone}`:null,entry.email?`Почта: ${entry.email}`:null,'',`Тариф: ${entry.tariff||'неизвестен'}. Сумма за период: ${entry.amount?RUB(entry.amount):'не подтверждена'}.`,`Оплачено до: ${when(entry.paidThrough)}`,entry.due?`Следующее автосписание: ${when(entry.due)}`:'Следующее автосписание: не подтверждено или отключено',entry.futureStart?`Следующий оплаченный тариф: ${entry.futureTariff}, начало ${when(entry.futureStart)}`:null,entry.status==='grace'?`Дополнительный доступ до: ${when(entry.accessThrough)}`:null,'',`Вступил(а): ${when(entry.joinedAt)}`,`Вышел(ла) из чата: ${when(entry.leftAt)}${entry.leftAt?entry.leftCause==='self'?' · самостоятельно':entry.leftCause==='removed'?' · исключён(а)':' · способ не указан':''}`,`Доступ закрыт: ${when(entry.closedAt)}`,`Автопродление отменено: ${when(entry.cancelledAt)}`,'',`Учтённых оплат: ${entry.verifiedCount}. Всего учтено: ${RUB(entry.verifiedTotal)}. Приблизительных записей: ${entry.estimatedCount}.`]
  if(entry.payments.length)lines.push('Последние платежи:',...entry.payments.slice(0,5).map(payment=>`• ${when(payment.at)} · ${RUB(payment.amount)}${payment.estimated?' · приблизительно':''}`))
  if(entry.cards.length>1)lines.push(`Карточек учёта у этого Telegram ID: ${entry.cards.length}. Платежи и сроки показаны вместе.`)
  if(entry.needsReview)lines.push('⚠️ Требуется проверка данных об оплате или участии в чате.')
  return{text:lines.filter(line=>line!==null).join('\n'),keyboard:[[{text:'⬅️ Реестр',callback_data:'a:registry:all:0'},{text:'🔄 Обновить',callback_data:`a:regcard:${entry.token}`}]]}
}
