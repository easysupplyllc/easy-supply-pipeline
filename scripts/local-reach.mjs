// Offline complement to state-reach.mjs. Count additional first-party
// board samples, never credit a local row toward statewide discovery.
// node scripts/local-reach.mjs coverage-pages.json directory.json AT_UTC [work-all.json]
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {inventory} from './statewide.mjs'
import {slots} from '../src/network.js'
import {eastern} from '../src/markets.js'
import {listingDay} from '../src/backlog.js'
import {statusAlert} from '../public/notice-key.js'

const states=inventory()
const statewide=new Set([...states.values()].flatMap(s=>s.pages.map(p=>p.key)))
const skip=new Set(['deadlineIndex','syndication','gc','countyPage','gpo','nywide'])
const boards=slots.filter(b=>states.has(b.state)&&!statewide.has(b.key)&&!skip.has(b.format))
const stamp=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
const day=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&stamp(d+'T00:00:00.000Z')
const normalized=s=>s.toLowerCase().replace(/\s+/g,' ').trim()
const check=ok=>{if(!ok)throw Error('Verify local board captures')}
function index(values){
 const out=new Map()
 for(const v of values){
  check(v&&typeof v.key==='string'&&!out.has(v.key))
  out.set(v.key,v)
 }
 return out
}
// A partial capture or absent source cannot establish a zero-buyer state.
// Return exclusions separately to distinguish checks from buyer observations.
function exclusion(b,s,x,at){
 if(!s||!x)return 'missing'
 if(x.initial!==false||s.health?.condition==='initial')return 'initial'
 const h=s.health
 if(x.stale!==false||s.status!=='updated'||s.originVerified===false||s.pages!==1||s.refreshed!==1||
    !h||h.stale!==false||h.failures!==0||h.manualHold!==false||h.retryAt!==null||
    !stamp(x.checked)||x.checked>at||Date.parse(at)-Date.parse(x.checked)>((b.every||8)+3)*3600000)return 'held'
 if(x.name!==b.name||x.state!==b.state||s.url!==(b.site||b.url)||h.host!==new URL(b.url).hostname||
    s.checked!==x.checked||h.lastSuccess!==x.checked||h.lastAttempt!==x.checked)return 'mismatch'
 if(x.omitted!==0||Object.hasOwn(x,'historyGap')||!Array.isArray(x.rows)||
    x.rows.some(r=>!Array.isArray(r)||r.length<9||r.length>10||typeof r[6]!=='string'))return 'incomplete'
 if(s.read!==x.rows.filter(r=>!r[6]).length)return 'incomplete'
 if(!s.read&&h.condition==='empty')return 'empty'
 if(h.condition!=='current'||!s.read)return 'mismatch'
}
// Optional same-interval work check. Receipts must be unique across all
// jobs, including ones outside the local sample. A reused code or shared
// landing page is not evidence of a review or a linked screen.
function counts(){
 return {screen:0,flaggedScreen:0,verifyDate:0,recheck:0,otherTask:0,multiple:0,mismatch:0,sharedKey:0,
  sameLinkAndCode:0,codeOnly:0,linkOnly:0,unresolved:0}
}
// Two shared listings show update flags only in the directory. Bind those
// to the exact local feed and receipt. Never strip arbitrary title text or
// upgrade a flagged match into a literal one.
const banners=new Map([
 ['okdot',['Amendment',/^\d\d-[A-Z]{2}-\d{4}$/]],
 ['topekametro',['Updates',/^TO-\d\d-\d\d$/]]
])
function flagged(j,r){
 const rule=banners.get(j.feed)
 if(!rule||j.type!=='screen'||j.project||typeof j.label!=='string'||!j.label.trim())return false
 const board=boards.find(b=>b.key===j.feed)
 return board&&j.buyer===board.name&&j.href===(board.site||board.url)&&rule[1].test(j.id)&&
  r.title===rule[0]+' · '+j.label
}
function taskLookup(directory,work,at){
 check(work.version===directory.version&&work.day===eastern(at).slice(0,10)&&
  Array.isArray(work.jobs)&&work.total===work.jobs.length&&Array.isArray(directory.tracker))
 const tasks=new Map(),uses=new Map()
 for(const j of work.jobs){
  if(j.key)uses.set(j.key,(uses.get(j.key)||0)+1)
  if(!j.feed||!j.buyer||!j.id||!j.href)continue
  const k=JSON.stringify([j.feed,j.id,normalized(j.buyer),j.href])
  if(!tasks.has(k))tasks.set(k,[])
  tasks.get(k).push(j)
 }
 return r=>{
  const jobs=[...r.sources].flatMap(feed=>tasks.get(JSON.stringify([feed,r.id,r.name,r.url]))||[])
  if(jobs.length>1)return 'multiple'
  if(jobs.length){
   const [j]=jobs
   if(j.due!==r.due||typeof j.key!=='string'||!/^[a-f0-9]{24}$/.test(j.key))return 'mismatch'
   if(j.label!==r.title&&!flagged(j,r))return 'mismatch'
   if(uses.get(j.key)!==1)return 'sharedKey'
   if(j.type==='screen'&&!j.project)return j.label===r.title?'screen':'flaggedScreen'
   if(j.type==='verify date'&&!j.project)return 'verifyDate'
   if(j.type==='recheck'&&j.project)return 'recheck'
   return 'otherTask'
  }
  const codes=directory.tracker.filter(p=>p.code===r.id)
  if(codes.some(p=>p.url===r.url))return 'sameLinkAndCode'
  if(codes.length)return 'codeOnly'
  if(directory.tracker.some(p=>p.url===r.url))return 'linkOnly'
  return 'unresolved'
 }
}
export function localReach(coverage,directory,at,work){
 check(stamp(at)&&Number.isSafeInteger(directory.version))
 const outcome=work===undefined?null:taskLookup(directory,work,at)
 const screening={totals:counts(),states:{}}
 const health=index(coverage),blocks=index(directory.blocks),result={},excluded={}
 for(const state of states.keys()){
  const matched=counts()
  const labels=new Set(),fitLabels=new Set(),routes=new Map()
  const sample={boards:0,oldest:null,buyerLabels:0,fitLabels:0,notices:0,fit:0,conflicts:0,undated:0,dueToday:0,excluded:0}
  for(const b of boards){
   if(b.state!==state)continue
   const x=blocks.get(b.key),reason=exclusion(b,health.get(b.key),x,at)
   if(reason){
    sample.excluded++
    excluded[reason]=(excluded[reason]||0)+1
    continue
   }
   const today=listingDay(at,b.key)
   const origin=new URL(b.url).origin
   sample.boards++
   if(!sample.oldest||x.checked<sample.oldest)sample.oldest=x.checked
   for(const [id,title,buyer,due,url,fit,gone,posted,clock,tag] of x.rows){
    if(gone)continue
    check(typeof clock==='string'&&[id,title,buyer,url].every(s=>typeof s==='string'&&s.trim())&&
     (!tag||tag===state)&&[0,1].includes(fit)&&/^https:\/\//.test(url)&&
     (posted===''||day(posted))&&(due===''||day(due)))
    const detail=new URL(url)
    check(detail.origin===origin&&!detail.username&&!detail.password)
    // An elapsed, removed-status or undated counterpart must not let a
    // conflicting day win. Preserve the disagreement in either order.
    const name=normalized(buyer)
    const key=JSON.stringify([name,id,url]),signature=JSON.stringify([title,due,clock,posted,fit,today])
    if(routes.has(key)&&routes.get(key)?.signature!==signature)routes.set(key,null)
    else if(routes.has(key))routes.get(key).sources.add(b.key)
    else routes.set(key,{id,url,name,title,due,fit,posted,today,signature,sources:new Set([b.key])})
   }
  }
  for(const r of routes.values()){
   if(!r){sample.conflicts++;continue}
   if(statusAlert(r.title)||r.posted>r.today||/ · verify issuer$/i.test(r.name))continue
   if(!r.due){sample.undated++;continue}
   // Due today may already be closed. Never count it as future supply.
   if(r.due===r.today)sample.dueToday++
   if(r.due<=r.today)continue
   labels.add(r.name)
   sample.notices++
   if(r.fit){
    fitLabels.add(r.name)
    sample.fit++
    if(outcome)matched[outcome(r)]++
   }
  }
  sample.buyerLabels=labels.size
  sample.fitLabels=fitLabels.size
  result[state]=sample
  if(outcome&&sample.fit){
   screening.states[state]=matched
   for(const k of Object.keys(matched))screening.totals[k]+=matched[k]
  }
 }
 return {at,version:directory.version,configured:boards.length,excluded,states:result,...(outcome?{screening}:{})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [coverage,directory,at,work]=process.argv.slice(2)
 const read=file=>JSON.parse(readFileSync(file,'utf8'))
 console.log(JSON.stringify(localReach(read(coverage),read(directory),at,work?read(work):undefined)))
}
