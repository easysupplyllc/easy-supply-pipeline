import {websIssue} from '../public/webs.js'
import {websBoard,websReason} from '../src/state-adapters.js'
// Offline only. node scripts/cycle-audit.mjs UTC_TICK before.json after.json
// Input snapshots are unmodified GET /api/coverage arrays bracketing one tick.
// Include ?pages=1 in both requests for a separate pageAudit with individual
// page health and same-slot comparisons. Without it, aggregated pages expose
// the latest attempt only. Never credit every page
// from one observation, or treat an attempted check as a successful refresh.
import {ionReason,leeGrid,washReason,washGrid} from '../src/county-ion.js'
import {westchesterCode,westchesterReason} from '../src/westchester.js'
import {sedgwickCode,sedgwickReason} from '../src/sedgwick-ks.js'
import {summitOhioCode,summitOhioReason} from '../src/summit-oh.js'
import {openCode,openReason} from '../src/county-open.js'
import {clarkCode,clarkReason} from '../src/clark-wa.js'
import {skagitCode,skagitReason} from '../src/skagit.js'
import {cumberlandCode,rssReason} from '../src/cumberland-nj.js'
import {civicReason} from '../src/boards.js'
import {slots,dueAt} from '../src/network.js'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

// nextCheck projects from the nominal :47:00 boundary. An actual dispatch
// may start seconds later, after a hold expires. Record these observations
// separately without changing the expected denominator or rotation credit.
const boards=new Map(slots.map(b=>[b.key,b]))
// Attribute a parser check only to the same failed attempt. Carry no
// notice text and never assign a reason to an unobserved retry.
const parserChecks=[
 ['websCheck','WEBS',websBoard,websReason],
 ['rssCheck','Cumberland',cumberlandCode,rssReason],
 ['civicCheck','Civic',b=>b.format==='civic',civicReason],
 ['washCheck','Washington MD',washGrid,washReason,2],
 ['ionCheck','Lee',leeGrid,ionReason,2],
 ['westchesterCheck','Westchester',westchesterCode,westchesterReason],
 ['sedgwickCheck','Sedgwick',sedgwickCode,sedgwickReason],
 ['summitOhioCheck','Summit OH',summitOhioCode,summitOhioReason],
 ['openCheck','Open',openCode,openReason],
 ['clarkCheck','Clark',clarkCode,clarkReason],
 ['skagitCheck','Skagit',skagitCode,skagitReason]
]
function parserEvidence(row){
 const matches=parserChecks.filter(([field])=>Object.hasOwn(row,field))
 const hasField=Object.hasOwn(row,'websField')
 if(hasField&&(row.websCheck!=='notice fields'||!websIssue(row.websField)))throw Error('Unpaired WEBS field')
 if(!matches.length)return {}
 const board=boards.get(row.key),f=row.failuresByPage?.[0],d=f?.diagnostic
 const [field,name,scope,reason,page=1]=matches[0]
 if(!board||matches.length!==1||!scope(board)||
    row.pages!==1||new URL(board.url).hostname!==row.health.host||board.url!==row.url||row.health.condition!=='layout'||
    row.failuresByPage?.length!==1||f.key!==row.key||f.host!==row.health.host||
    f.lastAttempt!==row.health.lastAttempt||f.condition!=='layout'||
    d?.stage!=='parser'||d.page!==page||page===2&&row.referral!==board.referral||d.status!==200||reason(row[field])!==row[field])
  throw Error('Unpaired '+name+' parser check')
 if(hasField&&field!=='websCheck')throw Error('Unpaired WEBS field')
 return {[field]:row[field],...(hasField?{websField:row.websField}:{})}
}
function afterExpiry(a,start,at){
 const h=a.health,retry=Date.parse(h.retryAt),b=boards.get(a.key)
 return a.pages===1&&b&&b.url===a.url&&new URL(b.url).hostname===h.host&&
  !h.manualHold&&retry>start&&retry<=at&&at<start+13*60000&&
  dueAt(b,Math.floor(start/3600000))&&
  Date.parse(h.nextCheck)===start+(b.every||8)*3600000
}
function index(data){
 const result=new Map()
 for(const row of data){
  if(!row?.key||!row.health||result.has(row.key)||!Number.isSafeInteger(row.pages)||row.pages<1)
   throw Error('Invalid or duplicate coverage group')
  result.set(row.key,row)
 }
 if(!result.size)throw Error('No coverage groups')
 return result
}
const fresh=row=>!row.health.manualHold&&row.originVerified!==false&&row.status==='updated'&&['current','empty'].includes(row.health.condition)&&!row.health.stale
export function expand(data){
 const pages=[]
 for(const group of data){
  if(group.pages===1){pages.push(group);continue}
  if(!Array.isArray(group.observations)||group.observations.length!==group.pages)
   throw Error('Missing individual observations')
  const keys=new Set(group.observations.map(o=>o.key))
  if(group.failuresByPage?.some(f=>!keys.has(f.key)))throw Error('Unmatched failure')
  for(const {key,health,page,confirmed,identified,measured,navigation} of group.observations){
   if(!key||!health||!health.host)throw Error('Invalid page observation')
   const ok=['current','empty'].includes(health.condition)&&!health.stale
   // A grouped feed's failures are sparse and may be in a different
   // order. Never attribute a sibling's transport error to this page.
   const errors=(group.failuresByPage||[]).filter(f=>f.key===key)
   if(errors.length>1||errors.some(f=>ok||f.host!==health.host||
      f.condition!==health.condition||f.lastAttempt!==health.lastAttempt))
    throw Error('Ambiguous page failure')
   const sample=group.key==='tx'?{confirmed,identified,measured,navigation}:undefined
   pages.push({key:group.key+'/'+key,health,referral:group.referral,originVerified:group.originVerified,failuresByPage:errors,sample,url:JSON.stringify([group.url,health.host,page]),
    pages:1,status:ok?'updated':'failed',refreshed:ok?1:0})
  }
 }
 return pages
}
export function auditTick(tick,before,after){
 const result=compareTick(tick,before,after)
 if([...before,...after].some(r=>r.pages>1&&r.observations))
  result.pageAudit=compareTick(tick,expand(before),expand(after))
 return result
}
export function compareTick(tick,before,after){
 const start=Date.parse(tick)
 if(!Number.isFinite(start)||new Date(start).toISOString()!==tick||!tick.endsWith(':47:00.000Z'))
  throw Error('Expected scheduled UTC tick')
 const prior=index(before),next=index(after)
 const rotation={healthy:[],regressed:[],recovered:[],failedAgain:[],first:[],otherInterval:[]}
 const out={tick,rotation,expected:0,observed:0,missing:[],changed:[],held:[],healthy:[],recovered:[],
  failed:[],aggregated:[],holdViolations:[],unexpected:[],added:[...next.keys()].filter(k=>!prior.has(k))}
 for(const [key,a] of prior){
  const b=next.get(key)
  const due=a.health.nextCheck===tick
  if(due)out.expected++
  if(!b||b.url!==a.url||b.referral!==a.referral||b.health.host!==a.health.host||a.pages!==b.pages){
   out.changed.push(key)
   continue
  }
  const check=parserEvidence(b)
  const at=Date.parse(b.health.lastAttempt)
  const advanced=at>=start&&at<start+3600000&&at>(Date.parse(a.health.lastAttempt)||0)
  if(a.pages===1&&advanced&&(a.health.manualHold||at<Date.parse(a.health.retryAt)))out.holdViolations.push(key)
  if(!due){
   if(advanced&&afterExpiry(a,start,at)){
    (out.afterExpiry??=[]).push({key,retryAt:a.health.retryAt,attempt:b.health.lastAttempt,
     condition:b.health.condition,...check})
   }else if(advanced)out.unexpected.push(key)
   continue
  }
  // nextCheck advances with wall time even if a dispatch never ran.
  // A persisted host cooldown cannot by itself explain another missed
  // check. Require a new hold or an extended retry beyond this tick.
  const deferred=a.health.condition==='deferred'
  const held=b.health.condition==='deferred'&&(!deferred||
   b.health.manualHold&&!a.health.manualHold||
   Date.parse(b.health.retryAt)>Math.max(start,Date.parse(a.health.retryAt)||0))
  // Track the return of previously deferred pages independently from
  // ordinary rotation health. A timeout is service, never a recovery.
  const follow=deferred?(out.deferrals??={resumed:[],failed:[],heldAgain:[],missed:[]}):null
  if(!advanced){
   if(follow)follow[held?'heldAgain':'missed'].push(key)
   if(held)out.held.push(key)
   else out.missing.push(key)
   continue
  }
  out.observed++
  // Preserve losses for diagnostics, but only an eligible successful
  // attempt can demonstrate a new page binding or sampling gain.
  const success=b.pages===1&&!out.holdViolations.includes(key)&&fresh(b)&&Date.parse(b.health.lastSuccess)===at&&b.refreshed===1
  // Compare only newly observed pages. Missing metadata is unknown,
  // never a gain, a loss or evidence that a sample covers the board.
  if(a.sample&&b.sample){
   for(const k of ['confirmed','identified','measured','navigation']){
    const prev=a.sample[k],next=b.sample[k]
    if(typeof prev!=='boolean'||typeof next!=='boolean'||prev===next)continue
    if(next&&!success)continue
    const delta=(out.sampling??={})[k]??={gained:[],lost:[]}
    delta[next?'gained':'lost'].push(key)
   }
  }
  if(b.pages>1){out.aggregated.push({key,pages:b.pages,refreshed:b.refreshed,conditions:b.pageConditions});continue}
  if(follow)follow[success?'resumed':'failed'].push(key)
  const last=Date.parse(a.health.lastAttempt)
  // A rotation is eight UTC ticks. Neither a seed nor a recent attempt
  // outside the matching slot counts as a previous successful cycle.
  if(!a.health.lastAttempt)rotation.first.push(key)
  else if(!(last>=start-8*3600000&&last<start-7*3600000))rotation.otherInterval.push(key)
  else{
   const was=fresh(a)&&Date.parse(a.health.lastSuccess)===last&&a.refreshed===1
   rotation[success?(was?'healthy':'recovered'):(was?'regressed':'failedAgain')].push(key)
  }
  if(success){
   out.healthy.push(key)
   if(!fresh(a)&&a.health.condition!=='initial')out.recovered.push(key)
  }else out.failed.push({key,condition:b.health.condition,diagnostic:b.failuresByPage?.[0]?.diagnostic,...check})
 }
 return out
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [tick,before,after]=process.argv.slice(2)
 const read=path=>JSON.parse(readFileSync(path,'utf8'))
 const result=tick==='--hosts'?hostIncidents(...process.argv.slice(3).map(read)):auditTick(tick,read(before),read(after))
 console.log(JSON.stringify(result))
}

// Multiple /coverage?pages=1 captures, in time order. Last-attempt
// snapshots cannot establish how many unobserved attempts occurred.
// Shard timestamps are not evidence of request ordering within a tick.
export function hostIncidents(...captures){
 if(!captures.length)throw Error('Missing captures')
 const events=new Map(),latest=new Map(),hosts=new Map()
 for(const data of captures){
  for(const group of index(data).values()){
   const keys=group.pages===1?[group.key]:group.observations?.map(p=>p.key)
   if(!keys||group.failuresByPage?.some(f=>!keys.includes(f.key)))throw Error('Unmatched failure')
  }
  for(const row of index(expand(data)).values()){
   const h=row.health,host=h.host,errors=row.failuresByPage||[],f=errors[0]
   if(typeof host!=='string'||!/^[a-z0-9.-]+$/.test(host)||errors.length>1||
     f&&(f.host!==host||f.condition!==h.condition||f.lastAttempt!==h.lastAttempt))
    throw Error('Ambiguous observation')
   const page=JSON.stringify([host,row.key,row.url])
   const at=Date.parse(h.lastAttempt)
   // Check chronology before a deferred or unattempted observation
   // replaces the last known timestamp. A first hold may have no history.
   const prior=latest.get(page)?.at
   if(h.lastAttempt!=null&&(typeof h.lastAttempt!=='string'||!Number.isFinite(at))||
      Number.isFinite(prior)&&!(at>=prior))throw Error('Invalid attempt order')
   if(h.condition==='deferred'||!h.lastAttempt){
    // A deferral can retain an old timestamp. Never recreate the
    // previous event from it, nor count it again on later captures.
    latest.set(page,{host,key:row.key,at,condition:h.condition})
    continue
   }
   latest.set(page,{host,key:row.key,at,condition:h.condition})
   const success=h.lastSuccess===h.lastAttempt&&['current','empty','stale'].includes(h.condition)
   const d=f?.diagnostic
   const slow=h.condition==='transient'&&d?.stage==='request'&&d.transport==='timeout'&&d.duration==='15s+'
   const kind=success?'success':slow?'slowTimeout':f?h.condition:'unknown'
   const id=JSON.stringify([page,at])
   const event={host,key:row.key,at:h.lastAttempt,kind,stage:d?.stage,transport:d?.transport,duration:d?.duration,status:d?.status}
   if(events.has(id)&&JSON.stringify(events.get(id))!==JSON.stringify(event))throw Error('Conflicting attempt')
   events.set(id,event)
  }
 }
 function origin(host){
  if(!hosts.has(host))hosts.set(host,{host,deferred:[],unattempted:[],ticks:new Map()})
  return hosts.get(host)
 }
 for(const {host,key,condition,at} of latest.values()){
  if(condition==='deferred')origin(host).deferred.push(key)
  else if(!Number.isFinite(at))origin(host).unattempted.push(key)
 }
 const hour=3600000,offset=47*60000
 for(const event of events.values()){
  const {ticks}=origin(event.host)
  const tick=new Date(Math.floor((Date.parse(event.at)-offset)/hour)*hour+offset).toISOString()
  if(!ticks.has(tick))ticks.set(tick,{tick,attempts:0,success:0,slowTimeout:0,other:0,evidence:[]})
  const bucket=ticks.get(tick)
  bucket.attempts++
  if(event.kind==='success')bucket.success++
  else{
   if(event.kind==='slowTimeout')bucket.slowTimeout++
   else bucket.other++
   bucket.evidence.push(event)
  }
 }
 return [...hosts.values()].map(h=>({...h,ticks:[...h.ticks.values()].sort((a,b)=>a.tick.localeCompare(b.tick))}))
}
