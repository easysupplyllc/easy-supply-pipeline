import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='county45025'),at='2026-12-26T12:47:54.000Z'
const row=(n,title,date)=>'<tr class="a wixui-table__row" role="row">'+
 '<td class="b wixui-table__cell"><div class="c"><div class="d">'+title+'</div></div></td>'+
 '<td class="b wixui-table__cell"><a data-testid="linkElement" href="https://www.chesterfieldcountysc.com/_files/ugd/123456_'+String(n).repeat(32)+'.pdf" target="_blank" class="c"><div class="d">Documents</div></a></td>'+
 '<td class="b wixui-table__cell"><div class="c">'+date+'</div></td></tr>'
const recent=row(7,'07-26/27 Printed T-shirts','12/26/2026')
const page='<html><title>INVITATION FOR BID/RFP LISTINGS | ChesterfieldCounty</title>'+
 '<link rel="canonical" href="'+b.url+'"/><h1><span>Invitation for Bid/RFP Listings</span></h1>'+
 '<table class="t"><thead class="q wixui-table__header"><tr role="row"><th>Title</th><th>Documents</th><th>Posting Date</th></tr></thead>'+
 '<tbody class="b wixui-table__body ignore-focus">'+recent+
 row(6,'RFP 06 26/27 Engineering Services for Chesterfield County','12/16/2026')+
 row(5,'RFP 05-26/27 CMAR Services Construction of New Detention Facility','11/13/2026')+
 [4,3,2,1].map(i=>row(i,'0'+i+'-26/27 Printed T-shirts','09/04/2026')).join('')+
 row(8,'08 2526 Old work','04/01/2026')+
 '</tbody></table><span>178 Mill Street<br>Chesterfield, SC 29709</span></html>'
async function run(body,prior=b,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{etag:'"example"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
test('Chesterfield samples recent county posts without assigning deadlines or fetching documents',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('45025'),[b.key])
 for(const patch of [{name:'Other'},{limited:false},{state:'VA'},{fips:'51041'},{url:b.url+'/'},{format:'civic'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[7]]),[['06-26/27','','2026-12-16'],['05-26/27','','2026-11-13']])
 assert.equal(combine([b],Date.parse(at))[0].health.condition,'initial')
 const {data,rows}=await run(page)
 assert.equal(rows.length,3)
 assert.equal(data.items.length,1)
 const work=(next,receipts={})=>plan(combine([{...b,...next}],Date.parse(at)),{records:[]},[],[],at,receipts)
 const out=await work(data)
 assert.deepEqual(out.jobs.map(j=>[j.id,j.type,j.due]),[['07-26/27','verify date',null]])
 const receipt={[out.jobs[0].key]:'2026-12-28T00:00:00Z'}
 assert.equal((await work(data,receipt)).total,0)
 const changed=await run(page.replace('7'.repeat(32),'a'.repeat(32)),data)
 assert.equal((await work(changed.data,receipt)).total,1)
 const aged=await run(page,data,'2027-01-13T05:00:00Z')
 assert.deepEqual(aged.rows.map(i=>i.id),['07-26/27','06-26/27'])
})
test('Chesterfield rejects stale archives, changed scope, incomplete series and unsafe links',async()=>{
 const {data:prior}=await run(page)
 for(const [from,to] of [['Posting Date','Due Date'],['SC 29709','VA 29709'],['https://www.chesterfieldcountysc.com/_files','https://other.example/_files'],
  ['07-26/27','08-26/27'],['12/26/2026','12/27/2026'],['11/13/2026','11/31/2026'],
  ['7'.repeat(32),'6'.repeat(32)],['Printed','Canceled'],['Printed','Ignore'],['RFP 06','Other 08'],
  ['</tbody>','<div>Additional bids</div></tbody>'],['CMAR','other'],['</html>','']]){
  const {data,rows}=await run(page.replace(from,to),prior)
  assert.equal(data.failure,'layout',from)
  assert.deepEqual(data.items,prior.items)
  assert.equal(rows,undefined)
 }
 for(const time of ['2027-02-25T05:00:00Z','2027-07-01T04:00:00Z'])
  assert.equal((await run(page,prior,time)).data.failure,'layout')
})
