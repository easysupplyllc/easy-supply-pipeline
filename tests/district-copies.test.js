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
