import {stateFeeds} from './state-sources.js'
import {eastReceipt} from './east-providence.js'
import {wichitaClock} from './wichita.js'
import {franklinClock} from './franklin-ky.js'
import {njPairs} from '../public/nj.js'
import {iowaPairs,iowaTime,recentIowa,iowaTracked} from '../public/iowa.js'
import {websNotice} from '../public/webs.js'
import {indianaClock} from '../public/indiana.js'
import {memphisChecks} from './memphis.js'
import {waterReceipt} from './portland-water.js'
import {berkeleyReceipt} from './berkeley-ca.js'
import {mixedFacilities,safetyShoes,chemicalInputs} from '../public/supply-terms.js'
import {pastDisplay,tenantTime,screeningClock} from './bonfire.js'
import {countyFields} from './county-watch.js'
import {esbdHold,esbdTime,esbdKey} from '../public/esbd-dates.js'
import {listingDay,recentCounty,retiredAlias} from './backlog.js'
import {overlappingEvents,archivedMirrors} from './event-view.js'
import {reporter,reporterTime,reporterCopies} from '../public/ny-reporter.js'
import {easternCutoff} from '../public/cutoff.js'
import {disputedCountyDates,matchCountyTitles,matchDistrictTitles,reviewVersions,indexOccurrence,reusedMaryland,retainedIndexLosses,indexRouteOrder} from './index-versions.js'
import {priority as rank} from './priority.js'
import {output} from './output.js'
import {bostonDue,scClock,alaskaDateConflict,washingtonDetail,washingtonRecord,bidAuthorStates,bonfireDetail,bonfireRecord,linkedCountyConflicts,countyBuyer,sharedCountyNumbers,countyHistory,parallelCounty,countyTitle,countyListing,marylandSubject,retainedIndexDate,supplement,noticeKey,listingIdentity,civicPosting,postingId,issuerIndex,secondaryKey,indexLots,statusAlert} from '../public/notice-key.js'
import {fitScore,uconnPair,cityMirrors,sparcMirrors,districtMirrors,beachDetail,paReceipt,vermontReceipt} from '../public/trades.js'
import {screening} from './screening.js'
import {issuerClock} from './issuer-clock.js'
import {network,slots,texasChecks,texasDepartures,savedWashington,buyerTimes,aliasNotices} from './network.js'
import {workSources} from './market-store.js'
import {recordFor} from './review.js'
import {watch,targets,requiresReview} from './market-watch.js'
import {eastern} from './markets.js'
import {snapshot} from './pipeline.js'
import updates from './updates.json' with {type:'json'}

const lapacBoards=new Map(slots.filter(s=>s.format==='lapac').map(s=>[s.key,s.url]))
const ion=new Map(slots.filter(s=>s.format==='ion').map(s=>[s.key,s]))
// Retain outage evidence for linked projects. A held state exchange
// must neither suppress another issuer nor start a fresh supply review.
const stateExchanges=new Set(slots.filter(b=>['az','mnosp','bso','arosp','aloha','ne','vt'].includes(b.format)&&stateFeeds[b.state]?.includes(b.key)).map(b=>b.key))
const localRegister=new Set(['county26085','enfieldnh','derrynh','newtonks','randwv','fdlwi','county20103','dovernh','ctdot','ucaar','cassmi'])
const requiresObservation=key=>stateExchanges.has(key)||localRegister.has(key)
function currentRegister(s){
 const h=s.health
 return observed(s)&&h&&!h.manualHold&&!h.failures&&!h.retryAt&&h.lastSuccess===s.checked&&h.lastAttempt===s.checked
}
// combine() can expose a seed as updated until the first attempt.
// Never use a seed to suppress a secondary notice or reopen a cutoff.
function observed(s){
 return s.status==='updated'&&s.originVerified!==false&&
  (!s.pages||s.refreshed===s.pages)&&(!s.health||s.health.condition==='current'&&!s.health.stale)
}
// Require the exact public event detail and code on a known issuer.
// A disappearance is a reason to check, never an adjudicated cancellation.
// An issuer posting can be duplicated on the department board. Require
// a fresh portal with the same closing time. Retain both revisions in
// the screening receipt, never suppress a project, changed date or loss.
function campusMatches(sources,records){
 const main=sources.find(s=>s.key==='jgUConnFullSuite')
 const campus=sources.find(s=>s.key==='uconn')
 const twins=new Map()
 if(!main||!campus||!observed(main)||!main.health||main.health.manualHold||
    main.health.retryAt||main.health.failures||!observed(campus)||!campus.health||
    campus.health.manualHold||campus.health.retryAt||campus.health.failures)return twins
 for(const item of campus.items){
  const matches=main.items.filter(i=>i.id===item.id)
  const portal=matches[0]
  if(matches.length!==1||!uconnPair(item,portal)||item.kind!=='Solicitation'||portal.kind!==item.kind||
     !portal.close||!item.rev?.startsWith(portal.close+' ')||!item.groups?.length||
     JSON.stringify(item.groups)!==JSON.stringify(portal.groups)||recordFor(item,records)||recordFor(portal,records))continue
  twins.set(item,portal)
  twins.set(portal,item)
 }
 return twins
}
function cityCopies(sources,records){
 const rows=(key,state)=>{
  const s=sources.find(s=>s.key===key)
  if(!s?.health||!observed(s)||s.health.manualHold||s.health.retryAt||s.health.failures||s.missing?.overflow)return []
  return [...s.items,...(s.missing?.items||[])].map(row=>({...row,state:row.state||state,fit:row.groups?.length,row}))
 }
 const tracked=i=>recordFor(i,records)
 return new Set([...sparcMirrors(rows('wresa','MI'),rows('deadlineMI','MI'),tracked,records),
  ...cityMirrors(rows('epri','RI'),rows('deadlineRI','RI'),tracked,'epri'),
  ...districtMirrors(rows('mdmcps','MD'),rows('deadlineMD','MD'),tracked,records),
  ...cityMirrors(rows('county24510','MD'),rows('deadlineMD','MD'),tracked,'county24510'),
  ...cityMirrors(rows('worcesterma','MA'),rows('deadlineMA','MA'),tracked,'worcesterma'),
  ...cityMirrors(rows('boston','MA'),rows('deadlineMA','MA'),tracked,'boston',records),
  ...cityMirrors(rows('miamibeach','FL'),rows('deadlineFL','FL'),tracked,'miamibeach')])
}
const statusBoards=new Map(slots.filter(b=>['ion','civic','bonfire'].includes(b.format)).map(b=>[b.key,b]))
function statusChecks(sources,live,records){
 const checks=new Map()
 for(const s of sources){
  const b=statusBoards.get(s.key)
  const grid=s.key==='iwwashcomd'
  if(!b||s.originVerified===false&&!(grid&&s[savedWashington]))continue
  const current=s.originVerified!==false&&s.status==='updated'&&(!s.pages||s.refreshed===s.pages)&&
   (!s.health||!s.health.stale&&['current','empty'].includes(s.health.condition))
  // Keep verified Bonfire withdrawals and Washington component
  // changes through outages. Seeds do not establish a previous hold.
  const witnessed=Number.isFinite(Date.parse(s.health?.lastSuccess))&&
   Date.parse(s.health?.lastAttempt)>=Date.parse(s.health.lastSuccess)
  const observedProject=(b.format==='bonfire'||grid)&&witnessed
  const retained=!current&&observedProject
  if(!current&&!retained)continue
  // If a reassigned detail itself disappears, its last missing row
  // can outlive the original code. Keep one reference check until a
  // listed detail supersedes it. Prefer direct evidence of absence.
  const lost=new Map()
  // Never put expired reference evidence into screening or extensions.
  const absent=[...(s.missing?.items||[])]
  // Public status-only notices can hold a decision but cannot become
  // screening jobs, clock evidence or a new import match.
  const postings=[...s.items]
  if(observedProject){
   for(const [href,id] of s.missing?.statusNotices||[])
    postings.push({href,id,kind:'Solicitation',statusNotice:true})
   for(const [href,id] of s.missing?.outsideScreen||[])
    postings.push({href,id,kind:'Solicitation',outsideScreen:true})
   const listed=new Set(postings.map(i=>i.href))
   // Treat compact and full absences alike. Below, exact returns
   // suppress their own loss and listed routes have no fallback.
   for(const [href,id,missingSince] of s.missing?.statusOnly||[])
    absent.push({href,id,missingSince,kind:'Solicitation'})
   // A compact observation can overlap the ordinary backlog. Compare
   // actual instants (whole seconds sort after fractions as strings).
   // Keep one exact warning per code and only the newest fallback.
   const instant=row=>{
    const ms=Date.parse(row.missingSince)
    return Number.isFinite(ms)?ms:-Infinity
   }
   const newer=(a,b)=>!b||instant(a)>instant(b)||
    instant(a)===instant(b)&&a.missingSince<b.missingSince
   const restored=new Set(postings.map(i=>JSON.stringify([i.href,i.id])))
   for(const i of absent)if(i.kind==='Solicitation'&&i.id&&i.missingSince&&
    !restored.has(JSON.stringify([i.href,i.id]))){
    if(!lost.has(i.href))lost.set(i.href,{codes:new Map()})
    const group=lost.get(i.href)
    if(newer(i,group.codes.get(i.id)))group.codes.set(i.id,i)
    if(!listed.has(i.href)&&newer(i,group.last))group.last=i
   }
   // A newly linked detail may have been filtered before the outage.
   // An incomplete retained screen says nothing about that route. Do
   // not invent a disappearance date or replace an existing warning.
   if((retained||grid)&&s.read>listed.size){
    const prefix=new URL(b.url).origin+'/opportunities/'
    for(const p of live){
     const routes=new Set([p.url,...(p.links||[]).map(l=>l.url)])
     for(const href of routes){
      if(typeof href!=='string'||(grid?!washingtonDetail(href):!href.startsWith(prefix)||!bonfireDetail(href))||
         listed.has(href)||lost.has(href))continue
      if(!checks.has(p.id))checks.set(p.id,[])
      checks.get(p.id).push({feed:s.key,href,reason:'verify listing visibility',...(retained?{retained:true}:{}),missingSince:null})
     }
    }
   }
  }
  for(const row of [...postings,...absent]){
   if(row.kind!=='Solicitation'||!row.id||!row.href||!URL.canParse(row.href))continue
   const url=new URL(row.href)
   if(url.origin!==new URL(b.url).origin||url.username||url.password||url.hash)continue
   if(b.format==='civic'?!civicPosting(row.href):b.format==='ion'?
      !/^\/PublicDetail\.aspx\?bidID=\d+&SourceType=1$/.test(url.pathname+url.search):
      !bonfireDetail(row.href))continue
   if(observedProject&&row.missingSince&&lost.get(row.href)?.codes.get(row.id)!==row)continue
   const changedRole=grid&&observedProject&&!row.missingSince&&s.missing?.roleChanges?.includes(washingtonDetail(row.href))
   const alert=changedRole?'verify component role':row.missingSince?'absent from listing':row.outsideScreen?'verify listing scope':row.statusNotice||statusAlert(row.label)?'verify issuer status':null
   // A reused detail is a reason to verify the original, even
   // after its disappearance ages out. Never attach the new reference
   // to that decision, or let a removed alias block an exact return.
   const checkReference=(observedProject||grid)&&!row.missingSince
   if(!alert&&!checkReference)continue
   for(const p of live)if(p.url===row.href||p.links?.some(l=>l.url===row.href)){
    // A restored reference is not an unambiguous match if another
    // tracker record (including a prior pass) owns the same detail.
    // Repeated links inside one record still represent one owner.
    const prior=lost.get(row.href)
    const reassigned=checkReference||prior?.last===row&&!prior.codes.has(p.code)
    // An exact reference can still have competing owners when its
    // last evidence is a compact absence. Never infer ownership
    // from a different code that inherited the same detail URL.
    const ambiguous=p.code===row.id&&(grid?!washingtonRecord(row.href,row.id,records):
     observedProject&&!bonfireRecord(row.href,row.id,records))
    const reason=p.code!==row.id?(reassigned?'verify issuer reference':null):
     alert||(ambiguous?'verify tracker match':null)
    if(!reason)continue
    if(!checks.has(p.id))checks.set(p.id,[])
    checks.get(p.id).push({feed:s.key,href:row.href,reason,...(ambiguous&&alert?{ambiguousOwner:true}:{}),...(retained?{retained:true}:{}),missingSince:row.missingSince||null})
   }
  }
 }
 // One decision can have several independently held detail routes.
 // Arrival order must not change its review evidence or work digest.
 for(const rows of checks.values())if(rows.length>1)rows.sort((a,b)=>{
  const x=JSON.stringify(a),y=JSON.stringify(b)
  return x<y?-1:x>y?1:0
 })
 return checks
}
async function fingerprint(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value))
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
 return [...hash.slice(0,12)].map(x=>x.toString(16).padStart(2,'0')).join('')
}
// Project only the evidence belonging to this observation. A non-fit
// row can supply the only reported time even after its link is lost.
function texasEvidence([,href,details,retained,returned,time,notice],displayed){
 return {
  ...(notice||statusAlert(details?.[0])?{statusNotice:true}:{}),
  ...(details===null?{outsideFilter:true}:displayed&&JSON.stringify(details)!==displayed?{differentDetails:true}:{}),
  ...(esbdTime(time)?{esbdTime:time}:{}),
  ...(retained?{retained:true}:{}),
  ...(href&&returned?{recovered:true}:{})
 }
}
// A missing screen is not proof that the issuer removed the listing.
// Group only eligible historical fits. An exact off-filter observation
// belongs beside them, never in the headline or a new screening job.
function texasHistory(source,day){
 const groups=new Map(),first=new Map()
 for(const i of source.missing?.items||[]){
  // Preserve normal queue accounting for past and unrelated rows.
  if(i.kind!=='Solicitation'||!i.missingSince||i.due&&i.due<day){
   first.set(i,null)
   continue
  }
  const key=esbdKey(i.id,i.buyer)
  if(!groups.has(key))groups.set(key,{prior:new Map(),other:[]})
  const identity=JSON.stringify([i.missingSince,i.href,i.due,i.close,i.label,i.groups,i.posted,i.rev])
  groups.get(key).prior.set(identity,i)
 }
 if(!groups.size)return first
 // Resolve presence before the main loop drops elapsed listings.
 // A fresh fit still occupies this exact buyer and code, even if
 // every day has passed. A failed page alone cannot retire history.
 for(const i of source.items){
  if(i.kind!=='Solicitation'||i.missingSince)continue
  const key=esbdKey(i.id,i.buyer),group=groups.get(key)
  if(!group)continue
  const fits=i.esbdCopies?.filter(([,,details])=>details)
  if(fits?.length&&fits.every(([,,,held])=>held))group.saved=fits
  else groups.delete(key)
 }
 for(const r of source[texasChecks]||[]){
  if(r.outsideFilter)groups.get(esbdKey(r.id,r.buyer))?.other.push(r)
 }
 for(const {prior,other,saved} of groups.values()){
  // Most recent observed absence first, then exact evidence for ties.
  const entries=[...prior].sort(([a,x],[b,y])=>y.missingSince.localeCompare(x.missingSince)||(a<b?-1:a>b?1:0))
  const rows=entries.map(([,i])=>({href:i.href,due:i.due,prior:true,absentOn:i.missingSince.slice(0,10),
   ...(esbdTime(i.close)?{esbdTime:i.close}:{})}))
  // reconcileTexas already orders and deduplicates these tuples. Keep
  // the recovery instant in the private receipt only.
  for(const r of other)rows.push({href:r.href,due:r.due,outsideFilter:true,
   ...(r.statusTitle?{statusNotice:true}:{}),
   ...(r.esbdTime?{esbdTime:r.esbdTime}:{}),...(r.retained?{retained:true}:{}),
   ...(r.recovered?{recovered:true}:{})})
  const binding=entries.length>1||other.length||saved?
   ['ESBD history',entries.map(([id])=>id),rows.slice(entries.length),other.map(r=>r.statusTitle?[r.returned,r.statusTitle]:r.returned)]:null
  // A retained fit can reach this review only if the ordinary
  // screen or dispute expired. Bind its revision privately and show
  // each route with its own clock. Calendar labels are display only.
  if(saved){
   binding.push(['Retained fits',saved])
   for(const copy of saved)rows.push({due:copy[0],href:copy[1],...texasEvidence(copy)})
  }
  const display=rows.map(row=>row.due&&row.due<day?{...row,elapsed:true}:row)
  first.set(entries[0][1],{rows:display,binding})
 }
 return first
}
export async function plan(sources,docs,choices,records,now,receipts={}){
 // Prefer the existing national record, even if the regional page
 // spells out a different buyer name. Preserve differing dates for review.
 const indexed=new Set(),route=i=>JSON.stringify([i.href,i.due])
 for(const s of sources)if(s.key==='syndication')for(const i of [...s.items,...(s.missing?.items||[])])indexed.add(route(i))
 sources=sources.map(s=>!/^deadline[A-Z]{2}$/.test(s.key)?s:{...s,items:s.items.filter(i=>{
  const k=route(i)
  if(indexed.has(k))return false
  indexed.add(k)
  return true
 })})
 const districtMissing=new WeakMap()
 sources=matchDistrictTitles(matchCountyTitles(sources),districtMissing)
 const local=eastern(now),day=local.slice(0,10)
 const txDay=listingDay(now,'tx')
 const sourceDay=key=>key==='tx'?txDay:listingDay(now,key,day)
 const at=new Date(now).getTime()
 const unresolved=p=>p.due&&easternCutoff(p.due)===null
 const tracked=records.filter(p=>['Active review','Research hold','Preparing','Sourcing'].includes(p.stage)&&!p.parked)
 const active=tracked.filter(p=>(!p.due||unresolved(p)||easternCutoff(p.due)>at))
 const jobs=[],issues=[],limited=[],seen=new Set(),holds=new Set(),signals=[]
 let rows=0,known=0,past=0,deferred=0
 if(!choices)issues.push('decision log unavailable')
 if(!docs)issues.push('monitor unavailable')
 const live=active.filter(p=>!choices?.some(c=>c.id===p.id&&c.revision===p.revision&&c.choice==='pass'))
 // Expired tracker cutoffs are normally invisible. Only an exact, current,
 // unambiguous issuer extension earns a verification task. It cannot revive
 // production, overwrite a pass, or change the recorded deadline.
 const expired=tracked.filter(p=>p.due&&!unresolved(p)&&easternCutoff(p.due)<=at&&
  !choices?.some(c=>c.id===p.id&&c.revision===p.revision&&c.choice==='pass'))
 // An onboarding snapshot may be recent and still lack a scheduled
 // issuer check. Retain the listing and its exact receipt identity, but
 // apply the existing recheck rule even after index-version grouping.
 const rankStatus=new Map(sources.map(s=>[s.key,
  s.health?.condition==='initial'||s.health?.stale||s.health?.manualHold||s.originVerified===false
   ?'recheck':s.status]))
 const md=sources.find(s=>s.key==='mdopen')
 const official=md?[...md.items,...(md.missing?.items||[])].filter(countyListing):[]
 const copies=sources.filter(s=>s.key==='gc').flatMap(s=>[...s.items.flatMap(x=>x.countyVersions||[x]),...(s.missing?.items||[])])
 const sharedNumbers=sharedCountyNumbers(official)
 const history=countyHistory(official,day,copies)
 // Only genuine competing county versions apply to every linked
 // project. Incomplete index evidence belongs to the exact aliases
 // identified below, even when the shared title needs screening.
 const officialParallel=parallelCounty(official.filter(i=>!history.has(i)))
 const parallel=new Set(officialParallel),disputes=new Map()
 const unverified=new Map()
 const linkedConflicts=linkedCountyConflicts(official,copies,records,day,parallel,unverified)
 const dated=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
 const reused=await reusedMaryland(sources,day,fingerprint)
 // An omission cannot establish reuse or clear an earlier hold.
 // Bind only the observed path, never a sibling with the same code.
 const gaps=new Map()
 for(const source of sources)if(source.key==='gc')for(const [href,until] of source.missing?.mdGaps||[])
  if(until>at)gaps.set(href,Math.max(until,gaps.get(href)||0))
 if(gaps.size){
  issues.push('gc Maryland index history incomplete')
  for(const href of new Set(copies.filter(i=>marylandSubject(i)&&gaps.has(i.href)).map(i=>i.href)))
   reused.set(href,await fingerprint(['Maryland history incomplete',href,gaps.get(href),reused.get(href)]))
 }
 const indexHolds=new Set()
 // An approval attached to an ambiguous detail cannot identify the
 // intended lot. Scope the hold to that URL and code, even if an index
 // copy lacks a deadline or its screening receipt is still current.
 const ambiguous=new Map()
 for(const i of copies)if(reused.has(i.href)&&marylandSubject(i)){
  if(!ambiguous.has(i.href))ambiguous.set(i.href,[])
  ambiguous.get(i.href).push(i)
 }
 // A full backlog can evict every copy, including the only row
 // carrying a project's code. Preserve that hold without creating
 // a listing from a gap or attaching the decision to another code.
 const omitted=new Set()
 for(const source of sources)if(source.key==='gc')for(const [key,until] of source.missing?.mdGapCodes||[])
  if(until>at)omitted.add(key)
 if(ambiguous.size||omitted.size)for(const p of live)for(const url of new Set([p.url,...(p.links||[]).map(l=>l.url)])){
  const rows=ambiguous.get(url)||[]
  if(!rows.some(i=>i.id===p.code)&&!omitted.has(JSON.stringify([url,p.code])))continue
  // A different lot on that URL need not block an independently
  // identified county posting. Require a current, exact witness.
  // Existing date and amendment holds remain authoritative below.
  const witness=md&&observed(md)&&!sharedNumbers.has(p.code)&&md.items.some(r=>
   countyListing(r)&&r.id===p.code&&countyBuyer(r,p)&&r.due===p.due?.slice(0,10)&&
   dated(r.due)&&r.due>=day&&dated(r.posted)&&r.posted<=day&&!parallel.has(countyTitle(r))&&
   rows.some(i=>i.id===r.id&&i.label===countyTitle(r)&&i.due===r.due&&
    dated(i.posted)&&i.posted<=day&&!i.missingSince&&!i.indexUnavailable))
  if(!witness)indexHolds.add(p.id)
 }
 for(const [title,ids] of linkedConflicts){
  parallel.add(title)
  for(const id of ids)indexHolds.add(id)
 }
 const dispute=(s,i)=>{
  if(!parallel.size)return
  const title=s.key==='mdopen'&&countyListing(i)?countyTitle(i):
   s.key==='gc'&&marylandSubject(i)?indexTitle(i):null
  if(parallel.has(title))return title
 }
 // A produced choice on the shared county query must not suppress
 // conflicting postings or allow the preparation task to continue.
 // The earlier version can age out or be replaced in place. A single
 // remaining row still cannot validate a different department or day.
 // Keep this hold independent of the listing's screening receipt.
 for(const p of live)if(indexHolds.has(p.id)||official.some(i=>!history.has(i)&&p.code===i.id&&
    (p.url===i.href||p.links?.some(l=>l.url===i.href))&&
    (officialParallel.has(countyTitle(i))||sharedNumbers.has(i.id)||!countyBuyer(i,p)||
     !i.due||p.due?.slice(0,10)!==i.due))){
  holds.add(p.id)
  issues.push(p.id+' verify county listings')
 }
 // A page ordering change cannot resolve competing ESBD dates or
 // transfer a decision to a new agency at the same state detail URL.
 const texasHolds=new Map(),texasReviews=new Map(),texasStatus=new Map()
 // Removed warnings can invalidate old receipts, but cannot hold a
 // decision, create a job or add a link to the current evidence.
 for(const s of sources)if(s.key==='tx')for(const [id,buyer,href,at] of s[texasDepartures]||[]){
  const key=esbdKey(id,buyer)
  if(!texasStatus.has(key))texasStatus.set(key,new Set())
  texasStatus.get(key).add(JSON.stringify([href,at,'removed']))
 }
 for(const s of sources)if(s.key==='tx')for(const i of s[texasChecks]||s.items){
  const days=i.esbdDates
  if(i.statusEpoch||i.retainedAt){
   const key=esbdKey(i.id,i.buyer)
   if(!texasStatus.has(key))texasStatus.set(key,new Set())
   const history=texasStatus.get(key)
   if(i.statusEpoch)history.add(JSON.stringify([i.href,i.statusEpoch]))
   if(i.retainedAt)history.add(JSON.stringify([i.href,'retained',i.outsideFilter,i.due,i.esbdTime,i.statusTitle,i.retainedAt]))
  }
  for(const p of live){
   if(!esbdHold(i,p))continue
   if(!texasHolds.has(p.id))texasHolds.set(p.id,[])
   const signal=[i.id,i.buyer,i.href,days||[i.due]]
   if(i.esbdTime)signal.push([i.due,i.esbdTime])
   if(i.statusTitle)signal.push(['status',i.statusTitle,!!i.retained])
   if(i.statusEpoch)signal.push(['status changed',i.statusEpoch])
   if(i.retainedAt)signal.push(['retained',i.retainedAt])
   if(i.returned)signal.push(['recovered',i.returned])
   texasHolds.get(p.id).push(signal)
   // The keyed listing may be deferred or have left the fit filter.
   // Preserve the public evidence on the decision itself, without
   // creating a match or exposing the underlying screen or receipt.
   if(!texasReviews.has(p.id))texasReviews.set(p.id,new Set())
   const href=typeof i.href==='string'&&i.href.startsWith('https://www.txsmartbuy.gov/esbd/')?i.href:''
   texasReviews.get(p.id).add(JSON.stringify({
    id:i.id,buyer:i.buyer,due:i.due,href,
    ...(dated(i.due)&&i.due<txDay?{elapsed:true}:{}),
    ...(esbdTime(i.esbdTime)?{esbdTime:i.esbdTime}:{}),
    ...(i.statusTitle?{statusNotice:true}:{}),
    ...(i.outsideFilter===true?{outsideFilter:true}:{}),
    ...(i.retained===true?{retained:true}:{}),
    ...(href&&i.recovered===true?{recovered:true}:{})
   }))
  }
 }
 for(const [id,checks] of texasHolds){
  holds.add(id)
  issues.push(id+' verify Texas agency and deadline')
  signals.push([id,'ESBD',checks.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))])
 }
 const issuerStatus=statusChecks(sources,live,records)
 for(const id of issuerStatus.keys())holds.add(id)
 const extensions=new Map()
 const clocks=new Map()
 // Match the dashboard before applying time filters. An expired sibling
 // with a conflicting cutoff still blocks a live production choice. Never
 // create a new job solely for the expired row or hide a fresh index alert.
 const overlaps=overlappingEvents(tracked)
 for(const [key,rows] of overlaps)if(!rows.some(p=>active.includes(p)))overlaps.delete(key)
 const resolved=archivedMirrors(records,live)
 const duplicateJobs=new Map()
 for(const rows of overlaps.values()){
  const ids=rows.map(p=>p.id).sort()
  issues.push(ids.join(' / ')+' verify duplicate issuer event')
  for(const p of rows){
   holds.add(p.id)
   duplicateJobs.set(p.id,{relatedProjects:ids.filter(id=>id!==p.id),duplicateMirrors:[]})
  }
 }
 for(const d of targets(live,[],day)){
  const r=docs?.records.find(x=>x.id===d.id&&x.revision===d.revision&&x.url===d.url)
  if(requiresReview(r,Date.parse(now))){
   holds.add(d.id)
   signals.push([d.id,d.url,r?.hash,r?.changed,r?.failed])
  }
 }
 // Surface an explicit deadline conflict even after the short
 // change history rolls off. Do not mutate a tracker decision or receipt.
 const conflicts=new Map()
 for(const s of sources)if((ion.has(s.key)||s.key==='in')&&observed(s)){
  for(const i of s.items){
   if(i.missingSince||i.kind!=='Solicitation')continue
   const clock=s.key==='in'?indianaClock(i):issuerClock(ion.get(s.key),i)
   // Legacy rows have no printed time. The board URL is shared by
   // every department, so it cannot by itself identify a project.
   if(s.key==='in'&&(!clock||s.health?.manualHold||s.health?.retryAt||s.health?.failures))continue
   if(clock)clocks.set(i,clock)
   if(clock?.utc&&Date.parse(clock.utc)>at&&!statusAlert(i.label)){
    for(const old of expired)if(old.code===i.id&&old.links?.some(l=>l.url===i.href)){
     if(!extensions.has(old))extensions.set(old,[])
     extensions.get(old).push({feed:s.key,href:i.href,clock})
    }
   }
   const p=recordFor(i,live)
   if(!p||!p.links?.some(l=>l.url===i.href)||!p.due||s.key==='in'&&p.code!==i.id)continue
   if(!clock||clock.utc&&Date.parse(clock.utc)===easternCutoff(p.due))continue
   holds.add(p.id)
   if(!conflicts.has(p.id))conflicts.set(p.id,[])
   conflicts.get(p.id).push({feed:s.key,href:i.href,clock})
  }
 }
 for(const [p,clockChecks] of extensions){
  const c=choices?.find(x=>x.id===p.id&&x.revision===p.revision)
  jobs.push({type:'check source',project:p.id,due:p.due,revision:p.revision,sequence:c?.sequence||0,
   clockChecks,possibleExtension:true})
 }
 for(const p of live){
  const c=choices?.find(x=>x.id===p.id&&x.revision===p.revision)
  if(unresolved(p)){
   issues.push(p.id+' verify Eastern cutoff')
   holds.add(p.id)
  }
  // Parsing a newly supported offset does not confirm an uncertain
  // issuer deadline or release an existing verification hold.
  if(!unresolved(p)&&p.uncertain&&(/-0[45]:00$/.test(p.due)||c?.choice==='produce')){
   issues.push(p.id+' verify issuer deadline')
   holds.add(p.id)
  }
  const hours=p.due?(easternCutoff(p.due)-at)/3600000:Infinity
  if(c?.choice==='draft')holds.add(p.id)
  const type=holds.has(p.id)?'check source':c?.choice==='produce'?'prepare':hours<=72?'deadline':null
  if(type)jobs.push({type,...duplicateJobs.get(p.id),
   ...(texasReviews.has(p.id)?{esbdReview:[...texasReviews.get(p.id)].sort().map(row=>JSON.parse(row))}:{}),
   statusChecks:issuerStatus.get(p.id),clockChecks:conflicts.get(p.id),project:p.id,due:p.due,sequence:c?.sequence||0,revision:p.revision})
 }
 const identity=(s,i)=>noticeKey(i.id,i.state||(s.key==='tx'?'TX':s.key==='county06073'?'CA':undefined),i.due,i.label)
 // A receipt on a standalone row must not hide a newly conflicting
 // Maryland date. Evaluate these receipts after binding the evidence.
 const countyIds=new Set(),countyTitles=new Set(),elapsedCounty=new Set()
 // The issuer can also age out first. Keep only an exact, overlapping
 // subject within the same retention window, even on an unchanged feed.
 // A grouping representative is the newest addendum, not necessarily
 // the first date on which the two sources overlapped.
 const indexTitle=i=>supplement(i.label)?.base||i.label
 const earliestPosting=new Map()
 for(const s of sources)if(s.key==='gc'){
  for(const i of [...s.items.flatMap(x=>x.countyVersions||[x]),...(s.missing?.items||[])]){
   if(i.kind!=='Solicitation'||!marylandSubject(i)||!dated(i.due)||i.due<day)continue
   const title=indexTitle(i)
   for(const posted of i.indexPostings||[i.posted]){
    if(!dated(posted)||posted>day)continue
    if(!earliestPosting.has(title)||earliestPosting.get(title)>posted)earliestPosting.set(title,posted)
   }
  }
 }
 // Keep an elapsed official date only as evidence where the posting
 // intervals intersect. Never resurrect it as a separate live task.
 for(const i of official){
  if(!parallel.has(countyTitle(i))||!dated(i.due)||i.due<day||!dated(i.posted)||i.posted>day)continue
  const title=countyTitle(i)
  if(!earliestPosting.has(title)||earliestPosting.get(title)>i.posted)earliestPosting.set(title,i.posted)
 }
 // A date passing on the secondary index cannot resolve an existing
 // disagreement. Keep that row only as evidence for an exact, still
 // relevant county subject. Never emit an expired job or project alert.
 for(const s of sources)if(s.key==='mdopen'){
  for(const i of [...s.items,...(s.missing?.items||[])])if(/^\d{7}$/.test(i.id)&&i.due>=day){
   countyIds.add(i.id)
   countyTitles.add(i.label+' ('+i.id+')')
  }else if(recentCounty(i,day)&&earliestPosting.get(i.label+' ('+i.id+')')<=i.due){
   countyIds.add(i.id)
   elapsedCounty.add(i)
  }
 }
 // Preserve individual index URLs only for a possible date conflict.
 // Same-day agreement keeps its existing single screening task.
 // Require the dated observation from the index parser. Undated
 // historical fragments cannot establish that the dates ever overlapped.
 // Only a surviving issuer interval can connect an earlier mirror
 // to this procurement. Missing issue dates still require review.
 const issued=new Map()
 for(const i of official)if(i.due>=day){
  const title=countyTitle(i),date=dated(i.posted)&&i.posted<=day?i.posted:''
  if(!issued.has(title)||issued.get(title)>date)issued.set(title,date)
 }
 // A failed shard can retain an older snapshot beyond backlog expiry.
 // Use the directory's Eastern retention boundary even without a refresh.
 const earlier=i=>!(i.due<issued.get(indexTitle(i)))&&i.due<day&&retainedIndexDate(i.due,day)&&dated(i.posted)&&i.posted<=i.due&&marylandSubject(i)&&
  countyTitles.has(indexTitle(i))
 const lots=indexLots(records,p=>live.includes(p))
 const countyDates=new Map()
 for(const s of sources)if(s.key==='mdopen'||s.key==='gc'){
  const rows=s.key==='gc'?s.items.flatMap(x=>x.countyVersions||[x]):s.items
  for(const i of [...rows,...(s.missing?.items||[])]){
   if(s.key==='gc')lots.add(i)
   if(!countyIds.has(i.id)||!i.due||i.due<day&&!elapsedCounty.has(i)&&!(s.key==='gc'&&earlier(i))||s.key==='gc'&&i.state!=='MD')continue
   // A disagreement for Lot 1 must not split or re-key Lot 2.
   const title=s.key==='gc'?indexTitle(i):i.label+' ('+i.id+')'
   if(!countyDates.has(title))countyDates.set(title,new Set())
   countyDates.get(title).add(i.due)
  }
 }
 const lateReceipts=new Set(),districtMirrors=new Map(),districtIndex=new WeakMap()
 const districtRows=new Set(sources.find(s=>s.key==='kyjcps')?.items)
 const memphis=memphisChecks(sources.find(s=>s.key==='tnmata'&&observed(s)))
 // An SCBO advertisement can move between categories while older pages
 // are still current. Prefer the hourly supplies copy only for identical
 // fresh, untracked listings. Keep any conflicting or missing evidence.
 const supplies=new Set(),scMirrors=new Set()
 for(const key of ['sc','scmore']){
  const s=sources.find(s=>s.key===key)
  if(!s?.health||!observed(s)||s.health.failures||s.health.manualHold||s.health.retryAt||s.missing?.overflow)continue
  for(const i of s.items){
   if(!i.label||i.kind!=='Solicitation'||!i.groups?.length||!scClock(key,s.checked,at,i)||recordFor(i,records))continue
   const signature=JSON.stringify([i.href,i.id,i.buyer,i.label,i.posted,i.due,i.close,i.groups])
   if(key==='sc')supplies.add(signature)
   else if(supplies.has(signature))scMirrors.add(i)
  }
 }
 const njSource=key=>{
  const s=sources.find(x=>x.key===key)
  if(!s?.health||s.missing?.overflow||s.health.condition==='initial')return
  return {checked:s.checked,current:observed(s)&&!s.health.failures&&!s.health.manualHold&&!s.health.retryAt,
   stale:s.health.stale===true,items:[...s.items,...(s.missing?.items||[])].map(row=>({
    ...row,row,state:row.state??'NJ',fit:JSON.stringify(row.groups)
   }))}
 }
 const njCopies=njPairs(njSource('njdpp'),njSource('nj2'),at,i=>recordFor(i,records)||records.some(p=>p.code===i.id))
 const njTwins=new Map([...njCopies].map(([other,owner])=>[owner,other]))
 const iaRows=key=>{
  const s=sources.find(s=>s.key===key)
  if(!s?.health||!observed(s)||s.health.manualHold||s.health.retryAt||s.health.failures||
     s.missing?.overflow||!recentIowa(key,s.checked,at))return []
  return [...s.items,...(s.missing?.items||[])].map(row=>({...row,row,state:row.state??'IA',
   fit:JSON.stringify(row.groups)}))
 }
 const iaOwner=iowaTracked(records)
 const iaPairs=iowaPairs(iaRows('ia'),iaRows('jgDASIowa'),i=>
  i.kind!=='Solicitation'||!i.groups?.length||iaOwner(i)||recordFor(i,records))
 const iaTwins=new Map([...iaPairs].map(([p,d])=>[d,p]))
 const campus=campusMatches(sources,records)
 const cityIndex=cityCopies(sources,records)
 const nyRows=key=>{
  const s=sources.find(s=>s.key===key)
  if(!s||!observed(s)||!s.health||s.health.manualHold||s.health.retryAt||s.health.failures||s.missing?.overflow)return []
  return [...s.items,...(s.missing?.items||[])].filter(i=>i.state==='NY').map(row=>({
   ...row,row,fit:row.groups?.length,held:row.indexVersions||row.versionConflict||row.indexUnavailable||
    row.indexVariants||row.kind!=='Solicitation'||key==='gc'&&(dispute(s,row)||reused.has(row.href))
  }))
 }
 const nyPairs=reporterCopies(nyRows('nyscr'),nyRows('gc'),i=>recordFor(i,records))
 const primary=issuerIndex(),mirrors=new Map(),yearChecks=new Map()
 for(const s of sources)if(s.key!=='gc'){
  if(requiresObservation(s.key)&&!currentRegister(s))continue
  if((s.key==='county08031'||s.key==='hcsky'||s.key==='opks'||s.key==='omuky'||s.key==='epri'||s.key==='sddot'||s.key==='nyscr'||s.key==='pwdme'||s.key==='berkeleyca')&&!observed(s))continue
  for(const i of [...(s.missing?.items||[]),...s.items])if(!i.esbdDates)primary.add(identity(s,i),i)
 }
 for(const s of sources)if(s.key==='gc')for(const i of s.items){
  if(dispute(s,i)||i.indexVersions||reused.has(i.href))continue
  const {target,yearPeer}=primary.resolve(identity(s,i),i.label,i.state==='LA'?i:undefined)
  if(yearPeer)yearChecks.set(yearPeer,{label:i.label,href:i.href})
  if(target?.missingSince||target?.href===reporter||target?.href==='https://swbno.org/Bids/Details/2109'&&i.id==='123460-2026-SWB-11Rebid')mirrors.set(target,i.href)
 }
 for(const [copy,ad] of nyPairs)mirrors.set(ad,copy.href)
 for(const s of sources){
  if(s.status!=='updated')issues.push(s.key+' '+s.status)
  if(s.pageWatch?.changed)signals.push([s.key,s.pageWatch.changed])
  if(s.limited)limited.push(s.key)
  if(s.missing?.overflow)issues.push(s.key+' backlog truncated')
  rows+=s.read||0
  // Same-day supplements ordinarily share one review. When the county
  // and index disagree, bind each URL separately before any receipts.
  const listings=s.key==='gc'?s.items.flatMap(i=>i.countyVersions&&(dispute(s,i)||countyDates.get(indexTitle(i))?.size>1||i.countyVersions.some(v=>reused.has(v.href)))?
   i.countyVersions.map(row=>({...row,versionConflict:true})):i):s.items
  // combine sorts the page deltas newest first, including any
  // still-relevant alerts retained past the four most recent changes.
  const texasAlerts=new Map()
  if(s.key==='tx')for(const change of s.changes||[])for(const route of change.routes||[]){
   const key=JSON.stringify(route)
   if(!texasAlerts.has(key))texasAlerts.set(key,change.at)
  }
  const wall=tenantTime(s.key,now)
  const today=wall?.slice(0,10)??sourceDay(s.key)
  const historyByRow=s.key==='tx'?texasHistory(s,today):null
  const lostPaths=s.key==='gc'?retainedIndexLosses(listings,s.missing?.items||[],reused,countyIds):null
  const candidates=[...listings,...(historyByRow?historyByRow.keys():s.missing?.items||[])]
  // Different Texas agencies can publish the same code, date and
  // trade. Break their ranking ties independently of page order.
  // Stable sorting keeps a fit ahead of its own retained history.
  if(s.key==='tx')candidates.sort((a,b)=>a.buyer<b.buyer?-1:a.buyer>b.buyer?1:0)
  // When a previous lot ages out, two independent Maryland reviews
  // may collapse to one screen again. Pick the same current detail
  // before deduplication. Order equivalent losses independently so a
  // changed sibling deadline cannot expose a page-order-dependent job.
  if(s.key==='gc'){
   const ties=new Map()
   for(const [position,i] of candidates.entries())if(marylandSubject(i)){
    const key=JSON.stringify([i.id,i.label,i.due,i.posted,!!i.missingSince])
    if(!ties.has(key))ties.set(key,[])
    ties.get(key).push(position)
   }
   for(const positions of ties.values())if(positions.length>1){
    const ordered=positions.map(n=>candidates[n]).sort(indexRouteOrder)
    positions.forEach((n,k)=>{candidates[n]=ordered[k]})
   }
  }
  const notices=s[aliasNotices]||[]
  const multiState=s.key==='syndication'?bidAuthorStates([...candidates,...notices]):null
  // Prefer the exact state and route until its own review expires.
  // A remaining ambiguous tag can block a pass, never create a job.
  const owns=(i,r)=>i.state===r.state&&i.href===r.href&&i.buyer===r.buyer&&i.id===r.id
  const orphan=new Set(notices.filter(r=>!candidates.some(i=>owns(i,r)&&(!i.due||i.due>=today))))
  for(const i of candidates){
   if((localRegister.has(s.key)||['county08031','hcsky','opks','omuky','epri','sddot','pwdme','berkeleyca','county21037','topekametro','okdot','wresa','worcesterma','county24510'].includes(s.key))&&s.health?.condition==='initial')continue
   if(njCopies.has(i)||s.key==='scmore'&&scMirrors.has(i)||nyPairs.has(i)||iaPairs.has(i)||cityIndex.has(i)||s.key==='uconn'&&campus.has(i))continue
   const impacs=iaTwins.get(i)
   if(impacs)mirrors.set(i,impacs.href)
   const twin=campus.get(i)
   if(twin)mirrors.set(i,twin.href)
   const historical=historyByRow?.get(i)
   if(i.kind!=='Solicitation'||s.key==='gc'&&retiredAlias(i,at))continue
   const shared=s.key==='gc'&&marylandSubject(i)&&reused.get(i.href)
   const elapsed=elapsedCounty.has(i)||s.key==='gc'&&!!i.due&&earlier(i)
   const contested=dispute(s,i)
   const match=elapsed?{}:contested||shared||i.indexVersions||i.versionConflict?{conflict:true}:s.key==='gc'?primary.resolve(identity(s,i),i.label,i.state==='LA'?i:undefined):{}
   const alaskaDay=s.key==='gc'&&alaskaDateConflict(i,records)
   if(alaskaDay)match.conflict=true
   // Exact same-day mirrors do not need their own screening job.
   // Keep their content available if an independent deadline dispute
   // survives while the district cannot be verified. reviewVersions
   // checks literal titles after restoring the collapsed copies.
   if(match.target&&districtRows.has(match.target)&&!i.missingSince&&i.href&&
      i.state==='KY'&&i.buyer==='Kentucky · verify issuer'&&/^JCPS-\d+$/.test(i.id)&&
      i.id===match.target.id&&i.due===match.target.due){
    if(!districtMirrors.has(i.id))districtMirrors.set(i.id,[])
    districtMirrors.get(i.id).push(i)
   }
   if(match.target||match.yearPeer&&yearChecks.has(match.yearPeer))continue
   // A western issuer's evening deadline may still be open after ET midnight.
   const esbd=s.key==='tx'&&i.esbdDates
   // Missing Bonfire rows and reference warnings retain their existing
   // Eastern history boundary. Only listings get the tenant's local day.
   const cutoffDay=wall&&i.missingSince?day:today
   if(i.due&&i.due<cutoffDay&&!(esbd&&esbd.some(d=>!dated(d)||d>=today))&&!(Date.parse(clocks.get(i)?.utc)>at)){past++;if(!elapsed)continue}
   const id=JSON.stringify([s.key,i.event||i.id,i.buyer])
   // Preserve existing receipt fingerprints. href already participates below.
   const occurrence=s.key+'|'+(s.key!=='gc'?listingIdentity(i):shared||countyDates.get(indexTitle(i))?.size>1?indexOccurrence(i):secondaryKey(i))
   // A normalized subject can cover several distinct exact county
   // titles. Distinguish them after matching, including retained rows.
   const missingDistrict=districtMissing.has(i)
   const literal=s.key==='gc'&&(missingDistrict||marylandSubject(i)&&countyDates.has(indexTitle(i)))
   const distinct=contested?JSON.stringify([occurrence,i.label,i.href,i.due,i.posted]):
    missingDistrict&&/^ADDENDUM #/i.test(i.label)?JSON.stringify([occurrence,i.label,i.href]):
    literal?JSON.stringify([occurrence,i.label]):occurrence
   if(seen.has(distinct))continue
   seen.add(distinct)
   const multiple=sharedNumbers.has(i.id)&&(s.key==='mdopen'||s.key==='gc'&&marylandSubject(i))
   const disputedState=multiState?.(i.id,i.buyer)
   const corrections=notices.filter(r=>owns(i,r)||r.id===i.id&&r.buyer===i.buyer&&orphan.has(r))
   const independent=corrections.length||disputedState||esbd||contested||elapsed||match.conflict||multiple
   const candidate=independent?undefined:recordFor(i,records)
   const {project:p,conflict:lotCheck}=s.key==='gc'&&!independent?
    lots.resolve(i,candidate):{project:candidate}
   if(lotCheck)match.conflict=true
   const posting=postingId(i.href)
   const texasCopies=s.key==='tx'&&i.esbdCopies
   // Check every fit route, even when another page is newer. A return
   // to earlier wording on the quiet route is still a new observation.
   // Code-only history has no reliable attribution within a group.
   const alerts=texasCopies&&new Map()
   if(alerts)for(const [,href,fit] of texasCopies){
    const at=texasAlerts.get(JSON.stringify([i.id,i.buyer,href]))
    if(fit&&at)alerts.set(href,at)
   }
   // ODOT and county grids can revise more than 50 details at once. Only
   // use the exact item's stamp in the same capped change window.
   // A rolled stamp keeps its deferral but cannot reopen a project.
   const observedAt=s[buyerTimes]?.get(listingIdentity(i))
   const changed=(s.changes||[]).find(x=>{
    if((ion.has(s.key)||['county21037','topekametro','okdot'].includes(s.key))&&observedAt&&x.at===observedAt&&
       (x.added.length===50||x.revised.length===50))return true
    if(!x.revised.includes(i.id)&&!x.added.includes(i.id))return false
    if(s.key==='tx'&&x.routes)return x.routes.some(([code,buyer,href])=>
     code===i.id&&buyer===i.buyer&&(alerts?alerts.has(href):href===i.href))
    // Older change records carry only the code. Retain those alerts conservatively.
    return !posting||!x.postings||x.postings.some(([code,n])=>code===i.id&&n===posting)
   })
   const duplicate=s.key==='gc'&&overlaps.get(i.id)
   const survivor=s.key==='gc'&&resolved.get(i.id)
   if((duplicate||survivor)&&!p&&!match.conflict&&!changed&&!i.missingSince&&!i.indexVersions&&
      i.state==='PA'&&i.buyer==='Pennsylvania · verify issuer'&&i.due&&
      i.label?.endsWith(' ('+i.id+')')&&!statusAlert(i.label)&&
      !/\b(?:lot|addendum|amendment|revision|updated)\b/i.test(i.label)&&
      (survivor?survivor.due.slice(0,10)===i.due:
       duplicate.every(r=>live.includes(r)&&r.due?.slice(0,10)===i.due)&&
       records.filter(r=>r.code===i.id).length===duplicate.length)){
    if(survivor){known++;continue}
    // Retain the full index observation on every independent hold.
    for(const r of duplicate)duplicateJobs.get(r.id).duplicateMirrors.push({href:i.href,label:i.label,due:i.due})
    known++
    continue
   }
   const sc=(s.key==='sc'||s.key==='scmore')&&observed(s)&&s.health&&
    !s.health.failures&&!s.health.manualHold&&!s.health.retryAt&&scClock(s.key,s.checked,at,i)
   let differentClock=false
   if(p&&sc&&p.due?.slice(0,10)===i.due){
    // Compare the printed wall times only. Never infer a UTC deadline
    // or suppress a listing based on the unverified time zone.
    const [h,m]=sc.slice(0,-3).split(':')
    const hh=String(Number(h)%12+(sc.endsWith('PM')?12:0)).padStart(2,'0')
    differentClock=p.due.slice(11,16)!==hh+':'+m
   }
   if(p){
    known++
    if(!live.includes(p)||(!differentClock&&!i.missingSince&&!changed&&(!i.due||p.due?.slice(0,10)===i.due)))continue
   }
   const losses=!p&&!match.conflict&&lostPaths?.get(i)
   // A newer product copy can rotate into view while a postponement
   // remains on another page. Never treat that as a confirmed close.
   const txStatus=s.key==='tx'&&!i.missingSince&&
    (statusAlert(i.label)||texasCopies?.some(([,,details,,,,notice])=>notice||statusAlert(details?.[0])))
   const countyReceipt=s.key==='county21073'&&!i.missingSince&&observed(s)&&franklinClock(i)
   const response=s.key==='in'&&clocks.get(i)
   const type=(response&&!response.utc)||esbd||losses&&!i.missingSince||txStatus||(disputedState||corrections.length)&&!i.missingSince?'verify date':i.missingSince?'missing':p?'recheck':match.conflict||statusAlert(i.label)||!i.due||Date.parse(i.due)-Date.parse(day)>548*86400000?'verify date':'screen'
   if(requiresObservation(s.key)&&(type==='screen'||type==='verify date')){
    if(!currentRegister(s))continue
    if(s.key==='ctdot'&&(i.due||!dated(i.opening)||i.opening<day))continue
    if(s.key==='ucaar'&&(i.due||!dated(i.opening)||i.opening<new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})))continue
   }
   if(s.key==='county08031'&&type==='screen'&&(!observed(s)||!s.health||s.health.manualHold||s.health.failures||
      s.health.retryAt||s.checked!==s.health.lastSuccess||s.checked!==s.health.lastAttempt))continue
   if(s.key==='hcsky'&&type==='verify date'&&(!observed(s)||!s.health||s.health.manualHold||s.health.failures||
      s.health.retryAt||s.checked!==s.health.lastSuccess||s.checked!==s.health.lastAttempt||i.due))continue
   if(s.key==='opks'&&type==='verify date'&&(!observed(s)||!s.health||s.health.manualHold||s.health.failures||
      s.health.retryAt||s.checked!==s.health.lastSuccess||s.checked!==s.health.lastAttempt||
      i.rev.slice(7,17)<new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})))continue
   // Do not treat the DOT letting day as a response date. Require a
   // current two-page observation to start a new verification.
   if(s.key==='sddot'&&(type==='screen'||type==='verify date')&&
      (!observed(s)||!s.health||s.health.manualHold||s.health.failures||s.health.retryAt||
       s.checked!==s.health.lastSuccess||s.checked!==s.health.lastAttempt||
       !dated(i.opening)||i.opening<=today||i.due))continue
   // A rotating page may have dropped the old product flag already.
   // An off-filter copy cannot supply positive product evidence. Require
   // the same route and printed clock before excluding that transition.
   if(s.key==='tx'&&type==='screen'&&chemicalInputs(i.label)&&
      !texasStatus.has(esbdKey(i.id,i.buyer))&&
      (!texasCopies||texasCopies.every(([due,href,fit,retained,returned,time,notice])=>
       due===i.due&&href===i.href&&!retained&&!returned&&!notice&&
       (fit===null?href&&esbdTime(time)&&time===i.close:chemicalInputs(fit?.[0])))))continue
   if((s.key==='epri'||s.key==='berkeleyca'||s.key==='pwdme')&&type==='screen'){
    const close=s.key==='epri'?eastReceipt(i):s.key==='pwdme'?waterReceipt(i):berkeleyReceipt(i)
    if(!observed(s)||!close)continue
    if(close<=at){past++;continue}
   }
   const cityClose=s.key==='wichitaks'&&type==='screen'&&observed(s)&&wichitaClock(s,i,at)
   if(type==='screen'&&(cityClose?.instant<=at||countyReceipt&&Date.parse(countyReceipt.utc)<=at||response&&Date.parse(response.utc)<=at||pastDisplay(s.key,wall,i.href,i.due,i.close))){past++;continue}
   // Keep the receipt stable after unrelated edits rotate out the
   // posting alert. This stamp cannot trigger a tracked recheck.
   const rolled=!i.missingSince&&statusBoards.get(s.key)?.format==='bonfire'?i.bonfireAt:undefined
   const stamp=observedAt!==undefined?observedAt:rolled??changed?.at
   const binding=[id,i.due,i.href,i.label,i.groups,i.posted,i.rev,i.missingSince,stamp]
   // The latest fit row can rotate without any underlying change.
   // Bind every distinct copy in canonical order, independent of
   // display choice. An unrelated page failure cannot change this key.
   // The feed's code-only change time can belong to a different buyer.
   // For grouped copies use the exact evidence, including each recovery.
   if((s.key==='sc'||s.key==='scmore')&&i.close)binding.push(['SCBO listing',i.close])
   if(i.lapacAt&&lapacBoards.get(s.key)===i.href)binding.push(['LaPAC listing',i.lapacAt,i.lapacDigest])
   if(s.key==='in'&&i.close)binding.push(['Response Due By',i.close])
   if(s.key==='vt')binding.push(['Vermont listing',i.buyer,i.close])
   if(alaskaDay)binding.push(['Alaska date disagreement',alaskaDay])
   if(s.key==='ia'&&i.close)binding.push(['Iowa DAS',i.buyer,i.close])
   if(njTwins.has(i)&&s.key==='nj2'){
    const legal=njTwins.get(i)
    binding.push(['NJ legal notice',legal.posted,legal.rev,legal.label])
   }
   if(impacs)binding.push(['Iowa IMPACS',impacs.href,impacs.label,impacs.posted,impacs.close,impacs.rev])
   if(twin)binding.push(['UConn Purchasing',twin.href,twin.posted,twin.rev])
   if(texasCopies)binding.splice(1,8,['ESBD copies',texasCopies],
    alerts.size?[...alerts].sort(([a],[b])=>a<b?-1:1):null)
   else if(esbd)binding.push(['ESBD reported dates',esbd])
   else if(s.key==='tx'&&esbdTime(i.close))binding.push(['ESBD reported time',i.close])
   if(corrections.length)binding.push(['BidAuthor status',corrections.map(r=>
    JSON.stringify([r.state,r.href,r.label,r.posted,r.due,r.since])).sort()])
   if(disputedState)binding.push(['BidAuthor state',i.state||'US'])
   if(historical?.binding)binding.push(historical.binding)
   const statusTimes=s.key==='tx'&&texasStatus.get(esbdKey(i.id,i.buyer))
   if(statusTimes)binding.push(['ESBD status history',[...statusTimes].sort()])
   if(losses)binding.push(['Maryland missing alternatives',losses.map(r=>[
    r.href,r.missingSince,r.rev,r.groups,r.indexVariants,r.indexUnavailable])])
   if(districtMissing.get(i)?.length)binding.push(['JCPS absences',districtMissing.get(i)])
   if(elapsed)binding.push(elapsedCounty.has(i)?'elapsed county date':'elapsed index date')
   if(lotCheck)binding.push('unverified index lot')
   if(i.indexVersions)binding.push(i.indexVersions)
   // The public version list contains only the link, label and posting
   // day. Bind the remaining evidence of each grouped Maryland copy in
   // that same order, including outages with just one observed variant.
   const peers=i.countyVersions?.slice(1)
   if(peers?.length)binding.push(['Maryland supplement evidence',peers.map(r=>
    [r.rev,r.groups,r.missingSince,r.indexVariants,r.indexUnavailable])])
   if(shared)binding.push(shared)
   // A single remaining headline can still hide distinct literal
   // copies on the same date. Bind their revisions and availability
   // even if no other supplement or linked issuer remains.
   const compareIndex=shared||contested||s.key==='gc'&&
    (countyDates.get(indexTitle(i))?.size>1||i.indexPostings?.length>1||!!i.indexVariants?.length||!!i.indexUnavailable||!!peers?.length)
   const unavailable=i.indexUnavailable&&compareIndex
   const variants=i.indexVariants&&compareIndex
   if(unavailable)binding.push(['retained Maryland index evidence',i.indexUnavailable])
   else if(variants)binding.push(['different Maryland index copies',i.indexVariants])
   const key=await fingerprint(binding)
   const countyReview=!!contested||countyIds.has(i.id)&&!p&&(s.key==='mdopen'||s.key==='gc'&&i.buyer==='Maryland · verify issuer')
   // Bind the complete district evidence before honoring a receipt
   // for an individual row. An outage can restore an older index date.
   const districtReview=!p&&/^JCPS-\d+$/.test(i.id)&&
    (s.key==='kyjcps'||s.key==='gc'&&i.buyer==='Kentucky · verify issuer')
   const amendment=memphis.observe(s,i)
   const late=countyReview||districtReview||amendment||s.key==='tnmata'
   if(late)lateReceipts.add(key)
   const until=late?null:receipts[key]
   if(typeof until==='string'&&Date.parse(until)>Date.parse(now)&&/Z$/.test(until)){deferred++;continue}
   const promo=!!i.groups?.some(x=>/Promotional|Apparel|insignia|outreach/.test(x))
   const fit=Math.max(0,fitScore(i,today)-((['gc','syndication'].includes(s.key)||/^deadline[A-Z]{2}$/.test(s.key))?15:0))

   const screeningRank=rank({key,type,feed:s.key,fit,due:i.due},rankStatus.get(s.key),today)
   const listing=s.key==='county48113'?{anticipated:i.anticipated,addenda:i.addenda}:s.key==='county34007'?{opening:i.opening}:s.key==='nyscr'?{packetAccess:'login',reference:'CR#'}:['county36055','county36055plans'].includes(s.key)?{opening:i.opening,requestRequired:true}:s.key==='county36029'?{
    opening:i.opening,
    inventoryKey:i.fileCheck&&type==='verify date'&&s.status==='updated'?await fingerprint(i.rev):undefined
   }:{}
   if((s.key==='county36111'||s.key==='county39133')&&i.opening)listing.opening=i.opening
   if(s.key==='county01073')listing.opening=i.opening
   if(s.key==='county34031'||s.key==='county34013')listing.packetAccess='login'
   if(s.key==='county36105')listing.requestRequired=true
   if(type==='screen'&&s.status==='updated'&&i.due>=today){
    const fields=countyFields({key:s.key,state:statusBoards.get(s.key)?.state||s.state||
     ({sc:'SC',scmore:'SC',nyscr:'NY',la:'CA',ia:'IA',de:'DE'})[s.key],
     rows:[[i.id,i.label,i.buyer,i.due,i.href,1,'','','',i.state]]})
    const hit=fields.countyMatches?.[0]
    if(fields.county||hit)listing.countyWatch={fips:fields.county||hit[1],route:fields.county?'direct':hit[2]}
   }
   if(elapsed)listing.elapsed=true
   if(shared){
    if(gaps.has(i.href))listing.indexHistoryGap=true
    else listing.reusedIndex=true
   }
   if((countyReview||shared||districtReview)&&i.missingSince)listing.missingSince=i.missingSince
   if(s.key==='gc'){
    // Diagnostics only. Never substitute this comparison for a receipt.
    // Exclude only the observation timestamp, keeping versions, posting
    // date, URL, revision, missing state, buyer and trade classification.
    const content=binding.slice()
    content[8]=null
    listing.indexEvidence={
     ...(unavailable||peers?.some(r=>r.indexUnavailable)?{unavailable:true}:{}),
     ...(variants?{variants:i.indexVariants.length}:{}),
     content:changed?.at?await fingerprint(content):key,
     codeObservedAt:changed?.at||null,
     page:/^gc[0-9]{1,5}$/.test(changed?.indexPage)?changed.indexPage:null
    }
   }
   if(clocks.has(i))listing.clock=clocks.get(i)
   // A retained screen can still win the display order. Keep its time
   // in the comparison until a current copy agrees on the whole
   // screen. One URL may show different revisions on different pages.
   // Mirror the serialized fitDetails tuple in reconcileTexas.
   const displayed=texasCopies&&JSON.stringify([i.label,i.groups,i.posted,i.rev])
   if(historical)listing.esbdHistory=historical.rows
   else if(s.key==='tx'&&!esbd&&!txStatus&&esbdTime(i.close)&&(!texasCopies||
      texasCopies.some(([due,href,details,held,,time])=>
       !held&&href===i.href&&due===(i.due||'')&&time===i.close&&JSON.stringify(details)===displayed)))listing.esbdTime=i.close
   jobs.push({type,key,fit,screeningRank,...listing,indexVersions:i.indexVersions,yearCheck:yearChecks.get(i),mirror:mirrors.get(i),note:s.key==='iddop'?'Open and future projects only. Check IPRO for actual release, receipt deadline and amendments.':s.key.startsWith('moplan')?'Forecast only. Month is projected issue, not a deadline. Verify release in MOVERS.':s.key==='county51600'?'City of Fairfax listing only. Confirm deadline, addenda and electronic response in eVA. Registration required.':s.key==='county37101'?'Check the Finance listing by bid number for receipt time, files and addenda. Utilities posts separately.':s.key==='county01073'?'Shared PACA board. Verify the issuing buyer, invitation, addenda and receipt time. Opening is separate.':s.key==='county20173'?'Purchasing listing only. Recheck the county table for addenda, pre-bid requirements and receipt time. The linked file is not a verified packet.':s.key==='county39133'?'County advertisement only. Check the file, issuer, receipt deadline and amendments. The opening may differ from the submission cutoff.':s.key==='county12069'?'First page only. Verify the buyer, due time, amendments and portal requirements on the county detail. A notice may have moved to a later page.':['county39139','county41009'].includes(s.key)?'County listing only. Verify end time, amendments and document access separately.':s.key==='county55079'?'County posting reference only. Confirm solicitation number, deadline, status and addenda with Milwaukee County.':s.key==='county12015'?'Current catalog includes closed contracts. Verify receipt cutoff, status, safety specifications and every addendum on the county detail.':s.key==='county01003'?'Active Bids listing only. Posting ID identifies the county detail. Verify bid number, amendments and receipt time separately from opening.':s.key==='county34011'?'Publication only. Check the county notice for current status, amendments and receipt time.':s.key==='county36093'?'First page only. Check the county notice, addenda, walkthrough, sealed delivery and receipt time. A missing row may have moved to another page.':s.key==='county51087'?'First page only. Check all county notices, amendments, emergency closures and the exact receipt time. A missing row may have moved to another page.':s.key==='county36119'?'County listing only. Posting ID is a board reference. Verify the solicitation number, deadlines, clarifications and amendments separately.':s.key==='county48061'?'County posting only. Check status, meetings, all addenda and the exact receipt time on the county page.':s.key==='county42073'?'County listing only. Media ID identifies the linked file. Verify buyer, solicitation number, amendments and cutoff.':s.key==='county36111'?'County legal notice only. Check the solicitation, amendments and receipt cutoff separately.':(s.key==='county34031'||s.key==='county34013')?'Public listing only. Proposals require a county portal account. Verify status, amendments and cutoff separately.':s.key==='county36105'?'Legal notice only. Specifications require a request. Verify all terms, amendments and receipt time with the county.':s.key==='iwwashcomd'?'Check all technical and pricing components under this number together. Verify addenda and submission requirements separately.':s.key==='county48113'?'View-only county listing. Verify deadline, status and all addenda in BidNet.':s.key==='nyscr'?'Public listing only. Verify CR number, agency solicitation, deadline and amendments. Details require login.':i.indexVersions?'Multiple index versions. Verify issuer addenda and deadline.':match.conflict?'Conflicting index entry. Verify issuer, lot and current status.':statusAlert(i.label)?'Check current issuer status before further work.':screening[key]||((['gc','syndication'].includes(s.key)||/^deadline[A-Z]{2}$/.test(s.key))?'Index lead only. Verify issuer, amendments and closing time.':undefined),feed:s.key,id:i.id,project:p?.id,buyer:i.buyer,label:i.label||i.groups.join(', '),due:i.due,href:i.href,promo})
   if(sc&&['screen','recheck'].includes(type)){
    const job=jobs.at(-1)
    job.note=[job.note,'SCBO lists '+sc+'.',differentClock?'Check the tracked time.':'',
     'Verify the time zone, receipt instructions and amendments with the issuer.'].filter(Boolean).join(' ')
   }
   if(alaskaDay)jobs.at(-1).note='Index date differs from the tracked Alaska cutoff ('+alaskaDay+'). Verify receipt time and amendments on the official notice before screening.'
   if(amendment)memphis.bind(jobs.at(-1),amendment)
   if(s.key==='tnmata')jobs.at(-1).note='MATA lists current and older notices together. Check the solicitation number, receipt deadline and latest addenda. The number is not a closing date.'
   if(s.key==='swbno'&&type==='screen')jobs.at(-1).note='Verify the receipt time and zone, official copy requirements and all addenda with SWBNO and LaPAC. The listing alone does not verify the packet.'
   if(s.key==='minnstate')jobs.at(-1).note='Check the campus sourcing number, response time, time zone and amendments on the Minnesota State bid portal.'
   if(s.key==='ia'&&['screen','recheck'].includes(type)&&observed(s)&&s.health&&!s.health.manualHold&&!s.health.retryAt&&!s.health.failures&&
      recentIowa(s.key,s.checked,at)&&iowaTime(i.href,i.close))
    jobs.at(-1).note='Iowa DAS lists '+i.close+'. Verify the time zone, receipt deadline and amendments'+(impacs?' against IMPACS by bid number.':' on the issuer detail.')
   if(s.key==='pa'&&type==='screen'&&observed(s)&&!i.missingSince){
    const job=jobs.at(-1),time=paReceipt(i.close)
    job.note=[job.note,i.rev?.startsWith('Extended ')&&'Extended by the issuer.',
     time&&'Listed receipt time '+time+'.','Verify the receipt deadline, time zone and latest addenda.'].filter(Boolean).join(' ')
   }
   if(s.key==='nyscr'&&reporterTime(i.close,i.due))jobs.at(-1).note+=' Listed time '+reporterTime(i.close,i.due)+'. Verify the time zone.'
   if(s.key==='uncsystem'&&type==='screen')jobs.at(-1).note='UNC posting ID only. Check the campus notice for the solicitation number, project phase, prequalification, addenda and exact receipt deadline.'
   if(s.key==='tntech'&&type==='screen')jobs.at(-1).note='Open the numbered description on the Tennessee Tech board. Check the receipt time, time zone, delivery requirements, applicable terms and addenda.'
   if(s.key==='wlu'&&type==='screen')jobs.at(-1).note='Verify the receipt time and zone on the university bid page. Check addenda, mandatory visits and delivery instructions. Opening times may differ.'
   if(s.key==='uofl'&&type==='screen')jobs.at(-1).note='Match the event title on the university board. Verify the solicitation number, receipt time, portal access and addenda before proceeding.'
   if(s.key==='cwi'&&type==='screen')jobs.at(-1).note='Match the RFP number and verify the tentative Mountain Time receipt deadline and addenda with the college.'
   if(s.key==='waubonsee'&&type==='screen')jobs.at(-1).note='Match the college bid number under Current Opportunities. Verify receipt time, zone, delivery method and addenda in the official documents.'
   if(s.key==='kean')jobs.at(-1).note='Verify the receipt time, specifications and addenda on Kean University’s e-bid page.'
   if(s.key==='msumi')jobs.at(-1).note='Check the Michigan State RFP for response time, addenda and exhibits. Questions are due separately.'
   if((s.key==='neb'||s.key==='marshall'||s.key==='westfield'||s.key==='wvpa'||s.key==='pvdri')&&i.opening){
    const job=jobs.at(-1)
    job.opening=i.opening
    if(type==='verify date')job.note='Listed bid opening '+i.opening+'. Check the issuer notice for the separate response deadline and amendments.'
   }
   if(i.opening&&lapacBoards.get(s.key)===i.href&&type==='verify date'&&observed(s)&&s.health&&!s.health.failures&&!s.health.manualHold&&!s.health.retryAt){
    const job=jobs.at(-1),count=Number(/ · Addenda (\d+)$/.exec(i.rev)?.[1]||0)
    job.opening=i.opening
    job.note='LaPAC lists a bid opening on '+i.opening+(count?' with '+count+(count===1?' addendum':' addenda'):'')+
     '. Check the separate response deadline, original documents and all amendments by bid number.'
   }
   if(countyReceipt&&type==='screen'){
    jobs.at(-1).clock=countyReceipt
    jobs.at(-1).note='Franklin County requires physical receipt. Verify the solicitation number, delivery address, cutoff and addenda on the county notice.'
   }
   if(s.key==='county24510'&&type==='screen')jobs.at(-1).note='Check the RFQ deadline and amendments on the city detail page. Workday access is required for documents and bidding.'
   if(s.key==='worcesterma'&&type==='screen')jobs.at(-1).note='Check the city bid detail for all addenda, submission instructions and the Eastern receipt deadline.'
   if(s.key==='hcpsmd'&&type==='screen')jobs.at(-1).note='Match the district bid number under Invitation to Bid. Confirm the receipt time, time zone, requirements and any addenda with the school district documents.'
   if(s.key==='wichitaks'){
    jobs.at(-1).note=(cityClose?'City lists '+cityClose.clock+'. ':'')+
     'Match the reference under Open Public Opportunities. Verify the deadline, submission route and addenda in the city posting.'
   }
   if(s.key==='hutchks'){
    const clock=type==='screen'&&observed(s)&&s.health&&!s.health.failures&&!s.health.retryAt&&!s.health.manualHold&&
     at>=Date.parse(s.checked)&&at-Date.parse(s.checked)<=19*3600000&&/^(?:1[012]|[1-9]):[0-5]\d [ap]\.m\. C[SD]T$/.test(i.close)
    jobs.at(-1).note=(clock?'City lists '+i.close+'. ':'')+'Verify submission time, packet revisions and any IonWave requirements on the city notice.'
   }
   if(s.key==='county29510'&&!i.missingSince)jobs.at(-1).note='St. Louis uses sealed bids. Portal registration can take seven days. Verify receipt time, submission options and any revisions on the city posting.'
   if(s.key==='albuilds'&&!i.missingSince){
    jobs.at(-1).note=[i.rev?.includes('prequal')&&'Prequalification listed.',i.rev?.includes('prebid')&&'Check pre-bid attendance.',
     'Find the Build ID on Alabama Builds. Verify the buyer, receipt time, qualifications and amendments in the advertisement.'].filter(Boolean).join(' ')
   }
   if(s.key==='sddot'&&type==='verify date'){
    const job=jobs.at(-1)
    job.opening=i.opening
    job.note='SDDOT letting '+i.opening+'. Match the PCN and check combination bids, prequalification, addenda and the separate response deadline. Bid files require SDEBS login.'
   }
   if(s.key==='epri'&&type==='screen')jobs.at(-1).note='Verify the closing time, delivery address and latest addenda on the city solicitation.'
   if(s.key==='opks'&&type==='verify date'&&observed(s)){
    const time=/^Listed (20\d\d-\d\d-\d\d \d{1,2}:\d\d [AP]M) /.exec(i.rev)?.[1]
    if(time)jobs.at(-1).note='Overland Park lists '+time+'. Verify the receipt deadline, time zone, addenda and any E-Bid fee with the city.'
   }
   if(s.key==='ctdot'&&type==='verify date'){
    jobs.at(-1).opening=i.opening
    jobs.at(-1).note='CTDOT lists an opening on '+i.opening+'. Verify the separate receipt cutoff, covered project numbers, changes and eligibility on the proposal.'
   }
   if(s.key==='ucaar'&&type==='verify date'){
    jobs.at(-1).opening=i.opening
    jobs.at(-1).note='UCA lists a bid opening on '+i.opening+'. Verify the separate receipt deadline, sealed delivery and addenda. No fax or email.'
   }
   if((s.key==='county26085'||s.key==='enfieldnh')&&type==='screen')jobs.at(-1).note='Local reference only. Check the issuer’s response time, packet and amendments.'
   if(s.key==='derrynh'&&type==='screen')jobs.at(-1).note='Derry school district closing date. Local reference only. Verify the packet, response time and amendments.'
   if(s.key==='newtonks'&&type==='screen')jobs.at(-1).note='Newton lists '+i.close+'. Local reference only. Verify the city advertisement, bidder list requirements and amendments.'
   if(s.key==='randwv'&&type==='screen')jobs.at(-1).note='Randolph schools list '+i.close+'. Local reference only. Check the RFP, submission address and amendments on the district page.'
   if(s.key==='fdlwi'&&type==='screen')jobs.at(-1).note='Fond du Lac lists '+i.close+'. Verify sealed delivery, qualification deadlines, security and any addenda before sourcing.'
   if(s.key==='county20103'&&type==='screen')jobs.at(-1).note=(i.close?'County lists '+i.close+'. ':'Closing time missing. ')+
    'Match the title in Bid Notices. Verify the local cutoff, solicitation number and addenda. KS20103 identifies the post.'
   if(s.key==='dovernh'&&type==='screen')jobs.at(-1).note='Dover lists '+i.close+'. Confirm local cutoff, delivery method and addenda in the linked record.'
   if(s.key==='cassmi'&&type==='screen')jobs.at(-1).note='The road commission lists '+i.close+'. Verify the local time, sealed delivery and changes with the issuer. Exclude prior bid tabs.'
   if(s.key==='county08031'&&type==='screen')jobs.at(-1).note='Denver lists '+i.close+'. Verify the time zone, eligibility, mandatory meetings and any independent supply lots on the notice.'
   if(s.key==='hcsky'&&type==='verify date')jobs.at(-1).note='Match the title on the district Current Bid List. Verify the bid number, deadline and amendments. HCS identifies the listing only.'
   if(s.key==='omuky'&&type==='screen')jobs.at(-1).note='Check the OMU bid page for the exact receipt time, addenda and any change to the deadline.'
   if(s.key==='pwdme'&&type==='screen')jobs.at(-1).note='Confirm receipt time, site meetings and addenda on the district notice. Check for a separate supply lot.'
   if(s.key==='berkeleyca'&&type==='screen')jobs.at(-1).note='City cutoff 2:00 PM Pacific. Verify the spec number, addenda, delivery sites and whether supplies can be bid separately from equipment.'
   if(s.key==='topekametro'&&type==='screen')jobs.at(-1).note='Match the TO number on Open RFPs. Verify appendices, updates and the local cutoff before sourcing.'
   if(s.key==='county21037'&&type==='screen')jobs.at(-1).note='The KY21037 key identifies the post. Check the sealed proposal route, packet number and receipt deadline with the county.'
   if(s.key==='okdot'&&type==='screen')jobs.at(-1).note=(i.rev?.includes('Amendment')?'Amendment listed. ':'')+'Find the solicitation number in ODOT Open. Verify the original packet, all changes and local closing time before sourcing.'
   if(s.key==='ilcdb'&&!i.missingSince)jobs.at(-1).note='Check the CDB project number, phase, trade, pre-bid requirements, receipt time and revisions in the current bulletin. BidBuy is separate.'
   if(s.key==='iddpw'&&!i.missingSince)jobs.at(-1).note='Check the DPW project number, local receipt time and location, addenda and contractor requirements in the advertisement. IPRO is separate.'
   if(s.key==='mofmdc'&&!i.missingSince)jobs.at(-1).note='Find the project number on the OA facilities board. Verify the receipt deadline, addenda and any construction qualifications in the invitation before sourcing.'
   if(s.key==='msdfa'&&!i.missingSince)jobs.at(-1).note='Check the RFx number in DFA Bids. Verify the receipt deadline in the advertisement and latest addendum. Review any construction requirements before sourcing.'
   if(s.key==='njdpp'&&!i.missingSince)jobs.at(-1).note='Find the bid number in Treasury legal notices. The listed date is publication. Verify the response deadline and all amendments with NJSTART.'
   if(s.key==='sandpoint')jobs.at(-1).note='Verify the receipt time, time zone, mandatory meetings and addenda on the city detail page.'
   if(s.key==='fargond')jobs.at(-1).note='Find the title on the city table. The reference is a local listing key. Confirm the bid number, receipt time, time zone and amendments in Bonfire.'
   if(s.key==='meridianmi'){
    const requirement=i.rev?.includes(' mandatory ')?'Check mandatory requirements first. ':''
    jobs.at(-1).note=requirement+'Find the title under Open RFPs. The reference is a local listing key. Confirm the bid number, receipt time, time zone and any addenda in the issuer documents.'
   }
   if(s.key==='bcha'){
    const requirement=i.rev?.includes(' mandatory ')?'Check mandatory requirements and any site visit before screening. ':''
    jobs.at(-1).note='Housing authority news sample. '+requirement+
     'The reference identifies the posting. Confirm the bid number, receipt time, time zone and addenda with the issuer.'
   }
   if(s.key==='wresa'&&type==='screen'){
    const stamp=observed(s)&&s.health&&!s.health.failures&&!s.health.manualHold&&!s.health.retryAt&&
     /^(-|20\d\d-\d\d-\d\d)\|(20\d\d-\d\d-\d\d)\|([0-9]{1,2}:\d\d [AP]M E[SD]T) [0-9a-f]{64}$/.exec(i.rev)
    jobs.at(-1).note=[stamp&&stamp[1]!=='-'&&'Letter of intent due '+stamp[1]+'.',
     stamp&&'Questions due '+stamp[2]+'. Listed proposal time '+stamp[3]+'.',
     'Check the SPARC role, prerequisites, receipt deadline and amendments on the Wayne RESA board.'].filter(Boolean).join(' ')
   }
   if(s.key==='miamibeach'&&type==='screen'){
    const current=observed(s)&&s.health&&!s.health.failures&&!s.health.retryAt&&!s.health.manualHold&&
     at>=Date.parse(s.checked)&&at-Date.parse(s.checked)<=19*3600000&&beachDetail(i.id,i.href)&&
     i.buyer==='City of Miami Beach'&&/^(?:1[012]|[1-9]):[0-5]\d [AP]M$/.test(i.close)
    jobs.at(-1).note='City calendar sample. '+(current?'Listed receipt time '+i.close+'. ':'')+
     'Verify the response deadline, time zone, addenda and access in BidNet. A notice may move off the first page.'
   }
   if(s.key==='boston'){
    const time=type==='screen'&&observed(s)&&s.health&&!s.health.failures&&!s.health.retryAt&&!s.health.manualHold&&
     at>=Date.parse(s.checked)&&at-Date.parse(s.checked)<=19*3600000&&bostonDue(i)
    jobs.at(-1).note=['First page only.',time&&'Listed due time '+time+'.',
     'Check the city notice for receipt time, time zone, amendments and supplier portal requirements.',
     'An absent notice may have moved to another page.'].filter(Boolean).join(' ')
   }
   if(s.key==='mht')jobs.at(-1).note='Find the bid number on the Manchester table. Verify the response time, separate question deadline and every addendum.'
   if(type==='screen'&&safetyShoes(i.label)){
    const job=jobs.at(-1)
    job.note=[job.note,'Verify fitting locations, service requirements and whether footwear can be supplied separately.'].filter(Boolean).join(' ')
   }
   if(s.key==='vt'&&type==='screen'&&observed(s)&&vermontReceipt(i.id,i.href,i.close)){
    const job=jobs.at(-1)
    job.note=[job.note,'Vermont lists a '+i.close+' close. Verify the time zone, receipt instructions and addenda.'].filter(Boolean).join(' ')
   }
   if(type==='screen'&&statusBoards.get(s.key)?.format==='bonfire'){
    const note=screeningClock(s,i,now)
    if(note){
     const job=jobs.at(-1)
     job.note=[note,job.note].filter(Boolean).join(' ')
    }
   }
   if(type==='screen'&&mixedFacilities(i.label)){
    const job=jobs.at(-1)
    job.note=[job.note,'Check whether supply lots can be bid separately from services. Verify the issuer reference, amendments and delivery requirements.'].filter(Boolean).join(' ')
   }
   if(s.key==='idsde')jobs.at(-1).note='Check the listed Mountain Time cutoff, supporting documents and amendments with Idaho Education.'
   if(s.key==='wa'&&type==='screen'&&/\brestricted licensees\b/i.test(i.label))
    jobs.at(-1).note='Restricted licensees. Verify license eligibility with the published WEBS requirements before sourcing. Check amendments and the exact cutoff.'
   if(s.key==='wa'&&s.status==='updated'&&!i.missingSince&&i.buyer==='Washington WEBS'){
    const info=websNotice(i.id,i.href,i.due,i.webs)
    if(info){
     const job=jobs.at(-1)
     job.websNotice=info
     job.note=info+'. '+(job.note||'Verify requirements, amendments and receipt time with the issuer.')
    }
   }
   if(s.key==='jsual'&&jobs.at(-1).type==='screen')jobs.at(-1).note='Verify the bid number, exact Central receipt cutoff, delivery method and addenda in the university packet.'
   if(s.key==='smcps'&&jobs.at(-1).type==='screen')jobs.at(-1).note='Match the district bid number under Current Bids. Confirm the closing time, time zone, amendments and receipt method in the official documents.'
   if(s.key==='esuhsd'&&jobs.at(-1).type==='screen')jobs.at(-1).note='Check the receipt time, time zone, addenda and lot rules in PlanetBids. Paper responses are excluded.'
   if(response)jobs.at(-1).note=response.utc?'Verify the IDOA response time and amendments before relying on this listing.':
    'The printed time conflicts with Eastern clock rules. Verify the response deadline with IDOA.'
   if(response&&i.rev?.startsWith('IDOA '))jobs.at(-1).note='IDOA listing changed. Recheck the agency, requirements and bid documents. '+jobs.at(-1).note
   if(s.key==='iddop'&&/^(?:Estimated post 20\d\d-\d\d-\d\d · )?(?:Tentative close 20\d\d-\d\d-\d\d|Planning only)$/.test(i.rev))
    jobs.at(-1).note=i.rev+'. Forecast only. Check IPRO for release, deadline and amendments.'
   if(s.key==='idjc')jobs.at(-1).note='Check IPRO for the quote cutoff, site visits and addenda. RSVP dates are separate.'
   if(s.key==='ilnpd')jobs.at(-1).note='Open Bids lists publication dates. Check the district notice for the receipt deadline, specifications and addenda.'
   if(s.key==='harper')jobs.at(-1).note='Verify receipt time, pre-bid meeting requirements and addenda with Harper College Purchasing.'
   if(s.key==='wright')jobs.at(-1).note='Check the Wright State procurement notice for the receipt deadline, document access and amendments. Construction is separate.'
   if(s.key==='iu')jobs.at(-1).note='Check IU posting requirements, pre-proposal dates, addenda and closing time. The application was not opened.'
   if(s.key==='usao')jobs.at(-1).note='Verify the USAO response deadline, terms and any updates in the full RFP.'
   if(s.key==='truman')jobs.at(-1).note='Check the Truman Open Bids table for the project file, receipt time and required addenda.'
   if(s.key==='lssu')jobs.at(-1).note='Verify the receipt time, terms and addenda on the Lake Superior State purchasing page. The linked file has not been reviewed.'
   if(s.key==='ums')jobs.at(-1).note='Title from the UMS commodity filename. Verify the receipt time, attachments and addenda on the Upcoming Bids board.'
   if(s.key==='occmi')jobs.at(-1).note='College listing only. Verify the deadline, documents and addenda in MITN Purchasing Group.'
   if(s.key==='hiebuys'&&i.opening)jobs.at(-1).note='Listed bid opening '+i.opening+'. Verify the separate response cutoff and amendments on Aloha eBUYS.'
   if(s.key==='uky')jobs.at(-1).note=(i.opening?'Listed opening or closing date '+i.opening+'. ':'')+
    'Check the solicitation for the receipt deadline and all addenda on UK Purchasing.'
   if(disputedState){
    const job=jobs.at(-1)
    job.indexState=i.state||'US'
    job.note='BidAuthor tag '+job.indexState+'. Multiple state tags share this buyer and reference. Verify the issuing office and closing date.'
   }
   if(corrections.length)jobs.at(-1).note='BidAuthor lists a status warning outside the product filter. Verify issuer, reference and closing date.'
   if(txStatus)jobs.at(-1).note='Verify issuer status and deadline on Texas ESBD before further work.'
   if(esbd){
    const job=jobs.at(-1)
    job.due=null
    const copies=i.esbdCopies||esbd.map(due=>[due,i.href])
    job.deadlineChecks=copies.map(copy=>{
     const [due,href]=copy
     return {...texasEvidence(copy,displayed),feed:'tx',buyer:i.buyer,href,due,elapsed:dated(due)&&due<today}
    })
    job.note='Texas ESBD pages disagree. Confirm the agency, deadline, time zone and addenda with the issuer.'
   }
   else if(texasCopies){
    const job=jobs.at(-1)
    job.esbdLinks=[]
    for(const copy of texasCopies){
     const href=copy[1]
     const evidence=texasEvidence(copy,displayed)
     if(href)job.esbdLinks.push({href,...evidence})
     else (job.esbdUnlinked??=[]).push(evidence)
    }
    const details=new Set(texasCopies.map(r=>JSON.stringify(r[2])))
    if(details.size>1)job.esbdVariation=details.has('null')?'filter':'details'
    if(texasCopies.some(r=>r[4]))job.esbdRecovered=true
   }
   if(losses){
    const job=jobs.at(-1)
    if(!i.missingSince)job.due=null
    job.note=i.missingSince?'Multiple index links disappeared. Confirm status and deadline with the issuer.':
     'Another index link disappeared. Confirm the listing and deadline with the issuer.'
    if(losses.length>8)job.deadlineGroup={group:job.key,observations:1+losses.length}
    job.deadlineChecks=[{feed:'gc',href:i.href,due:i.due,indexEvidence:job.indexEvidence,...(i.missingSince?{missingSince:i.missingSince}:{})},
     ...losses.slice(0,8).map(r=>({feed:'gc',href:r.href,due:r.due,missingSince:r.missingSince,
      ...(r.indexUnavailable?{indexEvidence:{unavailable:true}}:{})}))]
   }
   if(districtReview&&s.key==='gc')districtIndex.set(jobs.at(-1),i)
   if(contested){
    if(!disputes.has(contested))disputes.set(contested,[])
    disputes.get(contested).push({job:jobs.at(-1),posted:i.posted})
   }
  }
 }
 if(disputes.size)await disputedCountyDates(disputes,fingerprint,!observed(md),linkedConflicts,unverified)
 const versions=await reviewVersions(jobs,sources,fingerprint,history,districtMirrors,districtIndex)
 const grouped=await memphis.group(versions,fingerprint)
 jobs.length=0
 for(const job of grouped){
  if(job.elapsed)continue
  if(job.indexHistoryGap||job.reusedIndex){
   const warning=job.indexHistoryGap?'Index history incomplete. ':'Index link reused. '
   if(job.deadlineChecks)job.note=warning+job.note
   else{
    job.deadlineChecks=[{feed:job.feed,href:job.href,due:job.due,indexEvidence:job.indexEvidence,missingSince:job.missingSince}]
    job.due=null
    job.note=warning+'Check each lot, addendum and deadline separately at the issuer.'
   }
  }
  if(job.indexChecks||job.deadlineChecks||lateReceipts.has(job.key)){
   const until=receipts[job.key]
   if(typeof until==='string'&&Date.parse(until)>Date.parse(now)&&/Z$/.test(until)){deferred++;continue}
   job.screeningRank=rank(job,rankStatus.get(job.feed),sourceDay(job.feed))
  }
  jobs.push(job)
 }
 const priority=j=>({'check source':0,deadline:1,prepare:2,recheck:3,missing:3}[j.type]??4)
 // Independent tenants can publish the same number, score and day.
 // A tie at the end of the short queue must not turn arrival order
 // into a priority or change the work digest. Preserve the existing
 // within-feed order for grouped versions and Texas buyer evidence.
 const routeTie=(a,b)=>{
  const feed=a.feed||'',other=b.feed||''
  if(feed!==other)return feed<other?-1:1
  if(feed==='syndication')return a.buyer<b.buyer?-1:a.buyer>b.buyer?1:
   (a.indexState||'').localeCompare(b.indexState||'')
  // JCPS comparisons can mask both days. Sort the original before
  // its amendments, then break same-title ties by route and receipt.
  if(feed==='gc'&&/^JCPS-\d+$/.test(a.id)&&a.id===b.id){
   const amendment=j=>Number(/^ADDENDUM #/i.test(j.label))
   return amendment(a)-amendment(b)||a.label.localeCompare(b.label)||
    a.href.localeCompare(b.href)||a.key.localeCompare(b.key)
  }
  // Reused index links can also tie after both deadlines are masked.
  // Keep the existing version order within each literal detail.
  if(feed!=='gc'&&statusBoards.get(feed)?.format!=='bonfire')return 0
  const left=a.href||'',right=b.href||''
  return left===right?0:left<right?-1:1
 }
 jobs.sort((a,b)=>priority(a)-priority(b)||(b.screeningRank?.score??0)-(a.screeningRank?.score??0)||
  (b.fit||0)-(a.fit||0)||(a.due||'').localeCompare(b.due||'')||
  String(a.id||a.project).localeCompare(String(b.id||b.project))||routeTie(a,b))
 const decisionSequence=Math.max(0,...(choices||[]).map(c=>c.sequence))
 issues.sort();limited.sort()
 const digest=await fingerprint([day,snapshot.version,decisionSequence,issues,limited,signals,jobs])
 return {version:snapshot.version,day,digest,decisionSequence,issues,limited,feeds:sources.filter(s=>!['nywide','scmore'].includes(s.key)).length,rows,known,past,deferred,
  checked:sources.map(s=>s.checked).filter(Boolean).sort()[0]||null,total:jobs.length,jobs}
}
async function json(res){
 if(!res.ok)throw Error()
 return res.json()
}
export async function work(env,full){
 const [sources,expanded,docs,choices]=await Promise.all([workSources(env),network(env),watch(env).then(json).catch(()=>null),
  Promise.resolve().then(()=>env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')).then(json).then(r=>r.choices).catch(()=>null)])
 const data=await plan([...sources,...expanded],docs,choices,snapshot.records,new Date().toISOString(),updates.workUntil)
 // Sequences 1 and 2 were reconciled in tracker v89 before this queue was introduced.
 data.output=output(data.day,snapshot.records,updates.deliveries)
 data.pendingChoices=choices?.filter(x=>x.sequence>(updates.workSequence??2)).map(({id,sequence,choice,revision})=>({id,sequence,choice,revision}))||[]
 data.countyPageChanges=expanded.filter(s=>s.pageWatch?.changed&&s.status==='updated'&&
   Date.now()-Date.parse(s.pageWatch.changed)<48*3600000).map(s=>({feed:s.key,buyer:s.name,href:s.url,changed:s.pageWatch.changed}))
 if(!full)data.jobs=data.jobs.slice(0,8).map(({note,...job})=>job)
 return Response.json(data)
}
