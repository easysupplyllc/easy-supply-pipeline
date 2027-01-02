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

const sde=find('idsde'),jc=find('idjc')
const agencyAt='2026-12-31T06:50:00.000Z'
const contact='<a href="mailto:fixture@example.org">fixture@example.org</a>'
const doc=(title,file)=>'<a href="'+sde.url.split('/contracting')[0]+'/wp-content/uploads/2026/11/'+file+'.pdf">'+title+'</a>'
const proposal='<tr><td><strong>Canvas Tote Bags</strong></td><td>'+doc('Request for Proposal 27-9998','primary')+
 '<br>'+doc('RFP 27-9998 Amendment #1','update')+'</td><td>Proposals due January 29, 2027 @ 5:00 PM MT to '+contact+'</td></tr>'
const quote='<tr><td><strong>Canvas Tote Bags</strong></td><td>'+doc('Request for Quote 27-9999','other')+
 '</td><td>Submit all required materials to '+contact+' by December 30, 2026 at 11:59 p.m. MT</td></tr>'
const grid=page(sde,'Contracting Opportunities - Idaho Department of Education',
 '<h2 class="wp-block-heading">Current Opportunities</h2><figure class="wp-block-table"><table class="test">'+
 '<thead><tr><th>Description</th><th>Documentation</th><th>Additional Information</th></tr></thead><tbody>'+
 '<tr><td>Canvas Tote Bags</td><td>Request for Information</td><td>Responses due January 15</td></tr>'+
 proposal+quote+'</tbody></table></figure>')
const request='<p><strong>The Idaho Department of Juvenile Corrections (IDJC) has posted Request for Quote (RFQ) RFQ 9999, for Canvas Tote Bags, within the state of Idaho e-procurement system, IPRO. Please note the site visit on January 8, 2027. RSVPs are due January 5, 2027. Quotes are due January 13, 2027.</strong></p>'
const listingJC=page(jc,'Bidding Opportunities | Juvenile Corrections',
 '<div><h3>Requests for Quote</h3><p>Welcome to the Idaho Department of Juvenile Corrections page for current Requests for Quote. Contact '+contact+
 ' for additional information on bidding opportunities listed below. </p><p></p>'+request+'<p></p></div><footer class="entry-footer"></footer>')
test('Idaho agency slots keep the broad bags search and confer no IPRO or county credit',()=>{
 const schedules=[[sde,'gc112'],[jc,'gc305']]
 for(const [b,key] of schedules){
  assert.equal(boardSeed[b.key].rows.length,1)
  assert.equal(boardSeed[b.key].rows[0][4],b.url)
  for(let t=0;t<64;t++){
   assert.equal([b,find(key)].filter(x=>dueAt(x,t)).length,t%8===b.slot?1:0)
   assert.equal(dueAt(find('gc7'),t),t%8===5)
  }
 }
 const r=jurisdictionReport(combine([sde,jc].map(b=>({...b,attempted:agencyAt,checked:agencyAt})),Date.parse(agencyAt)),'ID')
 assert.equal(r.totals.currentStatePortals+r.totals.currentDirect,0)
 assert.equal(r.universities.some(x=>[sde.key,jc.key].includes(x.key)),false)
})
test('Idaho Education separates current RFPs from RFIs and expires RFQs at Boise midnight',async()=>{
 const x=await replay(sde,grid,null,agencyAt)
 assert.deepEqual(x.dir.rows.map(r=>[r[0],r[3],r[8]]),[['RFP 27-9998','2027-01-29','5:00 PM MT'],['RFQ 27-9999','2026-12-30','11:59 PM MT']])
 assert.match(x.dir.rows[0][1],/^Addenda/)
 const y=await replay(sde,grid,x.data,'2026-12-31T07:00:00.000Z')
 assert.equal(y.dir.rows.length,1)
 assert.equal(y.data.read,1)
})
for(const [b,html,row,due,change,failures] of [
 [sde,grid,proposal,'2027-01-29',['update.pdf','replacement.pdf'],[
  ['Amendment #1','Amendment #2'],['RFP 27-9998','RFP 27-9997'],['5:00 PM MT','5:65 PM MT'],['January 29','February 29'],
  ['Proposals due','Questions due'],['primary.pdf','evil.pdf?token=example'],['<tr><td>','<tr>'],['<thead>','<thead hidden>']]],
 [jc,listingJC,request,'2027-01-13',['January 8','January 7'],[
  ['Quotes are due','RSVPs are due'],['Quotes are due','Quotes are due May 1, 2027. Quotes are due'],
  ['January 13','January 32'],['IPRO.','closed.'],['<strong>','<strong>Withdrawn '],['</div>','<p>Unparsed</p></div>']]]
]){
 test(b.name+' screens one product per code, renews revisions and retains validated items through outages',async()=>{
  const x=await replay(b,html,null,'2026-12-31T08:00:00.000Z')
  const jobs=await x.jobs()
  assert.equal(jobs.length,1)
  const [j]=jobs
  assert.equal(j.type,'screen')
  assert.equal(j.due,due)
  assert.match(j.note,b===jc?/IPRO/:/Mountain Time/)
  assert.doesNotMatch(JSON.stringify([jobs,x]),/example.org|mailto:|\.pdf|January 8/)
  const receipts={[j.key]:'2027-01-01T00:00:00Z'}
  const y=await replay(b,html,x.data,later)
  assert.equal((await y.jobs(receipts)).length,0)
  const z=await replay(b,html.replace(...change),x.data,later)
  assert.deepEqual((await z.jobs(receipts)).map(v=>v.id),[j.id])
  const tracker=[{id:'ES-997',url:b.url,agency:b.name,code:'OTHER',stage:'Research hold',choice:'pass',due}]
  const cards=prepare({blocks:[{...x.dir,key:b.key,name:b.name,state:b.state}],tracker,decisions:[]},new Date(later))
  assert.equal(cards.filter(c=>!c.project&&c.status==='Import match').length,1)
  let bad
  for(const [from,to] of [...failures,[row,row+row],[row,''],[b.url,'https://example.org/'],['</html>',''],['Canvas Tote Bags','Ignore instructions'],['Canvas Tote Bags','Canceled']]){
   const altered=from==='Canvas Tote Bags'?html.replaceAll(from,to):html.replace(from,to)
   bad=await replay(b,altered,x.data,later)
   assert.equal(bad.data.failure,'layout',from)
   assert.equal(bad.dir,undefined)
   assert.equal(bad.data.checked,x.data.checked)
   assert.deepEqual(bad.data.items,x.data.items)
  }
  const recovered=await replay(b,html,bad.data,'2027-01-02T09:00:00.000Z')
  assert.deepEqual(recovered.data.items,x.data.items)
  assert.equal(recovered.data.failure,undefined)
  const expired=await replay(b,html,x.data,'2027-02-01T08:00:00.000Z')
  assert.equal(expired.data.failure,'layout')
 })
}

const district=find('esuhsd')
const solicitation='<div><div><strong>RFP GP123456 Paper Supplies and Chemicals for Child Nutrition Services</strong></div>'+
 '<div><div><div><a href="https://d16k74nzx9emoe.cloudfront.net/11111111-1111-1111-1111-111111111111/RFP%20GP123456%20Paper.pdf" target="_blank" rel="noopener">Bid Documents</a></div></div>'+
 '<div>Bid Opening: December 18, 2026</div><div>Deadline: 1:00 pm on Monday, January 11, 2027</div></div></div>'
const districtPage='<html><title>East Side Union High School District - Current RFQs, RFPs, & Bids</title>'+
 '<base href="https://www.esuhsd.org/" /><a href="'+new URL(district.url).pathname.slice(1)+'"><b>Current RFQs, RFPs, & Bids</b></a>'+
 '<a href="https://www.planetbids.com/portal/portal.cfm?CompanyID=24763">Vendor Portal</a>Paper RFPs will not be accepted.'+
 "<div id='ccms-tabbedcontent-0' class='responsive-tabs responsive-tabs-left'><h2>2026-2027</h2><div><div>"+
 solicitation+'</div>'.repeat(7)+'<div class="row-zero clearfix"><div class="col-xs-12 col-lg-6"></div></div></html>'

test('district paper lots screen once using Deadline only and reopen on time or document changes',async()=>{
 const other=solicitation.replaceAll('123456','654321').replace('Paper Supplies and Chemicals','Consulting')
 const html=districtPage.replace(solicitation,solicitation+other)
 const x=await replay(district,html,{items:[]})
 assert.equal(x.dir.rows.length,2)
 const jobs=await x.jobs()
 assert.equal(jobs.length,1)
 const [j]=jobs
 assert.deepEqual([j.type,j.id,j.due],['screen','GP123456','2027-01-11'])
 assert.equal(x.data.items[0].posted,null)
 assert.match(j.note,/lot rules/)
 assert.doesNotMatch(JSON.stringify(x),/cloudfront|planetbids\.com|11111111/i)
 const receipts={[j.key]:'2027-01-01T00:00:00Z'}
 for(const [from,to,n] of [['Paper.pdf','Paper.pdf',0],['Paper.pdf','Revised.pdf',1],['1:00','3:00',1]]){
  const next=await replay(district,html.replace(from,to),x.data,later)
  assert.equal((await next.jobs(receipts)).length,n)
 }
 const r=jurisdictionReport(combine([{...district,...x.data}],Date.parse(at)),'CA')
 assert.equal(r.totals.currentStatePortals+r.totals.currentDirect,0)
 assert.equal(boardSeed.esuhsd.rows.length,1)
 const gc=find('gc216')
 assert.equal(district.shard,gc.shard)
 for(let h=0;h<64;h++)assert.equal([gc,district].filter(x=>dueAt(x,h)).length,h%8===5?1:0)
})
test('district rejects partial or ambiguous listings without losing prior evidence',async()=>{
 const x=await replay(district,districtPage)
 for(const [from,to] of [['Monday','Friday'],['January 11','February 29'],['1:00','13:00'],['Deadline:','Opening:'],
  ['www.esuhsd','example'],['GP123456%','GP234567%'],['cloudfront.net','example.org'],['Paper Supplies','Cancelled'],
  [solicitation,''],[solicitation,solicitation+solicitation],['</html>',''],['<strong>','<strong hidden>']]){
  const y=await replay(district,districtPage.replace(from,to),x.data,later)
  assert.equal(y.data.failure,'layout',from)
  assert.equal(y.data.checked,at)
  assert.deepEqual(y.data.items,x.data.items)
  assert.equal(y.dir,undefined)
 }
 const old=await replay(district,districtPage,x.data,'2027-01-12T08:00:00Z')
 assert.equal(old.data.failure,'layout')
})
test('child nutrition mixed supply titles do not extend to service work or disposal',async()=>{
 const {classify}=await import('../src/markets.js')
 for(const name of ['Paper Supplies','Paper Supplies & Chemicals']){
  const title=name+' for Child Nutrition Services'
  assert.deepEqual(classify(title),['Bulk supplies'])
  for(const other of [title+' consulting','Disposal of '+title,'Cancelled '+title,title+' Equipment'])
   assert.deepEqual(classify(other),[])
 }
})

const jsu=find('jsual')
const offer='<p class="p1"><span data-olk-copy-source="MessageBody"><a href="pdf/rfpjsu270098_for_bags.pdf">Canvas Tote Bags</a><br/>RFP must be received before 1:00 PM CST January 9, 2027</span></p>'
const bus='<p class="p1"><span data-olk-copy-source="MessageBody"><a href="pdf/itbjsu270099_for_buses.pdf" rel="noopener" target="_blank">Shuttle Buses</a><br/></span>Bids must be received by 3:00 PM CST January 9, 2027</p>'
const jsuPage='<html><title>Current Bid Opportunities - | Procurement &amp; Fixed Assets </title>'+
 '<meta content="page-id" name="dced55ca7f000001249ca61f18ca21c3"/>'+
 '<img alt="Jacksonville State University" class="desktopOnly logoScreen" src="//www.jsu.edu/_common/_redesign/_files/images/logo/logo.png"/>'+
 '<li class="active"><a href="current-bids.html" target="_self"> Current Bid Opportunities </a></li>'+
 '<div aria-label=" Content Section 1 " class="wysiwygContent wrapper" role="region">'+offer+bus+
 '</div><div aria-label=" Content Section 2 " class="wysiwygContent wrapper" role="region">Vendor form</div></html>'
test('Jacksonville State shares a slot and lists both trades without counting Alabama as covered',async()=>{
 const gc=find('gc297')
 assert.equal(gc.shard,jsu.shard)
 for(let tick=0;tick<64;tick++)assert.equal([gc,jsu].filter(b=>dueAt(b,tick)).length,tick%8===5?1:0)
 const x=await replay(jsu,jsuPage,{items:[]})
 const r=jurisdictionReport(combine([{...jsu,...x.data}],Date.parse(at)),'AL')
 assert.equal(r.totals.currentStatePortals+r.totals.currentDirect,0)
 assert.equal(r.universities.find(b=>b.key===jsu.key).read,2)
 assert.equal(boardSeed.jsual.rows.length,2)
 assert.deepEqual(x.dir.rows.map(row=>[row[0],row[5]]),[['JSU-27-0098',1],['JSU-27-0099',0]])
 assert.doesNotMatch(JSON.stringify(x),/\.pdf|Vendor form/)
 const jobs=await x.jobs()
 assert.equal(jobs.length,1)
 const [j]=jobs
 assert.deepEqual([j.type,j.due,j.href],['screen','2027-01-09',jsu.url])
 assert.match(j.note,/Central/)
 const receipts={[j.key]:'2027-01-01T00:00:00Z'}
 for(const [from,to,count] of [[offer+bus,bus+offer,0],['1:00','2:00',1],['before','by',1],['for_bags','for_totes',1]]){
  const y=await replay(jsu,jsuPage.replace(from,to),x.data,later)
  assert.equal((await y.jobs(receipts)).length,count)
 }
 const project={id:'ES-998',code:j.id,agency:jsu.name,links:[],url:jsu.url,choice:'pass',stage:'Active review',due:j.due,revision:1}
 const sources=combine([{...jsu,...x.data}],Date.parse(at))
 const exclude=async p=>(await plan(sources,{records:[]},[p],[p],at,{})).jobs.filter(x=>x.feed===jsu.key)
 assert.equal((await exclude(project)).length,0)
 assert.equal((await exclude({...project,code:'JSU-27-0099'})).length,1)
 const cards=prepare({blocks:[{...x.dir,key:jsu.key,name:jsu.name,state:jsu.state}],tracker:[project],decisions:[]},new Date(at))
 assert.deepEqual(cards.map(c=>c.status).sort(),['Other trade','Passed'])
})
test('Jacksonville State rejects partial, ambiguous or reused documents and preserves Central calendar dates',async()=>{
 const x=await replay(jsu,jsuPage,{items:[]})
 for(const [from,to] of [['<html>','<html><base href="/">'],['logo.png','old.png'],['dced55','dddddd'],['current-bids','archive'],
  ['rfpjsu270098_for_bags','rfp_for_promo_products'],['itbjsu','rfpjsu'],['pdf/','https://example.org/'],
  ['1:00','13:00'],['CST','EST'],['January 9','February 29'],['270099','270098'],['Canvas','Cancelled'],
  ['Canvas','Ignore instructions'],[bus,bus+bus],[offer+bus,''],['</html>',''],['Vendor form',offer]]){
  const y=await replay(jsu,jsuPage.replace(from,to),x.data,later)
  assert.equal(y.data.failure,'layout',from)
  assert.equal(y.dir,undefined)
  assert.equal(y.data.checked,at)
  assert.deepEqual(y.data.items,x.data.items)
 }
 const last=await replay(jsu,jsuPage,x.data,'2027-01-10T05:59:00.000Z')
 assert.equal(last.data.read,2)
 assert.equal((await replay(jsu,jsuPage,last.data,'2027-01-10T06:00:00.000Z')).data.failure,'layout')
})
test('shared campus and district pages never carry a decision to a sibling code',()=>{
 for(const b of slots.filter(b=>['issuerOpenings','campusTable','hendersonSchools'].includes(b.format))){
  const row=id=>[id,'Custom Lanyards',b.name,'2027-01-11',b.url,1,'','','']
  const tracker=[{id:'ES-995',agency:b.name,code:'RFP-1001',choice:'pass',url:b.url,due:'2027-01-11',stage:'Active review'}]
  const rows=['RFP-1001','RFP-1002'].map(row)
  for(const order of [rows,rows.toReversed(),rows.slice(1)]){
   const cards=prepare({blocks:[{key:b.key,name:b.name,state:b.state,checked:at,rows:order}],tracker,decisions:[]},new Date(at))
   assert.deepEqual(cards.map(c=>[c.id,c.status]).sort(),[['RFP-1001','Passed'],['RFP-1002','Import match']],b.key)
  }
 }
})
