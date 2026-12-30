import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {reporter} from '../src/nyscr.js'
import {refresh,combine,slots,boardSeed} from '../src/network.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
const b=slots.find(x=>x.key==='nyscr')
const header='<title>NYS Contracting Opportunities</title><span>All Open Opportunities:</span>2 <a href="'+reporter.replace('https://www.nyscr.ny.gov/Ads/Search','/Ads/GenerateSearchPdf').replaceAll('&','&amp;')+'">Download PDF</a>'
const field=(key,val)=>'<div>'+key+':</div><div class="px-2">'+val+'</div>'
const card=(n,title)=>'<div class="opp-list-item d-flex" data-ad-id="200000'+n+'"><h6 class="number">0'+n+'</h6>'+
 '<div title="Full Title: '+title+'">'+title+'</div>'+field('CR#','200000'+n)+field('Agency','Town of Example')+
 field('Issue date','12/15/2026')+field('Due date','1/7/2027')+field('Ad type','General')+
 '<a href="/Account/Login">Log in or sign up to view this opportunity</a></div>'
const html=header+card(1,'Shirts &amp; sweatshirts')+card(2,'Elevator repairs')
const now='2026-12-20T16:00:00.000Z'
const run=(sources,receipts)=>plan(sources,{records:[]},[],[],now,receipts)
test('NYS public general ad sample distinguishes listings and restricted detail, keeps directory breadth',async()=>{
 assert.equal(b.limited,true)
 assert.equal(boardSeed[b.key].rows.length,b.read)
 assert.ok(b.read<=50)
 const rows=[]
 parseBoard(b,html)
 const next=await refresh(b,b,now,async(url,opts)=>{
  assert.equal(url,reporter)
  assert.equal(opts.redirect,'manual')
  return new Response(html)
 },data=>rows.push(...data))
 assert.equal(next.read,2)
 assert.equal(rows.length,2)
 assert.ok(rows.every(i=>i.href===reporter))
 assert.equal(next.items.length,1)
 const [s]=combine([{...b,...next}],Date.parse(now))
 const initial=jurisdictionReport([{...s,refreshed:0}],'NY')
 assert.equal(initial.totals.currentStatePortals,0)
 const report=jurisdictionReport([s],'NY')
 assert.equal(report.totals.currentStatePortals,1)
 assert.equal(report.totals.currentDirect,0)
 const work=await run([s])
 const job=work.jobs.find(x=>x.id==='2000001')
 assert.equal(job.packetAccess,'login')
 assert.equal(job.reference,'CR#')
 assert.equal(job.screeningRank.factors.restricted,-22)
 assert.equal(job.due,'2027-01-07')
 assert.equal(job.buyer,'Town of Example')
 const gc={key:'gc',read:1,status:'updated',items:[{...next.items[0],href:'https://example.org/secondary',
  label:'Shirts & sweatshirts (2000001)',buyer:'New York · verify issuer'}]}
 const jobs=(await run([gc,s])).jobs.filter(x=>x.id==='2000001')
 assert.equal(jobs.length,1)
 assert.equal(jobs[0].mirror,gc.items[0].href)
 for(const patch of [{refreshed:0},{health:{condition:'initial'}},{originVerified:false},
  {health:{condition:'current',stale:true}},{status:'failed'}]){
  const sources=(await run([gc,{...s,...patch}])).jobs.map(j=>j.feed)
  assert.ok(sources.includes('gc'))
 }
 const failed=await refresh(b,next,'2026-12-20T17:00:00Z',async()=>new Response(html.replace('General','Contractor Ads')))
 assert.equal(failed.failure,'layout')
 assert.equal(failed.checked,now)
 assert.deepEqual(failed.items,next.items)
 const changed=await refresh(b,next,'2026-12-20T17:00:00Z',async()=>new Response(html.replace('1/7/2027','1/8/2027')))
 assert.deepEqual(changed.changes[0].revised,['2000001'])
 const result=await run([{...s,...changed}],{[job.key]:'2026-12-21T16:00:00Z'})
 assert.ok(result.jobs.some(j=>j.id===job.id&&j.key!==job.key))
})
test('NYS rejects incomplete, ambiguous and nonpublic frames before accepting rows',()=>{
 for(const page of [html.replace('Top=50','Top=25'),html.replace('2000001','2000002'),html.replaceAll('2000001','2000002'),
  html.replace('1/7/2027','2/29/2027'),html.replace('1/7/2027','1/1/2026'),html.replace('02</h6>','01</h6>'),
  html.replace('Agency:','Company:'),html.replace('Shirts','Unrelated'),html.replace('Log in','Register'),
  header+card(1,'Sweatshirts'),header+card(1,'example@invalid.test')+card(2,'Decals')])
  assert.throws(()=>parseBoard(b,page),/layout/)
 assert.throws(()=>parseBoard({...b,url:reporter+'0'},html),/layout/)
})
test('CR aliases distinguish two lots on one town notice, retain reschedules and never match a numeric code alone',async()=>{
 const {recordFor}=await import('../src/review.js')
 const records=['C80-2026','C81-2026'].map((code,n)=>({id:'ES-98'+n,code,agency:'Hempstead NY',revision:'v1',
  links:[{url:'https://hempsteadny.gov/bids.aspx?bidID=506'}],due:'2026-12-29T11:00',stage:'Research hold'}))
 const items=['Replacement Uniforms for Town Employees','T-Shirts & sweatshirts'].map((label,n)=>({
  id:n?'2141652':'2141650',label,state:'NY',buyer:'Hempstead, Town of',href:reporter,
  posted:'2026-12-11',kind:'Solicitation',due:'2026-12-29',groups:['Apparel & uniforms']}))
 const s={status:'updated',key:'nyscr',items,read:2}
 const check=()=>plan([s],{records:[]},[],records,now)
 assert.equal((await check()).total,0)
 items[1].due='2027-01-05'
 const [job]=(await check()).jobs
 assert.equal(job.type,'recheck')
 assert.equal(job.project,records[1].id)
 assert.equal(records[1].due,'2026-12-29T11:00')
 const i=items[0]
 assert.equal(recordFor(i,[...records,records[0]]),undefined)
 for(const patch of [{posted:'2026-12-12'},{state:'NJ'},{buyer:'Other'},{label:'Canceled '+i.label},{id:items[1].id}])
  assert.equal(recordFor({...i,...patch},records),undefined)
 assert.equal(recordFor(i,[{agency:i.buyer,code:i.id,links:[{url:reporter}]}]),undefined)
})

test('named packaging on the reporter keeps login, reference and independent generated index codes',async()=>{
 const title='F-Style HDPE closed-head plastic containers'
 const content=header+card(1,title)+card(2,'F-style HDPE container recycling')
 const next=await refresh({...b,items:[]},null,now,async()=>new Response(content))
 assert.equal(next.items.length,1)
 const [s]=combine([{...b,...next}],Date.parse(now))
 const secondary={key:'gc',read:1,status:'updated',items:[{...next.items[0],href:'https://example.org/index',
  id:'GC-123456789',buyer:'New York · verify issuer'}]}
 const {jobs}=await run([s,secondary])
 assert.equal(jobs.length,2)
 const issuer=jobs.find(j=>j.feed==='nyscr')
 assert.equal(issuer.packetAccess,'login')
 assert.equal(issuer.reference,'CR#')
 assert.equal(issuer.type,'screen')
 const replay=await run([secondary,s],{[issuer.key]:'2026-12-21T16:00:00Z'})
 assert.deepEqual(replay.jobs,jobs.filter(j=>j.feed==='gc'))
 assert.equal(replay.deferred,1)
})
