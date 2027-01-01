import {directGrid} from '../src/county-ion.js'
// Offline admission limits, independent of whether a listing is held or returns 304.
// Fixed shard count keeps directory and work reads constant. A fifth job waits
// for a free lane in runBatch. Count both requests for two-step IonWave and sampled Ocean and SDDOT notices.
import {dueAt,shards} from '../src/network.js'
import {feeds} from '../src/markets.js'
import {coordinated} from '../src/feed-health.js'
export const limits={perHour:112,perDay:2688,perShard:5,dispatch:42}
const cost=b=>b.format==='sdLettings'||b.format==='ocean'||b.format==='ion'&&!directGrid(b)?2:1
export function rotation(boards,offset=0){
 const hours=Array.from({length:8},(_,h)=>{
  const load=Array(shards).fill(0)
  let requests=0
  for(const b of boards)if(dueAt(b,h+offset)){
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
     !Number.isInteger(b.slot)||b.slot<0||![1,2,4,8,16,64].includes(b.every??8))throw Error('Invalid rotation')
 }
 for(let offset=0;offset<64;offset+=8){
 const plan=rotation(boards,offset)
 for(const {load,requests} of plan.hours){
  if(Math.max(...load)>limits.perShard||requests>limits.perHour)throw Error('Hourly rotation budget')
 }
 if(plan.daily>limits.perDay)throw Error('Daily rotation budget')
 verifyHosts(boards,offset)
 }
 return rotation(boards)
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

// Admission ceilings for board traffic only, not issuer permissions. Core
// feeds already reserve their own visits. Keep shared core origins at the
// existing supplemental load and reserve full cost even under a hold.
const ceilings=new Map([
 ['www.txsmartbuy.gov',[5,40]],['www.governmentcontracts.us',[7,56]],
 ['scbo.sc.gov',[2,9]],['data.cityofnewyork.us',[1,1]],
 ['bids.sciquest.com',[2,12]],['bidauthor.com',[1,8]],
 ['missouribuys.mo.gov',[1,2]],
 ['www2.monroecounty.gov',[1,2]],['pol.co.monmouth.nj.us',[1,3]],
 ['wwwcfprd.doa.louisiana.gov',[1,4]]
])
const coreHosts=new Set(feeds.map(f=>new URL(f.url).hostname))
function verifyHosts(boards,offset=0){
 const counts=new Map(),platform=Array(8).fill(0)
 for(const b of boards){
  const host=new URL(b.url).hostname.replace(/\.$/,'')
  const tenant=host.endsWith('.bonfirehub.com')
  // The runtime serializes these tenants and shares their 429 hold
  // within one object. A different shard would miss that hold.
  if(tenant!==(b.format==='bonfire')||tenant&&b.shard!==21)throw Error('Bonfire cooldown scope')
  const n=cost(b)
  if(!counts.has(host))counts.set(host,{hours:Array(8).fill(0),total:0,
   cap:ceilings.get(host)??(coreHosts.has(host)?[0,0]:[n,n])})
  const row=counts.get(host)
  for(let h=0;h<8;h++)if(dueAt(b,h+offset)){
   row.hours[h]+=n
   row.total+=n
   if(row.hours[h]>row.cap[0]||row.total>row.cap[1])throw Error('Rotation host budget '+host)
   if(tenant&&++platform[h]>4)throw Error('Rotation host budget bonfirehub.com')
  }
 }
 return platform
}

// Alternate capacities compete for the same slots. Never add them together.
export function capacity(boards){
 const plan=verifyRotation(boards)
 const platform=verifyHosts(boards)
 const hours=plan.hours.map(({h,requests,load})=>{
  const room=limits.perHour-requests
  const general=load.reduce((n,x,i)=>n+([20,21,24].includes(i)?0:limits.perShard-x),0)
  return {h,independent:Math.min(room,general),bonfire:Math.min(room,4-platform[h],limits.perShard-load[21]),
   twoStepOn21:Math.floor(Math.min(room,limits.perShard-load[21])/2)}
 })
 const total=k=>hours.reduce((n,h)=>n+h[k],0)
 return {hours,independent:total('independent'),bonfire:total('bonfire'),twoStepOn21:total('twoStepOn21')}
}
