import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repo=fileURLToPath(new URL('../..',import.meta.url)),temp=fs.mkdtempSync(path.join(os.tmpdir(),'gift-install-'))
const packet=path.join(repo,'updates/event-community-gifts'),manifest=JSON.parse(fs.readFileSync(path.join(packet,'manifest.json')))
const write=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes)}
for(const entry of manifest.files){
  let deployed
  if(entry.edits){deployed=execFileSync('git',['show',manifest.baseCommit+':server/'+entry.path],{cwd:repo,encoding:'utf8'});for(const [before,after]of entry.edits){assert.equal(deployed.split(before).length,2);deployed=deployed.replace(before,after)}}
  else deployed=fs.readFileSync(path.join(packet,'server',entry.path),'utf8')
  assert.equal(deployed,fs.readFileSync(path.join(repo,'server',entry.path),'utf8'),'deployment package must match tested source: '+entry.path)
}
async function scenario(kind,linked=false,rosterMode=false,baseCommit=manifest.baseCommit){
  const label=(rosterMode?'roster-':'')+(baseCommit!==manifest.baseCommit?'upgrade-':'')+(linked?'linked-'+linked+'-':'')+kind
  const root=path.join(temp,label),runtime=path.join(root,'runtime'),bin=path.join(root,'bin'),calls=path.join(root,'calls.jsonl')
  write(path.join(runtime,'package.json'),'{"type":"module"}')
  const before=[]
  for(const entry of manifest.files){
    let bytes=null
    try{bytes=execFileSync('git',['show',baseCommit+':server/'+entry.path],{cwd:repo,stdio:['ignore','pipe','ignore']})}catch{}
    if(bytes)write(path.join(runtime,entry.path),bytes)
    before.push({file:path.join(runtime,entry.path),bytes})
  }
  if(kind==='unknown-code'){const row=before.find(f=>f.file.endsWith('/lib/prodamus.js'));fs.appendFileSync(row.file,'\n// unrecognized owner change\n');row.bytes=fs.readFileSync(row.file)}
  const dataRoot=linked?path.join(root,'persistent data'):path.join(runtime,'data'),dataAlias=path.join(runtime,'data')
  fs.mkdirSync(dataRoot,{recursive:true})
  if(linked)fs.symlinkSync(linked==='relative'?path.relative(runtime,dataRoot):dataRoot,dataAlias,'dir')
  const dataFile=path.join(dataRoot,'pending-joins.json'),leads=path.join(dataRoot,'event-leads.json'),grants=path.join(dataRoot,'community-event-redemptions.json'),config=path.join(dataRoot,'community-event-campaigns.json'),envFile=path.join(runtime,'.env')
  const financial=JSON.stringify({existing:{paid:true,lifetime:true,payments:[{amount:1770,orderKey:'EXISTING_REAL_PAYMENT'}]}})
  write(dataFile,financial);write(leads,JSON.stringify({privateTicket:{email:'private@example.invalid',status:'paid',amount:3990}}));write(grants,JSON.stringify({issued:{telegramId:'900000011',activatedAt:1796828700000,until:1802185500000}}))
  const issued=fs.readFileSync(grants),originalLeads=fs.readFileSync(leads)
  write(path.join(dataRoot,'prodamus-webhooks.jsonl'),'IMMUTABLE_FINANCIAL_JOURNAL')
  const other={id:'other',code:'OTHER',active:true}
  write(config,JSON.stringify({other,...(kind==='paused'?{[manifest.campaign.id]:{...manifest.campaign,active:false}}:{})}))
  const originalLink=linked?fs.readlinkSync(dataAlias):null
  const alternateData=path.join(root,'alternate data')
  if(kind==='data-link-change'){fs.mkdirSync(alternateData);write(path.join(alternateData,'do-not-touch'),'keep')}
  if(kind==='dangling-data'){fs.unlinkSync(dataAlias);fs.symlinkSync(path.join(root,'missing data'),dataAlias,'dir')}
  let sawDisabled=false,injected=false
  const rosterFile=path.join(dataRoot,'community-event-attendees.json')
  const server=http.createServer((req,res)=>{
    if(req.url==='/api/internal/event-gift-roster'){
      let bytes='';req.on('data',b=>bytes+=b);req.on('end',()=>{
        if(kind==='enable-failure'){res.statusCode=503;res.end('{}');return}
        const body=JSON.parse(bytes),key=crypto.createHmac('sha256','PRIVATE_PAYMENT_SECRET').update('community-subscription-recovery-admin-v1').digest()
        assert.equal(req.headers['x-recovery-signature'],crypto.createHmac('sha256',key).update(bytes).digest('hex'))
        assert.equal(body.send,false);const rows=JSON.parse(fs.readFileSync(rosterFile))
        for(const id of body.ids)if(rows[id].installPending){rows[id].approved=true;delete rows[id].installPending}
        write(rosterFile,JSON.stringify(rows));res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,approved:body.ids.length}))
      });return
    }
    const source=fs.readFileSync(path.join(runtime,'index.js'),'utf8'),rosterUpdated=source.includes('eventGiftRoster:1')
    const updated=manifest.eventGiftRoster===1?rosterUpdated:source.includes('eventCommunityGifts:1')
    if(updated&&JSON.parse(fs.readFileSync(config))[manifest.campaign.id]?.active===false)sawDisabled=true
    if(kind==='health-failure'&&updated){if(!injected){write(dataFile,JSON.stringify({newPayment:{amount:500,orderKey:'NEW_PAYMENT_DURING_RESTART'}}));injected=true}res.statusCode=503;res.end('{}');return}
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,eventGiftRoster:rosterUpdated?1:undefined,eventCommunityGifts:source.includes('eventCommunityGifts:1')?1:undefined,eventTicketDelivery:1,subscriptionExpiry:3,automaticProviderCancellation:false,autoExclude:true,graceDays:4,subscriptionAutomation:1}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port
  const envText=`PORT=${port}\nTELEGRAM_BOT_TOKEN=PRIVATE_BOT_SECRET\nPRODAMUS_SECRET_KEY=PRIVATE_PAYMENT_SECRET\nCOMMUNITY_INVITE_LINK=https://t.me/+PRIVATE_INVITE\nTELEGRAM_ADMIN_CHAT_ID=900000099\nCOMMUNITY_CHAT_ID=-100900000001\n`
  write(envFile,envText)
  if(kind.startsWith('webhook'))fs.appendFileSync(envFile,'TELEGRAM_POLLING=0\nTELEGRAM_WEBHOOK_SECRET=PRIVATE_WEBHOOK_SECRET\n')
  const apps=[{name:'legalcareerist-api',pm2_env:{status:'online',exec_mode:'fork_mode',pm_exec_path:path.join(runtime,'index.js'),pm_cwd:runtime,node_args:['--env-file','.env']}}]
  if(kind==='shared-runtime')apps.push({...apps[0],name:'another-worker'})
  write(path.join(bin,'pm2'),`#!/usr/bin/env node
const fs=require('node:fs'),a=process.argv.slice(2);fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(a)+'\\n');
if(a[0]==='jlist')process.stdout.write(${JSON.stringify(JSON.stringify(apps))});
else{
 if(!['stop','restart'].includes(a[0])||a[1]!=='legalcareerist-api')process.exit(2);
 if(a[0]==='restart'&&${JSON.stringify(kind)}==='restart-failure'&&!fs.existsSync(${JSON.stringify(path.join(root,'failed-once'))})){fs.writeFileSync(${JSON.stringify(path.join(root,'failed-once'))},'1');process.exit(1)}
 if(a[0]==='stop'&&${JSON.stringify(kind)}==='env-change'&&!fs.existsSync(${JSON.stringify(path.join(root,'env-change'))})){fs.writeFileSync(${JSON.stringify(path.join(root,'env-change'))},'1');fs.appendFileSync(${JSON.stringify(envFile)},'OWNER_CHANGE=preserve\\n')}
 if(a[0]==='stop'&&${JSON.stringify(kind)}==='data-link-change'&&!fs.existsSync(${JSON.stringify(path.join(root,'data-change'))})){fs.writeFileSync(${JSON.stringify(path.join(root,'data-change'))},'1');fs.unlinkSync(${JSON.stringify(dataAlias)});fs.symlinkSync(${JSON.stringify(alternateData)},${JSON.stringify(dataAlias)},'dir')}
}
`);fs.chmodSync(path.join(bin,'pm2'),0o700)
  const stub=path.join(root,'stub.mjs')
  write(stub,`const real=globalThis.fetch;globalThis.fetch=(u,options)=>{const url=new URL(String(u));if(url.hostname==='127.0.0.1')return real(u,options);if(url.hostname!=='api.telegram.org')throw Error('forbidden outbound');const method=url.pathname.split('/').at(-1);if(!['getMe','getWebhookInfo','getChatMember'].includes(method))throw Error('installer must never send messages or charge');return Promise.resolve(Response.json({ok:true,result:method==='getMe'?{id:900999001,username:'synthetic_bot'}:method==='getWebhookInfo'?${JSON.stringify(kind.startsWith('webhook')?{url:'https://legalcareerist.ru/api/telegram/webhook',allowed_updates:kind==='webhook'?['message','callback_query','chat_join_request']:['message']}:{url:''})}:{status:'administrator',can_invite_users:true,can_restrict_members:${kind!=='no-rights'}}}))};`)
  let installer=path.join(repo,'scripts/install-event-community-gifts.mjs'),rosterKey
  if(rosterMode){
    const release=path.join(root,'release');fs.cpSync(packet,path.join(release,'updates/event-community-gifts'),{recursive:true})
    for(const file of ['install-event-community-gifts.mjs','lib/bot-runtime-settings.mjs','lib/event-gift-roster-import.mjs'])write(path.join(release,'scripts',file),fs.readFileSync(path.join(repo,'scripts',file)))
    installer=path.join(release,'scripts/install-event-community-gifts.mjs')
    const input={version:1,campaignId:manifest.campaign.id,eventSlug:manifest.campaign.eventSlug,approvalSource:'owner_screenshots_20261209',rows:[{id:'jazz2-sheet-900',name:'Private Synthetic Invite',usernames:[],sourceRows:[900]}]}
    const key=crypto.randomBytes(32),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from('legalcareerist-event-roster-v1'))
    const encrypted=Buffer.concat([cipher.update(JSON.stringify(input)),cipher.final()]);rosterKey=key.toString('hex')
    write(path.join(release,'updates/event-community-gifts/owner-roster.enc.json'),JSON.stringify({version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:encrypted.toString('base64')}))
  }
  const install=()=>new Promise(resolve=>{
    const child=spawn(process.execPath,[installer,'--backup-root',path.join(root,'backups'),...(rosterMode?['--roster-key',kind==='bad-key'?'0'.repeat(64):rosterKey]:[])],{env:{...process.env,PATH:bin+path.delimiter+process.env.PATH,NODE_OPTIONS:'--import '+stub}})
    let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);child.on('close',code=>resolve({code,output}))
  })
  try{
    let result=await install()
    for(const secret of ['PRIVATE_BOT_SECRET','PRIVATE_PAYMENT_SECRET','PRIVATE_WEBHOOK_SECRET','PRIVATE_INVITE','private@example.invalid','Private Synthetic Invite',...(rosterKey?[rosterKey]:[])])assert.equal(result.output.includes(secret),false,result.output)
    if(['success','paused','webhook'].includes(kind)){
      assert.equal(result.code,0,result.output);assert.ok(result.output.includes('EVENT_COMMUNITY_GIFTS_INSTALLED'));assert.equal(JSON.parse(fs.readFileSync(config))[manifest.campaign.id].active,kind!=='paused');assert.ok(sawDisabled)
      for(const entry of manifest.files){if(entry.edits)for(const[,after]of entry.edits)assert.ok(fs.readFileSync(path.join(runtime,entry.path),'utf8').includes(after));else assert.deepEqual(fs.readFileSync(path.join(runtime,entry.path)),fs.readFileSync(path.join(packet,'server',entry.path)))}
      const commands=fs.readFileSync(calls,'utf8');result=await install();assert.equal(result.code,0,result.output);assert.equal(fs.readFileSync(calls,'utf8').slice(commands.length).includes('restart'),false)
      if(rosterMode){const rows=JSON.parse(fs.readFileSync(rosterFile));assert.equal(rows['jazz2-sheet-900'].approved,true);assert.equal(rows['jazz2-sheet-900'].telegramId,undefined);assert.equal(Object.keys(rows).length,1);assert.equal(JSON.parse(result.output.split('EVENT_COMMUNITY_GIFTS_INSTALLED ')[1]).organizerApproved,1)}
    }else{
      assert.equal(result.code,1,result.output)
      if(kind!=='enable-failure')for(const row of before)assert.deepEqual(fs.existsSync(row.file)?fs.readFileSync(row.file):null,row.bytes,row.file)
      if(kind==='enable-failure'){assert.equal(JSON.parse(fs.readFileSync(rosterFile))['jazz2-sheet-900'].approved,false);assert.ok(fs.readFileSync(path.join(runtime,'index.js'),'utf8').includes('eventGiftRoster:1'))}
      if(kind==='health-failure'){assert.equal(JSON.parse(fs.readFileSync(dataFile)).newPayment.orderKey,'NEW_PAYMENT_DURING_RESTART');assert.equal(JSON.parse(fs.readFileSync(config))[manifest.campaign.id].active,false)}
      if(['unknown-code','no-rights','shared-runtime','webhook-missing-updates','dangling-data'].includes(kind))assert.equal(fs.readFileSync(calls,'utf8').includes('["stop"'),false)
      if(kind==='data-link-change'){assert.ok(result.output.includes('DATA_DIRECTORY_CHANGED_DURING_INSTALL'),result.output);assert.deepEqual(fs.readdirSync(alternateData),['do-not-touch']);assert.equal(fs.realpathSync(dataAlias),alternateData)}
      if(kind==='restart-failure'){
        // A failed first attempt leaves a disabled pending campaign; retry enables it only after health succeeds.
        assert.equal(JSON.parse(fs.readFileSync(config))[manifest.campaign.id].active,false)
        result=await install();assert.equal(result.code,0,result.output);assert.equal(JSON.parse(fs.readFileSync(config))[manifest.campaign.id].active,true)
      }
    }
    assert.deepEqual(fs.readFileSync(grants),issued);assert.deepEqual(fs.readFileSync(leads),originalLeads)
    assert.equal(fs.readFileSync(path.join(dataRoot,'prodamus-webhooks.jsonl'),'utf8'),'IMMUTABLE_FINANCIAL_JOURNAL')
    if(kind!=='health-failure')assert.equal(fs.readFileSync(dataFile,'utf8'),financial)
    assert.equal(fs.readFileSync(envFile,'utf8'),envText+(kind.startsWith('webhook')?'TELEGRAM_POLLING=0\nTELEGRAM_WEBHOOK_SECRET=PRIVATE_WEBHOOK_SECRET\n':'')+(kind==='env-change'?'OWNER_CHANGE=preserve\n':''))
    assert.deepEqual(JSON.parse(fs.readFileSync(config)).other,other)
    assert.equal(fs.existsSync(path.join(runtime,'.event-community-gifts-install.lock')),false)
    if(linked&&!['dangling-data','data-link-change'].includes(kind)){assert.equal(fs.readlinkSync(dataAlias),originalLink);assert.equal(fs.realpathSync(dataAlias),dataRoot)}
    console.log('PASS event gift installer '+label+': guarded code and campaign, preserved money/access/env; no messages or charges')
  }finally{await new Promise(resolve=>server.close(resolve))}
}
try{
  for(const kind of ['success','paused','unknown-code','restart-failure','health-failure','env-change','no-rights','shared-runtime','webhook','webhook-missing-updates'])await scenario(kind)
  await scenario('success','absolute');await scenario('success','relative');await scenario('paused','absolute')
  await scenario('restart-failure','absolute');await scenario('health-failure','relative')
  await scenario('data-link-change','absolute');await scenario('dangling-data','absolute')
  await scenario('success','relative',false,'d75ce18acd8aa54af5134127fcf3b3523927c40b')
  await scenario('success','absolute',true,'d75ce18acd8aa54af5134127fcf3b3523927c40b')
  await scenario('restart-failure','absolute',true);await scenario('health-failure','relative',true)
  await scenario('bad-key','absolute',true);await scenario('enable-failure','relative',true)
}finally{fs.rmSync(temp,{recursive:true,force:true})}
