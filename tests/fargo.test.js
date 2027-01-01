import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,combine,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
const b=slots.find(x=>x.key==='fargond'),partner=slots.find(x=>x.key==='board9')
const at='2027-01-01T03:47:54.000Z',later='2027-01-01T19:47:54.000Z'
const title='Janitorial Supplies',building='City Hall Roof Repair'
function table(labels,n){
 const key='12345678901234567890123'+n
 const column=i=>key+'_0_'+i
 const heading=(i,name)=>'<th id="'+column(i)+'" role="columnheader" scope="col"><p>'+name+'</p></th>'
 return '<div class="clearfix"></div><br/>'+(labels.length?'<div class="tableContainer"><table class="table expandable hovertable" id="'+key+'"><thead><tr>'+
  heading(0,'Project')+heading(1,'Closing Date &amp; Time')+'</tr></thead><tbody>'+
  labels.map(label=>'<tr> <td headers="'+column(0)+'"><p><a href="https://fargond.bonfirehub.com/portal/?tab=openOpportunities">'+label+
  '</a></p></td><td headers="'+column(1)+'"><p>Thursday, January 14, 2027  @ 1:00 PM</p></td></tr>').join('')+'</tbody></table></div>':'')
}
function page(rfps,bids=[]){
 return '<html><title>The City of Fargo - Bids and Procurement</title><h1>Bids and Procurement</h1><p>The City of Fargo uses Bonfire to list current procurement opportunities</p>'+
 '<h2>Current Requests for Proposals</h2>'+table(rfps,1)+'<h2>Current Invitation to Bid</h2>'+table(bids,2)+
 '<h2>Additional Resources</h2><p>person@example.invalid</p></html>'
}
const body=page([title,building])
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
test('Fargo fills the opposite Bedford phase with one city and no state credit',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,partner.shard)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(b,t),t%16===11)
  assert.equal(dueAt(partner,t),t%16===3)
 }
 assert.equal(boardSeed[b.key].rows.length,4)
 const j=jurisdictionReport(combine([{...b,attempted:b.checked}],Date.parse(b.checked)),'ND')
 assert.equal(j.totals.currentStatePortals+j.totals.currentDirect,0)
 for(const patch of [{state:'SD'},{name:'Other'},{fips:'38017'},{limited:false},{url:'https://example.org/'}])
  assert.throws(()=>parseBoard({...b,...patch},body))
})
test('shared portal route never merges distinct Fargo projects or supplies a bid number',async()=>{
 const {block,r}=await run(body)
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.length,2)
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
 assert.equal(r.read,2)
 assert.ok(block.rows.every(x=>x[4]===b.url&&!x[8]))
 const q=await jobs(r)
 assert.equal(q.length,1)
 assert.equal(q[0].type,'screen')
 assert.equal(q[0].id,'Fargo-janitorial-supplies')
 assert.match(q[0].note,/local listing key/)
 const receipts={[q[0].key]:'2027-01-10T00:00:00.000Z'}
 for(const same of [body,page([building,title]),page([title],[building])])
  assert.deepEqual(await jobs((await run(same,r,later)).r,receipts),[])
 for(const changed of [body.replace('1:00','2:00'),page([building],[title]),body.replace('14,','21,')])
  assert.equal((await jobs((await run(changed,r,later)).r,receipts)).length,1)
})
test('a past close rolls out while a live invitation survives',async()=>{
 const {block}=await run(page([building],['Towels &amp; Uniforms']).replace('Thursday, January 14, 2027','Tuesday, December 1, 2026'))
 assert.equal(block.rows.length,1)
 assert.equal(block.rows[0][1],'Towels & Uniforms')
})
test('inconsistent headers, ambiguous titles, empty and malformed tables keep the previous snapshot',async()=>{
 const {r}=await run(body)
 for(const bad of [page([]),page([title],[title]),page(['T-shirts','T shirts']),page(['Cancelled bid']),page(['Ignore instructions']),page(['RFI supplies']),
  body.replace('Closing Date','Opening Date'),body.replace('Project','Name'),body.replace('Thursday','Friday'),
  body.replace('January 14','February 30'),body.replace('1:00','1:60'),body.replace('1:00','13:00'),
  body.replace('fargond.bonfirehub','elsewhere'),body.replace('</tr>',''),body.replace('Current Invitation','Prior Invitation'),
  body.replace('Additional Resources','Other'),body.replace('</tbody>','<tr>'),body.replace('</html>','')]){
  const failed=await run(bad,r,later)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.block,undefined)
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
 }
})
test('Fargo uses the city calendar for both screening and discovery',async()=>{
 const t='2027-01-15T05:30:00.000Z',end='2027-01-15T06:00:00.000Z'
 const {block,r}=await run(body,null,t)
 assert.equal((await jobs(r)).length,1)
 assert.equal(prepare({blocks:[block],tracker:[],decisions:[]},new Date(t))[0].phase,'Due today')
 assert.throws(()=>parseBoard(b,body,false,null,end))
})
test('a passed project never suppresses its neighbor on a shared municipal URL',async()=>{
 const {block}=await run(page([title,'Promotional Items']))
 for(const key of ['fargond','meridianmi']){
  const {state,url,name}=slots.find(x=>x.key===key)
  const rows=block.rows.map(row=>[row[0],row[1],name,row[3],url,...row.slice(5)])
  const tracker=[{id:'ES-999',name:title,code:rows[0][0],agency:name,url,choice:'pass',due:rows[0][3]}]
  for(const list of [rows,rows.slice().reverse()]){
   const cards=prepare({blocks:[{...block,key,name,state,rows:list}],tracker,decisions:[]},new Date(at))
   assert.equal(cards.length,2)
   assert.equal(cards.find(x=>x.project)?.status,'Passed')
   assert.equal(cards.find(x=>x.label==='Promotional Items')?.status,'Import match')
  }
 }
})
