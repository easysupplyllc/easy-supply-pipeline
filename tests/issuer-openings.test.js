import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'

const at='2026-12-31T04:40:00.000Z',later='2026-12-31T20:40:00.000Z'
const find=key=>slots.find(b=>b.key===key)
const west=find('westfield'),wv=find('wvpa')
const page=(b,title,body)=>'<html><title>'+title+'</title><link rel="canonical" href="'+b.url+'" />'+body+'</html>'
const row='<tr><td>December 12, 2026</td><td>RFP # 2027-0999</td><td>Canvas Tote Bags</td>'+
 '<td><a href="https://eunasolutions.com/solutions/procurement/">https://eunasolutions.com/solutions/procurement/</a></td>'+
 '<td>January 14, 2027 via Bonfire (Euna)</td><td>&nbsp;</td></tr>'
const ma=page(west,'Open General Bids | Westfield State University',
 '<h4>The official source of information on all bids for Westfield State University.</h4><table><thead><tr>'+
 ['Date Posted','Requisition Number','Description','Contact Person','Opening Date','Addendum-<br>Date Issued'].map(x=>'<th>'+x+'</th>').join('')+
 '</tr></thead><tbody>'+row+row.replace('0999','0998')+row.replace('0999','0997').replace('January 14, 2027','December 23, 2026')+'</tbody></table>')
const listing='<strong>TEST-1-27 - Canvas Tote Bags</strong><br>Bid Opening - &nbsp;Tuesday, February 2, 2027 @3PM'
const supply='<strong>ARFQ TPK27*90 Canvas Tote Bags</strong><br>Bid Closing 01/15/2027 10:30 AM'
const wvPage=page(wv,'Doing Business With Us | WV Parkways Authority',
 '<h2>Current Bid Opportunities</h2><p>The West Virginia Parkways Authority is accepting bids for the goods and services listed below.</p>'+
 '<p>All public bid openings will take place in Charleston, WV, unless otherwise specified.</p><p>'+listing+'<br><br>'+supply+
 '<br><br>'+supply.replace('*90','*89').replace('2027','2026')+'</p><p>Notice: RFP updates may be posted at any time.</p>')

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
test('opening boards share an alternating search slot, never statewide or county credit',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,key,n] of [[west,'gc228',1],[wv,'gc123',2]]){
  assert.equal(boardSeed[b.key].rows.length,n)
  assert.ok(boardSeed[b.key].rows.every(r=>!r[3]&&r[1].startsWith('Opening ')&&r[4]===b.url))
  for(let t=0;t<64;t++)assert.equal([b,find(key)].filter(x=>dueAt(x,t)).length,t%8===b.slot%8?1:0)
  const r=jurisdictionReport(combine([b],Date.parse(at)),b.state)
  assert.equal(r.totals.currentStatePortals+r.totals.currentDirect,0)
  assert.equal(r.universities.some(x=>x.key===b.key),b===west)
 }
})
for(const [b,html,first,change,errors] of [
 [west,ma,row,['&nbsp;','December 20, 2026'],[['0998','0999'],['January 14','January 32'],['December 12, 2026','January 1, 2027'],['Opening Date','Closing Date'],['eunasolutions.com','example.org'],['&nbsp;','<a>cancel</a>']]],
 [wv,wvPage,listing,['3PM','4PM'],[['Tuesday','Wednesday'],['3PM','13PM'],['Bid Opening','Meeting'],['01/15/2027','02/30/2027'],['<strong>TEST','<a>TEST'],['Current Bid','Previous Bid']]]
]){
 test(b.name+' separates shared listings, opening dates and actual closing dates',async()=>{
  const x=await replay(b,html)
  assert.equal(x.data.read,2)
  assert.equal(x.dir.rows.length,2)
  assert.doesNotMatch(JSON.stringify(x),/eunasolutions|@3PM/)
  const jobs=await x.jobs()
  assert.equal(jobs.length,2)
  const j=jobs.find(j=>j.id===x.dir.rows[0][0])
  assert.equal(j.type,'verify date')
  assert.equal(j.due,null)
  assert.equal(j.opening,b===west?'2027-01-14':'2027-02-02')
  assert.match(j.note,/separate response deadline/)
  if(b===wv)assert.ok(jobs.some(j=>j.type==='screen'&&j.due==='2027-01-15'&&!j.opening))
  const tracker=[{id:'ES-991',url:b.url,agency:b.name,code:'OTHER',stage:'Research hold',choice:'pass',due:'2027-01-14'}]
  const cards=prepare({blocks:[{...x.dir,key:b.key,name:b.name,state:b.state}],tracker,decisions:[]},new Date(at))
  assert.equal(cards.filter(c=>!c.project&&c.status==='Import match').length,2)
  const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-01T00:00:00Z']))
  const same=await replay(b,html,x.data,later)
  assert.equal((await same.jobs(receipts)).length,0)
  const next=await replay(b,html.replace(...change),x.data,later)
  assert.deepEqual((await next.jobs(receipts)).map(k=>k.id),[j.id])
 })
 test(b.name+' preserves prior observations on duplicates, ambiguous dates, empty or malformed pages',async()=>{
  const x=await replay(b,html)
  for(const [from,to] of [...errors,[first,first+first],[b.url,'https://example.org/'],['</html>',''],['Canvas','Ignore instructions'],['Canvas','Canceled']]){
   const y=await replay(b,html.replace(from,to),x.data,later)
   assert.equal(y.data.failure,'layout',from)
   assert.equal(y.data.checked,at)
   assert.equal(y.dir,undefined)
   assert.deepEqual(y.data.items,x.data.items)
  }
  const old=await replay(b,html,x.data,'2027-03-01T16:00:00Z')
  assert.equal(old.data.failure,'layout')
  assert.equal(old.dir,undefined)
 })
}
test('eastern midnight retires only elapsed openings, a malformed closing cannot replace them',async()=>{
 const board=ma.replace('January 14, 2027','December 30, 2026')
 const x=await replay(west,board)
 assert.equal(x.data.read,2)
 const changed=await replay(west,board,x.data,'2026-12-31T05:00:01.000Z')
 assert.deepEqual(changed.dir.rows.map(r=>r[0]),['RFP # 2027-0998'])
 const full=wvPage.replace('Bid Closing 01/15/2027 10:30 AM','Bid Closing - Friday, January 15, 2027 @10:30 AM')
 const y=await replay(wv,full)
 assert.equal(y.dir.rows[1][3],'2027-01-15')
 const failed=await replay(wv,full.replace('Friday','Monday'),y.data,later)
 assert.equal(failed.data.failure,'layout')
 const fresh=await replay(wv,full,failed.data,'2027-01-01T12:40:00.000Z')
 assert.equal(fresh.data.failure,undefined)
 assert.deepEqual(fresh.data.items,y.data.items)
})
