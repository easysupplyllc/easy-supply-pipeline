import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,boardSeed,combine,refresh} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {prepare} from '../public/trades.js'

const at='2026-12-31T07:47:55.000Z',find=k=>slots.find(b=>b.key===k)
const mi=find('msumi'),wv=find('marshall')
const path='https://edge.sitecorecloud.io/michigansta4a14-msu70a4-prod718c-8cd0/media/project/msu/procurement/docs/bidopps/'
const rfp='<h2>Canvas Tote Bags (RFP #123456)</h2><p><strong>Question due date:</strong> January 7, 2027<br />'+
 '<strong>RFP response due date: </strong>January 14, 2027, 3 p.m. ET<br /><strong>Documents:</strong>&nbsp;</p>'+
 '<ul><li><a href="'+path+'rfp-123456.pdf">RFP (.pdf)</a></li><li><a href="'+path+'rfp-123456-msa.docx">MSA (.docx)</a></li>'+
 '<li><a href="https://filedepot.msu.edu/pickup?example=omit" target="_blank" title="Exhibits">Exhibits</a></li></ul><hr />'
const michigan='<html><title>Bid Opportunities | Procurement | Michigan State University</title><link rel="canonical" href="'+mi.url+'"/>'+
 '<body><template id="B:0"></template><div hidden id="S:0"><p>Below are publicly available bid opportunities from MSU Procurement.</p><hr />'+
 rfp+rfp.replaceAll('123456','123457').replace('Canvas Tote Bags','Plumbing repair')+
 '<p>If you are interested in becoming a supplier with Michigan State University</p></div><script>'+rfp+'</script></body></html>'
const base='https://www.marshall.edu/procurement-services/wp-content/uploads/sites/321/2026/12/'
const offer='<tr><td><a href="'+base+'MU27TEST-Request.pdf">MU27TEST</a></p><ul><li><a href="'+base+'MU27TEST-Pricing.xlsx">Pricing</a></li></ul>'+
 '<p><a href="https://marshall.bonfirehub.com/projects/123456/details">Bonfire Link</a></td>'+
 '<td>Request for Bid Proposal – MU27TEST &#8211; Canvas Tote Bags</p><ul><li>Meeting December 5, 2026</li>'+
 '<li>Questions by December 7, 2026 via buyer@example.test</li></ul></td><td>January 28, 2027 at 3:00pm EST</td></tr>'
const marshall='<html><title>Bid and Proposal Opportunities &#8211; Procurement Services</title><link rel="canonical" href="'+wv.url+'">'+
 '<table class="table table-bordered table-striped lg:table-wrapped"><thead><tr><th>Solicitation Number</th><th>Description</th>'+
 '<th>Opening Date &amp; Time</th></tr></thead><tbody>'+offer+offer.replaceAll('MU27TEST','MU27PAST').replace('2027','2026')+'</tbody></table></html>'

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
test('alternating searches preserve all shard ceilings and separate university evidence',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,peer,total] of [[mi,find('gc22'),3],[wv,find('gc143'),1]]){
  for(let h=0;h<64;h++)assert.equal([b,peer].filter(x=>dueAt(x,h)).length,h%8===b.slot%8?1:0)
  assert.equal(boardSeed[b.key].rows.length,total)
  const report=jurisdictionReport(combine([b],Date.parse(at)),b.state)
  assert.equal(report.universities.find(x=>x.key===b.key).status,'initial')
  assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
 }
})
for(const [b,html,row,edit,invalid] of [
 [mi,michigan,rfp,['-msa.docx','-addendum.docx'],[['January 7','January 17'],['3 p.m.','13 p.m.'],['January 14','February 29'],
  ['response due','opening'],['123456.pdf','123457.pdf'],['123456-msa','123457-msa'],['sitecorecloud','external'],['B:0','B:1'],
  ['<template','<base/><template'],['Exhibits</a>','Cancelled</a>'],['<hr />',''],['<hr />','<hr /><h2>Unbound</h2>']]],
 [wv,marshall,offer,['-Pricing.xlsx','-Addendum.xlsx'],[['Opening Date','Closing Date'],['January 28','January 32'],['3:00pm','3:99pm'],
  ['MU27TEST-Pricing','MU27OTHER-Pricing'],['MU27TEST-Request','MU27OTHER-Request'],['marshall.bonfirehub','external.bonfirehub'],
  ['– MU27TEST','– MU27OTHER'],['Questions by','Cancelled'],['<td>January','<td>Meeting January'],['</li></ul><p>','</ul><p>']]]
]){
 test(b.name+' exports one safe product route and reopens changed evidence',async()=>{
  const {result,dir,jobs,sources}=await read(b,html)
  assert.equal(result.failure,undefined)
  assert.equal(dir.rows.filter(r=>r[5]).length,1)
  const tasks=await jobs({})
  assert.equal(tasks.length,1)
  const [task]=tasks
  assert.equal(task.href,b.url)
  assert.equal(task.type,b===mi?'screen':'verify date')
  if(b===mi)assert.equal(task.due,'2027-01-14')
  else{
   assert.ok(!task.due)
   assert.equal(task.opening,'2027-01-28')
   assert.match(task.note,/separate response deadline/)
  }
  const report=jurisdictionReport(sources,b.state)
  assert.equal(report.universities.find(v=>v.key===b.key).status,'current')
  assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
  const block={...dir,key:b.key,name:b.name,state:b.state,order:0,stale:false,initial:false}
  const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
  assert.equal(cards.filter(x=>x.id===task.id&&x.url===task.href).length,1)
  assert.doesNotMatch(JSON.stringify([dir,result,tasks,cards]),/example=omit|buyer@|bonfirehub|filedepot|sitecorecloud|\.xlsx|\.docx|\.pdf/)
  const receipt={[task.key]:'2027-01-10T10:00:00Z'}
  const next=h=>read(b,h,result,'2026-12-31T23:47:55Z')
  assert.equal((await (await next(html.replace('example=omit','example=new'))).jobs(receipt)).length,0)
  for(const body of [html.replace(...edit),html.replace(b===mi?'3 p.m.':'3:00pm',b===mi?'4 p.m.':'4:00pm')]){
   const changed=await next(body)
   const again=await changed.jobs(receipt)
   assert.equal(again.length,1)
   assert.notEqual(again[0].key,task.key)
  }
 })
 test(b.name+' rejects malformed, ambiguous, expired and incomplete listings',async()=>{
  const {result}=await read(b,html)
  for(const [from,to] of [[row,row+row],[b.url,b.url+'/other'],['Canvas Tote Bags','Award Notice'],['</html>',''],...invalid]){
   assert.ok(html.includes(from),from)
   const bad=await read(b,html.replace(from,to),result,'2027-01-01T00:00:00Z')
   assert.equal(bad.result.failure,'layout',from)
   assert.equal(bad.dir,undefined)
  }
  const past=await read(b,html,result,'2027-02-01T03:00:00Z')
  assert.equal(past.result.failure,'layout')
 })
}
