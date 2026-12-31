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
 '<table><tr><td>Pre-Bid Conference: 12/31/26</td></tr></table></td></tr></table>Washington State Department of Enterprise Services'
test('WEBS binds deadline and amendment separately and keeps selective rows out of screening',()=>{
 const [row]=parseBoard(b,page).items
 assert.equal(row.due,'2027-01-08')
 assert.equal(row.rev,'2026-12-20')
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
 assert.equal(x.filterVersion,1)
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
