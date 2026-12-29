import initial from './market-docs.json' with {type:'json'}
import {pages,inspectPage} from './issuer.js'
import additional from './issuer-start.json' with {type:'json'}
// Allowlisted event pages complement file checks. A changed link always needs review.
import {eastern} from './markets.js'
import {snapshot} from './pipeline.js'
const hosts=new Set(['texas.okcounties.org','www.bcpl.info','www.apsu.edu','www.numc.edu','www.jsu.edu',
 'www.osconline.org','www.matatransit.com','assets-us-01.kc-usercontent.com','www.worcesterma.gov','files.smartsites.parentsquare.com','www.gwinnettcounty.gov','ww2.montgomeryschoolsmd.org','www.procurement.vt.edu'])
export function targets(records,choices,day){
 const out=[]
 for(const p of records){
  if(!['Active review','Research hold','Preparing','Sourcing'].includes(p.stage)||p.parked||!p.due||p.due.slice(0,10)<day)continue
  if(choices.some(c=>c.id===p.id&&c.revision===p.revision&&c.choice==='pass'))continue
  for(const [n,l] of p.links.entries()){
   if(/^(?:prior\b|20[01]\d\b|202[0-5]\b)/i.test(l.name))continue
   if(pages[p.id]===l.url){
    out.push({id:p.id,n,kind:'listing',revision:p.revision||'',url:l.url})
    continue
   }
   if(!/(?:Q&A|amend(?:ed|ment)|addend)/i.test(l.name)&&!/^(Native response sheet|Cover and stipulations|General conditions|Item specifications|Recall form|Delivery locations|invitation|RFP|\d+[- ](?:page|pp)|ITB|IFB|Source listing|Proposal invitation|Official (Excel|pricing)|Solicitation|Bid packet|RFQ|Addend)/i.test(l.name))continue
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
// A release can insert unmonitored links ahead of an existing file.
// Present the current display index on GET, retaining the observed
// position. Never rewrite storage, timestamps, hashes or review flags.
// Leave ambiguous groups untouched for the strict release audit.
export function watchRecords(records,docs=targets(snapshot.records,[],''),baselines=[]){
 const group=r=>JSON.stringify([r.id,r.revision])
 const slot=r=>JSON.stringify([group(r),r.n])
 const seeds=baselines.filter(a=>!records.some(r=>same(a,r)))
 const all=[...records,...seeds]
 const blocked=new Set(),shared=new Set()
 // A baseline and a later storage snapshot have independent link
 // numbering. Protect uniqueness within each origin and across the
 // final view. Never excuse duplicate URLs or an unknown peer.
 for(const entries of [records,seeds,docs]){
  const slots=new Set()
  for(const r of entries){
   if(!Number.isSafeInteger(r.n)||r.n<0||slots.has(slot(r)))blocked.add(group(r))
   slots.add(slot(r))
  }
 }
 for(const entries of [all,docs]){
  const names=new Set()
  for(const r of entries){
   const key=JSON.stringify([group(r),r.url])
   if(names.has(key))blocked.add(group(r))
   names.add(key)
  }
 }
 const stored=new Set(records.map(slot))
 for(const r of seeds)if(stored.has(slot(r)))shared.add(slot(r))
 const next=all.map((r,i)=>{
  const d=docs.find(x=>same(x,r)&&x.kind===r.kind)
  const collision=shared.has(slot(r))
  if(collision&&!d)blocked.add(group(r))
  const moved=d&&r.n!==d.n?{...r,n:d.n,observedSlot:r.n}:r
  return collision&&i>=records.length?{...moved,deploymentSeed:true}:moved
 })
 // A retained, no longer monitored link can still occupy a new slot.
 const seen=new Set()
 for(const r of next){
  if(seen.has(slot(r)))blocked.add(group(r))
  seen.add(slot(r))
 }
 return next.map((r,i)=>blocked.has(group(r))?all[i]:r)
}
export async function documentObject(req,storage){
 const old=await storage.get('watches')||{records:initial,cursor:0}
 // On a deploy, include verified baselines for newly reviewed versions immediately.
 if(req.method==='GET')return Response.json({...old,records:watchRecords(old.records,undefined,additional)})
 const choices=await req.json()
 const retry=new URL(req.url).pathname==='/retry'
 const at=new Date().toISOString()
 const docs=targets(snapshot.records,choices,eastern(at).slice(0,10))
 const rows=docs.map(d=>({...old.records.find(x=>same(d,x))||additional.find(x=>same(d,x)),...d}))
 const all=rows.map((_,i)=>i),files=all.filter(i=>rows[i].kind!=='listing')
 const batch=Math.min(files.length,Math.max(3,Math.ceil(files.length/4)))
 const selected=retry?all.filter(i=>rows[i].failed||!old.records.some(x=>same(x,rows[i]))):
  [...all.filter(i=>rows[i].kind==='listing'),...Array.from({length:batch},(_,step)=>files[(old.cursor+step)%files.length])]
 if(!selected.length&&retry&&old.format===2)return new Response(null,{status:204})
 const queue=selected.slice()
 async function run(){
  while(queue.length){
   const i=queue.shift()
   rows[i]=await (docs[i].kind==='listing'?inspectPage:inspectDoc)(docs[i],rows[i],at)
  }
 }
 await Promise.all([run(),run(),run()])
 const cursor=retry?old.cursor:files.length?(old.cursor+batch)%files.length:0
 await storage.put('watches',{format:2,records:rows,cursor,attempted:at})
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
export function requiresReview(row,now=Date.now()){
  return !row||!!row.changed||!!row.failed||!Number.isFinite(Date.parse(row.checked))||
   now-Date.parse(row.checked)>(row.kind==='listing'?3:6)*3600000
}
export async function sourceGate(env,p){
 const wanted=targets([p],[],eastern(Date.now()).slice(0,10))
 if(!wanted.length)return null
 const result=await watch(env)
 if(!result.ok)return "unverified"
 const {records}=await result.json()
 const pending=wanted.map(d=>records.find(x=>same(d,x))).filter(r=>requiresReview(r))
 if(!pending.length)return null
 if(pending.some(r=>r?.changed))return 'changed'
 if(pending.every(r=>r?.kind==='listing'&&r.failed&&r.reason==='HTTP 403'&&
    Number.isFinite(Date.parse(r.checked))&&/^[a-f0-9]{64}$/.test(r.hash)))return 'listingDenied'
 return 'unverified'
}
export async function releaseHold(env,p){
 return !!await sourceGate(env,p)
}
