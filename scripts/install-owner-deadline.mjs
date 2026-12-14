import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {runtimeSettings,telegramRead} from './lib/bot-runtime-settings.mjs'
process.umask(0o077)
const args=process.argv.slice(2)
if(args.length!==6||args[0]!=='--backup-root'||args.slice(2).some(v=>!/^7\d{10}$/.test(v)))throw Error('FOUR_PHONES_REQUIRED')
const [,,...phones]=args
const run=(c,a)=>execFileSync(c,a,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:16*1048576})
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const ensure=(x,s)=>{if(!x)throw Error(s)}
const atomic=(file,bytes,mode,owner)=>{const tmp=file+'.deadline-'+crypto.randomBytes(6).toString('hex');try{const fd=fs.openSync(tmp,'wx',mode);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.chownSync(tmp,owner.uid,owner.gid);fs.chmodSync(tmp,mode);fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}}
const packet=path.join(import.meta.dirname,'../updates/owner-deadline')
let app,lock,backup,port,planned=[],stopped=false,installed=false,phase='preflight'
const health=async()=>{try{const r=await fetch(`http://127.0.0.1:${port}/api/health`,{signal:AbortSignal.timeout(2000)});return r.ok?await r.json():{}}catch{return{}}}
const wait=async updated=>{for(let i=0;i<40;i++){const h=await health();if(h.ok&&(!updated||h.ownerDeadline===1))return h;await new Promise(r=>setTimeout(r,300))}throw Error('API_HEALTH_NOT_CONFIRMED')}
try{
  const manifest=JSON.parse(fs.readFileSync(path.join(packet,'manifest.json')));ensure(manifest.version===1,'PACKAGE_INVALID')
  const payload=fs.readFileSync(path.join(packet,'ownerDeadline.js'),'utf8');ensure(sha(payload)===manifest.moduleSha256,'PACKAGE_CHECKSUM_FAILED')
  const processes=JSON.parse(run('pm2',['jlist'])),apps=processes.filter(a=>a.name==='legalcareerist-api');ensure(apps.length===1,'UNIQUE_API_REQUIRED');app=apps[0]
  const state=app.pm2_env;ensure(state?.status==='online'&&state.exec_mode==='fork_mode'&&fs.realpathSync(state.pm_exec_path)===state.pm_exec_path,'ONLINE_FORK_API_REQUIRED')
  const config=runtimeSettings(state,{}),root=config.runtime;ensure(!config.errors.length,'ENV_UNREADABLE')
  ensure(!processes.some(p=>p!==app&&p.pm2_env?.status==='online'&&p.pm2_env.pm_exec_path&&path.dirname(p.pm2_env.pm_exec_path)===root),'SHARED_RUNTIME_REQUIRES_REVIEW')
  port=Number(config.value('PORT')||3001);ensure(Number.isInteger(port)&&port>=1024&&port<=65535,'INVALID_API_PORT')
  const prevHealth=await health();ensure(prevHealth.ok&&prevHealth.subscriptionExpiry===3&&prevHealth.autoExclude===true&&!prevHealth.automaticAccessRemovalPaused,'AUTOMATION_NOT_ACTIVE')
  const secret=config.value('PRODAMUS_SECRET_KEY'),bot=config.value('TELEGRAM_BOT_TOKEN')
  ensure(secret&&bot&&config.chat&&config.value('TELEGRAM_ADMIN_CHAT_ID'),'BOT_CONFIG_REQUIRED')
  const me=await telegramRead(bot,'getMe'),rights=me.ok?await telegramRead(bot,'getChatMember',{chat_id:config.chat,user_id:me.result?.id}):null
  ensure(me.ok&&rights?.ok&&(rights.result.status==='creator'||rights.result.status==='administrator'&&rights.result.can_restrict_members&&rights.result.can_invite_users),'BOT_RIGHTS_REQUIRED')
  const rootData=fs.realpathSync(path.join(root,'data')),statData=fs.statSync(rootData),journal=path.join(rootData,'prodamus-webhooks.jsonl')
  ensure(fs.existsSync(journal)&&fs.lstatSync(journal).isFile(),'PAYMENT_JOURNAL_REQUIRED')
  const dataStill=()=>{const stat=fs.statSync(rootData);ensure(fs.realpathSync(path.join(root,'data'))===rootData&&stat.dev===statData.dev&&stat.ino===statData.ino,'DATA_CHANGED')}
  const base=path.resolve(args[1]);ensure(base!==root&&!base.startsWith(root+path.sep),'PRIVATE_BACKUP_REQUIRED');fs.mkdirSync(base,{recursive:true,mode:0o700});backup=fs.mkdtempSync(path.join(base,'owner-deadline-20261214-'));fs.chmodSync(backup,0o700)
  const index=state.pm_exec_path,oldIndex=fs.readFileSync(index,'utf8'),indexOwner=fs.statSync(index);let next=oldIndex
  for(const [old,after]of manifest.edits){if(next.split(after).length===2)continue;ensure(next.split(old).length===2,'UNRECOGNIZED_API_HANDLER');next=next.replace(old,after)}
  const mod=path.join(root,'lib/ownerDeadline.js'),oldMod=fs.existsSync(mod)?fs.readFileSync(mod,'utf8'):null
  ensure(oldMod===null||fs.lstatSync(mod).isFile()&&!fs.lstatSync(mod).isSymbolicLink()&&oldMod===payload,'UNRECOGNIZED_MODULE')
  planned=[{file:index,before:oldIndex,after:next,owner:indexOwner},{file:mod,before:oldMod,after:payload,owner:oldMod===null?indexOwner:fs.statSync(mod)}]
  for(const [i,f]of planned.entries()){const check=path.join(backup,i+'.mjs');fs.writeFileSync(check,f.after,{mode:0o600});run(process.execPath,['--check',check]);if(f.before!==null)fs.writeFileSync(path.join(backup,i+'.before'),f.before,{mode:0o600})}
  const envHashes=config.files.filter(f=>fs.existsSync(f)).map(f=>[f,sha(fs.readFileSync(f))])
  lock=path.join(root,'.owner-deadline-install.lock');fs.mkdirSync(lock)
  const same=()=>{dataStill();for(const f of planned)ensure((fs.existsSync(f.file)?fs.readFileSync(f.file,'utf8'):null)===(f.written?f.after:f.before),'CODE_CHANGED');for(const[file,hash]of envHashes)ensure(sha(fs.readFileSync(file))===hash,'ENV_CHANGED')}
  same()
  if(planned.some(f=>f.before!==f.after)){
    phase='stop';stopped=true;run('pm2',['stop',app.name]);same()
    phase='write';for(const f of planned.filter(f=>f.before!==f.after)){atomic(f.file,f.after,f.before===null?0o644:f.owner.mode&0o777,f.owner);f.written=true}
    phase='restart';run('pm2',['restart',app.name])
  }
  const current=await wait(true);for(const key of ['subscriptionExpiry','autoExclude','automaticAccessRemovalPaused','automaticProviderCancellation','graceDays'])ensure(current[key]===prevHealth[key],'BILLING_CONFIGURATION_CHANGED')
  same();installed=true;stopped=false
  phase='schedule'
  const names=['Рената','Екатерина','Ксения','Мария'],nicks=['renrenrenaa','kkkaterinkaa','xxeniyamik','vmashik']
  const body={purpose:'community-subscription-recovery',issuedAt:Date.now(),nonce:crypto.randomBytes(12).toString('hex'),operation:'schedule_owner_deadline',send:false,recipients:nicks.map((username,i)=>({name:names[i],username,phone:phones[i]}))}
  const key=crypto.createHmac('sha256',secret).update('community-subscription-recovery-admin-v1').digest(),signature=crypto.createHmac('sha256',key).update(JSON.stringify(body)).digest('hex')
  const response=await fetch(`http://127.0.0.1:${port}/api/internal/owner-deadline-20261220`,{method:'POST',headers:{'Content-Type':'application/json','X-Recovery-Signature':signature},body:JSON.stringify(body),signal:AbortSignal.timeout(100000)})
  ensure(response.ok,'SCHEDULE_NOT_CONFIRMED');const result=await response.json();ensure(result.ok,'SCHEDULE_NOT_CONFIRMED')
  const founderModule=path.join(root,'lib/residentDelivery.js')
  const founderGuard=fs.existsSync(founderModule)?sha(fs.readFileSync(founderModule))==='e69402041a86491cffb739870d7cb6d275b671da2a1bbf55f73ba971f97857c7'?'confirmed':'not_confirmed':'not_found'
  let backupSettings={},backupStatus={}
  try{backupSettings=JSON.parse(fs.readFileSync(path.join(rootData,'admin-settings.json'),'utf8'))}catch(error){if(error.code!=='ENOENT')backupSettings=null}
  try{backupStatus=JSON.parse(fs.readFileSync(path.join(rootData,'backup-state.json'),'utf8'))}catch{backupStatus={}}
  const botBackupConfigured=backupSettings===null?null:config.value('DISABLE_BACKUP')!=='1'&&config.value('DISABLE_DAILY_REPORT')!=='1'&&backupSettings.nightBackup!==false
  console.log('OWNER_DEADLINE_RESULT '+JSON.stringify({...result,codeBackup:backup,datesAreMoscow:true,paidHistoryReplaced:false,founderRenewalGuard:founderGuard,botDailyBackupConfigured:botBackupConfigured,botLastBackupAt:Number(backupStatus.lastAt)||null,timewebBackups:'not_checked'}))
  if(result.results.some(r=>r.status==='needs_review'))process.exitCode=1
}catch(error){
  let recovered=null
  if(stopped&&app)try{run('pm2',['stop',app.name]);for(const f of planned.filter(f=>f.written)){ensure(fs.readFileSync(f.file,'utf8')===f.after,'CODE_CHANGED');if(f.before===null)fs.rmSync(f.file);else atomic(f.file,f.before,f.owner.mode&0o777,f.owner)}run('pm2',['restart',app.name]);await wait(false);recovered=true}catch{recovered=false}
  console.error('OWNER_DEADLINE_NOT_CONFIRMED '+JSON.stringify({phase,reason:/^[A-Z_]+$/.test(error.message)?error.message:'CHECK_OR_COMMAND_FAILED',priorServiceRecovered:recovered,codeInstalled:installed,codeBackup:backup||null}));process.exitCode=1
}finally{if(lock)fs.rmSync(lock,{recursive:true,force:true})}
