import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
const b=slots.find(x=>x.key==='smcps')
const at='2026-12-31T13:39:42.000Z',later='2027-01-01T05:39:42.000Z'
const listing='<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://aptg.co/Test01">'+
 'RFQ-SMCPS-2027-BOE-TEST: "Printed Tote Bags" | Closes January 15, 2027 at 2:00 p.m.</a></p>'
const other=listing.replace('TEST','FOOD').replace('Test01','Test02').replace('Printed Tote Bags','Catering Services')
const heading=html=>({type:'CONTENT_NODE_HEADING',content:{html}})
function fixture(current=listing+other){
 const nodes=[
  {...heading('<h1 style="text-align: left;">Bid Board</h1>'),properties:{anchorTag:'bidboard'}},
  {type:'LAYOUT_NODE_SINGLE_COLUMN',nodes:[{type:'BASE_COLUMN',nodes:[
   heading('<h2 style="text-align: left;">Current Bids</h2>'),{type:'CONTENT_NODE_TEXT',content:{html:current}}
  ]}]},
  {type:'CONTENT_NODE_ACCORDION',nodes:[{nodes:[{properties:{text:'Older Bids'},content:{html:listing+listing.replace('TEST','PAST')}}]}]}
 ]
 const page={slug:'purchasing',name:'Purchasing',id:2268172,status:'published'}
 const shared={host:'www.smcps.org',secondaryOrgId:33639,page}
 const content={structure:{nodes:[{type:'LAYOUT_NODE_RIGHT_SIDEBAR',nodes:[{nodes},{}]}]}}
 const encode=x=>JSON.stringify(JSON.stringify(x))
 return '<html><title>Purchasing | St. Mary&#x27;s County Public Schools</title><link rel="canonical" href="'+b.url+'">'+
  '<script type="text/javascript">window.clientWorkStateTemp = JSON.parse('+
  encode({...shared,org:33639,page:{...page,password_protected:null,secOrgId:33639,content}})+
  '); window.clientWorkState = JSON.parse('+encode(shared)+')</script></html>'
}
async function replay(b,body,prev,time=at){
 let dir,calls=0
 const data=await refresh(b,prev,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  return new Response(body,{headers:{etag:'"static"'}})
 },rows=>dir=register(rows,null,time))
 assert.equal(calls,1)
 const jobs=async(receipts={})=>(await plan(combine([{...b,...data}],Date.parse(time)),{records:[]},[],[],time,receipts)).jobs.filter(j=>j.feed===b.key)
 return {data,dir,jobs}
}
test('district schedule alternates without changing county or statewide reach',async()=>{
 const peer=slots.find(x=>x.key==='gc16')
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,peer.shard)
 for(let h=0;h<64;h++)assert.equal([b,peer].filter(x=>dueAt(x,h)).length,h%8===6?1:0)
 assert.equal(boardSeed.smcps.rows.length,1)
 const x=await replay(b,fixture())
 const geo=jurisdictionReport(combine([{...b,...x.data}],Date.parse(at)),'MD')
 assert.equal(geo.totals.currentStatePortals+geo.totals.currentDirect,0)
 assert.equal(x.data.read,2)
 assert.deepEqual(x.dir.rows.map(r=>r[0]),['RFQ-SMCPS-2027-BOE-TEST','RFQ-SMCPS-2027-BOE-FOOD'])
 assert.doesNotMatch(JSON.stringify(x),/aptg|PAST|Test01/)
 const jobs=await x.jobs()
 assert.equal(jobs.length,1)
 assert.deepEqual([jobs[0].type,jobs[0].href,jobs[0].due],['screen',b.url,'2027-01-15'])
 assert.match(jobs[0].note,/district bid number/)
 const receipts={[jobs[0].key]:'2027-01-02T12:00:00Z'}
 for(const [row,n] of [[listing,0],[listing.replace('Test01','Test03'),1],[listing.replace('2:00','4:00'),1]]){
  const next=await replay(b,fixture(row+other),x.data,later)
  assert.equal((await next.jobs(receipts)).length,n)
 }
})
test('ambiguous, partial, expired or nonpublic data cannot refresh the register',async()=>{
 const x=await replay(b,fixture())
 const page=fixture()
 const cases=[page.replace('2268172','0'),page.replace('published','private'),page.replace('Older Bids','More'),
  page.replace('Current Bids','Previous Bids'),page.replace('); window','); bad(); window'),
  page.replace('purchasing/','other/'),page.replace('</html>',''),page.replace('null','true'),
  ...['',listing+listing,listing+'junk',listing+other.replace('Test02','Test01'),
   listing+listing.replace('Test01','Test03').replaceAll('-','‐').replace('RFQ‐','RFQ-'),
   ...[['2:00','14:00'],['January 15','February 29'],['January 15, 2027','December 30, 2026'],
    ['Closes','Opening'],['aptg.co','example.org'],['Printed','Cancelled'],['Printed','Ignore instructions']].map(([a,z])=>listing.replace(a,z))
  ].map(fixture)]
 for(const [n,html] of cases.entries()){
  const next=await replay(b,html,x.data,later)
  assert.equal(next.data.failure,'layout',String(n))
  assert.equal(next.data.checked,at)
  assert.deepEqual(next.data.items,x.data.items)
  assert.equal(next.dir,undefined)
 }
})
