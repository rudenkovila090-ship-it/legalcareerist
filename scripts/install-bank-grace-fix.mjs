// Update only the two guarded expressions; all payments, env files and access records stay in place.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {runtimeSettings} from './lib/bot-runtime-settings.mjs'
process.umask(0o077)
const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:30000,maxBuffer:16*1048576,stdio:['ignore','pipe','pipe']})
const ensure=(v,s)=>{if(!v)throw Error(s)}
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex')
const atomic=(file,bytes,mode,owner)=>{const temp=file+'.grace-'+crypto.randomBytes(6).toString('hex');try{const fd=fs.openSync(temp,'wx',mode);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}fs.chownSync(temp,owner.uid,owner.gid);fs.chmodSync(temp,mode);fs.renameSync(temp,file)}finally{fs.rmSync(temp,{force:true})}}
const rules=[
  {
    "file": "subscriptionAccess.js",
    "old": "  if (join.status === 'cancelled' && join.cancellation?.confirmed) return Math.max(until, Number(join.cancellation.accessUntil) || 0, Number(join.recoveryAccessUntil) || 0, review)\n  const blocked = join.lastChargeFailure?.verified && join.lastChargeFailure.dueAt === until ? Number(join.lastChargeFailure.blockedUntil) || 0 : 0\n  return Math.max(until + graceDays() * DAY, Number(join.transitionAccessUntil) || 0, Number(join.recoveryAccessUntil) || 0, blocked, review)",
    "next": "  const blockedUntil = join.lastChargeFailure?.verified && join.lastChargeFailure.dueAt === until ? Number(join.lastChargeFailure.blockedUntil) || 0 : 0\n  // The 72-hour bank window is an estimate unless the provider supplies a confirmed end.\n  // Preserve an additional day after that window, without changing the paid-through date.\n  const blockGraceUntil = blockedUntil > 0 ? blockedUntil + DAY : 0\n  if (join.status === 'cancelled' && join.cancellation?.confirmed) {\n    const preservedGrace = join.cancellation.source === 'automatic_nonpayment' || (Number(join.cancellation.accessUntil) > until && Number(join.cancellation.confirmedAt) >= Number(join.lastChargeFailure?.eventAt) && Number(join.lastChargeFailure?.eventAt) > 0)\n    return Math.max(until, Number(join.cancellation.accessUntil) || 0, Number(join.recoveryAccessUntil) || 0, preservedGrace ? blockGraceUntil : 0, review)\n  }\n  return Math.max(until + graceDays() * DAY, Number(join.transitionAccessUntil) || 0, Number(join.recoveryAccessUntil) || 0, blockGraceUntil, review)"
  },
  {
    "file": "subscriptionExpirySync.js",
    "old": "  if (blocked && (!blockedUntil || at >= blockedUntil)) blockedUntil = at + 72 * HOUR",
    "next": "  if (blocked && !blockedUntil) blockedUntil = at + 72 * HOUR"
  }
]
let app,lock,backup,stopped=false,ready=false,port,planned=[],phase='preflight'
const health=async()=>{try{const r=await fetch(`http://127.0.0.1:${port}/api/health`,{signal:AbortSignal.timeout(2000)});return r.ok?await r.json():{}}catch{return{}}}
const wait=async()=>{for(let i=0;i<40;i++){const h=await health();if(h.ok&&h.subscriptionExpiry===3)return h;await new Promise(r=>setTimeout(r,300))}throw Error('API_HEALTH_NOT_CONFIRMED')}
try{
  const args=process.argv.slice(2);ensure(args.length===0||args.length===2&&args[0]==='--backup-root','INVALID_ARGUMENTS')
  const apps=JSON.parse(run('pm2',['jlist'])),matching=apps.filter(p=>p.name==='legalcareerist-api');ensure(matching.length===1,'UNIQUE_API_REQUIRED');app=matching[0]
  const state=app.pm2_env;ensure(state?.status==='online'&&state.exec_mode==='fork_mode'&&fs.realpathSync(state.pm_exec_path)===state.pm_exec_path,'ONLINE_FORK_API_REQUIRED')
  const config=runtimeSettings(state,{}),root=config.runtime;ensure(!config.errors.length,'ENV_UNREADABLE')
  ensure(!apps.some(p=>p!==app&&p.pm2_env?.status==='online'&&p.pm2_env.pm_exec_path&&path.dirname(p.pm2_env.pm_exec_path)===root),'SHARED_RUNTIME_REQUIRES_REVIEW')
  port=Number(config.value('PORT')||3001);ensure(Number.isInteger(port)&&port>=1024&&port<=65535,'INVALID_API_PORT')
  const previousHealth=await health();ensure(previousHealth.ok&&previousHealth.subscriptionExpiry===3,'EXPECTED_API_REQUIRED')
  const envHashes=config.files.filter(f=>fs.existsSync(f)).map(file=>[file,sha(fs.readFileSync(file))])
  const base=path.resolve(args[1]||'/root/legalcareerist-bot-backups');ensure(base!==root&&!base.startsWith(root+path.sep),'PRIVATE_BACKUP_REQUIRED')
  fs.mkdirSync(base,{recursive:true,mode:0o700});backup=fs.mkdtempSync(path.join(base,'bank-grace-20261214-'));fs.chmodSync(backup,0o700)
  for(const rule of rules){
    const file=path.join(root,'lib',rule.file);ensure(fs.existsSync(file)&&fs.lstatSync(file).isFile()&&fs.realpathSync(file)===file,'PLAIN_MODULE_REQUIRED')
    const before=fs.readFileSync(file,'utf8'),owner=fs.statSync(file);let after=before
    if(before.split(rule.next).length!==2){ensure(before.split(rule.old).length===2,'UNRECOGNIZED_MODULE');after=before.replace(rule.old,rule.next)}
    const staged=path.join(backup,rule.file+'.mjs');fs.writeFileSync(staged,after,{mode:0o600});run(process.execPath,['--check',staged]);fs.writeFileSync(path.join(backup,rule.file+'.before'),before,{mode:0o600})
    planned.push({file,before,after,owner})
  }
  lock=path.join(root,'.bank-grace-fix.lock');fs.mkdirSync(lock)
  const same=()=>{for(const f of planned)ensure(fs.readFileSync(f.file,'utf8')===(f.written?f.after:f.before),'CODE_CHANGED_DURING_INSTALL');for(const[file,hash]of envHashes)ensure(sha(fs.readFileSync(file))===hash,'ENV_CHANGED_DURING_INSTALL')}
  same()
  if(planned.some(f=>f.before!==f.after)){
    phase='stop';stopped=true;run('pm2',['stop',app.name]);same()
    phase='write';for(const f of planned.filter(f=>f.before!==f.after)){atomic(f.file,f.after,f.owner.mode&0o777,f.owner);f.written=true}
    phase='restart';run('pm2',['restart',app.name])
  }
  const now=await wait();for(const key of ['automaticProviderCancellation','automaticAccessRemovalPaused','autoExclude','graceDays','subscriptionAutomation'])ensure(now[key]===previousHealth[key],'BILLING_CONFIGURATION_CHANGED')
  same();ready=true;stopped=false;console.log('BANK_GRACE_FIXED: после расчётного окна блокировки сохраняются ещё 24 часа; оплаченные периоды не изменены. Код сохранён: '+backup)
}catch(error){
  let recovered=null
  if(stopped&&app)try{run('pm2',['stop',app.name]);for(const f of planned.filter(f=>f.written)){ensure(fs.readFileSync(f.file,'utf8')===f.after,'CONCURRENT_CODE_CHANGE');atomic(f.file,f.before,f.owner.mode&0o777,f.owner)}run('pm2',['restart',app.name]);await wait();recovered=true}catch{recovered=false}
  console.error('BANK_GRACE_NOT_FIXED '+JSON.stringify({phase,reason:/^[A-Z_]+$/.test(error.message)?error.message:'CHECK_OR_COMMAND_FAILED',priorServiceRecovered:recovered,codeBackup:backup||null,ready}));process.exitCode=1
}finally{if(lock)fs.rmSync(lock,{recursive:true,force:true})}
