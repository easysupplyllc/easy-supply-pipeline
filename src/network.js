import platforms from './platform-pages.json' with {type:'json'}
import platformSeed from './platform-seed.json' with {type:'json'}
import baseline from './dir-seed.json' with {type:'json'}
import additions from './expansion-seed.json' with {type:'json'}
import expansion from './expansion.json' with {type:'json'}
import {register} from './register.js'
import {eastern} from './markets.js'
import inventory from './boards-start.json' with {type:'json'}
import {parseBoard} from './boards.js'
import {retain} from './backlog.js'
import {noticeChanges} from './review.js'

export const boardSeed={...baseline,...additions,...platformSeed}

// Keep the original object keys and schedules. Bound I/O per object and serialize shared hosts.
export async function runBatch(jobs,task,width=4){
 const hosts=new Map()
 for(const job of jobs){
  const host=job.format==='bonfire'?'bonfirehub.com':new URL(job.url).hostname
  if(!hosts.has(host))hosts.set(host,[])
  hosts.get(host).push(job)
 }
 const pending=hosts.values(),errors=[]
 async function consume(){
  for(const group of pending)for(const job of group){
   try{await task(job)}catch(e){errors.push(e)}
  }
 }
 await Promise.all(Array.from({length:Math.min(width,hosts.size)},consume))
 if(errors.length)throw new AggregateError(errors,'Board batch incomplete')
}
export const shards=26
const hour=3600000
export const dueAt=(b,tick)=>b.slot%(b.every||8)===tick%(b.every||8)
// Spread the Texas page sample across all slots so it never hits one host with a burst.
const standard=inventory.slice(0,182)
const tx=standard.filter(b=>b.format==='tx')
const others=standard.filter(b=>b.format!=='tx')
const ordered=[]
while(tx.length||others.length){
 ordered.push(...tx.splice(0,1),...others.splice(0,8))
}
export const slots=ordered.map((b,i)=>({...b,shard:i%12,slot:Math.floor(i/12)}))
const extra=inventory.slice(182)
extra.forEach((b,i)=>slots.push({...b,shard:12+Math.floor(i/8)%8,slot:i%8+8*Math.floor(i/64)}))
slots.push(...expansion,...platforms)
export function address(b,at){
 if(!['scmore','nywide'].includes(b.format))return b.url
 const date=eastern(at).slice(0,10)
 if(b.format==='scmore')return 'https://scbo.sc.gov/online-edition?c='+b.key.slice(2)+'-'+date
 if(b.format==='nywide')return b.url.replaceAll('2026-12-19',date)
 return b.url
}
export async function refresh(b,prev,at,fetcher=fetch,log){
 const prior=prev||b
 try{
  const url=address(b,at)
  const conditional=prev?.etag&&url===b.url&&Date.parse(at)-Date.parse(prev.downloaded)<86400000
  const headers=conditional?{'If-None-Match':prev.etag}:{}
  const res=await fetcher(url,{headers,redirect:'manual',signal:AbortSignal.timeout(16000)})
  if(res.status===304&&conditional){
   return {...prev,checked:at,attempted:at,unchanged:true,missing:retain(prev.missing,prev,prev,at)}
  }
  if(!res.ok)throw Error('HTTP '+res.status)
  if(+res.headers.get('content-length')>2200000)throw Error('large')
  let body=await res.text()
  if(b.format==='ion'){
   const path=body.match(/<a href="(SourcingEvents\.aspx\?e=[\w~-]+)"[^>]*aria-label="Current Bids"/i)?.[1]
   if(!path)throw Error('layout')
   const page=await fetcher(new URL(path,b.url).href,{redirect:'manual',signal:AbortSignal.timeout(16000)})
   if(!page.ok)throw Error('HTTP '+page.status)
   if(+page.headers.get('content-length')>2200000)throw Error('large')
   body=await page.text()
  }
  if(body.length>2200000)throw Error('large')
  const next=parseBoard(b,body,false,log)
  const delta=noticeChanges(prior.items,next.items)
  const changes=Object.values(delta).some(v=>v.length)?[{at,...delta},...(prior.changes||[])].slice(0,4):prior.changes||[]
  const result={...next,checked:at,attempted:at,changes,missing:retain(prior.missing,prior,next,at)}
  const tag=b.format!=='ion'&&res.headers.get('etag')
  if(url===b.url&&tag&&/^(?:W\/)?"[!#-~]{1,160}"$/.test(tag)){
   result.etag=tag
   result.downloaded=at
  }
  if(new TextEncoder().encode(JSON.stringify(result)).length>115000)throw Error('capacity')
  return result
 }catch(e){
  return {read:prior.read,items:prior.items,checked:prior.checked,missing:prior.missing||null,changes:prior.changes||[],
   attempted:at,failure:/^(HTTP \d+|large|layout|capacity)$/.test(e.message)?e.message:'unavailable'}
 }
}
export async function boardObject(req,store){
 const id=Number(new URL(req.url).pathname.slice(1))
 const boards=slots.filter(b=>b.shard===id)
 if(!boards.length)return new Response(null,{status:404})
 const directory=new URL(req.url).search==='?directory'
 if(req.method!=='POST'){
  const batch=await store.list({prefix:directory?'dir:':'board:'})
  return Response.json({shard:id,updates:Object.fromEntries(batch)})
 }
 const now=Date.now()
 const tick=Math.floor(now/hour),at=new Date(now).toISOString()
 const selected=boards.filter(b=>dueAt(b,tick))
 if(selected.length){
  const batch=await store.get(selected.map(b=>'board:'+b.key))
  const due=selected.filter(b=>now-Date.parse(batch.get('board:'+b.key)?.attempted||'2000-01-01')>hour/2)
  const blocked=new Set()
  await runBatch(due,async b=>{
   const k='board:'+b.key
   let rows
   const host=b.format==='bonfire'?'bonfirehub.com':new URL(b.url).hostname
   const fetcher=blocked.has(host)?async()=>new Response(null,{status:429}):fetch
   const next=await refresh(b,batch.get(k),at,fetcher,r=>{rows=r})
   if(next.failure==='HTTP 429')blocked.add(host)
   const writes={[k]:next}
   if(next.unchanged){
    const name='dir:'+b.key
    const old=await store.get(name)
    if(old)writes[name]={...old,checked:at}
    else delete next.etag
   }else if(next.failure){
    const name='dir:'+b.key
    const old=await store.get(name)||boardSeed[b.key]
    if(old)writes[name]={...old,failed:true}
   }else if(rows){
    const name='dir:'+b.key
    writes[name]=register(rows,await store.get(name)||boardSeed[b.key],at)
   }
   await store.put(writes)
  })
 }
 return new Response(null,{status:204})
}
async function group(env,i,write){
 const stub=env.REVIEW_LOG.getByName('notice-batches-v2-'+i)
 const result=await stub.fetch('https://boards.internal/'+i,{method:write?'POST':'GET'})
 if(!result.ok)throw Error('board shard')
 if(write)return null
 const payload=await result.json()
 if(payload.shard!==i||!payload.updates)throw Error('unexpected snapshot')
 return slots.filter(b=>b.shard===i).map(b=>{
  const saved=payload.updates['board:'+b.key]
  if(!saved)return b
  if(!Array.isArray(saved.items)||!Number.isFinite(saved.read))return {...b,failure:'invalid snapshot'}
  return {...b,...saved}
 })
}
export async function scheduleBoards(env){
 const results=await Promise.allSettled(Array.from({length:shards},(_,i)=>group(env,i,true)))
 if(results.some(r=>r.status==='rejected'))throw Error('Incomplete board refresh')
}
export function combine(boards,now){
 const sources=new Map()
 for(const b of boards){
  const key=b.format==='gc'?'gc':b.format==='tx'?'tx':b.format==='scmore'?'scmore':b.key
  const s=sources.get(key)||{name:key==='scmore'?'SCBO · additional categories':key==='nywide'?'NYC · services and construction':b.name,key,items:[],read:0,checked:b.checked,limited:b.limited,status:'updated',pages:0,
   url:b.site|| (b.format==='gc'?'https://www.governmentcontracts.us/government-contracts/':b.format==='scmore'?'https://scbo.sc.gov/online-edition':b.format==='nywide'?'https://data.cityofnewyork.us/d/dg92-zbpx':b.format==='tx'?'https://www.txsmartbuy.gov/esbd':b.url),missing:{items:[],overflow:0},changes:[],refreshed:0}
  s.pages++
  if(b.attempted&&!b.failure)s.refreshed++
  if(b.failure){s.status='failed';s.error=b.failure}
  else if(now-Date.parse(b.checked)>((b.every||8)+3)*hour&&s.status==='updated')s.status='stale'
  if(b.checked<s.checked)s.checked=b.checked
  s.read+=b.read
  s.items.push(...b.items)
  s.changes.push(...(b.changes||[]))
  s.missing.items.push(...(b.missing?.items||[]))
  s.missing.overflow+=b.missing?.overflow||0
  sources.set(key,s)
 }
 for(const s of sources.values()){
  s.changes.sort((a,b)=>b.at.localeCompare(a.at))
  if(s.key==='gc')s.items.sort((a,b)=>(a.posted||'').localeCompare(b.posted||''))
  s.items=[...new Map(s.items.map(i=>[s.key==='gc'?i.state+'|'+i.id:i.id,i])).values()]
 }
 return [...sources.values()]
}
export async function network(env){
 const results=await Promise.allSettled(Array.from({length:shards},(_,i)=>group(env,i,false)))
 const boards=[]
 for(let i=0;i<shards;i++){
  const r=results[i]
  if(r.status==='fulfilled')boards.push(...r.value)
  else for(const b of slots)if(b.shard===i)boards.push({...b,failure:r.reason?.message==='unexpected snapshot'?'version mismatch':'storage unavailable'})
 }
 return combine(boards,Date.now())
}

export async function boardDirectory(env){
 const out=await Promise.all(Array.from({length:shards},async(_,i)=>{
  try{
   const stub=env.REVIEW_LOG.getByName('notice-batches-v2-'+i)
   const res=await stub.fetch('https://boards.internal/'+i+'?directory',{method:'GET'})
   const data=await res.json()
   if(data.shard!==i||!data.updates)throw Error('invalid')
   return data.updates
  }catch{return null}
 }))
 return slots.map(b=>[b.key,out[b.shard]?.['dir:'+b.key],!out[b.shard]])
}
