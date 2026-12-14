import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const repo=fileURLToPath(new URL('../..',import.meta.url)),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'owner-deadline-install-'))
const manifest=JSON.parse(fs.readFileSync(path.join(repo,'updates/owner-deadline/manifest.json')))
const write=(f,b)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,b)}
let initial=execFileSync('git',['show',manifest.base+':server/index.js'],{cwd:repo,encoding:'utf8'})
for(const[old,next]of manifest.edits){assert.equal(initial.split(old).length,2);initial=initial.replace(old,next)}
assert.equal(initial,fs.readFileSync(path.join(repo,'server/index.js'),'utf8'))
async function runCase(kind){
 const dir=path.join(tmp,kind),runtime=path.join(dir,'runtime'),bin=path.join(dir,'bin'),data=path.join(dir,'persistent data'),journal=path.join(data,'prodamus-webhooks.jsonl')
 fs.mkdirSync(path.join(runtime,'lib'),{recursive:true});fs.mkdirSync(data);fs.symlinkSync(data,path.join(runtime,'data'))
 let initial=execFileSync('git',['show',manifest.base+':server/index.js'],{cwd:repo,encoding:'utf8'})
 if(kind==='unknown')initial=initial.replace("import { createOffboardingService } from './lib/subscriptionOffboarding.js'","import { createOffboardingService, ownerCustom } from './lib/subscriptionOffboarding.js'")
 write(path.join(runtime,'index.js'),initial);write(journal,'immutable financial events');write(path.join(data,'pending-joins.json'),'immutable subscriber records')
 let scheduleCalls=0
 const server=http.createServer((req,res)=>{
  const installed=fs.readFileSync(path.join(runtime,'index.js'),'utf8').includes('ownerDeadline:1')
  if(req.url==='/api/internal/owner-deadline-20261220'){
   let body='';req.on('data',b=>body+=b);req.on('end',()=>{const key=crypto.createHmac('sha256','PRIVATE_PAYMENT_KEY').update('community-subscription-recovery-admin-v1').digest();assert.equal(req.headers['x-recovery-signature'],crypto.createHmac('sha256',key).update(body).digest('hex'));const parsed=JSON.parse(body);assert.equal(parsed.send,false);assert.equal(parsed.recipients.length,4);scheduleCalls++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,deadline:Date.parse('2026-12-21T00:00:00+03:00'),results:parsed.recipients.map((r,i)=>({name:r.name,status:kind==='partial'&&i===2?'needs_review':'scheduled',...(kind==='partial'&&i===2?{reason:'identity_ambiguous'}:{})}))}))});return
  }
  if(kind==='health-failure'&&installed){res.statusCode=503;res.end('{}');return}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,ownerDeadline:installed?1:undefined,subscriptionExpiry:3,autoExclude:true,automaticAccessRemovalPaused:false,automaticProviderCancellation:false,graceDays:4}))
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const env=`PORT=${server.address().port}\nTELEGRAM_BOT_TOKEN=PRIVATE_TOKEN\nTELEGRAM_ADMIN_CHAT_ID=900000099\nCOMMUNITY_CHAT_ID=-100900000001\nPRODAMUS_SECRET_KEY=PRIVATE_PAYMENT_KEY\n`;write(path.join(runtime,'.env'),env)
 const apps=[{name:'legalcareerist-api',pm2_env:{status:'online',exec_mode:'fork_mode',pm_exec_path:path.join(runtime,'index.js'),pm_cwd:runtime,node_args:['--env-file','.env']}}]
 write(path.join(bin,'pm2'),`#!/usr/bin/env node\nconst fs=require('node:fs'),a=process.argv.slice(2);if(a[0]==='jlist')process.stdout.write(${JSON.stringify(JSON.stringify(apps))});else if(a[0]==='restart'&&${JSON.stringify(kind)}==='restart-failure'&&!fs.existsSync(${JSON.stringify(path.join(dir,'failed'))})){fs.writeFileSync(${JSON.stringify(path.join(dir,'failed'))},'1');process.exit(1)}\n`);fs.chmodSync(path.join(bin,'pm2'),0o700)
 const stub=path.join(dir,'stub.mjs');write(stub,"const real=fetch;globalThis.fetch=(u,o)=>{const url=new URL(String(u));if(url.hostname==='127.0.0.1')return real(u,o);if(url.hostname!=='api.telegram.org')throw Error('forbidden outbound');const method=url.pathname.split('/').at(-1);if(!['getMe','getChatMember'].includes(method))throw Error('unexpected Telegram operation');return Promise.resolve(Response.json({ok:true,result:method==='getMe'?{id:900999001}:{status:'administrator',can_invite_users:true,can_restrict_members:true}}))}")
 const launch=()=>new Promise(resolve=>{const child=spawn(process.execPath,[path.join(repo,'scripts/install-owner-deadline.mjs'),'--backup-root',path.join(dir,'backups'),'79000000071','79000000072','79000000073','79000000074'],{env:{...process.env,PATH:bin+path.delimiter+process.env.PATH,NODE_OPTIONS:'--import '+stub}});let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.on('close',code=>resolve({code,output}))})
 try{
  let r=await launch();assert.ok(!r.output.includes('PRIVATE_TOKEN')&&!r.output.includes('PRIVATE_PAYMENT_KEY'))
  if(kind==='success'||kind==='partial'){
   assert.equal(r.code,kind==='success'?0:1,r.output);assert.ok(r.output.includes('OWNER_DEADLINE_RESULT'));assert.equal(scheduleCalls,1)
   assert.equal(fs.readFileSync(path.join(runtime,'index.js'),'utf8'),fs.readFileSync(path.join(repo,'server/index.js'),'utf8'));assert.equal(fs.readFileSync(path.join(runtime,'lib/ownerDeadline.js'),'utf8'),fs.readFileSync(path.join(repo,'server/lib/ownerDeadline.js'),'utf8'))
   if(kind==='success'){r=await launch();assert.equal(r.code,0,r.output);assert.equal(scheduleCalls,2)}
  }else{assert.equal(r.code,1,r.output);assert.equal(scheduleCalls,0);assert.equal(fs.readFileSync(path.join(runtime,'index.js'),'utf8'),initial);assert.equal(fs.existsSync(path.join(runtime,'lib/ownerDeadline.js')),false)}
  assert.equal(fs.readFileSync(journal,'utf8'),'immutable financial events');assert.equal(fs.readFileSync(path.join(data,'pending-joins.json'),'utf8'),'immutable subscriber records');assert.equal(fs.readFileSync(path.join(runtime,'.env'),'utf8'),env)
  console.log('PASS deadline installer '+kind+': preserved subscriber data and no automatic charges')
 }finally{await new Promise(resolve=>server.close(resolve))}
}
try{for(const kind of ['success','partial','unknown','restart-failure','health-failure'])await runCase(kind)}finally{fs.rmSync(tmp,{recursive:true,force:true})}
