// Offline Node capacity check, not a measurement of isolate RSS. Use a fresh
// process for each run: node --expose-gc scripts/bench-snapshots.mjs [copies]
import assert from 'node:assert/strict'
import worker,{ReviewLog} from '../src/worker.js'
import {slots,boardSeed,shards} from '../src/network.js'
import {verifyRotation} from './rotation.mjs'

const copies=Number(process.argv[2]??1)
assert.ok(Number.isInteger(copies)&&copies>=1&&copies<=30&&global.gc,'Use --expose-gc and 1..30 copies')
const batch=Array.from({length:shards},()=>new Map())
let rows=0,clipped=0
for(const b of slots){
 const map=batch[b.shard]
 map.set('board:'+b.key,{items:b.items,read:b.read,checked:b.checked,attempted:b.checked})
 const seed=boardSeed[b.key]
 if(!seed)continue
 const records=[]
 let size=0
 for(let i=0;i<copies;i++)for(const r of seed.rows){
  const row=i?[r[0]+'-'+i,...r.slice(1)]:r
  const bytes=Buffer.byteLength(JSON.stringify(row))+1
  if(bytes+size>115000){clipped++;continue}
  size+=bytes
  records.push(row)
 }
 rows+=records.length
 map.set('dir:'+b.key,{...seed,rows:records})
}
const env={PUBLIC_READ_ONLY:'true',REVIEW_LOG:{getByName(name){
 const store=batch[Number(name.match(/^notice-batches-v2-(\d+)$/)?.[1])]
 const storage={get:async()=>null,list:async({prefix})=>new Map(
  [...(store||[])].filter(([k])=>k.startsWith(prefix)))}
 const obj=new ReviewLog({storage},env)
 return {fetch:(url,opts)=>{
  assert.ok(!opts?.method||opts.method==='GET')
  return obj.fetch(new Request(url,opts))
 }}
}}}
globalThis.fetch=()=>{throw Error('Unexpected network call')}
console.log({boards:slots.length,daily:verifyRotation(slots).daily,copies,rows,clipped})
for(const path of ['coverage','work/all','directory']){
 global.gc()
 const before=process.memoryUsage()
 const response=await worker.fetch(new Request('https://example.org/api/'+path),env)
 assert.equal(response.status,200)
 if(path==='directory'&&process.argv.includes('--drain')){
  // Model downstream consumption without collecting a second full copy for the client.
  let bytes=0,chunks=0,largest=0
  for await(const chunk of response.body){
   bytes+=chunk.byteLength
   chunks++
   largest=Math.max(largest,chunk.byteLength)
  }
  const after=process.memoryUsage()
  assert.ok(chunks>1&&largest<bytes)
  console.log({path,bytes,chunks,largest,heapDelta:after.heapUsed-before.heapUsed,
   externalDelta:after.external-before.external,processPeakKiB:process.resourceUsage().maxRSS})
  continue
 }
 const bytes=await response.arrayBuffer()
 const after=process.memoryUsage()
 const body=JSON.parse(new TextDecoder().decode(bytes))
 if(path==='directory'){
  assert.ok(body.blocks.reduce((n,x)=>n+x.rows.length,0)>=rows)
  assert.ok(slots.every(b=>!boardSeed[b.key]||body.blocks.some(x=>x.key===b.key&&!x.initial)))
 }else if(path==='coverage')assert.equal(body.reduce((n,x)=>n+x.pages,0),slots.length)
 else assert.ok(body.feeds>0&&body.jobs.length===body.total)
 console.log({path,bytes:bytes.byteLength,heapDelta:after.heapUsed-before.heapUsed,
  externalDelta:after.external-before.external,processPeakKiB:process.resourceUsage().maxRSS})
}
