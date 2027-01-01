import {hostFailure,hostGate,coreHealth,cooldown,paused} from './feed-health.js'
import seed from './dir-seed.json' with {type:'json'}
import {register} from './register.js'
import {retain} from './backlog.js'
import {noticeChanges,review} from './review.js'
import {vaLink} from "./opportunities.js"
import {portfolio} from './quote-model.js'
import {watch,requiresReview,targets} from './market-watch.js'
import updates from './updates.json' with {type:'json'}
// Separate named Durable Object per feed. Internal requests originate only in this Worker.
import {collect,feeds,makeIndex,eastern,families} from './markets.js'
import baseline from './market-start.json' with {type:'json'}
import {index,snapshot} from './pipeline.js'
const interval=3600000
const notices=f=>f.hourly||f.key==='ny'||f.key==='sc'
const maxAge=f=>notices(f)?3*interval:36*interval
export function federalBackup(feed,stored,now,batch){
 if(feed.key!=='fed'||!batch||!Array.isArray(batch.items)||batch.items.length<70||batch.items.length>100||
    batch.read!==batch.items.length||batch.matched!==batch.read||!/^[a-f0-9]{64}$/.test(batch.hash)||
    !Number.isFinite(Date.parse(batch.checked))||Date.parse(batch.checked)>Date.parse(now)||
    Date.parse(batch.checked)<=(stored?.current?Date.parse(stored.current.checked):0))return null
 for(const x of batch.items){
  if(!x||x.kind!=='Award'||!Array.isArray(x.groups)||!x.groups.every(g=>families.includes(g))||
   !/^[a-zA-Z0-9_ .#/-]{1,65}$/.test(x.id)||typeof x.buyer!=='string'||x.buyer.length>96||
   !/^https:\/\/www\.usaspending\.gov\/(award\/[\w.%-]+|search)$/.test(x.href)||
   [x.posted,x.until].some(v=>v!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(v)))return null
 }
 return {read:batch.read,matched:batch.read,awards:batch.read,one:0,singleCompliant:0,limited:true,
  items:batch.items.map(({id,buyer,posted,until,groups,href})=>({id,buyer,kind:'Award',posted,until,due:null,groups,href})),hash:batch.hash,checked:batch.checked}
}
export function publicFeed(f,stored,now){
 const base=baseline[f.key]
 const alt=updates.federal?.checked>base.checked?updates.federal:base
 const backup=stored?.failure?federalBackup(f,stored,now,alt):null
 const data=backup||stored?.current||base
 return {...data,...(f.key==='va'?{items:data.items.map(r=>({...r,href:vaLink(r)}))}:{}),key:f.key,name:f.name,kind:f.kind,href:f.site||f.url,
  status:backup&&Date.parse(now)-Date.parse(data.checked)<=maxAge(f)?'backup':stored?.failure?'failed':Date.parse(now)-Date.parse(data.checked)>maxAge(f)?'stale':stored?.current?'updated':'initial',
  health:coreHealth(f,stored,base,now,maxAge(f),notices(f)),
  attempted:stored?.attempted||null,changed:stored?.changed||null,
  changes:stored?.changes||[],reason:stored?.reason||null,history:stored?.history||[],failures:stored?.failures||0}
}
export async function runFeed(storage,f,now,fetcher=fetch,retry=false,env){
 const prev=await storage.get('market')
 const prior=prev?.current||baseline[f.key]
 if(paused(prev,Date.parse(now)))return prev
 if(retry&&prev?.current&&!prev?.failure)return prev
 if(!retry&&prev?.attempted&&Date.parse(now)-Date.parse(prev.attempted)<interval*0.75)return prev
 const gate=hostGate(env,f.url)
 const hold=await gate?.()
 if(hold){
  const deferred={...prev,failure:true,reason:'host cooldown',...hold}
  await storage.put('market',deferred)
  return deferred
 }
 let result
 try{
  let listing
  const previous=notices(f)?await storage.get('directory'):null
  const current=await collect(f,now,fetcher,notices(f)?rows=>{listing=register(rows,previous||seed[f.key],now)}:null)
  if(!f.hourly&&f.key!=='sc'&&(current.read<prior.read*.7||current.matched===0&&prior.matched>4))throw Error('coverage')
  const changed=current.hash!==prior.hash
  const history=prev?.history||[]
  const state={hash:prior.hash,checked:prior.checked,matched:prior.matched,read:prior.read}
  result={current,attempted:now,failures:0,changed:changed?now:prev?.changed||null,history:changed?[state,...history].slice(0,30):history}
  if(notices(f)){
   const delta=noticeChanges(prior.items,current.items)
   const meaningful=Object.values(delta).some(a=>a.length)
   result.changes=[...(meaningful?[{at:now,...delta}]:[]),...(prev?.changes||[])].slice(0,12)
  }
  if(new TextEncoder().encode(JSON.stringify(result)).length>108000)throw Error('size')
  if(changed&&notices(f)){
   const old=await storage.get('missing')
   await storage.put('missing',retain(old,prior,current,now,f.key))
  }
  if(changed)await storage.put('prior',prior)
  if(listing)await storage.put('directory',listing)
 }catch(e){
  const reason=/^(?:HTTP [1-5]\d{2}|login|large|challenge|coverage|size|oversize|duplicates|shape|incomplete SCBO listing)$/.test(e.message)?e.message:['TimeoutError','TypeError','SyntaxError'].includes(e.name)?e.name:'network'
  result={...prev,failure:true,reason,attempted:now,...cooldown(reason,prev,now,e.retry)}
 }
 // Publish the shared pause even when local snapshot persistence fails.
 try{
  if(gate&&hostFailure(result.reason,result,Date.parse(now)))await gate(result)
 }finally{await storage.put('market',result)}
 return result
}
export async function marketObject(req,storage,env){
 const f=feeds.find(f=>'/'+f.key===new URL(req.url).pathname)
 if(!f)return new Response('Unknown feed',{status:404})
 const now=new Date(Date.now()).toISOString()
 if(new URL(req.url).search==='?directory'){
  if(!['ia','de','sc'].includes(f.key))return Response.json(await storage.get('directory')||null)
  // The last good register can outlive a failed poll. Read both keys in
  // one snapshot so it cannot appear current during the three-hour grace
  // period or between a register write and its matching market update.
  const pair=await storage.get(['directory','market'])
  const listing=pair.get('directory'),state=pair.get('market')
  if(!Array.isArray(listing?.rows))return Response.json(null)
  const attempt=state?.attempted
  const matched=typeof attempt==='string'&&Number.isFinite(Date.parse(attempt))&&
   new Date(attempt).toISOString()===attempt&&attempt<=now&&attempt===listing.checked&&
   attempt>seed[f.key].checked&&attempt>baseline[f.key].checked&&
   state.current?.checked===attempt&&!state.failure&&!state.failures&&!state.manualHold&&!state.retryAt&&
   listing.omitted===0&&!listing.historyGap&&state.current.read>0&&
   state.current.read===listing.rows.filter(r=>Array.isArray(r)&&r[6]==='').length
  return Response.json({rows:listing.rows,checked:listing.checked,omitted:listing.omitted,
   ...(listing.historyGap?{historyGap:listing.historyGap}:{}),failed:!!listing.failed||!matched,
   ...(matched&&!listing.failed?{issuerChecked:attempt}:{})})
 }
 const state=req.method==='POST'?await runFeed(storage,f,now,fetch,false,env):await storage.get('market')
 const data=publicFeed(f,state,now)
 if(new URL(req.url).search==='?work')data.missing=await storage.get('missing')
 return Response.json(data)
}
async function read(env,f,refresh,work=false){
 const stub=env.REVIEW_LOG.getByName('public-market-v1-'+f.key)
 const res=await stub.fetch('https://market.internal/'+f.key+(work?'?work':''),{method:refresh?'POST':'GET'})
 if(!res.ok)throw Error('feed offline')
 return res.json()
}
export function scheduledFeeds(stamp){
 const hour=new Date(stamp).getUTCHours()
 return feeds.filter(f=>notices(f)||hour===10||hour===19||stamp-Date.parse(baseline[f.key].checked)<3*interval)
}
export async function refreshMarket(env,f){
 const result=await read(env,f,true)
 if(result.status==='failed')console.warn('Market check incomplete',f.key)
}
export async function markets(path,env){
 const key=path.split('/')[3]
 const wanted=key?feeds.filter(f=>f.key===key):feeds
 if(!wanted.length||path!==(key?'/api/markets/'+key:'/api/markets'))return new Response('Not found',{status:404})
 const now=new Date(Date.now()).toISOString()
 const sources=await Promise.all(wanted.map(async f=>{
  try{return await read(env,f,false)}catch{return {...publicFeed(f,null,now),status:'offline'}}
 }))
 if(key)return Response.json(sources[0])
 const summary=makeIndex(index.records,sources,now)
 let choices
 try{
  const r=await env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')
  if(r.ok)choices=(await r.json()).choices
 }catch{}
 summary.review=review(sources,snapshot.records,now,summary.today,summary.horizon,choices)
 let pricing=[]
 if(updates.pricing?.length){
  try{
   const docs=await (await watch(env)).json()
   const log=await (await env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')).json()
   const holds=new Set(targets(snapshot.records,log.choices,summary.today)
    .filter(t=>requiresReview(docs.records.find(r=>r.id===t.id&&r.revision===t.revision&&r.url===t.url)))
    .map(r=>r.id))
   const records=index.records.filter(p=>!log.choices.some(c=>c.id===p.id&&c.revision===p.revision&&c.choice==='pass'))
   pricing=portfolio(updates.pricing,records,summary.today,holds,eastern(now))
  }catch{pricing=null}
 }
 return Response.json({version:index.version,pricing,...summary})
}

export async function workSources(env){
 return Promise.all(feeds.filter(notices).map(async f=>{
  try{return await read(env,f,false,true)}catch{return {key:f.key,status:'offline',items:[]}}
 }))
}

export async function coreDirectory(env){
 return Promise.all(feeds.filter(notices).map(async f=>{
  try{
   const res=await env.REVIEW_LOG.getByName('public-market-v1-'+f.key).fetch('https://market.internal/'+f.key+'?directory')
   const data=await res.json()
   return [f.key,Array.isArray(data?.rows)?data:null]
  }catch{return [f.key,null]}
 }))
}
