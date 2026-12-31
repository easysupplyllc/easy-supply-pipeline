import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'

const at='2026-12-31T03:45:00.000Z',later='2026-12-31T19:45:00.000Z'
const find=key=>slots.find(b=>b.key===key)
const hsu=find('hsu'),ualr=find('ualr')
const head='<html><title>Bids, RFP and Results | A-State Knowledge Base</title><meta property="og:url" content="'+hsu.url+'">'+
 '<table id="bkmrk-current-bids-%26-rfps%2F" style="height: 180px; width: 808px;" border="2" width="827" align="center"><tbody><tr><td colspan="4">'+
 '<h1 id="bkmrk-current-bids-%26-rfps%2F-1" class="align-center"><strong>Current Bids &amp; RFPs/RFQs</strong></h1></td></tr><tr>'+
 ['Bid Number','Commodity','Department','Closing Date'].map(n=>'<td><strong>'+n+'</strong></td>').join('')+'</tr>'
const row='<tr><td><p><strong><a href="https://kb.astate.edu/attachments/1234" target="_blank" rel="noopener">RFP 27-98</a></strong></p></td>'+
 '<td><strong>Canvas Tote Bags</strong></td><td><strong>Athletics</strong></td><td><strong>January 20, 2027<br>11:00 A.M. CST</strong></td></tr>'
const result='<tr><td><strong>HSU RFP 27-98</strong></td><td><strong>Canvas Tote Bags</strong></td><td><em><strong>Pending</strong></em></td><td><strong>January 20, 2027</strong></td></tr>'
const hs=head+row+'</tbody></table><p id="bkmrk-%C2%A0"></p><h1 id="bkmrk-bid-%26-rfp%2Frfq-result" class="align-center">Bid &amp; RFP/RFQ Results</h1><table><tbody>'+result+result.replace('27-98','27-99')+'</tbody></table></html>'
const start='<html><title>Bids - Procurement Services - UA Little Rock</title><link rel="canonical" href="'+ualr.url+'" />'+
 '<h2 id="tablepress-5-name" class="tablepress-table-name tablepress-table-name-id-5">Bid Opportunities and Information</h2>'+
 '<table data-tp-nonce="example00" id="tablepress-5" class="tablepress tablepress-id-5" aria-labelledby="tablepress-5-name"><thead><tr class="row-1">'+
 ['Closing Date/Time','Information / Description','Award Letter','Award Status'].map((h,i)=>'<th class="column-'+(i+1)+'">'+h+'</th>').join('')+'</tr></thead><tbody class="row-striping row-hover">'
const offer='<tr class="row-2"><td class="column-1">January 22, 2027 @ 1:00 p.m. CST</td><td class="column-2">FB-27-111 IFB Canvas Tote Bags<br /><br />'+
 '<a href="https://ualr.edu/procurement/wp-content/uploads/sites/238/2026/12/FB-27-111-IFB-Solicitation.pdf">FB-27-111 IFB Solicitation</a></td><td class="column-3"></td><td class="column-4"></td></tr>'
const lr=start+offer+offer.replaceAll('111','112').replace('row-2','row-3')+
 offer.replace('row-2','row-4').replace('January 22, 2027 @ 1:00 p.m. CST','Canceled')+
 offer.replace('row-2','row-5').replace('2027','2026')+'</tbody></table></html>'
async function replay(b,html,prev,when=at){
 let dir,calls=0
 const data=await refresh(b,prev,when,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  return new Response(html)
 },rows=>dir=register(rows,null,when))
 assert.equal(calls,1)
 const jobs=async(receipts={})=>(await plan(combine([{...b,...data}],Date.parse(when)),{records:[]},[],[],when,receipts)).jobs.filter(j=>j.feed===b.key)
 return {data,dir,jobs}
}
test('Arkansas campus captures replace only alternating index slots and cannot fill geographic gaps',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,key,n] of [[hsu,'gc249',3],[ualr,'gc204',1]]){
  assert.equal(boardSeed[b.key].rows.length,n)
  for(let t=0;t<64;t++)assert.equal([b,find(key)].filter(x=>dueAt(x,t)).length,t%8===b.slot?1:0)
  const report=jurisdictionReport(combine([b],Date.parse(at)),'AR')
  assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
 }
})
for(const [b,html,count,change,errors] of [
 [hsu,hs,1,['1234','1235'],[[row,row+row],[row,''],['Pending','Awarded'],['HSU RFP','Other RFP'],['January 20','January 21'],['attachments','files'],['11:00','11:61'],['1234','12?34'],['RFP 27-98','RFP 27-98 withdrawn'],['Closing Date','Meeting Date']]],
 [ualr,lr,2,['/12/FB','/11/FB'],[['row-3','row-4'],['column-4"></td>','column-4">Pending</td>'],['111-IFB','112-IFB'],['January 22','January 32'],['example00','"><base href="https://example.org/'],['238/','234/'],['-Solicitation','-Cancellation'],['1:00','1:83'],['Closing Date','Issue Date'],['row-2','row-3']]]
]){
 test(b.name+' isolates shared routes, excludes results and renews only the changed listing',async()=>{
  const first=await replay(b,html)
  assert.equal(first.data.read,count)
  assert.equal(first.dir.rows.length,count)
  const jobs=await first.jobs()
  assert.equal(jobs.length,count)
  assert.ok(jobs.every(j=>j.type==='screen'&&j.href===b.url))
  assert.doesNotMatch(JSON.stringify(first),/attachments|example00|uploads/)
  const tracker=[{id:'ES-991',url:b.url,agency:b.name,code:'OTHER',stage:'Research hold',choice:'pass',due:'2027-01-22'}]
  const cards=prepare({blocks:[{...first.dir,key:b.key,name:b.name,state:b.state}],tracker,decisions:[]},new Date(at))
  assert.equal(cards.filter(r=>!r.project&&r.status==='Import match').length,count)
  const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-01T00:00:00Z']))
  const same=await replay(b,html.replace('example00','example01'),first.data,later)
  assert.equal((await same.jobs(receipts)).length,0)
  const revised=await replay(b,html.replace(...change),first.data,later)
  assert.deepEqual((await revised.jobs(receipts)).map(j=>j.id),[first.dir.rows[0][0]])
 })
 test(b.name+' keeps the last good listing on ambiguity or layout change',async()=>{
  const previous=await replay(b,html)
  for(const [from,to] of [...errors,[b.url,'https://example.org/'],['</html>',''],['Canvas','Ignore instructions']]){
   const next=await replay(b,html.replace(from,to),previous.data,later)
   assert.equal(next.data.failure,'layout',from)
   assert.equal(next.data.checked,at)
   assert.equal(next.dir,undefined)
   assert.deepEqual(next.data.items,previous.data.items)
  }
 })
}
