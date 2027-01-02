import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,campusFeeds,refresh,dueAt,combine} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const at='2026-12-30T21:35:00Z'
const board=k=>slots.find(b=>b.key===k)
const me=board('ums'),mi=board('occmi'),hi=board('hiebuys')
const head=(b,title)=>'<html><title>'+title+'</title><link rel="canonical" href="'+b.url+'">'
const doc=name=>"<a href='https://www.maine.edu/strategic-procurement/wp-content/uploads/sites/5/2026/12/"+name+".pdf' target='_blank'>"+name+".pdf</a>"
const start=head(me,'Bids - Upcoming - University of Maine System')+'<div class="block ums-procurement-table foo">'+
 '<table><thead><tr><th>Bid #</th><th>Due Date</th><th>Due Time</th><th>Commodity</th><th>Attachments</th><th>Addenda</th></tr></thead><tbody>'
const main=doc('2027-096-RFP-Promotional-Products')
const row='<tr><td>2027-096</td><td>04-Feb-2027</td><td>11:59 pm</td><td>'+main+'</td><td>'+
 doc('RFP-2027-096-A')+'</td><td>No addenda file(s) available</td></tr>'
const page=start+row+'</tbody></table></div></html>'
const h2='<h2 class="page__title type--orange">'
const tr=cells=>'<tr>'+cells.map(c=>'<td style="width: 33%;">'+c+'</td>').join('')+'</tr>'
const name='27-123-JR Logo T-Shirts'
const item=tr(['12/04/2026','<a title="'+name+'" href="https://www.bidnetdirect.com/mitn/oaklandcommunitycollege" target="_blank" rel="noopener">'+name+'</a>','1/5/2027 @ 2PM EST'])
const occ=head(mi,'Bid Opportunities | Oakland County, MI | Oakland Community College')+h2+'Current Bid Opportunities</h2>'+
 '<div class="table-responsive"><table class="table table-striped"><tbody>'+
 tr(['<strong>Bid Release Date</strong>','<strong>Project Description &amp; Bid No.</strong>','<strong>Bid Due Date</strong>'])+
 item+tr(Array(3).fill('&nbsp;'))+'</tbody></table></div>'+h2+'Past Bid Opportunities</h2>'+item.replaceAll('123','124')+'</html>'
async function replay(b,txt,prev,time=at){
 let registerRows
 const result=await refresh(b,prev,time,async (url,opt)=>{
  assert.equal(url,b.url)
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return new Response(txt,{headers:{etag:'"rev"'}})
 },rows=>registerRows=register(rows,null,time))
 return {result,registerRows}
}
async function jobs(b,r){
 return (await plan([{...b,...r,status:'updated'}],{records:[]},[],[],at)).jobs
}
test('new issuer grids keep full rotation limits, separate campuses and unconfirmed seeds',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(let i=0;i<64;i++){
  assert.equal([me,mi,board('gc15'),board('gc26')].filter(b=>dueAt(b,i)).length,i%8===5?2:0)
 }
 for(const b of [me,mi]){
  assert.ok(campusFeeds.includes(b))
  assert.equal(countyCode(b),undefined)
  const r=jurisdictionReport(combine([b],Date.parse(at)),b.state)
  assert.equal(r.universities.find(x=>x.key===b.key).status,'initial')
  assert.equal(r.states[0].portal.status,'gap')
  assert.equal(r.totals.currentDirect,0)
  assert.equal(boardSeed[b.key].rows.length,1)
  assert.equal(boardSeed[b.key].rows[0][5],0)
 }
})
test('only current goods reach screening once, UMS file changes reopen review, MITN stays external',async()=>{
 for(const [b,txt,due] of [[me,page,'2027-02-04'],[mi,occ,'2027-01-05']]){
  const {result,registerRows}=await replay(b,txt)
  assert.equal(result.read,1)
  assert.equal(registerRows.rows.length,1)
  assert.equal(registerRows.rows[0][5],1)
  const tasks=await jobs(b,result)
  assert.equal(tasks.length,1)
  assert.equal(tasks[0].type,'screen')
  assert.equal(tasks[0].due,due)
  assert.equal(tasks[0].id,registerRows.rows[0][0])
  assert.equal(tasks[0].href,registerRows.rows[0][4])
  assert.ok(tasks[0].href.startsWith('https://'+new URL(b.url).host+'/'))
  assert.match(tasks[0].note,b===me?/UMS/:/MITN/)
  const next=async text=>(await replay(b,text,result,'2026-12-31T13:47:00Z')).result
  assert.equal((await jobs(b,await next(txt)))[0].key,tasks[0].key)
  const changed=txt.replace(b===me?'No addenda file(s) available':'2PM EST',b===me?doc('2027-096-Addendum-1'):'3PM EST')
  const key=(await jobs(b,await next(changed)))[0].key
  assert.notEqual(key,tasks[0].key)
  if(b===me)assert.notEqual((await jobs(b,await next(changed.replaceAll('Addendum-1','Addendum-2'))))[0].key,key)
 }
})
test('expired, ambiguous or misbound public rows cannot replace verified listings',async()=>{
 for(const [b,txt,edits] of [
  [me,page,[[row,row+row],[row,''],['04-Feb','29-Feb'],['04-Feb-2027','01-Dec-2026'],['11:59','13:59'],
   ['096-A','099-A'],['No addenda file(s) available',doc('2027-096-Cancellation')],['www.maine.edu/strategic-procurement/wp','elsewhere.example/wp'],[main,main+main],['Due Date','Opening']]],
  [mi,occ,[[item,item+item],[item,''],['Current Bid','Closed Bid'],['123','222'],['bidnetdirect','elsewhere'],
   ['2PM','26PM'],['1/5/2027','12/1/2026'],['1/5/2027','12/13/2026'],['1/5/2027 @ 2PM EST','CANCELLED']]]
 ]){
  const {result}=await replay(b,txt)
  for(const [from,to] of [...edits,[b.url,'https://elsewhere.example/'],['</html>','']]){
   const next=await replay(b,txt.replace(from,to),result,'2026-12-31T13:47:00Z')
   assert.equal(next.result.failure,'layout',from)
   assert.deepEqual(next.result.items,result.items)
   assert.equal(next.registerRows,undefined)
  }
 }
})
test('Aloha uses Honolulu calendar rollover, never validates expired-only pages or partial grids',async()=>{
 const id='B-27-STATEPROC-00000800'
 const cells=['<a href="/bso/external/bidDetail.sda?docId='+id+'&amp;external=true&amp;parentUrl=close">'+id+'</a>',id,'Procurement','','','','Logo T-Shirts','12/30/2026 2:00 PM','','Sent','']
 const bid='<tr data-ri="0">'+cells.map(x=>'<td>'+x+'</td>').join('')+'</tr>'
 const html='Aloha eBUYS - /view/search/external/advancedSearchBid.xhtml - openBids=true<th>Bid Opening Date</th><span class="ui-paginator-current">1-1 of 1</span><tbody id="bidSearchResultsForm:bidResultId_data">'+bid+'</tbody>'
 const {result}=await replay(hi,html,null,'2026-12-31T09:59:00Z')
 assert.equal(result.read,1)
 const checks=async state=>(await plan(combine([{...hi,...state}],Date.parse(state.attempted)),{records:[]},[],[],state.attempted)).jobs
 const [job]=await checks(result)
 const held=await refresh(hi,result,'2026-12-31T10:00:00Z',async()=>new Response(null,{status:403}))
 assert.deepEqual(await checks(held),[])
 assert.equal(job.type,'verify date')
 assert.match(job.note,/opening 12\/30\/2026/)
 assert.equal(job.due,null)
 const next=await replay(hi,html,result,'2026-12-31T10:00:00Z')
 assert.equal(next.result.failure,'layout')
 assert.deepEqual(next.result.items,result.items)
 for(const txt of [html+html,html.replace(bid,bid+'<tr></tr>')])assert.equal((await replay(hi,txt)).result.failure,'layout')
 const mixed=html.replace(bid,bid+bid.replace('ri="0"','ri="1"').replaceAll('00800','00801').replace('12/30','12/31')).replace('1-1 of 1','1-2 of 2')
 const {registerRows}=await replay(hi,mixed,result,'2026-12-31T10:00:00Z')
 assert.deepEqual(registerRows.rows.map(r=>r[0]),['B-27-STATEPROC-00000801'])
})

const mo=board('truman'),lake=board('lssu')
const privacy='omitted-contact'
const columns=(tag,cells)=>cells.map((x,i)=>'<'+tag+' class="column-'+(i+1)+'">'+x+'</'+tag+'>').join('')
const moRow='<tr class="row-2">'+columns('td',[
 '<a href="https://c3c5e312.delivery.rocketcdn.me/wp-content/uploads/2026/12/2027-03-Shirts.pdf">2027-03</a>',
 '','Logo T-Shirts','Monday, January 4, 2027 ',privacy])+'</tr>'
const moPage=head(mo,'Open Bids - Truman State University')+
 '<table id="tablepress-16" class="tablepress tablepress-id-16 table-condensed"><thead><tr class="row-1">'+
 columns('th',['Project','Addendum/Additional','Project Name','Date Due','Buyer'])+
 '</tr></thead><tbody class="row-hover">'+moRow+'</tbody></table></html>'
const cells=arr=>arr.map(x=>'<td><p>'+x+'</p></td>').join('')
const lakeRow='<tr class="row2">'+cells(['01/04/2027',
 '<a href="https://www.lssu.edu/wp-content/uploads/2026/12/LSSU_RFQ_27-0001_Blankets.pdf">27-0001</a>',
 'Blankets',privacy])+'</tr>'
const lakePage=head(lake,'Current RFQs and RFPs | Lake Superior State University')+
 '<table class="table table-striped table-bordered"><tbody><tr class="row1">'+
 cells(['Due Date','Number','Description','Contact'])+'</tr>'+lakeRow+'</tbody></table></html>'
test('Truman and Lake Superior share alternates with idle searches, never state or county credit',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,pair] of [[mo,'gc8'],[lake,'gc18']]){
  for(let h=0;h<64;h++)assert.equal([b,board(pair)].filter(x=>dueAt(x,h)).length,h%8===b.slot%8?1:0)
  const geo=jurisdictionReport(combine([b],Date.parse(at)),b.state)
  assert.equal(geo.universities.find(s=>s.key===b.key).status,'initial')
  assert.equal(geo.totals.currentStatePortals,0)
  assert.equal(countyCode(b),undefined)
  assert.equal(boardSeed[b.key].rows.length,1)
  assert.equal(boardSeed[b.key].rows[0][5],0)
 }
})
test('dated product rows reach one screening each, sole source stays in discovery only',async()=>{
 for(const [b,html] of [[mo,moPage],[lake,lakePage]]){
  const {result,registerRows}=await replay(b,html)
  assert.equal(result.read,1)
  const tasks=await jobs(b,result)
  assert.deepEqual(tasks.map(t=>[t.type,t.id,t.due,t.href]),[['screen',registerRows.rows[0][0],'2027-01-04',registerRows.rows[0][4]]])
  assert.match(tasks[0].note,/receipt time/)
  assert.doesNotMatch(JSON.stringify([tasks,registerRows,result]),/rocketcdn|omitted-contact/)
  const repeated=await replay(b,html,result,'2026-12-31T13:47:00Z')
  assert.deepEqual((await jobs(b,repeated.result)).map(x=>x.key),[tasks[0].key])
  const changed=await replay(b,html.replace('.pdf','_rev.pdf'),result,'2026-12-31T13:47:00Z')
  assert.equal(changed.result.read,1)
  assert.notEqual((await jobs(b,changed.result))[0].key,tasks[0].key)
 }
 const sole=await replay(mo,moPage.replaceAll('2027-03','SS27-03').replace('Logo','Sole Source Logo'))
 assert.equal(sole.registerRows.rows[0][5],0)
 assert.deepEqual(await jobs(mo,sole.result),[])
})
test('local day boundaries, table drift and conflicting identifiers fail closed',async()=>{
 for(const [b,html,row,edits,midnight] of [
  [mo,moPage,moRow,[['Monday','Tuesday'],['rocketcdn','other'],['2027-03','2027-04'],['column-2"></td>','column-2">Addendum</td>']],6],
  [lake,lakePage,lakeRow,[['01/04','02/31'],['27-0001','27-0002'],['LSSU_RFQ','LSSU_AWARD'],['Due Date','Opening']],5]
 ]){
  const {result}=await replay(b,html)
  const day='2027-01-05T0'
  assert.equal((await replay(b,html,result,day+(midnight-1)+':59:59Z')).result.read,1)
  assert.equal((await replay(b,html,result,day+midnight+':00:00Z')).result.failure,'layout')
  for(const [from,to] of [...edits,[row,row+row.replace('2"','3"')],[row,''],['</html>',''],[b.url,b.url+'x']]){
   const next=await replay(b,html.replace(from,to),result,'2026-12-31T13:47:00Z')
   assert.equal(next.result.failure,'layout',from)
   assert.deepEqual(next.result.items,result.items)
   assert.equal(next.registerRows,undefined)
  }
 }
})

const arts=board('usao'),iu=board('iu'),ws=board('wright')
const artsRow='<div class="usao26-card-grid__card"><div class="usao26-card-grid__card-number" aria-hidden="true"></div>'+
 '<h3 class="usao26-card-grid__card-heading">Logo T-Shirts</h3><div class="usao26-card-grid__card-description">'+
 '<p class="p1"><strong>RFP No.:</strong> USAO-ABC-RFP-2027-07<br><span class="s1"><strong>Issue Date:</strong></span> December 4, 2026'+
 '<br><span class="s1"><strong>Response Deadline:</strong></span> January 7, 2027, at 2:00 PM CST</p></div>'+
 '<a class="usao26-card-grid__card-button" href="/vendors/documents/2026/shirts_RFP-2027-07.pdf">View Full Details</a></div>'
const artsPage=head(arts,'Vendor Bid Opportunities with the University of Science and Arts of Oklahoma | University of Science and Arts of Oklahoma')
 .replace('www.usao.edu','usao.edu')+'<h2 class="usao26-card-grid__heading">Current Open RFPs</h2>'+
 '<div class="usao26-card-grid__grid">'+artsRow+'</div></div></div><p><div class="usao26-accordion"></div></html>'
const iuDoc='<li><a href="documents/rfp-xyz-9000-2027-goods.pdf" target="_blank">Statement of Needs</a></li>'
const iuRow='<tr><td>RFP-XYZ-9000-2027</td><td>Logo T-Shirts</td><td><ul style="list-style-type: none; padding-left: 0; margin-left: 0;">'+iuDoc+
 '</ul></td><td>December 07, 2026</td><td>January 3, 2027 10:00 AM EST</td><td>January 7, 2027 1:00 PM EST</td>'+
 '<td><a href="/purchasing/public-bids/rfp-xyz-9000-2027.html"><button class="button">Apply to bid</button></a></td></tr>'
const iuPage='<html><title>Public Bid Postings: Purchasing: Office of Procurement Services: Indiana University</title>'+
 '<link href="'+iu.url+'" itemprop="url" rel="canonical"/><table class="rvt-table rvt-m-top-md"><caption class="rvt-sr-only">Public Bid Postings table</caption>'+
 '<thead><tr>'+['Reference Number','Commodity/Service Description','Addendum','Date Released','Pre-Proposal Date/Time','Closing Date/Time','Contact']
  .map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+iuRow+'</tbody></table></html>'
const mail='<a href="mailto:sample@wright.edu">sample@wright.edu</a>.</p>'
const wsRow='<h3>Request For Quote #9101001: Logo T-Shirts</h3><p>Wright State University is currently accepting quotes for its 9101001 RFQ Logo T-Shirts.</p>'+
 '<p>For more information, or to receive a copy of the RFQ documents, please email '+mail
const itn='<h3><br> Invitation to Negotiate #9101002: Blankets</h3><p>Wright State University is currently accepting proposals for ITN #9101002 Blankets.</p>'+
 '<p>Proposals will be accepted in the Procurement Office until Thursday, January 7, 2027 at 3 p.m. EST</p><p>ITN documents may be obtained by emailing '+mail
const wsPage=head(ws,'Bid Notices | Financial Operations | Wright State University')+'<hr><h2>Procurement Bid Notices</h2>'+wsRow+itn+
 '<hr><h2 id="design-construction">Facilities Design &amp; Construction Bid Notices</h2><h3>Other T-Shirts</h3></html>'
test('three campus feeds replace alternate empty search ticks without state, county or seed credit',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,key,count] of [[arts,'gc135',1],[iu,'gc110',2],[ws,'gc101',3]]){
  for(let h=0;h<64;h++)assert.equal([b,board(key)].filter(x=>dueAt(x,h)).length,h%8===b.slot%8?1:0)
  const report=jurisdictionReport(combine([b],Date.parse(at)),b.state)
  assert.equal(report.universities.find(u=>u.key===b.key).status,'initial')
  assert.equal(report.totals.currentStatePortals,0)
  assert.equal(countyCode(b),undefined)
  const seed=boardSeed[b.key].rows
  assert.equal(seed.length,count)
  assert.ok(seed.every(r=>r[4]===b.url&&r[5]===0))
 }
})
test('USAO and IU separate response dates from meetings, retain one screen and renew on changed files',async()=>{
 for(const [b,page,edit] of [[arts,artsPage,['shirts_','updated_']],[iu,iuPage,['-goods.pdf','-goods2.pdf']]]){
  const {result,registerRows}=await replay(b,page)
  assert.equal(result.read,1)
  assert.equal(registerRows.rows[0][3],'2027-01-07')
  assert.equal(registerRows.rows[0][5],1)
  const [task]=await jobs(b,result)
  assert.equal(task.type,'screen')
  assert.equal(task.href,b.url)
  assert.doesNotMatch(JSON.stringify([task,registerRows,result]),/\.pdf|\.html"><button/)
  const again=await replay(b,page,result,'2026-12-31T15:47:00Z')
  assert.deepEqual((await jobs(b,again.result)).map(t=>t.key),[task.key])
  const updated=await replay(b,page.replace(...edit),result,'2026-12-31T15:47:00Z')
  assert.notEqual((await jobs(b,updated.result))[0].key,task.key)
 }
 const doc=iuDoc.replace('goods','extra').replace('Statement of Needs','Addendum 1')
 const amended=await replay(iu,iuPage.replace(iuDoc,iuDoc+doc))
 assert.match(amended.registerRows.rows[0][1],/^Addenda/)
})
test('Wright procurement leaves an undated RFQ for verification and isolates the dated ITN',async()=>{
 const {result,registerRows}=await replay(ws,wsPage)
 assert.deepEqual(registerRows.rows.map(r=>[r[0],r[3]]),[['9101001',''],['9101002','2027-01-07']])
 const tasks=await jobs(ws,result)
 assert.deepEqual(tasks.map(t=>[t.id,t.type]).sort(),[['9101001','verify date'],['9101002','screen']])
 assert.doesNotMatch(JSON.stringify([tasks,result,registerRows]),/@|mailto|Other T-Shirts/)
 const next=await replay(ws,wsPage,result,'2027-01-08T05:00:00Z')
 assert.deepEqual(next.registerRows.rows.map(r=>r[0]),['9101001'])
})
test('partial or conflicting campus postings preserve the prior snapshot without a new register',async()=>{
 for(const [b,html,row,edits] of [
  [iu,iuPage,iuRow,[['xyz-9000','xyz-9001'],['9000-2027.html','9001-2027.html'],['January 3','January 9'],['January 7','February 29'],['Closing Date','Pre-Bid Date'],['Statement of Needs','Cancellation']]],
  [arts,artsPage,artsRow,[['Response Deadline','Question Deadline'],['07.pdf','08.pdf'],['usao.edu','other.edu'],['2:00','2:60'],['December 4, 2026','December 4, 2027']]],
  [ws,wsPage,wsRow,[['Thursday','Friday'],['9101001','9101002'],['accepting quotes','accepting withdrawals'],['3 p.m.','13 p.m.'],['. EST','. EST and extended'],['#9101002: Blankets','#9101002: Hats']]]
 ]){
  const {result}=await replay(b,html)
  for(const [from,to] of [...edits,[row,row+row],['</html>',''],['Logo T-Shirts','Awarded T-Shirts']]){
   const next=await replay(b,html.replace(from,to),result,'2026-12-31T15:47:00Z')
   assert.equal(next.result.failure,'layout',b.key+': '+from)
   assert.deepEqual(next.result.items,result.items)
   assert.equal(next.registerRows,undefined)
  }
 }
})

test('Aloha binds each detail to the correct row and rejects hidden or orphan opening cells',async()=>{
 const id='B-27-STATEPROC-00000800'
 const link='<a href="/bso/external/bidDetail.sda?docId='+id+'&amp;external=true&amp;parentUrl=close">'+id+'</a>'
 const cells=[link,id,'Procurement','','','','Logo T-Shirts','01/12/2027 2:00 PM','','Sent','']
 const bid='<tr data-ri="0">'+cells.map(x=>'<td>'+x+'</td>').join('')+'</tr>'
 const page='Aloha eBUYS - /view/search/external/advancedSearchBid.xhtml - openBids=true<th>Bid Opening Date</th><span class="ui-paginator-current">1-1 of 1</span><tbody id="bidSearchResultsForm:bidResultId_data">'+bid+'</tbody>'
 const at='2027-01-02T06:00:00Z'
 const {result}=await replay(hi,page,null,at)
 assert.equal(result.read,1)
 for(const bad of ['<!--'+page+'-->','<script>'+page+'</script>',page.replace(bid,bid+'<td>Sent</td>'),
  page.replace('Sent','<del>Sent</del>'),page.replace('Logo T-Shirts','Logo T-Shirts<td>'),
  page.replace('ri="0"','ri="0" hidden'),page.replace('data">','data" hidden>'),
  page.replace(link,link.replace('>'+id+'<','><')+id),
  page.replace(link,id).replace('Procurement',link),page.replace('<td>01/','<td hidden>01/'),
  page.replace(link,link+'<a href="/bso/external/bidDetail.sda?docId=other"></a>')]){
  const failed=await replay(hi,bad,result,'2027-01-02T14:00:00Z')
  assert.equal(failed.result.failure,'layout')
  assert.equal(failed.result.checked,result.checked)
  assert.deepEqual(failed.result.items,result.items)
 }
})
