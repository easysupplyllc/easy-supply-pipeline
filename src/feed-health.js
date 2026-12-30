// Keep only fixed categories and timestamps, never response text or arbitrary headers.
const hour=3600000
export function checkResponse(res){
 if(!res.ok)throw Object.assign(Error('HTTP '+res.status),{retry:res.headers.get('retry-after')})
}
export function checkListing(body,retry){
 // Interstitials can arrive with HTTP 200. Require a title, never
 // infer a challenge from page size or a mention inside a notice.
 if(/<title[^>]*>\s*(?:just a moment|access denied|attention required|verify you are human|robot check|making sure you(?:['’]|&#0*39;|&#x0*27;|&apos;)re not a bot[!]?\s*<\/title>)|\/cdn-cgi\/challenge-platform\/[^"' ]*orchestrate|id=["']challenge-form["']/i.test(body.slice(0,65536)))throw Object.assign(Error('challenge'),{retry})
}
// Bound decoded response bytes even without Content-Length (chunked or compressed).
// Only fixed diagnostics leave the fetch path. Never store titles, headers or body text.
export async function listingBody(res,info={},byteLimit=2200000){
 info.status=res.status
 const type=(res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()
 info.media=({'text/html':'html','application/json':'json','text/plain':'text','application/xhtml+xml':'html'})[type]
 if(!['html','json','text'].includes(info.media))info.media=type?'other':'unknown'
 info.stage='headers'
 if(res.status!==200||+res.headers.get('content-length')>byteLimit){
  await res.body?.cancel().catch(()=>{})
  checkResponse(res)
  throw Error(res.status===200?'large':'HTTP '+res.status)
 }
 info.stage='body'
 info.bytes=0
 const reader=res.body?.getReader(),decoder=new TextDecoder()
 let body=''
 if(reader)try{
  while(true){
   const {done,value}=await reader.read()
   if(done)break
   if(info.bytes+value.byteLength>byteLimit){
    info.overLimit=true
    await reader.cancel().catch(()=>{})
    throw Error('large')
   }
   info.bytes+=value.byteLength
   body+=decoder.decode(value,{stream:true})
  }
  body+=decoder.decode()
 }finally{reader.releaseLock()}
 info.stage='listing'
 const title=body.slice(0,65536).match(/<title[^>]*>([^<]{1,300})<\/title>/i)?.[1]?.trim()
 info.title=!title?'none':/^bid postings\b/i.test(title)?'postings':
  /^(?:sign in|log ?in|public login)\b/i.test(title)?'login':
  /^(?:error|page not found|service unavailable)\b/i.test(title)?'error':'other'
 checkListing(body,res.headers.get('retry-after'))
 if(info.title==='login')throw Error('login')
 return body
}
export function category(error){
 if(!error)return null
 if(error==='successor portal')return 'moved'
 if(error==='host cooldown')return 'deferred'
 if(error==='HTTP 429')return 'rate_limit'
 if(error==='login'||error==='HTTP 403'||error==='HTTP 401')return 'restricted'
 if(error==='challenge')return error
 if(/^(?:layout|coverage|shape|duplicates|SyntaxError|incomplete SCBO listing)$/.test(error))return 'layout'
 if(/^(?:large|oversize|size|capacity)$/.test(error))return 'capacity'
 if(/^HTTP [34]/.test(error)&&error!=='HTTP 408')return 'http'
 return 'transient'
}
export function cooldown(reason,previous,at,retry){
 const failures=Math.min(32,(previous?.failures||0)+1)
 const kind=category(reason),now=Date.parse(at)
 const base=({moved:24,restricted:24,challenge:24,rate_limit:4,http:8})[kind]||0.5
 const backoff=Math.min(168,base*2**(failures-1))*hour
 const request=retry&&/^\d+$/.test(retry)?Number(retry)*1000:
  retry?.endsWith('GMT')?Date.parse(retry)-now:0
 // A longer explicit server hold always wins over our own backoff.
 if(request>365*24*hour)return {failures,manualHold:true}
 return {failures,serverHold:request>0,retryAt:new Date(now+Math.max(backoff,request||0)).toISOString()}
}
export const paused=(r,now)=>!!r?.manualHold||Date.parse(r?.retryAt)>now

// Earliest eligible hourly rotation, expressed as a UTC hour, not a guarantee.
export function boardHealth(b,now){
 const period=b.every||8
 const after=Math.max(now,Date.parse(b.retryAt)||0,(Date.parse(b.attempted)||0)+hour/2)
 const tick=Math.ceil((after-47*60000)/hour)
 const next=tick+(b.slot%period-tick%period+period)%period
 const stale=!Number.isFinite(Date.parse(b.checked))||now-Date.parse(b.checked)>(period+3)*hour
 return {host:new URL(b.url).hostname,condition:category(b.failure)||(stale?'stale':!b.attempted?'initial':b.read?'current':'empty'),
  stale,lastSuccess:b.checked||null,lastAttempt:b.attempted||null,failures:b.failures||0,
  retryAt:b.retryAt||null,manualHold:!!b.manualHold,nextCheck:b.manualHold?null:new Date(next*hour+47*60000).toISOString()}
}

export function coreHealth(f,state,base,now,maxAge,hourly){
 const lastSuccess=state?.current?.checked||base.checked
 const stale=Date.parse(now)-Date.parse(lastSuccess)>maxAge
 const after=Math.max(Date.parse(now),Date.parse(state?.retryAt)||0,(Date.parse(state?.attempted)||0)+hour*0.75)
 let tick=Math.ceil((after-47*60000)/hour)
 if(!hourly)tick+=Math.min((34-tick%24)%24,(43-tick%24)%24)
 return {host:new URL(f.url).hostname,condition:category(state?.reason)||(stale?'stale':!state?.current?'initial':state.current.read?'current':'empty'),
  lastSuccess,stale,lastAttempt:state?.attempted||null,failures:state?.failures||0,
  retryAt:state?.retryAt||null,manualHold:!!state?.manualHold,nextCheck:state?.manualHold?null:new Date(tick*hour+47*60000).toISOString()}
}

// Only origins split across independent scheduled objects need shared holds.
// The coordinator stores no URLs, response bodies, decisions or customer data.
const shared=new Set(['bidauthor.com','www.txsmartbuy.gov','scbo.sc.gov','data.cityofnewyork.us',
 'www.governmentcontracts.us','data.montgomerycountymd.gov','data.austintexas.gov','city.milwaukee.gov'])
export const coordinated=host=>shared.has(host)
export function hostGate(env,url){
 const host=new URL(url).hostname
 if(!coordinated(host)||!env?.REVIEW_LOG)return null
 const stub=env.REVIEW_LOG.getByName('notice-hold-v1-'+host)
 return async state=>{
  const options=state?{method:'POST',body:JSON.stringify({retryAt:state.retryAt||null,manualHold:!!state.manualHold})}:{method:'GET'}
  const res=await stub.fetch('https://holds.internal/',options)
  if(!res.ok)throw Error('hold unavailable')
  const hold=await res.json()
  if(!hold||hold.version!==1)throw Error('hold version')
  return paused(hold,Date.now())?{manualHold:hold.manualHold,retryAt:hold.retryAt}:null
 }
}
export async function holdObject(req,store){
 let hold=await store.get('pause')
 if(req.method==='POST'){
  const {manualHold,retryAt}=await req.json()
  if(manualHold!==true&&!(typeof retryAt==='string'&&Number.isFinite(Date.parse(retryAt))))return new Response(null,{status:400})
  // Serialize compare-and-extend with the DO storage transaction when available.
  const extend=async tx=>{
   const current=await tx.get('pause')
   if(current?.manualHold||!manualHold&&current?.retryAt>=retryAt)return current
   const next={manualHold:!!manualHold,retryAt:manualHold?null:retryAt}
   await tx.put({pause:next})
   return next
  }
  hold=store.transaction?await store.transaction(extend):await extend(store)
 }
 return Response.json({version:1,...hold})
}
export function hostFailure(reason,state,now){
 return ['restricted','rate_limit','challenge'].includes(category(reason))||
  reason==='HTTP 503'&&(state.manualHold||state.serverHold||Date.parse(state.retryAt)>now+hour)
}
