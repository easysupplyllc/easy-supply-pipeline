import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardObject,combine,dueAt} from '../src/network.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {prepare} from '../public/trades.js'
import {plan} from '../src/work.js'

const ut=slots.find(b=>b.key==='bfutah')
const phase=slots.filter(b=>b.shard===ut.shard&&b.format==='bonfire'&&dueAt(b,1))
const listing={ProjectID:'12345',ProjectName:'Janitorial Supplies',ReferenceID:'EX-12345',ProjectVisibilityID:'1',DateClose:'2027-01-19 17:00:00'}
const body=()=>Response.json({success:1,payload:{projects:[listing]}})
const tick=hour=>Date.UTC(2027,0,1,hour,47)
const iso=hour=>new Date(tick(hour)).toISOString()
const gate='pause:bonfirehub.com'
async function exercise(callback){
 const db=new Map(),clock=Date.now,old=globalThis.fetch
 const store={get:k=>Array.isArray(k)?new Map(k.map(x=>[x,db.get(x)])):db.get(k),
  put:data=>Object.entries(structuredClone(data)).forEach(([k,v])=>db.set(k,v))}
 const run=async(hour,reply)=>{
  const calls=[]
  Date.now=()=>tick(hour)
  globalThis.fetch=async url=>{calls.push(url);return reply(url)}
  await boardObject(new Request('https://boards.internal/21',{method:'POST'}),store)
  return calls
 }
 try{await callback(db,run)}finally{Date.now=clock;globalThis.fetch=old}
}
const limited=()=>new Response(null,{status:429,headers:{'Retry-After':'14400'}})
const origin='board:'+ut.key
const current=db=>combine([{...ut,...db.get(origin)}],Date.now())
const priority=db=>combine([{...ut,...db.get(origin)}],Date.now(),true)[0].recoveryOrder
const state=db=>jurisdictionReport(current(db),'UT').states[0].portal.status

test('a deferred statewide check gets the first eligible visit after the shared hold',()=>exercise(async(db,run)=>{
 // Public platform order and directory order stay fixed in normal cycles.
 assert.deepEqual(await run(1,body),phase.map(b=>b.url))
 assert.equal(state(db),'current')
 const saved=db.get('dir:'+ut.key)
 const first=await run(6,limited)
 assert.equal(first.filter(url=>new URL(url).hostname.endsWith('.bonfirehub.com')).length,1)
 assert.equal(db.get(gate).retryAt,iso(10))
 assert.deepEqual(await run(9,body),[])
 assert.equal(db.get(origin).failure,'host cooldown')
 assert.equal(db.get(origin).attempted,iso(1))
 assert.equal(state(db),'check')
 assert.deepEqual(db.get('dir:'+ut.key).rows,saved.rows)
 assert.equal(priority(db),'first eligible platform visit')
 assert.equal(current(db)[0].recoveryOrder,undefined)
 // A second 429 must stop the group immediately, even after reordering.
 const recovered=await run(17,url=>url===ut.url?body():limited())
 assert.deepEqual(recovered,[ut.url,phase[0].url])
 assert.equal(db.get(gate).retryAt,iso(21))
 assert.equal(state(db),'current')
 const block={...db.get('dir:'+ut.key),key:ut.key,state:'UT',name:ut.name,initial:false,stale:false}
 assert.equal(priority(db),undefined)
 assert.equal(block.checked,iso(17))
 assert.equal(block.rows.filter(r=>!r[6]).length,1)
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(Date.now()))
 assert.deepEqual(cards.filter(c=>c.id===listing.ReferenceID).map(c=>c.status),['Import match'])
 const jobs=async receipts=>(await plan(current(db),{records:[]},[],[],iso(17),receipts)).jobs.filter(j=>j.feed===ut.key&&j.id===listing.ReferenceID)
 const q=await jobs({})
 assert.deepEqual(q.map(j=>[j.type,j.id,j.href]),[['screen',listing.ReferenceID,cards.find(c=>c.id===listing.ReferenceID).url]])
 assert.equal((await jobs({[q[0].key]:iso(30)})).length,0)
 assert.deepEqual(await run(25,body),phase.map(b=>b.url))
}))
test('state priority never overrides a platform, manual or individual pause',async()=>{
 for(const key of [gate,'pause:utah.bonfirehub.com',origin])for(const hold of [{manualHold:true},{retryAt:iso(20)}]){
  await exercise(async(db,run)=>{
   db.set(gate,{retryAt:iso(10)})
   assert.deepEqual(await run(9,body),[])
   db.set(key,{...db.get(key),...hold})
   const calls=await run(17,body)
   assert.deepEqual(calls,key===gate?[]:phase.filter(b=>b!==ut).map(b=>b.url))
   assert.equal(state(db),'check')
   assert.equal(db.get(origin).attempted,null)
  })
 }
})
