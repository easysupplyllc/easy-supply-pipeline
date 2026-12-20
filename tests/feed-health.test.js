import test from 'node:test'
import assert from 'node:assert/strict'
import {boardHealth,category,cooldown,paused} from '../src/feed-health.js'
import {boardObject,combine,refresh,slots} from '../src/network.js'
import {runFeed,publicFeed} from '../src/market-store.js'
import {feeds} from '../src/markets.js'
const b=slots.find(x=>x.format==='civic')
const at='2026-12-20T00:47:00.000Z',start=Date.parse(at)
const later=h=>new Date(start+h*3600000).toISOString()
test('honor numeric and HTTP-date holds, bound fallback, never retry unbounded durations',()=>{
 for(const retry of ['90000',new Date(later(25)).toUTCString()]){
  const state=cooldown('HTTP 429',null,at,retry)
  assert.equal(state.retryAt,later(25))
  assert.ok(paused(state,start+24*3600000))
  assert.ok(!paused(state,start+25*3600000))
 }
 assert.equal(cooldown('HTTP 403',{failures:30},at,'bad').retryAt,later(168))
 assert.equal(cooldown('HTTP 503',null,at,'bogus').retryAt,later(0.5))
 assert.ok(cooldown('HTTP 429',null,at,'99999999999999').manualHold)
})
test('challenge, restricted, invalid layout and empty are distinct, preserve last success and clear after recovery',async()=>{
 const empty='There are no open bid postings at this time.'
 const ok=await refresh(b,null,at,async()=>new Response(empty))
 assert.equal(boardHealth({...b,...ok},start).condition,'empty')
 const first=await refresh(b,ok,later(8),async()=>new Response('<title>Just a moment...</title>'+empty))
 assert.equal(first.failure,'challenge')
 assert.equal(first.checked,at)
 assert.equal(first.retryAt,later(32))
 const denied=await refresh(b,first,later(32),async()=>new Response(null,{status:403}))
 assert.equal(denied.retryAt,later(80))
 const health=boardHealth({...b,...denied},Date.parse(later(33)))
 assert.equal(health.condition,'restricted')
 assert.equal(health.stale,true)
 assert.equal(health.lastSuccess,at)
 assert.ok(health.nextCheck>=later(80)&&health.nextCheck<later(88))
 const recovered=await refresh(b,denied,later(88),async()=>new Response(empty))
 assert.equal(recovered.failure,undefined)
 assert.equal(recovered.retryAt,undefined)
 assert.equal(boardHealth({...b,...recovered},Date.parse(later(88))).failures,0)
 assert.equal(category('layout'),'layout')
 assert.equal(category('HTTP 503'),'transient')
})
test('multiple page failures remain attributable with original timestamps',()=>{
 const pair=slots.filter(x=>x.format==='tx').slice(0,2)
 const [s]=combine(pair.map((v,i)=>({...v,checked:later(i),failure:i?'layout':'HTTP 429'})),start)
 assert.deepEqual(s.failuresByPage.map(p=>p.condition),['rate_limit','layout'])
 assert.equal(s.health.condition,'mixed')
 assert.equal(s.failuresByPage[0].lastSuccess,at)
})
test('durable host hold survives next rotation without synthetic attempts',async()=>{
 const db=new Map(),old=globalThis.fetch,clock=Date.now
 const store={get:k=>Array.isArray(k)?new Map(k.map(key=>[key,db.get(key)])):db.get(k),put:data=>Object.entries(data).forEach(([k,v])=>db.set(k,v))}
 const run=()=>boardObject(new Request('https://boards.internal/21',{method:'POST'}),store)
 let calls=0
 try{
  Date.now=()=>start
  globalThis.fetch=async()=>{calls++;return new Response(null,{status:429,headers:{'Retry-After':'90000'}})}
  await run()
  Date.now=()=>start+3600000
  await run()
  assert.equal(calls,1)
  const deferred=[...db.values()].find(r=>r.failure==='host cooldown')
  assert.equal(deferred.attempted,null)
  assert.equal(deferred.retryAt,later(25))
  Date.now=()=>start+26*3600000
  await run()
  assert.equal(calls,2)
 }finally{Date.now=clock;globalThis.fetch=old}
})
test('core delayed retries and scheduled retries respect the same hold and then recover',async()=>{
 const f=feeds.find(x=>x.key==='fed'),db=new Map()
 db.set('market',{current:{read:1,matched:1,items:[],hash:'old',checked:later(-12)}})
 const store={get:k=>db.get(k),put:(k,v)=>db.set(k,v)}
 let calls=0
 const fetcher=async()=>++calls===1?new Response(null,{status:429,headers:{'Retry-After':'86400'}}):
  Response.json({results:[{'Award ID':'ABCD','Start Date':'2026-12-15',Description:'Promotional items'}]})
 const state=await runFeed(store,f,at,fetcher)
 assert.equal(publicFeed(f,state,at).health.nextCheck,'2026-12-21T10:47:00.000Z')
 await runFeed(store,f,later(1),fetcher,true)
 await runFeed(store,f,later(12),fetcher)
 assert.equal(calls,1)
 const good=await runFeed(store,f,later(34),fetcher)
 assert.equal(calls,2)
 assert.equal(publicFeed(f,good,later(34)).health.condition,'current')
 assert.equal(good.failures,0)
})
test('shared origin denial pauses a separate scheduled object, never shortens hold, unrelated hosts proceed',async()=>{
 const {ReviewLog}=await import('../src/worker.js')
 const {hostGate}=await import('../src/feed-health.js')
 const objects=new Map()
 const env={REVIEW_LOG:{getByName(name){
  if(!objects.has(name)){
   const db=new Map(),storage={get:k=>db.get(k),put:d=>Object.entries(d).forEach(([k,v])=>db.set(k,v))}
   const obj=new ReviewLog({storage},env)
   objects.set(name,{fetch:(url,opts)=>obj.fetch(new Request(url,opts))})
  }
  return objects.get(name)
 }}}
 const f=feeds.find(f=>f.key==='sc')
 const sibling=slots.find(x=>x.format==='scmore')
 const now=Date.now(),pause=new Date(now+36000000).toISOString()
 const gate=hostGate(env,sibling.url)
 assert.equal(await gate(),null)
 await gate({retryAt:pause})
 await gate({retryAt:new Date(now+60000).toISOString()})
 const db=new Map(),storage={get:k=>db.get(k),put:(k,v)=>db.set(k,v)}
 let calls=0
 const held=await runFeed(storage,f,new Date(now).toISOString(),async()=>{calls++},false,env)
 assert.equal(calls,0)
 assert.equal(held.reason,'host cooldown')
 assert.equal(held.retryAt,pause)
 assert.equal(await hostGate(env,'https://www.txsmartbuy.gov/')(),null)
})
test('only fixed diagnostics survive a bad listing, with page and stage attribution',async()=>{
 const ion=slots.find(x=>x.format==='ion')
 const text='<title>Login confidential</title> confidential'
 const next=await refresh(ion,null,at,async url=>url===ion.url?
  new Response('<a href="SourcingEvents.aspx?e=confidential" aria-label="Current Bids">'):
  new Response(text,{headers:{'content-type':'text/html; confidential'}}))
 const [s]=combine([{...ion,...next}],start)
 assert.deepEqual(s.failuresByPage[0].diagnostic,{status:200,page:2,stage:'parser',media:'html',title:'login',bytes:Buffer.byteLength(text)})
 assert.doesNotMatch(JSON.stringify(next),/confidential/)
 assert.equal(next.failure,'layout')
 const ok=await refresh(b,next,later(8),async()=>new Response('There are no open bid postings at this time.'))
 assert.equal(ok.diagnostic,undefined)
 assert.equal(ok.failure,undefined)
})
test('chunked oversized or partial listings never advance a successful check',async()=>{
 let cancelled=false
 const data=new ReadableStream({pull(c){c.enqueue(new Uint8Array(500000))},cancel(){cancelled=true}})
 const bad=await refresh(b,null,at,async()=>new Response(data))
 assert.equal(bad.failure,'large')
 assert.equal(bad.diagnostic.bytes,2000000)
 assert.equal(bad.diagnostic.overLimit,true)
 assert.ok(cancelled)
 const partial=await refresh(b,null,at,async()=>new Response('There are no open bid postings at this time.',{status:206}))
 assert.equal(partial.failure,'HTTP 206')
 assert.equal(partial.checked,b.checked)
 assert.equal(partial.diagnostic.stage,'headers')
 const redirect=await refresh(b,null,at,async()=>new Response(null,{status:302,headers:{location:'https://example.org/private'}}))
 assert.equal(redirect.diagnostic.status,302)
 assert.doesNotMatch(JSON.stringify(redirect),/example.org/)
})
test('rotating shards bound fanout, serialize shared origins and drain after a shard failure',async()=>{
 const {dispatchShards,dueAt}=await import('../src/network.js')
 for(let h=0;h<8;h++){
  const due=slots.filter(b=>dueAt(b,h))
  const hosts=new Set(),seen=new Set()
  let running=0,peak=0
  await assert.rejects(dispatchShards(h,async id=>{
   assert.ok(!seen.has(id))
   seen.add(id)
   const group=new Set(due.filter(b=>b.shard===id).map(b=>new URL(b.url).hostname))
   for(const host of group){assert.ok(!hosts.has(host));hosts.add(host)}
   peak=Math.max(peak,++running)
   await new Promise(resolve=>setTimeout(resolve,1))
   running--
   for(const host of group)hosts.delete(host)
   if(id===due[0].shard)throw Error('outage')
  }),e=>e.errors?.length===1&&e.errors[0].message==='outage')
  assert.deepEqual(seen,new Set(due.map(b=>b.shard)))
  assert.ok(peak>1&&peak<=6)
 }
})
