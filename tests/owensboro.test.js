import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,combine,dueAt,refresh} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {countyCode,jurisdictionReport} from '../src/jurisdictions.js'

const b=slots.find(x=>x.key==='omuky'),when='2027-01-02T00:47:54.000Z'
const row=(id='26-12-100',label='Printed Tote Bags')=>{
 const link='<a href="https://omu.org/bid-request/'+id+'/">'
 return '<tr><td class="nowrap">'+link+id+'</a></td><td>'+link+label+'</a></td>'+
  '<td class="nowrap">12-18-2026</td><td class="nowrap">01-15-2027</td></tr>'
}
const other=row('26-12-102','RFP #26-12-102 Pump Repairs')
const page=(rows=row()+other)=>'<html><title>Bid Requests &#8211; Owensboro Municipal Utilities</title>'+
 '<link rel="canonical" href="https://omu.org/bid-requests/" />'+
 '<table id="bid-requests" class="tablesorter"><caption>Active Bids</caption><thead><tr>'+
 '<th>ID</th><th>Title</th><th>Posted</th><th>Deadline</th></tr></thead><tbody>'+rows+'</tbody></table></html>'
async function get(html,prior=b,at=when){
 let block
 const data=await refresh(b,prior,at,async(url,o)=>{
  assert.equal(url,b.url)
  assert.equal(o.method||'GET','GET')
  assert.equal(o.redirect,'manual')
  assert.deepEqual(o.headers,{})
  return new Response(html,{headers:{etag:'"grid"'}})
 },rows=>block={...register(rows,null,at),key:b.key,state:b.state,name:b.name,initial:false,stale:false})
 return {data,block,source:combine([{...b,...data}],Date.parse(at))[0]}
}
const jobs=async(s,t=when,r={})=>(await plan([s],{records:[]},[],[],t,r)).jobs
test('OMU alternates with an empty city, without claiming county or statewide coverage',async()=>{
 const city=slots.find(x=>x.key==='city227')
 assert.equal(b.shard,city.shard)
 for(let n=0;n<64;n++)assert.equal(+dueAt(b,n)+ +dueAt(city,n),+(n%8===0))
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(countyCode(b),undefined)
 assert.equal(boardSeed[b.key].rows.length,3)
 assert.ok(boardSeed[b.key].rows.every(r=>r[3]>when.slice(0,10)&&r[4]==='https://omu.org/bid-request/'+r[0]+'/'&&!r[5]))
 const {data,source}=await get(page())
 assert.equal(jurisdictionReport([source]).totals.currentStatePortals,0)
 assert.deepEqual(await jobs(combine([{...b,items:data.items}],Date.parse(when))[0]),[])
})
test('one current product screen survives repeats and order, and renews on deadline change',async()=>{
 const {data,source,block}=await get(page(row()+other+row()))
 assert.equal(data.read,2)
 assert.equal(block.rows.length,2)
 assert.equal(block.rows[0][7],'2026-12-18')
 const found=await jobs(source)
 assert.deepEqual(found.map(j=>[j.feed,j.type,j.id,j.due]),[['omuky','screen','26-12-100','2027-01-15']])
 assert.match(found[0].note,/addenda/)
 const held={[found[0].key]:'2027-01-12T12:00:00Z'}
 const later='2027-01-02T16:47:54.000Z'
 const next=await get(page(other+row()),data,later)
 assert.deepEqual(await jobs(next.source,later,held),[])
 const changed=await get(page().replace('01-15','01-16'),data,later)
 assert.equal((await jobs(changed.source,later,held)).length,1)
 const cards=t=>prepare({blocks:[block],tracker:[],decisions:[]},new Date(t))
 assert.equal(cards('2027-01-16T05:59:59Z')[0].phase,'Due today')
 assert.equal(cards('2027-01-16T06:00:00Z')[0].phase,'Expired')
 assert.equal(parseBoard(b,page(),true,null,'2027-01-16T05:59:59Z').read,2)
 assert.throws(()=>parseBoard(b,page(),true,null,'2027-01-16T06:00:00Z'))
})
test('OMU rejects conflicting details, off-site links, empty shells and incomplete listings atomically',async()=>{
 const {data}=await get(page())
 for(const bad of [page(''),page().slice(0,-8),page().replace('Active Bids','Closed Bids'),
  page().replace('href="https://omu.org/bid-request','href="https://example.org/bid-request'),
  page().replace('RFP #26-12-102','RFP #26-12-103'),page().replace('01-15-2027','02-29-2027'),
  page().replace('12-18-2026','01-17-2027'),page().replace('Printed','sample@example.org'),
  page(row()+row().replace('Printed','Revised')),page(other+other.replace('01-15','01-16')),
  page().replace('26-12-100','26-12-999'),page().replace('Deadline','Opening'),page().replace('<html>','<html><base>')]){
  const failed=await get(bad,data,'2027-01-02T16:47:54.000Z')
  assert.equal(failed.data.failure,'layout')
  assert.equal(failed.block,undefined)
  assert.equal(failed.data.checked,when)
  assert.deepEqual(failed.data.items,data.items)
 }
 for(const patch of [{key:'other'},{name:'City of Owensboro'},{url:b.url+'x'},{state:'IN'},{fips:'21059'}])
  assert.throws(()=>parseBoard({...b,...patch},page()))
})
