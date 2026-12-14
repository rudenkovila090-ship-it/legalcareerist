// Issue one private bearer invitation without creating a payment or touching existing subscriptions.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseEnv } from 'node:util'
process.umask(0o077)
const args=process.argv.slice(2),opts=new Map()
for(let i=0;i<args.length;i+=2){if(!['--backup-root','--request-id'].includes(args[i])||!args[i+1]||opts.has(args[i]))throw Error('INVALID_ARGUMENTS');opts.set(args[i],args[i+1])}
const requestId=opts.get('--request-id')||'94df9b7cb9b6e288e8f365d1'
if(!/^[a-f0-9]{24}$/.test(String(requestId||'')))throw Error('REQUEST_ID_REQUIRED')
const run=(cmd,a)=>execFileSync(cmd,a,{encoding:'utf8',timeout:30000,maxBuffer:16*1048576,stdio:['ignore','pipe','pipe']})
const ensure=(v,code)=>{if(!v)throw Error(code)}
const atomic=(file,bytes,mode,owner)=>{
  const tmp=file+'.ambassador-'+crypto.randomBytes(6).toString('hex')
  try{const fd=fs.openSync(tmp,'wx',mode);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    if(owner)fs.chownSync(tmp,owner.uid,owner.gid);fs.chmodSync(tmp,mode);fs.renameSync(tmp,file)
  }finally{fs.rmSync(tmp,{force:true})}
}
const oldHead="  const existing = getJoin(token)\n  if (existing?.tgUserId && String(existing.tgUserId) !== String(chatId)) {"
const newHead="  const existing = getJoin(token)\n  if(existing?.ambassadorInvite?.version===1 && String(chatId)===String(ADMIN_CHAT_ID) && !existing.tgUserId){\n    await sendTelegramMessage(chatId,'Это одноразовое приглашение амбассадора. Вы открыли предварительный просмотр: доступ не активирован и ссылка не привязана к вашему аккаунту. Передайте её получателю.')\n    return\n  }\n  if (existing?.tgUserId && String(existing.tgUserId) !== String(chatId)) {"
const oldTail="  if (join.paid) {\n    await sendInviteLink(chatId, getJoin(token))"
const newTail="  if (join.paid || (join.ambassadorInvite?.version===1 && join.ownerAccess?.active && hasAccess(join))) {\n    await sendInviteLink(chatId, getJoin(token))"
let app,backup,lock,stopped=false,written=false,installed=false,indexFile,previous,updated,owner,port,phase='preflight'
const health=async()=>{try{const r=await fetch(`http://127.0.0.1:${port}/api/health`,{signal:AbortSignal.timeout(2000)});return r.ok?await r.json():{}}catch{return{}}}
const waitHealthy=async()=>{for(let i=0;i<40;i++){const h=await health();if(h.ok&&h.eventGiftRoster===1)return h;await new Promise(resolve=>setTimeout(resolve,300))}throw Error('API_HEALTH_NOT_CONFIRMED')}
try{
  const processes=JSON.parse(run('pm2',['jlist'])),apps=processes.filter(p=>p.name==='legalcareerist-api')
  ensure(apps.length===1,'UNIQUE_API_REQUIRED');app=apps[0];const state=app.pm2_env
  ensure(state?.status==='online'&&state.exec_mode==='fork_mode'&&state.pm_exec_path&&fs.realpathSync(state.pm_exec_path)===state.pm_exec_path,'ONLINE_FORK_API_REQUIRED')
  indexFile=state.pm_exec_path;const runtime=path.dirname(indexFile)
  ensure(!processes.some(p=>p!==app&&p.pm2_env?.status==='online'&&p.pm2_env.pm_exec_path&&path.dirname(p.pm2_env.pm_exec_path)===runtime),'SHARED_RUNTIME_REQUIRES_REVIEW')
  const args=Array.isArray(state.node_args)?state.node_args:String(state.node_args||'').split(/\s+/),files=[]
  for(let i=0;i<args.length;i++)if(/^--env-file(?:-if-exists)?=/.test(args[i]))files.push(path.resolve(state.pm_cwd||runtime,args[i].slice(args[i].indexOf('=')+1)));else if(/^--env-file(?:-if-exists)?$/.test(args[i])&&args[i+1])files.push(path.resolve(state.pm_cwd||runtime,args[++i]))
  if(!files.length)files.push(path.join(runtime,'.env'))
  const env={};for(const file of files)Object.assign(env,parseEnv(fs.readFileSync(file,'utf8')))
  const value=name=>state[name]??state.env?.[name]??env[name]
  port=Number(value('PORT')||3001);ensure(Number.isInteger(port)&&port>=1024&&port<=65535,'INVALID_API_PORT')
  const bot=String(value('BOT_USERNAME')||'legalcareerist_bot').replace(/^@/,'')
  ensure(/^[a-z0-9_]{5,32}$/i.test(bot)&&value('COMMUNITY_INVITE_LINK')&&value('TELEGRAM_BOT_TOKEN')&&value('TELEGRAM_ADMIN_CHAT_ID'),'BOT_CONFIG_REQUIRED')
  const h=await health();ensure(h.ok&&h.eventGiftRoster===1,'EXPECTED_API_NOT_RUNNING')
  owner=fs.statSync(indexFile);previous=fs.readFileSync(indexFile,'utf8');updated=previous
  for(const [old,next]of [[oldHead,newHead],[oldTail,newTail]]){if(updated.split(next).length===2)continue;ensure(updated.split(old).length===2,'UNRECOGNIZED_API_HANDLER');updated=updated.replace(old,next)}
  const dataAlias=path.join(runtime,'data'),data=fs.realpathSync(dataAlias),identity=fs.statSync(data)
  const unchangedData=()=>{ensure(fs.realpathSync(dataAlias)===data,'DATA_DIRECTORY_CHANGED');const s=fs.statSync(data);ensure(s.dev===identity.dev&&s.ino===identity.ino,'DATA_DIRECTORY_CHANGED')}
  const joins=path.join(data,'pending-joins.json');ensure(fs.existsSync(joins)&&fs.lstatSync(joins).isFile()&&!fs.lstatSync(joins).isSymbolicLink(),'JOIN_STORE_REQUIRED')
  const base=path.resolve(opts.get('--backup-root')||'/root/legalcareerist-bot-backups');ensure(base!==runtime&&!base.startsWith(runtime+path.sep),'PRIVATE_BACKUP_REQUIRED')
  fs.mkdirSync(base,{recursive:true,mode:0o700});backup=fs.mkdtempSync(path.join(base,'ambassador-invite-20261214-'));fs.chmodSync(backup,0o700)
  const stage=path.join(backup,'index.mjs');fs.writeFileSync(stage,updated,{mode:0o600});run(process.execPath,['--check',stage])
  fs.writeFileSync(path.join(backup,'index.before.js'),previous,{mode:0o600})
  lock=path.join(runtime,'.ambassador-invite-install.lock');fs.mkdirSync(lock)
  phase='stop';stopped=true;run('pm2',['stop',app.name])
  ensure(fs.readFileSync(indexFile,'utf8')===previous,'CODE_CHANGED_DURING_INSTALL');unchangedData()
  const before=fs.readFileSync(joins,'utf8'),records=JSON.parse(before)
  ensure(records&&typeof records==='object'&&!Array.isArray(records)&&Object.values(records).every(v=>v&&typeof v==='object'&&!Array.isArray(v)),'JOIN_STORE_INVALID')
  const matches=Object.entries(records).filter(([,j])=>j.ambassadorInvite?.requestId===requestId)
  ensure(matches.length<=1,'DUPLICATE_INVITATION_REQUIRES_REVIEW')
  let token=matches[0]?.[0],card=matches[0]?.[1]
  if(card)ensure(card.ambassadorInvite.version===1&&card.paid===false&&card.ownerAccess?.source==='owner_access_rescue_20261110'&&card.ownerAccess.active===true&&card.ownerAccess.until===null,'INVITATION_CONFLICT')
  else{
    do{token=crypto.randomBytes(12).toString('hex')}while(records[token])
    const now=Date.now();card={name:'Амбассадор сообщества',phone:'',email:'',telegram:'',tgUserId:null,status:'active',createdAt:now,paid:false,payments:[],nextPaymentAt:null,
      ambassadorInvite:{version:1,requestId},ownerAccess:{source:'owner_access_rescue_20261110',active:true,kind:'ambassador',until:null,grantedAt:now}}
    records[token]=card
  }
  phase='write';if(updated!==previous){atomic(indexFile,updated,owner.mode&0o777,owner);written=true}
  if(!matches.length){ensure(fs.readFileSync(joins,'utf8')===before,'JOIN_STORE_CHANGED_DURING_INSTALL');atomic(joins,JSON.stringify(records,null,2),fs.statSync(joins).mode&0o777,fs.statSync(joins))}
  phase='restart';run('pm2',['restart',app.name]);await waitHealthy();unchangedData()
  ensure(fs.readFileSync(indexFile,'utf8')===updated,'CODE_CHANGED_DURING_INSTALL')
  const current=JSON.parse(fs.readFileSync(joins,'utf8'))[token]
  ensure(current?.ambassadorInvite?.requestId===requestId&&current.paid===false&&current.ownerAccess?.active===true,'INVITATION_NOT_CONFIRMED')
  installed=true;stopped=false
  if(current.tgUserId)console.log('AMBASSADOR_INVITE_ALREADY_USED: приглашение уже привязано к одному Telegram-аккаунту.')
  else console.log(`AMBASSADOR_INVITE_READY: https://t.me/${bot}?start=access_${token}`)
  console.log('Бессрочно, без оплаты; одно приглашение закрепляется за первым получателем. Повторный запуск этой команды не создаёт новое приглашение.')
}catch(error){
  let recovered=null
  if(stopped&&app)try{run('pm2',['stop',app.name]);if(written&&fs.readFileSync(indexFile,'utf8')===updated)atomic(indexFile,previous,owner.mode&0o777,owner);run('pm2',['restart',app.name]);await waitHealthy();recovered=true}catch{recovered=false}
  console.error('AMBASSADOR_INVITE_NOT_READY '+JSON.stringify({phase,reason:/^[A-Z_]+$/.test(error.message)?error.message:'CHECK_OR_COMMAND_FAILED',priorServiceRecovered:recovered,codeBackup:backup||null,installed}))
  process.exitCode=1
}finally{if(lock)fs.rmSync(lock,{recursive:true,force:true})}
