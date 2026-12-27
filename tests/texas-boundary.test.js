import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,dueAt} from '../src/network.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {partialTexas,texasFrame} from '../scripts/texas-audit.mjs'

const hour=3600000,at=Date.UTC(2026,11,27,11,47),tick=Math.floor(at/hour)
const boards=slots.filter(b=>b.format==='tx')
const active=boards.filter(b=>dueAt(b,tick))
const page=b=>Number(new URL(b.url).searchParams.get('page')||1)
const numbers=xs=>xs.map(page).sort((a,b)=>a-b)
function capture(advanced=[],missing=[],held=[],now=at+59000){
 const blocks=[]
 const rows=boards.filter(b=>!missing.includes(b)).map(b=>{
  const age=active.includes(b)&&!advanced.includes(b)?8:(tick-b.slot%8+8)%8
  const checked=new Date(at-age*hour+53000).toISOString()
  const listingKeys=[[b.key,'Buyer'],['Shared','Buyer']]
  blocks.push({key:b.key,state:'TX',checked,initial:false,stale:false,omitted:0,
   rows:listingKeys.map(([id,buyer])=>[id,'',buyer,'','',0,''])})
  return {...b,checked,attempted:checked,manualHold:held.includes(b),read:2,listed:3,items:[],
   listingKeys,pageLinks:{confirmed:page(b),highest:41},unchanged:advanced.includes(b),
   priorSample:{checked:new Date(Date.parse(checked)-8*hour).toISOString(),confirmed:page(b),listingKeys,read:2,listed:3}}
 })
 const coverage=combine(rows.reverse(),now,true)
 return [coverage,{blocks}]
}
const portal=coverage=>jurisdictionReport(coverage,'TX').states[0].portal
test('an intact previous rotation loses credit at :47 before the first shard returns',()=>{
 const before=capture([],[],[],at-1)
 assert.equal(portal(before[0]).status,'current')
 assert.equal(texasFrame(...before).confirmedPages,40)
 for(const advanced of [[],active.filter(b=>b.shard===0),active.slice(0,-1)]){
  const args=capture(advanced),[rows]=args,w=rows[0].sampleWindow
  assert.equal(portal(rows).status,'check')
  assert.equal(w.drift.comparable,false)
  assert.throws(()=>texasFrame(...args))
  assert.deepEqual(w.pending,numbers(active.filter(b=>!advanced.includes(b))))
  assert.deepEqual(partialTexas(...args).pending,w.pending)
  assert.equal(partialTexas(...args).settled.uniqueRows,41-w.pending.length)
 }
 const done=capture(active)
 assert.equal(done[0][0].sampleWindow.drift.comparable,true)
 assert.equal(texasFrame(...done).confirmedPages,40)
 assert.equal(portal(done[0]).feeds[0].sample.revalidated,active.length)
 assert.equal(partialTexas(...done).uniqueRows,41)
})
test('missing pages, held siblings and pending shards have disjoint evidence and no drift',()=>{
 const [a,b,c,...late]=active
 const args=capture([a],[b],[c]),[rows,dir]=args,w=rows[0].sampleWindow
 assert.equal(portal(rows).status,'check')
 assert.equal(w.drift.comparable,false)
 assert.throws(()=>texasFrame(...args))
 const partial=partialTexas(...args)
 assert.deepEqual(partial.missing,[page(b)])
 assert.deepEqual(partial.unavailable,[page(c)])
 assert.deepEqual(partial.pending,numbers(late))
 assert.deepEqual(partial.settled,{pages:36,rows:72,uniqueRows:37,repeated:35})
 assert.equal(partial.comparable,false)
 const stale=capture()[1].blocks.find(d=>d.key===b.key)
 dir.blocks.push(stale)
 assert.throws(()=>partialTexas(...args))
 dir.blocks.pop()
 for(const patch of [{missing:[]},{pending:[]},{pending:[page(c)]},{through:new Date(at-hour).toISOString()}])
  assert.throws(()=>partialTexas([{...rows[0],sampleWindow:{...w,...patch}}],dir))
})
test('a stale shard cannot be hidden by a forged end slot, omitted pending list or clock rollover',()=>{
 const args=capture(),[rows,dir]=args,w=rows[0].sampleWindow
 for(const patch of [{pending:[]},{through:new Date(at-hour).toISOString(),pending:[]},{through:undefined}]){
  const bad=[{...rows[0],sampleWindow:{...w,...patch}}]
  assert.equal(portal(bad).status,'check')
  assert.throws(()=>texasFrame(bad,dir))
  assert.throws(()=>partialTexas(bad,dir))
 }
 const done=capture(active),[tx]=done[0]
 const o=tx.observations.find(o=>o.key===active[0].key)
 o.health.nextCheck=new Date(at+16*hour).toISOString()
 assert.equal(portal(done[0]).status,'check')
 assert.throws(()=>texasFrame(...done))
 assert.throws(()=>partialTexas(...done))
})

test('timed holds and unresolved failures cannot carry rotation drift or page credit',()=>{
 const [bad]=active
 for(const patch of [{retryAt:new Date(at+9*hour).toISOString()},{failures:1}]){
  const [_,directory]=capture(active)
  const data=boards.map(b=>{
   const checked=directory.blocks.find(d=>d.key===b.key).checked
   const listingKeys=[[b.key,'Buyer'],['Shared','Buyer']]
   return {...b,checked,attempted:checked,read:2,listed:3,items:[],listingKeys,
    pageLinks:{confirmed:page(b),highest:41},...(b===bad?patch:{}),
    priorSample:{checked:new Date(Date.parse(checked)-8*hour).toISOString(),confirmed:page(b),listingKeys,read:2,listed:3}}
  })
  for(const time of [at+60000,at+4*hour,at+12*hour]){
   const rows=combine(data,time,true),w=rows[0].sampleWindow
   assert.ok(w.unavailable.includes(page(bad)))
   assert.equal(w.drift.comparable,false)
   assert.equal(portal(rows).status==='current',false)
   assert.throws(()=>texasFrame(rows,directory))
   const a=partialTexas(rows,directory)
   assert.equal(a.settledSample.pages,time<at+hour?39:time<at+5*hour?19:0)
   assert.equal(a.settledSample.unique,a.settledSample.pages?1+a.settledSample.pages:0)
  }
 }
})
test('cross-page identities count once across settled downloads and revalidations, excluding grace rows',()=>{
 const [a,b,c]=active
 const args=capture([a,b],[],[c]),[rows]=args,w=rows[0].sampleWindow
 const expected={pages:37,downloaded:35,revalidated:2,eligible:74,unique:38,repeated:36}
 assert.deepEqual(w.settled,expected)
 assert.deepEqual(partialTexas(...args).settledSample,expected)
 assert.equal(portal(rows).status,'check')
 const done=capture(active),[tx]=done[0]
 assert.deepEqual(partialTexas(...done).settledSample,portal(done[0]).feeds[0].sample)
 const obs=tx.observations.find(o=>o.key===a.key)
 for(const field of ['retrieval','health']){
  const saved=obs[field]
  for(const replacement of field==='retrieval'?['downloaded','unknown',null]:
   [{...saved,retryAt:saved.nextCheck},{...saved,failures:2}]){
   obs[field]=replacement
   assert.equal(portal(done[0]).status,'check')
   assert.throws(()=>partialTexas(...done))
   assert.throws(()=>texasFrame(...done))
  }
  obs[field]=saved
 }
 tx.sampleWindow.settled.unique++
 assert.throws(()=>partialTexas(...done))
 assert.throws(()=>texasFrame(...done))
 assert.equal(portal(done[0]).status,'check')
})
