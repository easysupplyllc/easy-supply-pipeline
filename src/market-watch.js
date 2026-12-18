import initial from './market-docs.json' with {type:'json'}
// This monitor only compares bytes for fixed public document links already in the tracker.
// Portal-only events, new URLs and legal interpretation stay with the independent review.
import {eastern} from './markets.js'
import {snapshot} from './pipeline.js'
const hosts=new Set(['texas.okcounties.org','www.bcpl.info','www.apsu.edu','www.numc.edu','www.jsu.edu',
 'www.osconline.org','www.matatransit.com','assets-us-01.kc-usercontent.com','www.worcesterma.gov'])
export function targets(records,choices,day){
 const out=[]
 for(const p of records){
  if(!['Active review','Research hold','Preparing','Sourcing'].includes(p.stage)||p.parked||!p.due||p.due.slice(0,10)<day)continue
  if(choices.some(c=>c.id===p.id&&c.revision===p.revision&&c.choice==='pass'))continue
  for(const [n,l] of p.links.entries()){
   if(!/^(invitation|RFP|\d+[- ](?:page|pp)|ITB|IFB|Source listing|Proposal invitation|Official (Excel|pricing)|Solicitation|Bid packet|RFQ|Addend)/i.test(l.name))continue
   const u=new URL(l.url)
   if(u.protocol!=='https:'||u.username||u.password||u.search||u.port||!hosts.has(u.hostname)||!/\.(?:pdf|xlsx)$/i.test(u.pathname))continue
   out.push({id:p.id,n,revision:p.revision||'',url:u.href})
  }
 }
 return out
}
const same=(a,b)=>a.id===b.id&&a.url===b.url&&a.revision===b.revision
export async function inspectDoc(doc,prior,at,fetcher=fetch){
 const existing=prior&&same(prior,doc)?prior:{}
 let result={...existing,...doc,attempted:at}
 try{
  const res=await fetcher(doc.url,{redirect:'manual',signal:AbortSignal.timeout(14000)})
  if(!res.ok||res.status!==200||!res.body)throw Error('HTTP '+res.status)
  const reader=res.body.getReader(),chunks=[]
  let len=0
  while(true){
   const {value,done}=await reader.read()
   if(done)break
   len+=value.length
   if(len>4*1024*1024){await reader.cancel();throw Error()}
   chunks.push(value)
  }
  const bytes=new Uint8Array(len)
  let offset=0
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  const magic=new TextDecoder().decode(bytes.slice(0,5))
  if(len<64||!magic.startsWith(/\.pdf/i.test(doc.url)?'%PDF-':'PK'))throw Error()
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('')
  if(existing.hash&&existing.hash!==hash)result={...result,changed:at,previous:existing.hash}
  return {...result,hash,checked:at,failed:false,reason:null}
 }catch(e){return {...result,failed:true,reason:/^HTTP [1-5]\d{2}$/.test(e.message)?e.message:['TimeoutError','TypeError'].includes(e.name)?e.name:'invalid document'}}
}
export async function documentObject(req,storage){
 const old=await storage.get('watches')||{records:initial,cursor:0}
 if(req.method==='GET')return Response.json(old)
 const choices=await req.json()
 const retry=new URL(req.url).pathname==='/retry'
 const at=new Date().toISOString()
 const docs=targets(snapshot.records,choices,eastern(at).slice(0,10))
 const rows=docs.map(d=>({...old.records.find(x=>same(d,x)),...d}))
 const selected=retry?rows.map((r,i)=>r.failed?i:-1).filter(i=>i>=0).slice(0,3):
  Array.from({length:Math.min(rows.length,3)},(_,step)=>(old.cursor+step)%rows.length)
 if(!selected.length&&retry)return new Response(null,{status:204})
 for(const i of selected){
  rows[i]=await inspectDoc(docs[i],rows[i],at)
 }
 await storage.put('watches',{records:rows,cursor:retry?old.cursor:rows.length?(old.cursor+3)%rows.length:0,attempted:at})
 return new Response(null,{status:204})
}
export async function watch(env,refresh=false){
 const store=env.REVIEW_LOG.getByName('public-original-watch-v1')
 if(!refresh)return store.fetch('https://watch.internal/read')
 const log=await env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')
 if(!log.ok)throw Error('Decision log unavailable')
 const {choices}=await log.json()
 const r=await store.fetch('https://watch.internal/check',{method:'POST',body:JSON.stringify(choices)})
 if(!r.ok)throw Error('Document check failed')
}
export async function releaseHold(env,p){
 if(!targets([p],[],eastern(Date.now()).slice(0,10)).length)return false
 const result=await watch(env)
 if(!result.ok)return true
 const {records}=await result.json()
 return records.some(d=>d.id===p.id&&d.revision===(p.revision||'')&&d.changed)
}
