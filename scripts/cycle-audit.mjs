// Offline only. node scripts/cycle-audit.mjs UTC_TICK before.json after.json
// Input snapshots are unmodified GET /api/coverage arrays bracketing one tick.
// Aggregated pages expose the latest attempt only. Never credit every page
// from one observation, or treat an attempted check as a successful refresh.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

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
const fresh=row=>row.status==='updated'&&['current','empty'].includes(row.health.condition)&&!row.health.stale
export function auditTick(tick,before,after){
 const start=Date.parse(tick)
 if(!Number.isFinite(start)||new Date(start).toISOString()!==tick||!tick.endsWith(':47:00.000Z'))
  throw Error('Expected scheduled UTC tick')
 const prior=index(before),next=index(after)
 const out={tick,expected:0,observed:0,missing:[],changed:[],held:[],healthy:[],recovered:[],
  failed:[],aggregated:[],holdViolations:[],unexpected:[],added:[...next.keys()].filter(k=>!prior.has(k))}
 for(const [key,a] of prior){
  const b=next.get(key)
  const due=a.health.nextCheck===tick
  if(due)out.expected++
  if(!b||b.url!==a.url||a.pages!==b.pages){
   out.changed.push(key)
   continue
  }
  const at=Date.parse(b.health.lastAttempt)
  const advanced=at>=start&&at<start+3600000&&at>(Date.parse(a.health.lastAttempt)||0)
  if(a.pages===1&&advanced&&(a.health.manualHold||at<Date.parse(a.health.retryAt)))out.holdViolations.push(key)
  if(!due){
   if(advanced)out.unexpected.push(key)
   continue
  }
  if(!advanced){
   if(b.health.condition==='deferred')out.held.push(key)
   else out.missing.push(key)
   continue
  }
  out.observed++
  if(b.pages>1){out.aggregated.push({key,pages:b.pages,refreshed:b.refreshed,conditions:b.pageConditions});continue}
  if(fresh(b)&&Date.parse(b.health.lastSuccess)===at&&b.refreshed===1){
   out.healthy.push(key)
   if(!fresh(a))out.recovered.push(key)
  }else out.failed.push({key,condition:b.health.condition,diagnostic:b.failuresByPage?.[0]?.diagnostic})
 }
 return out
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [tick,before,after]=process.argv.slice(2)
 const read=path=>JSON.parse(readFileSync(path,'utf8'))
 console.log(JSON.stringify(auditTick(tick,read(before),read(after))))
}
