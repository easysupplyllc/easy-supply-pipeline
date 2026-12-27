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
