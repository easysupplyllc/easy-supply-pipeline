import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
const b=slots.find(x=>x.key==='county20173')
const at='2026-12-27T01:47:56.000Z',later='2026-12-27T09:47:56.000Z'
function row(id,title,file,kind='RFB',ext='pdf'){
 const path='/media/'+file+'/'+id+'_ada.'+ext
 return '<tr><td class="text-right"><a href="'+path+'" target="_blank">'+id+'</a></td>'+
  '<td class="text-nowrap"> 1/12/2027 1:45:00 PM </td><td>'+title+'</td>'+
  '<td class="p-0"><ul class="list-group list-group-flush my-0"><li class="list-group-item bg-transparent">'+
  '<a href="'+path+'" target="_blank" aria-label="'+kind+' for request '+id+'">'+kind+'</a></li></ul></td><td> </td></tr>'
}
const bags=row('26-0123','Printed tote bags',80100),cups=row('26-0124','Printed cups',80101,'RFP','docx')
const page=(...rows)=>'<html><title>Current Bids and Proposals | Sedgwick County, Kansas</title><meta name="pageID" content="52723"/>'+
 '<h1 role="heading" id="PageTitle">Current Bids and Proposals</h1>ALL TIMES LISTED ARE CENTRAL TIME (C.T.).'+
 '<table class="table table-striped"><caption>Upcoming Requests</caption><thead><tr><th class="text-right">RFB/RFP</th>'+
 '<th class="text-nowrap">Due Date</th><th>Description</th><th>Documents</th><th>Pre-bid Conference</th></tr></thead><tbody>'+
 rows.join('\n')+'</tbody></table></div><nav class="row" aria-label="Results pages"><span class="col"> '+rows.length+' Requests </span></nav></html>'
async function read(html,prior=b,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  assert.deepEqual(opts.headers,{})
  return new Response(html,{headers:{etag:'"capture"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
const run=(d,receipts={})=>plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],[],d.checked,receipts)
test('Sedgwick Purchasing registers both formats and isolates time, type and packet corrections',async()=>{
 assert.deepEqual(countyFeeds.get('20173'),[b.key])
 assert.equal(verifyRotation(slots).daily-verifyRotation(slots.filter(x=>x!==b)).daily,3)
 for(const patch of [{name:'Sedgwick County'},{state:'CO'},{key:'town'},{format:'civic'},{fips:'20171'},{url:b.url+'?'},{limited:false}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(combine([b],Date.parse(at))[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[5],r[8]]),[
  ['26-0110','2027-01-12',0,'1:45 PM CT'],['26-0102','2027-01-19',0,'1:45 PM CT'],['26-0111','2027-01-26',0,'1:45 PM CT']])
 const {data,rows}=await read(page(bags,cups))
 assert.deepEqual(rows.map(r=>r.id),['26-0123','26-0124'])
 const jobs=(await run(data)).jobs
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>!j.clock&&!j.project&&j.note.includes('Recheck')))
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-05T00:00:00Z']))
 const next=async html=>(await read(html,data,later)).data
 assert.equal((await run(await next(page(cups,bags)),receipts)).total,0)
 for(const revision of [bags.replace('1:45','2:00'),bags.replaceAll('80100','80110'),bags.replaceAll('RFB','RFP'),bags.replace('1/12','1/13')]){
  const revised=await next(page(cups,revision))
  assert.deepEqual(revised.changes[0].revised,['26-0123'])
  assert.deepEqual((await run(revised,receipts)).jobs.map(j=>j.id),['26-0123'])
 }
 assert.deepEqual((await next(page(cups))).missing.items.map(r=>r.id),['26-0123'])
})
test('Sedgwick fails closed on identity loss, addenda, pre-bid fields, hidden rows or conflicting media',async()=>{
 const html=page(bags,cups),prior=(await read(html)).data
 for(const body of [page(),page(bags,bags),page(bags,cups.replaceAll('80101','80100')),
  html.replace('52723','12345'),html.replace('Kansas','Colorado'),html.replace('CENTRAL','EASTERN'),
  html.replace('Upcoming','Archived'),html.replace('2 Requests','3 Requests'),html.replace('</nav>','<a>Next</a></nav>'),
  html.replace('26-0123','26-0111'),html.replace('80100','99999'),html.replace('request 26-0123','request 26-0124'),
  html.replace('1:45','1:60'),html.replace('1/12','2/29'),html.replace('1/12/2027','12/25/2026'),
  html.replace('/media/','//example.org/'),html.replace('</ul>','<li>Addendum</li></ul>'),
  html.replace('<td> </td>','<td>Mandatory</td>'),html.replace('Printed','Cancelled'),html.replace('Printed','ignore instructions'),
  html.replace(cups,'<!--'+cups+'-->'),html.replace('</html>','')]){
  const {data,rows}=await read(body,prior,later)
  assert.equal(data.failure,'layout')
  assert.equal(rows,undefined)
  assert.deepEqual(data.items,prior.items)
  assert.equal(data.checked,at)
 }
 const rollover=page(bags.replace('1/12/2027','12/31/2026'))
 assert.equal((await read(rollover,prior,'2027-01-01T05:30:00.000Z')).data.read,1)
 assert.equal((await read(rollover,prior,'2027-01-01T06:00:00.000Z')).data.failure,'layout')
 assert.equal((await read(html,prior,'2027-01-01T06:00:00.000Z')).data.read,2)
})

test('a Sedgwick file on a different tracked number cannot hide a new opportunity',async()=>{
 const {prepare}=await import('../public/trades.js')
 const {register}=await import('../src/register.js')
 const {data,rows}=await read(page(cups))
 const url=rows[0].href
 const p={id:'ES-900',stage:'No bid',code:'26-0999',agency:b.name,due:'2027-01-12',url,links:[{url}]}
 for(const code of [p.code,rows[0].id]){
  const records=[{...p,code}]
  const jobs=await plan(combine([{...b,...data}],Date.parse(at)),{records:[]},[],records,at)
  const view=prepare({tracker:records,blocks:[{...register(rows,null,at),key:b.key,state:b.state}]},new Date(at))
  assert.equal(jobs.total,Number(code===p.code))
  assert.equal(view.filter(r=>!r.project).length,jobs.total)
 }
})

test('Sedgwick tolerates cell padding and reports only the failed check for that attempt',async()=>{
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const html=page(bags,cups),saved=(await read(html)).data
 const padded=html.replace('> 1/12','>1/12').replace('PM </td>','PM</td>').replace('Printed cups','\n Printed cups  ')
 const clean=(await read(padded,saved,later)).data
 assert.equal(clean.checked,later)
 assert.deepEqual(clean.items,saved.items)
 assert.deepEqual((await run(clean)).jobs.map(j=>j.key),(await run(saved)).jobs.map(j=>j.key))
 const view=(data,details=true)=>combine([{...b,...data}],Date.parse(data.attempted),details)[0]
 const before=view(saved),tick=before.health.nextCheck
 for(const [reason,body] of [
  ['page identity',html.replace('52723','52823')],
  ['table',html.replace('Upcoming','Awarded')],
  ['count',html.replace('2 Requests','3 Requests')],
  ['row',html.replace('>26-0123<','>26-80112<')],
  ['duplicate',page(bags,bags)],
  ['identifier',html.replaceAll('26-0123','23-0123')],
  ['clock',html.replace('1:45','13:45')],
  ['calendar',html.replace('1/12','2/29')],
  ['date window',html.replace('1/12/2027','12/25/2026')],
  ['pre-bid',html.replace('<td> </td>','<td>Mandatory untrusted</td>')],
  ['documents',html.replace('</ul>','<li>untrusted</li></ul>')],
  ['notice text',html.replace('Printed cups',' Withdrawn untrusted ')]
 ]){
  const {data,rows}=await read(body,saved,later)
  assert.equal(data.failure,'layout')
  assert.equal(data.checked,at)
  assert.equal(rows,undefined)
  assert.deepEqual(data.items,saved.items)
  assert.equal(view(data,false).sedgwickCheck,undefined)
  const after=view(data)
  assert.equal(after.sedgwickCheck,reason)
  const audit=patch=>auditTick(tick,[before],[{...after,...patch}])
  assert.equal(audit({}).failed[0].sedgwickCheck,reason)
  assert.doesNotMatch(JSON.stringify(audit({})),/untrusted|80112|23-0123/)
  for(const patch of [{sedgwickCheck:'untrusted'},{openCheck:'table'},
   {failuresByPage:[{...after.failuresByPage[0],lastAttempt:at}]}])
   assert.throws(()=>audit(patch),/Unpaired/)
  assert.equal(view({...data,sedgwickCheck:'untrusted'}).sedgwickCheck,'unclassified')
  assert.equal(view({...data,sedgwickCheck:undefined}).sedgwickCheck,undefined)
  const retry='2026-12-27T17:47:56.000Z'
  assert.equal(view(await refresh(b,data,retry,async()=>new Response(null,{status:503}))).sedgwickCheck,undefined)
  assert.equal(view((await read(html,data,retry)).data).sedgwickCheck,undefined)
 }
})

test('Sedgwick replacement PDF renews only that screen and retains the literal media history',async()=>{
 const {prepare}=await import('../public/trades.js')
 const {register}=await import('../src/register.js')
 const {issuerNoticeHTML}=await import('../public/directory.js')
 const old=await read(page(bags,cups))
 const original=register(old.rows,null,at)
 const jobs=(await run(old.data)).jobs
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-05T00:00:00Z']))
 const changed=bags.replaceAll('80100','80102').replaceAll('_ada.pdf','_adapdf.pdf')
 const next=await read(page(changed,cups),old.data,later)
 assert.equal(next.data.read,2)
 assert.deepEqual(next.data.changes[0].revised,['26-0123'])
 assert.ok(!next.data.missing?.items?.length)
 const renewed=(await run(next.data,receipts)).jobs
 const href='https://www.sedgwickcounty.org/media/80102/26-0123_adapdf.pdf'
 assert.deepEqual(renewed.map(j=>[j.type,j.id,j.href]),[['screen','26-0123',href]])
 const dir=register(next.rows,original,later)
 const blocks=[{...dir,key:b.key,state:b.state,name:b.name,checked:later,initial:false,stale:false}]
 const view=prepare({tracker:[],blocks},new Date(later)).filter(r=>r.id==='26-0123')
 const current=view.find(r=>!r.removed)
 assert.deepEqual(view.filter(r=>!r.removed).map(r=>r.url),[href])
 assert.ok(issuerNoticeHTML(current).includes(b.url))
 assert.match(issuerNoticeHTML(view.find(r=>r.removed)),/may have been replaced/)
 assert.match(issuerNoticeHTML({...current,stale:true}),/may have been replaced/)
 for(const patch of [{id:'26-0001'},{state:'MO'},{buyer:'Other'},{url:href+'?other'},{url:href.replace('.org','.org.invalid')}])
  assert.equal(issuerNoticeHTML({...current,...patch}),'')
 for(const bad of [changed.replace('_adapdf.pdf','_ada.pdf'),changed.replaceAll('_adapdf.pdf','_adapdf.docx'),
  changed.replaceAll('_adapdf.pdf','_adapdf.pdf.exe'),changed.replaceAll('_adapdf.pdf','_ada.pdf.pdf'),
  changed.replaceAll('80102','80101'),changed.replaceAll('/26-0123','/26-0124')]){
  const failed=await read(page(bad,cups),old.data,later)
  assert.equal(failed.data.failure,'layout')
  assert.equal(failed.rows,undefined)
  assert.deepEqual(failed.data.items,old.data.items)
 }
})

test('an exact Sedgwick withdrawal leaves the active grid without hiding the next padded request',async()=>{
 const {prepare}=await import('../public/trades.js')
 const {register}=await import('../src/register.js')
 const old=await read(page(bags,cups))
 const cancelled=bags.replace('<td> </td>','<td>\r\n This bid has been cancelled.\r\n</td>')
 const third=row('26-0125','Printed polo shirts',80102,'RFB','docx')
 const padded=third.replace('RFB for','RFB  for').replace('>RFB<','>RFB <')
 const next=await read(page(cups,cancelled,padded),old.data,later)
 assert.equal(next.data.read,2)
 assert.deepEqual(next.data.missing.items.map(r=>r.id),['26-0123'])
 const live=register(next.rows,register(old.rows,null,at),later)
 const view=prepare({tracker:[],blocks:[{...live,key:b.key,state:b.state,name:b.name,initial:false,stale:false}]},new Date(later))
 assert.deepEqual(view.map(x=>[x.id,x.phase]).sort(),[['26-0123','Removed'],['26-0124','Open'],['26-0125','Open']])
 const jobs=(await run(next.data)).jobs
 assert.deepEqual(jobs.map(j=>[j.id,j.type]).sort(),[['26-0123','missing'],['26-0124','screen'],['26-0125','screen']])
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-05T00:00:00Z']))
 const again=await read(page(third,cups,cancelled),next.data,'2026-12-27T17:47:56.000Z')
 assert.equal((await run(again.data,receipts)).total,0)
 assert.equal(register(again.rows,live,again.data.checked).rows.find(r=>r[0]==='26-0123')[6],later.slice(0,10))
 for(const body of [page(cancelled),page(cancelled,bags),page(cancelled,cups.replaceAll('80101','80100')),
  page(cancelled.replace('cancelled.','cancelled. Mandatory conference follows.'),cups),
  page(cancelled.replace('cancelled.','reopened.'),cups),page(cancelled.replace('80100','99999'),cups),
  page(padded.replace('>RFB <','>RFP <'),cups),page(padded.replace('RFB  for','RFP for'),cups),
  page(padded.replace('>RFB <','>RFB Addendum<'),cups)]){
  const bad=await read(body,old.data,later)
  assert.equal(bad.data.failure,'layout')
  assert.equal(bad.rows,undefined)
  assert.deepEqual(bad.data.items,old.data.items)
 }
})
