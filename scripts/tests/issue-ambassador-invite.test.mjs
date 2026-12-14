import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'
import { spawn,execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const repo=fileURLToPath(new URL('../..',import.meta.url)),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ambassador-issue-'))
const write=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s)}
const requestId='1234567890abcdef12345678'
async function scenario(kind){
  const base=path.join(tmp,kind),runtime=path.join(base,'runtime'),data=path.join(base,'data'),bin=path.join(base,'bin'),calls=path.join(base,'calls')
  fs.mkdirSync(runtime,{recursive:true});fs.mkdirSync(data);fs.symlinkSync(data,path.join(runtime,'data'))
  const old=execFileSync('git',['show','6b66d33:server/index.js'],{cwd:repo,encoding:'utf8'})+(kind==='unknown'?'\n// changed by owner\n':'')
  write(path.join(runtime,'index.js'),kind==='unknown'?old.replace('  if (join.paid) {\n    await sendInviteLink(chatId, getJoin(token))','  if (join.paid && userDecision) {\n    await sendInviteLink(chatId, getJoin(token))'):old)
  const indexBefore=fs.readFileSync(path.join(runtime,'index.js'),'utf8')
  const initial={existing:{paid:true,tgUserId:'900000012',payments:[{amount:690,orderKey:'EXISTING_REAL_PAYMENT'}]},founder:{lifetime:true,paid:true,tgUserId:'900000099',payments:[]}}
  write(path.join(data,'pending-joins.json'),JSON.stringify(initial));write(path.join(data,'prodamus-webhooks.jsonl'),'KEEP_ORIGINAL_HISTORY')
  let blocked=false
  const server=http.createServer((_req,res)=>{
    const updated=fs.readFileSync(path.join(runtime,'index.js'),'utf8').includes('join.ambassadorInvite?.version===1 && join.ownerAccess?.active')
    if(kind==='health-failure'&&updated){if(!blocked){const data=JSON.parse(fs.readFileSync(path.join(runtime,'data/pending-joins.json')));data.newPayment={paid:true,payments:[{amount:500,orderKey:'NEW_PAYMENT'}]};write(path.join(runtime,'data/pending-joins.json'),JSON.stringify(data));blocked=true}res.statusCode=503;res.end('{}');return}
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,eventGiftRoster:1}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const envText=`PORT=${server.address().port}\nBOT_USERNAME=synthetic_bot\nTELEGRAM_BOT_TOKEN=PRIVATE_SECRET\nTELEGRAM_ADMIN_CHAT_ID=900000099\nCOMMUNITY_INVITE_LINK=https://t.me/+PRIVATE_LINK\n`
  write(path.join(runtime,'.env'),envText)
  const apps=[{name:'legalcareerist-api',pm2_env:{status:'online',exec_mode:'fork_mode',pm_exec_path:path.join(runtime,'index.js'),pm_cwd:runtime,node_args:['--env-file','.env']}}]
  write(path.join(bin,'pm2'),`#!/usr/bin/env node\nconst fs=require('node:fs'),a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(a)+'\\n');if(a[0]==='jlist')process.stdout.write(${JSON.stringify(JSON.stringify(apps))});else if(a[0]==='restart'&&${JSON.stringify(kind)}==='restart-failure'&&!fs.existsSync(${JSON.stringify(path.join(base,'once'))})){fs.writeFileSync(${JSON.stringify(path.join(base,'once'))},'x');process.exit(1)}\n`);fs.chmodSync(path.join(bin,'pm2'),0o700)
  const launch=()=>new Promise(resolve=>{const child=spawn(process.execPath,[path.join(repo,'scripts/issue-ambassador-invite.mjs'),'--backup-root',path.join(base,'backup'),'--request-id',requestId],{env:{...process.env,PATH:bin+path.delimiter+process.env.PATH}});let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.on('close',code=>resolve({code,output}))})
  try{
    let r=await launch();assert.ok(!r.output.includes('PRIVATE_SECRET')&&!r.output.includes('PRIVATE_LINK'))
    const read=()=>JSON.parse(fs.readFileSync(path.join(data,'pending-joins.json')))
    if(kind==='success'){
      assert.equal(r.code,0,r.output);const link=r.output.match(/https:\/\/t\.me\/synthetic_bot\?start=access_([a-f0-9]{24})/);assert.ok(link)
      let cards=read(),j=cards[link[1]];assert.equal(j.paid,false);assert.deepEqual(j.payments,[]);assert.equal(j.ownerAccess.until,null);assert.equal(j.tgUserId,null);assert.deepEqual(cards.existing,initial.existing);assert.deepEqual(cards.founder,initial.founder)
      r=await launch();assert.equal(r.code,0,r.output);assert.ok(r.output.includes(link[0]));cards=read();assert.equal(Object.values(cards).filter(v=>v.ambassadorInvite).length,1)
      cards[link[1]].tgUserId='900000077';write(path.join(data,'pending-joins.json'),JSON.stringify(cards));r=await launch();assert.ok(r.output.includes('ALREADY_USED'));assert.ok(!r.output.includes(link[0]))
    }else{
      assert.equal(r.code,1,r.output);assert.equal(fs.readFileSync(path.join(runtime,'index.js'),'utf8'),indexBefore)
      if(kind==='unknown')assert.deepEqual(read(),initial)
      else{assert.deepEqual(read().existing,initial.existing);if(kind==='health-failure')assert.equal(read().newPayment.payments[0].orderKey,'NEW_PAYMENT')}
    }
    assert.equal(fs.readFileSync(path.join(runtime,'.env'),'utf8'),envText);assert.equal(fs.readFileSync(path.join(data,'prodamus-webhooks.jsonl'),'utf8'),'KEEP_ORIGINAL_HISTORY')
    console.log('PASS '+kind+': one free invitation, preserved payment data and founder rights')
  }finally{await new Promise(resolve=>server.close(resolve))}
}
try{for(const kind of ['success','unknown','restart-failure','health-failure'])await scenario(kind)}finally{fs.rmSync(tmp,{recursive:true,force:true})}
