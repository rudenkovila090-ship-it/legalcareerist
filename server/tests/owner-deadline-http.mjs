import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {recoveryRequestSignature} from '../lib/subscriptionRecovery.js'
import {OWNER_DEADLINE} from '../lib/ownerDeadline.js'
export async function runOwnerDeadline({root,request,hook,read,check,wait,pathToFileURL}){
  const start=Date.parse('2026-12-14T12:00:00+03:00'),old=Date.parse('2026-11-10T12:00:00+03:00')
  const targets=[['renrenrenaa','900000071','79000000071'],['kkkaterinkaa','900000072','79000000072'],['xxeniyamik','900000073','79000000073'],['vmashik','900000074','79000000074']]
  const joins=await import(pathToFileURL(path.join(root,'lib/store.js'))),bot=await import(pathToFileURL(path.join(root,'lib/botUsers.js'))),access=await import(pathToFileURL(path.join(root,'lib/subscriptionAccess.js')))
  await hook('',{clock:start});fs.writeFileSync(path.join(root,'telegram-ok'),'')
  fs.writeFileSync(path.join(root,'data/prodamus-webhooks.jsonl'),'')
  fs.writeFileSync(path.join(root,'telegram-members.json'),JSON.stringify(Object.fromEntries(targets.map(([username,id])=>[id,{status:'member',user:{id:Number(id),username,first_name:'Synthetic'}}]))))
  const cards=targets.map(([username,id,phone])=>{
    bot.touchBotUser({id,username,first_name:'Synthetic'});bot.updateBotUser(id,{phone})
    const token=joins.createPendingJoin({name:'Synthetic '+username,phone,telegram:'@'+username})
    joins.patchJoin(token,{tgUserId:id,paid:true,status:'active',nextPaymentAt:old,lastChargeFailure:{verified:true,dueAt:old},payments:[{at:old-86400000,amount:690}]});return token
  })
  const body={purpose:'community-subscription-recovery',issuedAt:start,nonce:'a'.repeat(24),operation:'schedule_owner_deadline',send:false,recipients:targets.map(([username,,phone])=>({name:'Synthetic '+username,username,phone}))}
  let r=await request('/api/internal/owner-deadline-20261220',body);check('unsigned deadline scheduling is rejected',()=>assert.equal(r.status,403))
  const signature={'X-Recovery-Signature':recoveryRequestSignature(body,'test-no-real-provider')}
  r=await request('/api/internal/owner-deadline-20261220',body,signature)
  check('four identities are verified and scheduled without sending messages or creating payments',()=>{assert.equal(r.body.results.length,4);assert.ok(r.body.results.every(item=>item.status==='scheduled'));assert.equal(r.body.deadline,OWNER_DEADLINE);assert.equal(Object.keys(read('community-owner-deadline-20261220.json')).length,4);assert.equal(joins.listJoins().filter(j=>j.ownerDeadline).length,4);assert.ok(joins.listJoins().filter(j=>j.ownerDeadline).every(j=>!j.paid&&j.payments.length===0))})
  r=await request('/api/internal/owner-deadline-20261220',body,signature)
  check('repeated schedule never duplicates the courtesy access or shifts the deadline',()=>{assert.ok(r.body.results.every(item=>item.status==='already_scheduled'));assert.equal(joins.listJoins().filter(j=>j.ownerDeadline).length,4)})
  await hook('',{clock:OWNER_DEADLINE-1});await hook('processOwnerDeadline')
  check('all four remain entitled until 20 December 23:59 Moscow',()=>assert.equal(joins.listJoins().filter(j=>j.ownerDeadline&&access.hasAccess(j,OWNER_DEADLINE-1)).length,4))
  joins.patchJoin(cards[0],{nextPaymentAt:OWNER_DEADLINE+86400000,payments:[{at:OWNER_DEADLINE-1000,amount:690,orderKey:'synthetic-renewal'}]})
  await hook('',{clock:OWNER_DEADLINE});await hook('processOwnerDeadline');await wait(100)
  const rows=read('community-owner-deadline-20261220.json'),members=JSON.parse(fs.readFileSync(path.join(root,'telegram-members.json')))
  check('current paid subscription is preserved while unpaid members are removed and unbanned',()=>{assert.equal(rows[targets[0][1]].state,'paid');assert.equal(members[targets[0][1]].status,'member');for(const [,id] of targets.slice(1)){assert.equal(rows[id].state,'closed');assert.equal(members[id].status,'left')}})
  check('expired old cards are marked closed without replacing their historical payments or cancelling Prodamus',()=>{assert.equal(joins.getJoin(cards[1]).manualAccessClosedFor,old);assert.equal(joins.getJoin(cards[1]).payments.length,1);assert.equal(fs.existsSync(path.join(root,'prodamus-stop-requests.jsonl')),false)})
  await hook('processOwnerDeadline');check('another scheduler pass preserves the results',()=>assert.equal(Object.values(read('community-owner-deadline-20261220.json')).filter(row=>row.state==='closed').length,3))
}
