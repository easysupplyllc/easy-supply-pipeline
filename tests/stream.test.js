import test from 'node:test'
import assert from 'node:assert/strict'
import {directory} from '../src/directory.js'
import {slots,shards} from '../src/network.js'
import {prepare} from '../public/trades.js'
import worker from '../src/worker.js'

function storage(){
 const reads=[]
 const checked=new Date().toISOString()
 const env={PUBLIC_READ_ONLY:'true',REVIEW_LOG:{getByName(name){
  return {async fetch(url,opts){
   assert.equal(opts?.method||'GET','GET')
   reads.push(name)
   if(name==='pipeline')return Response.json({choices:[]})
   if(!name.startsWith('notice-batches'))return Response.json(null)
   const shard=Number(new URL(url).pathname.slice(1))
   const updates={}
   for(const b of slots.filter(b=>b.shard===shard)){
    const row=[b.key,'Crème "special" 🛒','Agency','','https://example.org',1,'','','']
    updates['dir:'+b.key]={checked,rows:Array(20).fill(row)}
   }
   if(shard===2)throw Error('offline')
   if(shard===3)return Response.json({shard:0,updates})
   if(shard===4)return Response.json({shard,updates},{status:503})
   return Response.json({shard,updates})
  }}
 }}}
 return {env,reads}
}
test('directory waits for demand, cancellation stops reads, HEAD skips storage',async()=>{
 const {env,reads}=storage()
 const res=await worker.fetch(new Request('https://example.org/api/directory',{method:'HEAD'}),env)
 assert.equal(res.body,null)
 const reader=directory(env).body.getReader()
 assert.deepEqual(reads,[])
 assert.ok((await reader.read()).value.length>=32768)
 await reader.cancel()
 assert.deepEqual(reads,['notice-batches-v2-0','notice-batches-v2-1'])
})
test('partial outage preserves every page exactly once and isolates stale seeds',async()=>{
 const {env,reads}=storage()
 const response=await worker.fetch(new Request('https://example.org/api/directory'),env)
 assert.match(response.headers.get('cache-control'),/no-store/)
 assert.equal(response.headers.get('content-type'),'application/json')
 const data=await response.json()
 assert.ok(data.decisions)
 assert.equal(reads.length,shards+7)
 assert.equal(data.blocks.length,slots.length+6)
 assert.equal(new Set(data.blocks.map(b=>b.key)).size,data.blocks.length)
 for(const b of data.blocks.filter(b=>b.order<slots.length)){
  const slot=slots[b.order]
  assert.equal(b.key,slot.key)
  const down=[2,3,4].includes(slot.shard)
  assert.equal(b.initial,down)
  assert.equal(b.stale,down)
  if(!down)assert.equal(b.rows[0][1],'Crème "special" 🛒')
 }
})
test('equal timestamps keep original precedence across shard boundaries and old responses',()=>{
 const blocks=['First','Second'].map((name,order)=>({name,order,checked:'2026-12-20',rows:[['A',name,'Buyer','','https://example.org',1,'','','']]}))
 const before=prepare({blocks:blocks.map(({order,...b})=>b),tracker:[]})
 assert.equal(before[0].label,'First')
 assert.deepEqual(prepare({blocks:blocks.reverse(),tracker:[]}),before)
})
