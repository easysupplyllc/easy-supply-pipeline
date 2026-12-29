import test from 'node:test'
import assert from 'node:assert/strict'
import {documentObject,targets,requiresReview,watchRecords} from '../src/market-watch.js'
import {snapshot} from '../src/pipeline.js'
import {watchWindow} from '../scripts/watch-window.mjs'

const stamp='2026-12-28T12:00:00.000Z'
const at='2026-12-28T12:04:00.000Z'
const row=(n,file,extra={})=>({id:'Test',revision:'v1',url:'https://example.org/'+file,n,
 checked:stamp,attempted:stamp,hash:'a'.repeat(64),failed:false,...extra})
const a=row(1,'a.pdf'),b=row(8,'b.pdf',{failed:true,changed:stamp,previous:'b'.repeat(64)})
const docs=[{...a,n:7},{...b,n:14}]
test('a link insertion moves only the displayed slot of exact watches, never a hold or a check',()=>{
 const prior=watchWindow(stamp,[[a,a],[b,b]],undefined,stamp).window
 for(const list of [[a,b],[b,a]]){
  const saved=structuredClone(list)
  const moved=watchRecords(list,docs)
  assert.deepEqual(list,saved)
  assert.deepEqual(moved,list.map(r=>({...r,n:r.n+6,observedSlot:r.n})))
  const pairs=docs.map(d=>[d,moved.find(r=>r.url===d.url)])
  assert.deepEqual(pairs.map(([,r])=>requiresReview(r,Date.parse(at))),[false,true])
  const {delta}=watchWindow(at,pairs,prior,stamp)
  assert.equal(delta.paired,0)
  assert.equal(delta.newerChecks,0)
  assert.equal(delta.added,2)
  assert.equal(delta.removed,2)
 }
 assert.deepEqual(watchRecords(docs,docs),docs)
 assert.deepEqual(watchRecords([a,b],[{...a,n:b.n},{...b,n:a.n}]),
  [{...a,n:b.n,observedSlot:a.n},{...b,n:a.n,observedSlot:b.n}])
})
test('watch slot changes require exact unambiguous identities on both sides',()=>{
 for(const patch of [{id:'Second'},{revision:'v2'},{url:a.url+'-other'},{kind:'listing'}]){
  assert.deepEqual(watchRecords([a],[{...docs[0],...patch}]),[a])
 }
 for(const n of [null,undefined,-1,'1',1.5]){
  const invalid={...a,n}
  assert.deepEqual(watchRecords([invalid],docs),[invalid])
 }
 for(const [input,current] of [
  [[a],[...docs,{...a,n:9}]],[[a,{...a,n:9}],docs],
  [[a,{...b,n:1}],docs],[[a,{...b,n:7}],[docs[0]]],
  [[a,b],[docs[0],{...docs[1],n:7}]]
 ])assert.deepEqual(watchRecords(input,current),input)
 const other={...a,id:'Second'}
 assert.deepEqual(watchRecords([a,other],docs),[{...a,n:7,observedSlot:1},other])
})
test('public read reconciles exact links without writing or refreshing a retained error',async()=>{
 const target=targets(snapshot.records,[],'').find(d=>!d.kind)
 const old={...target,n:target.n+100,attempted:stamp,failed:true,reason:'invalid document'}
 const saved={format:2,cursor:2,attempted:stamp,records:[old]}
 const read=()=>documentObject(new Request('https://watch.internal/read'),{get:async()=>structuredClone(saved)})
 const view=await (await read()).json()
 assert.deepEqual(view,await (await read()).json())
 assert.equal(view.attempted,stamp)
 assert.equal(view.cursor,2)
 const matching=view.records.filter(r=>r.id===target.id&&r.url===target.url&&r.revision===target.revision)
 assert.deepEqual(matching,[{...old,n:target.n,observedSlot:old.n}])
 assert.equal(requiresReview(matching[0]),true)
})

test('a deployment baseline may share a historical position with an independent stored watch only',()=>{
 const stored={...b,n:a.n}
 const original=structuredClone([a,stored,docs])
 for(const current of [docs,[a,docs[1]],[docs[0],stored]]){
  const [record,seed]=watchRecords([stored],current,[a])
  assert.deepEqual(record,{...stored,n:current[1].n,...current[1].n===stored.n?{}:{observedSlot:stored.n}})
  assert.deepEqual(seed,{...a,n:current[0].n,deploymentSeed:true,...current[0].n===a.n?{}:{observedSlot:a.n}})
  assert.equal(requiresReview(record,Date.parse(at)),true)
  assert.equal(requiresReview(seed,Date.parse(at)),false)
 }
 assert.deepEqual([a,stored,docs],original)
 // A stored observation wins over a baseline for the same link.
 assert.deepEqual(watchRecords([stored],docs,[a,b]),watchRecords([stored],docs,[a]))
 for(const current of [[docs[0]],[docs[1]],[docs[0],{...docs[1],kind:'listing'}],[docs[0],{...docs[1],n:7}]]){
  assert.deepEqual(watchRecords([stored],current,[a]),[stored,a])
 }
 assert.deepEqual(watchRecords([stored,a],docs),[stored,a])
 assert.deepEqual(watchRecords([],docs,[stored,a]),[stored,a])
})

test('two seed collisions survive partial rotation without refreshing a stale peer or hiding an ambiguous origin',()=>{
 const old='2026-12-27T12:00:00.000Z'
 const seeds=[row(0,'one.pdf',{checked:old,attempted:old}),row(2,'two.pdf')]
 const stored=[row(0,'three.pdf'),row(2,'four.pdf',{failed:true})]
 const current=[...seeds,...stored].map((r,i)=>({...r,n:i+4}))
 const pairs=rows=>current.map(d=>[d,rows.find(r=>r.url===d.url)])
 const next='2026-12-28T12:10:00.000Z'
 const repaired={...current[3],failed:false,checked:next,attempted:next}
 for(const list of [stored,stored.toReversed()])for(const baseline of [seeds,seeds.toReversed()]){
  const input=structuredClone({list,baseline,current})
  const rows=watchRecords(list,current,baseline)
  assert.deepEqual(rows.slice(2).map(r=>r.deploymentSeed),[true,true])
  assert.deepEqual(pairs(rows).map(([d,r])=>[d.n,r.n,r.observedSlot]),[[4,4,0],[5,5,2],[6,6,0],[7,7,2]])
  const prior=watchWindow(at,pairs(rows),undefined,stamp)
  const partial=watchRecords([stored[0],repaired],current,baseline)
  assert.deepEqual(pairs(partial).map(([,r])=>[!!r.deploymentSeed,requiresReview(r,Date.parse(next))]),
   [[true,true],[false,false],[false,false],[false,false]])
  const {delta}=watchWindow(next,pairs(partial),prior.window,next)
  assert.deepEqual([delta.paired,delta.leftReview,delta.stillHeld,delta.newerChecks],[4,1,1,1])
  const bad=[stored[0],{...repaired,n:0}]
  assert.deepEqual(watchRecords(bad,current,baseline),[...bad,...baseline])
  assert.deepEqual({list,baseline,current},input)
 }
})
