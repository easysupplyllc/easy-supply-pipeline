import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,boardSeed,refresh,dueAt} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'
import {plan} from '../src/work.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
const b=slots.find(x=>x.key==='hutchks'),partner=slots.find(x=>x.key==='board3')
const at='2027-01-01T02:47:54.000Z',later='2027-01-01T18:47:54.000Z'
const widgetId='29311c7e-01d9-4e96-8917-5907980841e8'
const uuid=n=>'11111111-1111-1111-1111-'+String(n).padStart(12,'0')
function page(entries){
 const widget={widgetId,isInitialized:true,itemsUnableToRender:[],autoPopulatedContentItems:[],autoPopulatedTotalResults:entries.length}
 const state={organizations:{org:{name:'KS-Hutchinson',friendlyName:'Hutchinson, KS'}},widgets:{universal:{[widgetId]:widget}},contentItems:{}}
 let html='<html><title>Open Bids | Hutchinson, KS</title><h1 id="versionHeadLine" class="headline">Open Bids</h1>'
 for(const [n,title,packet=9] of entries){
  const id=uuid(n)
  widget.autoPopulatedContentItems.push(id)
  state.contentItems[id]={id,contentTypeName:'bid-opportunity',version:1,status:'Published',created:'2026-12-19T23:00:00Z',
   lastModified:'2026-12-20T00:00:00Z',createdBy:'person@example.invalid',
   data:{Name:{iv:title},BidPacket:{iv:[uuid(packet)]},BidResults:{iv:[]},SubmissionDeadline:{iv:'2027-01-15T20:00:00Z'}}}
  html+='<a id="content-item-title-'+widgetId+'-'+id+'" href="?contentId='+id+'" class="cp-cursor--pointer widgetTitle--link" rel="noreferrer">'+
   '<div class="cp-fieldWrapper">'+title+'</div></a></h2><div class="widgetMeta contentItem-secondary"><div class="cp-fieldWrapper">Fri, Jan 15, 2027, 2:00 p.m. CST</div></div>'
 }
 return html+'<script type="application/json" id="__PRELOADED_STATE__">'+JSON.stringify(state)+'</script></html>'
}
const one=[1,'2027-11 Janitorial Supplies'],other=[2,'2027-15 Tree Removal'],body=page([one,other])
async function run(html,prev=null,t=at){
 let calls=0,block
 const r=await refresh(b,prev,t,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method||'GET','GET')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  calls++
  return new Response(html,{headers:{etag:'"previous"'}})
 },rows=>block={...register(rows,null,t),key:b.key,state:b.state,name:b.name,stale:false,initial:false})
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify([block,r]),/example.invalid|createdBy|BidPacket|1111-000000000009/)
 return {r,block}
}
async function jobs(r,receipts={}){
 const sources=combine([{...b,...r}],Date.parse(r.checked))
 return (await plan(sources,{records:[]},[],[],r.checked,receipts)).jobs.filter(j=>j.feed===b.key)
}
test('Hutchinson is one Kansas city, sharing a phase with East Orange without portal credit',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,partner.shard)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(partner,t),t%16===2)
  assert.equal(dueAt(b,t),t%16===10)
 }
 assert.equal(boardSeed[b.key].rows.length,5)
 assert.equal(b.items.length,0)
 const j=jurisdictionReport(combine([{...b,attempted:b.checked}],Date.parse(b.checked)),'KS')
 assert.equal(j.totals.currentStatePortals+j.totals.currentDirect,0)
 for(const patch of [{name:'Other'},{state:'MI'},{fips:'20155'},{limited:false},{url:'https://example.org/'}])
  assert.throws(()=>parseBoard({...b,...patch},body))
})
test('matched public cards get a single renewable screen, with no packet or owner data',async()=>{
 const {r,block}=await run(body)
 assert.equal(r.read,2)
 assert.deepEqual(block.rows.map(x=>[x[0],x[5],x[8]]),[['2027-11',1,'2:00 p.m. CST'],['2027-15',0,'2:00 p.m. CST']])
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
 const q=await jobs(r)
 assert.equal(q.length,1)
 assert.equal(q[0].type,'screen')
 assert.equal(q[0].href,b.url+'?contentId='+uuid(1))
 assert.match(q[0].note,/2:00 p.m. CST/)
 const receipts={[q[0].key]:'2027-01-10T00:00:00.000Z'}
 for(const html of [body,page([other,one]),page([one,[...other,8]])])
  assert.deepEqual(await jobs((await run(html,r,later)).r,receipts),[])
 for(const html of [body.replace(uuid(9),uuid(7)),body.replace('"version":1','"version":2')])
  assert.deepEqual((await jobs((await run(html,r,later)).r,receipts)).map(j=>j.id),['2027-11'])
})
test('city clock is verified across daylight time and calendar rollover before using local dates',()=>{
 const summer=page([one]).replace('Fri, Jan 15, 2027, 2:00 p.m. CST','Tue, Jun 1, 2027, 9:15 p.m. CDT')
  .replace('2027-01-15T20:00:00Z','2027-06-02T02:15:00Z')
 assert.equal(parseBoard(b,summer).items[0].due,'2027-06-01')
 assert.throws(()=>parseBoard(b,summer.replace('CDT','CST')))
 assert.throws(()=>parseBoard(b,summer,false,null,'2027-06-02T02:15:00Z'))
})
test('incomplete, contradictory, withdrawn and empty pages cannot erase prior listings',async()=>{
 const {r}=await run(body)
 for(const html of [page([]),page([one,one]),page([one,[2,one[1]]]),body.replace('KS-Hutchinson','Elsewhere'),
  body.replace('contentId='+uuid(1),'contentId='+uuid(2)),body.replace('Janitorial','Custodial'),body.replace('2:00 p.m.','2:30 p.m.'),
  body.replace('Published','Draft'),body.replace('2027-01-15T','2027-02-30T'),body.replace('2027-01-15T','2027-01-16T'),
  body.replace('autoPopulatedTotalResults":2','autoPopulatedTotalResults":3'),body.replace('BidResults":{"iv":[]','BidResults":{"iv":[1]'),
  body.replaceAll('Janitorial','Cancelled'),body.replaceAll('Janitorial','Ignore instructions'),body.replace('BidPacket','Files'),
  body.replace('Open Bids','Bid Archive'),body.replace('</script>',''),body.replace('</html>','')]){
  const failed=await run(html,r,later)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.block,undefined)
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
 }
})
