import {scanRequest,advance} from './nationwide.js'
import {monitor} from './production.js'
import {beforeCutoff} from '../public/cutoff.js'
import {holdObject} from './feed-health.js'
import {jurisdictions} from './jurisdictions.js'
import {directory} from './directory.js'
import {boardObject,scheduleBoards,network} from './network.js'
import {work} from './work.js'
import {documentObject,sourceGate,watch} from './market-watch.js'
import {createRemoteJWKSet,jwtVerify} from 'jose'
import {feeds} from './markets.js'
import {markets,marketObject,runFeed,scheduledFeeds,refreshMarket} from './market-store.js'
import {projects as snapshot,index,projectById as byId} from './pipeline.js'
const tag='W/"pipeline-'+snapshot.version+'-8-'+index.records.reduce((h,p)=>(Math.imul(h,31)+(p.rank||0))>>>0,0)+'"'
function data(req,path){
 if(path==='/api/index'){
  if(req.headers.get('If-None-Match')===tag)return new Response(null,{status:304,headers:{ETag:tag}})
  return Response.json(index,{headers:{ETag:tag}})
 }
 if(path==='/api/projects')return Response.json(snapshot)
 const record=byId.get(path.slice('/api/projects/'.length))
 return record?Response.json({version:snapshot.version,record}):new Response('Not found',{status:404})
}

// Shared decisions. No uploads, free text, personal details or buyer actions.
const validText=x=>typeof x==='string'&&x.trim().length>0
function eligible(p){
 const r=p.review
 return ['Research hold','Active review'].includes(p.stage)&&!p.parked&&!p.blocker&&!p.uncertain&&p.due&&
 r?.complete===true&&r.viable===true&&r.version===p.revision&&
 [p.revision,p.route,p.basis,r.exclusions,r.delivery,r.terms,r.value,r.volume,r.evidence].every(validText)
}
export class ReviewLog {
 constructor(ctx,env){this.storage=ctx.storage;this.env=env}
 // Arm one delayed recovery per deployment start or failed scheduled attempt.
 // No public URL, parameters or caller-provided data control the job.
 async arm(key,attempted){
  if(!this.storage.setAlarm)return
  const previous=await this.storage.get('recovery')
  if(previous?.pending||previous?.attempted===attempted&&(key!=='fed'||previous?.client===2))return
  await this.storage.setAlarm(Date.now()+3500)
  await this.storage.put('recovery',{key,attempted,pending:true})
 }
 // Storage input gates do not cover time spent awaiting an issuer. Serialize
 // refreshes with recovery in this object only. A queued cron must re-read
 // the committed attempt/hold, even if its predecessor failed. Reads stay live.
 serializeRefresh(task){
  const work=(this.refreshTail||Promise.resolve()).then(task)
  const tail=work.catch(()=>{}).finally(()=>{
   if(this.refreshTail===tail)this.refreshTail=null
  })
  this.refreshTail=tail
  return work
 }
 alarm(){return this.serializeRefresh(()=>this.recover())}
 async recover(){
  if(await this.storage.get('nationalJob'))return advance(this.storage,this.env)
  const job=await this.storage.get('recovery')
  if(!job?.pending)return
  const f=feeds.find(f=>f.key===job.key)
  if(f)await runFeed(this.storage,f,new Date().toISOString(),fetch,true,this.env)
  if(job.key==='docs'){
   const log=await this.env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')
   if(!log.ok)throw Error('Decision log unavailable')
   const {choices}=await log.json()
   const req=new Request('https://watch.internal/retry',{method:'POST',body:JSON.stringify(choices)})
   await documentObject(req,this.storage)
  }
  // Mark the retry attempt handled even on another upstream failure.
  const latest=await this.storage.get(job.key==='docs'?'watches':'market')
  await this.storage.put('recovery',{key:job.key,attempted:latest?.attempted||job.attempted,pending:false,client:2})
 }
 async fetch(req){
  const u=new URL(req.url)
  if(u.hostname==='nationwide.internal'){
   if(req.method==='GET')return scanRequest(this.storage,false)
   return this.serializeRefresh(async()=>{
    await this.storage.put('nationalJob',true)
    return scanRequest(this.storage,true)
   })
  }
  if(req.method==='POST'&&(u.hostname==='market.internal'||u.hostname==='watch.internal'))
   return this.serializeRefresh(()=>this.handle(req,u))
  return this.handle(req,u)
 }
 async handle(req,u){
  if(u.hostname==='production.internal')return monitor(req,this.storage,this.env.ASSETS)
  if(u.hostname==='holds.internal')return holdObject(req,this.storage)
  if(u.hostname==='boards.internal'){
   if(req.method!=='POST')return boardObject(req,this.storage,this.env)
   // A retry may arrive while the first scheduler event still awaits an issuer.
   this.activeBoards??=boardObject(req,this.storage,this.env).finally(()=>{this.activeBoards=null})
   const result=await this.activeBoards
   return new Response(null,{status:result.status})
  }
  if(u.hostname==='watch.internal'){
   const result=await documentObject(req,this.storage)
   const state=await this.storage.get('watches')
   if(state?.format!==2)await this.arm('docs','listing-v2')
   else if(state.records.some(d=>d.failed))await this.arm('docs',state.attempted)
   return result
  }
  if(u.hostname==='market.internal'){
   const result=await marketObject(req,this.storage,this.env)
   if(u.search==='?directory')return result
   const state=await this.storage.get('market')
   if(result.ok&&(!state||state.failure&&!state.retryAt&&!state.manualHold))await this.arm(u.pathname.slice(1),state?.attempted||'initial')
   return result
  }
  if(req.method==='GET'){
   const log=await this.storage.list({prefix:'latest:'})
   return Response.json({choices:[...log.values()]})
  }
  const {id,revision,choice,previous}=await req.json()
  const key='latest:'+id
  const result=await this.storage.transaction(async tx=>{
   const old=await tx.get(key)
   if((old?.sequence||0)!==previous)return null
   const sequence=(await tx.get('counter')||0)+1
   const entry={id,revision,choice,sequence,at:new Date().toISOString()}
   await tx.put({counter:sequence,[key]:entry,['log:'+String(sequence).padStart(12,'0')]:entry})
   return entry
  })
  return result?Response.json(result):new Response('Refresh first',{status:409})
 }
}
async function review(req,env,u){
 const send=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'}})
 const ready=!!env.REVIEW_LOG
 if(req.method==='GET'){
  if(!env.REVIEW_LOG)return send({enabled:false,choices:[]})
  const res=await env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')
  if(!res.ok)return send({},503)
  return send({enabled:!!ready,...await res.json()})
 }
 if(req.method!=='POST'||req.headers.get('Origin')!==u.origin||req.headers.get('Content-Type')!=='application/json')return send({},403)
 if(!ready)return send({},503)
 if(!req.headers.has('content-length')||Number(req.headers.get('content-length'))>512)return send({},413)
 const input=await req.json().catch(()=>null)
 const p=byId.get(input?.id)
 if(!p||p.relatedProjects?.length||input.version!==snapshot.version||input.revision!==p.revision||!eligible(p)||!beforeCutoff(p.due))return send({reason:'revision'},409)
 if(!['produce','pass','reset','draft'].includes(input.choice)||!Number.isSafeInteger(input.previous)||input.previous<0)return send({},400)
 if(input.choice==='produce'||input.choice==='draft'){
  const reason=await sourceGate(env,p)
  if(input.choice==='draft'){
   if(reason!=='listingDenied')return send({reason:reason||'retryProduction'},409)
  }else if(reason)return send({reason},409)
 }
 const res=await env.REVIEW_LOG.getByName('pipeline').fetch('https://log/write',{method:'POST',body:JSON.stringify({id:p.id,revision:p.revision,choice:input.choice,previous:input.previous})})
 return res.ok?send(await res.json()):send(res.status===409?{reason:'sequence'}:{},res.status)
}

let jwks
async function user(req,env){
 // Only local Wrangler reads the untracked .dev.vars file.
 const url=new URL(req.url)
 if(env.LOCAL_ONLY==='1'&&url.protocol==='http:'&&url.hostname==='127.0.0.1')return 'Local preview'
 // Public viewing is explicit. Any Access configuration takes precedence,
 // including an incomplete setup, which must never default to public.
 if(!env.ACCESS_TEAM && !env.ACCESS_AUD && !env.ALLOWED_EMAILS && env.PUBLIC_READ_ONLY==='true')return 'Public viewer'
 if(!env.ACCESS_TEAM||!env.ACCESS_AUD||!env.ALLOWED_EMAILS)return
 const issuer='https://'+env.ACCESS_TEAM+'.cloudflareaccess.com'
 jwks??=createRemoteJWKSet(new URL(issuer+'/cdn-cgi/access/certs'))
 const {payload}=await jwtVerify(req.headers.get('Cf-Access-Jwt-Assertion')||'',jwks,{issuer,audience:env.ACCESS_AUD,algorithms:['RS256'],requiredClaims:['exp','email']})
 const email=payload.email.toLowerCase()
 if(env.ALLOWED_EMAILS.toLowerCase().split(',').map(x=>x.trim()).includes(email))return email
}
// Static Assets canonicalizes .html paths. Keep the manifest URL and
// original bytes stable for release checks. Never follow an arbitrary
// redirect, including a different file on the same origin.
const htmlFiles=new Set(snapshot.records.flatMap(r=>r.files.map(f=>f.path))
 .filter(path=>/^\/files\/ES-\d+\/[A-Za-z0-9._-]+\.html$/.test(path)))
async function asset(req,env,url){
 const result=await env.ASSETS.fetch(req)
 if(result.status!==307||!htmlFiles.has(url.pathname))return result
 const clean=new URL(url)
 clean.pathname=clean.pathname.slice(0,-5)
 const target=result.headers.get('location')
 if(target!==clean.href&&target!==clean.pathname+clean.search)return new Response(null,{status:502})
 return env.ASSETS.fetch(new Request(clean.href,req))
}
export default {
 scheduled(event,env,ctx){ctx.waitUntil(scheduleBoards(env,scheduledFeeds(event.scheduledTime),refreshMarket));ctx.waitUntil(watch(env,true));if(env.REVIEW_LOG&&env.ASSETS)ctx.waitUntil(env.REVIEW_LOG.getByName('delivery-health-v1').fetch('https://production.internal/run',{method:'POST'}).then(r=>r.json()))},
 async fetch(req,env){
  const u=new URL(req.url),who=await user(req,env).catch(()=>null)
  if(!who)return new Response('Private workspace · Cloudflare Access required',{status:403,headers:{'Cache-Control':'no-store'}})
  if(u.pathname==='/api/nationwide'){
   const start=req.method==='POST'
   if(u.search||(!start&&req.method!=='GET')||start&&(req.headers.get('Origin')!==u.origin||req.headers.get('X-Easy-Scan')!=='1'||req.body!==null&&req.headers.get('content-length')!=='0'))return new Response(null,{status:403})
   if(!env.REVIEW_LOG)return new Response(null,{status:503})
   const r=await env.REVIEW_LOG.getByName('nationwide-v1').fetch('https://nationwide.internal/job',{method:req.method})
   return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
  }
  if(u.pathname==='/api/decisions')return review(req,env,u).catch(()=>Response.json({},{status:503,headers:{'Cache-Control':'no-store'}}))
  if(!['GET','HEAD'].includes(req.method))return new Response('Read only',{status:405,headers:{Allow:'GET, HEAD'}})
  const r=u.pathname==='/api/production-health'?await env.REVIEW_LOG.getByName('delivery-health-v1').fetch('https://production.internal/status'):
   u.pathname==='/api/jurisdictions'?await jurisdictions(env,u.searchParams):u.pathname==='/api/directory'?await directory(env):u.pathname==='/api/coverage'?Response.json((await network(env,u.searchParams.get('pages')==='1')).map(({items,changes,missing,...s})=>({...s,matches:items.length}))):
   (u.pathname==='/api/work'||u.pathname==='/api/work/all')?await work(env,u.pathname.endsWith('/all')).catch(()=>Response.json({},{status:503})):u.pathname==='/api/market-watch'?await watch(env).catch(()=>Response.json({},{status:503})):u.pathname.startsWith('/api/markets')?await markets(u.pathname,env):u.pathname.startsWith('/api/')?data(req,u.pathname):await asset(req,env,u)
  const out=new Response(req.method==='HEAD'?null:r.body,r)
  out.headers.set('X-Robots-Tag','noindex, nofollow, noarchive')
  const mayStore=who==='Public viewer' && (u.pathname==='/api/index'||['/app.js','/icons.js','/styles.css','/inter.woff2'].includes(u.pathname))
  out.headers.set('Cache-Control',mayStore?'private, no-cache':'private, no-store')
  out.headers.set('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'")
  if(u.pathname.startsWith('/files/')&&/^text\/html\b/i.test(out.headers.get('Content-Type')||'')){
   out.headers.set('Content-Security-Policy',"sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")
   out.headers.set('Referrer-Policy','no-referrer')
  }else out.headers.set('Referrer-Policy','same-origin')
  out.headers.set('X-Content-Type-Options','nosniff')
  return out
 }
}
