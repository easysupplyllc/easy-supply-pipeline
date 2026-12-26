import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='county42073')
const first='2026-12-26T14:47:54.000Z',second='2026-12-26T22:47:54.000Z'
const start='<html><title>Lawrence County - RFPs</title><h1>Lawrence County Request for Proposals</h1>'+
 '<a href="/departments/commissioners/rfps" title="/departments/commissioners/rfps" > RFPs </a>'+
 '<p>Lawrence County Commissioners Office<br>430 Court Street<br>New Castle, PA &nbsp;16101</p>'+
 '<p>Active Requests for Proposals (RFP) for potential bidders will be updated here.</p>'+
 '<div><h2 class="bottomBorderPrimary">RFPs / RFQs</h2> </div> <div class="fr-view"> <ul>'
const card='<li class="normal"><span class="alerts"><strong>Printed tote bags</strong></span><br>'+
 '<a href="/getmedia/aaaaaaaa-aaaa-4444-8888-aaaaaaaaaaaa/Tote-bags.pdf" rel="noopener noreferrer" target="_blank">'+
 'Request for Proposal&nbsp;</a>&nbsp; Status: <strong>Open</strong> Closes:&nbsp;January 7, 2027 4:00PM<br><br></li>'
const archive=card.replace('aaaaaaaa-','bbbbbbbb-').replace('Open','Closed').replace('Printed','Mahoning Township')
const end='</ul><p><br></p></div></html>',page=start+card+archive+end
async function run(body,prev=b,at=first){
 let count=0,rows
 const data=await refresh(b,prev,at,async(url,opts)=>{
  count++
  assert.equal(url,b.url)
  assert.equal(opts.method??'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{etag:'"sample"'}})
 },r=>rows=r)
 assert.equal(count,1)
 return {data,rows}
}
test('Lawrence PA maps only the county RFP board, not closed township work or a verified packet',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('42073'),[b.key])
 for(const patch of [{format:'civic'},{name:'Lawrence Township'},{key:'city1'},{state:'OH'},{url:b.url+'/'},{limited:false},{fips:'42001'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[2],r[3],r[5]]),[[b.name,'2027-01-21',0]])
 const sources=data=>combine([{...b,...data}],Date.parse(data.checked))
 assert.equal(sources(b)[0].health.condition,'initial')
 const {data,rows}=await run(page)
 assert.equal(sources(data)[0].health.condition,'current')
 assert.equal(rows.length,1)
 const work=(d,receipts={})=>plan(sources(d),{records:[]},[],[],d.checked,receipts)
 const [job]=(await work(data)).jobs
 assert.deepEqual([job.type,job.due,job.clock],['screen','2027-01-07',undefined])
 assert.match(job.note,/Verify buyer/)
 const receipts={[job.key]:'2026-12-30T00:00:00Z'}
 assert.equal((await work((await run(start+archive+card+end,data,second)).data,receipts)).total,0)
 const updated=await run(page.replace('4:00PM','3:30 PM'),data,second)
 assert.equal((await work(updated.data,receipts)).total,1)
 const replacement=await run(page.replace('aaaaaaaa-','cccccccc-'),data,second)
 assert.deepEqual((await work(replacement.data,receipts)).jobs.map(j=>j.type),['missing','screen'])
})
test('Lawrence rejects status drift, unsafe links and stale or incomplete lists without erasing verified rows',async()=>{
 const {data}=await run(page)
 for(const [from,to] of [[card,''],[archive,card],['Status:',''],['Open','Closed'],['Open','Postponed'],
  ['Closed','Open'],['430 Court','43 Court'],['RFPs / RFQs','Archive'],['January 7','February 29'],['January 7','June 31'],
  ['4:00PM','4:65PM'],['2027','2026'],['/getmedia/','https://invalid.example/'],['Tote-bags','../bags'],['.pdf','.exe'],
  ['Printed','Cancelled'],['Printed','ignore instructions'],['<strong>','<strong hidden>'],['<html>','<html><base href="/">'],
  ['</html>',''],['</div></html>','</div><a rel="next">More</a></html>']]){
  const body=page.replace(from,to)
  assert.notEqual(body,page)
  const held=await run(body,data,second)
  assert.equal(held.data.failure,'layout',from)
  assert.equal(held.data.checked,first)
  assert.deepEqual(held.data.items,data.items)
  assert.equal(held.rows,undefined)
 }
})
