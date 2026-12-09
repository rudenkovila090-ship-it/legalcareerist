import { createJsonStore } from './jsonStore.js'
import { EVENT_GIFT_CAMPAIGN } from './eventGiftPolicy.js'

export const rosterUsername=value=>String(value||'').trim().replace(/^https?:\/\/(?:www\.)?t\.me\//i,'').replace(/^@/,'').split(/[/?#]/)[0].toLowerCase()
export const rosterStartToken=value=>String(value||'').match(/^guest_([a-f0-9]{24})$/)?.[1]||null
export function approvedRosterEntry(row){
  return Boolean(row?.version===1&&row.campaignId===EVENT_GIFT_CAMPAIGN.id&&row.eventSlug===EVENT_GIFT_CAMPAIGN.eventSlug&&
    row.approvalSource==='owner_screenshots_20261209'&&row.approved===true&&Number.isFinite(row.approvedAt)&&
    /^[a-f0-9]{24}$/.test(String(row.claimToken||''))&&row.id&&row.name)
}
export function decorateRosterTickets(tickets,rows){
  return tickets.map(ticket=>{
    const matches=rows.filter(row=>approvedRosterEntry(row)&&(row.linkedTicketTokens||[]).includes(ticket.token))
    return matches.length===1?{...ticket,beneficiaryId:matches[0].id,beneficiaryTokens:[matches[0].claimToken,...matches[0].linkedTicketTokens]}:ticket
  })
}
export function createEventGiftRoster({store=createJsonStore('community-event-attendees.json'),redemptions=()=>[],now=Date.now}={}){
  const list=()=>store.all()
  function claim(user,privateToken){
    const id=String(user.id||'')
    if(!/^\d{5,16}$/.test(id)||!user.consentAt)return{error:'consent_required'}
    const all=list(),name=rosterUsername(user.username)
    let matches=privateToken?all.filter(row=>row.claimToken===privateToken):all.filter(row=>String(row.telegramId||'')===id)
    if(!privateToken&&!matches.length&&name)matches=all.filter(row=>(row.usernames||[]).map(rosterUsername).includes(name))
    if(!matches.length)return privateToken?{error:'unknown_roster_link'}:{matched:false}
    if(matches.length!==1)return{error:'ambiguous_roster_identity'}
    const row=matches[0]
    if(!approvedRosterEntry(row))return{error:'roster_not_approved'}
    if(row.telegramId&&String(row.telegramId)!==id)return{error:'roster_already_bound'}
    const sibling=[row.claimToken,...row.linkedTicketTokens||[]]
    const used=redemptions().find(r=>r.campaignId===row.campaignId&&(r.beneficiaryId===row.id||sibling.includes(r.ticketToken)))
    if(used&&used.telegramId!==id)return{error:'roster_already_used'}
    if(!row.telegramId){
      const data=store.load(),key=Object.keys(data).find(key=>data[key].id===row.id)
      if(!key)throw Error('roster_entry_disappeared')
      data[key]={...data[key],telegramId:id,boundAt:now(),bindingSource:privateToken?'private_invitation':'owner_approved_username'}
      store.save(data)
    }
    return{matched:true,id:row.id}
  }
  function sources(tickets){
    const rows=list(),paid=decorateRosterTickets(tickets,rows)
    return[...paid,...rows.map(row=>({token:row.claimToken,number:'roster:'+row.id,kind:'owner_approved_attendee',eventSlug:row.eventSlug,name:row.name,
      telegram:(row.usernames||[])[0]?'@'+row.usernames[0]:'',tgUserId:row.telegramId||null,status:approvedRosterEntry(row)?'approved':'revoked',
      rosterApproval:row,beneficiaryId:row.id,beneficiaryTokens:[row.claimToken,...row.linkedTicketTokens||[]]}))]
  }
  function enablePending(ids){
    if(!Array.isArray(ids)||!ids.length||ids.length>100||new Set(ids).size!==ids.length)throw Error('invalid_roster_selection')
    const data=store.load()
    for(const id of ids)if(!data[id]||data[id].campaignId!==EVENT_GIFT_CAMPAIGN.id||data[id].approvalSource!=='owner_screenshots_20261209')throw Error('unrecognized_roster_selection')
    let changed=false
    for(const id of ids)if(data[id].installPending===true){data[id]={...data[id],approved:true};delete data[id].installPending;changed=true}
    if(changed)store.save(data)
    return{approved:ids.filter(id=>approvedRosterEntry(data[id])).length}
  }
  function report(page,botUsername){
    const rows=list().filter(row=>row.campaignId===EVENT_GIFT_CAMPAIGN.id),slice=rows.slice(page*5,page*5+5)
    const text=['Список организатора: '+rows.length,'Персональные ссылки передавайте только указанному участнику. Не активируйте чужую ссылку на своём аккаунте.',
      ...slice.map(row=>`${row.name} · строка ${(row.sourceRows||[]).join(', ')}\n${!approvedRosterEntry(row)?'Допуск выключен':row.telegramId?'Telegram закреплён':row.usernames.length?'Общий код по @'+row.usernames.join(', @'):'Нужна персональная ссылка'}\nhttps://t.me/${botUsername}?start=guest_${row.claimToken}`)].join('\n\n')
    const nav=[];if(page>0)nav.push({text:'Назад',callback_data:'eg:roster:'+(page-1)});if((page+1)*5<rows.length)nav.push({text:'Далее',callback_data:'eg:roster:'+(page+1)})
    return{text,keyboard:[...(nav.length?[nav]:[]),[{text:'Активации подарка',callback_data:'eg:admin:0'}]]}
  }
  return{list,claim,sources,enablePending,report}
}
