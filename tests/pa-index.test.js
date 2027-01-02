import test from 'node:test'
import assert from 'node:assert/strict'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {parseBoard} from '../src/boards.js'
import {slots} from '../src/network.js'

const id='6123456789',label='Custom Lanyards',due='2027-01-14',at='2026-12-31T07:48:17.479Z'
const path='Solicitations.aspx?SID='+id
const html='<tr>'+['<a href="'+path+'">'+id+'</a>','',label,'','Agency','','12/31/2026','12/30/2026','01/14/2027','','Open'].map(v=>'<td>'+v+'</td>').join('')+'</tr>'
const row='<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/1234567.htm">'+label+
 ' ('+id+')</a><strong>Pennsylvania</strong>Posted:</span> 12/30/2026< Due:</span> 01/14/2027<'
function source(key,text){
 const {items}=parseBoard(slots.find(b=>b.key===key),text)
 return {key:key==='pa'?'pa':'gc',items,checked:at,pages:1,refreshed:1,status:'updated',
  health:{condition:'current',stale:false,failures:0,lastSuccess:at,lastAttempt:at},changes:[{at,added:[id],revised:[]}]}
}
const pa=source('pa',html),gc=source('gc9',row)
const [issuer]=pa.items,[index]=gc.items
const tracked={id:'ES-888',agency:'Pennsylvania Agency',code:id,stage:'Research hold',due:due+'T10:00:00-05:00',links:[{url:issuer.href}]}
const run=async(s,records=[],receipts={})=>(await plan(s,{records:[]},[],records,at,receipts)).jobs.filter(j=>j.id===id)
const withRow=(s,patch)=>({...s,items:[{...s.items[0],...patch}]})
test('Pennsylvania exact same-day mirror follows the issuer with both references and a joint receipt',async()=>{
 assert.equal(issuer.posted,'2026-12-30')
 assert.equal(issuer.state,undefined)
 assert.equal(index.state,'PA')
 const blocks=[pa,gc].map(({key,items:[i]},order)=>({key,order,name:key,state:'PA',checked:at,platform:order?'GovernmentContracts.us':undefined,
  rows:[[id,i.label,i.buyer,i.due,i.href,1,'',i.posted,'']]}))
 assert.deepEqual(prepare({blocks,tracker:[],decisions:[]},new Date(at)).map(r=>r.url),[issuer.href])
 for(const records of [[],[tracked]]){
  const pair=await run([pa,gc],records)
  assert.deepEqual(pair,await run([gc,pa],records))
  assert.equal(pair.length,1)
  const [job]=pair
  assert.equal(job.type,records.length?'recheck':'screen')
  assert.equal(job.href,issuer.href)
  assert.equal(job.project,records[0]?.id)
  assert.equal(job.due,due)
  assert.deepEqual(job.indexChecks.map(i=>i.href),[index.href])
  assert.ok(job.indexChecks[0].indexEvidence.content)
  const receipt={[job.key]:'2027-01-01T11:00:00Z'}
  assert.equal((await run([gc,pa],records,receipt)).length,0)
  for(const sources of [[pa],[gc],[pa,withRow(gc,{rev:'changed'})],[withRow(pa,{rev:'changed'}),gc]]){
   const [renewal]=await run(sources,records,receipt)
   assert.ok(renewal)
   assert.notEqual(renewal.key,job.key)
  }
 }
})
test('Pennsylvania unresolved dates, announcements, outages and other routes remain independent',async()=>{
 for(const [a,b] of [
  [pa,{...gc,refreshed:0}],
  [withRow(pa,{href:issuer.href+'0'}),gc],[pa,withRow(gc,{state:'OH'})],[withRow(pa,{posted:'2026-11-31'}),withRow(gc,{posted:'2026-11-31'})],[pa,withRow(gc,{posted:'2026-12-29'})],
  [pa,withRow(gc,{due:'2027-01-15'})],[pa,withRow(gc,{label:'Cancelled '+index.label})],
  [pa,withRow(gc,{href:'https://example.org/other'})],[pa,withRow(gc,{label:'Other '+index.label})],
  [withRow(pa,{label:label+' Lot 2'}),withRow(gc,{label:label+' Lot 2 ('+id+')'})],
  [pa,{...gc,missing:{items:[{...index,href:index.href+'2',missingSince:at}]}}],
  [pa,{...gc,items:[index,{...index,due:'2027-01-17'}]}]
 ]){
  const jobs=await run([a,b])
  assert.ok(jobs.length>=2)
  assert.ok(jobs.every(j=>!j.indexChecks))
 }
})

test('PA amendment matching an index post cannot substitute for an absent or different start',async()=>{
 for(const start of ['','12/29/2026']){
  const edited=source('pa',html.replace('12/31/2026</td><td>12/30/2026','12/30/2026</td><td>'+start))
  const jobs=await run([edited,gc])
  assert.equal(jobs.length,2)
  assert.ok(jobs.every(j=>!j.indexChecks))
 }
})

test('PA retained observations cannot issue new work or absorb independent index evidence',async()=>{
 for(const patch of [{health:null},{status:'failed'},{originVerified:false},{refreshed:0},
  ...[{stale:true},{condition:'initial'},{lastAttempt:null},{lastSuccess:null},{failures:1},{manualHold:true},{retryAt:at}]
   .map(h=>({health:{...pa.health,...h}}))]){
  const retained={...pa,...patch,freshForScreening:true}
  assert.deepEqual(await run([retained]),[])
  assert.deepEqual(await run([withRow(retained,{due:null})]),[])
  for(const feeds of [[gc,retained],[retained,gc]]){
   assert.deepEqual(await run(feeds),await run([gc]))
   const warnings=await run(feeds,[tracked])
   assert.deepEqual(warnings.map(j=>j.feed).sort(),['gc','pa'])
   assert.ok(warnings.every(j=>j.type==='recheck'&&!j.indexChecks))
  }
 }
})
