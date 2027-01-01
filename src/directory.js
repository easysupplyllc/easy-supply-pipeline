import {countyFields} from './county-watch.js'
import {boardSeed as seed,boardDirectory,slots,shards} from './network.js'
import {coreDirectory} from './market-store.js'
import {feeds} from './markets.js'
import {snapshot} from './pipeline.js'
import {washingtonDetail} from '../public/notice-key.js'

const states={ny:'NY',sc:'SC',ia:'IA',mdopen:'MD',la:'CA',de:'DE'}
const boards=Array.from({length:shards},()=>[])
slots.forEach((b,order)=>boards[b.shard].push([b,order]))
const platforms={deadlineIndex:'BidAuthor',ion:'IonWave',bonfire:'Bonfire',jaggaer:'JAGGAER',gc:'GovernmentContracts.us',syndication:'BidAuthor'}
function block(b,order,value,offline,now){
 const key=b.key
 const data=Array.isArray(value?.rows)&&Number.isFinite(Date.parse(value.checked))?value:null
 const d=data||seed[key]
 if(!d)return
 // The pre-upgrade 01:47 UTC BidAuthor snapshot omitted 33 rows.
 // A subsequent identical sample reset the old counter to zero. Keep
 // the gap visible until those removals age out of the 30-day register.
 const observedLoss=key==='syndication'&&d.checked>='2026-12-26T01:47:58.177Z'&&d.checked<'2027-01-26'
 const historyGap=d.historyGap||(observedLoss?'2026-12-26':null)
 return {key,order,platform:platforms[b.format],name:b.name,state:b.state||states[key],checked:d.checked,initial:!data,
  stale:!!offline||!data||!!d.failed||now-Date.parse(d.checked)>(states[key]?3:(b.every||8)+3)*3600000,
  ...(['ia','de','sc'].includes(key)&&data?.issuerChecked===d.checked?{issuerChecked:d.checked}:{}),
  ...(b.format==='gc'&&b.every===16?{indexPeriodHours:16}:{}),
  ...(b.format==='gc'&&d.mdPaths?{mdPaths:d.mdPaths.filter(([,until])=>until>now)}:{}),
  ...(key==='wa'&&data?.webs?{webs:data.webs}:{}),
  ...(key==='iwwashcomd'&&data?.roleChanges?{roleChanges:data.roleChanges}:{}),
  omitted:d.omitted,...(historyGap?{historyGap}:{}),rows:d.rows}
}
async function* pages(env,now){
 // Two reads per window. Release both objects before requesting the next pair.
 for(let i=0;i<shards;i+=2){
  const pair=await Promise.all(boards.slice(i,i+2).map((_,j)=>boardDirectory(env,i+j)))
  for(const [j,map] of pair.entries())for(const [b,order] of boards[i+j])
   yield block(b,order,map?.['dir:'+b.key],!map,now)
 }
 for(const [key,value] of await coreDirectory(env)){
  const i=feeds.findIndex(f=>f.key===key)
  if(i!==-1)yield block(feeds[i],slots.length+i,value,false,now)
 }
}
// A secondary Texas detail can be reassigned while the first link
// still agrees. Include only URLs already visible on this response,
// never link names, additional documents or unseen project links.
export function directoryProject(p,vote,texas,lots,grid){
 const url=p.links?.find(l=>l.url?.startsWith('https://'))?.url
 // A response can have several components. Limit secondary routes
 // to exact public details already visible on this validated grid.
 const components=new Set()
 if(grid)for(const l of p.links||[])
  if(l.url!==url&&grid.has(l.url)&&washingtonDetail(l.url))components.add(l.url)
 const extra=new Set()
 if(!p.parked&&vote?.choice!=='pass')for(const l of p.links||[])
  if(l.url!==url&&texas.has(l.url)&&l.url?.startsWith('https://www.txsmartbuy.gov/esbd/'))extra.add(l.url)
 // Keep public lot details out of the general tracker link matching
 // rules. Never project link names or unobserved secondary documents.
 const indexLots=new Set()
 if(lots)for(const l of p.links||[])
  if(l.url!==url&&lots.has(l.url)&&/^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/[1-9]\d*\.htm$/.test(l.url))indexLots.add(l.url)
 return {id:p.id,stage:p.stage,choice:vote?.choice,at:vote?.at,name:p.name,agency:p.agency,code:p.code,due:p.due,url,
  ...(components.size?{components:[...components].sort()}:{}),
  ...(indexLots.size?{indexLots:[...indexLots]}:{}),
  ...(p.parked?{parked:true}:{}),...(extra.size?{links:[...extra].map(url=>({url}))}:{})}
}
async function* chunks(env){
 const now=Date.now(),sources=new Set(),texas=new Set(),lots=new Set(),grid=new Set()
 let chunk='{"blocks":[',comma=''
 for await(const b of pages(env,now)){
  if(!b)continue
  if(b.key==='iwwashcomd'&&!b.initial)for(const row of b.rows)grid.add(row[4])
  if(b.state==='TX'&&/^tx(?:[1-9]\d*)?$/.test(b.key))
   for(const row of b.rows)if(!row[6])texas.add(row[4])
  if(b.platform==='GovernmentContracts.us')for(const row of b.rows)if(/\blot\b/i.test(row[1]))lots.add(row[4])
  sources.add(b.platform==='GovernmentContracts.us'?'gc':b.key==='nywide'?'ny':/^sc\d+$/.test(b.key)?'sc':/^tx\d+$/.test(b.key)?'tx':b.key)
  Object.assign(b,countyFields(b))
  chunk+=comma+JSON.stringify(b)
  comma=','
  if(chunk.length>=32768){yield chunk;chunk=''}
 }
 let choices=null
 try{
  const res=await env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')
  if(res.ok){
   const log=await res.json()
   if(Array.isArray(log.choices))choices=log.choices
  }
 }catch{}
 const tracker=snapshot.records.map(p=>{
  const vote=choices?.find(c=>c.id===p.id&&c.revision===p.revision)
  return directoryProject(p,vote,texas,lots,grid)
 })
 const meta={sources:sources.size,tracker,decisions:Array.isArray(choices),version:snapshot.version}
 yield chunk+'],'+JSON.stringify(meta).slice(1)
}
export function directory(env){
 const iterator=chunks(env),encoder=new TextEncoder()
 const stream=new ReadableStream({
  async pull(controller){
   const {value,done}=await iterator.next()
   if(done)controller.close()
   else controller.enqueue(encoder.encode(value))
  },
  cancel(){return iterator.return()}
 },{highWaterMark:0})
 return new Response(stream,{headers:{'Content-Type':'application/json','X-Directory-Format':'sharded-v1'}})
}
