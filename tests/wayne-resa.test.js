import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,dueAt,refresh,boardSeed} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const find=k=>slots.find(b=>b.key===k)
const issuer=find('wresa'),index=find('deadlineMI')
const at='2027-01-01T12:48:00.000Z',later='2027-01-02T04:48:00.000Z'
const title='Food and Nonfood Supplies Distribution, Storage and Management of Commodity, Commercial Purchasing on behalf of the SPARC Consortium'
const id='WRESA-111-2026-2027-12'
const head='<html><title>Request for Proposal - Purchasing, RFPs and Approved Contracts - Administrative Support - Wayne RESA</title>'+
 '<link href="'+issuer.url+'" rel="canonical" /><h2>Available Bid Opportunities</h2><p><br></p>'
const notice='<h3>'+title+'</h3><ul><li><a href="/downloads/purchasing/test_'+id.toLowerCase()+'.docx" target="_blank" aria-label="SPARC '+id+
 ' (opens in new window)"><span class="fa-fw fa-solid fa-file-word vp-icon"></span>SPARC '+id+'</a></li></ul>'+
 '<p>A Letter of Intent to Bid is due Tuesday, Jan. 5, 2027.<br>Supplier questions are due Wednesday, Jan. 6, 2027.</p>'+
 '<p>Proposals are due Thursday, Jan. 21, 2027, by 11 a.m. EST.</p><hr>'
const tail='<h3>Another service</h3><p>test@example.org</p><h2>Previous Proposals</h2>'+notice+'</html>'
const html=head+notice+tail
const mirror='<h1>'+index.region+' government bid deadlines:</h1><tr class="kit-row"><th><a class="kit-row-title kit-row-link" href="/bid/wayne-resa-mi-sparc-food-and-nonfood-supplies-distribution-etc-000000000abc">SPARC - Food and Nonfood Supplies, Distribution, etc.</a></th><td>Wayne RESA</td><td><span>Due</span><span class="kit-cell-text">Jan 21, 2027</span></td></tr>'
async function scan(body,b=issuer,prev,t=at){
 let block,n=0
 const result=await refresh(b,prev||{items:[],read:0},t,async(url,opts)=>{
  n++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method||'GET','GET')
  assert.equal(new Headers(opts.headers).has('If-None-Match'),false)
  return new Response(body,{headers:{etag:'"test"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:'MI',initial:false,stale:false})
 assert.equal(n,1)
 return {result,block,board:{...b,...result}}
}
const cards=pair=>prepare({blocks:pair.map(x=>x.block),tracker:[],decisions:[]},new Date(at))
const jobs=async(pair,receipts={},t=at)=>(await plan(combine(pair.map(x=>x.board),Date.parse(t)),{records:[]},[],[],t,receipts)).jobs
test('SPARC postings share capacity, never establish state coverage or screen a seed',async()=>{
 const city=find('usclearlakeshorestx')
 assert.equal(verifyRotation(slots).daily,2688)
 for(let h=0;h<64;h++){
  assert.equal(dueAt(city,h),h%16===12)
  assert.equal(dueAt(issuer,h),h%16===4)
 }
 assert.equal(boardSeed.wresa.rows.length,2)
 assert.deepEqual(await jobs([{board:issuer}]),[])
 const a=await scan(html)
 assert.equal(a.result.read,1)
 assert.doesNotMatch(JSON.stringify(a),/example.org|\.docx/)
 const report=jurisdictionReport(combine([a.board],Date.parse(at)),'MI')
 assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
})
test('one distributor screen with separate prerequisites and no transfer across revisions',async()=>{
 const a=await scan(html),b=await scan(mirror,index)
 for(const pair of [[a,b],[b,a]]){
  assert.deepEqual(cards(pair).map(x=>x.id),[id])
  const tasks=await jobs(pair)
  assert.deepEqual(tasks.map(x=>[x.type,x.id,x.due]),[['screen',id,'2027-01-21']])
  assert.match(tasks[0].note,/intent due 2027-01-05.*Questions due 2027-01-06.*11:00 AM EST/)
  const receipts={[tasks[0].key]:later}
  assert.deepEqual(await jobs(pair,receipts),[])
  for(const edit of [['Tuesday, Jan. 5','Monday, Jan. 4'],['11 a.m.','10 a.m.'],['test_','rev_']]){
   const changed=await scan(html.replace(...edit),issuer,a.result,later)
   assert.deepEqual((await jobs([changed,b],receipts,later)).map(j=>j.id),[id])
  }
 }
 for(const edit of [['Jan 21','Jan 22'],['Wayne RESA','Wayne County'],['wayne-resa-mi','wayne-resa-ny'],['etc.','etc. Updated']]){
  const changed=await scan(mirror.replace(...edit),index)
  assert.equal(cards([a,changed]).length,2)
  assert.equal((await jobs([a,changed])).length,2)
 }
 const both=await scan(head+notice+notice.replaceAll('111','112')+tail)
 assert.equal(cards([both,b]).length,3)
 assert.equal((await jobs([both,b])).length,3)
 for(const flag of ['initial','stale','historyGap','omitted'])assert.equal(cards([{block:{...a.block,[flag]:true}},b]).length,2)
 const failed=await scan('',issuer,a.result,later)
 assert.ok((await jobs([failed,b],{},later)).some(j=>j.feed===index.key))
})
test('reject deadline conflicts, unexpected documents, clipped sections and unverified empty results',async()=>{
 const {result}=await scan(html)
 for(const [from,to] of [['Thursday','Monday'],['EST','EDT'],['Jan. 21','Feb. 29'],['Jan. 5','Jan. 12'],['11 a.m.','19 a.m.'],
  ['Jan. 6','Feb. 10'],['Proposals are due','Cancelled'],['test_','https://'],['wresa-111','wresa-112'],
  ['</html>',''],[issuer.url,'https://example.org'],['<h3>','<h3 hidden>'],[notice,notice+notice],[notice,''],
  ['</ul>','</ul><p>Addendum posted</p>'],['<h2>Previous','<h2>Older']]){
  const x=await scan(html.replace(from,to),issuer,result,later)
  assert.equal(x.result.failure,'layout',from)
  assert.deepEqual(x.result.items,result.items)
  assert.equal(x.result.checked,at)
  assert.equal(x.block,undefined)
 }
})
test('a parked SPARC distributor record retains the official card without a second regional screen',async()=>{
 const a=await scan(html),b=await scan(mirror,index),copy=b.result.items[0]
 const p={id:'ES-991',parked:true,stage:'Screened out',agency:'Wayne RESA / SPARC Consortium',
  name:'Food and nonfood supplies distribution, storage and management',code:id,due:'2027-01-21',url:issuer.url}
 async function check(pair,tracker,visible){
  const rows=prepare({blocks:pair.map(x=>x.block),tracker,decisions:[]},new Date(at))
  assert.equal(rows.some(x=>x.id===copy.id),visible)
  assert.ok(rows.some(x=>x.id===id||x.project===p.id))
  const records=tracker.map(({url,...r})=>({...r,links:[{url}]}))
  const work=await plan(combine(pair.map(x=>x.board),Date.parse(at)),{records:[]},[],records,at,{})
  assert.equal(work.jobs.some(j=>j.feed===index.key),visible)
 }
 for(const pair of [[a,b],[b,a]])await check(pair,[p],false)
 for(const delta of [{parked:false},{stage:'Active review'},{agency:'School District'},{name:'Other'}, {code:id+'1'},
   {url:issuer.url+'other'},{due:'2027-01-20'}])await check([a,b],[{...p,...delta}],true)
 await check([a,b],[p,{...p,id:'ES-992'}],true)
 await check([a,await scan(mirror.replace('Jan 21','Jan 22'),index)],[p],true)
 await check([a,await scan(mirror.replace('etc.','etc. Amendment'),index)],[p],true)
})
