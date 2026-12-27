// Offline only. Compare /api/coverage?pages=1 captures, oldest first.
// A streak can include other kinds of failure. Only separate observed
// attempts with the same condition can establish recurrence.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {slots,combine} from '../src/network.js'
import {hostIncidents} from './cycle-audit.mjs'

const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x
// Match the retained success to the same page across captures. Seeds
// may have a checked date before the first scheduled attempt.
function checkHistory(prior,key,h){
 const {lastSuccess:success,lastAttempt:at}=h
 const old=prior.get(key)
 if(at!=null&&!stamp(at)||success!=null&&(!stamp(success)||at!=null&&success>at)||
    old?.success!=null&&(success==null||success<old.success)||
    old&&at===old.at&&success!==old.success)
  throw Error('Invalid access chronology')
 prior.set(key,{success,at})
}
const fields=['failures','manualHold','retryAt','nextCheck','stale','lastSuccess']
export function accessAudit(captures,boards=slots){
 hostIncidents(...captures) // reject bad groups, stale diagnostics and reversed attempts
 const byKey=new Map(boards.map(b=>[b.key,b]))
 const catalog=new Map(combine(boards,Date.now()).map(g=>[g.key,g]))
 const prior=new Map(),history=new Map(),groups=new Map(),unmatched=new Set()
 for(const [position,capture] of captures.entries()){
  const last=position===captures.length-1
  for(const g of capture){
   const expected=catalog.get(g.key)
   for(const page of g.pages===1?[g]:g.observations){
    const h=page.health,b=byKey.get(page.key)
    const key=g.pages===1?g.key:g.key+'/'+page.key
    if(!b||!expected||expected.url!==g.url||expected.referral!==g.referral||
       new URL(b.url).hostname!==h.host||expected.pages!==g.pages||
       (g.pages>1?b.format!==g.key:b.key!==g.key)){
     if(last)unmatched.add(key)
     continue
    }
    checkHistory(prior,key,h)
    const kind=h.condition
    if(!['challenge','moved','restricted','rate_limit'].includes(kind))continue
    const f=g.failuresByPage?.find(f=>f.key===page.key)
    if(!f||f.key!==page.key||!Number.isFinite(Date.parse(h.lastAttempt))||!Number.isInteger(h.failures)||h.failures<1)
     throw Error('Missing access evidence')
    // combine() publishes these values twice. Mixing a failure from a
    // sibling or an older snapshot would misstate cooldown or recurrence.
    if(fields.some(field=>h[field]!==f[field]))throw Error('Inconsistent access evidence')
    const id=JSON.stringify([key,h.host,kind])
    if(!history.has(id))history.set(id,new Set())
    history.get(id).add(h.lastAttempt)
    if(!last)continue
    const platform=b.format
    const bucket=JSON.stringify([platform,kind])
    if(!groups.has(bucket))groups.set(bucket,{platform,kind,hosts:new Set(),streak:0,repeated:0,manual:0,pages:[]})
    const row=groups.get(bucket)
    const observations=history.get(id).size
    row.hosts.add(h.host)
    if(h.failures>1)row.streak++
    if(observations>1)row.repeated++
    if(h.manualHold)row.manual++
    const d=f.diagnostic
    row.pages.push({key,host:h.host,observations,failures:h.failures,at:h.lastAttempt,
     retryAt:h.retryAt,manual:h.manualHold,next:h.nextCheck,status:d?.status,bytes:d?.bytes})
   }
  }
 }
 return {unmatched:[...unmatched],groups:[...groups.values()].map(r=>({...r,hosts:r.hosts.size}))}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(accessAudit(process.argv.slice(2).map(p=>JSON.parse(readFileSync(p,'utf8'))))))
