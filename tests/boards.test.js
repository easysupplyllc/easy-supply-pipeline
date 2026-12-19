import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardObject} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {classify} from '../src/markets.js'
import worker from '../src/worker.js'
const at='2026-12-19T21:00:00Z'
const civic=slots.find(b=>b.format==='civic')
const html='<div class="bidTitle"><a href="bids.aspx?bidID=77">Bedding Items</a><strong>Bid No.</strong> ABC-123</span></div><div class="bidStatus">Status: Closes: Open 1/4/2027 11:00 AM</div>'
test('count independent sources, not Texas pages, and bound polling',()=>{
 const sources=combine(slots,Date.parse(at))
 assert.equal(sources.length,263)
 assert.equal(new Set(sources.map(b=>b.name)).size,263)
 assert.equal(sources.find(b=>b.key==='tx').pages,20)
 for(let h=0;h<8;h++)assert.ok(slots.filter(s=>s.slot%8===h).length<=40)
 assert.ok(slots.every(s=>s.url.startsWith('https://')))
})
test('short product titles, public codes and date-only close',()=>{
 for(const s of ['Clothing','Laundry Cleaning Supplies','Bedding Items','Personal Care Items','Mattresses','work boots','blanket material'])assert.ok(classify(s).length,s)
 assert.equal(classify('Rental and cleaning of officer uniforms').length,0)
 const row=parseBoard(civic,html).items[0]
 assert.equal(row.id,'ABC-123')
 assert.equal(row.due,'2027-01-04')
 assert.equal(new URL(row.href).origin,new URL(civic.url).origin)
 assert.throws(()=>parseBoard(civic,'login required'))
 assert.equal(parseBoard(civic,'There are no open bid postings at this time.').read,0)
})
test('last good notice survives errors and changes go to review',async()=>{
 const ok=await refresh(civic,null,at,async()=>new Response(html))
 const fail=await refresh(civic,ok,at,async()=>new Response('challenge'))
 assert.equal(fail.failure,'layout')
 assert.deepEqual(fail.items,ok.items)
 const next=await refresh(civic,fail,at,async()=>new Response(html.replace('1/4/','1/5/')))
 assert.deepEqual(next.changes[0].revised,['ABC-123'])
 const gone=await refresh(civic,next,at,async()=>new Response('There are no open bid postings at this time.'))
 assert.equal(gone.missing.items[0].id,'ABC-123')
})
test('no arbitrary target, external write or silent offline',async()=>{
 const call=(method,env)=>worker.fetch(new Request('https://example.org/api/coverage',{method}),env)
 assert.equal((await call('GET',{})).status,403)
 assert.equal((await call('POST',{PUBLIC_READ_ONLY:'true'})).status,405)
 assert.ok((await (await call('GET',{PUBLIC_READ_ONLY:'true'})).json()).every(x=>x.status==='failed'))
 const r=await boardObject(new Request('https://boards.internal/0'),{list:()=>new Map()})
 assert.deepEqual(await r.json(),{shard:0,updates:{}})
})
test('eight simulated hours cover all pages once even with repeated scheduler calls',async()=>{
 const {scheduleBoards,network}=await import('../src/network.js')
 const {ReviewLog}=await import('../src/worker.js')
 const db=new Map(),requests=[],origin=Date.now(),clock=Date.now,old=globalThis.fetch
 const env={REVIEW_LOG:{getByName(n){
  if(!db.has(n))db.set(n,new Map())
  const data=db.get(n),storage={list:()=>new Map(data),put:(k,v)=>data.set(k,structuredClone(v))}
  return {fetch:(url,opts)=>new ReviewLog({storage},env).fetch(new Request(url,opts))}
 }}}
 try{
  globalThis.fetch=async url=>{requests.push(url);return new Response('unavailable',{status:503})}
  for(let h=0;h<8;h++){
   Date.now=()=>origin+h*3600000
   const start=requests.length
   await scheduleBoards(env)
   await scheduleBoards(env)
   assert.ok(requests.slice(start).filter(u=>u.includes('txsmartbuy')).length<=3)
  }
  assert.equal(requests.length,slots.length)
  assert.equal(new Set(requests).size,slots.length)
  const data=await network(env)
  assert.ok(data.every(s=>s.status==='failed'))
  assert.equal(data.reduce((n,s)=>n+s.read,0),slots.reduce((n,s)=>n+s.read,0))
 }finally{globalThis.fetch=old;Date.now=clock}
})
