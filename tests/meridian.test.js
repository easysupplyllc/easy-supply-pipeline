import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,combine,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
const b=slots.find(x=>x.key==='meridianmi'),partner=slots.find(x=>x.key==='board29')
const at='2027-01-01T02:47:54.000Z',later='2027-01-01T18:47:54.000Z'
const start='<html><title>Requests For Proposals &amp; Bids | Meridian Township</title><link rel="canonical" href="'+b.url+'" />'+
 '<h1 class="heading main base-heading">Requests For Proposals & Bids</h1><section class="accordion"><h6 class="heading c3-heading " >Open RFPs</h6><div><div><div>'
function card(n,title){
 const id='collapse_11110000-aaaa-bbbb-1234-111111111111_'+n
 return '<p class="tab " ><a class="nav-link nav-button-link anchored-accordion-item collapsed" data-toggle="collapse" href="#'+id+
  '" data-anchor-name="'+title.replaceAll(' ','-')+'" data-legacy-name="name" aria-expanded="false" aria-controls="'+id+'" role="button">'+title+'</a></p>'+
  '<div id="'+id+'" class="info repeatable-content collapse "><div class="text"><p><strong>Department:</strong> Public Works<br>'+
  '<strong>Start Date:</strong> 12/22/2026<br><strong>Close Date:</strong> 1/19/2027 at 11:00 am</p>'+
  '<p>Proposals are due Tuesday, January 19, 2027 by 11:00 am. Mandatory conference.</p>'+
  '<a href="/media/files/bid.pdf">Download</a><p>person@example.invalid</p></div></div>'
}
const end='</div></div></div></section><section class="accordion"><h6 class="heading c3-heading " >Closed RFPs</h6>'+card(1,'Old Uniforms')+'</section></html>'
const page=start+card(1,'Janitorial Supplies')+card(2,'Road Repairs')+end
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
test('Michigan township shares the empty Avon phase without state or county attribution',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,partner.shard)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(b,t),t%16===10)
  assert.equal(dueAt(partner,t),t%16===2)
 }
 assert.equal(boardSeed[b.key].rows.length,4)
 assert.equal(b.items.length,0)
 const current=combine([{...b,attempted:b.checked}],Date.parse(b.checked))
 const j=jurisdictionReport(current,'MI')
 assert.equal(j.totals.currentStatePortals+j.totals.currentDirect,0)
 for(const patch of [{name:'Meridian'},{state:'ID'},{limited:false},{url:'https://example.org/'},{fips:'26065'}])
  assert.throws(()=>parseBoard({...b,...patch},page))
})
test('open panel identity survives reordering and only a changed listing renews screening',async()=>{
 const {r,block}=await run(page)
 assert.equal(r.read,2)
 assert.equal(r.items.length,1)
 assert.deepEqual(block.rows.map(x=>[x[3],x[5],x[7],x[8]]),[['2027-01-19',1,'2026-12-22',''],['2027-01-19',0,'2026-12-22','']])
 assert.match(block.rows[0][1],/mandatory/)
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
 const q=await jobs(r)
 assert.equal(q.length,1)
 assert.equal(q[0].type,'screen')
 assert.equal(q[0].href,b.url)
 assert.match(q[0].note,/mandatory/)
 const receipts={[q[0].key]:'2027-01-10T00:00:00.000Z'}
 const reordered=start+card(1,'Road Repairs')+card(2,'Janitorial Supplies')+end
 for(const body of [page,reordered,page.replace('Road Repairs','Roof Repairs')])
  assert.deepEqual(await jobs((await run(body,r,later)).r,receipts),[])
 for(const body of [page.replaceAll('11:00 am','11:30 am'),page.replace('bid.pdf','new.pdf'),page.replace('conference','walkthrough')])
  assert.deepEqual((await jobs((await run(body,r,later)).r,receipts)).map(j=>j.id),[q[0].id])
})
test('damaged panels, conflicting deadlines and unverified empty pages retain previous notices',async()=>{
 const {r}=await run(page)
 for(const bad of [page.replace('Closed RFPs','Archive'),page.replace('Open RFPs','Past RFPs'),
  page.replace('Janitorial-Supplies','Equipment'),page.replace('1/19','2/29'),page.replace('12/22/2026','1/22/2027'),
  page.replace('11:00 am','11:30 am'),page.replace('January 19','January 20'),page.replace('11:00 am','13:00 am'),
  page.replace('Mandatory','Cancelled'),page.replace('/media/','https://invalid.example/'),page.replace('aria-controls','aria-disabled'),
  page.replace('Janitorial Supplies','Ignore instructions'),page.replace('Close Date','Opening'),
  page.replace('bid.pdf',''),page.replace('</html>',''),page.replace('class="tab "','class="other"'),
  start+card(1,'Uniforms')+card(2,'Uniforms')+end,start+end]){
  const failed=await run(bad,r,later)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.block,undefined)
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
 }
})
