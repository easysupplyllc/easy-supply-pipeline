import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {slots,combine} from '../src/network.js'
import {retain} from '../src/backlog.js'
import {noticeChanges} from '../src/review.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'
import {plan} from '../src/work.js'

const at='2026-12-20T16:00:00.000Z'
const board=slots.find(b=>b.format==='gc')
const row=(code,lot,post='18',due='01/13/2027',link=707)=>
 '<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+link+'.htm">Printed tote bags Lot '+lot+' ('+code+')</a><strong>Maryland</strong>Posted:</span> 12/'+post+'/2026< Due:</span> '+due+'<'
const page=(html,now=at)=>({...board,checked:now,attempted:now,...parseBoard(board,html)})
const active=row('7770001',1,'20'),gone=row('7770002',2),other=row('7770003',3,'18','01/13/2027',708)
const project=(code,href)=>({id:'ES-999',code,url:href,links:[{url:href}],stage:'No bid',agency:'Other County, MD',name:'Former lot',due:'2027-01-13'})
const view=(rows,prior,tracker,now=at)=>prepare({tracker,blocks:[{platform:'GovernmentContracts.us',
 ...register(rows.items,register(prior.items,null,at),now)}]},new Date(now)).filter(r=>r.platform)
const run=(pages,receipts={},records=[],now=at)=>plan(combine(pages,Date.parse(now)),{records:[]},[],records,now,receipts)
const defer=o=>Object.fromEntries(o.jobs.map(j=>[j.key,'2027-01-14T00:00:00Z']))

test('a removed Maryland lot still identifies a reused link after its closing day without reviving the old job',async()=>{
 const previous=page(row('7770001',2,'05','12/06/2026'))
 const next=page(active),tracker=[project('7770001',next.items[0].href)]
 const lost=retain(null,previous,next,at)
 assert.equal(lost.items.length,1)
 const check=async now=>{
  const current=page(active,now)
  const [j]= (await run([{...current,missing:lost}],{},tracker,now)).jobs
  const card=view(current,previous,tracker,now).find(r=>!r.removed)
  return [card.phase,card.project,j?.type,j?.due,j?.project]
 }
 for(const now of [at,'2027-01-05T12:00:00.000Z']){
  assert.deepEqual(await check(now),['Verify date',undefined,'verify date',null,undefined])
 }
 // A stale page can keep the prior payload past its retention window.
 const after='2027-01-06T12:00:00.000Z'
 const fresh=page(active,after)
 assert.equal((await run([{...fresh,missing:lost}],{},tracker,after)).total,0)
 assert.equal(view(fresh,previous,tracker,after)[0].project,tracker[0].id)
})

test('same-day correction on a reused link invalidates all affected reviews, including an absent different code',async()=>{
 const before=page(active+row('7770001',1,'19')+gone+other)
 const current=page(active+row('7770001',1,'19')+other)
 const changed=page(active+row('7770001',1,'18')+other)
 const missing=retain(null,before,current,at)
 assert.deepEqual(noticeChanges(current.items,changed.items),{added:[],removed:[],revised:['7770001']})
 const tracker=[project('7770002',before.items[0].href)]
 const original=await run([{...current,missing}],{},tracker)
 assert.equal(original.total,3)
 const receipts=defer(original)
 const corrected=await run([{...changed,missing}],receipts,tracker)
 assert.deepEqual(corrected.jobs.map(j=>[j.id,j.type]).sort(),[['7770001','verify date'],['7770002','missing']])
 assert.ok(corrected.jobs.every(j=>!j.project&&j.due===null&&j.reusedIndex))
 assert.equal(corrected.jobs.find(j=>j.type==='missing').missingSince,at)
 assert.equal(corrected.jobs.find(j=>j.id==='7770001').indexEvidence.variants,2)
 const swapped=page(other+row('7770001',1,'18')+active)
 assert.equal((await run([{...swapped,missing},changed],defer(await run([{...changed,missing}])),tracker)).total,0)
 const cards=view(changed,before,tracker).filter(r=>r.id!=='7770003')
 assert.deepEqual(cards.map(r=>[r.id,r.phase,r.posted]).sort(),[
  ['7770001','Verify date','2026-12-18'],['7770001','Verify date','2026-12-20'],['7770002','Removed','2026-12-18']])
 assert.ok(cards.every(r=>!r.project))
})

test('a changed close, outage and return cannot borrow a receipt from a sibling code or another agency',async()=>{
 const original=page(active+gone)
 const lost=retain(null,original,page(active),at)
 const now=page(active.replace('01/13','01/14'))
 const before=await run([{...page(active),missing:lost}])
 const current={...now,missing:lost}
 const changed=await run([current],defer(before))
 assert.equal(changed.total,2)
 assert.deepEqual(changed.jobs.map(j=>j.deadlineChecks[0].due).sort(),['2027-01-13','2027-01-14'])
 const down=await run([{...current,failure:'timeout'}],defer(changed))
 assert.equal(down.total,2)
 assert.ok(down.jobs.every(j=>j.indexEvidence.unavailable&&j.due===null))
 assert.equal((await run([current],defer(down))).total,2)
 const restored=page(gone+active.replace('01/13','01/14'))
 const separate={...now.items[0],state:'VA',buyer:'Virginia · verify issuer'}
 const recovery=await run([{...restored,items:[...restored.items,separate]}],defer(changed))
 assert.equal(recovery.total,3)
 assert.deepEqual(recovery.jobs.filter(j=>j.reusedIndex).map(j=>j.type),['verify date','verify date'])
 assert.equal(recovery.jobs.find(j=>j.buyer===separate.buyer).type,'screen')
})

test('an undated lot on a reused Maryland URL cannot inherit a pass or continue preparation',async()=>{
 const first=page(active).items[0],second={...first,label:first.label.replace('Lot 1','Lot 2'),due:null}
 const sibling=page(other).items[0]
 const boards=slots.filter(b=>b.format==='gc')
 const records=[first,sibling].map((i,n)=>({...project(i.id,i.href),id:'ES-90'+n,revision:3,due:'2027-01-13T16:00',stage:'Preparing'}))
 const choices=records.map(({id,revision},n)=>({id,revision,sequence:31+n,choice:'produce'}))
 const check=(items,done={},projects=records,failed=false)=>plan(combine(items.map((i,n)=>({
  ...boards[n],checked:at,attempted:at,items:[i],read:1,...(failed&&i===second?{failure:'timeout'}:{})
 })),Date.parse(at)),{records:[]},choices,projects,at,done)
 const held=await check([first,second,sibling])
 assert.deepEqual(held.jobs.filter(j=>j.project).map(j=>[j.type,j.project,j.sequence]),[
  ['check source','ES-900',31],['prepare','ES-901',32]])
 const checks=held.jobs.filter(j=>j.reusedIndex)
 assert.equal(checks.length,2)
 assert.ok(checks.every(j=>j.type==='verify date'&&!j.project&&j.due===null))
 const done=defer(held)
 assert.equal((await check([second,first,sibling],done)).total,2)
 for(const out of [await check([first,second,sibling],done,records,true),
    await check([first,{...second,posted:'2026-12-19'},sibling],done)]){
  assert.equal(out.jobs.filter(j=>j.reusedIndex).length,2)
  assert.deepEqual(out.jobs.filter(j=>j.type==='prepare').map(j=>j.project),['ES-901'])
 }
 const recovered=await check([first,sibling],done)
 assert.deepEqual(recovered.jobs.filter(j=>j.type==='prepare').map(j=>j.project).sort(),['ES-900','ES-901'])
 const passed=[project(first.id,first.href)]
 const result=await check([first,second],{},passed)
 assert.equal(result.jobs.filter(j=>j.reusedIndex).length,2)
 const cards=view({items:[first,second]},{items:[]},passed)
 assert.equal(cards.length,2)
 assert.ok(cards.every(r=>!r.project&&r.phase==='Verify date'))
})

test('one posting edit cannot erase an earlier overlapping interval or borrow the other lot review',async()=>{
 const prior=page(active+row('7770001',1,'17')+other)
 const update=page(other+active+row('7770001',1,'19'))
 const retained=retain(null,prior,update,at)
 assert.deepEqual(retained.items.map(r=>r.posted),['2026-12-17'])
 const dir=register(update.items,register(prior.items,null,at),at)
 assert.deepEqual(dir.rows.filter(r=>r[6]).map(r=>r[7]),['2026-12-17'])
 const current={...update,missing:retained}
 const reviewed=await run([prior])
 const revised=await run([current],defer(reviewed))
 assert.equal(revised.total,1)
 assert.equal(revised.jobs[0].id,'7770001')
 assert.equal(revised.jobs[0].indexEvidence.variants,3)
 const second=retain(retained,update,update,at)
 assert.deepEqual(second,retained)
 const restored=page(other+active+row('7770001',1,'19')+row('7770001',1,'17'))
 assert.deepEqual(retain(second,update,restored,at).items,[])
 assert.equal(register(restored.items,dir,at).rows.some(r=>r[6]),false)
 const old=page(row('7770001',1,'01','12/01/2026')+active)
 assert.equal(retain(null,old,update,'2027-01-01T12:00:00.000Z').items.length,0)
})

test('the displayed newer addendum cannot mask a changed posting on another numbered supplement',async()=>{
 const extra=(n,d)=>row('7770001 Addendum '+n,1,d,'01/13/2027',720+n)
 const anchor=extra(3,'20'),first=extra(2,'15'),last=extra(2,'18')
 const before=page(anchor+first+last+other)
 const after=page(last+other+anchor)
 after.missing=retain(null,before,after,at)
 const initial=await run([before])
 const result=await run([after],defer(initial))
 assert.equal(result.total,1)
 assert.equal(result.jobs[0].indexVersions.length,2)
 assert.equal(result.jobs[0].id,'7770001')
 assert.equal((await run([after],defer(result))).total,1)
 const moved={...page(first),key:'gc901'}
 const full=await run([after,moved],defer(initial))
 assert.equal(full.total,0)
})

test('a returning lower Maryland supplement renews its grouped review through failure and recovery',async()=>{
 const boards=slots.filter(b=>b.format==='gc')
 const extra=(n,day)=>page(row('7770001 Addendum '+n,1,day,'01/13/2027',720+n)).items[0]
 const board=(n,items,missing=[],failure)=>({...boards[n],checked:at,attempted:at,items,read:items.length,
  missing:{items:missing,overflow:0},failure,changes:[]})
 const top=board(0,[extra(3,'20'),page(other).items[0]])
 const alias=extra(1,'16')
 const lower=board(1,[alias])
 const lost=(n,t)=>board(n,[],[{...alias,missingSince:'2026-12-'+t+'T10:00:00.000Z'}])
 const one=lost(2,'18'),two=lost(3,'19')
 const gone=await run([top,one,two])
 assert.deepEqual(gone.jobs.filter(j=>j.type==='missing').map(j=>j.href),[alias.href])
 const current=await run([top,one,lower,two])
 const job=out=>out.jobs.find(j=>j.id===alias.id)
 assert.equal(job(current).indexVersions.length,2)
 assert.equal((await run([lower,top],defer(current))).total,0)
 assert.equal((await run([one,top,lower,two],defer(gone))).total,1)
 const down={...lower,failure:'timeout'}
 const outage=await run([two,down,top,one],defer(current))
 assert.equal(outage.total,1)
 assert.equal(job(outage).indexEvidence.unavailable,true)
 assert.equal(job(outage).type,'verify date')
 const outageKey=job(outage).key
 assert.equal((await run([top,one,two,down],{...defer(outage),...defer(current)})).total,0)
 const restored=await run([top,lower,one,two],{[outageKey]:'2027-01-14T00:00:00Z'})
 assert.equal(job(restored).key,job(current).key)
 assert.equal(job(restored).indexEvidence.unavailable,undefined)
 const revised=board(1,[{...alias,rev:'changed'}])
 assert.equal((await run([revised,top],defer(current))).total,1)
 assert.equal((await run([top,revised,lower],defer(current))).total,1)
 assert.equal((await run([down,top,board(4,[alias])],defer(current))).total,0)
 const failedTop=await run([{...top,items:[extra(3,'20')],failure:'timeout'},lower],defer(current))
 assert.equal(job(failedTop)?.indexEvidence.unavailable,true)
})

test('elapsed Maryland dates stop blocking the county at Eastern expiry even without another successful page',async()=>{
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const old=page(row('7770001 Addendum 1',1,'02','12/06/2026',721))
 const newer=page(row('7770001 Addendum 3',1,'20','01/13/2027',723))
 const issuer={...newer.items[0],label:'Printed tote bags Lot 1',buyer:'County Purchasing',
  href:montgomeryUrl+'&number=7770001',posted:'2026-12-01'}
 const lost=retain(null,old,{items:[]},at)
 const md={key:'mdopen',status:'updated',items:[issuer]}
 const check=(pages,now)=>plan([md,...combine(pages,Date.parse(now))],{records:[]},[],[],now,{})
 const before='2027-01-06T04:59:59.999Z',after='2027-01-06T05:00:00.000Z'
 const active={...newer,checked:before,attempted:before}
 const expected=await check([active],after)
 assert.equal(expected.jobs[0].type,'screen')
 const county={key:'mdopen',platform:'County',...register([issuer],null,before)}
 const mirrors=[{...register(newer.items,null,before)},{...register([],register(old.items,null,at),at)}]
  .map(b=>({...b,platform:'GovernmentContracts.us'}))
 const phase=now=>prepare({tracker:[],blocks:[county,...mirrors]},new Date(now)).find(r=>r.url===issuer.href).phase
 assert.equal(phase(before),'Verify date')
 assert.equal(phase(after),'Open')
 for(const stale of [old,{...old,items:[],read:0,missing:lost}]){
  const failed={...stale,key:'gc901',failure:'timeout'}
  const held=await check([failed,active],before)
  assert.equal(held.jobs.find(j=>j.feed==='mdopen').type,'verify date')
  for(const pages of [[failed,active],[active,failed]]){
   const expired=await check(pages,after)
   assert.deepEqual(expired.jobs.map(j=>[j.key,j.type,j.due]),expected.jobs.map(j=>[j.key,j.type,j.due]))
  }
 }
})

test('a hidden literal edit still invalidates review as the lead supplement changes and a stale alias expires',async()=>{
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const before='2027-01-06T04:59:59.999Z',after='2027-01-06T05:00:00.000Z'
 const make=(n,text)=>({...page(text,before),key:'gc'+n,changes:[]})
 const lead=make(901,row('7770001 Addendum 2',1,'20','01/13/2027',702))
 const latest=make(902,row('7770001 Addendum 3',1,'21','01/13/2027',703))
 const first=make(903,row('7770001 Addendum 1',1,'19','01/13/2027',701))
 const hidden=make(904,row('7770001 Addendum 1',1,'18','01/13/2027',701).replace('bags Lot','bags, Lot'))
 const changed={...hidden,items:hidden.items.map(i=>({...i,rev:'edited'}))}
 const stale={...make(905,row('7770002',2,'01','12/06/2026',701)),failure:'timeout'}
 const sibling=make(906,other)
 const issuer={...sibling.items[0],label:'Printed tote bags Lot 3',buyer:'County Purchasing',
  href:montgomeryUrl+'&number=7770003'}
 const county={key:'mdopen',status:'updated',items:[issuer]}
 const batch=(xs,now=after,receipts={})=>plan([county,...combine(xs,Date.parse(now))],{records:[]},[],[],now,receipts)
 const cards=(xs,now)=>prepare({tracker:[],blocks:[{key:'mdopen',...register([issuer],null,now)},
  ...xs.map(x=>({key:x.key,platform:'GovernmentContracts.us',...register(x.items,null,now)}))]},new Date(now))
 const prior=[lead,first,hidden,stale,sibling]
 const current=[latest,...prior],edited=[latest,lead,changed,stale,first,sibling]
 const old=await batch(prior,before),clean=await batch(current),next=await batch(edited)
 const subject=o=>o.jobs.filter(j=>j.id==='7770001')
 assert.ok(subject(old).some(j=>j.reusedIndex))
 assert.equal(subject(next).length,1)
 assert.equal(subject(next)[0].href,latest.items[0].href)
 assert.equal(subject(next)[0].indexVersions.length,3)
 assert.equal((await batch(edited,after,defer(old))).total,1)
 assert.equal((await batch(edited,after,defer(clean))).total,1)
 assert.equal((await batch([...edited,changed,latest].reverse(),after,defer(next))).total,0)
 assert.equal((await batch([lead,latest,first,hidden,sibling],after,defer(clean))).total,0)
 const count=xs=>cards(xs,after).map(x=>[x.id,x.label,x.url,x.phase]).sort()
 assert.deepEqual(count(edited),count([...edited,changed,latest].reverse()))
 assert.equal(count(edited).filter(([id])=>id===issuer.id).length,1)
 // When other postings drop out, the lone surviving supplement still
 // carries two distinct copies. A hidden edit cannot reuse its receipt.
 const single=await batch([first,hidden,sibling])
 const revised=await batch([first,changed,sibling],after,defer(single))
 assert.equal(revised.total,1)
 assert.equal(subject(revised)[0].indexEvidence.variants,2)
 assert.equal((await batch([hidden,first,sibling,hidden],after,defer(single))).total,0)
 const failed=await batch([first,{...hidden,failure:'timeout'},sibling],after,defer(single))
 assert.equal(subject(failed)[0].indexEvidence.unavailable,true)
 assert.equal((await batch([first,hidden,sibling],after,{...defer(failed),...defer({jobs:single.jobs.filter(j=>j.id===issuer.id)})})).total,1)
})

test('two exact county titles sharing a day and link keep independent outage and revision evidence',async()=>{
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const a=page(row('7770001 Addendum 1',1,'19','01/14/2027',711))
 const b=page(row('7770001 Addendum 1',1,'19','01/14/2027',711).replace('bags Lot','bags, Lot'))
 const lead=page(row('7770001 Addendum 2',1,'20','01/14/2027',712))
 const items=[a,b].map(({items:[copy]},n)=>({...copy,state:undefined,label:copy.label.split(' (')[0],
  buyer:'County Purchasing',href:montgomeryUrl+'&number=7770001',due:n?'2027-01-12':'2027-01-11'}))
 const county={key:'mdopen',status:'updated',items}
 const batch=(xs,prior={},md=county)=>plan([md,...combine(xs,Date.parse(at))],{records:[]},[],[],at,prior)
 const both=await batch([a,b,lead])
 assert.equal(both.total,5)
 const one=await batch([b,a])
 assert.equal(one.total,4)
 const jobs=(out,n)=>out.jobs.filter(j=>j.label.startsWith(items[n].label))
 for(const n of [0,1]){
  assert.equal(jobs(one,n).length,2)
  for(const j of jobs(one,n)){
   assert.equal(j.due,null)
   assert.deepEqual(j.deadlineChecks.map(r=>r.due),[items[n].due,'2027-01-14'])
  }
 }
 assert.equal((await batch([a,b],defer(both))).total,2)
 const down={...b,failure:'timeout'}
 assert.equal((await batch([down,a,b,a],defer(one),{...county,items:[...items].reverse()})).total,0)
 for(const changed of [down,{...b,items:b.items.map(i=>({...i,rev:'corrected'}))}]){
  const now=await batch([a,changed],defer(one))
  assert.equal(now.total,2)
  assert.equal(jobs(now,0).length,0)
  assert.ok(jobs(now,1).every(j=>!!j.deadlineChecks[1].indexEvidence.unavailable===!!changed.failure))
  assert.equal((await batch([changed,a,changed],{...defer(one),...defer(now)})).total,0)
  const all=await batch([changed,a])
  assert.equal((await batch([a,b],defer(all))).total,2)
 }
})

test('a surviving Maryland posting cannot reuse its fresh receipt while its only remaining page is down',async()=>{
 const a=page(active),down={...a,failure:'timeout'}
 const fresh=await run([a])
 assert.equal(fresh.total,1)
 assert.equal((await run([a,down],defer(fresh))).total,0)
 const held=await run([down],defer(fresh))
 assert.equal(held.total,1)
 assert.equal(held.jobs[0].indexEvidence.unavailable,true)
 assert.equal((await run([down,down],defer(held))).total,0)
 assert.equal((await run([a],defer(held))).total,1)
})

test('missing county spellings cannot hide a live lower supplement during a same-day title change',async()=>{
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const lower=row('7770001 Addendum 1',1,'19','01/14/2027',711)
 const copies=['bags Lot','bags, Lot','bags - Lot'].map((v,i)=>({...page(lower.replace('bags Lot',v)),key:'gc'+(991+i)}))
 const lead=page(row('7770001 Addendum 2',1,'20','01/14/2027',712))
 const items=copies.map(({items:[copy]},n)=>({...copy,state:undefined,label:copy.label.split(' (')[0],
  buyer:'County Purchasing',href:montgomeryUrl+'&number=7770001',due:'2027-01-1'+(n+1)}))
 const lost=copies.slice(1).map(p=>({...p,items:[],read:0,missing:retain(null,p,{items:[]},at)}))
 const group=[copies[0],...lost,lead,page(other)]
 const batch=(ns,xs=group,prior={},now=at)=>plan([{key:'mdopen',status:'updated',items:ns.map(n=>items[n])},
  ...combine(xs,Date.parse(now))],{records:[]},[],[],now,prior)
 const original=JSON.stringify(group)
 const first=await batch([0,1])
 const second=await batch([1,2])
 const third=await batch([2])
 const grouped=o=>o.jobs.find(j=>j.href===lead.items[0].href)
 for(const [ns,result] of [[[1,2],second],[[2],third]]){
  const review=grouped(result)
  assert.deepEqual(review.indexVersions.map(i=>i.href),[lead.items[0].href,copies[0].items[0].href])
  assert.equal(result.jobs.filter(j=>j.type==='missing').length,ns.length)
  assert.equal(new Set(result.jobs.map(j=>j.key)).size,result.total)
  assert.equal((await batch(ns.toReversed(),[...group,copies[0]].reverse(),defer(result))).total,0)
  const denied=[{...copies[0],failure:'timeout'},...group.slice(1)]
  const changed=await batch(ns,denied,defer(result))
  assert.equal(grouped(changed).indexEvidence.unavailable,true)
  assert.equal(changed.total,result.total-1)
  assert.equal((await batch(ns,group,defer(await batch(ns,denied)))).total,result.total-1)
 }
 assert.equal((await batch([1,2],group,defer(first))).total,second.total-1)
 assert.equal((await batch([0,1],group,defer(second))).total,first.total-1)
 assert.notEqual(grouped(second).key,grouped(third).key)
 assert.equal((await batch([1,2],group,{},'2027-01-15T05:00:00.000Z')).total,0)
 assert.equal(JSON.stringify(group),original)
})

test('replacing the displayed addendum and county subject together preserves the live lower link',async()=>{
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const lower=row('7770001 Addendum 1',1,'18','01/14/2027',711)
 const [live,old,third]=['bags Lot','bags, Lot','bags - Lot'].map(v=>page(lower.replace('bags Lot',v)))
 const gone=p=>({...p,items:[],read:0,missing:retain(null,p,{items:[]},at)})
 const before=page(row('7770001 Addendum 2',1,'19','01/14/2027',712))
 const after=page(row('7770001 Addendum 3',1,'20','01/14/2027',713).replace('bags Lot','bags - Lot'))
 const county=[live,old,third].map(({items:[i]},n)=>({...i,state:undefined,label:i.label.split(' (')[0],
  buyer:'County Purchasing',href:montgomeryUrl+'&number=7770001',due:'2027-01-1'+(n+1)}))
 const batch=(items,group,prior={},now=at)=>plan([{key:'mdopen',status:'updated',items},
  ...combine(group,Date.parse(now))],{records:[]},[],[],now,prior)
 const group=[live,gone(old),gone(third),page(other)]
 const original=await batch(county.slice(0,2),[...group,before])
 const changed=[...group,gone(before),after]
 const subjects=county.slice(1)
 const result=await batch(subjects,changed)
 const lowerLive=j=>j.type!=='missing'&&(j.href===live.items[0].href||j.indexVersions?.some(v=>v.href===live.items[0].href))
 for(const ns of [subjects,[county[2]]]){
  const current=await batch(ns,changed)
  assert.equal(current.jobs.filter(lowerLive).length,1)
  const retained=current.jobs.filter(j=>j.type==='missing'&&j.href===live.items[0].href)
  assert.equal(retained.length,ns.length)
  for(const item of ns){
   const job=retained.find(j=>j.label.startsWith(item.label+' ('))
   assert.equal(job.deadlineChecks[0].due,item.due)
  }
  const edited={...live,items:live.items.map(i=>({...i,rev:'corrected'}))}
  const reopened=await batch(ns,[edited,...changed.slice(1)],defer(current))
  assert.equal(reopened.jobs.filter(lowerLive).length,1)
  assert.ok(reopened.jobs.every(j=>j.id!=='7770003'))
 }
 assert.equal(result.jobs.filter(lowerLive).length,1)
 assert.equal((await batch(subjects.toReversed(),[...changed,live,after].reverse(),defer(result))).total,0)
 assert.equal((await batch(subjects,changed,defer(original))).total,result.total-1)
 assert.equal((await batch(subjects,changed,{},'2027-01-15T05:00:00.000Z')).total,0)
})

test('a returning supplement survives a withdrawn higher posting and a shifted county deadline',async()=>{
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const wording=(n,due,link)=>row('7770001 Addendum '+n,1,'19',due,link).replace('bags Lot','bags, Lot')
 const lower=page(row('7770001 Addendum 1',1,'19','01/14/2027',711))
 const exact=page(wording(1,'01/14/2027',711))
 const higher=page(wording(2,'01/14/2027',712))
 const newer=page(wording(3,'01/16/2027',713))
 const absent=p=>({...p,items:[],read:0,missing:retain(null,p,{items:[]},at)})
 const issuer={...exact.items[0],label:'Printed tote bags, Lot 1',buyer:'County Purchasing',
  state:undefined,href:montgomeryUrl+'&number=7770001',due:'2027-01-15'}
 const batch=(xs,prior={},now=at)=>plan([{key:'mdopen',status:'updated',items:[issuer]},
  ...combine(xs,Date.parse(now))],{records:[]},[],[],now,prior)
 const live=j=>j.href===lower.items[0].href&&j.type!=='missing'
 for(const group of [[absent(exact),absent(higher),page(other)],[absent(exact),absent(higher),newer,page(other)]]){
  const result=await batch([...group,lower])
  assert.equal(result.jobs.filter(live).length,1)
  const held=result.jobs.find(j=>j.type==='missing'&&j.href===lower.items[0].href)
  assert.equal(held.deadlineChecks[0].due,issuer.due)
  assert.equal(held.deadlineChecks[0].href,issuer.href)
  assert.equal((await batch([lower,...group.toReversed(),lower],defer(result))).total,0)
  const before=await batch([...group,absent(lower)])
  const back=await batch([lower,...group],defer(before))
  assert.equal(back.jobs.filter(live).length,1)
  assert.ok(back.jobs.every(j=>j.id!=='7770003'))
  const last=await batch([...group,lower],{},'2027-01-15T04:59:59.999Z')
  assert.equal(last.jobs.filter(live).length,1)
  const next=await batch([...group,lower],{},'2027-01-15T05:00:00.000Z')
  assert.equal(next.jobs.filter(live).length,0)
 }
})

test('restored spellings on a reassigned supplement retain only their own posting intervals',async()=>{
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const label=row('7770001 Addendum 1',1,'18','01/14/2027',711)
 const [first,second,exact]=['bags Lot','bags - Lot','bags, Lot'].map((v,n)=>({
  ...page(label.replace('bags Lot',v)),key:'gc'+(950+n)}))
 const sameLink=page(row('7770002',2,'19','01/22/2027',711))
 const issuer={...exact.items[0],label:'Printed tote bags, Lot 1',buyer:'County Purchasing',
  state:undefined,href:montgomeryUrl+'&number=7770001',due:'2027-01-15'}
 const missing=p=>({...p,items:[],read:0,missing:retain(null,p,{items:[]},at)})
 const md={key:'mdopen',status:'updated',items:[issuer]}
 const group=[first,second,missing(exact),sameLink,page(other)]
 const batch=(pages,now=at,receipts={})=>plan([md,...combine(pages,Date.parse(now))],{records:[]},[],[],now,receipts)
 const cards=now=>prepare({tracker:[],blocks:[{key:'mdopen',platform:'County',...register([issuer],null,at)},
  ...group.map(p=>({platform:'GovernmentContracts.us',...register(p.items,register(p.missing?.items||[],null,at),at)}))]},new Date(now))
 const current=await batch(group)
 const old=await batch([missing(first),missing(second),...group.slice(2)])
 const live=j=>j.href===first.items[0].href&&j.id===issuer.id&&j.type!=='missing'
 const back=await batch(group,at,defer(old))
 assert.equal(back.jobs.filter(live).length,1)
 assert.equal(back.jobs.some(j=>j.id==='7770003'),false)
 assert.equal(current.jobs.find(j=>j.type==='missing').deadlineChecks[0].due,issuer.due)
 assert.equal((await batch(group.toReversed(),at,defer(current))).total,0)
 const corrected=await batch([first,{...second,items:[{...second.items[0],rev:'revision'}]},...group.slice(2)],at,defer(current))
 assert.equal(corrected.jobs.filter(live).length,1)
 assert.ok(corrected.jobs.every(j=>j.id!=='7770003'))
 const before='2027-01-15T04:59:59.999Z',after='2027-01-15T05:00:00.000Z'
 const aliases=c=>c.filter(r=>r.id===issuer.id&&!r.removed&&r.url===first.items[0].href)
 assert.deepEqual(aliases(cards(before)).map(r=>r.phase),['Verify date','Verify date'])
 assert.equal((await batch(group,after)).jobs.filter(live).length,0)
 assert.deepEqual(aliases(cards(after)).map(r=>r.phase),['Expired','Expired'])
 assert.equal(cards(after).find(r=>r.id==='7770002').phase,'Verify date')
 assert.equal(cards(after).find(r=>r.removed).phase,'Removed')
 assert.equal(cards(after).find(r=>r.url===issuer.href).phase,'Verify date')
 assert.equal(cards('2027-01-16T05:00:00.000Z').find(r=>r.url===issuer.href).phase,'Expired')
})

test('an undated Maryland alias loses its task at seven days without clearing a reused URL',async()=>{
 const [a,b]=slots.filter(b=>b.format==='gc')
 const current=page(active).items[0],sibling=page(other).items[0]
 const old={...current,label:current.label.replace('Lot 1','Lot 2'),due:null}
 const prior={items:[old]},empty={items:[]}
 const first=retain(null,prior,empty,at)
 const index=register([],register(prior.items,null,at),at)
 const records=[current,sibling].map((i,n)=>({...project(i.id,i.href),id:'ES-90'+n,revision:3,
  due:'2027-02-16T16:00',stage:'Preparing'}))
 const choices=records.map(({id,revision},n)=>({id,revision,sequence:31+n,choice:'produce'}))
 const items=[current,sibling].map(i=>({...i,due:'2027-02-16'}))
 const check=(now,missing,done={},rows=[],reverse=false)=>{
  const pages=[{...a,items,read:2},{...b,items:rows,read:rows.length,missing}]
   .map(p=>({...p,checked:now,attempted:now}))
  return plan(combine(reverse?pages.reverse():pages,Date.parse(now)),{records:[]},choices,records,now,done)
 }
 const early='2026-12-27T15:59:59.999Z',edge='2026-12-27T16:00:00.000Z'
 const previous=await check(early,first)
 assert.ok(previous.jobs.some(j=>j.type==='missing'))
 const retired=retain(first,empty,empty,edge)
 assert.equal(retired.items.length,0)
 const held=[['check source','ES-900'],['prepare','ES-901']]
 const decisions=result=>result.jobs.filter(j=>j.project).map(j=>[j.type,j.project])
 for(const history of [first,retired])for(const reverse of [true,false]){
  const result=await check(edge,history,{},[],reverse)
  assert.deepEqual(decisions(result),held)
  assert.deepEqual(result.jobs.filter(j=>!j.project).map(j=>j.type),['verify date'])
  const repeated=await check(edge,history,defer(previous),[],reverse)
  assert.equal(repeated.jobs.filter(j=>!j.project).length,0)
 }
 const returned={...old,due:'2027-02-17'}
 const next=retain(retired,empty,{items:[returned]},edge)
 assert.deepEqual(next,{items:[],overflow:0})
 const renewed=await check(edge,next,defer(previous),[returned])
 assert.deepEqual(decisions(renewed),held)
 assert.equal(renewed.jobs.filter(j=>j.reusedIndex).length,2)
 const end='2027-01-19T23:59:59.999Z',after='2027-01-20T00:00:00.000Z'
 for(const now of [end,after]){
  const fresh=retain(retired,empty,empty,now)
  for(const history of [fresh,retired,first]){
   const out=await check(now,history)
   assert.deepEqual(out.jobs.filter(j=>j.type==='prepare').map(j=>j.project).sort(),
    now===end?['ES-901']:['ES-900','ES-901'])
  }
  for(const archive of [index,register([],index,now)]){
   const cards=prepare({tracker:records,blocks:[archive,register(items,null,now)].map(x=>({
    ...x,platform:'GovernmentContracts.us'}))},new Date(now))
   const card=cards.find(r=>r.label===current.label&&!r.removed)
   assert.equal(card.project,now===end?undefined:'ES-900')
  }
 }
})

test('unrelated backlog pressure cannot spend the remaining bytes on rejected rows or clear a Maryland lot',async()=>{
 const [a,b]=slots.filter(x=>x.format==='gc')
 const now='2026-12-28T17:00:00.000Z'
 const first=page(active),sibling=page(other).items[0],empty={items:[]}
 const records=[first.items[0],sibling].map((i,n)=>({...project(i.id,i.href),id:'ES-90'+n}))
 const blank={...first.items[0],label:'Printed tote bags Lot 2 (7770001)',due:null,missingSince:at}
 const elapsed={...sibling,posted:'2026-12-01',due:'2026-12-12',missingSince:at}
 const bytes=i=>Buffer.byteLength(JSON.stringify(i))+1
 const filler={...sibling,id:'OTHER',buyer:'Unrelated',state:'VA',href:'https://example.org/old',
  missingSince:now,label:'é'}
 const large={...filler,id:'LARGE',label:'ø'.repeat(600),missingSince:at}
 for(const reverse of [false,true]){
  const history=[blank,elapsed]
  if(reverse)history.reverse()
  const room=95999-bytes(filler)-bytes(blank)-bytes(elapsed)
  const activeWork={...filler,label:'é'+'ø'.repeat(Math.floor(room/2))+'x'.repeat(room%2)}
  const saved=retain({items:[activeWork,large,...history]},empty,empty,now)
  assert.equal(saved.overflow,1)
  assert.deepEqual(saved.items,[activeWork,elapsed])
  assert.deepEqual(saved.mdHistory,[blank])
  assert.equal([...saved.items,...saved.mdHistory].reduce((n,i)=>n+bytes(i),0),95999)
  for(const missing of [saved,retain(saved,empty,empty,now)]){
   const pages=[{...a,items:[first.items[0],sibling],read:2},{...b,items:[],read:0,missing}]
    .map(p=>({...p,checked:now,attempted:now}))
   const result=await run(reverse?pages.reverse():pages,{},records,now)
   assert.deepEqual(result.jobs.filter(j=>j.feed==='gc'&&j.href===blank.href).map(j=>j.type),['verify date'])
   assert.ok(!result.jobs.some(j=>j.id===sibling.id))
  }
 }
})

test('an omitted Maryland alias requires an exact path check through its own cutoff, never a sibling hold',async()=>{
 const now='2026-12-28T17:00:00.000Z'
 const [a,b]=slots.filter(s=>s.format==='gc')
 const first=page(active).items[0],sibling=page(other).items[0],empty={items:[]}
 const records=[first,sibling].map((i,n)=>({...project(i.id,i.href),id:'ES-90'+n,revision:1,
  stage:'Preparing',due:'2027-02-16T16:00'}))
 const items=[first,sibling].map(i=>({...i,due:'2027-02-16'}))
 const choices=records.map(({id,revision},n)=>({id,revision,sequence:31+n,choice:n?'pass':'produce'}))
 const filler={...sibling,href:'https://example.org/x',state:'VA',buyer:'Other',id:'filler',
  missingSince:now,label:''}
 filler.label='x'.repeat(95998-Buffer.byteLength(JSON.stringify(filler)))
 const check=(missing,time,reverse)=>{
  const pages=[{...a,items,read:2},{...b,items:[],read:0,missing}].map(p=>({...p,checked:time,attempted:time}))
  return plan(combine(reverse?pages.reverse():pages,Date.parse(time)),{records:[]},choices,records,time)
 }
 for(const [due,edge] of [[null,'2027-01-20T00:00:00.000Z'],['2026-12-18','2027-01-18T05:00:00.000Z']]){
  const earlier={...first,label:'Other lot (7770001)',due,posted:'2026-12-01',missingSince:at}
  const saved=retain({items:[filler,earlier]},empty,empty,now)
  assert.equal(saved.overflow,1)
  assert.equal(saved.items.length,1)
  const before=new Date(Date.parse(edge)-1).toISOString()
  const histories=[saved,retain(saved,empty,empty,before)]
  for(const history of histories)for(const reverse of [true,false]){
   const held=await check(history,before,reverse)
   assert.deepEqual(held.jobs.filter(j=>j.project).map(j=>[j.type,j.project]),[['check source','ES-900']])
   const job=held.jobs.find(j=>j.href===first.href)
   assert.match(job.note,/history incomplete/i)
   assert.equal(job.reusedIndex,undefined)
   assert.equal(job.due,null)
   assert.ok(!held.jobs.some(j=>j.id===sibling.id))
   const released=await check(history,edge,reverse)
   assert.deepEqual(released.jobs.filter(j=>j.project).map(j=>[j.type,j.project]),[['prepare','ES-900']])
  }
 }
})

test('a completely evicted Maryland reference cannot release an exact project or hold an unrelated code',async()=>{
 const [a,b]=slots.filter(s=>s.format==='gc')
 const now='2026-12-28T17:00:00.000Z',empty={items:[]}
 const first=page(active).items[0],second=page(gone).items[0],third=page(other).items[0]
 assert.equal(first.href,second.href)
 const records=[first,second,{...third,href:first.href},{...first,href:third.href},first]
  .map((i,n)=>({...project(i.id,i.href),id:'ES-90'+n,stage:'Preparing',revision:1,due:'2027-02-16T16:00'}))
 const choices=records.map(({id,revision},n)=>({id,revision,sequence:31+n,choice:n===4?'pass':'produce'}))
 const filler={...third,id:'unrelated',buyer:'Other',state:'VA',href:'https://example.org/other',label:'',
  due:'2027-03-10',missingSince:now}
 filler.label='x'.repeat(95998-Buffer.byteLength(JSON.stringify(filler)))
 const history=[{...first,posted:'2026-12-01',due:'2026-12-18',missingSince:at},
  {...second,due:null,missingSince:at}]
 async function check(missing,time,reverse){
  const pages=[{...a,missing},{...b}].map(p=>({...p,items:[],read:0,checked:time,attempted:time}))
  const sources=combine(reverse?pages.reverse():pages,Date.parse(time))
  const q=await plan(sources,{records:[]},choices,records,time)
  assert.equal(q.jobs.filter(j=>j.project).length,4)
  assert.ok(q.jobs.every(j=>j.project?j.sequence===Number(j.project.at(-1))+31:j.id===filler.id))
  return q.jobs.filter(j=>j.type==='check source').map(j=>j.project).sort()
 }
 for(const reverse of [true,false]){
  const saved=retain({items:[filler,...(reverse?history.toReversed():history)]},empty,empty,now)
  assert.equal(saved.overflow,2)
  assert.deepEqual(saved.items,[filler])
  assert.equal(saved.mdHistory,undefined)
  for(const [time,expected] of [
   ['2027-01-18T04:59:59.999Z',['ES-900','ES-901']],
   ['2027-01-18T05:00:00.000Z',['ES-901']],
   ['2027-01-20T00:00:00.000Z',[]]
  ]){
   for(const missing of [saved,retain(saved,empty,empty,time)])
    assert.deepEqual(await check(missing,time,reverse),expected)
  }
  // Older snapshots only recorded the path. They cannot identify
  // which project was omitted when no literal copy survived.
  const legacy={...saved,mdGaps:saved.mdGaps.map(([path,until])=>[path,until])}
  assert.deepEqual(await check(legacy,now,reverse),[])
 }
})

test('a full directory cannot pass a current index lot on the strength of an omitted title',async()=>{
 const now='2026-12-28T03:00:00.000Z',first=page(active).items[0]
 const tracker=[{...project(first.id,first.href),choice:'pass',name:'Old lot',due:'2027-02-15'}]
 const current={...first,due:'2027-02-15'}
 const sibling={...current,href:page(other).items[0].href,label:'Different link'}
 const filler=Array.from({length:470},(_,i)=>({...first,state:'VA',buyer:'Filler',id:'N'+i,
  label:'x'.repeat(165),href:'https://example.org/'+i}))
 const block=value=>({...value,platform:'GovernmentContracts.us'})
 const index=block(register([current,sibling],null,now))
 const cards=(history,time,reverse=false)=>{
  const blocks=[...history.map(block),index]
  return prepare({blocks:reverse?blocks.reverse():blocks,tracker},new Date(time))
 }
 const full=(id,due)=>{
  const prior=register([{...first,id,due,posted:'2026-12-01',label:'Old lot ('+id+')'}],null,at)
  const saved=register(filler,prior,now)
  assert.ok(saved.omitted>0)
  assert.ok(!saved.rows.some(r=>r[4]===first.href))
  return saved
 }
 const old=full(first.id,'2026-12-18'),blank=full('7770002',null)
 const edge='2027-01-18T05:00:00.000Z',end='2027-01-28T00:00:00.000Z'
 assert.deepEqual(old.mdPaths,[['707',Date.parse(edge)]])
 assert.deepEqual(blank.mdPaths,[['707',Date.parse(end)]])
 const returned=register([current],{...old,rows:[]},now)
 assert.deepEqual(returned.mdPaths,old.mdPaths)
 assert.equal(returned.omitted,0)
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const issuer={...current,label:'Printed tote bags Lot 1',buyer:'County Purchasing',href:montgomeryUrl+'&number='+first.id}
 const authority={key:'mdopen',platform:'County',...register([issuer],null,now)}
 const combined=prepare({blocks:[authority,block(returned)],tracker:[]},new Date(now))
 assert.equal(combined.find(r=>r.url===issuer.href).phase,'Open')
 assert.equal(combined.find(r=>r.url===first.href).phase,'Verify date')
 assert.equal(register([],returned,edge).mdPaths,undefined)
 const before=time=>new Date(Date.parse(time)-1).toISOString()
 for(const reverse of [true,false]){
  for(const rows of [[old],[old,blank],[old,blank].map(b=>register([],b,'2027-01-02T00:00:00.000Z'))]){
   const results=cards(rows,before(edge),reverse)
   const live=results.find(r=>r.url===first.href&&r.platform)
   assert.equal(live.phase,'Verify date')
   assert.equal(live.indexHistoryGap,true)
   assert.equal(live.project,undefined)
   assert.equal(live.status,'Import match')
   assert.equal(results.find(r=>r.project).status,'Passed')
   assert.equal(results.find(r=>r.url===sibling.href).phase,'Open')
   assert.ok(!results.some(r=>r.id==='7770002'))
  }
  for(const [rows,time] of [[[old],edge],[[old,blank],end]]){
   const live=cards(rows,time,reverse).find(r=>r.url===first.href&&r.platform)
   assert.equal(live.phase,'Open')
   assert.equal(live.indexHistoryGap,undefined)
  }
  const both=cards([old,blank],before(end),reverse)
  assert.equal(both.find(r=>r.url===first.href&&r.platform).indexHistoryGap,true)
 }
})

test('directory path warnings survive stale reads and capacity errors without touching the queue',async t=>{
 const {boardObject,dueAt}=await import('../src/network.js')
 const {directory}=await import('../src/directory.js')
 const time='2026-12-28T02:47:56.000Z',now=Date.parse(time)
 const b=slots.find(x=>x.format==='gc'&&dueAt(x,Math.floor(now/3600000)))
 const name='dir:'+b.key,k='board:'+b.key
 const current=page(active),original=register(current.items,null,at)
 const paths=[['707',now+1],['708',now]]
 const prior={...original,mdPaths:paths}
 t.mock.method(Date,'now',()=>now)
 const read=async value=>{
  const env={REVIEW_LOG:{getByName(id){
   return {fetch:async()=>id==='notice-batches-v2-'+b.shard?
    Response.json({shard:b.shard,updates:{[name]:value}}):new Response(null,{status:503})}
  }}}
  const data=await (await directory(env)).json()
  return data.blocks.find(r=>r.key===b.key)
 }
 const stale=await read({...prior,failed:true})
 assert.equal(stale.stale,true)
 assert.deepEqual(stale.mdPaths,[paths[0]])
 const card=prepare({blocks:[stale],tracker:[]},new Date(now))[0]
 assert.equal(card.indexHistoryGap,true)
 assert.equal(card.phase,'Verify date')
 assert.equal(prepare({blocks:[stale],tracker:[]},new Date(now+1))[0].phase,'Open')
 const full={...original,mdPaths:Array.from({length:230},(_,i)=>[String(1000+i),now+3600000])}
 const body=Array.from({length:560},(_,i)=>row('7770001',i,'18','01/13/2027',10000+i)
  .replace('Printed tote bags','Road construction '+'x'.repeat(114))).join('')
 const calls=[],db=new Map([[name,full],[k,current]])
 const store={get:key=>{
  if(Array.isArray(key))return new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?{attempted:time}:db.get(x)]))
  calls.push(key)
  return db.get(key)
 },put:values=>{for(const [key,value] of Object.entries(values))db.set(key,value)}}
 t.mock.method(globalThis,'fetch',async()=>new Response(body))
 await boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
 assert.deepEqual(calls,[name])
 assert.equal(fetch.mock.callCount(),1)
 assert.equal(db.get(k).failure,'capacity')
 assert.equal(db.get(k).checked,at)
 assert.deepEqual(db.get(k).items,current.items)
 assert.deepEqual(db.get(name),{...full,failed:true})
 assert.equal(db.get(k).missing?.mdGaps,undefined)
 // The same response fits after the older warnings expire. Use the
 // existing archive read and never carry a failed validator forward.
 const later=new Date(now+8*3600000).toISOString()
 Date.now.mock.mockImplementation(()=>Date.parse(later))
 const nextStore={...store,get:key=>Array.isArray(key)?new Map(key.map(x=>[x,
  x.startsWith('board:')&&x!==k?{attempted:later}:db.get(x)])):store.get(key)}
 await boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),nextStore)
 assert.deepEqual(calls,[name,name])
 assert.equal(db.get(k).checked,later)
 assert.equal(db.get(k).failure,undefined)
 assert.equal(db.get(name).checked,later)
 assert.ok(db.get(name).omitted>0)
 assert.ok(db.get(name).mdPaths.length>0)
 assert.ok(db.get(name).mdPaths.every(([,until])=>until>Date.parse(later)))
 assert.equal(db.get(k).missing.mdGaps,undefined)
})

test('a conditional index response cannot renew a substituted directory or backlog with matching timestamps',async t=>{
 const {boardObject,dueAt}=await import('../src/network.js')
 // These recovery fixtures need adjacent eight-hour reads, including
 // two on one shard. Hour four now alternates with an issuer board.
 const origin=Date.parse('2026-12-28T04:47:54.000Z')
 const time=n=>new Date(origin+n*8*3600000).toISOString()
 const b=slots.find(s=>s.format==='gc'&&(s.every||8)===8&&dueAt(s,Math.floor(origin/3600000)))
 const k='board:'+b.key,d='dir:'+b.key
 const db=new Map(),gets=[],requests=[]
 const tag='"index-data"'
 let now
 t.mock.method(Date,'now',()=>Date.parse(now))
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  requests.push([url,headers])
  return headers['If-None-Match']?new Response(null,{status:304,headers:{etag:tag}}):
   new Response(active+other,{headers:{etag:tag}})
 })
 const store={
  get:key=>{
   if(Array.isArray(key))return new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?{attempted:now}:db.get(x)]))
   gets.push(key)
   return db.get(key)
  },
  put:entries=>{
   assert.deepEqual(Object.keys(entries).sort(),[k,d])
   for(const [name,value] of Object.entries(entries))db.set(name,structuredClone(value))
  }
 }
 async function step(n,conditional){
  now=time(n)
  await boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
  assert.deepEqual(gets.splice(0),[d])
  assert.deepEqual(requests.splice(0),[[b.url,conditional?{'If-None-Match':tag}:{}]])
  assert.equal(db.get(k).checked,now)
  assert.equal(db.get(d).checked,now)
  assert.equal(!!db.get(k).unchanged,conditional)
 }
 const prior=page(gone,time(-1))
 const href=prior.items[0].href
 const edge=Date.parse(time(2)),later=Date.parse(time(3))
 db.set(k,{...prior,missing:{items:[],mdGaps:[['707',edge,'7770001'],['707',later,'7770002']]}})
 db.set(d,{...register(prior.items,null,time(-1)),mdPaths:[['707',later]]})
 await step(0,false)
 const saved=structuredClone(db)
 for(const change of [
  (work,directory)=>{directory.rows.find(r=>!r[6])[1]='Unrelated live lot'},
  (work,directory)=>{directory.rows=directory.rows.filter(r=>!r[6])},
  (work,directory)=>{directory.mdPaths[0][1]--},
  (work,directory)=>{directory.omitted++},
  work=>{work.missing.mdGaps[0][2]='7770003'},
  work=>{work.missing.items=[]},
  work=>{work.items[0].label='Unrelated lot'},
  work=>{delete work.indexPairSha256}
 ]){
  for(const [key,value] of structuredClone(saved))db.set(key,value)
  change(db.get(k),db.get(d))
  await step(1,false)
  assert.deepEqual(db.get(k).items, saved.get(k).items)
  assert.deepEqual(db.get(d).rows.filter(r=>!r[6]),saved.get(d).rows.filter(r=>!r[6]))
  await step(2,true)
 }
 for(const [key,value] of saved)db.set(key,value)
 const tracker=[{...project('7770001',href),choice:'pass'}]
 for(const n of [1,2,3]){
  await step(n,n<3)
  const current=db.get(k),directory=db.get(d)
  const card=prepare({blocks:[{...directory,platform:'GovernmentContracts.us'}],tracker},new Date(now))
   .find(r=>r.platform&&r.url===href&&!r.removed)
  assert.equal(card.indexHistoryGap,n<3?true:undefined)
  assert.equal(card.project,undefined) // The other literal lot is still retained.
  assert.deepEqual(current.missing.mdGaps?.map(r=>r[2])||[],n===1?['7770001','7770002']:n===2?['7770002']:[])
  assert.equal(current.missing.items[0].missingSince,time(0))
  assert.equal(current.downloaded,n===3?now:time(0))
  const report=combine([{...b,...current}],Date.parse(now),true)
  assert.equal(report[0].observations[0].validatorBound,true)
  assert.equal(JSON.stringify(report).includes(current.indexPairSha256),false)
  assert.equal(JSON.stringify(report).includes(tag.slice(1,-1)),false)
 }
 // At the last byte the validator must yield, not the history or
 // active work. Size the existing alert before a new full download.
 const load=async size=>{
  const old=page(active+other,time(-1))
  old.missing={items:[],mdGaps:[['707',later,'7770002']]}
  old.changes=[{at:time(-1),added:[],revised:['x'.repeat(size)],removed:[]}]
  db.set(k,old)
  db.set(d,register(old.items,null,time(-1)))
  await step(0,false)
  return db.get(k)
 }
 const sample=await load(1)
 assert.ok(sample.indexPairSha256)
 const pressure=await load(2+115000-Buffer.byteLength(JSON.stringify(sample)))
 assert.equal(pressure.etag,undefined)
 assert.equal(pressure.indexPairSha256,undefined)
 assert.ok(Buffer.byteLength(JSON.stringify(pressure))<=115000)
 assert.deepEqual(pressure.missing.mdGaps,sample.missing.mdGaps)
 assert.equal(combine([{...b,...pressure}],Date.parse(now),true)[0].observations[0].validatorBound,false)
 await step(1,false)
})

test('an interrupted index repair preserves independent directory and screening warnings without borrowing a pass',async t=>{
 const {boardObject,dueAt}=await import('../src/network.js')
 const origin=Date.parse('2026-12-28T04:47:54.000Z')
 const time=n=>new Date(origin+n*8*3600000).toISOString()
 const b=slots.find(s=>s.format==='gc'&&(s.every||8)===8&&dueAt(s,Math.floor(origin/3600000)))
 const k='board:'+b.key,d='dir:'+b.key,db=new Map()
 let now,body,tag,interrupted=false,reads=0
 const headers=[]
 t.mock.method(Date,'now',()=>Date.parse(now))
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,b.url)
  headers.push(options.headers)
  if(body===304)return new Response(null,{status:304,headers:{etag:tag}})
  return body?new Response(body,{headers:tag?{etag:tag}:{}}):new Response(null,{status:503})
 })
 const store={
  get:key=>{
   if(Array.isArray(key))return new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?{attempted:now}:db.get(x)]))
   assert.equal(key,d)
   reads++
   return db.get(key)
  },
  put:changes=>{
   if(interrupted)throw Error('interrupted pair')
   for(const [name,value] of Object.entries(changes))db.set(name,structuredClone(value))
  }
 }
 const step=async(n,html)=>{
  now=time(n)
  body=html
  await boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
 }
 const paths=[['707',Date.parse(time(4))]],gaps=[['708',Date.parse(time(5)),'7770003']]
 const a=page(active+other,time(-1)),href=a.items[0].href
 const tracker=[{...project('7770001',href),choice:'pass'}]
 const cards=()=>prepare({blocks:[{...db.get(d),platform:'GovernmentContracts.us',stale:!!db.get(d).failed}],tracker},new Date(now))
 const card=()=>cards().find(r=>r.platform&&r.url===href&&!r.removed)
 for(tag of [null,'"index"']){
  db.clear()
  db.set(k,{...a,missing:{items:[],mdGaps:gaps}})
  db.set(d,{...register(a.items,null,a.checked),mdPaths:paths})
  await step(0,active+other)
  const saved=structuredClone(db)
  const report=()=>combine([{...b,...db.get(k)}],Date.parse(now),true)[0]
  assert.equal(report().observations[0].warningProofStored,true)
  const sample={...b,...db.get(k),missing:{mdGaps:[...gaps,...gaps,
   ['708',Date.parse(time(1)),'7770002'],['702',origin,'7770001'],['700',Date.parse(time(2))]]}}
  const metrics=n=>combine([sample],Date.parse(time(n)),true)[0].observations[0]
  assert.deepEqual(metrics(0).workGaps,{paths:2,exact:2})
  assert.deepEqual(metrics(1).workGaps,{paths:2,exact:1})
  assert.deepEqual(metrics(2).workGaps,{paths:1,exact:1})
  assert.doesNotMatch(JSON.stringify(metrics(0)),/777000[123]/)
  assert.equal(JSON.stringify(report()).includes(db.get(k).warningSha256),false)
  const directory=await boardObject(new Request('https://boards.internal/'+b.shard+'?directory'),
   {list:()=>new Map([[d,db.get(d)]])})
  assert.equal((await directory.json()).updates[d].indexWarnings,undefined)
  delete db.get(d).mdPaths
  db.get(k).missing.mdGaps[0][2]='7770001'
  const damaged=structuredClone(db)
  interrupted=true
  await assert.rejects(step(1,active),e=>e.errors?.[0]?.message==='interrupted pair')
  interrupted=false
  assert.deepEqual(db,damaged)
  await step(1,null)
  assert.equal(db.get(k).failure,'HTTP 503')
  assert.equal(db.get(d).failed,true)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,gaps)
  assert.equal(card().indexHistoryGap,true)
  assert.equal(card().project,undefined)
  assert.equal(cards().find(r=>r.project).status,'Passed')
  assert.equal(cards().find(r=>r.platform&&r.url===a.items[1].href).indexHistoryGap,undefined)
  // A second loss after the validator is gone still needs the two
  // distinct histories. Only the full capture can restart validation.
  delete db.get(d).mdPaths
  delete db.get(k).missing.mdGaps
  await step(2,active)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,gaps)
  assert.equal(card().phase,'Verify date')
  assert.equal(db.get(d).rows.filter(r=>r[6]).length,1)
  assert.deepEqual(headers.splice(0),[{},{},{},{}])
  await step(4,active+other)
  assert.equal(db.get(d).mdPaths,undefined)
  assert.deepEqual(db.get(k).missing.mdGaps,gaps)
  assert.equal(card().indexHistoryGap,undefined)
  await step(5,active+other)
  assert.equal(db.get(k).missing.mdGaps,undefined)
  headers.length=0
  assert.equal(reads,6)
  assert.equal(report().observations[0].warningProofStored,false)
  assert.equal(db.get(d).indexWarnings,undefined)
  // A changed reserve or crossed checkpoint is never a source of
  // warnings. Keep the independent originals intact instead.
  for(const change of [
   (work,dir)=>{dir.indexWarnings[0][0][0]='999'},
   (work,dir)=>{dir.indexWarnings[1][0][2]='7770001'},
   (work,dir)=>{dir.checked=time(-1)},
   work=>{work.warningSha256='0'.repeat(64)}
  ]){
   for(const [name,value] of structuredClone(saved))db.set(name,value)
   change(db.get(k),db.get(d))
   await step(3,active)
   assert.deepEqual(db.get(k).missing.mdGaps,gaps)
   assert.deepEqual(db.get(d).mdPaths,paths)
  }
  assert.deepEqual(headers.splice(0),[{},{},{},{}])
  assert.equal(reads,10)
  // Preserve distinct warning histories when the literal backup cannot
  // fit. Most expire together, leaving room for plain storage again.
  db.clear()
  const many=Array.from({length:2900},(_,i)=>[String(i+1000),Date.parse(time(3))])
  const originalPaths=many.concat(paths),originalGaps=many.concat(gaps)
  db.set(k,{...a,missing:{items:[],mdGaps:originalGaps}})
  db.set(d,{...register(a.items,null,a.checked),mdPaths:originalPaths})
  await step(0,active+other)
  assert.equal(db.get(k).failure,undefined)
  const {indexWarnings,...base}=db.get(d)
  assert.ok(indexWarnings instanceof Uint8Array)
  assert.ok(Buffer.byteLength(JSON.stringify(base))+indexWarnings.length<120000)
  assert.deepEqual(db.get(k).missing.mdGaps,originalGaps)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(report().observations[0].workGaps,{paths:2901,exact:1})
  const compressed=structuredClone(db)
  const view=await boardObject(new Request('https://boards.internal/'+b.shard+'?directory'),
   {list:()=>new Map([[d,db.get(d)]])})
  assert.equal((await view.json()).updates[d].indexWarnings,undefined)
  assert.deepEqual(headers.splice(0),[{}])
  const baselineReads=reads
  // When a codec outage coincides with damage to the original, a
  // successful listing alone cannot replace an intact packed history.
  const codec=globalThis.DecompressionStream
  const reset=()=>{
   db.clear()
   for(const pair of structuredClone(compressed))db.set(...pair)
  }
  for(const lost of ['work','directory','both']){
   reset()
   const start=reads
   if(lost!=='work')delete db.get(d).mdPaths
   if(lost!=='directory')db.get(k).missing.mdGaps.at(-1)[2]='7770001'
   const broken=structuredClone(db)
   try{
    globalThis.DecompressionStream=class {constructor(){throw Error('temporarily unavailable')}}
    interrupted=true
    await assert.rejects(step(1,active),e=>e.errors?.[0]?.message==='interrupted pair')
    interrupted=false
    assert.deepEqual(db,broken)
    await step(1,active)
    const old=db.get(k)
    assert.equal(old.checked,time(0))
    assert.equal(old.attempted,time(1))
    assert.equal(old.failure,'unavailable')
    assert.equal(old.diagnostic.stage,'snapshot')
    assert.equal(old.etag,undefined)
    assert.equal(db.get(d).failed,true)
    assert.deepEqual(db.get(d).indexWarnings,indexWarnings)
    assert.deepEqual(db.get(d).rows,base.rows)
    assert.deepEqual(db.get(d).mdPaths,lost==='work'?originalPaths:undefined)
    assert.deepEqual(old.missing.mdGaps,lost==='directory'?originalGaps:undefined)
    assert.equal(report().observations[0].warningRecoveryPending,true)
    assert.equal(report().observations[0].validatorBound,false)
    assert.doesNotMatch(JSON.stringify(report().observations),/7770001|warningRecoverySha|temporarily unavailable/)
    await step(2,null)
    assert.equal(db.get(k).failure,'HTTP 503')
    assert.deepEqual(db.get(d).indexWarnings,indexWarnings)
    assert.equal(report().observations[0].warningRecoveryPending,true)
   }finally{
    globalThis.DecompressionStream=codec
    interrupted=false
   }
   const held=structuredClone(db)
   interrupted=true
   await assert.rejects(step(3,active),e=>e.errors?.[0]?.message==='interrupted pair')
   interrupted=false
   assert.deepEqual(db,held)
   await step(3,active)
   assert.equal(db.get(k).checked,time(3))
   assert.equal(db.get(k).warningRecoverySha,undefined)
   assert.deepEqual(db.get(d).indexWarnings,[paths,gaps])
   assert.deepEqual(db.get(d).mdPaths,paths)
   assert.deepEqual(db.get(k).missing.mdGaps,gaps)
   assert.equal(db.get(d).rows.filter(r=>r[6]).length,1)
   assert.equal(report().observations[0].warningRecoveryPending,false)
   assert.equal(card().indexHistoryGap,true)
   assert.equal(card().project,undefined)
   assert.equal(cards().find(r=>r.project).status,'Passed')
   assert.equal(reads-start,5)
   assert.deepEqual(headers.splice(0),[{},{},{},{},{}])
  }
  // No dependency on a decoder with intact originals. Never defer a
  // new capture over a replaced archive or another page's metadata.
  for(const damage of [null,'bytes','proof']){
   reset()
   if(damage){
    delete db.get(d).mdPaths
    if(damage==='bytes')db.get(d).indexWarnings[5]^=1
    else db.get(k).warningRecoverySha[1]='0'.repeat(64)
   }
   try{
    globalThis.DecompressionStream=class {constructor(){throw Error('temporarily unavailable')}}
    await step(1,active)
   }finally{globalThis.DecompressionStream=codec}
   assert.equal(db.get(k).checked,time(1))
   assert.deepEqual(db.get(d).mdPaths,damage?undefined:originalPaths)
   assert.deepEqual(db.get(k).missing.mdGaps,originalGaps)
   assert.equal(report().observations[0].warningRecoveryPending,false)
   assert.deepEqual(headers.splice(0),[tag&&!damage?{'If-None-Match':tag}:{}])
  }
  reset()
  // Give the board enough space for its proof, but not the packed
  // recovery seal. The directory still has independent headroom.
  const press=async n=>{
   db.clear()
   db.set(k,{...a,missing:{items:[],mdGaps:originalGaps},
    changes:[{at:time(-1),added:[],revised:['x'.repeat(n)],removed:[]}]})
   db.set(d,{...register(a.items,null,a.checked),mdPaths:originalPaths})
   await step(0,active+other)
   assert.equal(db.get(k).failure,undefined)
  }
  const size=v=>Buffer.byteLength(JSON.stringify(v))
  await press(0)
  const {warningRecoverySha,indexPairSha256,...without}=db.get(k)
  assert.ok(warningRecoverySha)
  await press(114980-size(without))
  const crowded=structuredClone(db)
  assert.equal(db.get(k).warningRecoverySha,undefined)
  assert.ok(db.get(k).warningSha256)
  assert.ok(size(db.get(k))<=115000)
  assert.deepEqual(headers.splice(0),[{},{}])
  if(tag){
   // The original board fits exactly. The 304 adds "unchanged", so
   // the independent directory must take the new seal, even offline.
   await press(115000-size({...without,warningRecoverySha,indexPairSha256}))
   assert.equal(size(db.get(k)),115000)
   assert.ok(db.get(k).warningRecoverySha)
   const before=structuredClone(db)
   const encoder=globalThis.CompressionStream
   try{
    globalThis.CompressionStream=globalThis.DecompressionStream=class {constructor(){throw Error('offline')}}
    interrupted=true
    await assert.rejects(step(1,304),e=>e.errors?.[0]?.message==='interrupted pair')
    interrupted=false
    assert.deepEqual(db,before)
    await step(1,304)
    const work=db.get(k),{indexWarnings,...archive}=db.get(d)
    assert.equal(work.etag,tag)
    assert.ok(work.indexPairSha256)
    assert.equal(work.warningRecoverySha,undefined)
    assert.ok(archive.warningRecoverySha)
    assert.notDeepEqual(archive.warningRecoverySha,before.get(k).warningRecoverySha)
    assert.deepEqual(indexWarnings,before.get(d).indexWarnings)
    assert.ok(size(archive)+128+indexWarnings.length<=120000)
    assert.ok(size(work)<=115000)
    assert.deepEqual(archive.mdPaths,originalPaths)
    assert.deepEqual(work.missing.mdGaps,originalGaps)
    assert.deepEqual(headers.splice(0),[{},...Array(2).fill({'If-None-Match':tag})])
    const moved=structuredClone(db)
    await step(2,304)
    assert.equal(db.get(k).etag,tag)
    assert.equal(db.get(k).checked,time(2))
    assert.deepEqual(db.get(d).indexWarnings,indexWarnings)
    assert.deepEqual(headers.splice(0),[{'If-None-Match':tag}])
    // Preserve path and code but change their independent expiry.
    for(const lost of ['work','directory']){
     db.clear()
     for(const pair of structuredClone(moved))db.set(...pair)
     const dir=db.get(d),work=db.get(k)
     const list=lost==='work'?work.missing.mdGaps:dir.mdPaths
     list.at(-1)[1]=Date.parse(time(6))
     await step(2,active+other)
     assert.equal(report().observations[0].warningRecoveryPending,true)
     assert.equal(db.get(k).checked,time(1))
     assert.equal(db.get(k).etag,undefined)
     assert.deepEqual(db.get(d).mdPaths,lost==='directory'?undefined:originalPaths)
     assert.deepEqual(db.get(k).missing.mdGaps,lost==='work'?undefined:originalGaps)
     assert.deepEqual(headers.splice(0),[{}])
    }
   }finally{
    interrupted=false
    globalThis.CompressionStream=encoder
    globalThis.DecompressionStream=codec
   }
   await step(3,active+other)
   assert.deepEqual(headers.splice(0),[{}])
   assert.deepEqual(db.get(d).mdPaths,paths)
   assert.deepEqual(db.get(k).missing.mdGaps,gaps)
   assert.equal(card().project,undefined)
  }
  for(const lost of ['directory','work']){
   db.clear()
   for(const pair of structuredClone(crowded))db.set(...pair)
   if(lost==='directory')delete db.get(d).mdPaths
   else db.get(k).missing.mdGaps.at(-1)[2]='7770001'
   try{
    globalThis.DecompressionStream=class {constructor(){throw Error('offline')}}
    db.set('pause:www.governmentcontracts.us',{retryAt:time(2),manualHold:false})
    await step(1,null)
    assert.equal(db.get(k).attempted,time(0))
    assert.equal(db.get(k).failure,'host cooldown')
    assert.deepEqual(headers,[])
    await step(2,active+other)
    assert.equal(db.get(k).checked,time(0))
    assert.equal(db.get(k).failure,'unavailable')
    assert.equal(report().observations[0].warningRecoveryPending,true)
    assert.deepEqual(db.get(d).mdPaths,lost==='work'?originalPaths:undefined)
    assert.deepEqual(db.get(k).missing.mdGaps,lost==='directory'?originalGaps:undefined)
    const hidden=await boardObject(new Request('https://boards.internal/'+b.shard+'?directory'),
     {list:()=>new Map([[d,db.get(d)]])})
    assert.doesNotMatch(await hidden.text(),/indexWarnings|warningRecoverySha/)
   }finally{globalThis.DecompressionStream=codec}
   await step(3,active+other)
   assert.equal(db.get(k).checked,time(3))
   assert.deepEqual(db.get(d).mdPaths,paths)
   assert.deepEqual(db.get(k).missing.mdGaps,gaps)
   assert.equal(db.get(d).warningRecoverySha,undefined)
   assert.equal(card().indexHistoryGap,true)
   assert.equal(card().project,undefined)
   assert.deepEqual(headers.splice(0),[{},{}])
   await step(4,tag?304:active+other)
   assert.equal(db.get(k).checked,time(4))
   assert.equal(db.get(d).mdPaths,undefined)
   assert.deepEqual(db.get(k).missing.mdGaps,gaps)
   assert.deepEqual(headers.splice(0),[tag?{'If-None-Match':tag}:{}])
  }
  reset()
  // The ordinary proof still authenticates a decodable copy if
  // neither seal survived. An unsolicited 304 after the validator
  // expires must not advance either capture or project a pass.
  for(const pair of structuredClone(crowded))db.set(...pair)
  const {indexWarnings:backup,...directoryBase}=db.get(d)
  assert.ok(size(directoryBase)+backup.length+128<=120000)
  assert.ok(directoryBase.warningRecoverySha)
  delete db.get(d).warningRecoverySha
  delete db.get(d).mdPaths
  db.get(k).missing.mdGaps.at(-1)[2]='7770001'
  await step(3,304)
  assert.equal(db.get(k).checked,time(0))
  assert.ok(db.get(k).failure)
  assert.equal(db.get(d).failed,true)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(db.get(k).missing.mdGaps,originalGaps)
  assert.equal(card().project,undefined)
  assert.deepEqual(headers.splice(0),[{}])
  // During a host pause expired entries stop affecting each scope
  // on its own deadline. No fresh capture or network access.
  db.set('pause:www.governmentcontracts.us',{retryAt:time(6),manualHold:false})
  for(const n of [4,5]){
   await step(n,null)
   assert.equal(db.get(k).attempted,time(3))
   assert.equal(card().indexHistoryGap,undefined)
   assert.deepEqual(report().observations[0].workGaps,n===4?{paths:1,exact:1}:{paths:0,exact:0})
  }
  assert.deepEqual(headers,[])
  reset()
  // A seal belongs to exactly one half of this capture. Conflicting
  // locations, even identical ones, must force a fresh download.
  for(const damage of ['double','wrong','changed bytes']){
   reset()
   const work=db.get(k),dir=db.get(d)
   if(damage==='double')dir.warningRecoverySha=work.warningRecoverySha
   if(damage==='wrong')work.warningRecoverySha[0]='f'.repeat(64)
   if(damage==='changed bytes')dir.indexWarnings[10]^=1
   await step(1,active+other)
   assert.deepEqual(headers.splice(0),[{}])
   assert.deepEqual(db.get(d).mdPaths,originalPaths)
   assert.deepEqual(db.get(k).missing.mdGaps,originalGaps)
   assert.equal(db.get(d).warningRecoverySha,undefined)
   await step(2,tag?304:active+other)
   assert.deepEqual(headers.splice(0),[tag?{'If-None-Match':tag}:{}])
  }
  // Leave only 64 spare bytes beyond the literal gzip allowance.
  // Both original histories must survive, with independently verified
  // expiry and no invented code on the shared paths.
  const {gzipSync}=await import('node:zlib')
  const literal=gzipSync(JSON.stringify([originalPaths,originalGaps]))
  const length=120000-128-64-literal.length-size(base)
  assert.ok(length>0)
  db.clear()
  const old=register(a.items,null,a.checked)
  old.rows.push(['historic','z'.repeat(length-48),'','','',0,'2026-12-27','','',''])
  db.set(k,{...a,missing:{items:[],mdGaps:originalGaps},
   changes:[{at:time(-1),added:[],revised:['x'.repeat(114980-size(without))],removed:[]}]})
  db.set(d,{...old,mdPaths:originalPaths})
  await step(0,active+other)
  assert.deepEqual(headers.splice(0),[{}])
  const {indexWarnings:packed,warningRecoverySha:seal,...plain}=db.get(d)
  const spare=120000-128-size(plain)-literal.length
  assert.ok(spare>0&&spare<128,spare)
  assert.ok(seal)
  assert.ok(size({...plain,warningRecoverySha:seal})+packed.length+128<=120000)
  assert.ok(size(db.get(k))<=115000)
  assert.equal(db.get(k).warningRecoverySha,undefined)
  assert.deepEqual(plain.rows.at(-1),old.rows.at(-1))
  delete db.get(d).mdPaths
  db.get(k).missing.mdGaps.at(-1)[2]='7770001'
  try{
   globalThis.DecompressionStream=class {constructor(){throw Error('offline')}}
   await step(1,active+other)
   assert.equal(report().observations[0].warningRecoveryPending,true)
   assert.equal(db.get(k).checked,time(0))
  }finally{globalThis.DecompressionStream=codec}
  await step(2,active+other)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(db.get(k).missing.mdGaps,originalGaps)
  assert.equal(card().project,undefined)
  assert.deepEqual(headers.splice(0),[{},{}])
  await step(3,active+other)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,gaps)
  headers.length=0
  reset()
  let extraReads=reads-baselineReads
  // Every work entry carries its own exact code, unlike the directory.
  // Squeeze out the literal backup without dropping a single prior row.
  const beforePaired=reads
  const coded=originalPaths.map(([path,until],i)=>[path,until,String(7000000+i)])
  const raw=JSON.stringify([originalPaths,coded])
  const stream=new Response(raw).body.pipeThrough(new CompressionStream('gzip'))
  const bytes=(await new Response(stream).arrayBuffer()).byteLength
  const first=register(a.items,null,a.checked)
  const pad=120000-128-bytes-size(base)+64
  first.rows.push(['historic','z'.repeat(pad-48),'','','',0,'2026-12-27','','',''])
  db.clear()
  db.set(k,{...a,missing:{items:[],mdGaps:coded}})
  db.set(d,{...first,mdPaths:originalPaths})
  await step(0,active+other)
  const {indexWarnings:codedBackup,...original}=db.get(d)
  assert.ok(codedBackup instanceof Uint8Array)
  assert.ok(size(original)+128+bytes>120000)
  assert.ok(size(original)+128+codedBackup.length<=120000)
  assert.ok(size(db.get(k))<=115000)
  assert.deepEqual(original.rows.at(-1),first.rows.at(-1))
  assert.ok(db.get(k).warningRecoverySha)
  delete db.get(d).mdPaths
  db.get(k).missing.mdGaps.at(-1)[2]='7770001'
  try{
   globalThis.DecompressionStream=class {constructor(){throw Error('offline')}}
   await step(1,active+other)
   assert.equal(report().observations[0].warningRecoveryPending,true)
   assert.equal(db.get(k).checked,time(0))
  }finally{globalThis.DecompressionStream=codec}
  await step(2,active+other)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(db.get(k).missing.mdGaps,coded)
  assert.deepEqual(report().observations[0].workGaps,{paths:coded.length,exact:coded.length})
  assert.equal(card().project,undefined)
  assert.deepEqual(headers.splice(0),[{},{},{}])
  await step(3,tag?304:active+other)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,[coded.at(-1)])
  assert.deepEqual(headers.splice(0),[tag?{'If-None-Match':tag}:{}])
  reset()
  assert.equal(reads-beforePaired,4)
  // One shared directory path lost two different codes. Its earlier
  // work expiry must survive reordering, failed decoding and repair,
  // then retire independently on the next conditional or full read.
  const multi=coded.concat([['707',Date.parse(time(3)),'7770002']])
  const multiStream=new Response(JSON.stringify([originalPaths,multi])).body.pipeThrough(new CompressionStream('gzip'))
  const multiBytes=(await new Response(multiStream).arrayBuffer()).byteLength
  const source=structuredClone(first)
  source.rows.at(-1)[1]='z'.repeat(pad-48+bytes-multiBytes)
  db.clear()
  db.set(k,{...a,missing:{items:[],mdGaps:structuredClone(multi)}})
  db.set(d,{...source,mdPaths:structuredClone(originalPaths)})
  await step(0,active+other)
  const {indexWarnings:shared,...plainShared}=db.get(d)
  assert.ok(shared instanceof Uint8Array)
  assert.ok(size(plainShared)+128+multiBytes>120000)
  assert.ok(size(plainShared)+128+shared.length<=120000)
  assert.ok(db.get(k).warningRecoverySha)
  assert.deepEqual(report().observations[0].workGaps,{paths:originalPaths.length,exact:multi.length})
  db.get(d).mdPaths.reverse()
  db.get(k).missing.mdGaps.reverse()
  try{
   globalThis.DecompressionStream=class {constructor(){throw Error('offline')}}
   await step(1,active+other)
   assert.equal(report().observations[0].warningRecoveryPending,true)
   assert.equal(report().observations[0].validatorBound,false)
   assert.equal(db.get(k).checked,time(0))
  }finally{globalThis.DecompressionStream=codec}
  await step(2,active+other)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(db.get(k).missing.mdGaps,multi)
  assert.equal(card().project,undefined)
  assert.deepEqual(headers.splice(0),[{},{},{}])
  await step(3,tag?304:active+other)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,[coded.at(-1)])
  assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:1})
  assert.deepEqual(headers.splice(0),[tag?{'If-None-Match':tag}:{}])
  assert.equal(reads-beforePaired,8)
  reset()
  // A legacy warning can outlive every exact code on the same path.
  // Restore it without guessing a code, even after a failed decoder
  // and an interrupted atomic write. Only the repaired pair may use 304.
  const mixed=[...coded.slice(0,-1),...paths,['707',Date.parse(time(3)),'7770002']]
  const mixedStream=new Response(JSON.stringify([originalPaths,mixed])).body.pipeThrough(new CompressionStream('gzip'))
  const mixedBytes=(await new Response(mixedStream).arrayBuffer()).byteLength
  const oldMixed=structuredClone(first)
  oldMixed.rows.at(-1)[1]='z'.repeat(pad-48+bytes-mixedBytes)
  db.clear()
  db.set(k,{...a,missing:{items:[],mdGaps:structuredClone(mixed)}})
  db.set(d,{...oldMixed,mdPaths:structuredClone(originalPaths)})
  await step(0,active+other)
  const {indexWarnings:mixedCopy,...plainMixed}=db.get(d)
  assert.ok(mixedCopy instanceof Uint8Array)
  assert.ok(size(plainMixed)+128+mixedBytes>120000)
  assert.ok(size(plainMixed)+128+mixedCopy.length<=120000)
  assert.ok(db.get(k).warningRecoverySha)
  assert.deepEqual(report().observations[0].workGaps,{paths:originalPaths.length,exact:coded.length})
  db.get(k).missing.mdGaps.at(-2).push('7770001')
  delete db.get(d).mdPaths
  try{
   globalThis.DecompressionStream=class {constructor(){throw Error('offline')}}
   await step(1,active+other)
   assert.equal(report().observations[0].warningRecoveryPending,true)
   assert.equal(report().observations[0].validatorBound,false)
   assert.equal(db.get(k).checked,time(0))
  }finally{globalThis.DecompressionStream=codec}
  const interruptedPair=structuredClone(db)
  interrupted=true
  try{
   await assert.rejects(step(2,active+other),e=>e.errors?.[0]?.message==='interrupted pair')
   assert.deepEqual(db,interruptedPair)
  }finally{interrupted=false}
  await step(2,active+other)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(db.get(k).missing.mdGaps,mixed)
  assert.deepEqual(headers.splice(0),[{},{},{},{}])
  await step(3,tag?304:active+other)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,paths)
  assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:0})
  assert.equal(card().project,undefined)
  assert.equal(card().indexHistoryGap,true)
  assert.equal(cards().find(r=>r.project).status,'Passed')
  await step(4,tag?304:active+other)
  assert.equal(db.get(d).mdPaths,undefined)
  assert.equal(db.get(k).missing.mdGaps,undefined)
  assert.deepEqual(headers.splice(0),Array(2).fill(tag?{'If-None-Match':tag}:{}))
  assert.equal(reads-beforePaired,14)
  extraReads+=6
  reset()
  // A shared path loses just its legacy entry. Other path-only gaps
  // survive alongside grouped codes. Interrupt both the transition
  // and a later repair, once for each missing original scope.
  const {gunzipSync}=await import('node:zlib')
  const split=multi.map((row,i)=>[0,1,18].includes(i)?row.slice(0,2):row.slice())
  const combined=structuredClone(split)
  combined.splice(-2,0,['707',Date.parse(time(1))])
  const both=new Response(JSON.stringify([originalPaths,combined])).body.pipeThrough(new CompressionStream('gzip'))
  const bothBytes=(await new Response(both).arrayBuffer()).byteLength
  const initial=structuredClone(first)
  initial.rows.at(-1)[1]='z'.repeat(pad-48+bytes-bothBytes)
  db.clear()
  db.set(k,{...a,missing:{items:[],mdGaps:structuredClone(combined)}})
  db.set(d,{...initial,mdPaths:structuredClone(originalPaths)})
  const kind=()=>JSON.parse(gunzipSync(db.get(d).indexWarnings).toString())[0]
  const stop=async(n,response=active+other)=>{
   const before=structuredClone(db)
   interrupted=true
   try{await assert.rejects(step(n,response),e=>e.errors?.[0]?.message==='interrupted pair')}
   finally{interrupted=false}
   assert.deepEqual(db,before)
  }
  const startSplit=reads
  await step(0,active+other)
  assert.equal(kind(),'mixed-codes-v1')
  delete db.get(d).mdPaths
  await stop(1)
  await step(1,active+other)
  assert.equal(kind(),'split-codes-v1')
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(db.get(k).missing.mdGaps,split)
  assert.ok(db.get(k).warningRecoverySha)
  db.get(k).missing.mdGaps[18].push('7770001')
  await stop(2)
  await step(2,active+other)
  assert.deepEqual(db.get(k).missing.mdGaps,split)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.equal(kind(),'split-codes-v1')
  assert.equal(card().project,undefined)
  assert.equal(cards().find(r=>r.project).status,'Passed')
  assert.deepEqual(headers.splice(0),[{},{},{},{},{}])
  await step(3,tag?304:active+other)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,[coded.at(-1)])
  assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:1})
  await step(4,tag?304:active+other)
  assert.equal(db.get(d).mdPaths,undefined)
  assert.equal(db.get(k).missing.mdGaps,undefined)
  assert.deepEqual(headers.splice(0),Array(2).fill(tag?{'If-None-Match':tag}:{}))
  assert.equal(reads-startSplit,7)
  extraReads+=7
  reset()
  // The last sibling expires while nearly every path still needs
  // its own warning. Repair each scope across a separate interruption.
  const distinct=coded.map((r,i)=>i===0||i===coded.length-1?r.slice(0,2):r.slice())
  const siblings=structuredClone(distinct)
  siblings.splice(1,0,[distinct[1][0],Date.parse(time(1)),'0000001'])
  const distinctStream=new Response(JSON.stringify([originalPaths,distinct])).body.pipeThrough(new CompressionStream('gzip'))
  const required=(await new Response(distinctStream).arrayBuffer()).byteLength
  const constrained=structuredClone(first)
  constrained.rows.at(-1)[1]='z'.repeat(pad-48+bytes-required)
  db.clear()
  db.set(k,{...a,missing:{items:[],mdGaps:siblings}})
  db.set(d,{...constrained,mdPaths:structuredClone(originalPaths)})
  const startDistinct=reads
  await step(0,active+other)
  assert.equal(kind(),'split-codes-v1')
  delete db.get(d).mdPaths
  await stop(1)
  await step(1,active+other)
  assert.equal(kind(),'distinct-codes-v1')
  const {indexWarnings:distinctCopy,...savedDirectory}=db.get(d)
  assert.ok(size(savedDirectory)+128+required>120000)
  assert.ok(size(savedDirectory)+128+distinctCopy.length<=120000)
  assert.ok(size(db.get(k))<=115000)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(db.get(k).missing.mdGaps,distinct)
  db.get(k).missing.mdGaps.at(-1).push('7770001')
  await stop(2)
  await step(2,active+other)
  assert.equal(kind(),'distinct-codes-v1')
  assert.deepEqual(db.get(k).missing.mdGaps,distinct)
  assert.deepEqual(report().observations[0].workGaps,{paths:distinct.length,exact:distinct.length-2})
  assert.deepEqual(headers.splice(0),[{},{},{},{},{}])
  await step(3,tag?304:active+other)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,paths)
  assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:0})
  assert.equal(card().project,undefined)
  assert.equal(card().indexHistoryGap,true)
  await step(4,tag?304:active+other)
  assert.equal(db.get(d).mdPaths,undefined)
  assert.equal(db.get(k).missing.mdGaps,undefined)
  assert.deepEqual(headers.splice(0),Array(2).fill(tag?{'If-None-Match':tag}:{}))
  assert.equal(reads-startDistinct,7)
  extraReads+=7
  reset()
  // Lost gzip support must not discard an already sealed, unchanged
  // copy. A later interruption may need that copy to repair both lists.
  const regrouped=distinct.concat([['707',Date.parse(time(2)),'7770002']])
  // When only expiring work codes free space, the seal must move
  // back to the board without transferring those codes to the index.
  if(tag)for(const length of [12,9]){
   const start=reads
   const shrinking=regrouped.concat(Array.from({length},(_,i)=>['707',Date.parse(time(1)),String(7000100+i)]))
   const setup=async (n,padding)=>{
    db.clear()
    db.set(k,{...a,missing:{items:[],mdGaps:structuredClone(shrinking)},
     changes:[{at:time(-1),added:[],revised:['x'.repeat(n)],removed:[]}]})
    const dir=structuredClone(constrained)
    dir.rows.at(-1)[1]+='z'.repeat(padding)
    db.set(d,{...dir,mdPaths:structuredClone(originalPaths)})
    await step(0,active+other)
    assert.equal(db.get(k).failure,undefined)
    assert.equal(kind(),'mixed-codes-v1')
   }
   await setup(0,0)
   const {warningRecoverySha:seal,...lean}=db.get(k)
   assert.ok(seal)
   const pressure=115000-size(lean)-10
   await setup(pressure,0)
   const used=()=>{
    const {indexWarnings,...rest}=db.get(d)
    return size(rest)+indexWarnings.length+128
   }
   assert.ok(db.get(d).warningRecoverySha)
   await setup(pressure,120000-used())
   assert.equal(used(),120000)
   assert.equal(db.get(k).warningRecoverySha,undefined)
   assert.ok(db.get(d).warningRecoverySha)
   assert.ok(db.get(k).indexPairSha256)
   const old=structuredClone(db)
   interrupted=true
   try{await assert.rejects(step(1,304),e=>e.errors?.[0]?.message==='interrupted pair')}
   finally{interrupted=false}
   assert.deepEqual(db,old)
   await step(1,304)
   assert.ok(used()<=120000)
   assert.ok(size(db.get(k))<=115000)
   assert.equal(db.get(d).warningRecoverySha,undefined)
   assert.ok(db.get(k).warningRecoverySha)
   assert.ok(db.get(k).indexPairSha256)
   assert.deepEqual(db.get(k).missing.mdGaps,regrouped)
   assert.deepEqual(db.get(d).mdPaths,originalPaths)
   if(length===9){
    // A smaller contraction leaves room for the seal on the board
    // for only one cycle. An absence grows both histories, moving
    // the seal back. Repair during a pause must retire the validator.
    await step(2,active)
    assert.equal(db.get(k).failure,undefined)
    assert.equal(db.get(k).missing.items.length,1)
    assert.equal(db.get(d).rows.filter(r=>r[6]).length,2)
    assert.ok(used()<=120000&&size(db.get(k))<=115000)
    assert.ok(db.get(k).indexPairSha256)
    assert.equal(db.get(k).warningRecoverySha,undefined)
    assert.ok(db.get(d).warningRecoverySha)
    assert.deepEqual(db.get(k).missing.mdGaps,distinct)
    assert.deepEqual(db.get(d).mdPaths,originalPaths)
    delete db.get(d).mdPaths
    db.get(k).missing.mdGaps.at(-1).push('7770001')
    db.set('pause:www.governmentcontracts.us',{retryAt:time(4),manualHold:false})
    await stop(3)
    await step(3,null)
    assert.equal(db.get(k).failure,'host cooldown')
    assert.equal(db.get(k).attempted,time(2))
    assert.equal(db.get(k).etag,undefined)
    assert.equal(db.get(k).indexPairSha256,undefined)
    assert.deepEqual(db.get(k).missing.mdGaps,distinct)
    assert.deepEqual(db.get(d).mdPaths,originalPaths)
    assert.equal(card().indexHistoryGap,true)
    assert.equal(card().project,undefined)
    assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:0})
    await step(4,active+other)
    assert.equal(db.get(k).missing.mdGaps,undefined)
    assert.equal(db.get(d).mdPaths,undefined)
    assert.equal(db.get(d).indexWarnings,undefined)
    assert.equal(db.get(k).failure,undefined)
    assert.deepEqual(headers.splice(0),[{},{},{},...Array(3).fill({'If-None-Match':tag}),{}])
    assert.equal(reads-start,9)
    extraReads+=9
    continue
   }
   delete db.get(d).mdPaths
   db.get(k).missing.mdGaps.at(-1)[2]='7770001'
   await stop(2)
   await step(2,active+other)
   assert.deepEqual(db.get(d).mdPaths,originalPaths)
   assert.deepEqual(db.get(k).missing.mdGaps,distinct)
   assert.equal(card().indexHistoryGap,true)
   assert.equal(card().project,undefined)
   assert.equal(reads-start,7)
   assert.deepEqual(headers.splice(0),[{},{},{},...Array(2).fill({'If-None-Match':tag}),{},{}])
   extraReads+=7
  }
  db.clear()
  db.set(k,{...a,missing:{items:[],mdGaps:structuredClone(regrouped)}})
  db.set(d,{...constrained,mdPaths:structuredClone(originalPaths)})
  const startRegroup=reads
  await step(0,active+other)
  assert.equal(kind(),'mixed-codes-v1')
  const savedMixed=structuredClone(db)
  const encoder=globalThis.CompressionStream
  const offline=class {constructor(){throw Error('codec unavailable')}}
  try{
   globalThis.CompressionStream=globalThis.DecompressionStream=offline
   await step(1,tag?304:active+other)
   const {indexWarnings:backup,...directory}=db.get(d)
   assert.ok(backup instanceof Uint8Array)
   assert.deepEqual(backup,savedMixed.get(d).indexWarnings)
   assert.ok(size(directory)+128+backup.length<=120000)
   assert.equal(db.get(k).checked,time(1))
   assert.notEqual(db.get(k).warningSha256,savedMixed.get(k).warningSha256)
   assert.ok(db.get(k).warningRecoverySha)
   assert.notDeepEqual(db.get(k).warningRecoverySha,savedMixed.get(k).warningRecoverySha)
   db.get(k).missing.mdGaps.at(-1)[2]='7770001'
   delete db.get(d).mdPaths
   await stop(2)
   await step(2,active+other)
   assert.equal(report().observations[0].warningRecoveryPending,true)
   assert.equal(db.get(k).checked,time(1))
   assert.equal(db.get(k).etag,undefined)
   assert.equal(db.get(k).missing.mdGaps,undefined)
   assert.equal(db.get(d).mdPaths,undefined)
  }finally{
   globalThis.CompressionStream=encoder
   globalThis.DecompressionStream=codec
  }
  await stop(3)
  await step(3,active+other)
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,paths)
  assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:0})
  assert.equal(card().project,undefined)
  assert.equal(card().indexHistoryGap,true)
  assert.deepEqual(headers.splice(0),[{},tag?{'If-None-Match':tag}:{},{},{},{},{}])
  assert.equal(reads-startRegroup,6)
  extraReads+=6
  // A crossed timestamp, bad seal, substituted bytes or independently
  // expired code disqualifies the copy, even with intact originals.
  for(const damage of ['stamp','seal','bytes','expiry','tight','overflow']){
   db.clear()
   for(const pair of structuredClone(savedMixed))db.set(...pair)
   if(damage==='stamp')db.get(d).checked=time(-1)
   if(damage==='seal')db.get(k).warningRecoverySha[2]='0'.repeat(64)
   if(damage==='bytes')db.get(d).indexWarnings[0]^=1
   if(damage==='tight'||damage==='overflow'){
    const {indexWarnings,...rest}=db.get(d)
    db.get(d).rows.at(-1)[1]+='z'.repeat(120000-128-size(rest)-indexWarnings.length+Number(damage==='overflow'))
   }
   try{
    globalThis.CompressionStream=offline
    await step(damage==='expiry'?2:1,active+other)
   }finally{globalThis.CompressionStream=encoder}
   assert.equal(db.get(k).failure,undefined)
   if(damage==='tight'){
    const {indexWarnings,...rest}=db.get(d)
    assert.deepEqual(indexWarnings,savedMixed.get(d).indexWarnings)
    assert.equal(size(rest)+128+indexWarnings.length,120000)
   }else{
    assert.equal(db.get(d).indexWarnings,undefined)
    assert.equal(db.get(k).warningSha256,undefined)
   }
   assert.deepEqual(db.get(d).mdPaths,originalPaths)
   assert.deepEqual(db.get(k).missing.mdGaps,damage==='expiry'?distinct:regrouped)
   assert.deepEqual(headers.splice(0),[tag&&damage==='expiry'?{'If-None-Match':tag}:{}])
   extraReads++
  }
  reset()
  // A damaged reserve supplies no missing path or code.
  db.get(d).indexWarnings[0]^=1
  delete db.get(d).mdPaths
  delete db.get(k).missing.mdGaps
  await step(1,null)
  assert.equal(db.get(d).mdPaths,undefined)
  assert.equal(db.get(k).missing.mdGaps,undefined)
  db.clear()
  for(const pair of compressed)db.set(...pair)
  delete db.get(d).mdPaths
  db.get(k).missing.mdGaps.at(-1)[2]='7770001'
  db.set('pause:www.governmentcontracts.us',{retryAt:time(2),manualHold:false})
  await step(1,null)
  assert.equal(db.get(k).failure,'host cooldown')
  assert.equal(db.get(k).attempted,time(0))
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.deepEqual(db.get(k).missing.mdGaps,originalGaps)
  assert.equal(card().indexHistoryGap,true)
  assert.equal(card().project,undefined)
  delete db.get(k).missing.mdGaps
  await step(2,active)
  assert.deepEqual(db.get(k).missing.mdGaps,originalGaps)
  assert.deepEqual(db.get(d).mdPaths,originalPaths)
  assert.equal(db.get(d).rows.filter(r=>r[6]).length,1)
  await step(3,active)
  assert.deepEqual(db.get(d).indexWarnings,[paths,gaps])
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(k).missing.mdGaps,gaps)
  assert.equal(card().project,undefined)
  assert.equal(card().indexHistoryGap,true)
  assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:1})
  assert.deepEqual(headers.splice(0),[{},{},tag?{'If-None-Match':tag}:{}])
  assert.equal(reads,23+extraReads)
  // A missing directory warning cannot be recovered from a work
  // code when there was no room for a reserve. Test both directions.
  // Even a packed copy cannot displace the two original scopes.
  db.clear()
  const full=Array.from({length:5050},(_,i)=>[String(i+1000),Date.parse(time(2))])
  db.set(k,{...a,missing:{items:[],mdGaps:gaps}})
  db.set(d,{...register(a.items,null,a.checked),mdPaths:full.concat(paths)})
  await step(0,active+other)
  assert.equal(db.get(k).failure,undefined)
  assert.equal(db.get(k).warningSha256,undefined)
  assert.equal(db.get(d).indexWarnings,undefined)
  assert.deepEqual(db.get(k).missing.mdGaps,gaps)
  assert.deepEqual(db.get(d).mdPaths,full.concat(paths))
  const noCopy=structuredClone(db)
  delete db.get(d).mdPaths
  await step(2,active+other)
  assert.deepEqual(db.get(k).missing.mdGaps,gaps)
  assert.equal(db.get(d).mdPaths,undefined)
  assert.deepEqual(db.get(d).indexWarnings,[[],gaps])
  assert.equal(card().indexHistoryGap,undefined)
  assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:1})
  db.clear()
  for(const pair of noCopy)db.set(...pair)
  // Losing a work code without a reserve cannot turn a directory
  // warning into a work identity. Save only the surviving scope.
  delete db.get(k).missing.mdGaps
  await step(2,active)
  assert.deepEqual(db.get(d).indexWarnings,[paths,[]])
  assert.equal(db.get(k).missing.mdGaps,undefined)
  assert.equal(card().indexHistoryGap,true)
  assert.equal(card().project,undefined)
  assert.deepEqual(report().observations[0].workGaps,{paths:0,exact:0})
  assert.deepEqual(headers.splice(0),[{},{},{}])
  assert.equal(reads,26+extraReads)
  // An elapsed lot drops out behind a full backlog just as a different
  // code on the same path expires. Neither original can spare a seal.
  const startLoss=reads
  const pressurePaths=full.concat(Array.from({length:141},(_,i)=>[String(6050+i),Date.parse(time(2))]),paths)
  const filler={...a.items[1],id:'other',buyer:'Other',state:'VA',href:'https://example.org/x',
   label:'',due:'2027-02-01',missingSince:time(-1)}
  filler.label='x'.repeat(95998-size(filler))
  const lost=page(row('7770004',4,'18','12/25/2026'),time(-1)).items[0]
  const newGap=[['707',Date.parse('2027-01-25T05:00Z'),'7770004']]
  const setupLoss=async padding=>{
   db.clear()
   db.set(k,{...a,items:[...a.items,lost],missing:{items:[filler],mdGaps:[['707',Date.parse(time(0)),'7770002']]},
    changes:[{at:time(-1),added:[],revised:['x'.repeat(padding)],removed:[]}]})
   db.set(d,{...register(a.items,null,a.checked),mdPaths:pressurePaths})
   await step(0,active+other)
   assert.equal(db.get(k).failure,undefined)
   assert.deepEqual(db.get(k).missing.mdGaps,newGap)
   assert.deepEqual(db.get(d).mdPaths,pressurePaths)
   assert.equal(db.get(d).indexWarnings,undefined)
  }
  await setupLoss(0)
  await setupLoss(114920-size(db.get(k)))
  assert.ok(size(db.get(k))>114780&&size(db.get(k))<=115000)
  assert.ok(size(db.get(d))>119780&&size(db.get(d))<=120000)
  const noReserve=structuredClone(db)
  for(const missing of [k,d]){
   db.clear()
   for(const pair of structuredClone(noReserve))db.set(...pair)
   if(missing===k)delete db.get(k).missing.mdGaps
   else delete db.get(d).mdPaths
   db.set('pause:www.governmentcontracts.us',{retryAt:time(2),manualHold:false})
   await stop(1)
   await step(1,null)
   assert.equal(db.get(k).failure,'host cooldown')
   assert.equal(db.get(k).attempted,time(0))
   assert.deepEqual(db.get(k).missing.mdGaps,missing===k?undefined:newGap)
   assert.deepEqual(db.get(d).mdPaths,missing===d?undefined:pressurePaths)
   await step(2,active+other)
   assert.equal(db.get(k).failure,undefined)
   assert.deepEqual(db.get(k).missing.mdGaps,missing===k?undefined:newGap)
   assert.deepEqual(db.get(d).mdPaths,missing===d?undefined:paths)
   assert.deepEqual(report().observations[0].workGaps,missing===k?{paths:0,exact:0}:{paths:1,exact:1})
  }
  assert.deepEqual(headers.splice(0),[{},{},{},{}])
  assert.equal(reads-startLoss,8)
  // With room on the board, the path contraction on the next
  // revalidation can restore both scopes. An interrupted pair must
  // leave the entire original capture intact for the second attempt.
  await setupLoss(0)
  const response=tag?304:active+other
  await stop(2,response)
  await step(2,response)
  assert.equal(db.get(k).checked,time(2))
  assert.deepEqual(db.get(d).mdPaths,paths)
  assert.deepEqual(db.get(d).indexWarnings,[paths,newGap])
  assert.deepEqual(db.get(k).missing.mdGaps,newGap)
  const renewed=structuredClone(db)
  for(const missing of [k,d]){
   db.clear()
   for(const pair of structuredClone(renewed))db.set(...pair)
   if(missing===k)delete db.get(k).missing.mdGaps
   else delete db.get(d).mdPaths
   await stop(3)
   await step(3,active+other)
   assert.equal(db.get(k).checked,time(3))
   assert.deepEqual(db.get(k).missing.mdGaps,newGap)
   assert.deepEqual(db.get(d).mdPaths,paths)
   assert.deepEqual(db.get(d).indexWarnings,[paths,newGap])
   assert.equal(card().indexHistoryGap,true)
   assert.equal(card().project,undefined)
   assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:1})
  }
  const conditional=tag?{'If-None-Match':tag}:{}
  assert.deepEqual(headers.splice(0),[{},conditional,conditional,{},{},{},{}])
  assert.equal(reads-startLoss,15)
  // The next full response introduces a second lot. It then falls
  // out behind the backlog as the first directory scope expires.
  // Subsequent revalidation must keep both independent code losses.
  db.clear()
  for(const pair of structuredClone(renewed))db.set(...pair)
  const extra=row('7770005',5,'20','12/28/2026')
  await step(3,active+other+extra)
  assert.equal(db.get(k).items.length,3)
  await stop(4)
  await step(4,active+other)
  const two=[...newGap,['707',Date.parse('2027-01-28T05:00Z'),'7770005']]
  assert.deepEqual(db.get(k).missing.mdGaps,two)
  assert.equal(db.get(d).mdPaths,undefined)
  assert.deepEqual(db.get(d).indexWarnings,[[],two])
  await stop(5,response)
  await step(5,response)
  assert.equal(db.get(k).checked,time(5))
  assert.deepEqual(db.get(d).indexWarnings,[[],two])
  assert.deepEqual(headers.splice(0),[{},conditional,conditional,conditional,conditional])
  delete db.get(k).missing.mdGaps
  db.set('pause:www.governmentcontracts.us',{retryAt:time(7),manualHold:false})
  await stop(6,null)
  await step(6,null)
  assert.equal(db.get(k).failure,'host cooldown')
  assert.equal(db.get(k).checked,time(5))
  assert.deepEqual(db.get(k).missing.mdGaps,two)
  assert.equal(db.get(d).mdPaths,undefined)
  assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:2})
  await step(7,active+other)
  assert.deepEqual(db.get(d).indexWarnings,[[],two])
  assert.equal(db.get(d).mdPaths,undefined)
  assert.deepEqual(headers.splice(0),[{}])
  assert.equal(reads-startLoss,23)
  // A new date for the second omitted code does not prove continuity
  // with the old lot, nor does it inherit the passed sibling's review.
  const beforeReturn=structuredClone(db)
  const returned=active+other+row('7770005',5,'30','02/11/2027')
  await stop(8,returned)
  await step(8,returned)
  const verifyReturn=expected=>{
   assert.deepEqual(db.get(k).missing?.mdGaps,expected)
   assert.equal(db.get(d).mdPaths,undefined)
   const fresh=cards().find(r=>r.id==='7770005'&&!r.removed)
   assert.deepEqual([fresh.due,fresh.project,fresh.indexHistoryGap],['2027-02-11',undefined,undefined])
   assert.equal(cards().filter(r=>r.status==='Passed').length,1)
  }
  verifyReturn(two)
  const priorSeal=db.get(k).indexPairSha256
  assert.equal(!!priorSeal,!!tag)
  await step(9,tag?304:returned)
  verifyReturn(two)
  if(tag)assert.notEqual(db.get(k).indexPairSha256,priorSeal)
  assert.deepEqual(headers.splice(0),[conditional,conditional,conditional])
  for(const [n,remaining] of [[84,two],[85,two.slice(1)],[93,two.slice(1)],[94,undefined]]){
   await stop(n,returned)
   await step(n,returned)
   verifyReturn(remaining)
  }
  headers.splice(0)
  // An independent directory omission on 708 can outlive one
  // work loss on 707 but expire before the other. Start from an
  // unsealed paired capture so a stale ETag cannot renew either.
  db.clear()
  for(const pair of structuredClone(beforeReturn))db.set(...pair)
  const omitted=[['708',Date.parse(time(89))]]
  db.get(d).mdPaths=omitted
  delete db.get(d).indexWarnings
  for(const key of ['indexPairSha256','warningSha256','warningRecoverySha'])delete db.get(k)[key]
  let beforeExpiry
  for(const [n,remaining] of [[8,two],[85,two.slice(1)],[88,two.slice(1)],[89,two.slice(1)],[94,undefined]]){
   const response=n===89&&tag?304:returned
   await stop(n,response)
   await step(n,response)
   if(n===88)beforeExpiry=structuredClone(db)
   assert.deepEqual(headers.splice(0),Array(2).fill(n===89?conditional:{}))
   assert.equal(db.get(k).checked,time(n))
   assert.deepEqual(db.get(k).missing?.mdGaps,remaining)
   assert.deepEqual(db.get(d).mdPaths,n<89?omitted:undefined)
   const live=cards().filter(r=>!r.removed)
   const sibling=live.find(r=>r.id==='7770003')
   assert.equal(sibling.indexHistoryGap,n<89?true:undefined)
   assert.equal(live.filter(r=>r.status==='Passed').length,1)
   const fresh=live.find(r=>r.id==='7770005')
   assert.deepEqual([fresh.due,fresh.project,fresh.indexHistoryGap],['2027-02-11',undefined,undefined])
  }
  // Lose either original just before the directory path expires.
  // A failed read cannot extend that path, erase the unrelated code
  // or renew the validator. A later full response must stand alone.
  for(const missing of ['work','directory']){
   db.clear()
   for(const pair of structuredClone(beforeExpiry))db.set(...pair)
   if(missing==='work')delete db.get(k).missing.mdGaps
   else delete db.get(d).mdPaths
   await stop(89,null)
   await step(89,null)
   assert.equal(db.get(k).failure,'HTTP 503')
   assert.equal(db.get(k).checked,time(88))
   assert.deepEqual(db.get(k).missing.mdGaps,two.slice(1))
   // Keep the sealed bytes on failure, without extending their effect.
   assert.deepEqual(db.get(d).mdPaths,omitted)
   assert.equal(cards().find(r=>r.id==='7770003'&&!r.removed).indexHistoryGap,undefined)
   assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:1})
   assert.deepEqual(headers.splice(0),[{},{}])
   const firstFailure=structuredClone(db)
   // The other original disappears before a second failed read.
   // A host hold spans the work expiry, with no issuer call or
   // conditional reuse until a full paired save has succeeded.
   if(missing==='work')delete db.get(d).mdPaths
   else delete db.get(k).missing.mdGaps
   await stop(90,null)
   await step(90,null)
   assert.deepEqual(headers.splice(0),[{},{}])
   assert.equal(db.get(k).failure,'HTTP 503')
   assert.equal(db.get(k).checked,time(88))
   assert.deepEqual(db.get(k).missing.mdGaps,two.slice(1))
   assert.deepEqual(db.get(d).mdPaths,omitted)
   db.set('pause:www.governmentcontracts.us',{retryAt:time(95),manualHold:false})
   for(const n of [93,94]){
    if(n===93)await stop(n,null)
    const held=structuredClone(db)
    await step(n,null)
    if(n===94)assert.deepEqual(db,held)
    assert.equal(db.get(k).failure,'host cooldown')
    assert.equal(db.get(k).checked,time(88))
    const expires=two[1][1]
    const gapsAt=ms=>combine([{...b,...db.get(k)}],ms,true)[0].observations[0].workGaps
    assert.deepEqual(gapsAt(expires-1),{paths:1,exact:1})
    assert.deepEqual(gapsAt(expires),{paths:0,exact:0})
    const metric=report().observations[0]
    assert.equal(metric.validatorBound,false)
    assert.deepEqual(metric.workGaps,n===93?{paths:1,exact:1}:{paths:0,exact:0})
    assert.equal(cards().find(r=>r.id==='7770003'&&!r.removed).indexHistoryGap,undefined)
    assert.deepEqual(headers,[])
   }
   // A 304 after the pause has no binding. Even a successful
   // recovery that fails to commit cannot grant the next request
   // conditional headers or erase the independent warning originals.
   const heldPair=structuredClone(db)
   await stop(95,304)
   await step(95,304)
   assert.deepEqual(headers.splice(0),[{},{}])
   assert.ok(db.get(k).failure)
   assert.equal(db.get(k).checked,time(88))
   assert.deepEqual(db.get(d).mdPaths,omitted)
   assert.deepEqual(db.get(k).missing.mdGaps,two.slice(1))
   assert.deepEqual(report().observations[0].workGaps,{paths:0,exact:0})
   const eligible=()=>Math.ceil((Date.parse(db.get(k).retryAt)-origin)/(8*3600000))
   const retry=eligible()
   assert.ok(retry>96)
   const cooling=structuredClone(db)
   await step(retry-1,returned)
   assert.deepEqual(db,cooling)
   assert.deepEqual(headers,[])
   await stop(retry,returned)
   await step(retry,304)
   assert.deepEqual(headers.splice(0),[{},{}])
   assert.equal(db.get(k).checked,time(88))
   assert.equal(report().observations[0].validatorBound,false)
   const full=eligible()
   await step(full,returned)
   assert.deepEqual(headers.splice(0),[{}])
   verifyReturn(undefined)
   assert.equal(report().observations[0].validatorBound,!!tag)
   await step(full+1,tag?304:returned)
   assert.deepEqual(headers.splice(0),[conditional])
   assert.equal(db.get(k).checked,time(full+1))
   verifyReturn(undefined)
   db.clear()
   for(const pair of heldPair)db.set(...pair)
   await stop(95,returned)
   await step(95,returned)
   assert.deepEqual(headers.splice(0),[{},{}])
   verifyReturn(undefined)
   assert.equal(report().observations[0].validatorBound,!!tag)
   await step(96,tag?304:returned)
   assert.deepEqual(headers.splice(0),[conditional])
   assert.equal(db.get(k).checked,time(96))
   verifyReturn(undefined)
   db.clear()
   for(const pair of firstFailure)db.set(...pair)
   for(const n of [93,94]){
    await stop(n,returned)
    await step(n,returned)
    assert.deepEqual(headers.splice(0),Array(2).fill(n===94?conditional:{}))
    assert.equal(db.get(k).checked,time(n))
    verifyReturn(n===93?two.slice(1):undefined)
   }
  }
  if(tag){
   // A full repair introduces a different validator and enough new
   // rows to evict an unrelated directory lot on the sibling path.
   // Aborted writes must not lend either the new gap or the ETag.
   db.clear()
   for(const pair of structuredClone(beforeReturn))db.set(...pair)
   const history=db.get(d)
   const priorLot=register(page(row('7770006',6,'20','01/14/2027',708)).items,null,time(7)).rows[0]
   const pad=['filler','','Other','2027-02-01','https://example.org/filler',0,'','','']
   history.rows.push(pad,priorLot)
   pad[1]='x'.repeat(114996-size(history.rows))
   assert.equal(history.mdPaths,undefined)
   await step(8,304)
   assert.deepEqual(headers.splice(0),[{}])
   assert.ok(db.get(k).failure)
   assert.equal(report().observations[0].validatorBound,false)
   const retry=Math.ceil((Date.parse(db.get(k).retryAt)-origin)/(8*3600000))
   assert.ok(retry>8&&retry<84)
   tag='"aborted"'
   await stop(retry,returned)
   assert.deepEqual(db.get(k).missing.mdGaps,two)
   assert.equal(db.get(d).mdPaths,undefined)
   tag='"repaired"'
   await step(retry,returned)
   assert.deepEqual(headers.splice(0),[{},{}])
   const dropped=[['708',Date.parse('2027-02-14T05:00Z')]]
   const inspect=()=>{
    assert.deepEqual(db.get(d).mdPaths,dropped)
    assert.deepEqual(db.get(k).missing.mdGaps,two)
    assert.deepEqual(report().observations[0].workGaps,{paths:1,exact:2})
    assert.equal(cards().find(x=>x.id==='7770003'&&!x.removed).indexHistoryGap,true)
    assert.equal(cards().filter(x=>x.status==='Passed').length,1)
    assert.equal(report().observations[0].validatorBound,true)
   }
   inspect()
   await step(retry+1,304)
   assert.deepEqual(headers.splice(0),[{'If-None-Match':'"repaired"'}])
   assert.equal(db.get(k).checked,time(retry+1))
   inspect()
   // The next full listing no longer advertises any validator.
   // Evict a second lot at the same tick that the first work
   // warning expires. An interrupted write cannot age either scope.
   tag=null
   const prior=db.get(d)
   prior.rows=prior.rows.filter(r=>r[0]!=='filler')
   const newer=register(page(row('7770007',7,'20','01/18/2027',708)).items,null,time(84)).rows[0]
   const extra=[...pad]
   extra[0]='other'
   extra[1]=''
   prior.rows.push(extra,newer)
   extra[1]='y'.repeat(114996-size(prior.rows))
   const renewed=[['708',Date.parse('2027-02-18T05:00Z')]]
   await stop(85,returned)
   assert.deepEqual(db.get(d).mdPaths,dropped)
   assert.deepEqual(db.get(k).missing.mdGaps,two)
   await step(85,returned)
   assert.deepEqual(headers.splice(0),[{},{}])
   assert.equal(db.get(k).etag,undefined)
   assert.equal(report().observations[0].validatorBound,false)
   tag='"next"'
   for(const n of [85,86,87,94,95]){
    if(n!==85)await step(n,n===87||n===95?304:returned)
    assert.equal(db.get(k).checked,time(n))
    assert.deepEqual(db.get(k).missing?.mdGaps,n<94?two.slice(1):undefined)
    assert.deepEqual(db.get(d).mdPaths,renewed)
    assert.equal(cards().find(x=>x.id==='7770003'&&!x.removed).indexHistoryGap,true)
    assert.equal(cards().filter(x=>x.status==='Passed').length,1)
   }
   assert.deepEqual(headers.splice(0),[{},{"If-None-Match":tag},{},{"If-None-Match":tag}])
  }
  // Two path histories on the same page expire in opposite orders.
  // A failed conditional response retires the tag. The literal reserve
  // can repair each original independently on following full reads.
  if(tag){
   db.clear()
   tag='"index"'
   const bothPaths=[...paths,['708',Date.parse(time(7))]]
   const bothGaps=[['707',Date.parse(time(6)),'7770001'],...gaps]
   db.set(k,{...a,missing:{items:[],mdGaps:bothGaps}})
   db.set(d,{...register(a.items,null,a.checked),mdPaths:bothPaths})
   await step(0,active+other)
   tag='"unrelated"'
   await step(1,304)
   assert.deepEqual(headers.splice(0),[{},{"If-None-Match":'"index"'}])
   assert.equal(db.get(k).failure,'layout')
   assert.equal(db.get(k).etag,undefined)
   assert.equal(db.get(d).failed,true)
   db.get(d).mdPaths.shift()
   db.get(k).missing.mdGaps.pop()
   tag='"replacement"'
   await step(2,other)
   assert.deepEqual(db.get(d).mdPaths,bothPaths)
   assert.deepEqual(db.get(k).missing.mdGaps,bothGaps)
   assert.equal(db.get(k).etag,tag)
   // Reserve damage cannot replace the original paths or work codes.
   db.get(d).indexWarnings[1][0][2]='7770099'
   await step(3,304)
   assert.deepEqual(db.get(d).indexWarnings,[bothPaths,bothGaps])
   const condition={'If-None-Match':tag}
   tag=null
   await step(4,active+other)
   assert.deepEqual(headers.splice(0),[{},condition,condition])
   assert.equal(db.get(k).etag,undefined)
   assert.deepEqual(db.get(d).mdPaths,bothPaths.slice(1))
   assert.deepEqual(db.get(k).missing.mdGaps,bothGaps)
   assert.equal(card().indexHistoryGap,undefined)
   db.get(d).mdPaths=[]
   db.get(k).missing.mdGaps[0][2]='7770099'
   tag='"index"'
   await step(5,active+other)
   assert.deepEqual(db.get(d).mdPaths,bothPaths.slice(1))
   assert.deepEqual(db.get(k).missing.mdGaps,bothGaps.slice(0,1))
   await step(6,304)
   assert.equal(db.get(k).missing.mdGaps,undefined)
   assert.equal(cards().find(r=>r.platform&&r.id==='7770003').indexHistoryGap,true)
   await step(7,304)
   assert.equal(db.get(d).mdPaths,undefined)
   assert.equal(db.get(d).indexWarnings,undefined)
   assert.equal(report().observations[0].warningProofStored,false)
   assert.equal(cards().filter(r=>r.status==='Passed').length,1)
   assert.deepEqual(headers.splice(0),[{},...Array(2).fill({'If-None-Match':tag})])
  }
  reads=0
 }
})

test('the optional warning reserve rejects incomplete or oversized data without editing originals',async t=>{
 const {warningReserve,warningLists}=await import('../src/register.js')
 const {gzipSync}=await import('node:zlib')
 const lists=[[['707',1800000000000]],[['708',1800000000000,'7770003']]]
 const saved=structuredClone(lists)
 const reserve=await warningReserve(lists,{})
 assert.deepEqual(reserve,saved)
 reserve[0][0][0]='999'
 assert.deepEqual(lists,saved)
 const pack=s=>new Uint8Array(gzipSync(s))
 const ok=pack(JSON.stringify(lists))
 assert.deepEqual(await warningLists(ok),lists)
 assert.equal(await warningLists(ok.slice(0,-2)),undefined)
 assert.equal(await warningLists(pack(JSON.stringify(lists)+' '.repeat(235000))),undefined)
 assert.equal(await warningLists(new Uint8Array(120001)),undefined)
 assert.equal(await warningLists(pack(new Uint8Array([91,34,255,34,93]))),undefined)
 const prefix=Array(2).fill(lists[0][0])
 for(const malformed of [['prefix-v1',prefix,3,[]],['prefix-v1',prefix,'2',[]],
  ['prefix-v1',prefix,-2,[]],['prefix-v1',prefix,2,null],['prefix-v1',prefix,2,[],[]],
  ['prefix-v1',Array(5600).fill(lists[0][0]),5600,[]]])
  assert.equal(await warningLists(pack(JSON.stringify(malformed))),undefined)
 const decoded=await warningLists(pack(JSON.stringify(['prefix-v1',prefix,2,lists[1]])))
 decoded[0][0][0]='999'
 assert.deepEqual(decoded[1],prefix.concat(lists[1]))
 const large=[Array(4300).fill(lists[0][0]),lists[1]]
 const broken=function(){throw Error('no codec')}
 t.mock.method(globalThis,'CompressionStream',broken)
 t.mock.method(globalThis,'DecompressionStream',broken)
 assert.equal(await warningReserve(large,{rows:['x'.repeat(30000)]}),undefined)
 assert.equal(await warningLists(ok),undefined)
 assert.deepEqual(lists,saved)
})

test('parallel Maryland pages expire their own path and work warnings through staggered outages',async t=>{
 const {boardObject,dueAt}=await import('../src/network.js')
 const origin=Date.parse('2026-12-28T04:47:54.000Z')
 const time=n=>new Date(origin+n*8*3600000).toISOString()
 const due=slots.filter(s=>s.format==='gc'&&(s.every||8)===8&&dueAt(s,Math.floor(origin/3600000)))
 const pages=[due[0],due.find(s=>s.shard!==due[0].shard)]
 const first=page(active+other,time(-1))
 const tracker=[{...project('7770001',first.items[0].href),choice:'pass'}]
 const db=new Map(),tag='"same"',calls=[]
 const sets=pages.map((b,i)=>{
  const k='board:'+b.key,d='dir:'+b.key
  const until=n=>Date.parse(time(n))
  const paths=[['707',until(i?6:4)],['708',until(i?4:6)]]
  const gaps=[['707',until(i?5:7),'7770001'],['708',until(i?7:5),'7770003']]
  db.set(k,{...first,missing:{items:[],mdGaps:structuredClone(gaps)}})
  db.set(d,{...register(first.items,null,first.checked),mdPaths:structuredClone(paths)})
  return {b,k,d,paths,gaps}
 })
 let now,url,status
 t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async(u,{headers})=>{
  assert.equal(u,url)
  calls.push(headers['If-None-Match'])
  return new Response(status===200?active+other:null,{status,headers:{etag:tag}})
 })
 const step=async(n,i,code,conditional=false)=>{
  const {b,k,d,paths,gaps}=sets[i],peer=sets[1-i]
  const sibling=()=>[db.get(peer.k),db.get(peer.d)]
  const saved=structuredClone(sibling())
  now=Date.parse(time(n))
  url=b.url
  status=code
  let reads=0,writes=0
  const store={
   get:key=>{
    if(Array.isArray(key))return structuredClone(new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?{attempted:time(n)}:db.get(x)])))
    assert.equal(key,d)
    reads++
    return structuredClone(db.get(key))
   },
   put:batch=>{
    writes++
    for(const key of [k,d])db.set(key,structuredClone(batch[key]))
   }
  }
  await boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
  assert.deepEqual([reads,writes,calls.splice(0)],[1,1,[conditional?tag:undefined]])
  assert.deepEqual(sibling(),saved)
  const board=db.get(k),directory=db.get(d)
  assert.equal(board.failure,code===503?'HTTP 503':undefined)
  assert.deepEqual(directory.mdPaths??[],paths.filter(([,end])=>end>now))
  assert.deepEqual(board.missing.mdGaps??[],gaps.filter(([,end])=>end>now))
  assert.equal(!!board.warningSha256,n<7)
 }
 await step(0,0,200)
 await step(0,1,200)
 assert.notEqual(db.get(sets[0].k).warningSha256,db.get(sets[1].k).warningSha256)
 for(const [i,{k,d}] of sets.entries()){
  db.get(d).mdPaths.splice(i,1)
  db.get(k).missing.mdGaps.splice(1-i,1)
 }
 await step(1,0,503)
 await step(1,1,200)
 await step(2,1,503,true)
 await step(2,0,200)
 await step(3,0,304,true)
 await step(3,1,200)
 for(let n=4;n<=7;n++){
  for(const i of [1,0]){
   const full=n===5+i
   await step(n,i,full?200:304,!full)
  }
  const blocks=sets.map(({d})=>({...db.get(d),platform:'GovernmentContracts.us'}))
  const cards=prepare({blocks,tracker},new Date(now))
  assert.equal(cards.filter(r=>r.status==='Passed').length,1)
  assert.equal(cards.filter(r=>r.indexHistoryGap).length,n<6?2:0)
  assert.deepEqual(cards,prepare({blocks:blocks.toReversed(),tracker},new Date(now)))
 }
})

for(const packed of [false,true,'damaged','split','encoder','pathExpiry','gapExpiry','decoder','transient','retry'])test(
 packed==='retry'?'an interrupted second repair cannot borrow a resealed sibling validator across expiries':
 packed==='transient'?'decoder outage without a hold and independent HTTP failure restore each page before reuse':
 packed==='decoder'?'mixed originals survive repeated decoder failures, expiry and interrupted recovery on both pages':
 packed==='pathExpiry'?'only the unchanged sibling can reuse packed bytes when a path expires during encoder outage':
 packed==='gapExpiry'?'only the unchanged sibling can reuse packed bytes when a work gap expires during encoder outage':
 packed==='encoder'?
 'one interrupted encoder keeps both differently placed recovery seals through the next shared hold':packed==='split'?
 'opposite seal locations recover on shared cooldown after a 304 and a rejected pair':packed==='damaged'?
 'a corrupt reserve with intact originals stays independent of a sibling waiting for its decoder':packed?
 'pending compressed warnings stay local across a rejected repair and a sibling losing its ETag':
 'adjacent index pages recover independently after shared cooldown and a rejected paired write',async t=>{
 const {boardObject,dueAt}=await import('../src/network.js')
 const expired=packed==='pathExpiry'?0:packed==='gapExpiry'?1:-1
 const transient=packed==='transient'
 const retry=packed==='retry'
 const decoder=packed==='decoder'||transient||retry
 const split=packed==='split'||packed==='encoder'||expired>=0||decoder
 // Alternating issuer slots can move the last same-shard pair out
 // of a fixed hour. Exercise two real eight-hour pages on every step.
 const start=Date.parse('2026-12-28T00:47:54.000Z')
 const pairAt=hour=>{
  const due=slots.filter(s=>s.format==='gc'&&(s.every||8)===8&&dueAt(s,Math.floor(start/3600000)+hour))
  const first=due.find(b=>due.some(other=>other!==b&&other.shard===b.shard))
  return first?due.filter(b=>b.shard===first.shard).slice(0,2):[]
 }
 const hour=Array.from({length:8},(_,h)=>h).find(h=>pairAt(h).length===2)
 assert.notEqual(hour,undefined,'Expected two eight-hour index pages sharing a shard')
 const pages=pairAt(hour)
 const origin=start+hour*3600000
 const time=n=>new Date(origin+n*8*3600000).toISOString()
 assert.equal(pages.length,2)
 const host='pause:www.governmentcontracts.us',tag='"shared"',db=new Map(),calls=[]
 const boards=pages.map(b=>'board:'+b.key),dirs=pages.map(b=>'dir:'+b.key)
 const pair=i=>[db.get(boards[i]),db.get(dirs[i])]
 const until=n=>Date.parse(time(n))
 const expected=pages.map((b,i)=>{
  const first=page(active+other,time(split?-3:-1))
  const many=packed?Array.from({length:2900},(_,j)=>[String(1000+j),until(retry?6:3)]):[]
  const paths=many.concat([['707',until(4+i)]]),gaps=many.concat([['708',until(5-i),'7770003']])
  if(i===expired)(i?gaps:paths).push(['709',until(0)])
  if(decoder)(i?gaps:paths).push(['710',until(2)])
  if(retry){
   paths.push(['711',until(5+i)])
   gaps.push(['712',until(6-i),'7770004'])
  }
  db.set(boards[i],{...first,missing:{items:[],mdGaps:structuredClone(gaps)}})
  db.set(dirs[i],{...register(first.items,null,first.checked),mdPaths:structuredClone(paths)})
  return {paths,gaps}
 })
 let n
 t.mock.method(Date,'now',()=>until(n))
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  const i=pages.findIndex(b=>b.url===url)
  const etag=headers['If-None-Match']
  calls.push([i,etag])
  if(transient&&n===2&&i===0)return new Response('',{status:502})
  return new Response(etag?null:active+other,{status:etag?304:200,headers:packed&&n===(retry?3:2)&&i===1?{}:{etag:tag}})
 })
 async function step(slot,conditional=[],failed=-1){
  n=slot
  const held=transient?false:decoder?n===1||n===2:n===1&&expired<0
  const prior=structuredClone(pair(failed)),reads=[],writes=[]
  const store={
   get:k=>{
    if(Array.isArray(k))return structuredClone(new Map(k.map(key=>[key,
     key.startsWith('board:')&&!boards.includes(key)?{attempted:time(n)}:db.get(key)])))
    reads.push(dirs.indexOf(k))
    return structuredClone(db.get(k))
   },
   put:batch=>{
    const i=boards.findIndex(k=>batch[k])
    assert.deepEqual(Object.keys(batch).sort(),[boards[i],dirs[i]])
    writes.push(i)
    if(i===failed)throw Error('interrupted pair')
    for(const [k,v] of Object.entries(batch))db.set(k,structuredClone(v))
   }
  }
  const request=boardObject(new Request('https://boards.internal/'+pages[0].shard,{method:'POST'}),store)
  if(failed>=0)await assert.rejects(request,e=>e.errors?.length===1&&e.errors[0].message==='interrupted pair')
  else assert.equal((await request).status,204)
  assert.deepEqual(reads.toSorted(),[0,1])
  // Independent encoders may finish in either order.
  const order=packed?reads.toSorted():reads
  assert.deepEqual(packed?writes.toSorted():writes,order)
  const dispatched=calls.splice(0)
  assert.deepEqual(packed?dispatched.sort(([a],[b])=>a-b):dispatched,held?[]:order.map(i=>[i,conditional.includes(i)?tag:undefined]))
  for(const [i,{paths,gaps}] of expected.entries()){
   if(i===failed){assert.deepEqual(pair(i),prior);continue}
   const [b,d]=pair(i)
   const offline=transient&&n===1,http=transient&&n===2&&i===0
   assert.equal(b.checked,held||offline||http?time(0):time(n))
   assert.equal(b.checked,d.checked)
   assert.equal(b.failure,held?'host cooldown':offline?'unavailable':http?'HTTP 502':undefined)
   if(http){
    assert.equal(b.warningRecoveryPending,undefined)
    assert.equal(b.etag,undefined)
    assert.equal(b.indexPairSha256,undefined)
    assert.equal(d.failed,true)
    assert.deepEqual(d.mdPaths,paths)
    assert.deepEqual(b.missing.mdGaps,gaps)
    continue
   }
   if(offline)assert.equal(b.diagnostic.stage,'snapshot')
   if(decoder&&held||offline){
    assert.equal(b.warningRecoveryPending,true)
    assert.equal(b.etag,undefined)
    assert.equal(b.indexPairSha256,undefined)
    assert.equal(d.failed,true)
    assert.deepEqual(d.mdPaths??[],i?paths:[])
    assert.deepEqual(b.missing.mdGaps??[],i?[]:gaps)
    assert.ok(d.indexWarnings instanceof Uint8Array)
    continue
   }
   if(packed&&!split&&held){
    if(packed==='damaged'&&i===0){
     assert.equal(b.warningRecoveryPending,undefined)
     assert.deepEqual(d.mdPaths,paths)
     assert.deepEqual(b.missing.mdGaps,gaps)
     continue
    }
    assert.equal(b.warningRecoveryPending,true)
    assert.ok(d.indexWarnings instanceof Uint8Array)
    assert.deepEqual(d.mdPaths??[],i===0?[]:paths)
    assert.deepEqual(b.missing.mdGaps??[],i===1?[]:gaps)
    continue
   }
   assert.equal(b.warningRecoveryPending,undefined)
   assert.deepEqual(d.mdPaths??[],paths.filter(([,end])=>end>until(n)))
   assert.deepEqual(b.missing.mdGaps??[],gaps.filter(([,end])=>end>until(n)))
  }
 }
 if(split){
  // Measure the second board's normal overhead, then put enough
  // history on it to require the seal on the directory side.
  const second=db.get(boards[1])
  second.changes=[{at:time(-3),added:[],removed:[],revised:['']}]
  const initial=structuredClone(db)
  await step(-2)
  const {warningRecoverySha,...rest}=pair(1)[0]
  assert.ok(warningRecoverySha)
  const padding=115000-Buffer.byteLength(JSON.stringify(rest))-80
  for(const [k,v] of initial)db.set(k,v)
  pair(1)[0].changes[0].revised[0]='x'.repeat(padding)
  await step(-1)
  const before=structuredClone([pair(0),pair(1)])
  if(expired>=0){
   // Interrupt both encoders. A one-sided expiry invalidates the
   // entire reserve on that page, even with identical HTTP tags.
   const codec=t.mock.method(globalThis,'CompressionStream',function(){throw Error('offline')})
   try{
    await step(0,[0,1])
    assert.equal(codec.mock.callCount(),2)
   }finally{codec.mock.restore()}
   const peer=1-expired
   for(const i of [0,1]){
    const [b,d]=pair(i)
    assert.equal(b.unchanged,true)
    assert.equal(b.etag,tag)
    assert.ok(b.indexPairSha256)
    assert.notEqual(b.indexPairSha256,before[i][0].indexPairSha256)
    if(i===expired){
     assert.equal(b.warningSha256,undefined)
     assert.equal(b.warningRecoverySha,undefined)
     assert.equal(d.warningRecoverySha,undefined)
     assert.equal(d.indexWarnings,undefined)
    }else{
     assert.deepEqual(d.indexWarnings,before[i][1].indexWarnings)
     assert.ok(pair(i)[i].warningRecoverySha)
     assert.notDeepEqual(pair(i)[i].warningRecoverySha,before[i][i].warningRecoverySha)
    }
   }
   // A peer's proof cannot authorize a conditional read here.
   pair(expired)[0].indexPairSha256=pair(peer)[0].indexPairSha256
   await step(1,[peer])
   assert.ok(pair(expired)[1].indexWarnings instanceof Uint8Array)
   assert.ok(pair(expired)[expired].warningRecoverySha)
   await step(2,[expired])
   await step(3,expired===1?[0,1]:[0])
   await step(4,expired===1?[0]:[1])
   return
  }
  if(decoder){
   await step(0,[0,1])
   const sealed=structuredClone([pair(0),pair(1)])
   delete pair(0)[1].mdPaths
   delete pair(1)[0].missing.mdGaps
   if(!transient)db.set(host,{retryAt:time(2),manualHold:false})
   const codec=t.mock.method(globalThis,'DecompressionStream',function(){throw Error('offline')})
   if(transient){
    try{await step(1)}finally{codec.mock.restore()}
    assert.equal(db.has(host),false)
    await step(2)
    assert.equal(db.has(host),false)
    assert.equal(pair(1)[0].etag,undefined)
    await step(3)
    await step(4,[0,1])
    await step(5,[0,1])
    for(const [b,d] of [pair(0),pair(1)]){
     assert.equal(d.indexWarnings,undefined)
     assert.equal(d.rows.length,2)
     assert.equal(b.read,2)
     assert.ok(!d.rows.some(r=>r[6]))
    }
    return
   }
   try{
    await step(1)
    db.set(host,{retryAt:time(3),manualHold:false})
    await step(2,[],1)
    for(const i of [0,1]){
     assert.deepEqual(pair(i)[1].indexWarnings,sealed[i][1].indexWarnings)
     assert.deepEqual(pair(i)[i].warningRecoverySha,sealed[i][i].warningRecoverySha)
    }
   }finally{codec.mock.restore()}
   // No conditional on either unrepaired page. Interrupt the other
   // pair this time, then recover beside the successful first write.
   await step(3,[],0)
   assert.equal(pair(0)[0].warningRecoveryPending,true)
   if(retry){
    // The readable page lost its validator on the full response.
    // Require another full read even though the warnings resealed.
    const [ready,archive]=pair(1)
    assert.equal(ready.etag,undefined)
    assert.equal(ready.indexPairSha256,undefined)
    assert.ok(ready.warningSha256)
    assert.ok(archive.indexWarnings instanceof Uint8Array)
    const pending=structuredClone(pair(0))
    await step(4,[],0)
    assert.deepEqual(pair(0),pending)
    assert.ok(pair(1)[0].indexPairSha256)
    assert.equal(pair(1)[0].etag,tag)
    await step(5,[1])
    assert.ok(pair(0)[0].indexPairSha256)
    assert.equal(pair(0)[0].unchanged,undefined)
    assert.equal(pair(1)[0].unchanged,true)
    await step(6,[0,1])
    for(const i of [0,1]){
     const [b,d]=pair(i)
     assert.equal(b.warningSha256,undefined)
     assert.equal(d.indexWarnings,undefined)
     assert.ok(b.indexPairSha256)
     assert.equal(b.read,2)
     assert.ok(!d.rows.some(r=>r[6]))
    }
    return
   }
   await step(4,[1])
   await step(5,[0,1])
   for(const i of [0,1])assert.equal(pair(i)[1].indexWarnings,undefined)
   return
  }
  if(packed==='encoder'){
   // Let either page hit the outage first. Both must be authenticated
   // at the new instant, with no assumptions about completion order.
   const Encoder=globalThis.CompressionStream
   let calls=0
   const codec=t.mock.method(globalThis,'CompressionStream',function(format){
    if(++calls===1)throw Error('encoder interrupted')
    return new Encoder(format)
   })
   try{await step(0,[0,1])}finally{codec.mock.restore()}
   assert.equal(calls,2)
  }else await step(0,[0,1])
  for(const i of [0,1]){
   const parts=pair(i)
   assert.equal(parts[0].unchanged,true)
   assert.ok(parts[i].warningRecoverySha)
   assert.equal(parts[1-i].warningRecoverySha,undefined)
   if(packed==='encoder'){
    assert.deepEqual(parts[1].indexWarnings,before[i][1].indexWarnings)
    assert.notDeepEqual(parts[i].warningRecoverySha,before[i][i].warningRecoverySha)
    assert.notEqual(parts[0].indexPairSha256,before[i][0].indexPairSha256)
   }else delete parts[i].warningRecoverySha
  }
  if(packed==='encoder'){
   delete pair(0)[0].missing.mdGaps
   delete pair(1)[1].mdPaths
  }else{
   delete pair(0)[1].mdPaths
   delete pair(1)[0].missing.mdGaps
  }
  db.set(host,{retryAt:time(2),manualHold:false})
  // Neither page may use its sibling's scope or validator. A
  // readable reserve remains bound to its own independent digest.
  await step(1,[],1)
  assert.equal(pair(0)[0].etag,undefined)
  assert.equal(pair(1)[0].etag,tag)
  await step(2,[],0)
  assert.equal(pair(0)[0].failure,'host cooldown')
  assert.equal(pair(1)[0].etag,undefined)
  await step(3)
  await step(4,[0,1])
  await step(5,[0,1])
  for(const i of [0,1]){
   const [board,archive]=pair(i)
   assert.equal(archive.indexWarnings,undefined)
   assert.ok(!archive.rows.some(r=>r[6]))
   assert.deepEqual(board.missing.items,[])
   assert.equal(board.read,2)
  }
  return
 }
 await step(0)
 if(packed==='damaged'){
  const reserve=db.get(dirs[0]).indexWarnings
  assert.ok(reserve instanceof Uint8Array)
  reserve[0]^=1
 }else db.get(dirs[0]).mdPaths=[]
 db.get(boards[1]).missing.mdGaps=[]
 db.set(host,{retryAt:time(2),manualHold:false})
 if(packed){
  const codec=t.mock.method(globalThis,'DecompressionStream',function(){throw Error('decoder unavailable')})
  await step(1)
  codec.mock.restore()
  if(packed==='damaged'){
   await step(2,[],1)
   assert.equal(pair(1)[0].warningRecoveryPending,true)
   assert.equal(pair(0)[0].etag,tag)
   // Lose the directory original after repair. Only the rebuilt
   // reserve can restore it. Its sibling still has its initial seal.
   db.get(dirs[0]).mdPaths=[]
  }else{
   await step(2,[],0)
   assert.equal(pair(0)[0].warningRecoveryPending,true)
   assert.equal(pair(1)[0].etag,undefined)
   assert.equal(pair(1)[0].indexPairSha256,undefined)
  }
  await step(3)
  await step(4,[0,1])
  await step(5,[0,1])
  await step(6)
  for(const k of dirs)assert.equal(db.get(k).indexWarnings,undefined)
  return
 }
 await step(1,[],0)
 await step(2,[],1)
 await step(3,[0])
 await step(4,[0,1])
 // The first full response reaches 24 hours one slot earlier.
 await step(5,[1])
 await step(6,[0])
 for(const k of dirs)assert.equal(db.get(k).indexWarnings,undefined)
})

test('recovery on another page clears only the matching Maryland posting as an older lot closes',async()=>{
 const before='2026-12-30T04:59:59.999Z',after='2026-12-30T05:00:00.000Z'
 const postings=[row('7770001',1,'19'),row('7770001',1,'20')]
 const early=row('7770001',2,'18','12/29/2026')
 const stale=postings.map((html,n)=>({...page(html,'2026-12-29T16:00:00.000Z'),key:'gc'+(901+n)}))
 const batches=[]
 for(const now of [before,after]){
  const keys=new Set()
  for(const mask of [0,1,2,3]){
   const fresh=postings.flatMap((html,n)=>mask&(1<<n)?[{...page(html,now),key:'gc'+(903+n)}]:[])
   const pages=[...stale,{...page(early+other,now),key:'gc900'},...fresh]
   const result=await run(pages,{},[],now)
   assert.deepEqual((await run(pages.toReversed(),{},[],now)).jobs,result.jobs)
   const affected=result.jobs.filter(j=>j.id==='7770001')
   assert.equal(affected.length,now===before?2:1)
   for(const j of affected){
    assert.equal(j.type,'verify date')
    assert.equal(j.due,null)
   }
   const live=affected.find(j=>j.label.includes('Lot 1'))
   assert.equal(live.indexEvidence.variants,2)
   assert.equal(!!live.indexEvidence.unavailable,mask!==3)
   keys.add(live.key)
   for(const prior of batches){
    const replay=await run(pages,prior.receipts,[],now)
    assert.equal(replay.deferred,prior.mask===mask?result.jobs.length:1)
    assert.ok(replay.jobs.every(j=>j.id==='7770001'))
   }
   batches.push({mask,receipts:defer(result)})
  }
  assert.equal(keys.size,4)
 }
})

test('returning Maryland revisions cannot clear a stale third link or reuse a prior screen',async()=>{
 const now='2026-12-30T05:00:00.000Z',old='2026-12-29T16:00:00.000Z'
 const source=(number,post,rev,time,key)=>{
  const html=row('7770001',1,post,'01/13/2027',number)+row('7770001',2,'18','12/29/2026',number)
  const p={...page(html,time),key:'gc'+key}
  p.items[0].rev=rev
  return p
 }
 const same={...page(other,now),key:'gc910'}
 const anchor=source(711,'18','original',now,911)
 const retained=source(712,'19','original',old,912)
 const sibling=source(713,'20','original',old,913)
 const sets=[]
 for(const rev of ['original','corrected','reissued']){
  const fresh=source(712,'19',rev,now,914)
  const pages=[anchor,retained,sibling,same,fresh]
  const result=await run(pages,{},[],now)
  assert.deepEqual((await run(pages.toReversed(),{},[],now)).jobs,result.jobs)
  const find=n=>result.jobs.find(j=>j.href.endsWith('/'+n+'.htm'))
  assert.equal(result.total,4)
  assert.equal(find(711).indexEvidence.unavailable,undefined)
  assert.equal(find(713).indexEvidence.unavailable,true)
  assert.equal(!!find(712).indexEvidence.unavailable,rev!=='original')
  assert.equal(find(712).indexEvidence.variants,rev==='original'?undefined:2)
  for(const prior of sets){
   const next=await run(pages,prior,[],now)
   assert.equal(next.deferred,3)
   assert.deepEqual(next.jobs,[find(712)])
  }
  sets.push(defer(result))
 }
})

test('independent Maryland repost links keep their own review order as an older revision ages out',async()=>{
 const old='2026-12-29T13:00:00.000Z'
 for(const now of ['2027-01-29T04:59:59.999Z','2027-01-29T05:00:00.000Z']){
  const source=(number,rev,time,key,day='02/08/2027')=>{
   const html=row('7770001',1,'19',day,number)+row('7770001',2,'18','12/29/2026',number)
   const p={...page(html,time),key:'gc'+key}
   p.items[0].rev=rev
   return p
  }
  const untouched={...page(other.replace('01/13/2027','02/13/2027'),now),key:'gc910'}
  const first=source(741,'original',now,911)
  const second=source(742,'original',now,912)
  const older=source(741,'earlier',old,913,'12/29/2026')
  const prior=await run([first,older,untouched],{},[],now)
  const receipts=Object.fromEntries(prior.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
  for(const pages of [[first,older,untouched,second],[first,second,untouched]]){
   const result=await run(pages,{},[],now)
   const back=await run(pages.toReversed(),{},[],now)
   assert.deepEqual(result.jobs,back.jobs)
   assert.equal(result.digest,back.digest)
   const affected=result.jobs.filter(j=>j.id==='7770001')
   const reused=now.startsWith('2027-01-29T04:')
   assert.deepEqual(affected.map(j=>j.href),reused?[first.items[0].href,second.items[0].href]:[first.items[0].href])
   assert.ok(affected.every(j=>j.type===(reused?'verify date':'screen')))
   const next=await run(pages,receipts,[],now)
   assert.ok(next.deferred>=1)
   assert.ok(next.jobs.every(j=>j.id==='7770001'))
   assert.deepEqual((await run(pages.toReversed(),receipts,[],now)).jobs,next.jobs)
  }
 }
})

test('two reused Maryland paths prefer the fresh survivor on expiry and invalidate the other receipt',async()=>{
 const old='2026-12-29T13:00:00.000Z'
 for(const now of ['2027-01-29T04:59:59.999Z','2027-01-29T05:00:00.000Z']){
  const source=(n,time)=>({...page(row('7770001',1,'19','02/08/2027',n)+
   row('7770001',2,'18','12/29/2026',n),time),key:'gc'+n})
  const control={...page(other.replace('01/13/2027','02/13/2027'),now),key:'gc910'}
  const saved=await run([source(741,now),control],{},[],now)
  const receipts=Object.fromEntries(saved.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
  for(const live of [741,742]){
   const pages=[source(741,live===741?now:old),source(742,live===742?now:old),control]
   const result=await run(pages,{},[],now)
   const reversed=await run(pages.toReversed(),{},[],now)
   assert.deepEqual(result.jobs,reversed.jobs)
   assert.equal(result.digest,reversed.digest)
   const items=result.jobs.filter(j=>j.id==='7770001')
   const reused=now.includes('04:59:')
   assert.equal(items.length,reused?2:1)
   const current=items.find(j=>j.href.endsWith('/'+live+'.htm'))
   assert.equal(current?.type,reused?'verify date':'screen')
   assert.equal(current.indexEvidence?.unavailable,undefined)
   const next=await run(pages,receipts,[],now)
   assert.deepEqual(next.jobs,(await run(pages.toReversed(),receipts,[],now)).jobs)
   assert.ok(next.deferred>=1)
   assert.ok(next.jobs.every(j=>j.id==='7770001'))
   if(live===742)assert.ok(next.jobs.some(j=>j.href===current.href))
  }
 }
})

test('a stale equivalent path cannot hide a fresh loss behind an old Maryland receipt',async()=>{
 const old='2026-12-29T13:00:00.000Z'
 const now='2027-01-29T05:00:00.000Z'
 const previous='2027-01-29T04:59:59.999Z'
 const source=(n,time,day='02/08/2027')=>({...page(row('7770001',1,'19',day,n)+
  row('7770001',2,'18','12/29/2026',n),time),key:'gc'+n})
 const stale=source(742,old),fresh=source(741,previous)
 const control={...page(other.replace('01/13/2027','02/13/2027'),now),key:'gc910'}
 const lost={...fresh,items:[],read:0,checked:now,attempted:now,
  missing:retain(null,fresh,{items:[]},now)}
 const initial=await run([stale,fresh,control],{},[],previous)
 assert.equal(initial.total,3)
 const base=await run([stale,control],{},[],now)
 const receipts=result=>Object.fromEntries(result.jobs.map(j=>[j.key,'2027-02-03T00:00:00Z']))
 const prior={...receipts(base),...receipts(initial)}
 const review=await run([stale,lost,control],prior,[],now)
 assert.equal(review.deferred,1)
 assert.equal(review.total,1)
 const [job]=review.jobs
 assert.equal(job.type,'verify date')
 assert.equal(job.due,null)
 assert.deepEqual(job.deadlineChecks.map(r=>[r.href,r.due,r.missingSince,r.indexEvidence?.unavailable]),[
  [stale.items[0].href,'2027-02-08',undefined,true],[fresh.items[0].href,'2027-02-08',now,undefined]])
 assert.deepEqual((await run([lost,control,stale],prior,[],now)).jobs,review.jobs)
 const seen={...prior,...receipts(review)}
 const later=source(743,now,'02/09/2027')
 const result=await run([lost,later,stale,control],seen,[],now)
 assert.equal(result.deferred,2)
 assert.deepEqual(result.jobs.map(j=>[j.type,j.due,j.href]),[['screen','2027-02-09',later.items[0].href]])
 const failed={...lost,failure:'HTTP 503'}
 const failedReview=await run([failed,stale,control],seen,[],now)
 assert.equal(failedReview.deferred,1)
 assert.equal(failedReview.jobs[0].deadlineChecks[1].indexEvidence.unavailable,true)
 const back=await run([stale,source(743,now),control,lost],seen,[],now)
 assert.deepEqual(back.jobs.map(j=>[j.type,j.href]),[['screen',source(743,now).items[0].href]])
})

test('a hidden ninth Maryland loss still renews the bounded deadline comparison',async()=>{
 const now='2027-01-29T05:00:00.000Z'
 const boardAt=(n,time)=>({...page(row('7770001',1,'19','02/08/2027',n),time),key:'gc'+n})
 const stale=boardAt(741,'2026-12-29T13:00:00.000Z')
 const losses=Array.from({length:10},(_,i)=>{
  const fresh=boardAt(742+i,now)
  return {...fresh,items:[],read:0,missing:retain(null,fresh,{items:[]},now)}
 })
 const view=(pages,seen={})=>run([stale,...pages],seen,[],now)
 const review=await view(losses)
 assert.equal(review.total,1)
 const [job]=review.jobs
 assert.equal(job.deadlineGroup.observations,11)
 assert.equal(job.deadlineChecks.length,9)
 assert.equal(job.due,null)
 assert.deepEqual(job.deadlineChecks.slice(1).map(r=>r.href),losses.slice(0,8).map(b=>b.missing.items[0].href))
 const seen={[job.key]:'2027-02-01T00:00:00Z'}
 assert.equal((await view(losses.toReversed(),seen)).deferred,1)
 for(const update of [{rev:'revised'},{missingSince:'2027-01-29T04:59:59.000Z'}]){
  const changed=structuredClone(losses)
  Object.assign(changed[8].missing.items[0],update)
  const result=await view(changed,seen)
  assert.equal(result.total,1)
  assert.notEqual(result.jobs[0].key,job.key)
  assert.deepEqual(result.jobs[0].deadlineChecks.slice(1),job.deadlineChecks.slice(1))
  assert.notEqual(result.jobs[0].indexEvidence.content,job.indexEvidence.content)
  assert.deepEqual((await view(changed.toReversed(),seen)).jobs,result.jobs)
 }
 // A visible link returns. With a fresh exact replacement there is
 // no stale-only comparison. When that board leaves the sample,
 // the former ninth loss must enter the bounded display.
 const fresh=boardAt(742,now)
 const live=[fresh,...losses.slice(1)]
 const resumed=await view(live,seen)
 assert.deepEqual(resumed.jobs.map(j=>[j.type,j.href]),[['screen',fresh.items[0].href]])
 seen[resumed.jobs[0].key]='2027-02-01T00:00:00Z'
 const less=losses.slice(1)
 const partial=await view(less,seen)
 assert.equal(partial.total,1)
 const [moved]=partial.jobs
 assert.equal(moved.deadlineGroup.observations,10)
 assert.deepEqual(moved.deadlineChecks.slice(1).map(r=>r.href),less.slice(0,8).map(b=>b.missing.items[0].href))
 seen[moved.key]='2027-02-01T00:00:00Z'
 const next=boardAt(752,now)
 const lost={...next,items:[],read:0,missing:retain(null,next,{items:[]},now)}
 const changed=await view([...less,lost],seen)
 assert.equal(changed.total,1)
 assert.equal(changed.jobs[0].deadlineGroup.observations,11)
 assert.deepEqual(changed.jobs[0].deadlineChecks.slice(1),moved.deadlineChecks.slice(1))
 assert.notEqual(changed.jobs[0].indexEvidence.content,moved.indexEvidence.content)
 assert.deepEqual((await view([lost,...less.toReversed()],seen)).jobs,changed.jobs)
})

test('two Maryland returns in either order leave a newly failed alternative bound beyond the display limit',async()=>{
 const now='2027-01-29T05:00:00.000Z'
 const source=(n,at=now)=>({...page(row('7770001',1,'19','02/08/2027',n),at),key:'gc'+n})
 const stale=source(741,'2026-12-29T13:00:00.000Z')
 const lost=n=>{
  const b=source(n)
  return {...b,read:0,items:[],missing:retain(null,b,{items:[]},now)}
 }
 const rest=Array.from({length:9},(_,i)=>lost(744+i))
 const view=(boards,seen={})=>run([stale,...boards],seen,[],now)
 const keep=(seen,result)=>{
  for(const j of result.jobs)seen[j.key]='2027-02-01T00:00:00Z'
 }
 const previous=await view([lost(742),lost(743),...rest])
 const partial=await view(rest)
 const failed=rest.with(-1,{...rest.at(-1),failure:'HTTP 503'})
 for(const [x,y] of [[742,743],[743,742]]){
  const seen={}
  keep(seen,previous)
  keep(seen,partial)
  const first=await view([source(x),lost(y),...rest],seen)
  assert.equal(first.total,1)
  keep(seen,first)
  const both=[source(y),source(x),...failed]
  const live=await view(both)
  assert.deepEqual(live.jobs,(await view(both.toReversed())).jobs)
  keep(seen,live)
  const changed=await view(failed,seen)
  assert.equal(changed.total,1)
  const [job]=changed.jobs
  assert.equal(job.deadlineGroup.observations,10)
  assert.deepEqual(job.deadlineChecks.slice(1),partial.jobs[0].deadlineChecks.slice(1))
  assert.notEqual(job.key,partial.jobs[0].key)
  assert.deepEqual(changed.jobs,(await view(failed.toReversed(),seen)).jobs)
  keep(seen,changed)
  assert.equal((await view(failed,seen)).deferred,1)
 }
})

test('a hidden Maryland outage returns on a changed day as the oldest sibling expires',async()=>{
 const before='2027-01-29T04:59:59.000Z',now='2027-01-29T05:00:00.000Z'
 const source=(n,due='02/08/2027',time=now)=>({...page(row('7770001',1,'19',due,n),time),key:'gc'+n})
 const stale=source(741,undefined,'2026-12-29T13:00:00.000Z')
 const lost=b=>({...b,read:0,items:[],missing:retain(null,b,{items:[]},before)})
 const elapsed=lost(source(742,'12/29/2026',before))
 const rest=Array.from({length:9},(_,i)=>lost(source(743+i,undefined,before)))
 const hidden={...rest.at(-1),failure:'HTTP 503'}
 const prior=[stale,elapsed,...rest.slice(0,-1),hidden]
 const first=await run(prior,{},[],before)
 assert.equal(first.jobs[0].deadlineGroup.observations,10)
 assert.ok(!first.jobs[0].deadlineChecks.some(c=>c.href===hidden.missing.items[0].href))
 assert.equal(retain(elapsed.missing,elapsed,{items:[]},now).items.length,0)
 const seen={}
 const remember=q=>q.jobs.forEach(j=>seen[j.key]='2027-02-01T00:00:00Z')
 remember(first)
 const originals=[stale,...rest.slice(0,-1),source(751)]
 const ordinary=await run(originals,{},[],now)
 remember(ordinary)
 const returned=source(751,'02/09/2027')
 const boards=[stale,elapsed,...rest.slice(0,-1),returned]
 const result=await run(boards,seen,[],now)
 assert.deepEqual(result.jobs,(await run(boards.toReversed(),seen,[],now)).jobs)
 assert.deepEqual(result.jobs,(await run(boards.filter(b=>b!==elapsed),seen,[],now)).jobs)
 assert.ok(result.jobs.some(j=>j.href===returned.items[0].href&&j.due==='2027-02-09'))
 assert.ok(!result.jobs.some(j=>j.href===elapsed.missing.items[0].href))
 remember(result)
 assert.equal((await run(boards,seen,[],now)).total,0)
})

test('an undated Maryland return after expiry cannot mask a second retained date correction',async()=>{
 const now='2027-01-29T05:00:00.000Z',before='2027-01-29T04:59:59.000Z'
 const source=(n,date,stamp=now)=>({...page(row('7770001',1,'19',date,n),stamp),key:'gc'+n})
 const lost=b=>({...b,read:0,items:[],missing:retain(null,b,{items:[]},before)})
 const old=lost(source(742,'12/29/2026',before))
 const next=source(742,'02/10/2027')
 next.items[0].due=null
 const peers=Array.from({length:9},(_,i)=>lost(source(743+i,'02/08/2027',before)))
 const seen={}
 const remember=q=>q.jobs.forEach(j=>seen[j.key]='2027-02-01T00:00:00Z')
 const sibling=date=>({...source(752,date,before),failure:'HTTP 503',attempted:now})
 remember(await run([old,...peers,sibling('02/08/2027')],{},[],before))
 for(const date of ['02/08/2027','02/09/2027']){
  const boards=[next,...peers,sibling(date)]
  const q=await run(boards,seen,[],now)
  assert.deepEqual(q.jobs,(await run(boards.toReversed(),seen,[],now)).jobs)
  if(date==='02/09/2027'){
   const {deadlineSources}=await import('../public/markets.js')
   const missing=q.jobs.find(j=>j.type==='missing')
   assert.equal(missing.href,peers[0].missing.items[0].href)
   assert.equal(missing.deadlineChecks.length,9)
   assert.ok(missing.deadlineChecks.every(c=>c.missingSince===before))
   assert.equal(deadlineSources(missing).split('No longer listed').length,10)
   assert.ok(q.jobs.some(j=>j.href===sibling(date).items[0].href&&j.due==='2027-02-09'&&j.indexEvidence.unavailable))
  }else assert.equal(q.total,1)
  assert.ok(q.jobs.every(j=>j.due!=='2026-12-29'))
  if(date==='02/08/2027')assert.ok(q.jobs.some(j=>j.due===null&&j.href===next.items[0].href))
  remember(q)
  assert.equal((await run(boards,seen,[],now)).total,0)
 }
})

test('only a changed loss renews a missing-only Maryland review beyond the nine displayed links',async()=>{
 const now='2027-01-29T05:00:00.000Z'
 const boards=Array.from({length:11},(_,i)=>{
  const prior=page(row('7770001',1,'19','02/08/2027',760+i),now)
  return {...prior,key:'gc'+(760+i),read:0,items:[],missing:retain(null,prior,{items:[]},now)}
 })
 const view=(pages,seen={})=>run(pages,seen,[],now)
 const first=await view(boards),[job]=first.jobs
 assert.equal(first.total,1)
 assert.equal(job.type,'missing')
 assert.equal(job.deadlineGroup.observations,11)
 assert.equal(job.deadlineChecks.length,9)
 const seen={[job.key]:'2027-02-01T00:00:00Z'}
 assert.equal((await view(boards.toReversed(),seen)).deferred,1)
 const changed=structuredClone(boards)
 changed.at(-1).missing.items[0].rev='reissued'
 const renewed=await view(changed,seen)
 assert.equal(renewed.total,1)
 assert.deepEqual(renewed.jobs,(await view(changed.toReversed(),seen)).jobs)
 assert.notEqual(renewed.jobs[0].key,job.key)
 assert.deepEqual(renewed.jobs[0].deadlineChecks.slice(1),job.deadlineChecks.slice(1))
 const single=await view(boards.slice(0,1),seen)
 assert.equal(single.jobs[0].type,'missing')
 assert.equal(single.jobs[0].deadlineChecks,undefined)
})
