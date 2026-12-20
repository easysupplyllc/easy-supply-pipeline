import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {slots,refresh} from '../src/network.js'
import {plan} from '../src/work.js'
import {countyFeeds} from '../src/jurisdictions.js'
import {createHash} from 'node:crypto'
const erie=slots.find(x=>x.key==='county36029')
const mobile=slots.find(x=>x.key==='county01097')
const at='2026-12-20T15:00:00.000Z'
const header='Type Bid Number Category Title Description Opening Date/Time Sort descending Bid File Addendum'
const pdf=name=>'<a href="/purchasing/sites/www3.erie.gov.purchasing/files/bids/2026-12/123456-001-'+name+'.pdf">'+name+'</a>'
const row=(extra='')=>'<tr><td>Formal</td><td>123456-001</td><td>Paper</td><td>Copy paper</td>'+
 '<td>PLEASE DOWNLOAD BID SPECIFICATIONS.</td><td>Opening: Tuesday, December 29, 2026 - 2:30 pm</td>'+
 '<td>'+pdf('paper')+'</td><td>'+extra+'</td></tr>'
const table=body=>'<table><thead>'+header+'</thead><tbody>'+body+'</tbody></table>'
const jobs=async b=>(await plan([b],{records:[]},[],[],at)).jobs
test('Erie preserves opening, file changes and independent control of addenda',async()=>{
 assert.deepEqual(countyFeeds.get('36029'),[erie.key])
 const read=(body,old)=>refresh({...erie,items:[]},old,at,async()=>new Response(table(body)))
 const first=await read(row())
 const [item]=first.items
 assert.equal(item.due,null)
 assert.equal(item.opening,'2026-12-29 2:30 pm')
 const source={...erie,...first,status:'updated'}
 const [job]=await jobs(source)
 assert.equal(job.type,'verify date')
 assert.equal(job.inventoryKey,createHash('sha256').update(JSON.stringify(item.rev)).digest('hex').slice(0,24))
 assert.equal((await jobs({...source,status:'failed'}))[0].inventoryKey,undefined)
 const second=await read(row(pdf('addendum')),first)
 assert.deepEqual(second.changes[0].revised,[item.id])
 const [revision]=await jobs({...source,...second})
 assert.notEqual(revision.key,job.key)
 assert.notEqual(revision.inventoryKey,job.inventoryKey)
 const hidden=await read(row(pdf('addendum')+' Additional form pending'))
 assert.equal(hidden.items[0].fileCheck,false)
 const mismatch=await read(row().replace('001-paper','003-paper'))
 assert.equal((await jobs({...source,...mismatch}))[0].inventoryKey,undefined)
 for(const body of [row()+row(),row().replace('Tuesday','Sunday'),row().replace('/purchasing','https://example.org'),row().replace('paper.pdf','paper.pdf?token=x'),'']){
  const failed=await read(body,second)
  assert.equal(failed.failure,'layout')
  assert.deepEqual(failed.items,second.items)
 }
})
test('Mobile uses matching official detail IDs and explicit date due only',()=>{
 assert.deepEqual(countyFeeds.get('01097'),[mobile.key])
 const link='<a href="https://www.mobilecountyal.gov/bids/?bid=100">RFQ-100</a>'
 const html='<h2>All Open Bids</h2><table><thead>Department Date Due Bid#/RFP# Title Details</thead>'+
  '<tbody><tr><th>Facilities</th><td>Wed, Jan 13, 2027</td><td>'+link+'</td><td>Trash bags</td><td>'+link+'</td></tr></tbody></table>'
 const [item]=parseBoard(mobile,html).items
 assert.equal(item.due,'2027-01-13')
 assert.equal(item.close,undefined)
 for(const bad of ['Date Due','?bid=100','Wed','All Open Bids','mobilecountyal.gov'])
  assert.throws(()=>parseBoard(mobile,html.replace(bad,'changed')),/layout/)
})
test('Monroe one county, distinct public listings, request only without a deadline',async()=>{
 const [standard,plans]=slots.filter(b=>b.format==='monroe')
 assert.deepEqual(countyFeeds.get('36055'),[standard.key,plans.key])
 assert.equal(standard.shard,plans.shard)
 assert.notEqual(standard.slot,plans.slot)
 const page=p=>'<title>Purchasing | Monroe County, NY</title><h1>Public Bids'+(p?' with Specifications and Plans':'')+'</h1>'+
  '<input value="Request Bid Documents"><table class="dg3"><tr># Title and Info Opening Date'+(p?' Deposit':'')+'</tr>'+
  '<tr><td><input aria-label="BP#1234-26" value="PRIVATE"></td><td>BP#1234-26</td>'+
  '<td><strong>Trash bags</strong><br>Sole Contact: PRIVATE<strong>Pre-Bid Meeting On 1/12/27 09:00AM</strong></td>'+
  '<td>1/29/27 02:00PM</td>'+(p?'<td>$50.00*</td>':'')+'</tr></table>'
 for(const board of [standard,plans]){
  const html=page(board===plans)
  const parsed=parseBoard(board,html)
  assert.ok(!JSON.stringify(parsed).includes('PRIVATE'))
  assert.match(parsed.items[0].rev,/Pre-bid 2027-01-12 9:00 am/)
  assert.equal(parsed.items[0].rev.includes('Deposit'),board===plans)
  const [job]=await jobs({...board,...parsed,status:'updated'})
  assert.equal(job.requestRequired,true)
  assert.equal(job.opening,'2027-01-29 2:00 pm')
  assert.equal(job.type,'verify date')
  assert.equal(job.due,null)
  assert.equal(job.inventoryKey,undefined)
  for(const bad of [page(board!==plans),html.replace('1/29','2/29'),html.replace('1234','4321'),html.replace('Trash','Closed'),html.replace('Opening','Closing')])
   assert.throws(()=>parseBoard(board,bad),/layout/)
 }
})
