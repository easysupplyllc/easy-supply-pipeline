// Offline only: same-interval jurisdiction, directory and work/all captures.
// Reconcile sampled listings with visible tasks. Neither code overlap nor
// a tracked project proves screening, and counts never change portal status.
import {indianaClock} from '../public/indiana.js'
import {websBanner} from './webs-evidence.mjs'
import {websCard} from '../public/webs.js'
import {njCards} from '../public/nj.js'
import {iowaCards} from '../public/iowa.js'
import {alaskaRecord,statusAlert} from '../public/notice-key.js'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {inventory,audit} from './statewide.mjs'
import {tenantTime,pastDisplay} from '../src/bonfire.js'
import {listingDay} from '../src/backlog.js'
import {eastern} from '../src/markets.js'

const check=ok=>{if(!ok)throw Error('Check state coverage, directory and work captures')}
const pair=(feed,due)=>JSON.stringify([feed,due])
const route=(id,buyer,url)=>JSON.stringify([id,buyer,url])
const group=p=>['tx','scmore'].includes(p.format)?p.format:p.key
const iso=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
const calendar=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&iso(d+'T00:00:00.000Z')
function unique(rows,key){
 const map=new Map()
 for(const r of rows){
  check(typeof r[key]==='string'&&!map.has(r[key]))
  map.set(r[key],r)
 }
 return map
}
// A visible task can be a missing-row warning, not a new screen. Keep
// these outcomes mutually exclusive by route. Flag conflicting due dates
// and ambiguous tracker codes separately, without guessing a winner.
function dispositions(){
 return {screen:0,verifyDate:0,recheck:0,otherTask:0,multiple:0,sameLink:0,codeOnly:0,noTask:0,
  conflictingDates:0,multipleProjects:0}
}
function disposition(counts,matches,dates,projects,url){
 const task=matches[0]
 const kind=matches.length>1?'multiple':!task?
  (!projects?'noTask':projects.some(p=>p.url===url)?'sameLink':'codeOnly'):
  task.type==='screen'&&calendar(task.due)&&!task.project?'screen':
  task.type==='verify date'?'verifyDate':
  task.type==='recheck'&&task.project?'recheck':'otherTask'
 counts[kind]++
 if(dates.size>1)counts.conflictingDates++
 if(projects?.length>1)counts.multipleProjects++
 return kind
}
// A route-level join alone can hide reused work keys or an edit to a
// title. Measure the narrower set of literal new screens separately.
// Paired notices retain their own wording and never lend it to a sibling.
function screenCounts(){
 return {exact:0,amended:0,disputed:0,missingKey:0,sharedKey:0,titleMismatch:0}
}
function screenEvidence(task,event,uses){
 if(event.dates.size!==1)return 'disputed'
 if(typeof task.key!=='string'||!/^[a-f0-9]{24}$/.test(task.key))return 'missingKey'
 if(uses.get(task.key)!==1)return 'sharedKey'
 const titles=event.titles.get(route(task.id,task.buyer,task.href))
 if(!titles||titles.size!==1)return 'disputed'
 if(typeof task.label!=='string'||!task.label.trim())return 'titleMismatch'
 // Keep a presentation-only match separate from literal equality. The
 // directory and screen must agree on the notice fields, even for an
 // unchanged title, before a Washington screen can be attributed.
 if(task.feed==='wa'){
  const card=event.webs
  if(!card?.notice||card.notice!==task.websNotice)return 'disputed'
  if(websBanner(task,card))return 'amended'
 }
 return titles.has(task.label)?'exact':'titleMismatch'
}
// Separate scheduled source health from evidence of future supply. Check
// every observed version before filtering by day. A past or undated variant
// can contradict a future one even if it no longer appears in the work queue.
// Count named labels within each state, never infer distinct legal entities.
const normalized=s=>s.trim().toLowerCase().replace(/\s+/g,' ')
function futureSupply(placeholders){
 const rows=new Map(),fallback=new Set([...placeholders].map(normalized))
 return {
  observe(row,today){
   const [id,title,buyer,due,url,fit,gone,posted]=row
   if(gone)return
   check([id,title,buyer,url].every(v=>typeof v==='string'&&v.trim()))
   const name=normalized(buyer),key=route(id,name,url)
   const signature=JSON.stringify([title,due,posted,row[8],fit,today])
   if(!rows.has(key))rows.set(key,{signature,name,title,due,posted,fit,today})
   else if(rows.get(key)?.signature!==signature)rows.set(key,null)
  },
  count(){
   const labels=new Set(),matches=new Set()
   const result={notices:0,fit:0,conflicts:0,unattributed:0,buyerLabels:0,fitBuyerLabels:0}
   for(const row of rows.values()){
    if(!row){result.conflicts++;continue}
    const {name,title,due,posted,fit,today}=row
    if(!due||due<=today||posted!==''&&(!calendar(posted)||posted>today)||
       statusAlert(title)||/\b(?:closed|awarded|draft|opening only)\b|^Title unavailable$/i.test(title))continue
    result.notices++
    if(fit)result.fit++
    if(fallback.has(name)||/ · verify issuer$/.test(name)){result.unattributed++;continue}
    labels.add(name)
    if(fit)matches.add(name)
   }
   result.buyerLabels=labels.size
   result.fitBuyerLabels=matches.size
   return result
  }
 }
}
export function stateReach(report,directory,work,at){
 check(iso(at)&&work.day===eastern(at).slice(0,10)&&Number.isSafeInteger(directory.version)&&
  work.version===directory.version&&work.total===work.jobs.length)
 return measure(report,directory,at,work)
}
// Public coverage audit. No tracker or work snapshot is needed to measure
// issuer reach. Unknown screening outcomes must stay absent, never zero.
export function stateDiscovery(report,directory,at){
 check(iso(at)&&Number.isSafeInteger(directory.version))
 return measure(report,directory,at)
}
function measure(report,directory,at,work){
 // Match issuer day boundaries even after the Eastern work date changes.
 const day=eastern(at).slice(0,10)
 audit(report)
 const geo=unique(report.states,'state'),blocks=unique(directory.blocks,'key')
 const tasks=new Map(),buyers=new Set(),states={},totals={current:0,withRows:0,notices:0,fit:0}
 const metrics=work?{oneTask:0,multiple:0,tracked:0,codeOnly:0,unresolved:0}:
  {repeated:0,undatedFit:0,conflictingFitDates:0}
 Object.assign(totals,metrics)
 // Generic department names recur in unrelated states. Keep the historical
 // national string count for comparison and also measure state-scoped labels.
 // These are public labels, not a count of verified legal entities.
 const buyerCoverage={stateLabels:0,fitStateLabels:0,unattributed:0,unattributedFit:0}
 const future={states:{},totals:{states:0,fitStates:0,notices:0,fit:0,conflicts:0,unattributed:0,buyerLabels:0,fitBuyerLabels:0}}
 const projects=new Map(),screening={totals:dispositions(),states:{}}
 const uses=new Map(),screens={totals:screenCounts(),states:{}}
 for(const p of work?directory.tracker:[]){
  if(!p.code)continue
  if(!projects.has(p.code))projects.set(p.code,[])
  projects.get(p.code).push(p)
 }
 for(const task of work?work.jobs:[]){
  if(task.key)uses.set(task.key,(uses.get(task.key)||0)+1)
  if(!task.feed||!task.href||!task.id||!task.buyer)continue
  const key=route(task.id,task.buyer,task.href)
  if(!tasks.has(key))tasks.set(key,[])
  tasks.get(key).push(task)
 }
 for(const [state,{pages}] of inventory()){
  const portal=geo.get(state).portal,expected=pages.filter(p=>p.kind==='portal')
  const feeds=unique(portal.feeds||[],'key')
  check(feeds.size===new Set(expected.map(group)).size)
  const current=[...feeds.values()].filter(f=>f.status==='current')
  check(portal.status===(current.length?'current':feeds.size?'check':'gap'))
  const events=new Map(),labels=new Set(),fitLabels=new Set(),times=[]
  const placeholders=new Set(expected.filter(p=>current.some(f=>f.key===group(p))).map(p=>blocks.get(p.key)?.name).filter(Boolean))
  // A paired IMPACS row retains its own source check but is not a
  // second event. Count any separately emitted screen on either route.
  const twins=state==='IA'&&current.length===2?
   iowaCards(directory.blocks,Date.parse(at),work?directory.tracker:[]):
   state==='NJ'&&current.length===2?njCards(directory.blocks,Date.parse(at),work?directory.tracker:[]):new Map()
  const pairedTasks=new Map(),supply=futureSupply(placeholders)
  const liveFeeds=new Set()
  let copies=0
  for(const f of current){
   check(Array.isArray(f.conditions)&&f.conditions.length>0&&f.conditions.every(c=>['current','empty'].includes(c)))
   check(Number.isSafeInteger(f.read)&&f.read>0&&f.empty===false&&iso(f.checked))
   const members=expected.filter(p=>group(p)===f.key)
   const wall=tenantTime(f.key,at)
   const stamps=[],today=wall?.slice(0,10)??listingDay(at,f.key,day)
   for(const p of members){
    const b=blocks.get(p.key)
    check(b?.state===state&&b.initial===false&&b.stale===false&&!b.historyGap&&b.omitted===0&&
     iso(b.checked)&&b.checked<=at&&Date.parse(at)-Date.parse(b.checked)<=(p.format==='core'?3:11)*3600000)
    stamps.push(b.checked)
    for(const row of b.rows){
     check(Array.isArray(row)&&row.length>=9&&row.length<=10)
     const [id,label,buyer,due,url,fit,gone,,,tag]=row
     check((due===''||calendar(due))&&(gone===''||calendar(gone))&&[0,1].includes(fit))
     // Only the retained detail of a corroborated pair owns a route.
     if(!twins.has(row))supply.observe(row,today)
     if(gone||due&&due<today||pastDisplay(f.key,wall,url,due,row[8]))continue
     check(typeof id==='string'&&id&&typeof buyer==='string'&&buyer&&typeof url==='string'&&
      url.startsWith('https://')&&(!tag||tag===state))
     // IDOA labels the offset and second. Compare only its bound
     // response cell. A conflicting DST label stays for verification.
     if(p.key==='in'&&due===today){
      const receipt=indianaClock({id,href:url,due,close:row[8]})
      if(receipt?.utc&&receipt.utc<=at)continue
     }
     liveFeeds.add(f.key)
     copies++
     const detail=twins.get(row)
     const key=detail?route(detail[0],detail[2],detail[4]):route(id,buyer,url)
     if(detail&&fit)pairedTasks.set(key,(tasks.get(route(id,buyer,url))||[]).filter(t=>t.feed===f.key&&(t.due??'')===due))
     if(!events.has(key))events.set(key,{id,url,pairs:new Set(),dates:new Set(),titles:new Map()})
     const event=events.get(key)
     if(work){
      const original=route(id,buyer,url)
      if(!event.titles.has(original))event.titles.set(original,new Set())
      event.titles.get(original).add(label)
      if(p.key==='wa')event.webs={source:b.name,checked:b.checked,label,notice:websCard(b,row,Date.parse(at))}
     }
     if(work&&fit&&p.key==='ak')event.alaska=alaskaRecord({id,label,buyer,href:url},directory.tracker)
     // A current off-filter copy can contradict the closing date on
     // a matched route. It cannot qualify a task for that date.
     if(!detail||due)event.dates.add(due)
     if(fit&&!detail)event.pairs.add(pair(f.key,due))
     if(!placeholders.has(buyer)&&buyer.trim()&&!/ · verify issuer$/i.test(buyer)){
      event.attributed=true
      if(fit)fitLabels.add(buyer)
      labels.add(buyer)
      buyers.add(buyer)
     }
    }
   }
   check(stamps.sort()[0]===f.checked)
   times.push(f.checked)
  }
  const result={status:portal.status,liveFeeds:[...liveFeeds].sort(),oldest:times.sort()[0]||null,notices:events.size,
   buyerLabels:labels.size,fitBuyerLabels:fitLabels.size,unattributed:0,unattributedFit:0,fit:0,...metrics,repeated:copies-events.size}
  const counts=dispositions(),proof=screenCounts()
  for(const [key,{id,url,pairs,dates,alaska,attributed}] of events){
   if(!attributed)result.unattributed++
   if(!pairs.size)continue
   if(!attributed)result.unattributedFit++
   result.fit++
   if(!work){
    if(dates.has(''))result.undatedFit++
    if(dates.size>1)result.conflictingFitDates++
    continue
   }
   const matches=(tasks.get(key)||[]).filter(t=>pairs.has(pair(t.feed,t.due??'')))
   if(pairedTasks.has(key))matches.push(...pairedTasks.get(key))
   const kind=disposition(counts,matches,dates,alaska?[alaska]:projects.get(id),url)
   if(kind==='screen')proof[screenEvidence(matches[0],events.get(key),uses)]++
   if(matches.length===1)result.oneTask++
   else if(matches.length>1)result.multiple++
   else if(kind==='sameLink')result.tracked++
   else if(projects.has(id))result.codeOnly++
   else result.unresolved++
  }
  if(work&&result.fit){
   if(counts.screen){
    screens.states[state]=proof
    for(const k of Object.keys(proof))screens.totals[k]+=proof[k]
   }
   screening.states[state]=counts
   for(const key of Object.keys(counts))screening.totals[key]+=counts[key]
  }
  buyerCoverage.stateLabels+=result.buyerLabels
  buyerCoverage.fitStateLabels+=result.fitBuyerLabels
  buyerCoverage.unattributed+=result.unattributed
  buyerCoverage.unattributedFit+=result.unattributedFit
  const dated=supply.count()
  future.states[state]=dated
  if(dated.notices)future.totals.states++
  if(dated.fit)future.totals.fitStates++
  for(const [k,v] of Object.entries(dated))future.totals[k]+=v
  states[state]=result
  if(current.length)totals.current++
  if(events.size)totals.withRows++
  for(const k of ['notices','fit',...Object.keys(metrics)])totals[k]+=result[k]
 }
 check(totals.current===report.totals.currentStatePortals)
 return {at,version:directory.version,distinctStateBuyerLabels:buyers.size,buyerCoverage,totals,states,future,...(work?{screening,screens}:{})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [jur,directory,work,at]=process.argv.slice(2)
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 // Use '-' for the work argument when only auditing public listings.
 console.log(JSON.stringify(work==='-'?stateDiscovery(read(jur),read(directory),at):
  stateReach(read(jur),read(directory),read(work),at)))
}
