import test from 'node:test'
import assert from 'node:assert/strict'
import {plan} from '../src/work.js'
import {combine,slots} from '../src/network.js'

const at='2026-12-20T16:00:00.000Z',id='JCPS-1234',label=id+' Printed supplies'
const district={id,label,state:'KY',buyer:'District',kind:'Solicitation',due:'2027-01-12',
 groups:['Bulk supplies'],href:'https://example.org/district#'+id}
const a={...district,buyer:'Kentucky · verify issuer',href:'https://example.org/a',posted:'2026-12-17'}
const b={...a,href:'https://example.org/b',posted:'2026-12-18'}
const earlier={...a,due:'2027-01-05',href:'https://example.org/earlier'}
const extra={...b,label:'ADDENDUM #1: '+label,href:'https://example.org/add'}
const board=slots.find(x=>x.format==='gc')
const run=(items,lost=[],receipts={},status='failed')=>{
 const pages=items.map((i,n)=>({...board,key:'gc'+(n+1),items:[i]}))
 pages.push({...board,key:'gc20',items:[],missing:{items:lost.map(i=>({...i,missingSince:at}))}})
 const sources=combine(pages,Date.parse(at))
 return plan([{key:'kyjcps',items:[district],status},...sources],{records:[]},[],[],at,receipts)
}
const defer=jobs=>Object.fromEntries(jobs.map(j=>[j.key,'2026-12-22T00:00:00Z']))

test('every agreeing live district copy binds outage reviews, even behind a newer posting',async()=>{
 const all=[a,b,earlier,extra]
 const start=structuredClone(all)
 const down=await run(all)
 assert.equal(down.total,3)
 for(const j of down.jobs){
  assert.equal(j.type,'verify date')
  assert.equal(j.due,null)
  assert.deepEqual(j.deadlineChecks.map(c=>c.href).sort(),[district,...all].map(r=>r.href).sort())
 }
 const receipts=defer(down.jobs)
 assert.deepEqual((await run([...all.toReversed(),a])).jobs,down.jobs)
 assert.equal((await run(all.toReversed(),[],receipts)).deferred,3)
 for(const change of [{posted:'2026-12-16'},{rev:'two'},{href:a.href+'2'},{groups:['Apparel']}]){
  const result=await run([{...a,...change},b,earlier,extra],[],receipts)
  assert.equal(result.deferred,0)
  assert.equal(result.total,3)
 }
 for(const lost of [[a],[b],[a,earlier],[b,extra],[a,b,earlier,extra]]){
  const current=all.filter(r=>!lost.includes(r))
  const next=await run(current,lost,receipts)
  assert.equal(next.deferred,0)
  assert.equal(next.total,3)
  for(const j of next.jobs){
   assert.equal(j.type,lost.some(i=>i.href===j.href)?'missing':'verify date')
   assert.equal(j.due,null)
   assert.equal(j.deadlineChecks.length,3+current.filter(i=>i===a||i===b).length)
   assert.equal(j.deadlineChecks.filter(c=>c.missingSince).length,lost.filter(i=>i===earlier||i===extra).length)
   assert.equal((await run(current,lost,defer([j]))).deferred,1)
  }
  assert.equal((await run(all,[],defer(next.jobs))).deferred,0)
 }
 assert.deepEqual(all,start)
 assert.equal((await run([a,b])).total,1)
 assert.deepEqual((await run(all,[],{},'updated')).jobs,(await run([b,earlier,extra],[],{},'updated')).jobs)
})

test('same-link revisions and large corroboration sets renew the group without extra screens',async()=>{
 const copies=Array.from({length:8},(_,i)=>({...a,href:a.href+i}))
 const current=[...copies,earlier,extra]
 const down=await run(current)
 assert.equal(down.total,3)
 for(const j of down.jobs){
  assert.equal(j.deadlineGroup.observations,11)
  assert.equal(j.deadlineChecks.length,j.feed==='gc'?2:11)
 }
 const receipts=defer(down.jobs)
 assert.equal((await run([...current,copies[0]],[],receipts)).deferred,3)
 assert.equal((await run([...current,{...copies[0],rev:'new'}],[],receipts)).deferred,0)
 assert.equal((await run([...current,{...copies[1],posted:'2026-12-16'}],[],receipts)).deferred,0)
 const different={...copies[0],label:label+'!',posted:'2026-12-16'}
 assert.equal((await run([different,...current],[],receipts)).deferred,3)
})

test('newer punctuation variants cannot discard exact district evidence or bind a different lot',async()=>{
 const variant={...b,label:label+'!',href:'https://example.org/variant',posted:'2026-12-19'}
 const other={...variant,label:label+' Lot B',href:'https://example.org/lot'}
 const exact=[a,b,earlier,extra]
 const original=await run(exact)
 for(const rows of [[...exact,variant],[variant,...exact.toReversed()]]){
  const result=await run(rows)
  assert.deepEqual(result.jobs,original.jobs)
  const separate=await run([...rows,other])
  assert.deepEqual(separate.jobs.filter(j=>j.href!==other.href),original.jobs)
  const lot=separate.jobs.find(j=>j.href===other.href)
  assert.equal(lot?.type,'verify date')
  assert.equal(lot.deadlineChecks,undefined)
  assert.deepEqual(lot,(await run([other])).jobs.find(j=>j.href===other.href))
  assert.equal((await run(rows,[],defer(original.jobs))).deferred,3)
  assert.equal((await run(rows.filter(r=>r!==b),[],defer(original.jobs))).deferred,0)
 }
})

test('literal district addenda and earlier lots survive newer index punctuation on either day',async()=>{
 const second={...extra,due:earlier.due,href:'https://example.org/second'}
 const exact=[a,b,earlier,extra,second]
 const variants=[a,earlier,extra,second].map(r=>({...r,label:r.label+'!',posted:'2026-12-19',
  href:r.href+'-variant',rev:'v',groups:['Other']}))
 const start=structuredClone([...exact,...variants])
 for(const status of ['failed','updated']){
  const original=await run(exact,[],{},status)
  const receipts=defer(original.jobs)
  for(const rows of [[...exact,...variants],[...variants,...exact].toReversed(),[...variants.toReversed(),...exact]]){
   const result=await run(rows,[],{},status)
   assert.deepEqual(result.jobs,original.jobs)
   assert.equal((await run(rows,[],receipts,status)).deferred,original.jobs.length)
   for(const x of [earlier,extra,second]){
    const changed=rows.map(r=>r===x?{...r,rev:'changed'}:r)
    assert.equal((await run(changed,[],receipts,status)).deferred,0)
   }
  }
 }
 assert.deepEqual([...exact,...variants],start)
 const only=await run([a,...variants])
 assert.ok(only.jobs.every(j=>!j.deadlineChecks))
})

test('collapsed exact addenda and earlier copies bind the review without extra tasks',async()=>{
 const twin={...extra,href:extra.href+'2',rev:'one'}
 const early={...earlier,href:earlier.href+'2',posted:'2026-12-16'}
 const all=[a,b,earlier,extra,twin,early]
 for(const status of ['failed','updated']){
  const result=await run(all,[],{},status)
  const receipts=defer(result.jobs)
  const down=status==='failed'
  assert.equal(result.total,down?3:1)
  for(const j of result.jobs){
   const evidence=down?j.deadlineChecks:j.indexChecks
   assert.deepEqual(evidence.map(x=>x.href).sort(),(down?[district,...all]:[earlier,extra,twin,early]).map(x=>x.href).sort())
   if(down)assert.equal(evidence.filter(x=>x.addendum===1).length,2)
  }
  assert.deepEqual((await run([...all.toReversed(),twin,early],[],{},status)).jobs,result.jobs)
  for(const changed of [extra,earlier,twin,early]){
   const next=all.map(row=>row===changed?{...row,rev:'two'}:row)
   assert.equal((await run(next,[],receipts,status)).deferred,0)
   assert.equal((await run(all.filter(r=>r!==changed),[],receipts,status)).deferred,0)
  }
 }
})

test('a live punctuation variant cannot clear a missing earlier district addendum during recovery',async()=>{
 const lost={...extra,due:earlier.due,href:'https://example.org/lost'}
 const variant={...lost,posted:'2026-12-19',label:lost.label+'!',href:lost.href+'-variant'}
 const second={...lost,label:'ADDENDUM #2: '+label,href:lost.href+'2'}
 const live=[a,b,extra,second]
 for(const status of ['failed','updated']){
  const original=await run(live,[lost],{},status)
  const all=[...live,variant]
  const current=await run(all,[lost,lost],{},status)
  assert.deepEqual(current.jobs.filter(j=>j.href!==variant.href),original.jobs)
  const independent=current.jobs.find(j=>j.href===variant.href)
  assert.equal(independent.type,'screen')
  assert.equal(independent.deadlineChecks,undefined)
  const missing=current.jobs.find(j=>j.href===lost.href)
  assert.equal(missing?.type,'missing')
  assert.equal(missing.missingSince,at)
  const receipts=defer(current.jobs)
  assert.equal((await run(all.toReversed(),[lost],receipts,status)).deferred,current.total)
  const changed=await run(all,[{...lost,rev:'revised'}],receipts,status)
  assert.equal(changed.deferred,status==='failed'?1:2)
  assert.equal(changed.jobs.find(j=>j.href===lost.href)?.type,'missing')
  const back=await run([...all,lost],[lost],{},status)
  assert.deepEqual(back.jobs,(await run([...live,lost],[],{},status)).jobs)
  assert.ok(back.jobs.every(j=>j.type!=='missing'))
 }
})

test('district amendment absences retire per link, including returns behind a later exact copy',async()=>{
 const one={...extra,due:earlier.due,href:'https://example.org/one'}
 const two={...one,href:'https://example.org/two',posted:'2026-12-17'}
 const variant={...one,posted:'2026-12-19',label:one.label+'!',href:one.href+'-variant'}
 for(const status of ['updated','failed']){
  const live=[a,b,variant]
  const result=await run(live,[one,two],{},status)
  const missing=r=>r.jobs.filter(j=>j.type==='missing').map(j=>j.href).sort()
  assert.deepEqual(missing(result),[one.href,two.href])
  assert.deepEqual((await run(live.toReversed(),[two,one,two],{},status)).jobs,result.jobs)
  const receipts=defer(result.jobs)
  assert.equal((await run(live,[two,one,one],receipts,status)).deferred,result.total)
  if(status==='failed')for(const j of result.jobs.filter(j=>j.href!==variant.href)){
   assert.deepEqual(j.deadlineChecks.filter(c=>c.missingSince===at).map(c=>c.href),[one.href,two.href])
  }
  for(const [back,absent] of [[one,two],[two,one]]){
   const changed=await run(live,[absent,{...back,rev:'new'}],receipts,status)
   assert.equal(changed.deferred,status==='updated'?result.total-1:1)
   const partial=await run([...live,back],[one,two],{},status)
   assert.deepEqual(missing(partial),[absent.href])
   assert.deepEqual(partial.jobs,(await run([...live,back],[absent],{},status)).jobs)
   assert.deepEqual((await run([...live,back,absent],[absent,back],{},status)).jobs,
    (await run([a,b,one,two],[],{},status)).jobs)
  }
 }
})

test('staggered losses on two pages of one district addendum bind one stable review through partial recovery',async()=>{
 const first={...extra,due:earlier.due,href:'https://example.org/change'}
 const other={...first,href:first.href+'2'}
 const later='2026-12-20T18:00:00.000Z'
 const start='2026-12-20T15:00:00.000Z'
 const lost=[{...first,missingSince:start},{...first,missingSince:at,rev:'revised'}]
 const inspect=(missing,status,receipts={},back=[])=>{
  const pages=[a,b,...back].map((i,n)=>({...board,key:'gc'+(n+1),items:[i]}))
  for(const [n,i] of [...missing,{...other,missingSince:start}].entries())
   pages.push({...board,key:'gc'+(n+8),items:[],missing:{items:[i]}})
  return plan([{key:'kyjcps',items:[district],status},...combine(pages,Date.parse(later))],
   {records:[]},[],[],later,receipts)
 }
 for(const status of ['failed','updated']){
  const result=await inspect(lost,status)
  const abs=result.jobs.filter(j=>j.href===first.href)
  assert.equal(abs.length,1)
  assert.equal(abs[0].missingSince,at)
  const receipts=defer(result.jobs)
  assert.deepEqual((await inspect(lost.toReversed(),status)).jobs,result.jobs)
  assert.equal((await inspect([...lost,lost[1]],status,receipts)).deferred,result.total)
  const changed=await inspect([{...lost[0],rev:'different'},lost[1]],status,receipts)
  assert.equal(changed.deferred,status==='updated'?result.total-1:0)
  assert.deepEqual((await inspect(lost,status,{},[first])).jobs,(await inspect([],status,{},[first])).jobs)
 }
})

test('tied district loss revisions retire only on a literal return despite a surviving punctuation variant',async()=>{
 const first={...extra,due:earlier.due}
 const copies=['a','b'].map(rev=>({...first,rev}))
 const variant={...first,posted:'2026-12-19',label:first.label+'!',href:first.href+'-variant'}
 for(const status of ['updated','failed']){
  const live=[a,b,variant]
  const result=await run(live,copies,{},status)
  const gone=result.jobs.filter(j=>j.type==='missing')
  assert.deepEqual(gone.map(j=>j.href),[first.href])
  const prior=defer(result.jobs)
  assert.deepEqual((await run(live.toReversed(),copies.toReversed(),{},status)).jobs,result.jobs)
  assert.equal((await run(live,[...copies,copies[0]],prior,status)).deferred,result.total)
  for(const copy of copies){
   const revised=await run(live,[copy],prior,status)
   assert.ok(revised.jobs.some(j=>j.type==='missing'&&j.href===first.href))
   const returned=[...live,copy]
   assert.deepEqual((await run(returned,copies,{},status)).jobs,(await run(returned,[],{},status)).jobs)
  }
 }
})

test('one district link can lose two addenda on two days and recover each independently',async()=>{
 const changes=[extra,{...extra,label:'ADDENDUM #2: '+label}].flatMap(r=>[r,{...r,due:earlier.due}])
 const tag=i=>i.label+'|'+i.due
 for(const status of ['updated','failed']){
  const down=status==='failed'
  for(const mask of [0,1,2,3,5,6,9,12,14,15]){
   const live=changes.filter((_,n)=>mask&(1<<n))
   const missing=changes.filter(r=>!live.includes(r))
   const current=[a,...live]
   const result=await run(current,changes,{},status)
   assert.deepEqual(result.jobs,(await run(current.toReversed(),missing.toReversed(),{},status)).jobs)
   const jobs=result.jobs.filter(j=>j.type==='missing')
   assert.equal(jobs.length,missing.length)
   assert.equal(new Set(result.jobs.map(j=>j.key)).size,result.total)
   const origin=result.jobs.find(j=>j.feed==='kyjcps')
   if(down){
    assert.ok(result.jobs.every(j=>!j.due&&['missing','verify date'].includes(j.type)))
    const evidence=origin.deadlineChecks.filter(c=>c.addendum)
    assert.equal(evidence.length,4)
    for(const r of changes){
     const matches=evidence.filter(c=>c.due===r.due&&r.label.startsWith('ADDENDUM #'+c.addendum+':'))
     assert.equal(matches.length,1)
     assert.equal(matches[0].missingSince,live.includes(r)?undefined:at)
    }
   }else{
    assert.equal(origin.due,district.due)
    assert.deepEqual(jobs.map(tag).sort(),missing.map(tag).sort())
    assert.equal(origin.indexChecks?.length||0,live.length)
   }
   const prior=defer(result.jobs)
   assert.equal((await run(current,missing,prior,status)).deferred,result.total)
   if(missing.length){
    const changed=await run([...current,missing[0]],changes,prior,status)
    assert.equal(changed.deferred,down?0:missing.length-1)
   }
  }
 }
})

test('a revised district addendum returning on the later day cannot retire either earlier loss',async()=>{
 const second={...extra,label:'ADDENDUM #2: '+label}
 const lost=[extra,second].map(r=>({...r,due:earlier.due}))
 const revised={...second,rev:'updated'}
 for(const status of ['failed','updated']){
  const current=await run([a,revised],lost,{},status)
  const held=defer(current.jobs)
  const missing=current.jobs.filter(j=>j.type==='missing')
  assert.deepEqual(missing.map(j=>j.label),lost.map(i=>i.label))
  assert.equal((await run([revised,a],lost.toReversed(),held,status)).deferred,current.total)
  const changed=await run([a,{...revised,rev:'reposted'}],lost,held,status)
  assert.equal(changed.deferred,status==='failed'?0:2)
  const statusOnly={...revised,label:revised.label+' WITHDRAWN'}
  const alert=await run([a,statusOnly],lost,{},status)
  assert.deepEqual(alert.jobs.filter(j=>j.type==='missing').map(j=>j.label),lost.map(i=>i.label))
  const own=alert.jobs.find(j=>j.label===statusOnly.label)
  assert.equal(own.type,'verify date')
  assert.equal(own.due,second.due)
  assert.equal(own.project,undefined)
  assert.deepEqual((await run([a,statusOnly,lost[1]],lost,{},status)).jobs.filter(j=>j.type==='missing').map(j=>j.label),[lost[0].label])
 }
})

test('district status on one reference cannot clear a sibling loss after a partial return',async()=>{
 const sibling={...extra,href:extra.href+'-second'}
 const notice={...sibling,label:sibling.label+' POSTPONED'}
 for(const status of ['failed','updated']){
  const lost=[extra,sibling]
  const group=await run([a,notice],lost,{},status)
  const missing=q=>q.jobs.filter(j=>j.type==='missing').map(j=>j.href)
  assert.deepEqual(missing(group),[extra.href,sibling.href])
  const alert=group.jobs.find(j=>j.label===notice.label)
  assert.equal(alert.type,'verify date')
  for(const [back,left] of [lost,lost.toReversed()]){
   const live=[a,notice,back]
   const result=await run(live,lost,{},status)
   assert.deepEqual(missing(result),[left.href])
   assert.deepEqual(result.jobs,(await run(live.toReversed(),[left],{},status)).jobs)
   assert.equal(result.jobs.find(j=>j.label===notice.label).key,alert.key)
   const prior=await run(live,lost,defer(group.jobs),status)
   assert.ok(prior.jobs.every(j=>j.key!==alert.key))
   assert.equal((await run(live,lost,defer(result.jobs),status)).total,0)
  }
 }
})

test('return of one district amendment on a new date leaves both original absences distinct',async()=>{
 const second={...extra,href:extra.href+'-second'}
 const later={...second,due:'2027-01-19'}
 const lost=[extra,second]
 for(const status of ['updated','failed']){
  const initial=await run([a],lost,{},status)
  const prior=defer(initial.jobs)
  for(const active of [[a,later],[a,extra,later]]){
   const result=await run(active,lost,{},status)
   assert.deepEqual(result.jobs,(await run(active.toReversed(),lost.toReversed(),{},status)).jobs)
   const missing=result.jobs.filter(j=>j.type==='missing')
   assert.deepEqual(missing.map(j=>j.href),active.includes(extra)?[second.href]:[extra.href,second.href])
   const origin=result.jobs.find(j=>j.feed==='kyjcps')
   const checks=status==='updated'?origin.indexChecks:origin.deadlineChecks
   assert.ok(checks.some(c=>c.href===second.href&&c.due===later.due&&!c.missingSince))
   if(status==='failed'){
    assert.ok(checks.some(c=>c.href===second.href&&c.due===extra.due&&c.missingSince===at))
    assert.equal((await run(active,lost,prior,status)).deferred,0)
   }else assert.equal(origin.due,district.due)
   assert.equal((await run(active,lost,defer(result.jobs),status)).total,0)
  }
 }
})

test('district withdrawal and later-day copy on one reference remain independent after an exact return',async()=>{
 const later={...extra,due:'2027-01-20'}
 const alert={...later,label:later.label+' WITHDRAWN'}
 for(const status of ['updated','failed']){
  const pending=await run([a,later,alert],[extra],{},status)
  assert.equal(pending.jobs.filter(j=>j.type==='missing').length,1)
  const active=[a,extra,later,alert]
  const restored=await run(active,[extra],{},status)
  assert.deepEqual(restored.jobs,(await run(active.toReversed(),[],{},status)).jobs)
  assert.ok(!restored.jobs.some(j=>j.type==='missing'))
  const notice=restored.jobs.find(j=>j.label===alert.label)
  assert.equal(notice.type,'verify date')
  assert.equal(notice.key,pending.jobs.find(j=>j.label===alert.label).key)
  const origin=restored.jobs.find(j=>j.feed==='kyjcps')
  const checks=status==='updated'?origin.indexChecks:origin.deadlineChecks
  assert.deepEqual(checks.filter(c=>c.href===extra.href).map(c=>c.due).sort(),[extra.due,later.due])
  assert.equal(origin.due,status==='updated'?district.due:null)
  assert.equal((await run(active,[extra],defer(restored.jobs),status)).total,0)
  const changed=await run([a,extra,later,{...alert,rev:'changed'}],[extra],defer(restored.jobs),status)
  assert.deepEqual(changed.jobs.map(j=>j.label),[alert.label])
 }
})

test('another state on the same district addendum path cannot clear a Kentucky loss or borrow its review',async()=>{
 const other={...extra,state:'TN',buyer:'Tennessee · verify issuer'}
 for(const status of ['failed','updated']){
  const baseline=await run([a],[extra],{},status)
  const prior=defer(baseline.jobs)
  const mixed=await run([a,other],[extra],{},status)
  const peer=mixed.jobs.find(j=>j.buyer===other.buyer)
  assert.equal(peer.type,'screen')
  assert.equal(peer.due,other.due)
  assert.deepEqual(mixed.jobs.filter(j=>j!==peer),baseline.jobs)
  assert.deepEqual((await run([other,a],[extra],prior,status)).jobs,[peer])
  const restored=await run([extra,other,a],[extra],{},status)
  assert.deepEqual(restored.jobs,(await run([a,other,extra],[],{},status)).jobs)
  assert.deepEqual(restored.jobs.find(j=>j.buyer===other.buyer),peer)
  assert.ok(!restored.jobs.some(j=>j.type==='missing'))
  const alert=await run([a,extra,{...other,label:other.label+' WITHDRAWN'}],[],defer(restored.jobs),status)
  assert.deepEqual(alert.jobs.map(j=>[j.buyer,j.type]),[[other.buyer,'verify date']])
 }
})
