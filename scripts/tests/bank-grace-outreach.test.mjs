import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'
import {spawn,execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const repo=fileURLToPath(new URL('../..',import.meta.url)),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'bank-grace-test-'))
const write=(f,b)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,b)}
async function scenario(kind){
  const base=path.join(tmp,kind),runtime=path.join(base,'runtime'),bin=path.join(base,'bin'),data=path.join(base,'persistent data')
  fs.mkdirSync(path.join(runtime,'lib'),{recursive:true});fs.mkdirSync(data);fs.symlinkSync(data,path.join(runtime,'data'))
  write(path.join(runtime,'package.json'),'{"type":"module"}')
  write(path.join(runtime,'index.js'),"const COMMUNITY_CHAT_ID = process.env.COMMUNITY_CHAT_ID || '-100900000001'\n")
  for(const name of ['subscriptionAccess.js','subscriptionExpirySync.js'])write(path.join(runtime,'lib',name),execFileSync('git',['show','HEAD:server/lib/'+name],{cwd:repo}))
  for(const name of ['subscriptionAutomationPolicy.js','communityAccessPolicy.js','eventGiftPolicy.js'])write(path.join(runtime,'lib',name),fs.readFileSync(path.join(repo,'server/lib',name)))
  const original=new Map(['subscriptionAccess.js','subscriptionExpirySync.js'].map(n=>[n,fs.readFileSync(path.join(runtime,'lib',n),'utf8')]))
  if(kind==='unknown'){const file=path.join(runtime,'lib/subscriptionExpirySync.js');fs.appendFileSync(file,'\n// independent owner code\n');fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('if (blocked && (!blockedUntil || at >= blockedUntil))','if (blocked && ownerCondition)'));original.set('subscriptionExpirySync.js',fs.readFileSync(file,'utf8'))}
  const people=[['renrenrenaa','900000001'],['kkkaterinkaa','900000002'],['xxeniyamik','900000003'],['vmashik','900000004']]
  const users=Object.fromEntries(people.map(([username,id])=>[id,{id,username:'@'+username}]))
  if(kind.startsWith('outreach'))users['900000005']={id:'900000005',username:'@xxeniyamik'}
  const cards=Object.fromEntries(people.map(([username,id],i)=>['card'+i,{tgUserId:id,telegram:'@'+username,paid:true,status:'active',nextPaymentAt:Date.parse('2026-12-09T12:00:00Z'),payments:[]}]))
  cards.card3.ownerAccess={active:true,source:'owner_access_rescue_20261110'}
  write(path.join(data,'bot-users.json'),JSON.stringify(users));write(path.join(data,'pending-joins.json'),JSON.stringify(cards));write(path.join(data,'prodamus-webhooks.jsonl'),'KEEP_FINANCIAL_HISTORY')
  const calls=path.join(base,'telegram-calls.jsonl')
  const server=http.createServer((_req,res)=>{const changed=fs.readFileSync(path.join(runtime,'lib/subscriptionAccess.js'),'utf8').includes('blockGraceUntil');if(kind==='health-failure'&&changed){res.statusCode=503;res.end('{}');return}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,subscriptionExpiry:3,automaticProviderCancellation:false,automaticAccessRemovalPaused:false,autoExclude:true,graceDays:4,subscriptionAutomation:1}))})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const env=`PORT=${server.address().port}\nTELEGRAM_BOT_TOKEN=PRIVATE_TOKEN\nTELEGRAM_ADMIN_CHAT_ID=900000099\nCOMMUNITY_CHAT_ID=-100900000001\n`;write(path.join(runtime,'.env'),env)
  const apps=[{name:'legalcareerist-api',pm2_env:{status:'online',exec_mode:'fork_mode',pm_exec_path:path.join(runtime,'index.js'),pm_cwd:runtime,node_args:['--env-file','.env']}}]
  write(path.join(bin,'pm2'),`#!/usr/bin/env node\nconst fs=require('node:fs'),a=process.argv.slice(2);if(a[0]==='jlist')process.stdout.write(${JSON.stringify(JSON.stringify(apps))});else if(a[0]==='restart'&&${JSON.stringify(kind)}==='restart-failure'&&!fs.existsSync(${JSON.stringify(path.join(base,'failed'))})){fs.writeFileSync(${JSON.stringify(path.join(base,'failed'))},'1');process.exit(1)}\n`);fs.chmodSync(path.join(bin,'pm2'),0o700)
  const stub=path.join(base,'stub.mjs')
  write(stub,`import fs from'node:fs';const real=globalThis.fetch;const names=${JSON.stringify(Object.fromEntries(people.map(([n,id])=>[id,n])))};globalThis.fetch=async(u,o)=>{const url=new URL(String(u));if(url.hostname==='127.0.0.1')return real(u,o);if(url.hostname!=='api.telegram.org')throw Error('network blocked');const method=url.pathname.split('/').at(-1),body=JSON.parse(o.body);fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({method,body})+'\\n');if(method==='getChat')return Response.json({ok:true,result:{id:body.chat_id,username:names[body.chat_id],type:'private'}});if(method==='getChatMember')return Response.json({ok:true,result:{status:'left'}});if(method==='sendMessage'){if(${JSON.stringify(kind)}==='outreach-timeout'&&body.chat_id===900000001)throw Error('ambiguous timeout');return Response.json({ok:true,result:{message_id:41}})}throw Error('forbidden')}`)
  const envChild={...process.env,PATH:bin+path.delimiter+process.env.PATH,NODE_OPTIONS:'--import '+stub}
  const launch=(script,extra=[])=>new Promise(resolve=>{const child=spawn(process.execPath,[path.join(repo,'scripts',script),...extra],{env:envChild});let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.on('close',code=>resolve({code,output}))})
  try{
    if(kind.startsWith('outreach')){
      const recipients=['--send','79000000001','79000000002','79000000003','79000000004']
      let r=await launch('notify-four-renewal.mjs',recipients);assert.equal(r.code,1,r.output);let report=JSON.parse(r.output.split('RENEWAL_OUTREACH_RESULT ')[1]);assert.deepEqual(report.results.map(x=>x.status),[kind==='outreach-timeout'?'delivery_unknown':'sent','sent','ambiguous_identity','sent']);assert.equal(report.results[3].subscription[0].ownerAccess,true)
      const callsRead=()=>fs.readFileSync(calls,'utf8').trim().split('\n').map(JSON.parse)
      assert.equal(callsRead().filter(c=>c.method==='sendMessage').length,3);assert.ok(callsRead().filter(c=>c.method==='sendMessage').every(c=>!c.body.text.includes('руб')&&c.body.reply_markup.inline_keyboard[0][0].callback_data==='u:support'))
      r=await launch('notify-four-renewal.mjs',recipients);report=JSON.parse(r.output.split('RENEWAL_OUTREACH_RESULT ')[1]);assert.equal(report.results[0].status,kind==='outreach-timeout'?'previous_attempt_delivery_unknown':'already_sent');assert.equal(callsRead().filter(c=>c.method==='sendMessage').length,3)
      assert.ok(!r.output.includes('PRIVATE_TOKEN'))
    }else{
      const r=await launch('install-bank-grace-fix.mjs',['--backup-root',path.join(base,'backup')])
      if(kind==='success'){assert.equal(r.code,0,r.output);assert.ok(fs.readFileSync(path.join(runtime,'lib/subscriptionAccess.js'),'utf8').includes('blockedUntil + DAY'));const r2=await launch('install-bank-grace-fix.mjs',['--backup-root',path.join(base,'backup')]);assert.equal(r2.code,0,r2.output)}
      else{assert.equal(r.code,1,r.output);for(const[n,content]of original)assert.equal(fs.readFileSync(path.join(runtime,'lib',n),'utf8'),content)}
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data,'pending-joins.json'))),cards);assert.equal(fs.readFileSync(path.join(data,'prodamus-webhooks.jsonl'),'utf8'),'KEEP_FINANCIAL_HISTORY');assert.equal(fs.readFileSync(path.join(runtime,'.env'),'utf8'),env)
    console.log('PASS '+kind+': guarded code and targeted, idempotent Telegram messages')
  }finally{await new Promise(resolve=>server.close(resolve))}
}
try{for(const kind of ['success','unknown','restart-failure','health-failure','outreach','outreach-timeout'])await scenario(kind)}finally{fs.rmSync(tmp,{recursive:true,force:true})}
