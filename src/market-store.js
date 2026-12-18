import {portfolio} from './quote-model.js'
import {watch} from './market-watch.js'
import updates from './updates.json' with {type:'json'}
// Separate named Durable Object per feed. Internal requests originate only in this Worker.
import {collect,feeds,makeIndex,eastern} from './markets.js'
import baseline from './market-start.json' with {type:'json'}
import {index} from './pipeline.js'
const interval=3600000
const notices=f=>f.key==='ny'||f.key==='sc'
const maxAge=f=>notices(f)?3*interval:36*interval
export function publicFeed(f,stored,now){
 const base=baseline[f.key]
 const data=stored?.current||base
 return {...data,key:f.key,name:f.name,kind:f.kind,href:f.site||f.url,
  status:stored?.failure?'failed':Date.parse(now)-Date.parse(data.checked)>maxAge(f)?'stale':stored?.current?'updated':'initial',
  attempted:stored?.attempted||null,changed:stored?.changed||null,
  reason:stored?.reason||null,history:stored?.history||[],failures:stored?.failures||0}
}
export async function runFeed(storage,f,now,fetcher=fetch,retry=false){
 const prev=await storage.get('market')
 const prior=prev?.current||baseline[f.key]
 if(retry&&prev?.current&&!prev?.failure)return prev
 if(!retry&&prev?.attempted&&Date.parse(now)-Date.parse(prev.attempted)<interval*0.75)return prev
 let result
 try{
  const current=await collect(f,now,fetcher)
  if(f.key!=='sc'&&(current.read<prior.read*.7||current.matched===0&&prior.matched>4))throw Error('coverage')
  const changed=current.hash!==prior.hash
  const history=prev?.history||[]
  const state={hash:prior.hash,checked:prior.checked,matched:prior.matched,read:prior.read}
  result={current,attempted:now,failures:0,changed:changed?now:prev?.changed||null,history:changed?[state,...history].slice(0,30):history}
  if(new TextEncoder().encode(JSON.stringify(result)).length>108000)throw Error('size')
  if(changed)await storage.put('prior',prior)
 }catch(e){
  const reason=/^(?:HTTP [1-5]\d{2}|coverage|size|oversize|duplicates|shape|incomplete SCBO listing)$/.test(e.message)?e.message:['TimeoutError','TypeError','SyntaxError'].includes(e.name)?e.name:'network'
  result={...prev,failure:true,reason,attempted:now,failures:(prev?.failures||0)+1}
 }
 await storage.put('market',result)
 return result
}
export async function marketObject(req,storage){
 const f=feeds.find(f=>'/'+f.key===new URL(req.url).pathname)
 if(!f)return new Response('Unknown feed',{status:404})
 const now=new Date().toISOString()
 const state=req.method==='POST'?await runFeed(storage,f,now):await storage.get('market')
 return Response.json(publicFeed(f,state,now))
}
async function read(env,f,refresh){
 const stub=env.REVIEW_LOG.getByName('public-market-v1-'+f.key)
 const res=await stub.fetch('https://market.internal/'+f.key,{method:refresh?'POST':'GET'})
 if(!res.ok)throw Error('feed offline')
 return res.json()
}
export async function tick(env,stamp){
 // Notices hourly. Other feeds twice daily.
 const hour=new Date(stamp).getUTCHours()
 const jobs=feeds.filter(f=>notices(f)||hour===10||hour===19||stamp-Date.parse(baseline[f.key].checked)<3*interval)
 const results=await Promise.allSettled(jobs.map(f=>read(env,f,true)))
 for(const [i,r] of results.entries()){
  if(r.status==='rejected'||r.value.status==='failed')console.warn('Market check incomplete',jobs[i].key)
 }
}
export async function markets(path,env){
 const key=path.split('/')[3]
 const wanted=key?feeds.filter(f=>f.key===key):feeds
 if(!wanted.length||path!==(key?'/api/markets/'+key:'/api/markets'))return new Response('Not found',{status:404})
 const now=new Date().toISOString()
 const sources=await Promise.all(wanted.map(async f=>{
  try{return await read(env,f,false)}catch{return {...publicFeed(f,null,now),status:'offline'}}
 }))
 if(key)return Response.json(sources[0])
 const summary=makeIndex(index.records,sources,now)
 let pricing=[]
 if(updates.pricing?.length){
  try{
   const docs=await (await watch(env)).json()
   const log=await (await env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')).json()
   const holds=new Set(docs.records.filter(r=>r.changed||r.failed).map(r=>r.id))
   const records=index.records.filter(p=>!log.choices.some(c=>c.id===p.id&&c.revision===p.revision&&c.choice==='pass'))
   pricing=portfolio(updates.pricing,records,summary.today,holds,eastern(now))
  }catch{pricing=null}
 }
 return Response.json({version:index.version,pricing,...summary})
}
