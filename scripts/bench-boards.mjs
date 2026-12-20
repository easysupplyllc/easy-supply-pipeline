// Offline I/O benchmark. Model distributed objects and eight rotations without calling issuers.
// Usage: node scripts/bench-boards.mjs [latency-ms]
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {slots,runBatch,dispatchShards,shards,dueAt} from '../src/network.js'
const latency=Number(process.argv[2]??100)
if(!Number.isInteger(latency)||latency<1||latency>2000)throw Error('Use 1 to 2000 ms')
async function test(jobs,width,bounded=false){
 let running=0,peak=0
 const seen=new Set()
 const start=performance.now()
 for(let h=0;h<8;h++){
  const due=jobs.filter(b=>dueAt(b,h))
  const send=i=>runBatch(due.filter(b=>b.shard===i),async b=>{
   assert.ok(!seen.has(h+b.key))
   seen.add(h+b.key)
   peak=Math.max(++running,peak)
   await sleep(latency)
   running--
  },width)
  if(bounded)await dispatchShards(h,send)
  else await Promise.all(Array.from({length:shards},(_,i)=>send(i)))
 }
 assert.equal(seen.size,jobs.reduce((n,b)=>n+8/(b.every||8),0))
 const ms=performance.now()-start
 return {pages:seen.size,bounded,width,peak,ms:Math.round(ms),pagesPerSecond:Math.round(seen.size*1000/ms)}
}
const results=[]
for(const jobs of [slots.slice(0,290),slots])for(const width of [1,4])results.push(await test(jobs,width))
results.push(await test(slots,4,true))
console.log('Fixed latency in ms',latency)
console.table(results)
