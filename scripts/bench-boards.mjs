// Offline I/O benchmark. Model distributed objects over one full 64-hour rotation without calling issuers.
// Usage: node scripts/bench-boards.mjs [latency-ms]
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {placeCounty,verifyRotation,limits,capacity} from './rotation.mjs'
import {feeds} from '../src/markets.js'
import {slots,runBatch,dispatchShards,shards,dueAt} from '../src/network.js'
const hours=64
export function expectedDispatches(jobs,core=[]){
 // Audit each phase and key independently of dueAt. An eight-hour
 // average cannot test 16-hour partners or a 64-hour deadline index.
 const pending=new Set()
 function expect(key,h){
  const event=h+':'+key
  assert.ok(!pending.has(event),'Duplicate scheduled source '+event)
  pending.add(event)
 }
 for(const b of jobs){
  const period=b.every??8
  assert.ok(Number.isInteger(period)&&period>0&&hours%period===0)
  assert.ok(Number.isInteger(b.slot)&&b.slot>=0)
  for(let h=b.slot%period;h<hours;h+=period)expect(b.key,h)
 }
 for(const f of core)for(let h=0;h<hours;h++)expect(f.key,h)
 return pending
}
export async function benchmark(jobs,width,bounded=false,core=[],delay=async()=>{}){
 let running=0,peak=0
 const pending=expectedDispatches(jobs,core)
 const tasks=pending.size
 const start=performance.now()
 for(let h=0;h<hours;h++){
  const due=jobs.filter(b=>dueAt(b,h))
  const send=i=>runBatch(typeof i==='number'?due.filter(b=>b.shard===i):[i],async b=>{
   assert.ok(pending.delete(h+':'+b.key),'Unexpected or duplicate dispatch '+h+':'+b.key)
   peak=Math.max(++running,peak)
   await delay()
   running--
  },width)
  if(bounded)await dispatchShards(h,send,core,jobs)
  else await Promise.all(Array.from({length:shards},(_,i)=>send(i)))
 }
 if(bounded)assert.ok(peak<=24)
 assert.equal(pending.size,0,'Missed dispatch '+pending.values().next().value)
 const ms=performance.now()-start
 return {boards:jobs.length,core:core.length,hours,tasks,bounded,width,peak,ms:Math.round(ms),pagesPerSecond:Math.round(tasks*1000/ms)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const latency=Number(process.argv[2]??100)
 if(!Number.isInteger(latency)||latency<1||latency>2000)throw Error('Use 1 to 2000 ms')
 const test=(jobs,width,bounded,core)=>benchmark(jobs,width,bounded,core,()=>sleep(latency))
 const results=[]
 for(const jobs of [slots.slice(0,290),slots])for(const width of [1,4])results.push(await test(jobs,width))
 results.push(await test(slots,4,true))
 const full=slots.slice()
 const room=Math.floor((limits.perDay-verifyRotation(full).daily)/3)
 for(let i=0;i<room;i++)full.push({...placeCounty(full),key:'extra'+i,url:'https://extra'+i+'.example.org/'})
 verifyRotation(full)
 results.push(await test(full,4,true,feeds))
 console.log('Fixed latency in ms',latency)
 console.table(results)
 console.log('Alternative admissions (shared budget)',capacity(slots))
}
