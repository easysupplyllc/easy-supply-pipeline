import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {slots,refresh} from '../src/network.js'
import {classify} from '../src/markets.js'
const b=slots.find(b=>b.key==='wa')
const page='<table id="DataGrid1"><tr><td>Solicitation Close Date/ Amendment Date</td></tr>'+
 '<tr class="grid_item"><td><div>01/08/27<br /><span id="DataGrid1__ctl3_lblAmendmentDate">12/20/26</span>'+
 '<span id="DataGrid1__ctl3_lblSelective"></span></div></td>'+
 '<td><a id="DataGrid1__ctl3_DetailsHyperlink" href="Search_BidDetails.aspx?ID=57809">Blankets</a>'+
 '<br />Ref#:WSS #1234567<br />Description<div id="DataGrid1__ctl3_SolicitationsUpdatePanel">'+
 '<table><tr><td><span id="DataGrid1__ctl3_InclusionPlanCaptionLabel">Includes an Inclusion Plan: </span>'+
 '<span id="DataGrid1__ctl3_InclusionPlanLabel">N</span></td></tr></table></div></td></tr></table>Washington State Department of Enterprise Services'
test('WEBS binds deadline and amendment separately and keeps selective rows out of screening',()=>{
 const [row]=parseBoard(b,page).items
 assert.equal(row.due,'2027-01-08')
 assert.equal(row.rev,'2026-12-20 '+JSON.stringify(['WSS #1234567','N','','']))
 const selective=page.replace('Selective">','Selective">Selective')
 assert.equal(parseBoard(b,selective).items.length,0)
 assert.match(parseBoard(b,selective,true).items[0].directoryTitle,/Selective/)
 for(const bad of [page.replace('01/08/27',''),page.replace('ctl3_Details','ctl5_Details'),page+page])
  assert.throws(()=>parseBoard(b,bad))
})
test('WEBS invalid replacement preserves previous observation',async()=>{
 const first=await refresh(b,null,'2026-12-28T00:00:00Z',async()=>new Response(page))
 const next=await refresh(b,first,'2026-12-29T00:00:00Z',async()=>new Response(page.replace('01/08/27','')))
 assert.equal(first.read,1)
 assert.equal(next.failure,'layout')
 assert.deepEqual(next.items,first.items)
})
test('screen named tapes without tape machinery',()=>{
 assert.deepEqual(classify('SPMYM227Q0410 Pressure Sensitive Tape'),['Bulk supplies'])
 assert.deepEqual(classify('Carton sealing tape dispenser repair'),[])
})

test('WEBS does not refresh expired notices across Pacific midnight with a cached validator',async()=>{
 const firstAt='2027-01-09T00:01:00.000Z',same='2027-01-09T07:59:59.000Z',later='2027-01-09T08:00:00.000Z'
 const response=html=>new Response(html,{headers:{etag:'"calendar"'}})
 const fresh=await refresh(b,null,firstAt,async()=>response(page))
 assert.equal(fresh.items.length,1)
 const reused=await refresh(b,fresh,same,async(url,{headers})=>{
  assert.equal(headers['If-None-Match'],'"calendar"')
  return new Response(null,{status:304})
 })
 assert.equal(reused.unchanged,true)
 const checked=async html=>refresh(b,reused,later,async(url,{headers})=>{
  assert.deepEqual(headers,{})
  return response(html)
 })
 const stale=await checked(page)
 assert.equal(stale.failure,'layout')
 assert.equal(stale.checked,same)
 assert.deepEqual(stale.items,reused.items)
 const row=page.slice(page.indexOf('<tr class='),page.lastIndexOf('</table>'))
 const active=row.replaceAll('ctl3','ctl4').replace('57809','57810').replace('01/08/27','01/09/27')
 const mixed=page.replace(row,row+active)
 const next=await checked(mixed)
 assert.deepEqual(next.items.map(x=>x.id),['WA-57810'])
 assert.equal(next.read,1)
 assert.equal((await checked(mixed.replace('01/08/27','02/31/27'))).failure,'layout')
 for(const label of ['Blankets RFI','DRAFT - Blankets','Blankets Request for Information']){
  const info=await checked(mixed.replaceAll('Blankets',label))
  assert.equal(info.read,1)
  assert.deepEqual(info.items,[])
 }
})

test('WEBS renews old filtered calendars and routes license restrictions to screening only',async()=>{
 const {combine}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {supplyLead}=await import('../public/directory.js')
 const {register}=await import('../src/register.js')
 const label='RFQQ Promotional & Branded Products-Restricted Licensees'
 const html=page.replace('Blankets',label.replace('&','&amp;'))
 const start='2026-12-30T16:00:00.000Z',later='2026-12-31T00:00:00.000Z'
 const response=()=>new Response(html,{headers:{etag:'"old"'}})
 const prior=await refresh(b,null,start,async()=>response())
 delete prior.filterVersion
 prior.items=[]
 let dir
 const x=await refresh(b,prior,later,async(url,{headers})=>{
  assert.deepEqual(headers,{})
  return response()
 },rows=>dir=register(rows,null,later))
 assert.equal(x.filterVersion,2)
 assert.deepEqual(dir.rows.map(r=>r[5]),[1])
 assert.equal(supplyLead({label:dir.rows[0][1],status:'Other trade'}),true)
 const jobs=async(receipts={})=>(await plan(combine([{...b,...x}],Date.parse(later)),{records:[]},[],[],later,receipts)).jobs.filter(j=>j.feed===b.key)
 const queue=await jobs()
 assert.equal(queue.length,1)
 const [j]=queue
 assert.deepEqual([j.type,j.label,j.due],['screen',label,'2027-01-08'])
 assert.match(j.note,/license eligibility/)
 assert.equal((await jobs({[j.key]:'2027-01-01T00:00:00Z'})).length,0)
 for(const altered of [html.replace('Selective">','Selective">Selective'),html.replace('RFQQ','WEBS RFI'),html.replace('RFQQ','Draft RFQQ')])
  assert.equal(parseBoard(b,altered).items.length,0)
 for(const prefix of ['Sale of ','Disposal of ','Cancelled ','Selective · '])
  assert.deepEqual(classify(prefix+label),[])
 assert.deepEqual(classify('Promotional and Branded Products'),['Promotional goods'])
})

test('WEBS keeps one screen, its absence and statewide reach until Pacific midnight',async()=>{
 const {combine}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {register}=await import('../src/register.js')
 const {jurisdictionReport}=await import('../src/jurisdictions.js')
 const {stateReach}=await import('../scripts/state-reach.mjs')
 for(const [date,iso,end] of [['01/08/27','2027-01-09',8],['06/09/27','2027-06-10',7]]){
  const before=iso+'T0'+(end-1)+':59:59.000Z',after=iso+'T0'+end+':00:00.000Z'
  const html=page.replace('01/08/27',date)
  let dir
  const x=await refresh(b,null,before,async()=>new Response(html),rows=>dir=register(rows,null,before))
  assert.equal(x.read,1)
  const sources=combine([{...b,...x}],Date.parse(before))
  const report=jurisdictionReport(sources)
  const directory={tracker:[],blocks:[{...dir,key:b.key,state:b.state,name:b.name,initial:false,stale:false}]}
  for(const [now,count] of [[before,1],[after,0]]){
   const work=await plan(sources,{records:[]},[],[],now,{})
   assert.equal(work.day,iso)
   assert.equal(work.jobs.filter(j=>j.type==='screen').length,count)
   const audit=stateReach(report,{...directory,version:work.version},{...work,total:work.jobs.length},now)
   assert.equal(audit.states.WA.fit,count)
   assert.equal(audit.screening.totals.screen,count)
   const next=await refresh(b,x,now,async()=>new Response(page.replace('57809','57811').replace('01/08/27','06/11/27')))
   assert.equal(next.failure,undefined)
   assert.equal(next.missing.items.length,count)
  }
 }
})

const panelField=(name,caption,value)=>'<tr><td><span id="DataGrid1__ctl3_'+name+'CaptionLabel">'+caption+
 ': </span><span id="DataGrid1__ctl3_'+name+'Label">'+value+'</span></td></tr>'
const full=page.replace('<table><tr><td><span','<table>'+
 panelField('PreBidConference','Pre-Bid Conference','12/31/26 02:00')+
 panelField('QAPeriod','Deadline for Submitting Questions','01/05/27')+'<tr><td><span')
const at='2026-12-31T18:00:00.000Z',later='2026-12-31T21:00:00.000Z'
test('WEBS reference, questions, meeting and plan follow the detail without changing its closing day',async()=>{
 const {register}=await import('../src/register.js')
 const {combine}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {directoryRows,noticeCSV}=await import('../public/directory.js')
 const {goodsAudit}=await import('../scripts/replay-directory.mjs')
 const html=full.replace('Blankets','Promotional &amp; Branded Products-Restricted Licensees')
 let dir
 const read=(body,prior,time=later)=>refresh(b,prior,time,async(url,{headers})=>{
  assert.deepEqual(headers,{})
  return new Response(body)
 },r=>dir=register(r,dir,time))
 const first=await read(html,undefined,at)
 const prior={...first,filterVersion:1,etag:'"legacy"',downloaded:at}
 const x=await read(html,prior)
 const jobs=async(data,receipts={})=>(await plan(combine([{...b,...data}],Date.parse(later)),{records:[]},[],[],later,receipts)).jobs
 const queue=await jobs(x)
 assert.equal(queue.length,1)
 const [job]=queue
 assert.deepEqual([job.id,job.due,job.type,job.clock],['WA-57809','2027-01-08','screen',undefined])
 assert.match(job.note,/WSS #1234567.*2026-12-31 02:00.*verify time, zone and attendance.*Questions due 2027-01-05.*plan listed N.*license eligibility/)
 const block={...dir,key:'wa',name:b.name,state:'WA',initial:false,stale:false}
 const cards=(patch={},time=later)=>directoryRows({blocks:[{...block,...patch}],tracker:[]},new Date(time))
 assert.equal(cards().length,1)
 assert.equal(cards()[0].websNotice,job.websNotice)
 assert.match(cards()[0].search,/wss #1234567/)
 assert.match(noticeCSV(cards()),/Questions due 2027-01-05/)
 assert.equal(goodsAudit([block],cards(),queue).linkedScreens,1)
 assert.equal(goodsAudit([block],cards(),[{...job,websNotice:'old'}]).ambiguous,1)
 for(const patch of [{initial:true},{stale:true},{historyGap:true},{omitted:1},{webs:dir.webs.concat(dir.webs)},
  {webs:[]},{webs:[['WA-57809','2027-01-09',...dir.webs[0].slice(2)]]},
  {webs:[['WA-57809','2027-01-08','Different title',dir.webs[0][3]]]}])
  assert.ok(cards(patch).every(r=>!r.websNotice))
 assert.ok(cards({},'2027-01-01T09:00:00.000Z').every(r=>!r.websNotice))
 const receipts={[job.key]:'2027-01-01T12:00:00.000Z'}
 assert.equal((await jobs(x,receipts)).length,0)
 for(const edit of [['02:00','03:00'],['01/05','01/04'],['>N<','>Y<'],['1234567','1234568']]){
  const next=await read(html.replace(...edit),first)
  assert.deepEqual(next.changes[0].revised,['WA-57809'])
  assert.equal((await jobs(next,receipts)).length,1)
  assert.equal(dir.rows.length,1)
 }
 assert.equal(parseBoard(b,html.replace('WSS #1234567','K817-RFI')).items.length,0)
})
test('WEBS rejects swapped or malformed evidence without leaking contact data or replacing the prior sample',async()=>{
 const prior=await refresh(b,null,at,async()=>new Response(full))
 assert.equal(prior.read,1)
 assert.doesNotMatch(JSON.stringify(prior),/Description/)
 for(const body of [full.replace('ctl3_PreBidConferenceLabel','ctl4_PreBidConferenceLabel'),
  full.replace('ctl3_QAPeriodLabel','ctl2_QAPeriodLabel'),full.replace('01/05/27','02/29/27'),
  full.replace('02:00','24:01'),full.replace('Pre-Bid Conference','Bid Opening'),
  full.replace('>N<','>Maybe<'),full.replace('Ref#:',''),full.replace('WSS #1234567','name@example.org'),
  full.replace('ctl3_Solicitations','ctl4_Solicitations'),full.replace('Description','</td><td>'),
  full.replace('Description','Ref#:alternate'),full.replace('</table>',panelField('QAPeriod','Deadline for Submitting Questions','01/06/27')+'</table>')]){
  const next=await refresh(b,prior,later,async()=>new Response(body))
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,at)
  assert.deepEqual(next.items,prior.items)
 }
})

test('WEBS isolates parser failures on the same scheduled attempt without storing rejected fields',async()=>{
 const {combine}=await import('../src/network.js')
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const start='2026-12-31T23:47:54.200Z',attempt='2027-01-01T07:47:54.380Z',retry='2027-01-01T15:47:54.200Z'
 const get=(s,prior,time)=>refresh(b,prior,time,async()=>new Response(s,{headers:{'Content-Type':'text/html'}}))
 const view=(data,details=true)=>combine([{...b,...data}],Date.parse(data.attempted),details)[0]
 const good=await get(full,null,start),before=view(good),tick=before.health.nextCheck
 assert.equal(tick,'2027-01-01T07:47:00.000Z')
 for(const [reason,from,to] of [
  ['calendar','id="DataGrid1"','id="untrusted"'],['header','Close Date','Other Date'],
  ['row count','grid_item','untrusted'],['detail link','?ID=','?Other='],
  ['title','Blankets','untrusted@example.org'],['closing day','01/08/27','02/29/27'],
  ['control pairing','ctl3_lblSelective','ctl4_lblSelective'],['amendment','12/20/26','bad'],
  ['selection','Selective">','Selective">untrusted'],['reference','Ref#:','untrusted'],
  ['panel','ctl3_Solicitations','ctl9_Solicitations'],['panel boundary','Description','</td>'],
  ['inclusion plan','ctl3_InclusionPlanLabel','ctl5_InclusionPlanLabel'],
  ['questions','01/05/27','02/29/27'],['conference','Pre-Bid Conference','untrusted'],
  ['notice fields','WSS #1234567','untrusted@example.org'],['no active rows','01/08/27','12/30/26']
 ]){
  const failed=await get(full.replace(from,to),good,attempt),after=view(failed)
  assert.equal(failed.failure,'layout')
  assert.equal(failed.checked,start)
  assert.deepEqual(failed.items,good.items)
  assert.equal(view(failed,false).websCheck,undefined)
  assert.equal(after.websCheck,reason)
  const audit=patch=>auditTick(tick,[before],[{...after,...patch}])
  assert.equal(audit({}).failed[0].websCheck,reason)
  assert.doesNotMatch(JSON.stringify([failed,audit({})]),/untrusted|example.org/)
  for(const patch of [{websCheck:'untrusted'},{washCheck:'other'},
   {failuresByPage:[{...after.failuresByPage[0],lastAttempt:start}]}])
   assert.throws(()=>audit(patch),/Unpaired/)
  assert.equal(view({...failed,websCheck:'untrusted'}).websCheck,'unclassified')
  assert.equal(view({...failed,websCheck:undefined}).websCheck,undefined)
  assert.equal(view(await get(full,failed,retry)).websCheck,undefined)
  const unavailable=await refresh(b,failed,retry,async()=>new Response('',{status:503}))
  assert.equal(view(unavailable).websCheck,undefined)
 }
})

test('WEBS accepts a bounded numeric project phase, retaining the exact reference across recovery',async()=>{
 const {register}=await import('../src/register.js')
 const {combine}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {directoryRows}=await import('../public/directory.js')
 const {jurisdictionReport}=await import('../src/jurisdictions.js')
 const {stateReach}=await import('../scripts/state-reach.mjs')
 const ref='2026-026G (3-1)'
 const row=full.slice(full.indexOf('<tr class='),full.lastIndexOf('</table>'))
 const extra=row.replaceAll('ctl3','ctl4').replace('57809','57810').replace('WSS #1234567',ref)
 const mixed=full.replace(row,row+extra)
 const start='2027-01-01T07:47:54.380Z',now='2027-01-01T15:47:54.380Z'
 let dir
 const read=(body,prior,time=now)=>refresh(b,prior,time,async()=>new Response(body),r=>dir=register(r,dir,time))
 const good=await read(full,null,at)
 const held=await read(mixed.replace(ref,'untrusted@example.org'),good,start)
 assert.equal(held.websCheck,'notice fields')
 const recovered=await read(mixed,held)
 assert.equal(recovered.failure,undefined)
 assert.equal(recovered.websCheck,undefined)
 assert.equal(recovered.read,2)
 assert.equal(recovered.items[1].webs[0],ref)
 const feeds=combine([{...b,...recovered}],Date.parse(now))
 const work=await plan(feeds,{records:[]},[],[],now,{})
 const block={...dir,key:b.key,name:b.name,state:b.state,initial:false,stale:false}
 const data={blocks:[block],tracker:[],version:work.version}
 const cards=directoryRows(data,new Date(now))
 const job=work.jobs.find(j=>j.id==='WA-57810')
 assert.equal(job.type,'screen')
 assert.ok(job.note.includes(ref))
 assert.equal(cards.filter(c=>c.websNotice===job.websNotice).length,1)
 const audit=stateReach(jurisdictionReport(feeds),data,{...work,total:work.jobs.length},now)
 assert.equal(audit.states.WA.oneTask,2)
 assert.equal(audit.states.WA.multiple,0)
 const prior=structuredClone(dir)
 for(const bad of ['2026-026G (3-1','2026-026G 3-1)','2026-026G (A-1)','2026-026G (3-1) (4-2)',
  '2026-026G (3-1) other','Text (3-1)','2026-026G (123-4567)','A1'.repeat(28)+' (3-1)',
  'ignore 12 (3-1)','555-555-5555 (3-1)','a@b.c (3-1)','2026-026G (3-1)\nExtra']){
  const rejected=await read(mixed.replace(ref,bad),recovered,'2027-01-01T23:47:54.380Z')
  assert.equal(rejected.websCheck,'notice fields',bad)
  assert.deepEqual(rejected.items,recovered.items)
  assert.deepEqual(dir,prior)
 }
 const changed=await read(mixed.replace(ref,'2026-026G (3-2)'),recovered,'2027-01-01T23:47:54.380Z')
 assert.deepEqual(changed.changes[0].revised,['WA-57810'])
 assert.equal(dir.rows.length,2)
})

test('WEBS statewide screening distinguishes dated amendment banners from changed or missing evidence',async()=>{
 const {combine}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {register}=await import('../src/register.js')
 const {jurisdictionReport}=await import('../src/jurisdictions.js')
 const {stateReach}=await import('../scripts/state-reach.mjs')
 let dir
 const x=await refresh(b,null,at,async()=>new Response(full),r=>dir=register(r,null,at))
 const feeds=combine([{...b,...x}],Date.parse(at)),report=jurisdictionReport(feeds)
 const work=await plan(feeds,{records:[]},[],[],at,{})
 const block={...dir,key:b.key,name:b.name,state:b.state,initial:false,stale:false}
 const [job]=work.jobs
 const proof=(kind,patch={},source=block)=>{
  const w={...work,total:1,jobs:[{...job,...patch}]}
  const result=stateReach(report,{blocks:[source],tracker:[],version:w.version},w,at)
  assert.equal(result.screens.totals[kind],1,kind)
  assert.equal(Object.values(result.screens.totals).reduce((a,b)=>a+b),1)
  assert.equal(result.states.WA.oneTask,1)
 }
 proof('amended')
 proof('titleMismatch',{label:'Different goods'})
 proof('disputed',{websNotice:undefined})
 proof('disputed',{websNotice:job.websNotice+' changed'})
 proof('disputed',{}, {...block,webs:[]})
 proof('disputed',{}, {...block,webs:block.webs.concat(block.webs)})
 const title=label=>({...block,rows:[block.rows[0].with(1,label)],webs:[block.webs[0].with(2,label)]})
 proof('exact',{},title(job.label))
 proof('disputed',{websNotice:'old'},title(job.label))
 for(const date of ['2027-01-01','2026-02-29'])proof('titleMismatch',{},title('Amended '+date+' · '+job.label))
})

test('WEBS distinguishes rejected notice fields only on that exact failed scheduled observation',async()=>{
 const {combine}=await import('../src/network.js')
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const get=(body,prev,time)=>refresh(b,prev,time,async()=>new Response(body,{headers:{'Content-Type':'text/html'}}))
 const view=(r,details=true)=>combine([{...b,...r}],Date.parse(r.attempted),details)[0]
 const good=await get(full,null,'2026-12-31T23:47:54.200Z')
 const first=view(good),audit=after=>auditTick(first.health.nextCheck,[first],[after])
 for(const [reason,from,to] of [
  ['reference safety','WSS #1234567','sample@example.org'],['reference length','WSS #1234567','1A'.repeat(31)],
  ['reference prefix','WSS #1234567','#ABC456'],['reference has no digits','WSS #1234567','ABC'],
  ['reference punctuation','WSS #1234567','ABC:456'],['reference parentheses','WSS #1234567','ABC (456)'],
  ['reference entity','WSS #1234567','ABC &amp; 456'],['plan value','>N<','>unknown<'],
  ['plan absent',panelField('InclusionPlan','Includes an Inclusion Plan','N'),''],
  ['meeting clock','02:00','24:01']
 ]){
  const held=await get(full.replace(from,to),good,'2027-01-01T07:47:54.380Z')
  const health=view(held)
  assert.equal(held.failure,'layout')
  assert.equal(health.websCheck,'notice fields')
  assert.equal(health.websField,reason)
  assert.equal(audit(health).failed[0].websField,reason)
  assert.deepEqual(held.items,good.items)
  assert.equal(held.checked,good.checked)
  assert.equal(view(held,false).websField,undefined)
  assert.equal(view({...held,websField:'untrusted'}).websField,undefined)
  assert.equal(view({...held,websCheck:'header'}).websField,undefined)
  assert.equal(view({...held,failure:'http'}).websField,undefined)
  assert.doesNotMatch(JSON.stringify([held,health,audit(health)]),/sample@|ABC456|ABC:456|ABC &amp;|ABC \(456\)|24:01/)
  for(const patch of [{websField:'other'},{websCheck:'header'},{websCheck:undefined},
   {failuresByPage:[{...health.failuresByPage[0],lastAttempt:good.checked}]}])
   assert.throws(()=>audit({...health,...patch}),/Unpaired/)
  assert.equal(view(await get(full,held,'2027-01-01T15:47:54.200Z')).websField,undefined)
 }
})

test('sparse or ill-typed calendar evidence cannot break discovery or convey a reference',async()=>{
 const {websNotice}=await import('../public/webs.js')
 const fields=['R1','N','','']
 const show=v=>websNotice('WA-12345','https://pr-webs-vendor.des.wa.gov/Search_BidDetails.aspx?ID=12345','2027-01-19',v)
 assert.ok(show(fields))
 for(let i=0;i<fields.length;i++){
  const bad=[...fields]
  delete bad[i]
  assert.equal(show(bad),undefined)
  bad[i]=true
  assert.equal(show(bad),undefined)
 }
})
