// Backend-only installation. Never replace .env, tickets, payments or existing access grants.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { runtimeSettings, telegramRead } from './lib/bot-runtime-settings.mjs'
import { decryptRoster, prepareRosterImport, formatPrivateRosterInvitations } from './lib/event-gift-roster-import.mjs'

process.umask(0o077)
const args=process.argv.slice(2)
const options=new Map()
for(let i=0;i<args.length;i+=2){if(!['--backup-root','--roster-key'].includes(args[i])||!args[i+1]||options.has(args[i]))throw Error('INVALID_ARGUMENTS');options.set(args[i],args[i+1])}
const packet=path.join(import.meta.dirname,'../updates/event-community-gifts')
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
const ensure=(value,code)=>{if(!value)throw Error(code)}
const plain=file=>fs.existsSync(file)&&fs.lstatSync(file).isFile()&&path.resolve(file)===fs.realpathSync(file)
const read=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):null
const run=(cmd,argv)=>execFileSync(cmd,argv,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:32*1048576})
const write=(file,text,mode=0o600,owner)=>{
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const temp=file+'.gift-'+crypto.randomBytes(6).toString('hex')
  try{
    const fd=fs.openSync(temp,'wx',mode)
    try{fs.writeFileSync(fd,text);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    if(owner)fs.chownSync(temp,owner.uid,owner.gid)
    fs.chmodSync(temp,mode);fs.renameSync(temp,file)
  }finally{fs.rmSync(temp,{force:true})}
}
let phase='preflight',app,backup,lock,stopped=false,activated=false,planned=[],port,requiresRoster=false
const health=async()=>{try{const r=await fetch(`http://127.0.0.1:${port}/api/health`,{signal:AbortSignal.timeout(2000),redirect:'error'});return r.ok?await r.json():{}}catch{return{}}}
const waitHealthy=async updated=>{
  for(let i=0;i<35;i++){const value=await health();if(value.ok&&(!updated||value.eventCommunityGifts===1&&(!requiresRoster||value.eventGiftRoster===1)))return value;await new Promise(r=>setTimeout(r,300))}
  throw Error('API_HEALTH_NOT_CONFIRMED')
}
try{
  const manifest=JSON.parse(fs.readFileSync(path.join(packet,'manifest.json'),'utf8'))
  ensure(manifest.version===1&&manifest.kind==='event-community-gifts', 'UNKNOWN_PACKAGE')
  requiresRoster=manifest.eventGiftRoster===1
  const rosterInput=options.has('--roster-key')?decryptRoster(JSON.parse(fs.readFileSync(path.join(packet,'owner-roster.enc.json'),'utf8')),options.get('--roster-key')):null
  const processes=JSON.parse(run('pm2',['jlist'])),apps=processes.filter(p=>p.name==='legalcareerist-api')
  ensure(apps.length===1,'UNIQUE_API_REQUIRED');app=apps[0]
  const state=app.pm2_env
  ensure(state?.status==='online'&&state.exec_mode==='fork_mode'&&plain(state.pm_exec_path),'ONLINE_FORK_API_REQUIRED')
  const config=runtimeSettings(state,{}),root=config.runtime,owner=fs.statSync(state.pm_exec_path)
  ensure(path.resolve(root)===fs.realpathSync(root),'PLAIN_RUNTIME_REQUIRED')
  ensure(!processes.some(p=>p!==app&&p.pm2_env?.status==='online'&&p.pm2_env.pm_exec_path&&path.dirname(p.pm2_env.pm_exec_path)===root),'SHARED_RUNTIME_REQUIRES_REVIEW')
  const lockFile=path.join(root,'.event-community-gifts-install.lock')
  fs.mkdirSync(lockFile);lock=lockFile
  ensure(!config.errors.length,'ENV_UNREADABLE')
  const envHashes=new Map(config.files.filter(file=>fs.existsSync(file)).map(file=>{ensure(plain(file),'PLAIN_ENV_REQUIRED');return[file,sha(fs.readFileSync(file))]}))
  port=Number(config.value('PORT')||3001);ensure(Number.isInteger(port)&&port>=1024&&port<=65535,'INVALID_API_PORT')
  const previous=await health();ensure(previous.ok&&previous.eventTicketDelivery===1,'CURRENT_TICKET_API_REQUIRED')
  const token=config.value('TELEGRAM_BOT_TOKEN'),invite=config.value('COMMUNITY_INVITE_LINK')
  ensure(token&&invite&&config.chat&&config.value('PRODAMUS_SECRET_KEY')&&config.value('TELEGRAM_ADMIN_CHAT_ID'),'BOT_INVITE_AND_PAYMENT_CONFIG_REQUIRED')
  const me=await telegramRead(token,'getMe'),webhook=await telegramRead(token,'getWebhookInfo')
  ensure(me.ok&&me.result?.id&&webhook.ok,'BOT_CONNECTION_UNCONFIRMED')
  const rights=await telegramRead(token,'getChatMember',{chat_id:config.chat,user_id:me.result.id})
  ensure(rights.ok&&(rights.result.status==='creator'||rights.result.status==='administrator'&&rights.result.can_invite_users&&rights.result.can_restrict_members),'BOT_ADMIN_RIGHTS_REQUIRED')
  const polling=String(config.value('TELEGRAM_POLLING')??'')!=='0'
  const expected=new URL('/api/telegram/webhook',config.value('SITE_URL')||'https://legalcareerist.ru').href
  const allowed=webhook.result.allowed_updates
  const receivesUpdates=!Array.isArray(allowed)||allowed.length===0||['message','callback_query','chat_join_request'].every(kind=>allowed.includes(kind))
  ensure((polling&&!webhook.result.url)||(!polling&&webhook.result.url===expected&&config.value('TELEGRAM_WEBHOOK_SECRET')&&receivesUpdates),'BOT_UPDATES_UNCONFIRMED')
  const base=path.resolve(options.get('--backup-root')||'/root/legalcareerist-bot-backups')
  ensure(base!==root&&!base.startsWith(root+path.sep),'PRIVATE_BACKUP_REQUIRED')
  fs.mkdirSync(base,{recursive:true,mode:0o700});ensure(fs.realpathSync(base)===base,'PLAIN_BACKUP_DIRECTORY_REQUIRED')
  backup=fs.mkdtempSync(path.join(base,'event-community-gifts-20261209-'));fs.chmodSync(backup,0o700)
  for(const entry of manifest.files){
    ensure(/^(index\.js|lib\/[\w-]+\.js)$/.test(entry.path),'INVALID_PACKAGE_PATH')
    const file=path.join(root,entry.path),before=read(file)
    ensure(before===null||plain(file),'PLAIN_SOURCE_REQUIRED')
    let after=before
    if(entry.edits){
      ensure(before!==null,'MISSING_RUNTIME_SOURCE')
      for(const [old,next,prior=[]]of entry.edits){
        if(after.split(next).length===2)continue
        const matches=[...new Set([old,...prior])].filter(value=>value&&after.split(value).length===2)
        ensure(matches.length===1,'UNRECOGNIZED_API_HANDLER')
        after=after.replace(matches[0],next)
      }
    }else{
      after=fs.readFileSync(path.join(packet,'server',entry.path),'utf8')
      ensure(sha(after)===entry.sha256,'PACKAGE_CHECKSUM_FAILED')
      ensure(before===after||entry.beforeSha256.includes(before===null?null:sha(before)),'UNRECOGNIZED_MODULE')
    }
    const staged=path.join(backup,'syntax',entry.path);write(staged,after)
    run(process.execPath,['--check',staged])
    planned.push({file,relative:entry.path,before,after,mode:before===null?0o644:fs.statSync(file).mode&0o777,owner:before===null?owner:fs.statSync(file)})
  }
  // A release may link server/data to persistent storage. Pin the target instead of replacing the link.
  const dataAlias=path.join(root,'data')
  ensure(fs.existsSync(dataAlias)&&fs.statSync(dataAlias).isDirectory(),'DATA_DIRECTORY_UNAVAILABLE')
  const dataRoot=fs.realpathSync(dataAlias),dataIdentity=fs.statSync(dataRoot)
  const checkDataBinding=()=>{
    ensure(fs.existsSync(dataAlias)&&fs.realpathSync(dataAlias)===dataRoot,'DATA_DIRECTORY_CHANGED_DURING_INSTALL')
    const current=fs.statSync(dataRoot)
    ensure(current.isDirectory()&&current.dev===dataIdentity.dev&&current.ino===dataIdentity.ino,'DATA_DIRECTORY_CHANGED_DURING_INSTALL')
  }
  const campaignFile=path.join(dataRoot,'community-event-campaigns.json'),campaign=manifest.campaign
  const campaigns=()=>{checkDataBinding();ensure(!fs.existsSync(campaignFile)||plain(campaignFile),'PLAIN_CAMPAIGN_FILE_REQUIRED');const bytes=read(campaignFile);if(bytes===null)return{};const data=JSON.parse(bytes);ensure(data&&typeof data==='object'&&!Array.isArray(data),'CAMPAIGN_STORE_INVALID');return data}
  const writeCampaigns=data=>{checkDataBinding();ensure(!fs.existsSync(campaignFile)||plain(campaignFile),'PLAIN_CAMPAIGN_FILE_REQUIRED');const storageOwner=fs.existsSync(campaignFile)?fs.statSync(campaignFile):dataIdentity;write(campaignFile,JSON.stringify(data,null,2),0o600,storageOwner)}
  const rosterFile=path.join(dataRoot,'community-event-attendees.json')
  const readRoster=()=>{checkDataBinding();ensure(!fs.existsSync(rosterFile)||plain(rosterFile),'PLAIN_ROSTER_FILE_REQUIRED');const bytes=read(rosterFile),data=bytes===null?{}:JSON.parse(bytes);ensure(data&&typeof data==='object'&&!Array.isArray(data),'ROSTER_STORE_INVALID');return data}
  const writeRoster=data=>{readRoster();write(rosterFile,JSON.stringify(data,null,2),0o600,fs.existsSync(rosterFile)?fs.statSync(rosterFile):dataIdentity)}
  let preparedRoster,rosterSnapshot,rosterNeedsWrite=false
  if(rosterInput){
    const ticketsFile=path.join(dataRoot,'event-leads.json'),raw=read(ticketsFile)
    const tickets=raw===null?{}:JSON.parse(raw)
    ensure(tickets&&typeof tickets==='object'&&!Array.isArray(tickets),'TICKET_STORE_INVALID')
    const before=readRoster()
    rosterSnapshot=JSON.stringify(before)
    preparedRoster=prepareRosterImport(rosterInput,before,Object.entries(tickets).map(([token,lead])=>({token,...lead})))
    for(const [id,row]of Object.entries(preparedRoster))if(!before[id])preparedRoster[id]={...row,approved:false,installPending:true}
    rosterNeedsWrite=JSON.stringify(preparedRoster)!==rosterSnapshot
  }
  const current=campaigns(),existing=current[campaign.id],newCampaign=!existing||existing.installPending===true
  if(existing)for(const key of ['version','code','eventSlug','months','renewalAmount','renewalPlanId'])ensure(existing[key]===campaign[key],'CAMPAIGN_TERMS_CONFLICT')
  ensure(!Object.values(current).some(row=>row.id!==campaign.id&&String(row.code).toUpperCase()===campaign.code),'CAMPAIGN_CODE_CONFLICT')
  const checkUnchanged=()=>{
    checkDataBinding()
    for(const f of planned)ensure(read(f.file)===(f.written?f.after:f.before),'CODE_CHANGED_DURING_INSTALL')
    for(const [file,hash]of envHashes)ensure(sha(fs.readFileSync(file))===hash,'ENV_CHANGED_DURING_INSTALL')
  }
  write(path.join(backup,'before.json'),JSON.stringify({at:Date.now(),runtime:root,dataDirectory:dataRoot,files:planned.map(f=>({path:f.relative,before:f.before===null?null:sha(f.before),after:sha(f.after)})),campaignExisted:!newCampaign},null,2))
  for(const f of planned)if(f.before!==null)write(path.join(backup,'before',f.relative),f.before)
  checkUnchanged()
  // Stage the new campaign disabled. No recipient can activate until the new API is healthy.
  if(newCampaign){current[campaign.id]={...campaign,active:false,installPending:true};writeCampaigns(current)}
  const changed=planned.filter(f=>f.before!==f.after)
  if(changed.length||rosterNeedsWrite){
    phase='stop';stopped=true;run('pm2',['stop',app.name]);checkUnchanged()
    if(rosterNeedsWrite){ensure(JSON.stringify(readRoster())===rosterSnapshot,'ROSTER_CHANGED_DURING_INSTALL');writeRoster(preparedRoster)}
    phase='write';for(const f of changed){write(f.file,f.after,f.mode,f.owner);f.written=true}
    phase='restart';run('pm2',['restart',app.name])
  }
  const after=await waitHealthy(true)
  for(const key of ['subscriptionExpiry','automaticProviderCancellation','autoExclude','graceDays','subscriptionAutomation'])ensure(after[key]===previous[key],'UNRELATED_BILLING_SETTING_CHANGED')
  checkUnchanged();phase='enable'
  // After health succeeds, keep the working API even if a later private import step needs a retry.
  activated=true;stopped=false
  if(newCampaign){const latest=campaigns();ensure(latest[campaign.id]?.active===false&&latest[campaign.id]?.installPending===true,'CAMPAIGN_CHANGED_DURING_INSTALL');latest[campaign.id]={...latest[campaign.id],active:true};delete latest[campaign.id].installPending;writeCampaigns(latest)}
  let invitationsFile
  if(preparedRoster){
    const body={purpose:'community-subscription-recovery',issuedAt:Date.now(),nonce:crypto.randomBytes(12).toString('hex'),operation:'enable_event_roster',send:false,ids:rosterInput.rows.map(row=>row.id)}
    const key=crypto.createHmac('sha256',config.value('PRODAMUS_SECRET_KEY')).update('community-subscription-recovery-admin-v1').digest()
    const signature=crypto.createHmac('sha256',key).update(JSON.stringify(body)).digest('hex')
    const response=await fetch(`http://127.0.0.1:${port}/api/internal/event-gift-roster`,{method:'POST',headers:{'Content-Type':'application/json','X-Recovery-Signature':signature},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)})
    ensure(response.ok&&(await response.json()).ok===true,'ROSTER_ENABLE_NOT_CONFIRMED')
    const latest=readRoster()
    invitationsFile=path.join(backup,'organizer-invitations.txt');write(invitationsFile,formatPrivateRosterInvitations(latest,me.result.username))
  }
  activated=true;stopped=false
  const summary={version:1,code:campaign.code,enabled:campaigns()[campaign.id].active===true,months:2,starts:'activation',renewalMonthly:500,activationUrl:`https://t.me/${me.result.username}?start=gift_${campaign.code}`,dataDirectory:dataRoot,codeBackup:backup,financialHistoryReplaced:false,...(preparedRoster?{organizerApproved:Object.values(readRoster()).filter(row=>row.campaignId===campaign.id&&row.approved===true).length,privateInvitationsFile:invitationsFile}:{})}
  write(path.join(backup,'installed.json'),JSON.stringify(summary,null,2))
  console.log('EVENT_COMMUNITY_GIFTS_INSTALLED '+JSON.stringify(summary))
}catch(error){
  let recovered=null
  if(!activated&&stopped&&app){
    try{
      run('pm2',['stop',app.name])
      for(const f of planned.filter(f=>f.written)){ensure(read(f.file)===f.after,'CONCURRENT_CODE_CHANGE');if(f.before===null)fs.rmSync(f.file);else write(f.file,f.before,f.mode,f.owner)}
      run('pm2',['restart',app.name]);await waitHealthy(false);recovered=true
    }catch{recovered=false}
  }
  console.error('EVENT_COMMUNITY_GIFTS_NOT_INSTALLED '+JSON.stringify({phase,reason:/^[A-Z_]+$/.test(error.message)?error.message:'PREFLIGHT_OR_COMMAND_FAILED',priorServiceRecovered:recovered,report:backup||null}))
  process.exitCode=1
}finally{if(lock)fs.rmSync(lock,{recursive:true,force:true})}
