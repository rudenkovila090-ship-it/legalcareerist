import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { prepareRosterImport, decryptRoster, formatPrivateRosterInvitations } from '../lib/event-gift-roster-import.mjs'
const input={version:1,campaignId:'legal-night-jazz-2-20261209',eventSlug:'dzhazovyy-vecher-dlya-yuristov-2',approvalSource:'owner_screenshots_20261209',rows:[
 {id:'jazz2-sheet-20',name:'Synthetic Equal Guest',usernames:['synthetic_first'],sourceRows:[20]},
 {id:'jazz2-sheet-29',name:'Synthetic Equal Guest',usernames:['synthetic_second'],sourceRows:[29]},
]}
test('organizer import preserves distinct people with equal names and never merges payments by name',()=>{
 const tickets=[{token:'a',kind:'registration',eventSlug:input.eventSlug,name:'Synthetic Equal Guest',telegram:'@synthetic_first',status:'paid',amount:2490},
 {token:'b',kind:'registration',eventSlug:input.eventSlug,name:'Synthetic Equal Guest',telegram:'@unknown',status:'registered'}]
 const before=structuredClone(tickets),rows=prepareRosterImport(input,{},tickets,1796828700000)
 assert.equal(Object.keys(rows).length,2);assert.deepEqual(rows['jazz2-sheet-20'].linkedTicketTokens,['a']);assert.deepEqual(rows['jazz2-sheet-29'].linkedTicketTokens,[])
 assert.deepEqual(tickets,before);assert.notEqual(rows['jazz2-sheet-20'].claimToken,rows['jazz2-sheet-29'].claimToken)
 rows['jazz2-sheet-20'].telegramId='900000001';rows['jazz2-sheet-20'].approved=false
 const repeat=prepareRosterImport(input,rows,tickets,1796838700000)
 assert.equal(repeat['jazz2-sheet-20'].claimToken,rows['jazz2-sheet-20'].claimToken);assert.equal(repeat['jazz2-sheet-20'].telegramId,'900000001');assert.equal(repeat['jazz2-sheet-20'].approved,false)
 assert.ok(formatPrivateRosterInvitations(repeat,'synthetic_bot').includes('start=guest_'))
 const bad=structuredClone(input);bad.rows[1].usernames=['synthetic_first'];assert.throws(()=>prepareRosterImport(bad,{},tickets),/USERNAME_CONFLICT/)
})
test('encrypted roster requires the separate key and authenticated ciphertext',()=>{
 const key=crypto.randomBytes(32),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv)
 cipher.setAAD(Buffer.from('legalcareerist-event-roster-v1'))
 const bytes=Buffer.concat([cipher.update(JSON.stringify(input)),cipher.final()])
 const packet={version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:bytes.toString('base64')}
 assert.deepEqual(decryptRoster(packet,key.toString('hex')),input)
 assert.throws(()=>decryptRoster(packet,'0'.repeat(64)),/DECRYPTION_FAILED/)
 assert.throws(()=>decryptRoster({...packet,data:Buffer.from('tampered').toString('base64')},key.toString('hex')),/DECRYPTION_FAILED/)
})
