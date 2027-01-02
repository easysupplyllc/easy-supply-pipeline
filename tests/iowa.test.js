import test from 'node:test'
import assert from 'node:assert/strict'
import {extract,feeds} from '../src/markets.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {noticeChanges} from '../src/review.js'
import {listingDay} from '../src/backlog.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {stateReach,stateDiscovery} from '../scripts/state-reach.mjs'
import {impacs,iowaCards} from '../public/iowa.js'
import {prepare} from '../public/trades.js'
import {issuerNoticeHTML,noticeSearch} from '../public/directory.js'

const at='2027-01-06T22:00:00.000Z'
const stamp=t=>'/Date('+Date.parse(t)+')/'
const listing={ID:'11111111-2222-4444-8888-999999999999',BidNumber:'005-RFB-8888-2027',
 Solicitation:'Printed tote bags',AgencyName:'Example Agency',Status:'Open',IsActive:true,
 EffectiveDate:stamp('2026-12-18T20:00Z'),ExpirationDate:stamp('2027-01-06T18:59Z')}
const f=feeds.find(x=>x.key==='ia')
const read=(rows=[listing],patch={},capture)=>extract(f,JSON.stringify({sEcho:1,iTotalRecords:rows.length,aaData:rows,...patch}),capture)
const original=read().items[0]
const other={...original,href:impacs,buyer:'Iowa IMPACS · JAGGAER',state:'IA',rev:'1/6/2027, 12:59 PM CST'}
const source=(key,item)=>({key,checked:at,read:1,status:'updated',pages:1,refreshed:1,
 health:{condition:'current',stale:false,lastAttempt:at,lastSuccess:at,failures:0,manualHold:false,retryAt:null},items:[item]})
const sources=()=>[source('ia',original),source('jgDASIowa',other)]
const directory=src=>({tracker:[],version:1,blocks:src.map(s=>({
 key:s.key,name:s.key==='ia'?'Iowa DAS':other.buyer,state:'IA',initial:false,stale:false,
 ...register(s.items,null,at)
}))})
const run=(src,receipts={},t=at)=>plan(src,{records:[]},[],[],t,receipts)

test('Iowa listing counts, GUIDs and intervals must agree before replacing either view',()=>{
 for(const [rows,patch] of [[[listing],{iTotalRecords:2}],[[listing],{sEcho:2}],[[listing,listing]],
  ...[{Status:'Closed'},{IsActive:false},{ID:'-'.repeat(36)},{BidNumber:''},{Solicitation:''},
    {ExpirationDate:'unknown'},{EffectiveDate:stamp('2027-01-07T18:59Z')}].map(x=>[[{...listing,...x}]])]){
  let raw
  assert.throws(()=>read(rows,patch,r=>raw=r))
  assert.equal(raw,undefined)
 }
 assert.equal(original.close,'12:59 PM')
 const summer=read([{...listing,ExpirationDate:stamp('2027-07-07T04:05Z')}]).items[0]
 assert.equal(summer.due,'2027-07-06')
 assert.equal(summer.close,'11:05 PM')
 assert.equal(read([{...listing,ExpirationDate:stamp('2027-01-06T18:59:01Z')}]).items[0].close,undefined)
 const changed=read([{...listing,ExpirationDate:stamp('2027-01-06T19:00Z')}]).items[0]
 assert.deepEqual(noticeChanges([original],[changed]).revised,[original.id])
})

test('one verified Iowa event keeps two searchable sources and one revision-bound screen',async()=>{
 const src=sources(),d=directory(src),j=jurisdictionReport(src)
 const cards=prepare(d,new Date(at))
 assert.equal(cards.length,1)
 assert.deepEqual(cards,prepare({...d,blocks:d.blocks.toReversed()},new Date(at)))
 const [card]=cards
 assert.equal(card.url,original.href)
 assert.equal(card.phase,'Due today')
 assert.equal(card.responseTime,'12:59 PM (verify zone)')
 assert.ok(issuerNoticeHTML(card).includes(impacs))
 assert.ok(noticeSearch('IMPACS '+original.id)(card))
 const q=await run(src)
 assert.equal(q.total,1)
 const [job]=q.jobs
 assert.deepEqual([job.type,job.href,job.feed,job.mirror,job.clock],['screen',original.href,'ia',impacs,undefined])
 assert.match(job.note,/12:59 PM.*Verify.*IMPACS/)
 const receipts={[job.key]:'2027-01-07T10:00:00Z'}
 assert.equal((await run(src.toReversed(),receipts)).total,0)
 assert.equal((await run([src[0],source('jgDASIowa',{...other,rev:'Revised'})],receipts)).total,1)
 const reach=jobs=>stateReach(j,d,{jobs,total:jobs.length,version:1,day:'2027-01-06'},at).states.IA
 const ia=reach(q.jobs)
 assert.deepEqual([ia.notices,ia.repeated,ia.fit,ia.oneTask,ia.buyerLabels],[1,1,1,1,1])
 const extra={...job,feed:'jgDASIowa',buyer:other.buyer,href:impacs}
 assert.equal(reach([job,extra]).multiple,1)
 assert.equal(reach([]).unresolved,1)
 Object.defineProperty(d,'tracker',{get(){throw Error('unexpected tracker access')}})
 assert.equal(stateDiscovery(j,d,at).states.IA.notices,1)
 for(const key of ['ia','jgDASIowa'])assert.equal(listingDay('2027-01-07T05:59:00Z',key),'2027-01-06')
 assert.equal((await run(src,{},'2027-01-07T06:00:00Z')).total,0)
})

test('a conflict, removal, decision, incomplete view or hold cannot certify a shared Iowa route',async()=>{
 const src=sources(),d=directory(src)
 const pairs=(blocks,records=[])=>iowaCards(blocks,new Date(at),records).size
 for(const record of [{code:original.id},{url:original.href},{links:[{url:original.href}]}])
  assert.equal(pairs(d.blocks,[record]),0)
 for(const b of d.blocks){
  for(const patch of [{initial:true},{stale:true},{omitted:1},{historyGap:true},{state:'IL'},
   {checked:'2027-01-06T22:01:00Z'},{checked:'2027-01-06T10:00:00Z'},{rows:[...b.rows,...b.rows]}])
   assert.equal(pairs(d.blocks.map(x=>x===b?{...x,...patch}:x)),0)
 }
 for(const patch of [{due:'2027-01-07'},{close:'1:00 PM'},{posted:'2026-12-20'},
  {buyer:'Other'},{href:impacs+'&other'},{label:'Different bags'},{missingSince:at},{groups:[]}]){
  const changed=[src[0],source('jgDASIowa',{...other,...patch})]
  const {blocks}=directory(changed)
  if(patch.missingSince)blocks[1].rows[0][6]=at.slice(0,10)
  assert.equal(pairs(blocks),0,JSON.stringify(patch))
  if(!patch.missingSince&&!patch.groups)assert.equal((await run(changed)).total,2)
 }
 for(const patch of [{manualHold:true},{stale:true},{failures:1},{retryAt:at},{condition:'initial'},{lastSuccess:null},{lastAttempt:null}]){
  const rows=structuredClone(src)
  Object.assign(rows[1].health,patch)
  const jobs=(await run(rows)).jobs
  assert.ok(!jobs.some(j=>j.mirror===impacs))
  assert.deepEqual(jobs.map(j=>j.feed),['ia'])
 }
})
