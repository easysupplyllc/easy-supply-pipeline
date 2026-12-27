import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh} from '../src/network.js'
const pages=slots.filter(b=>b.format==='tx')
const at='2026-12-20T17:47:00Z',old='2026-12-20T09:47:00Z'
const data=(checked,ids)=>({checked,attempted:checked,listed:ids.length+1,read:ids.length,items:[],listingKeys:ids.map(k=>[k,'buyer'])})
const rows=pages.map(b=>{
 const tick=Math.floor(Date.parse(at)/3600000)
 const time=h=>new Date((tick-(tick-b.slot)%8-h)*3600000+47*60000).toISOString()
 const confirmed=Number(new URL(b.url).searchParams.get('page')||1)
 return {...b,...data(time(0),[]),pageLinks:{confirmed},priorSample:{...data(time(8),[]),confirmed}}
})
const drift=xs=>combine(xs,Date.parse(at))[0].sampleWindow.drift
test('compare distinct notices, moves, persistent overlaps and tail, not unobserved pages',()=>{
 const xs=structuredClone(rows)
 for(const [key,a,b] of [['tx',['A','B'],['B','C']],['tx2',['B'],['B']],['tx40',['D'],['A','E']]])
  {const r=xs.find(r=>r.key===key);Object.assign(r,data(r.checked,b),{priorSample:{...data(r.priorSample.checked,a),confirmed:r.pageLinks.confirmed}})}
 assert.deepEqual(drift(xs.reverse()),{comparable:true,entered:2,left:1,moved:1,changedMembership:0,movedRepeated:0,repeatedBoth:1,becameRepeated:0,becameSingle:0,recurringPages:[1,2],tailIn:2,tailOut:1,tailListedDelta:1})
 assert.equal(drift(xs.slice(1)).comparable,false)
 assert.equal(drift(xs.map((x,i)=>i?x:{...x,failure:'layout'})).comparable,false)
 for(const patch of [{pageLinks:undefined},{pageLinks:{confirmed:999}},
   {priorSample:{...xs[0].priorSample,confirmed:undefined}},{attempted:old}]){
  assert.equal(drift([{...xs[0],...patch},...xs.slice(1)]).comparable,false)
 }
 delete xs[0].priorSample
 assert.equal(drift(xs).comparable,false)
})
test('304 rolls prior evidence forward once; missed rotations discard it',async()=>{
 const b=pages[0],prev={...data(old,['A']),pageLinks:{confirmed:Number(new URL(b.url).searchParams.get('page')||1)},etag:'"one"',downloaded:old,priorSample:data(old,['B'])}
 const same=()=>new Response(null,{status:304})
 const r=await refresh(b,prev,at,same)
 assert.deepEqual(r.priorSample.listingKeys,[['A','buyer']])
 assert.equal(r.priorSample.priorSample,undefined)
 assert.equal(r.priorSample.confirmed,prev.pageLinks.confirmed)
 assert.equal((await refresh(b,prev,'2026-12-21T01:47:00Z',same)).priorSample,undefined)
})
test('count distinct identities only on fully bound pages and preserve retained totals',()=>{
 const sample=structuredClone(rows).sort((a,b)=>a.pageLinks.confirmed-b.pageLinks.confirmed)
 const set=(n,ids,patch={})=>Object.assign(sample[n-1],data(sample[n-1].checked,ids),patch)
 set(1,['A','B'])
 set(2,['A','C'])
 set(3,['D'],{pageLinks:undefined})
 set(4,['E'],{pageLinks:{confirmed:5}})
 set(5,['F'],{failure:'layout'})
 set(6,['G','G'])
 set(7,['H'],{listed:0})
 set(8,['I'],{listingKeys:undefined})
 set(9,['J'],{attempted:old})
 const [tx]=combine(sample.slice(0,10).reverse(),Date.parse(at),true)
 const w=tx.sampleWindow
 assert.deepEqual(w.verified,{pages:[1,2,10],unbound:[3,4,6,7,8,9],uniqueRows:3})
 assert.deepEqual(w.unavailable,[5])
 assert.equal(w.current.uniqueRows,8)
 assert.equal(tx.pageRows,12)
 assert.equal(tx.status,'failed')
 assert.deepEqual(tx.observations.filter(o=>o.confirmed).map(o=>o.page),[10,8,7,6,2,1])
 assert.equal(combine(sample,Date.parse(at))[0].observations,undefined)
})

test('disjoint moves preserve overlapping and unchanged duplicate counts by buyer',()=>{
 const xs=structuredClone(rows).sort((a,b)=>a.pageLinks.confirmed-b.pageLinks.confirmed)
 for(const [i,r] of xs.entries()){
  const set=(s,keys)=>{
   s.listingKeys=keys.map(k=>k==='other'?['A','second']:[k,'buyer'])
   s.read=keys.length
   s.listed=10
  }
  set(r.priorSample,[['A','B','C','other'],['A','B','D'],['C','D'],[]][i]||[])
  set(r,[['B','C','other'],['C'],['A','B'],['A','D']][i]||[])
 }
 assert.deepEqual(drift(xs),{comparable:true,entered:0,left:0,moved:2,movedRepeated:2,
  changedMembership:2,repeatedBoth:3,becameRepeated:0,becameSingle:1,recurringPages:[],tailIn:0,tailOut:0,tailListedDelta:0})
})

test('duplicate transitions exclude repeated arrivals and departures and count identities once',()=>{
 const xs=structuredClone(rows)
 for(const row of xs){
  const n=row.pageLinks.confirmed
  const set=(r,keys)=>Object.assign(r,data(r.checked,keys||[]))
  set(row.priorSample,[['lost','grow','shrink'],['lost','shrink'],['jump','shrink'],['shrink']][n-1])
  set(row,[['new','grow'],['new','grow','jump'],['grow','shrink'],['jump']][n-1])
 }
 const expected={comparable:true,entered:1,left:1,moved:1,movedRepeated:1,changedMembership:2,
  becameRepeated:2,becameSingle:1,repeatedBoth:0,recurringPages:[],tailIn:0,tailOut:0,tailListedDelta:0}
 assert.deepEqual(drift(xs),expected)
 assert.deepEqual(drift(xs.reverse()),expected)
})
