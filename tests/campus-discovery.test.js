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
