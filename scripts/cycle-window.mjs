// Offline continuity across independent reads. Use /api/coverage?pages=1.
// node scripts/cycle-window.mjs current.json CAPTURED_AT_UTC [previous-window.json]
// Save only the returned window. Skipped ticks never count as healthy.
import {createHash} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {compareTick,expand,hostIncidents} from './cycle-audit.mjs'

const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x
const hour=3600000
function check(ok){if(!ok)throw Error('Invalid coverage window')}
function next(at){
 check(iso(at))
 return new Date((Math.floor((Date.parse(at)-47*60000)/hour)+1)*hour+47*60000).toISOString()
}
function digest(data){return createHash('sha256').update(data).digest('hex')}
function validate(rows,at){
 const keys=new Set()
 check(Array.isArray(rows)&&rows.length>0&&rows.length<=5000)
 for(const r of rows){
  const h=r.health
  check(r.pages===1&&r.key&&!keys.has(r.key)&&r.url&&h.host&&h.condition&&
   typeof h.stale==='boolean'&&typeof h.manualHold==='boolean'&&
   (h.manualHold?h.nextCheck===null:iso(h.nextCheck)&&h.nextCheck>=next(at))&&
   (h.retryAt===null||iso(h.retryAt))&&
   [h.lastAttempt,h.lastSuccess].every(x=>x===null||iso(x)&&x<=at))
  keys.add(r.key)
 }
 return rows
}
// Keep exactly the inputs to the prior side of compareTick. Exclude full
// request/response metadata, notice text, candidate rows and diagnostics.
function pack(at,rows,streaks=[]){
 const data=JSON.stringify([at,rows.map(r=>{
  const {host,condition,stale,lastSuccess,lastAttempt,nextCheck,retryAt,manualHold}=r.health
  return [r.key,r.url,r.referral,r.originVerified,r.status,r.refreshed,r.sample,
   host,condition,stale,lastSuccess,lastAttempt,nextCheck,retryAt,manualHold]
 }),streaks])
 return {at,tick:next(at),count:rows.length,sha256:digest(data),gzip:gzipSync(data,{level:9}).toString('base64')}
}
function unpack(w){
 check(typeof w.gzip==='string'&&w.gzip.length<1000000&&w.tick===next(w.at))
 const data=gunzipSync(Buffer.from(w.gzip,'base64'),{maxOutputLength:4000000})
 check(digest(data)===w.sha256)
 const [at,rows,streaks=[]]=JSON.parse(data)
 check(at===w.at&&rows.length===w.count)
 check(Array.isArray(streaks)&&streaks.length<=rows.length)
 const seen=new Set()
 for(const [key,tick,count] of streaks){
  check(typeof key==='string'&&key.startsWith('gc/')&&!seen.has(key)&&iso(tick)&&tick.endsWith(':47:00.000Z')&&
   tick<w.tick&&Date.parse(w.tick)-Date.parse(tick)<=8*hour&&Number.isSafeInteger(count)&&count>=1)
  seen.add(key)
 }
 return {streaks,before:validate(rows.map(([key,url,referral,originVerified,status,refreshed,sample,
  host,condition,stale,lastSuccess,lastAttempt,nextCheck,retryAt,manualHold])=>({
   key,url,pages:1,referral:referral??undefined,originVerified:originVerified??undefined,status,refreshed,sample,
   health:{host,condition,stale,lastSuccess,lastAttempt,nextCheck,retryAt,manualHold}
 })),at)}
}
// Both serialized search shards should serve every continuously eligible
// page within four rotations under the two-timeout gate. Flag longer waits
// for investigation only. No request, retry or coverage credit follows.
// Keep a streak only through adjacent observations at the same origin,
// with no intervening attempt, skipped eligibility or extended prior hold.
function waiting(before,rows,streaks,audit){
 const old=new Map(before.map(r=>[r.key,r])),prior=new Map(streaks.map(r=>[r[0],r]))
 const held=new Set(audit?.held),retained=[],alerts=[]
 for(const b of rows){
  if(!b.key.startsWith('gc/')||b.health.host!=='www.governmentcontracts.us')continue
  const a=old.get(b.key),h=b.health
  if(!a||a.url!==b.url||a.referral!==b.referral||a.health.host!==h.host||
     a.health.lastAttempt!==h.lastAttempt||a.health.lastSuccess!==h.lastSuccess||
     h.condition!=='deferred'||h.manualHold)continue
  const last=prior.get(b.key)
  const consecutive=last&&a.health.condition==='deferred'&&
   Date.parse(a.health.nextCheck)-Date.parse(last[1])===8*hour
  if(!held.has(b.key)){
   if(consecutive&&a.health.nextCheck===h.nextCheck&&a.health.retryAt===h.retryAt)retained.push(last)
   continue
  }
  const tick=audit.tick
  if(a.health.manualHold||Date.parse(a.health.retryAt)>Date.parse(tick)||
     !(Date.parse(h.retryAt)>Date.parse(tick)))continue
  const count=consecutive?last[2]+1:1
  if(count>=4)alerts.push({key:b.key,rotations:count})
  if(Date.parse(h.nextCheck)-Date.parse(tick)===8*hour)retained.push([b.key,tick,count])
 }
 if(audit&&retained.length)audit.waiting=retained.map(([key,since,rotations])=>({key,lastHeld:since,rotations}))
 if(alerts.length)audit.serviceReview=alerts
 return retained
}
// hostIncidents validates one raw capture here. Also protect the saved
// checkpoint across reads, including repeats before the next dispatch.
// Compare expanded page identities, never a grouped maximum or array index.
function checkContinuity(before,rows){
 const prior=new Map(before.map(row=>[row.key,row]))
 for(const row of rows){
  const a=prior.get(row.key)
  if(!a||a.url!==row.url||a.referral!==row.referral||a.health.host!==row.health.host)continue
  for(const field of ['lastAttempt','lastSuccess']){
   const previous=a.health[field],current=row.health[field]
   if(previous!==null&&(current===null||current<previous))
    throw Error('Invalid coverage window: regressed '+field+' for '+row.key)
  }
 }
}
export function cycleWindow(data,at,previous){
 hostIncidents(data)
 const rows=validate(expand(data),at)
 if(!previous)return {window:pack(at,rows),status:'baseline'}
 const {before,streaks}=unpack(previous)
 check(at>previous.at)
 const elapsed=Date.parse(at)-Date.parse(previous.tick)
 // A skipped interval deliberately starts a new baseline without credit.
 if(elapsed<hour)checkContinuity(before,rows)
 if(elapsed<0)return {window:pack(at,rows,waiting(before,rows,streaks)),status:'same interval'}
 if(elapsed>=hour)return {window:pack(at,rows),status:'skipped interval'}
 const audit=compareTick(previous.tick,before,rows)
 // At :47 the projected nextCheck advances before the scheduled shards
 // have finished writing. Don't consume the only pre-tick checkpoint on
 // a partial read. No provisional successes, misses or streak changes.
 // Bound the grace period so a genuinely missed dispatch stays visible.
 const grace=3*60000
 if(elapsed<grace&&audit.missing.length){
  return {window:previous,status:'settling',tick:previous.tick,
   recheckAt:new Date(Date.parse(previous.tick)+grace).toISOString(),
   pending:audit.missing.length,holdViolations:audit.holdViolations,unexpected:audit.unexpected}
 }
 return {window:pack(at,rows,waiting(before,rows,streaks,audit)),status:'compared',audit}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [capture,at,prior]=process.argv.slice(2)
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 console.log(JSON.stringify(cycleWindow(read(capture),at,prior?read(prior):undefined)))
}
