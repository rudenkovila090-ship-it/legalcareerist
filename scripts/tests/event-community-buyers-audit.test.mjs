import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { EVENT_GIFT_CAMPAIGN as campaign } from '../../server/lib/eventGiftPolicy.js'
import { auditEventCommunityBuyers,formatEventCommunityBuyers } from '../audit-event-community-buyers.mjs'

test('read-only buyer list uses actual gift policy, distinguishes missing proof and never prints private ticket tokens',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gift-buyers-audit-')),runtime=path.join(root,'runtime'),data=path.join(root,'persistent data')
  fs.mkdirSync(path.join(runtime,'lib'),{recursive:true});fs.mkdirSync(data)
  fs.symlinkSync(data,path.join(runtime,'data'))
  fs.writeFileSync(path.join(runtime,'package.json'),'{"type":"module"}')
  fs.copyFileSync(new URL('../../server/lib/eventGiftPolicy.js',import.meta.url),path.join(runtime,'lib/eventGiftPolicy.js'))
  const write=(name,value)=>fs.writeFileSync(path.join(data,name),JSON.stringify(value))
  const ticket=(number,extra={})=>({number,kind:'registration',eventSlug:campaign.eventSlug,status:'paid',amount:3990,name:'Synthetic buyer '+number,telegram:'@synthetic_'+number,...extra})
  const records={
    'private-token-1':ticket(1,{tgUserId:'900000001'}),
    'private-token-2':ticket(2),
    'private-token-3':ticket(3,{tgUserId:'900000003'}),
    'private-token-4':ticket(4,{test:true}),
    'private-token-5':ticket(5,{amount:null}),
    'private-token-6':ticket(6,{eventSlug:'yuridicheskaya-noch-dzhaza-2'}),
    'private-token-7':ticket(7,{status:'registered'}),
    'private-token-8':ticket(8,{tgUserId:'900000008',status:'attended'}),
    'private-token-9':ticket(9,{eventSlug:'different-event'}),
    'private-token-10':ticket(10,{tgUserId:'900000001'}),
  }
  write('event-leads.json',records);write('community-event-campaigns.json',{[campaign.id]:campaign})
  write('bot-users.json',{'900000001':{id:'900000001',consentAt:1796800000000,gender:'f',mailingConsent:false,username:'@synthetic_ready'}})
  write('community-event-redemptions.json',{privateRedemption:{campaignId:campaign.id,telegramId:'900000008',ticketToken:'private-token-8',until:1802000000000}})
  fs.writeFileSync(path.join(runtime,'.env'),'PRODAMUS_SECRET_KEY=PRIVATE_DO_NOT_PRINT')
  const files=fs.readdirSync(data),before=new Map(files.map(name=>[name,fs.readFileSync(path.join(data,name))]))
  try{
    const report=await auditEventCommunityBuyers(runtime,1796828700000),text=formatEventCommunityBuyers(report)
    assert.equal(report.paid,8);assert.equal(report.eligible,5);assert.equal(report.readyAccounts,1);assert.equal(report.needLink,1);assert.equal(report.needOnboarding,1);assert.equal(report.alreadyActivated,1);assert.equal(report.needReview,3);assert.equal(report.unpaid,1)
    assert.equal(report.rows[0].state,'ready');assert.equal(report.rows[0].duplicateTelegram,true)
    assert.equal(report.rows.find(r=>r.number==='5').amount,null)
    assert.equal(report.rows.find(r=>r.number==='6').state,'review');assert.equal(report.rows.find(r=>r.number==='8').state,'activated')
    for(const token of Object.keys(records))assert.equal(text.includes(token),false)
    assert.equal(text.includes('PRIVATE_DO_NOT_PRINT'),false);assert.equal(text.includes('privateRedemption'),false)
    assert.ok(text.includes('Synthetic buyer 1'));assert.ok(text.includes('нужно открыть свой билет'));assert.ok(text.includes('09.12.2026'))
    const standalone=path.join(root,'audit.mjs')
    fs.copyFileSync(new URL('../audit-event-community-buyers.mjs',import.meta.url),standalone)
    const output=execFileSync(process.execPath,[standalone,'--runtime',runtime],{encoding:'utf8'})
    assert.ok(output.includes('Synthetic buyer 1'));assert.ok(output.includes('Оплаченных регистраций сайта: 8'))
    assert.equal(output.includes('private-token-1'),false)
    assert.deepEqual(fs.readdirSync(data),files);for(const[file,bytes]of before)assert.deepEqual(fs.readFileSync(path.join(data,file)),bytes)
    write('community-event-attendees.json',Object.fromEntries([20,29].map(n=>['jazz2-sheet-'+n,{id:'jazz2-sheet-'+n,version:1,campaignId:campaign.id,eventSlug:campaign.eventSlug,approvalSource:'owner_screenshots_20261209',approved:true,approvedAt:1796800000000,name:'Synthetic Same Name',usernames:n===20?['synthetic_owner']:[],sourceRows:[n],claimToken:String(n).padStart(24,'0'),linkedTicketTokens:[]}])) )
    const organizer=await auditEventCommunityBuyers(runtime,1796828700000)
    assert.equal(organizer.organizerApproved,2);assert.equal(organizer.rows.filter(r=>r.name==='Synthetic Same Name').length,2);assert.equal(organizer.byUsername,1);assert.equal(organizer.privateInvitation,1)
    write('community-event-campaigns.json',{[campaign.id]:{...campaign,active:false}})
    assert.equal((await auditEventCommunityBuyers(runtime)).readyAccounts,0)
    write('event-leads.json',[]);await assert.rejects(auditEventCommunityBuyers(runtime),/INVALID_STORE/)
  }finally{fs.rmSync(root,{recursive:true,force:true})}
})
