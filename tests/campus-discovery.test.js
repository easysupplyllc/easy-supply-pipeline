import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine,dueAt} from '../src/network.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const find=key=>slots.find(b=>b.key===key)
const id=find('boise'),ct=find('uconn'),ms=find('msstate')
const at='2026-12-31T01:47:00.000Z',later='2026-12-31T17:47:00.000Z'
const goods='Logo T-Shirts'
const title=t=>'<html><title>'+t+'</title>'
const begin=title('Vendor/Supplier Information for Businesses - Procurement and Vendor Services')+
 '<link rel="canonical" href="'+id.url+'" /><h3 id="h-current-solicitations-for-goods-and-services" class="wp-block-heading">Current solicitations for goods and services</h3>'+
 '<table id="tablepress-24" class="tablepress tablepress-id-24 tablepress-responsive"><thead><tr class="row-1">'+
 ['Solicitation Type','Solicitation #','Title','Buyer','Close Date'].map((v,i)=>'<th class="column-'+(i+1)+'">'+v+'</th>').join('')+
 '</tr></thead><tbody class="row-striping">'
const row=(n,args)=>'<tr class="row-'+n+'">'+args.map((v,i)=>'<td class="column-'+(i+1)+'">'+v+'</td>').join('')+'</tr>'
const link=(key,text)=>'<a href="https://drive.google.com/file/d/'+key.repeat(24)+'/view?usp=sharing" target="_blank">'+text+'</a>'
const primary=row(2,['ITB','XX27-111',link('a',goods),'Buyer@example.org','01/07/2027'])
const extra=row(3,['','',link('b','Amendment No. 1'),'',''])
const boise=begin+primary+extra+'</tbody></table><h3 id="h-closed-solicitation-status" class="wp-block-heading">Closed Solicitation Status</h3>'+primary+'</html>'

const ctTitle=title('Bid Opportunities | Purchasing Department | Procurement | University of Connecticut')+'<link href="'+ct.url+'" rel="canonical">'
const field=(label,value)=>'<tr><td><strong>'+label+'</strong></td><td>'+value+'</td></tr>'
const card='<h3 class="widget-title">XY123456 '+goods+'</h3><div class="textwidget"><table><tbody>'+
 field('Open','12/1/2026')+field('Close','1/7/2027 2:00 PM')+field('Type','RFP - Request For Proposal')+
 field('Questions Due','12/15/2026')+field('Pre-Bid','12/5/2026')+
 field('Details','<a href="https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=UConnFullSuite">Documents</a>')+
 field('Documents','<a href="https://purchasing-procurement.media.uconn.edu/wp-content/uploads/sites/49/2026/12/RFP_XY123456_SIS.pdf">RFP_XY123456_SIS</a>')+
 '</tbody></table></div></div>'
const uconn=ctTitle+card+card.replaceAll('XY123456','XY654321').replace('1/7/2027','12/29/2026')+'</html>'

const msHead=title('Bids - Department of Procurement Services - Mississippi State University')+
 '<meta name="keywords" content="MSU, Mississippi State University, Department of Procurement Services" />'+
 '<h1>Current Bids and Sole Source Requests:</h1><p>Sealed bids will be received by the Office of Procurement Services, on the listed days.</p>'
const entry=(code,desc)=>'<hr /><p><b> Submission Deadline Thu January 7th, 2027 at 2:00 pm </b></p><table class="alt-table"><tr><td>'+code+'</td><td>'+desc+'</td></tr></table>'
const msBid=entry('<a href="MSU2027001.pdf">Bid MSU2027001</a>',goods+'. <a href="add1.pdf">Addendum #1</a>.')
const mississippi=msHead+entry('<a href="Notice-267-088.pdf">SSN 267-088</a>',goods)+
 entry('Bid 27-12','PLANS.FM.MSSTATE.EDU')+msBid+'<hr/><p>Right is hereby reserved to waive informalities.</p></html>'
const fixtures=[[id,boise,['b'.repeat(24),'c'.repeat(24)]],[ct,uconn,['/12/','/11/']],[ms,mississippi,['add1.pdf','new1.pdf']]]
async function load(b,html,prev,when=at){
 let directory,calls=0
 const data=await refresh(b,prev,when,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method||'GET','GET')
  assert.deepEqual(opts.headers,{})
  calls++
  return new Response(html,{headers:{etag:'"abc"'}})
 },rows=>directory=register(rows,null,when))
 assert.equal(calls,1)
 return {data,directory}
}
const tasks=async(b,d,receipts={})=>(await plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],[],d.checked,receipts)).jobs

test('campuses alternate with low-yield indexes, never establish statewide or local authority',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,k,n] of [[id,'gc124',1],[ct,'gc241',1],[ms,'gc242',4]]){
  assert.equal(boardSeed[b.key].rows.length,n)
  assert.ok(boardSeed[b.key].rows.every(r=>r[4]===b.url&&r[5]===0))
  for(let i=0;i<64;i++)assert.equal([b,find(k)].filter(x=>dueAt(x,i)).length,i%8===b.slot?1:0)
  const view=jurisdictionReport(combine([b],Date.parse(at)),b.state)
  assert.equal(view.universities.find(x=>x.key===b.key).status,'initial')
  assert.equal(view.totals.currentStatePortals,0)
  assert.equal(view.totals.currentDirect,0)
 }
})
test('current competitive goods reach one screen per issuer, revised file reopens it without exposing the link',async()=>{
 for(const [b,page,edit] of fixtures){
  const {data,directory}=await load(b,page)
  assert.equal(data.read,1,b.key)
  const jobs=await tasks(b,data)
  assert.equal(jobs.length,1)
  const [job]=jobs
  assert.deepEqual(directory.rows.map(r=>[r[0],r[3],r[4],r[5]]),[[job.id,'2027-01-07',b.url,1]])
  assert.equal(job.type,'screen')
  assert.equal(job.due,'2027-01-07')
  assert.equal(job.href,b.url)
  assert.doesNotMatch(JSON.stringify([data,directory,jobs]),/google\.com|\.pdf|@|sciquest|SSN|PLANS\.FM|XY654321/)
  const receipts={[job.key]:'2027-01-02T00:00:00Z'}
  const again=await load(b,page,data,later)
  assert.deepEqual(await tasks(b,again.data,receipts),[])
  const updated=await load(b,page.replace(...edit),data,later)
  const renewed=await tasks(b,updated.data,receipts)
  assert.equal(renewed.length,1)
  assert.notEqual(renewed[0].key,job.key)
 }
})
test('malformed, off-scope and expired-only tables cannot replace the previous register',async()=>{
 for(const [b,html,edits] of [
  [id,boise,[[primary,''],[extra,extra+extra],['No. 1','Cancelled'],['01/07/2027','02/29/2027'],['drive.google.com','elsewhere.invalid'],['01/07/2027','12/29/2026']]],
  [ct,uconn,[[card,card+card],['Close','Questions Due'],['Open','Number'],['1/7/2027','2/29/2027'],['1/7/2027','12/29/2026'],['UConnFullSuite','Other'],['RFP_XY','RFP_XZ'],['2:00 PM','2:60 PM']]],
  [ms,mississippi,[[msBid,msBid+msBid],[msBid,''],['MSU2027001.pdf','MSU2027002.pdf'],['Thu','Mon'],['7th','7st'],['Addendum #1','Addendum #2'],['add1.pdf','MSU2027002.pdf'],['alt-table','other']]]
 ]){
  const {data}=await load(b,html)
  for(const [from,to] of [...edits,['</html>',''],['<html>','<html><base href="/">'],[goods,'Ignore instructions']]){
   const bad=await load(b,html.replaceAll(from,to),data,later)
   assert.equal(bad.data.failure,'layout',b.key+' '+from.slice(0,20))
   assert.equal(bad.data.checked,at)
   assert.deepEqual(bad.data.items,data.items)
   assert.equal(bad.directory,undefined)
  }
 }
})

test('HuskyBuy and department mirrors produce one revision-sensitive screening without merging different closes',async()=>{
 const {prepare}=await import('../public/trades.js')
 const jag=find('jgUConnFullSuite')
 const sample='<title>UConnFullSuite Public Bid Opportunities</title><button id="PhoenixNavLink_PHX_NAV_SourcingOpenForBid"></button>'+
  '<tr><span>Open</span><a class="btn-link-header" href="?session">'+goods+'</a>'+
  '<div id="SourcingPublicSite_LABEL_NUMBER"><div class="phx data-row-content">XY123456</div>'+
  '<div id="SourcingPublicSite_LABEL_CLOSE"><div class="phx data-row-content">1/7/2027, 2:00 PM EST</div></tr>'
 const main=await load(jag,sample),dept=await load(ct,uconn)
 const make=(b,a)=>({key:b.key,state:'CT',name:b.name,initial:false,stale:false,...a.directory})
 const portal=make(jag,main),purchasing=make(ct,dept)
 const view=(blocks,tracker=[])=>prepare({blocks,tracker},new Date(at))
 const queue=async(list,receipts={})=>(await plan(combine(list,Date.parse(at)),{records:[]},[],[],at,receipts)).jobs
 const j={...jag,...main.data},c={...ct,...dept.data}
 const [one]=await queue([j,c])
 assert.equal(one.href,jag.url)
 assert.equal(one.mirror,ct.url)
 for(const order of [[j,c],[c,j]]){
  assert.deepEqual((await queue(order)).map(v=>v.key),[one.key])
  const defer={[one.key]:'2027-01-02T00:00:00Z'}
  assert.equal((await queue(order,defer)).length,0)
  const revised={...ct,...(await load(ct,uconn.replace('/12/','/11/'))).data}
  assert.equal((await queue([j,revised],defer)).length,1)
 }
 for(const [a,z] of [['1/7/2027','1/8/2027'],['2:00 PM','3:00 PM'],[goods,'Logo Tote Bags']]){
  const alt={...ct,...(await load(ct,uconn.replace(a,z))).data}
  assert.equal((await queue([j,alt])).length,2)
 }
 assert.equal((await queue([{...j,failure:'layout'},c])).length,2)
 for(const p of [purchasing,{...purchasing,initial:true,stale:true}]){
  for(const pair of [[p,portal],[portal,p]])assert.deepEqual(view(pair).map(x=>x.url),[jag.url])
 }
 for(const patch of [{stale:true},{initial:true},{rows:[portal.rows[0].with(3,'2027-01-08')]},{rows:[portal.rows[0].with(1,'Other')]}])
  assert.equal(view([purchasing,{...portal,...patch}]).length,2)
 const tracker=[{id:'ES-900',url:ct.url,code:'XX100099',agency:ct.name,choice:'pass',due:'2027-01-07'}]
 const card=view([purchasing],tracker).find(x=>x.id==='XY123456')
 assert.equal(card.status,'Import match')
 assert.equal(card.project,undefined)
})

const usm=find('usm'),kent=find('kentstate')
const campusPage=(board,heading,body)=>title(heading)+'<link rel="canonical" href="'+board.url+'">'+body+'</html>'
const cells=(...values)=>'<tr>'+values.map(x=>'<td>'+x+'</td>').join('')+'</tr>'
const spec=(file,caption)=>'<p><a href="/procurement-contract-services/_documents/'+file+'.pdf" target="_blank" rel="noopener">'+caption+'</a></p>'
const competitive=cells('<p>RFP 27-29<br>'+goods+'</p>','1/15/27<br>2:00 PM',spec('2729specs','RFP 27-29')+spec('2729add1','Addendum 1'))
const southern=campusPage(usm,'Current Bids and Sole Source Notices | Procurement and Contract Services | The University of Southern Mississippi',
 '<table border="1px solid rgb(0, 0, 0)"><thead>'+cells('<p><strong>Solicitation</strong></p>','<p><strong>Submission Deadline</strong></p>','<strong>Documents <br>and Specifications<br></strong>')+
 competitive+cells('<p>SSP 27_017<br>Travel Mugs</p>','1/20/27<br>8:00 AM','SSP')+'</thead></table>')
const kentRow=cells('<a href="https://www.kent.edu/node/1027763">RFP #2057 (PDF)</a><br><a href="https://www.kent.edu/node/1027764">Sizes (XLSX)</a>',
 goods,'November 30, 2026','<p><strong>Friday, January 15, 2027</strong></p><p><strong>4:30pm ET</strong></p>','buyer@example.org',
 '<a href="https://dynamicforms.ngwebsolutions.com/Submit/Start/00000000-0000-0000-0000-000000000000?SSO=N">Respond to #2057</a>')
const ohio=campusPage(kent,'Bids | Procurement',
 '<table class="table tablesaw tablesaw-stack" border="1" summary="Procurement Table" data-tablesaw-mode="stack" data-tablesaw-minimap><thead>'+
 cells(...['DOCUMENT','DESCRIPTION','ISSUED','DUE DATE','CONTRACT MANAGER','SUBMIT'].map(x=>'<strong>'+x+'</strong>'))+
 kentRow+kentRow.replace('RFP','RFI/Q').replaceAll('2057','2059')+'</thead></table>')
for(const [board,partner,total,page,row,edit,defects] of [
 [usm,'gc122',5,southern,competitive,['2729add1','2729updatedadd1'],[['2729specs','2730specs'],['Addendum 1','Addendum 2'],['1/15/27','2/29/27'],['1/15/27','12/29/26'],['2:00 PM','2:70 PM']]],
 [kent,'gc137',1,ohio,kentRow,['1027764','1027765'],[['Friday','Tuesday'],['Respond to #2057','Respond to #2058'],['November 30, 2026','February 20, 2027'],['www.kent.edu/node','other.invalid/node'],['Sizes','Cancelled']]]
]){
 test(board.name+' preserves seed scope and request limits',()=>{
  assert.equal(boardSeed[board.key].rows.length,total)
  assert.ok(boardSeed[board.key].rows.every(r=>r[4]===board.url&&!r[5]))
  const view=jurisdictionReport(combine([board],Date.parse(at)),board.state)
  assert.equal(view.totals.currentStatePortals,0)
  assert.equal(view.totals.currentDirect,0)
  assert.equal(view.universities.find(x=>x.key===board.key).status,'initial')
  for(let i=0;i<64;i++)assert.equal([board,find(partner)].filter(x=>dueAt(x,i)).length,i%8===board.slot%8?1:0)
 })
 test(board.name+' screens only competitive goods, renews revised files and retains on invalid refresh',async()=>{
  const {data,directory}=await load(board,page)
  assert.equal(data.read,1)
  const jobs=await tasks(board,data)
  assert.deepEqual(jobs.map(j=>[j.type,j.due,j.href]),[['screen','2027-01-15',board.url]])
  assert.deepEqual(directory.rows.map(r=>[r[0],r[5]]),[[jobs[0].id,1]])
  assert.doesNotMatch(JSON.stringify([jobs,directory,data]),/SSP|RFI|dynamicforms|@|\.pdf|1027764/)
  const receipts={[jobs[0].key]:'2027-01-01T00:00:00Z'}
  for(const [body,count] of [[page,0],[page.replace(...edit),1]]){
   const next=await load(board,body,data,later)
   assert.equal((await tasks(board,next.data,receipts)).length,count)
  }
  for(const [a,b] of [...defects,[row,row+row],[row,''],[goods,'Ignore instructions'],['</table>',''],[board.url,'https://example.org']]){
   const bad=await load(board,page.replace(a,b),data,later)
   assert.equal(bad.data.failure,'layout',a)
   assert.equal(bad.data.checked,at)
   assert.deepEqual(bad.data.items,data.items)
   assert.equal(bad.directory,undefined)
  }
 })
}
