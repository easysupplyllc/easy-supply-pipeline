// Offline complement to state-reach.mjs. Count additional first-party
// board samples, never credit a local row toward statewide discovery.
// node scripts/local-reach.mjs coverage-pages.json directory.json AT_UTC
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {inventory} from './statewide.mjs'
import {slots} from '../src/network.js'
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
export function localReach(coverage,directory,at){
 check(stamp(at)&&Number.isSafeInteger(directory.version))
 const health=index(coverage),blocks=index(directory.blocks),result={},excluded={}
 for(const state of states.keys()){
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
   for(const [id,title,buyer,due,url,fit,gone,posted,,tag] of x.rows){
    if(gone)continue
    check([id,title,buyer,url].every(s=>typeof s==='string'&&s.trim())&&
     (!tag||tag===state)&&[0,1].includes(fit)&&/^https:\/\//.test(url)&&
     (posted===''||day(posted))&&(due===''||day(due)))
    const detail=new URL(url)
    check(detail.origin===origin&&!detail.username&&!detail.password)
    // An elapsed, removed-status or undated counterpart must not let a
    // conflicting day win. Preserve the disagreement in either order.
    const name=normalized(buyer)
    const key=JSON.stringify([name,id,url]),signature=JSON.stringify([title,due,posted,fit,today])
    if(routes.has(key)&&routes.get(key)?.signature!==signature)routes.set(key,null)
    else routes.set(key,{name,title,due,fit,posted,today,signature})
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
   if(r.fit){fitLabels.add(r.name);sample.fit++}
  }
  sample.buyerLabels=labels.size
  sample.fitLabels=fitLabels.size
  result[state]=sample
 }
 return {at,version:directory.version,configured:boards.length,excluded,states:result}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [coverage,directory,at]=process.argv.slice(2)
 const read=file=>JSON.parse(readFileSync(file,'utf8'))
 console.log(JSON.stringify(localReach(read(coverage),read(directory),at)))
}
