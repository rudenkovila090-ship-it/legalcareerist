// Targeted owner-authorized outreach. Never cancels contracts, creates charges or assumes a price.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {runtimeSettings} from './lib/bot-runtime-settings.mjs'

process.umask(0o077)
const targets=[['Рената','renrenrenaa'],['Екатерина','kkkaterinkaa'],['Ксения','xxeniyamik'],['Мария','vmashik']]
const norm=s=>String(s||'').trim().replace(/^https?:\/\/(?:www\.)?t\.me\//i,'').replace(/^@/,'').split(/[/?#]/)[0].toLowerCase()
const numeric=s=>/^\d{5,16}$/.test(String(s||''))
const read=(file,optional=false)=>{try{const d=JSON.parse(fs.readFileSync(file,'utf8'));if(!d||typeof d!=='object'||Array.isArray(d))throw Error();return d}catch(e){if(optional&&e.code==='ENOENT')return{};throw Error('DATA_UNAVAILABLE')}}
const write=(file,value,owner)=>{const tmp=file+'.outreach-'+crypto.randomBytes(6).toString('hex');try{const fd=fs.openSync(tmp,'wx',0o600);try{fs.writeFileSync(fd,JSON.stringify(value,null,2));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.chownSync(tmp,owner.uid,owner.gid);fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}}
let lock
try{
  const mode=process.argv.slice(2)
  if(mode.length!==5||mode[0]!=='--send'||mode.slice(1).some(p=>!/^7\d{10}$/.test(p)))throw Error('EXPLICIT_SEND_AND_FOUR_PHONES_REQUIRED')
  const apps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000,maxBuffer:16*1048576})).filter(a=>a.name==='legalcareerist-api')
  if(apps.length!==1||apps[0].pm2_env?.status!=='online')throw Error('ONLINE_API_REQUIRED')
  const config=runtimeSettings(apps[0].pm2_env,{}),token=config.value('TELEGRAM_BOT_TOKEN'),admin=String(config.value('TELEGRAM_ADMIN_CHAT_ID')||'')
  if(config.errors.length||!token||!admin)throw Error('BOT_CONFIG_REQUIRED')
  const data=fs.realpathSync(path.join(config.runtime,'data')),owner=fs.statSync(data)
  lock=path.join(data,'.renewal-four-20261214.lock');fs.mkdirSync(lock)
  const users=Object.entries(read(path.join(data,'bot-users.json'),true)).map(([id,v])=>({id,...v}))
  const cards=Object.values(read(path.join(data,'pending-joins.json')))
  const {hasAccess,paidUntil,accessUntil}=await import(pathToFileURL(path.join(config.runtime,'lib/subscriptionAccess.js')))
  const date=value=>Number(value)>0?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(Number(value))):null
  const journal=path.join(data,'renewal-four-outreach-20261214.json')
  if(fs.existsSync(journal)&&(!fs.lstatSync(journal).isFile()||fs.lstatSync(journal).isSymbolicLink()))throw Error('JOURNAL_INVALID')
  let log=read(journal,true)
  const call=async(method,body)=>{
    const response=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)})
    const json=await response.json();return{ok:response.ok&&json.ok===true,result:json.result,errorCode:json.error_code||null}
  }
  const result=[]
  for(const [index,[name,nick]]of targets.entries()){
    const phone=mode[index+1],samePhone=value=>{const p=String(value||'').replace(/\D/g,'').replace(/^8(?=\d{10}$)/,'7');return p===phone}
    const candidates=new Set([...users.filter(u=>norm(u.username)===nick||samePhone(u.phone)).map(u=>String(u.id)),...cards.filter(c=>norm(c.telegram)===nick||norm(c.username)===nick||samePhone(c.phone)).map(c=>String(c.tgUserId||''))].filter(numeric))
    if(candidates.size!==1){result.push({name,nick:'@'+nick,status:candidates.size?'ambiguous_identity':'telegram_id_missing'});continue}
    const id=[...candidates][0]
    if(id===admin){result.push({name,nick:'@'+nick,status:'administrator_protected'});continue}
    let chat
    try{chat=await call('getChat',{chat_id:Number(id)})}catch{result.push({name,nick:'@'+nick,status:'identity_check_unavailable'});continue}
    if(!chat.ok||String(chat.result?.id)!==id||norm(chat.result?.username)!==nick||chat.result?.type!=='private'){result.push({name,nick:'@'+nick,status:'username_not_confirmed'});continue}
    const key=crypto.createHash('sha256').update('renewal-four-20261214:'+id).digest('hex')
    const owned=cards.filter(c=>String(c.tgUserId||'')===id)
    const subscription=owned.map(c=>({active:hasAccess(c),paid:Boolean(c.paid),lifetime:Boolean(c.lifetime),ownerAccess:Boolean(c.ownerAccess?.active),paidUntil:date(paidUntil(c)),accessUntil:date(accessUntil(c)),inChatRecorded:c.inChat??null,checkedAt:date(c.inChatCheckedAt),
      failureNoticeBot:c.chargeFailureDelivery?.botDone??null,failureNoticeMail:c.chargeFailureDelivery?.mailDone??null,closureNoticeBot:c.accessClosureNotice?.botDone??null,previousRecovery:c.recovery?.delivery?.state||null}))
    let membership='not_checked'
    if(config.chat)try{const m=await call('getChatMember',{chat_id:config.chat,user_id:Number(id)});membership=m.ok?String(m.result?.status||'unknown'):'unavailable'}catch{membership='unavailable'}
    if(log[key]){result.push({name,nick:'@'+nick,status:log[key].state==='sent'?'already_sent':'previous_attempt_'+log[key].state,membership,subscription});continue}
    log[key]={state:'sending',telegramId:id,username:nick,attemptedAt:Date.now()};write(journal,log,owner)
    let response
    try{
      response=await call('sendMessage',{chat_id:Number(id),text:`${name}, здравствуйте! Если вы хотите продлить или восстановить участие в сообществе «Карьерный юрист», мы поможем уточнить ваши прежние условия и получить ссылку для оплаты.\n\nЕсли подписка уже оплачена или у вас есть действующий доступ, напишите нам — проверим данные.`,reply_markup:{inline_keyboard:[[{text:'Продлить подписку — написать в поддержку',callback_data:'u:support'}]]}})
      log=read(journal);log[key]={...log[key],state:response.ok&&response.result?.message_id?'sent':'rejected',finishedAt:Date.now(),...(response.ok&&response.result?.message_id?{messageId:response.result.message_id}:{errorCode:response.errorCode})};write(journal,log,owner)
      result.push({name,nick:'@'+nick,status:log[key].state,membership,subscription})
    }catch{
      // Telegram may have accepted the message despite a timeout; never retry an ambiguous send.
      log=read(journal);log[key]={...log[key],state:'delivery_unknown',finishedAt:Date.now()};write(journal,log,owner)
      result.push({name,nick:'@'+nick,status:'delivery_unknown',membership,subscription})
    }
  }
  console.log('RENEWAL_OUTREACH_RESULT '+JSON.stringify({results:result,notes:'sent = Telegram API подтвердил отправку; это не подтверждение прочтения. Ссылки на оплату и договоры не создавались.'}))
  if(result.some(r=>!['sent','already_sent'].includes(r.status)))process.exitCode=1
}catch(error){console.error('RENEWAL_OUTREACH_FAILED '+(/^[A-Z_]+$/.test(error.message)?error.message:'DATA_OR_COMMAND_UNAVAILABLE'));process.exitCode=1}
finally{if(lock)fs.rmSync(lock,{recursive:true,force:true})}
