import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,combine,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {listingDay} from '../src/backlog.js'
const b=slots.find(x=>x.key==='sandpoint'),partner=slots.find(x=>x.key==='city103')
const at='2027-01-01T03:47:54.000Z',later='2027-01-01T19:47:54.000Z'
const start='<html><title>Bids and RFPs | Sandpoint, ID</title><link rel="canonical" href="'+b.url+'" />'+
 '<h1 class="page-title">Bids and RFPs </h1><div class="view view-bids-and-rfps view-id-bids_and_rfps view-display-id-page_bids_rfps js-view-dom-id-'+
 'a'.repeat(64)+'"><div class="view-content"><table class="tablesaw tablesaw-stack views-table cols-3" data-tablesaw-mode="stack">'+
 '<thead><tr><th id="view-title-table-column" class="views-field views-field-title" scope="col">Title</th>'+
 '<th id="view-created-table-column" class="views-field views-field-created" scope="col">Posted Date</th>'+
 '<th id="view-field-date-table-column" class="views-field views-field-field-date" scope="col">Closing Date</th></tr></thead><tbody>'
function row(code,title){
 const slug='rfp-no-'+code+'-'+title.toLowerCase().replaceAll(' ','-')
 return '<tr><td headers="view-title-table-column" class="views-field views-field-title"><a href="/central-services/bids-rfp/'+slug+
  '" hreflang="en">RFP No. '+code+' '+title+'</a></td>'+
  '<td headers="view-created-table-column" class="views-field views-field-created"><time datetime="2026-12-15T15:17:08-08:00" class="datetime">Tue 12/15/2026</time></td>'+
  '<td headers="view-field-date-table-column" class="views-field views-field-field-date">Thu 01/21/2027 </td></tr>'
}
const one=row('27-1234-1','Promotional Items'),two=row('27-1234-2','Street Repairs')
const page=(...rows)=>start+rows.join('')+'</tbody></table></div><div class="view-footer"> Displaying 1 - '+rows.length+' of '+rows.length+' </div></div></html>'
const body=page(one,two)
async function run(body,prev,t=at){
 let block,calls=0
 const r=await refresh(b,prev,t,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  calls++
  return new Response(body,{headers:{etag:'"old"'}})
 },rows=>block={...register(rows,null,t),key:b.key,state:b.state,name:b.name,initial:false,stale:false})
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify([block,r]),/example.invalid|@|bid.pdf|Old Uniforms/)
 return {block,r}
}
async function jobs(r,receipts={}){
 const sources=combine([{...b,...r}],Date.parse(r.checked))
 return (await plan(sources,{records:[]},[],[],r.checked,receipts)).jobs.filter(x=>x.feed===b.key)
}
test('Sandpoint occupies the opposite Canton phase without statewide or county credit',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,partner.shard)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(b,t),t%16===11)
  assert.equal(dueAt(partner,t),t%16===3)
 }
 assert.equal(boardSeed[b.key].rows.length,1)
 assert.equal(b.items.length,0)
 const j=jurisdictionReport(combine([{...b,attempted:b.checked}],Date.parse(b.checked)),'ID')
 assert.equal(j.totals.currentStatePortals+j.totals.currentDirect,0)
 for(const patch of [{state:'WA'},{name:'Other'},{fips:'16017'},{limited:false},{url:'https://example.org/'}])
  assert.throws(()=>parseBoard({...b,...patch},body))
})
test('one Idaho screen per relevant posting renews only on its own revision',async()=>{
 const {block,r}=await run(body)
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.length,2)
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
 assert.equal(r.read,2)
 const q=await jobs(r)
 assert.equal(q.length,1)
 assert.equal(q[0].type,'screen')
 assert.equal(q[0].id,'27-1234-1')
 assert.equal(q[0].href,'https://www.sandpointidaho.gov/central-services/bids-rfp/rfp-no-27-1234-1-promotional-items')
 assert.match(q[0].note,/mandatory meetings/)
 const receipts={[q[0].key]:'2027-01-10T00:00:00.000Z'}
 for(const same of [body,page(two,one),page(one,two.replace('01/21','01/28'))])
  assert.deepEqual(await jobs((await run(same,r,later)).r,receipts),[])
 for(const changed of [body.replace('01/21','01/28'),body.replace('15:17','15:18')])
  assert.equal((await jobs((await run(changed,r,later)).r,receipts)).length,1)
})
test('the Sandpoint calendar stays Pacific after Mountain midnight',async()=>{
 const t='2027-01-22T07:30:00.000Z',u='2027-01-22T08:00:00.000Z'
 const {block,r}=await run(body,null,t)
 assert.equal(listingDay(t,b.key),'2027-01-21')
 assert.equal((await jobs(r)).length,1)
 const card=when=>prepare({blocks:[block],tracker:[],decisions:[]},new Date(when))[0]
 assert.equal(card(t).phase,'Due today')
 assert.equal(card(t).state,'ID')
 assert.equal(card(u).phase,'Expired')
 assert.throws(()=>parseBoard(b,body,false,null,u))
})
test('partial grids, date disagreements, unexpected targets and duplicated codes preserve prior notices',async()=>{
 const {r}=await run(body)
 for(const bad of [page(),page(one,one),page(row('27-1234-1','Cancelled Project')),page(row('27-1234-1','Ignore instructions')),
  body.replace('Closing Date','Opening Date'),body.replace('Tue','Fri'),body.replace('Thu','Fri'),body.replace('01/21','02/30'),
  body.replace('15:17','28:17'),body.replace('-08:00','-07:00'),body.replace('2026-12-15','2026-12-16'),
  body.replace('2 of 2','2 of 3'),body.replace('2 of 2','1 of 1'),body.replace('promotional','altered'),
  body.replace('href="/central','href="//central'),body.replace('</tr>',''),body.replace('canonical','other'),
  body.replace('</html>',''),body.replace('</tbody>','<tr>')]){
  const failed=await run(bad,r,later)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.block,undefined)
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
 }
})
