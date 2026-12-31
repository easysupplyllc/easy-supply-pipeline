import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,boardSeed,combine,refresh} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {prepare} from '../public/trades.js'

const at='2026-12-31T08:47:55.000Z',find=k=>slots.find(b=>b.key===k)
const mn=find('minnstate'),nj=find('kean'),il=find('waubonsee'),idaho=find('cwi')
const item='<p><a href="https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=MnSCU" rel="noopener" target="_blank">'+
 '<span>Canvas Tote Bags</span></a></p><p><em>Sourcing #:&#160;<span>SRC-TEST-2027-000001-RFP</span></em></p>'+
 '<p>Closes: 1/15/2027 by 10:00 am CST</p><hr/>'
const section=(n,title)=>'>'+title+'</button></h2><div aria-labelledby="heading-'+n+'" id="chapter-'+n+'"><div class="accordion-body">'
const system='<html><title> Minnesota State - Vendors and Suppliers at Minnesota State </title>'+
 '<link href="'+mn.url+'index.html" rel="canonical"/><meta content="'+mn.url+'index.html" property="og:url"/>'+
 '<button'+section(1,'General Opportunities ')+item+'<p>&#160;<em href="/ignore">Instructions</em></p></div></div>'+
 '<button'+section(3,'Information Technology Opportunities')+item.replace('000001','000002').replace('Canvas Tote Bags','Software').replace('CST','CSR')+
 '<br/><em><strong>Procurement Methods</strong></em></div></div></html>'
const link=(slug,label)=>'<p><a href="/media/k27-01-01-1-'+slug+'" data-entity-type="media" data-entity-uuid="11111111-2222-3333-4444-555555555555" '+
 'data-entity-substitution="canonical" title="K27-01-01-1 Test">'+label+'</a></p>'
const row='<tr><td>K27-01-01-1</td><td>Canvas Tote Bags&nbsp;</td><td><span>2:00 p.m. on January 15, 2027</span></td><td>'+
 link('ad','Advertisement')+link('spec','Bid Specifications')+link('amend','Addendum No. 1')+'</td><td>&nbsp;</td></tr>'
const bids='<html><title>Bid Opportunities | Kean University</title><link rel="canonical" href="'+nj.url+'" />'+
 '<p><strong>For e-bid opportunities see below:</strong></p><table><thead><tr><th>Bid No.</th><th>Title</th>'+
 '<th>Status and Deadline</th><th>Postings</th><th>Specs</th></tr></thead><tbody>'+row+'</tbody></table><p>Contact us</p></html>'
const media=(n,title)=>'<p><a data-entity-type="media" data-entity-uuid="11111111-2222-3333-4444-555555555555" '+
 'href="/media/'+n+'" title="Test">'+title+'</a></p>'
const proposal='<tr><td><p>12-26-101</p><p>Canvas Tote Bags</p></td><td><p><span>DUE DATE - Proposals are due electronically '+
 'to the Purchasing Office by 2:00 PM on Friday, January 15, 2027.</span></p></td><td>'+
 media(123,'Legal Ad')+media(124,'RFP Document')+media(125,'Addendum 1')+'</td><td>Open</td></tr>'
const college='<html><title>Bid/RFP/RFI Opportunities | Waubonsee Community College</title><link rel="canonical" href="'+il.url+'" />'+
 '<h3>Current Opportunities</h3><p>Vendors are responsible for checking this site to obtain addenda</p>'+
 '<table><thead><tr><th>Title</th><th>Information and Due Date</th><th>Documents<br /> Available</th><th>Status</th></tr></thead><tbody>'+
 proposal+'<tr><td><p>11-26-100</p><p>Printed T-Shirts</p></td><td>Sealed bids are due December 18, 2026.</td><td></td><td>Open</td></tr>'+
 proposal.replace('12-26-101','11-26-099').replace('Open','Closed')+
 '<tr><td><p>09-25-001</p></td><td></td><td><table></table></td><td>Awarded</td></tr></tbody></table></html>'
const event=(key,value)=>'<tr role="row"><td role="cell">'+key+'</td><td role="cell">'+value+'</td></tr>'
const rfp='<h2 class="news-item-headline"> RFP 55-2027 Canvas Tote Bags </h2><p>Deliver to campus.</p>'+
 '<p><a class="btn btn-outline-secondary" href="https://cwi.edu/file/rfp-55-2027-bags" data-entity-type="media" '+
 'data-entity-uuid="11111111-2222-3333-4444-555555555555" data-entity-substitution="canonical" title="RFP 55-2027 Bags">RFP 55-2027 Bags</a></p>'+
 '<table class="table table-style-align-center tablesaw tablesaw-stack" border="1" cellpadding="1" cellspacing="1" data-tablesaw-mode="stack" data-tablesaw-minimap role="table">'+
 '<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader" data-tablesaw-priority="persist">Event</th>'+
 '<th scope="col" role="columnheader" data-tablesaw-priority="1">Date(s)*</th></tr></thead><tbody role="rowgroup">'+
 event('Request for Proposal Issued &amp; Advertised','Dec. 23, 2026')+event('Question Period Ends','Jan. 12, 2027')+
 event('Proposals Due','Jan. 15, 2027, at 5 p.m. MT')+event('Proposal Opening (names of Proposers only)','Jan. 16, 2027, at 8 a.m. MT')+
 event('Intent to Award','Jan. 21, 2027')+'</tbody></table><p>*Dates are subject to change.</p>'
const cwi='<html><title>Procurement – Contracts &amp; Purchasing | College of Western Idaho</title><link rel="canonical" href="'+idaho.url+'" />'+
 '<li>Times are listed in Mountain&nbsp;Time (MT).</li>'+rfp+rfp.replaceAll('55-2027','54-2027').replace('Jan. 15, 2027','Dec. 18, 2026')+
 '<h2>Contact Us</h2></html>'
async function read(b,html,prev,time=at){
 let dir,calls=0
 const result=await refresh(b,prev,time,async(url,opt)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opt.method||'GET','GET')
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return new Response(html,{headers:{etag:'"unchanged"'}})
 },rows=>dir=register(rows,null,time))
 assert.equal(calls,1)
 const sources=combine([{...b,...result}],Date.parse(time))
 const jobs=async receipts=>(await plan(sources,{records:[]},[],[],time,receipts)).jobs
 return {dir,result,jobs,sources}
}

test('campus schedules preserve 64-hour limits and existing shard ownership',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,search,count] of [[mn,find('gc17'),5],[nj,find('gc100'),2],[il,find('gc23'),1],[idaho,find('gc151'),1]]){
  assert.equal(search.shard,b.shard)
  for(let h=0;h<64;h++)assert.equal([b,search].filter(x=>dueAt(x,h)).length,h%8===b.slot%8?1:0)
  const seed=boardSeed[b.key]
  assert.equal(seed.rows.length,count)
  assert.equal(seed.rows.filter(r=>r[5]).length,0)
  assert.equal(jurisdictionReport(combine([b],Date.parse(at)),b.state).universities.find(r=>r.key===b.key).status,'initial')
 }
})
for(const [b,html,record,edits,invalid] of [
 [idaho,cwi,rfp,[['5 p.m.','5:30 p.m.'],['-bags"','-bags-new"'],['Deliver to campus','Pick up'],['Jan. 12','Jan. 11']],
  [['Jan. 15','Feb. 29'],['5 p.m.','15 p.m.'],['5 p.m. MT','5 p.m. PT'],['Proposals Due','Bids Open'],
   ['Proposal Opening (names of Proposers only)','Proposals Due'],['rfp-55','rfp-53'],['cwi.edu/file','test.example/file'],
   ['<table class','<table hidden class'],['<p>Deliver','<p aria-hidden="true">Deliver'],
   ['Question Period Ends','Revised Deadline'],['Deliver to campus','Cancelled'],['Mountain&nbsp;Time','Central Time'],
   ['news-item-headline','archived'],['Request for Proposal Issued','Questions'],['<h2>Contact Us','<h2>Other']]],
 [il,college,proposal,[['2:00','3:00'],['media/124','media/127'],['Addendum 1','Addendum 2']],
  [['by 2:00','by 0:00'],['Friday','Saturday'],['Open','Closed'],['Legal Ad','Withdrawn'],
   ['December 18, 2026','January 18, 2027'],['media/124','media/123'],['/media/','//example.org/'],
   ['January 15','February 30'],['Awarded','Open'],['<span>','<span hidden>'],['DUE DATE','Question deadline']]],
 [mn,system,item,[['10:00','11:00'],['CST','CDT']],
  [['MnSCU','Other'],['1/15','2/29'],['General Opportunities','Closed'],['Sourcing #:','Other #:'],['10:00','14:00'],
   ['Closes:','Opens:'],['000002','000001'],['CSR','UTC'],['<hr/>',''],['<p>Closes','<p hidden>Closes']]],
 [nj,bids,row,[['2:00','3:00'],['-spec"','-spec-revised"'],['Addendum No. 1','Addendum No. 2']],
  [['Deadline','Opening'],['-1-ad','-2-ad'],['/media/','//external/'],['January 15','February 29'],['2:00','2:80'],
   ['Advertisement','Cancelled'],['Bid Specifications','Award'],['<td>&nbsp;','<td>spec'],['-spec"','-ad"']]]
]){
 test(b.name+' routes one fit and renews on changed evidence',async()=>{
  const {dir,jobs,sources,result}=await read(b,html)
  assert.equal(result.failure,undefined)
  assert.equal(dir.rows.filter(r=>r[5]).length,1)
  const tasks=await jobs({})
  assert.equal(tasks.length,1)
  const [task]=tasks
  assert.equal(task.href,b.url)
  assert.equal(task.due,'2027-01-15')
  assert.equal(task.type,'screen')
  assert.match(task.note,b===mn?/time zone/:/addenda/)
  const report=jurisdictionReport(sources,b.state)
  assert.equal(report.universities.find(v=>v.key===b.key).status,'current')
  assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
  const block={...dir,key:b.key,name:b.name,state:b.state,order:0,stale:false,initial:false}
  const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
  assert.equal(cards.filter(x=>x.id===task.id&&x.url===task.href).length,1)
  assert.doesNotMatch(JSON.stringify([dir,result,tasks,cards]),/sciquest|\/media\/|data-entity|555555555555/)
  const receipt={[task.key]:'2027-01-10T10:00:00Z'}
  const later=h=>read(b,h,result,'2027-01-01T00:47:55Z')
  assert.equal((await (await later(html)).jobs(receipt)).length,0)
  for(const edit of edits){
   const again=await (await later(html.replace(...edit))).jobs(receipt)
   assert.equal(again.length,1)
   assert.notEqual(again[0].key,task.key)
  }
 })
 test(b.name+' rejects ambiguous or missing events and preserves the prior capture',async()=>{
  const {result}=await read(b,html)
  for(const [from,to] of [[record,record+record],[b.url,b.url+'/other'],['Canvas Tote Bags','Award Notice'],['</html>',''],...invalid]){
   assert.ok(html.includes(from),from)
   const bad=await read(b,html.replace(from,to),result,'2027-01-01T00:47:55Z')
   assert.equal(bad.result.failure,'layout',from)
   assert.equal(bad.dir,undefined)
   assert.deepEqual(bad.result.items,result.items)
  }
  assert.equal((await read(b,html,result,'2027-02-01T03:00:00Z')).result.failure,'layout')
 })
}

test('Waubonsee keeps the last Central calendar day and rejects an expired-only board',async()=>{
 const last=await read(il,college,null,'2027-01-16T05:59:59Z')
 assert.equal(last.dir.rows.length,1)
 assert.equal((await last.jobs({})).filter(t=>t.type==='screen').length,1)
 assert.match(last.dir.rows[0][1],/^Addenda/)
 const gone=await read(il,college,last.result,'2027-01-16T06:00:00Z')
 assert.equal(gone.result.failure,'layout')
 assert.equal(gone.result.checked,last.result.checked)
})

test('CWI retains distinct RFP numbers on one page through Boise midnight',async()=>{
 const html=cwi.replace('Dec. 18, 2026','Jan. 15, 2027')
 const {dir,jobs,result}=await read(idaho,html,null,'2027-01-16T06:59:59Z')
 const tasks=await jobs({})
 assert.equal(dir.rows.length,2)
 assert.equal(new Set(tasks.map(t=>t.key)).size,2)
 assert.deepEqual(tasks.map(t=>t.id).sort(),['RFP 54-2027','RFP 55-2027'])
 const block={...dir,key:idaho.key,name:idaho.name,state:idaho.state,order:0,stale:false,initial:false}
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date('2027-01-16T06:59:59Z'))
 assert.deepEqual(cards.map(x=>x.phase),['Due today','Due today'])
 const replacement=html.replaceAll('54-2027','53-2027').replaceAll('Jan. 15','Jan. 18')
 const missing=await read(idaho,replacement,result,'2027-01-16T06:59:59.500Z')
 assert.deepEqual(missing.result.missing.items.map(i=>i.id),['RFP 54-2027'])
 const expired=await read(idaho,html,result,'2027-01-16T07:00:00Z')
 assert.equal(expired.result.failure,'layout')
 assert.equal((await expired.jobs({})).filter(t=>t.type==='screen').length,0)
 assert.equal((await read(idaho,replacement,result,'2027-01-16T07:00:00Z')).result.missing.items.length,0)
})
