import test from 'node:test'
import assert from 'node:assert/strict'
import {dispatchShards,boardObject,combine,slots,dueAt} from '../src/network.js'
import {holdObject} from '../src/feed-health.js'
import {auditTick} from '../scripts/cycle-audit.mjs'

const tick='2026-12-20T18:47:00.000Z',start=Date.parse(tick)
const searchesAt=t=>slots.filter(b=>b.format==='gc'&&dueAt(b,Math.floor(t/3600000)))
const boards=searchesAt(start)
const rotation=[...new Set([...boards,...searchesAt(start+8*3600000)])]
const html='<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/1.htm">Paper towels (ABC123)</a><strong>Texas</strong>Posted:</span> 12/20/2026< Due:</span> 01/05/2027<'
function fixture(t){
 const db=new Map(),holds=new Map()
 const storage=m=>({
  get:k=>Array.isArray(k)?new Map(k.map(key=>[key,m.get(key)])):m.get(k),
  put:data=>Object.entries(data).forEach(([k,v])=>m.set(k,v))
 })
 let now=start
 const calls=[],answers=[]
 t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async url=>{
  // Independent municipalities also run on these shards. They never
  // consume an index response or count against the shared host pause.
  if(new URL(url).hostname!=='www.governmentcontracts.us')return new Response('unrelated')
  calls.push(url)
  const a=answers.shift()
  if(a==='slow'||a==='fast'){
   now+=a==='slow'?16000:5
   throw new DOMException('private','TimeoutError')
  }
  if(a==='deny')return new Response(null,{status:429,headers:{'Retry-After':'99000'}})
  return new Response(a==='layout'?'unrecognized':html)
 })
 const env={REVIEW_LOG:{getByName:()=>({fetch:(url,opts)=>holdObject(new Request(url,opts),storage(holds))})}}
 const run=async()=>{
  for(const shard of new Set(boards.map(b=>b.shard)))
   await boardObject(new Request('https://boards.internal/'+shard,{method:'POST'}),storage(db),env)
 }
 const snap=()=>combine(boards.map(b=>({...b,...db.get('board:'+b.key)})),now,true)
 return {db,calls,answers,run,snap,holds,storage,env,setCycle:n=>{now=start+n*8*3600000},advance:()=>{now=start+8*3600000}}
}
test('slow index incident defers siblings across objects, retains pending records, resumes on rotation',async t=>{
 const {db,calls,answers,run,snap,advance,setCycle,holds}=fixture(t)
 const previous=new Date(start-8*3600000).toISOString()
 const memory={items:[{id:'pending'}],overflow:2}
 for(const b of boards){
  db.set('board:'+b.key,{attempted:previous,checked:previous,read:b.read,items:b.items,missing:memory,changes:[]})
  db.set('dir:'+b.key,{rows:[['pending']],checked:previous})
 }
 answers.push('slow','slow')
 const before=snap()
 await run()
 const after=snap()
 assert.equal(calls.length,2)
 assert.equal(holds.get('pause').retryAt,new Date(start+932000).toISOString())
 const report=auditTick(tick,before,after).pageAudit
 assert.equal(report.observed,2)
 assert.equal(report.failed.length,2)
 assert.equal(report.held.length,boards.length-2)
 assert.deepEqual(report.missing,[])
 for(const [i,b] of boards.entries()){
  const r=db.get('board:'+b.key)
  assert.equal(r.attempted,i<2?tick:previous)
  assert.equal(r.failures,i<2?1:0)
  assert.equal(r.checked,previous)
  assert.deepEqual(r.items,b.items)
  assert.deepEqual(r.missing,memory)
  assert.deepEqual(db.get('dir:'+b.key),{rows:[['pending']],checked:previous,failed:true})
 }
 await run()
 assert.equal(calls.length,2)
 advance()
 await run()
 const returning=searchesAt(start+8*3600000)
 assert.deepEqual(new Set(calls.slice(2)),new Set(returning.map(b=>b.url)))
 assert.equal(calls.length,returning.length+2)
 for(const b of boards.filter(b=>!returning.includes(b))){
  assert.equal(db.get('board:'+b.key).checked,previous)
  assert.deepEqual(db.get('board:'+b.key).missing,memory)
 }
 setCycle(2)
 await run()
 assert.equal(calls.length,returning.length+2+boards.length)
 assert.deepEqual(new Set(calls.slice(2+returning.length)),new Set(boards.map(b=>b.url)))
 assert.equal(snap()[0].refreshed,boards.length)
 assert.equal(snap()[0].health.condition,'current')
})
test('isolated, short or interrupted timeouts do not suppress searches',async t=>{
 const {calls,answers,run,holds}=fixture(t)
 answers.push('slow','layout','slow','fast','slow','ok','slow')
 await run()
 assert.equal(calls.length,boards.length)
 assert.equal(holds.size,0)
})
test('server delay remains authoritative after an isolated timeout',async t=>{
 const {calls,answers,run,holds,advance}=fixture(t)
 answers.push('slow','deny')
 await run()
 advance()
 await run()
 assert.equal(calls.length,2)
 assert.equal(holds.get('pause').retryAt,new Date(start+99000000).toISOString())
})

test('eligible deferred searches get a turn across both serialized shards during recurring outages',async t=>{
 const {calls,answers,storage,env,setCycle}=fixture(t)
 // Separate storage per object. Only the host coordinator is shared.
 const shards=new Map()
 for(let cycle=0;cycle<4;cycle++){
  setCycle(cycle)
  answers.push('slow','slow')
  await dispatchShards(Math.floor(Date.now()/3600000),async id=>{
   if(!shards.has(id))shards.set(id,new Map())
   await boardObject(new Request('https://boards.internal/'+id,{method:'POST'}),storage(shards.get(id)),env)
  },[],rotation)
  assert.equal(calls.length,2*(cycle+1))
 }
 assert.deepEqual(new Set(calls),new Set(rotation.map(b=>b.url)))
 assert.equal(shards.size,2)
})

test('every 16h query can lead its host on one of two successive eligible turns',async()=>{
 const searches=slots.filter(b=>b.format==='gc')
 for(let h=0;h<16;h++){
  const first=[]
  for(const tick of [h,h+16]){
   const order=[]
   await dispatchShards(tick,async shard=>order.push(shard),[],searches)
   assert.equal(order.length,2)
   first.push(order[0])
  }
  assert.deepEqual(new Set(first),new Set(searches.filter(b=>dueAt(b,h)).map(b=>b.shard)))
 }
})

test('mixed shards keep each index query eligible while independent issuer reads continue during host pauses',async t=>{
 const inventory=slots.filter(b=>[20,24].includes(b.shard))
 const lookup=new Map(inventory.map(b=>[b.url,b]))
 let now=start
 t.mock.method(Date,'now',()=>now)
 const attempted=new Set(),seen=[]
 t.mock.method(globalThis,'fetch',async url=>{
  const b=lookup.get(url)
  assert.ok(b)
  seen.push(b.key)
  if(b.format!=='gc')return new Response('layout')
  attempted.add(b.key)
  now+=16000
  throw new DOMException('timeout','TimeoutError')
 })
 const store=()=>{
  const db=new Map()
  return {get:k=>Array.isArray(k)?new Map(k.map(key=>[key,db.get(key)])):db.get(k),
   put:data=>Object.entries(data).forEach(([k,v])=>db.set(k,v))}
 }
 const missed=[]
 for(let phase=0;phase<32;phase++){
  const holds=store(),db=new Map([[20,store()],[24,store()]])
  const env={REVIEW_LOG:{getByName:()=>({fetch:(url,opts)=>holdObject(new Request(url,opts),holds)})}}
  attempted.clear()
  const expected=new Set()
  for(let cycle=0;cycle<8;cycle++){
   now=start+(phase+8*cycle)*3600000
   const tick=Math.floor(now/3600000)
   seen.length=0
   const due=inventory.filter(b=>dueAt(b,tick))
   for(const b of due)if(b.format==='gc')expected.add(b.key)
   await dispatchShards(tick,async id=>{
    await boardObject(new Request('https://boards.internal/'+id,{method:'POST'}),db.get(id),env)
   },[],inventory)
   const queries=seen.filter(key=>key.startsWith('gc'))
   // A lone timeout on the first shard does not trip its breaker.
   // Two consecutive slow requests on either shard must stop the rest.
   const shard=key=>due.find(b=>b.key===key).shard
   assert.ok(queries.length<=3)
   if(queries.length>2)assert.notEqual(shard(queries[0]),shard(queries[1]))
   if(!cycle)for(const b of due)if(b.format!=='gc')assert.equal(seen.filter(key=>key===b.key).length,1)
  }
  for(const key of expected)if(!attempted.has(key))missed.push([phase,key])
 }
 assert.deepEqual(missed,[])
})
