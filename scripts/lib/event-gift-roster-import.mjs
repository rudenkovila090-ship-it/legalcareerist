// Organizer data is encrypted in the release and decrypted only during the requested private import.
import crypto from 'node:crypto'
const code=value=>String(value||'').trim().replace(/^@/,'').toLowerCase()
const identity=value=>String(value||'').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim()
export function decryptRoster(packet,key){
  if(!/^[a-f0-9]{64}$/.test(String(key||'')))throw Error('ROSTER_KEY_INVALID')
  try{
    if(packet.version!==1)throw Error()
    const decipher=crypto.createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),Buffer.from(packet.iv,'base64'))
    decipher.setAAD(Buffer.from('legalcareerist-event-roster-v1'));decipher.setAuthTag(Buffer.from(packet.tag,'base64'))
    const json=Buffer.concat([decipher.update(Buffer.from(packet.data,'base64')),decipher.final()]).toString('utf8')
    return JSON.parse(json)
  }catch{throw Error('ROSTER_DECRYPTION_FAILED')}
}
export function prepareRosterImport(input,current,tickets,at=Date.now()){
  if(input?.version!==1||input.campaignId!=='legal-night-jazz-2-20261209'||input.eventSlug!=='dzhazovyy-vecher-dlya-yuristov-2'||
    input.approvalSource!=='owner_screenshots_20261209'||!Array.isArray(input.rows)||!input.rows.length)throw Error('ROSTER_INPUT_INVALID')
  const ids=new Set(),aliases=new Set(),rows={...current},nameCounts=new Map(),ticketNameCounts=new Map()
  for(const row of input.rows)nameCounts.set(identity(row.name),(nameCounts.get(identity(row.name))||0)+1)
  for(const row of tickets.filter(t=>t.kind==='registration'&&t.eventSlug===input.eventSlug))ticketNameCounts.set(identity(row.name),(ticketNameCounts.get(identity(row.name))||0)+1)
  for(const entry of input.rows){
    if(!/^jazz2-sheet-\d+$/.test(entry.id)||ids.has(entry.id)||typeof entry.name!=='string'||!entry.name.trim()||!Array.isArray(entry.usernames)||!Array.isArray(entry.sourceRows))throw Error('ROSTER_INPUT_INVALID')
    ids.add(entry.id)
    const usernames=entry.usernames.map(code)
    for(const nick of usernames){if(!/^[a-z0-9_]{5,32}$/.test(nick)||aliases.has(nick))throw Error('ROSTER_USERNAME_CONFLICT');aliases.add(nick)}
    const old=current[entry.id]
    if(old&&(old.campaignId!==input.campaignId||old.name!==entry.name||!Array.isArray(old.usernames)||JSON.stringify(old.usernames)!==JSON.stringify(usernames)))throw Error('ROSTER_EXISTING_ENTRY_CONFLICT')
    // Mapping is only evidence linking: never update registration payment status, amount or Telegram binding.
    const matches=tickets.filter(t=>t.kind==='registration'&&t.eventSlug===input.eventSlug&&
      (nameCounts.get(identity(entry.name))===1&&ticketNameCounts.get(identity(entry.name))===1&&identity(t.name)===identity(entry.name)&&entry.name.trim().split(/\s+/).length>=3||usernames.includes(code(t.telegram))))
    const linked=[...new Set([...(old?.linkedTicketTokens||[]),...matches.map(t=>t.token)])]
    rows[entry.id]=old?{...old,linkedTicketTokens:linked}:{id:entry.id,version:1,campaignId:input.campaignId,eventSlug:input.eventSlug,
      approvalSource:input.approvalSource,approved:true,approvedAt:at,name:entry.name,usernames,sourceRows:entry.sourceRows,
      claimToken:crypto.randomBytes(12).toString('hex'),linkedTicketTokens:linked}
  }
  for(const [id,row]of Object.entries(current))if(!ids.has(id)&&(row.usernames||[]).some(nick=>aliases.has(code(nick))))throw Error('ROSTER_USERNAME_CONFLICT')
  return rows
}
export function formatPrivateRosterInvitations(rows,botUsername){
  return ['СПИСОК ОРГАНИЗАТОРА И ПЕРСОНАЛЬНЫЕ ПРИГЛАШЕНИЯ',
    'Каждую персональную ссылку передайте только указанному участнику. Два месяца начнутся при активации, не при импорте.',
    ...Object.values(rows).filter(row=>row.campaignId==='legal-night-jazz-2-20261209').map((row,i)=>
      `${i+1}. ${row.name} | строки ${row.sourceRows.join(', ')} | ${row.approved!==true?'допуск выключен':row.telegramId?'Telegram уже закреплён':row.usernames.length?'общий код по @'+row.usernames.join(', @'):'нужна персональная ссылка'}\nhttps://t.me/${botUsername}?start=guest_${row.claimToken}`)].join('\n\n')
}
