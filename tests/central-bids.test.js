import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,combine,refresh,dueAt} from '../src/network.js'
import {jurisdictionReport,countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {inventory} from '../scripts/county-sweep.mjs'
const at='2027-01-01T20:47:54.000Z',later='2027-01-02T12:47:54.000Z'
const find=k=>slots.find(x=>x.key===k),ks=find('topekametro'),ky=find('county21037')
const link=(file,label)=>'<li><span class="file"><a href="/uploads/AbCd1234/'+file+'.pdf" data-track-event="click" data-track-action="file_download">'+label+'</a></span></li>'
const row=(code,title)=>'<p><span style="font-size: 24px;">'+title+'</span></p><ul>'+link('RFB'+code,'RFB '+code)+link('QA1'+code,'Q&amp;A 1')+'</ul><p><span style="bold">Bids are due no later than 1:00pm on Thursday, January 14, 2027.</span></p>'
const a=row('TO-27-11','Traffic Cones'),b=row('TO-27-12','Building Repairs')
const listing=rows=>'Topeka Metro’s current bid and proposal opportunities.<a>View awarded contracts</a>.</p>'+rows+'<p class="headline">DBE Goal Calculation 2025-2027</p>Topeka Metropolitan Transit Authority in Topeka, Kansas'
const metro=listing(a+b)
const post='<li class="gs-feed-list-item item"><a href="/opportunities-bids/posts/rfp-traffic-cones/" title="Test" class="gs-feed-list-title ">RFP &#x2013; Traffic Cones</a>'+
 '<span class="gs-feed-list-description">Campbell County Fiscal Court will accept sealed proposals. <strong>Issue RFP</strong>: January 1, 2027 <strong>RFP Deadline</strong>: January 21, 2027, 3:00 PM ET, 2:00 PM CT <strong>Department</strong>: Parks <a href="/media/asset/test.pdf">Document</a></span>'+
 '<div class="gs-feed-list-author-date"><a href="/opportunities-bids/authors/campbell-county/">Campbell County</a></div></li>'
const county='<title>Bids | Campbell County</title><link rel="canonical" href="'+ky.url+'">Newport, KY 41071'+post
async function run(board,body,prior,t=at){
 let block,calls=0
 const data=await refresh(board,prior,t,async(url,opts)=>{
  assert.equal(url,board.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  calls++
  return new Response(body,{headers:{etag:'"a"','content-type':'text/html'}})
 },rows=>block={...register(rows,null,t),key:board.key,name:board.name,state:board.state,initial:false,stale:false})
 assert.equal(calls,1)
 return {data,block,source:combine([{...board,...data}],Date.parse(t))[0]}
}
const jobs=async(s,receipts={},t=at)=>(await plan(s,{records:[]},[],[],t,receipts)).jobs
test('local only, county promotion replaces the old on-demand page and uses existing capacity',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [board,prior,text,n] of [[ks,'usosagecityks',metro,2],[ky,'uslmpd',county,1]]){
  assert.equal(board.shard,find(prior).shard)
  for(let t=0;t<64;t++)assert.equal(+dueAt(board,t)+ +dueAt(find(prior),t),+(t%8===board.slot%8))
  assert.equal(boardSeed[board.key].rows.length,n)
  for(const change of [{key:'other'},{name:'Other'},{state:'CA'},{limited:false},{fips:'21011'},{site:board.url},{url:board.url+'?closed'}]){
   assert.throws(()=>parseBoard({...board,...change},text))
   assert.equal(countyCode({...board,...change}),undefined)
  }
 }
 const initial=combine([ks,ky],Date.parse(at))
 assert.equal(jurisdictionReport(initial).totals.currentDirect,0)
 assert.deepEqual(await jobs(initial),[])
 const live=jurisdictionReport([(await run(ks,metro)).source,(await run(ky,county)).source])
 assert.equal(live.totals.currentDirect,1)
 assert.equal(live.totals.currentStatePortals,0)
 assert.deepEqual(countyFeeds.get('21037'),[ky.key])
 assert.equal(inventory().find(x=>x.code==='21037').mode,'listing')
})
test('screen one fit per buyer, isolate shared board decisions, renew on packet edits',async()=>{
 const x=await run(ks,metro),y=await run(ky,county)
 assert.equal(x.data.read,2)
 assert.equal(y.data.read,1)
 assert.equal(y.block.rows[0][8],'3:00 PM ET')
 assert.doesNotMatch(JSON.stringify([x.data,y.data]),/uploads|test\.pdf/)
 const tasks=await jobs([x.source,y.source])
 assert.deepEqual(tasks.map(t=>t.id).sort(),['KY21037-rfp-traffic-cones','TO-27-11'])
 assert.ok(tasks.every(t=>t.type==='screen'))
 const receipts=Object.fromEntries(tasks.map(t=>[t.key,'2027-01-06T00:00:00.000Z']))
 for(const [board,prior,body,expected] of [[ks,x,listing(b+a),0],[ky,y,county,0],[ks,x,metro.replace('QA1','QA2'),1],[ky,y,county.replace('test.pdf','new.pdf'),1]]){
  const next=await run(board,body,prior.data,later)
  assert.equal((await jobs([next.source],receipts,later)).length,expected)
 }
 for(const rows of [x.block.rows,x.block.rows.toReversed()]){
  const tracker=[{code:'TO-27-11',url:ks.url,id:'ES-900',agency:ks.name,stage:'No bid'}]
  const view=prepare({blocks:[{...x.block,rows},y.block],tracker,decisions:[]},new Date(at))
  assert.equal(view.length,3)
  assert.deepEqual(view.filter(v=>v.project).map(v=>v.id),['TO-27-11'])
 }
})
test('reject bad dates, titles, cross-wired packets and partial or conflicting boards',async()=>{
 for(const [board,body,bad] of [[ks,metro,[listing(''),listing(a+a),metro.replace('Bids are','Proposals are'),metro.replace('Thursday','Friday'),metro.replace('Traffic','Cancelled'),metro.replace('RFBTO-27-11','RFBTO-27-12'),metro.replace('/uploads','https://example.org'),metro.replace('1:00pm','0:00pm'),metro.replace('QA1TO-27-11','QA1TO-27-12')]],
  [ky,county,[county+post,county.replace('/media','https://example.org/media'),county.replace('Parks','Parks 4:00 PM'),county.replace('3:00','4:00'),county.replace('21,','32,'),county.replace('sealed','cancelled'),county.replace('Traffic','Uniform'),county.replace('/posts','/other'),county.replace('RFP Deadline','Opening')]]]){
  const {data}=await run(board,body)
  for(const html of ['<html>login</html>',...bad]){
   const failure=await run(board,html,data,later)
   assert.equal(failure.data.failure,'layout')
   assert.equal(failure.block,undefined)
   assert.equal(failure.data.checked,at)
   assert.deepEqual(failure.data.items,data.items)
  }
 }
 assert.equal(parseBoard(ks,listing(a),true,null,'2027-01-15T05:59:00.000Z').read,1)
 assert.throws(()=>parseBoard(ks,listing(a),true,null,'2027-01-15T06:00:00.000Z'))
})
