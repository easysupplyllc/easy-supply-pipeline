import {noticeCSV,noticeSearch,issuerNoticeHTML} from '../public/directory.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {plan} from '../src/work.js'
import {refresh,combine,slots,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {recordFor} from '../src/review.js'
import {prepare} from '../public/trades.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const at='2026-12-31T02:47:00.000Z',later='2026-12-31T18:47:00.000Z'
const find=k=>slots.find(s=>s.key===k)
const district=find('ilnpd'),college=find('harper')
const open='<html><link rel="canonical" href="'+district.url+'"><title>Bids, Plan Holder Lists & Bid Results | Naperville Park District</title><h1>Open Bids</h1><div class="news-short-list">'
const card='<div class="news-item"><a class="news-item-holder" href="news/TShirtBid2027"><div class="list-img"><img alt="" src="/upload/news-thumbs/logo.jpg" /></div><div class="list-desc"><p class="list-date">December 8, 2026</p><p class="title">T-Shirt Bid 2027</p><p class="teaser">Contact person@example.org</p></div></a></div>'
const end='</div></div><div class="row btn-row"><a class="btn btn-primary" href="/news">View All</a></div></div></div></p><h2><div class="home-content general-news"><div class="container"><div class="news-body"><h1>Plan Holder Lists</h1>'+card+'Closed Bids</h2></html>'
const parks=open+card+end
const head='<html><title>List of Open and Awarded Bids: Harper College </title><a href="/about/directory/accounting/bids/">Bids</a><h1>Bids</h1><h2>Open Bids</h2><table class="table table-bordered table-striped" summary="Table describing open bids."><thead><tr><th>Bid Number</th><th>Description</th><th>Pre-Bid Meeting</th><th>Bid Due</th></tr></thead><tbody>'
const row='<tr><td><a href="/about/directory/accounting/bids/Q01234%20Totes.docx">Q01234</a></td><td>Canvas Tote Bags<br><a href="/about/directory/accounting/bids/docs/Q01234_Addendum_1_Final.docx">Addendum 1</a></td><td>January 5, 2027, 2pm Building W-218</td><td>January 12, 2027</td></tr>'
const second=row.replaceAll('1234','1235')
const close='</tbody></table><h2>Awarded Bids</h2>'+row+'</html\n>'
const campus=head+row+second+row.replaceAll('1234','1236').replace('January 12, 2027','December 28, 2026')+close
async function read(b,html,prev,when=at){
 let dir,calls=0
 const data=await refresh(b,prev,when,async(url,options)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(options.redirect,'manual')
  assert.equal(options.method||'GET','GET')
  assert.deepEqual(options.headers,{})
  return new Response(html,{headers:{etag:'"abc"'}})
 },rows=>dir=register(rows,null,when))
 assert.equal(calls,1)
 const jobs=async (records=[],receipts={})=>(await plan(combine([{...b,...data}],Date.parse(when)),{records:[]},[],records,when,receipts)).jobs.filter(j=>j.feed===b.key)
 const cards=tracker=>prepare({blocks:[{...dir,key:b.key,name:b.name,state:b.state}],tracker,decisions:[]},new Date(when))
 return {data,dir,jobs,cards}
}
test('Illinois issuers stay within existing hours and never count as a statewide portal',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,partner,n] of [[district,'gc12',1],[college,'gc5',3]]){
  assert.equal(boardSeed[b.key].rows.length,n)
  for(let i=0;i<64;i++)assert.equal([b,find(partner)].filter(s=>dueAt(s,i)).length,i%8===b.slot?1:0)
  const report=jurisdictionReport(combine([b],Date.parse(at)),'IL')
  assert.equal(report.totals.currentStatePortals,0)
  assert.equal(report.totals.currentDirect,0)
 }
})
test('publication date never becomes a cutoff, one verify task per route, no teaser leakage',async()=>{
 const first=await read(district,parks)
 assert.deepEqual(first.dir.rows,boardSeed.ilnpd.rows)
 const tasks=await first.jobs()
 assert.deepEqual(tasks.map(j=>[j.type,j.due,j.href]),[['verify date',null,'https://napervilleparks.org/news/TShirtBid2027']])
 assert.doesNotMatch(JSON.stringify([first.data,first.dir,tasks]),/person@|example.org|news-thumbs/)
 const receipts={[tasks[0].key]:'2027-01-01T00:00:00Z'}
 for(const [html,n] of [[parks,0],[parks.replace('Contact','Update'),1]]){
  const next=await read(district,html,first.data,later)
  assert.equal((await next.jobs([],receipts)).length,n)
 }
})
test('only the exact tracked title posting inherits its hold across directory and screening',async()=>{
 const result=await read(district,parks)
 const i=result.data.items[0]
 const p={id:'ES-999',agency:district.name,code:'2027 title',name:'T-shirts and apparel',due:'2027-01-05T11:00',stage:'Research hold',parked:true,links:[{url:i.href}]}
 assert.equal(recordFor(i,[p]),p)
 assert.equal((await result.jobs([p])).length,0)
 const tracker=[{...p,links:undefined,url:i.href}]
 assert.deepEqual(result.cards(tracker).map(r=>r.project),[p.id])
 assert.equal(recordFor(i,[p,p]),undefined)
 for(const change of [{agency:'Another buyer'},{code:'different'},{due:'2028-01-05T11:00'},{links:[{url:district.url}]}])
  assert.equal(recordFor(i,[{...p,...change}]),undefined)
 for(const html of [parks.replace('December 8','December 9'),parks.replace('T-Shirt Bid','Apparel Bid'),parks.replace('TShirtBid','NewBid')]){
  const next=await read(district,html)
  assert.equal((await next.jobs([p])).length,1)
  assert.ok(next.cards(tracker).some(r=>!r.project&&r.buyer===district.name))
 }
})
test('Harper ignores awards, past openings and meeting dates, renews only the changed quote',async()=>{
 const first=await read(college,campus)
 assert.deepEqual(first.dir.rows.map(r=>[r[0],r[3],r[5]]),[['Q01234','2027-01-12',1],['Q01235','2027-01-12',1]])
 const tasks=await first.jobs()
 assert.deepEqual(tasks.map(j=>j.type),['screen','screen'])
 assert.doesNotMatch(JSON.stringify([first.data,first.dir,tasks]),/\.docx|W-218/)
 const receipts=Object.fromEntries(tasks.map(j=>[j.key,'2027-01-01T00:00:00Z']))
 for(const edit of ['Final','W-218']){
  const next=await read(college,campus.replace(edit,edit==='Final'?'Revision':'W-219'),first.data,later)
  assert.deepEqual((await next.jobs([],receipts)).map(j=>j.id),['Q01234'])
 }
 for(const k of ['harper','usm','kentstate']){
  const b=find(k)
  const tracker=[{id:'ES-991',url:b.url,agency:b.name,code:'OTHER',stage:'Research hold',choice:'pass',due:'2027-01-12'}]
  const cards=prepare({blocks:[{...first.dir,key:k,name:b.name,state:b.state,rows:first.dir.rows.map(r=>r.map((v,i)=>i===4?b.url:i===2?b.name:v))}],tracker,decisions:[]},new Date(at))
  assert.equal(cards.filter(r=>!r.project&&r.status==='Import match').length,2)
 }
})
for(const [b,body,errors] of [
 [district,parks,[[card,card+card],[card,''],['news/TShirt','//other/TShirt'],['December 8','December 32'],['December 8, 2026','January 8, 2027'],['Contact','Cancelled'],['Plan Holder Lists</h1>','Other'],['T-Shirt Bid','Ignore instructions'],[district.url,'https://example.org/']]],
 [college,campus,[[row,row+row],['Q01234%20','Q01235%20'],['docs/Q01234','docs/Q01238'],['Addendum 1','Addendum 2'],['Final','Withdrawn'],['January 12','January 33'],['January 5','February 5'],['Awarded Bids</h2>','other'],['/about/directory/','/other/'],['Canvas','Ignore instructions']]]
])test(b.name+' rejects drift atomically and preserves prior rows',async()=>{
 const prev=await read(b,body)
 for(const [from,to] of [...errors,['</html',''],['<html>','<html><base href="/">']]){
  const bad=await read(b,body.replace(from,to),prev.data,later)
  assert.equal(bad.data.failure,'layout',from)
  assert.equal(bad.data.checked,at)
  assert.deepEqual(bad.data.items,prev.data.items)
  assert.equal(bad.dir,undefined)
 }
})

test('dated index twin keeps the current district link without sharing a cutoff or creating a second card',async()=>{
 const {dir}=await read(district,parks)
 const source={...dir,initial:false,stale:false,order:2,key:district.key,name:district.name,state:'IL'}
 const id='2027 title',url=dir.rows[0][4]
 const tracker=[{id:'ES-999',agency:district.name,code:id,url,stage:'Research hold',due:'2027-01-05T11:00'}]
 const route='https://www.governmentcontracts.us/government-contracts/opportunity-details/12345.htm'
 const row=[id,'T-Shirt Bid 2027','Illinois · verify issuer','2027-01-05',route,1,'','2026-12-08','','IL']
 const mirror={key:'gc2',state:'US',name:'GovernmentContracts.us',platform:'GovernmentContracts.us',order:1,
  checked:'2026-12-31T02:47:01.000Z',stale:false,initial:false,rows:[row]}
 const view=blocks=>prepare({blocks,tracker,decisions:true},new Date('2026-12-31T03:00:00Z'))
 const result=view([source,mirror])
 assert.deepEqual(view([mirror,source]),result)
 assert.equal(result.length,1)
 const [r]=result
 assert.equal(r.url,route)
 assert.equal(r.issuerNotice,url)
 assert.equal(r.issuerChecked,at)
 assert.equal(r.due,'2027-01-05')
 assert.equal(view([source])[0].due,'')
 assert.ok(noticeSearch('naperville shirt')(r))
 assert.match(issuerNoticeHTML(r),/Naperville Park District notice/)
 assert.equal(issuerNoticeHTML({...r,issuerNotice:'https://example.org/news/bid'}),'')
 assert.ok(noticeCSV(result).includes(url))
 for(const change of [{stale:true},{initial:true},{historyGap:true},{omitted:2},{checked:'2026-12-29T02:47:00.000Z'}]){
  assert.ok(view([{...source,...change},mirror]).every(c=>!c.issuerNotice))
 }
 for(const [i,v] of [[1,'New T-Shirt Bid'],[3,'2027-01-06'],[6,'2026-12-30'],[7,'2026-12-09'],[9,'IN']]){
  assert.ok(view([source,{...mirror,rows:[row.with(i,v)]}]).every(c=>!c.issuerNotice))
 }
})
