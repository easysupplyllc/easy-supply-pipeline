import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed,dueAt} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {prepare} from '../public/trades.js'
const b=slots.find(x=>x.key==='pwdme'),at='2027-01-07T18:47:00.000Z'
function row(id=99881,title='Printed Tote Bags',status='open'){
 const slug=title.toLowerCase().replaceAll(' ','-')
 return '<li class="kb-query-item kb-query-block-post post-'+id+' construction_bids type-construction_bids status-publish hentry bid_types-request-for-bid bid_tags-construction">'+
  '<a href="https://www.pwd.org/construction-bids/'+slug+'/" class="kb-advanced-heading-link abc"><p class="title" data-kb-block="name">'+title+'</p></a>'+
  '<div class="block bid-status">'+status+'</div><p>Due Date</p><div>January 7, 2027 at 2PM EST</div>'+
  '<p>Questions Due</p>December 30, 2026<p>Prebid Conference</p>January 4, 2027 at 1:30PM EST<p>Time Remaining</p>0 days</li>'
}
const closed=Array.from({length:8},(_,i)=>row(90000+i,'Paper Towels '+i,'closed'))
const page=(rows=[row(),row(99882,'Pump Repairs'),...closed])=>
 '<html><title>Bid Opportunities - Portland Water District</title><link rel="canonical" href="'+b.url+'" />'+
 '<ul class="kb-query-grid-wrap" data-item-selector="kb-query-item">'+rows.join('')+'</ul></html>'
async function project(html,prior,t=at){
 let block
 const result=await refresh(b,prior,t,async(url,o)=>{
  assert.equal(url,b.url)
  assert.equal(o.redirect,'manual')
  assert.equal(o.method||'GET','GET')
  assert.deepEqual(o.headers,{})
  return new Response(html,{headers:{etag:'"fixture"'}})
 },rows=>block={...register(rows,null,t),key:b.key,state:b.state,name:b.name,initial:false,stale:false})
 return {result,block,source:combine([{...b,...result}],Date.parse(t))[0]}
}
const jobs=async(s,t=at,r={})=>(await plan([s],{records:[]},[],[],t,r)).jobs
const cards=(block,t)=>prepare({blocks:[block],tracker:[],decisions:[]},new Date(t))
test('Portland district stays local and shares one phase with an empty municipal board',async()=>{
 const town=slots.find(x=>x.key==='usnewarkde')
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,town.shard)
 for(let t=0;t<64;t++)assert.equal(+dueAt(b,t)+ +dueAt(town,t),+(t%8===4))
 assert.equal(countyCode(b),undefined)
 const {rows}=boardSeed[b.key]
 assert.equal(rows.length,4)
 assert.equal(rows.filter(r=>r[3]).length,3)
 assert.ok(rows.some(r=>r[0]==='PWD-12136'&&!r[3]&&!r[8]&&r[1].startsWith('Check date')))
 const {source,result}=await project(page())
 assert.equal(jurisdictionReport([source]).totals.currentStatePortals,0)
 assert.deepEqual(await jobs(combine([{...b,items:result.items}],Date.parse(at))[0]),[])
})
test('bind the Eastern bid receipt, exclude closed bids, keep screen stable across order and renew on change',async()=>{
 const {source,result,block}=await project(page())
 assert.equal(result.read,2)
 assert.equal(result.items.length,1)
 const found=await jobs(source)
 assert.deepEqual(found.map(j=>[j.type,j.feed,j.id]),[['screen','pwdme','PWD-99881']])
 const receipts={[found[0].key]:'2027-01-08T00:00:00.000Z'}
 const later='2027-01-07T18:50:00.000Z',end='2027-01-07T19:00:00.000Z'
 const next=await project(page([...closed,row(99882,'Pump Repairs'),row()]),result,later)
 assert.deepEqual(await jobs(next.source,later,receipts),[])
 assert.equal((await jobs(source,'2027-01-07T18:59:59.999Z')).length,1)
 assert.deepEqual(await jobs(source,end),[])
 assert.ok(cards(block,end).every(r=>r.phase==='Expired'))
 assert.equal(cards(block,later).length,2)
 const changed=await project(page().replace('2PM EST','2:30PM EST'),result,later)
 assert.equal((await jobs(changed.source,end,receipts)).length,1)
 assert.equal(parseBoard(b,page().replaceAll('January 7, 2027 at 2PM EST','July 7, 2027 at 2PM EDT'),true,null,at).read,2)
})
test('deny mismatched destinations, missing roles, duplicate identities, truncated or ambiguous listings without partial admission',async()=>{
 const html=page(),{result}=await project(html)
 for(const change of [{state:'OR'},{url:b.url+'/'},{key:'unverified'},{limited:false},{name:'Other'},{fips:'23005'},{site:b.url}])
  assert.throws(()=>parseBoard({...b,...change},html))
 for(const bad of [page(closed),html.replace('99882','99881'),html.replace('pump-repairs','printed-tote-bags'),
  html.replace('pump-repairs','other'),html.replace('2PM EST','2PM EDT'),html.replace('January 7','February 30'),
  html.replace('open','pending'),html.replace('Due Date','Questions Due'),html.replace('Printed Tote Bags','user@example.org'),
  html.replace('href="https://www.pwd.org/construction','href="https://example.org/construction'),
  html.replace('<li class','<li hidden class'),html.slice(0,-10),'<html>Login</html>']){
  const failed=await project(bad,result,'2027-01-07T18:57:00.000Z')
  assert.ok(failed.result.failure)
  assert.equal(failed.block,undefined)
  assert.equal(failed.result.checked,at)
  assert.deepEqual(await jobs(failed.source),[])
 }
})
