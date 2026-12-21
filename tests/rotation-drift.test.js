import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh} from '../src/network.js'
const pages=slots.filter(b=>b.format==='tx')
const at='2026-12-20T17:47:00Z',old='2026-12-20T09:47:00Z'
const data=(checked,ids)=>({checked,attempted:checked,listed:ids.length+1,read:ids.length,items:[],listingKeys:ids.map(k=>[k,'buyer'])})
const rows=pages.map(b=>{
 const tick=Date.parse(at)/3600000
 const time=h=>new Date((tick-(tick-b.slot)%8-h)*3600000).toISOString()
 return {...b,...data(time(0),[]),priorSample:data(time(8),[])}
})
const drift=xs=>combine(xs,Date.parse(at))[0].sampleWindow.drift
test('compare distinct notices, moves, persistent overlaps and tail, not unobserved pages',()=>{
 const xs=structuredClone(rows)
 for(const [key,a,b] of [['tx',['A','B'],['B','C']],['tx2',['B'],['B']],['tx40',['D'],['A','E']]])
  {const r=xs.find(r=>r.key===key);Object.assign(r,data(r.checked,b),{priorSample:data(r.priorSample.checked,a)})}
 assert.deepEqual(drift(xs.reverse()),{comparable:true,entered:2,left:1,moved:1,repeatedBoth:1,recurringPages:[1,2],tailIn:2,tailOut:1,tailListedDelta:1})
 assert.equal(drift(xs.slice(1)).comparable,false)
 assert.equal(drift(xs.map((x,i)=>i?x:{...x,failure:'layout'})).comparable,false)
 delete xs[0].priorSample
 assert.equal(drift(xs).comparable,false)
})
test('304 rolls prior evidence forward once; missed rotations discard it',async()=>{
 const b=pages[0],prev={...data(old,['A']),pageLinks:{confirmed:Number(new URL(b.url).searchParams.get('page')||1)},etag:'"one"',downloaded:old,priorSample:data(old,['B'])}
 const same=()=>new Response(null,{status:304})
 const r=await refresh(b,prev,at,same)
 assert.deepEqual(r.priorSample.listingKeys,[['A','buyer']])
 assert.equal(r.priorSample.priorSample,undefined)
 assert.equal((await refresh(b,prev,'2026-12-21T01:47:00Z',same)).priorSample,undefined)
})
