import {directGrid} from '../src/county-ion.js'
// Offline admission limits, independent of whether a listing is held or returns 304.
// Fixed shard count keeps directory and work reads constant. A fifth job waits
// for a free lane in runBatch. Count both requests for two-step IonWave and sampled Ocean notices.
import {dueAt,shards} from '../src/network.js'
import {feeds} from '../src/markets.js'
import {coordinated} from '../src/feed-health.js'
export const limits={perHour:112,perDay:2688,perShard:5,dispatch:42}
const cost=b=>b.format==='ocean'||b.format==='ion'&&!directGrid(b)?2:1
export function rotation(boards){
 const hours=Array.from({length:8},(_,h)=>{
  const load=Array(shards).fill(0)
  let requests=0
  for(const b of boards)if(dueAt(b,h)){
   load[b.shard]+=cost(b)
   requests+=cost(b)
  }
  return {h,load,requests}
 })
 return {hours,daily:3*hours.reduce((n,x)=>n+x.requests,0)}
}
export function verifyRotation(boards){
 const owners=new Map()
 const config=[...boards,...feeds]
 for(const b of config){
  const host=new URL(b.url).hostname
  if(!owners.has(host))owners.set(host,new Set())
  owners.get(host).add(b.shard??b.key)
 }
 for(const [host,set] of owners){
  if(set.size>1&&!coordinated(host))throw Error('Uncoordinated host '+host)
 }
 // Worst scheduled fanout includes the decision read and document object.
 if(shards+feeds.length+2>limits.dispatch)throw Error('Scheduler request budget')
 for(const b of boards){
  if(!Number.isInteger(b.shard)||b.shard<0||b.shard>=shards||
     !Number.isInteger(b.slot)||b.slot<0||![1,2,4,8].includes(b.every??8))throw Error('Invalid rotation')
 }
 const plan=rotation(boards)
 for(const {load,requests} of plan.hours){
  if(Math.max(...load)>limits.perShard||requests>limits.perHour)throw Error('Hourly rotation budget')
 }
 if(plan.daily>limits.perDay)throw Error('Daily rotation budget')
 return plan
}
export function placeCounty(boards){
 const {hours,daily}=rotation(boards)
 if(daily+3>limits.perDay)throw Error('Rotation full')
 for(const {h,load,requests} of hours.sort((a,b)=>a.requests-b.requests)){
  if(requests>=limits.perHour)continue
  const candidates=load.map((count,i)=>({count,i})).sort((a,b)=>a.count-b.count)
  const next=candidates.find(x=>![20,21,24].includes(x.i)&&x.count<limits.perShard)
  if(next)return {slot:h,shard:next.i}
 }
 throw Error('Rotation full')
}
