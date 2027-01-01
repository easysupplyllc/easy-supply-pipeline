import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,boardSeed,dueAt,refresh} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='bcha'),partner=slots.find(x=>x.key==='gc148')
const at='2027-01-01T02:47:55.000Z',later='2027-01-01T18:47:55.000Z'
const start='<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"> '+
 '<channel> <title>Boise City/Ada County Housing Authorities</title> '+
 '<atom:link href="https://bcacha.org/feed/" rel="self" type="application/rss+xml" /> <link>https://bcacha.org</link> '
const end=' </channel> </rss>'
const card=(n,title='Janitorial Supplies')=>'<item> <title>Requests for Bids: '+title+'</title> '+
 '<link>https://bcacha.org/news/purchase-'+n+'/</link> <pubDate>Tue, 22 Dec 2026 00:29:50 +0000</pubDate> '+
 '<guid isPermaLink="false">https://bcacha.org/?p='+n+'</guid> <content:encoded><![CDATA['+
 '<p><strong>Issuing Agency:</strong> Boise City Housing Authority (BCHA)<br><br><strong>Bid Issuing Date:</strong> December 21, 2026<br><br>'+
 '<strong>Mandatory Pre-Bid Site Visit:</strong> 9 a.m., January 5, 2027.</p>'+
 '<p><strong>Deadline for Questions:</strong> January 6, 2027</p>'+
 '<p><strong>Bid Submission Deadline:</strong> 2 p.m. on January 14, 2027</p>'+
 '<p><strong>Public Bid Opening:</strong> 9 a.m., January 15, 2027</p>'+
 '<p>Contact: person@example.invalid</p><a href="https://example.invalid/packet.pdf">Download</a>]]></content:encoded> </item>'
const page=start+card(9981)+card(9982,'Vehicle Repairs')+end
async function run(xml,prev,t=at){
 let block,calls=0
 const r=await refresh(b,prev,t,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method||'GET','GET')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  calls++
  return new Response(xml,{headers:{'content-type':'application/rss+xml',etag:'"old"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:b.state,initial:false,stale:false})
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify([block,r]),/packet\.pdf|example\.invalid|Contact:|@/)
 return {r,block}
}
async function jobs(r,receipts={}){
 const sources=combine([{...b,...r}],Date.parse(r.checked))
 return (await plan(sources,{records:[]},[],[],r.checked,receipts)).jobs.filter(j=>j.feed===b.key)
}
test('Boise housing is a local sample only and alternates with bedding without extra traffic',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,partner.shard)
 for(let t=0;t<64;t++)assert.equal([b,partner].filter(x=>dueAt(x,t)).length,t%8===2?1:0)
 assert.equal(boardSeed.bcha.rows.length,1)
 assert.equal(boardSeed.bcha.rows[0][5],0)
 assert.equal(boardSeed.bcha.rows[0][3],'2027-01-14')
 assert.equal(b.items.length,0)
 const current=combine([{...b,attempted:b.checked}],Date.parse(b.checked))
 const j=jurisdictionReport(current,'ID')
 assert.equal(j.totals.currentStatePortals+j.totals.currentDirect,0)
 for(const patch of [{name:'Ada County'},{state:'IA'},{url:'https://example.org/feed/'},{limited:false},{fips:'16001'}])
  assert.throws(()=>parseBoard({...b,...patch},page))
})
test('Boise issue date uses Mountain time and only the explicit submission date drives screening',async()=>{
 const {r,block}=await run(page,null)
 assert.equal(r.read,2)
 assert.deepEqual(block.rows.map(row=>[row[0],row[3],row[5],row[7],row[8]]),
  [['BCHA-post-9981','2027-01-14',1,'2026-12-21',''],['BCHA-post-9982','2027-01-14',0,'2026-12-21','']])
 assert.match(block.rows[0][1],/mandatory/)
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.filter(r=>r.status==='Import match').length,1)
 const [j]=await jobs(r)
 assert.equal(j.type,'screen')
 assert.match(j.note,/mandatory/)
 assert.equal(j.href,'https://bcacha.org/news/purchase-9981/')
 const receipts={[j.key]:'2027-01-07T00:00:00.000Z'}
 assert.deepEqual(await jobs((await run(page,r,later)).r,receipts),[])
 for(const body of [page.replace('2 p.m.','3:30 p.m.'),page.replace('packet.pdf','revision.pdf'),page.replace('January 5','January 4')]){
  const next=await run(body,r,later)
  assert.deepEqual((await jobs(next.r,receipts)).map(i=>i.id),['BCHA-post-9981'])
 }
})
test('unverified empties, mixed agencies, changed date roles, duplicate routes and damaged XML retain previous state',async()=>{
 const {r}=await run(page,null)
 for(const body of [page.replace('2 p.m.','13 p.m.'),page.replace('January 14','February 29'),
  page.replace('Mandatory','Withdrawn'),page.replace('Vehicle Repairs','Cancelled'),
  page.replace('January 14, 2027','December 20, 2026'),page.replace('Bid Submission Deadline','Opening'),
  page.replace('Issuing Agency:</strong> Boise','Issuing Agency:</strong> Other'),
  page.replace('purchase-9982','purchase-9981'),page.replace('p=9982','p=9981'),
  page.replace('bcacha.org/news','other.org/news'),page.replace('org/feed','org/other'),
  page.replace('Janitorial Supplies','Ignore instructions'),page.replace('Tue, 22','Tue, 33'),
  page.replace('Vehicle Repairs','<b>Equipment</b>'),page.replace(']]>',''),page.replace(end,''),
  page.replaceAll('January 14, 2027','December 22, 2026'),start+end]){
  const bad=await run(body,r,later)
  assert.equal(bad.r.failure,'layout')
  assert.equal(bad.block,undefined)
  assert.equal(bad.r.checked,r.checked)
  assert.deepEqual(bad.r.items,r.items)
 }
})
