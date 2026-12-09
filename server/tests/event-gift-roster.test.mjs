import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEventGiftRoster, approvedRosterEntry, rosterStartToken } from '../lib/eventGiftRoster.js'
import { EVENT_GIFT_CAMPAIGN as campaign, giftEventSource, paidEventTicket } from '../lib/eventGiftPolicy.js'
import { createEventCommunityGifts } from '../lib/eventCommunityGifts.js'
const at=Date.parse('2026-12-09T15:00:00+03:00'),id='900000061'
const entry=(n,extra={})=>({id:'jazz2-sheet-'+n,version:1,campaignId:campaign.id,eventSlug:campaign.eventSlug,approvalSource:'owner_screenshots_20261209',approved:true,approvedAt:at-1000,name:'Synthetic Guest',usernames:['synthetic_'+n],claimToken:String(n).padStart(24,'0'),linkedTicketTokens:[],...extra})
function fixture(rows){
 let data=Object.fromEntries(rows.map(row=>[row.id,structuredClone(row)])),records={}
 const joins=[],sent=[],removed=[]
 const store={load:()=>structuredClone(data),save:value=>data=structuredClone(value),all:()=>Object.values(structuredClone(data))}
 const redeem={load:()=>structuredClone(records),save:value=>records=structuredClone(value)}
 let time=at
 const roster=createEventGiftRoster({store,redemptions:()=>Object.values(records),now:()=>time})
 const tickets=[]
 const app=createEventCommunityGifts({campaigns:{all:()=>[campaign]},redemptions:redeem,listTickets:()=>roster.sources(tickets),listJoins:()=>joins,
   createJoin:values=>{const token=String(joins.length+1).padStart(24,'a');joins.push({...values,token,paid:false});return token},patchJoin:(token,values)=>Object.assign(joins.find(j=>j.token===token),values),
   inviteUrl:()=>'',send:async(...args)=>{sent.push(args);return true},membership:async()=> 'in',remove:async tg=>{removed.push(tg);return true},releaseBan:async()=>true,createPaymentLink:async()=>'',now:()=>time})
 return{store,roster,app,tickets,joins,sent,removed,user:{id,username:'@synthetic_20',firstName:'Synthetic',consentAt:at-1000},time:value=>time=value}
}
test('organizer approval qualifies independently of payments and does not invent a ticket payment',()=>{
 const f=fixture([entry(20)]);assert.equal(f.roster.claim(f.user).matched,true)
 const source=f.roster.sources([])[0]
 assert.equal(approvedRosterEntry(source.rosterApproval),true);assert.equal(paidEventTicket(source,campaign),false);assert.equal(giftEventSource(source,campaign),true)
 const result=f.app.activate(campaign.code,f.user);assert.equal(result.row.evidenceSource,'organizer_roster');assert.equal(f.joins[0].paid,false);assert.deepEqual(f.joins[0].payments,[])
 assert.equal(result.row.activatedAt,at);assert.equal(f.tickets.length,0)
})
test('equal full names with different owner-approved aliases remain different people',()=>{
 const f=fixture([entry(20),entry(29)])
 f.roster.claim(f.user);const first=f.app.activate(campaign.code,f.user)
 const other={...f.user,id:'900000062',username:'@synthetic_29'};f.roster.claim(other);const second=f.app.activate(campaign.code,other)
 assert.notEqual(first.row.id,second.row.id);assert.equal(f.app.list().length,2)
 assert.notEqual(first.row.beneficiaryId,second.row.beneficiaryId)
})
test('full name, unverified contacts and partial username never grant organizer access',()=>{
 const f=fixture([entry(20)])
 assert.equal(f.roster.claim({...f.user,username:'@stranger',firstName:'Synthetic Guest',email:'looks-like@example.invalid'}).matched,false)
 assert.equal(f.roster.claim({...f.user,username:'@synthetic_20_extra'}).matched,false)
 assert.equal(f.app.activate(campaign.code,f.user).error,'paid_ticket_not_linked')
})
test('private invitation admits guests without usernames, pins Telegram once and survives a username change',()=>{
 const row=entry(20,{usernames:[]}),f=fixture([row])
 assert.equal(f.roster.claim(f.user,'f'.repeat(24)).error,'unknown_roster_link')
 assert.equal(f.roster.claim(f.user,row.claimToken).matched,true)
 const original=f.app.activate(campaign.code,f.user).row;f.time(at+86400000)
 assert.equal(f.roster.claim({...f.user,username:'@changed'}).matched,true)
 assert.equal(f.app.activate(campaign.code,f.user).row.until,original.until)
 assert.equal(f.roster.claim({...f.user,id:'900000062'},row.claimToken).error,'roster_already_bound')
 assert.equal(rosterStartToken('guest_'+row.claimToken),row.claimToken)
})
test('already consumed paid ticket and organizer approval cannot grant the same person a second period',()=>{
 const row=entry(20,{linkedTicketTokens:['b'.repeat(24)]}),f=fixture([row])
 f.tickets.push({token:'b'.repeat(24),number:1,kind:'registration',eventSlug:campaign.eventSlug,status:'paid',amount:2490,tgUserId:id})
 f.roster.claim(f.user);const first=f.app.activate(campaign.code,f.user).row
 assert.equal(first.evidenceSource,'paid_ticket')
 f.tickets[0].tgUserId='900000062'
 assert.equal(f.app.activate(campaign.code,{...f.user,id:'900000062'}).error,'ticket_already_used')
 assert.equal(f.roster.claim({...f.user,id:'900000062'},row.claimToken).error,'roster_already_bound')
})
test('ambiguous aliases, missing consent and revoked organizer rows fail closed',()=>{
 const f=fixture([entry(20),entry(29,{usernames:['synthetic_20']})])
 assert.equal(f.roster.claim(f.user).error,'ambiguous_roster_identity')
 assert.equal(f.roster.claim({...f.user,consentAt:null}).error,'consent_required')
 const revoked=fixture([entry(20,{approved:false})]);assert.equal(revoked.roster.claim(revoked.user).error,'roster_not_approved')
})
test('pending import is enabled inside one process without resetting bindings or reactivating withdrawn entries',()=>{
 const f=fixture([entry(20,{approved:false,installPending:true}),entry(29,{approved:false})])
 assert.equal(f.roster.claim(f.user).error,'roster_not_approved')
 assert.throws(()=>f.roster.enablePending(['jazz2-sheet-20','missing']))
 assert.equal(f.store.all()[0].approved,false)
 assert.equal(f.roster.enablePending(['jazz2-sheet-20','jazz2-sheet-29']).approved,1)
 f.roster.claim(f.user);f.roster.enablePending(['jazz2-sheet-20']);assert.equal(f.store.all()[0].telegramId,id)
 assert.equal(f.store.all()[1].approved,false)
})
test('a roster guest gets the same reminder and exact expiry as a ticket buyer',async()=>{
 const f=fixture([entry(20)]);f.roster.claim(f.user);const row=f.app.activate(campaign.code,f.user).row
 await f.app.process();f.time(row.until-86400000);await f.app.process()
 assert.equal(f.sent.filter(args=>args[1]==='ending').length,1)
 f.time(row.until);await f.app.process();assert.deepEqual(f.removed,[id]);assert.equal(f.joins[0].paid,false)
})
