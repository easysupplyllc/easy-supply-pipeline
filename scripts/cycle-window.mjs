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
function pack(at,rows){
 const data=JSON.stringify([at,rows.map(r=>{
  const {host,condition,stale,lastSuccess,lastAttempt,nextCheck,retryAt,manualHold}=r.health
  return [r.key,r.url,r.referral,r.originVerified,r.status,r.refreshed,r.sample,
   host,condition,stale,lastSuccess,lastAttempt,nextCheck,retryAt,manualHold]
 })])
 return {at,tick:next(at),count:rows.length,sha256:digest(data),gzip:gzipSync(data,{level:9}).toString('base64')}
}
function unpack(w){
 check(typeof w.gzip==='string'&&w.gzip.length<1000000&&w.tick===next(w.at))
 const data=gunzipSync(Buffer.from(w.gzip,'base64'),{maxOutputLength:4000000})
 check(digest(data)===w.sha256)
 const [at,rows]=JSON.parse(data)
 check(at===w.at&&rows.length===w.count)
 return validate(rows.map(([key,url,referral,originVerified,status,refreshed,sample,
  host,condition,stale,lastSuccess,lastAttempt,nextCheck,retryAt,manualHold])=>({
   key,url,pages:1,referral:referral??undefined,originVerified:originVerified??undefined,status,refreshed,sample,
   health:{host,condition,stale,lastSuccess,lastAttempt,nextCheck,retryAt,manualHold}
 })),at)
}
export function cycleWindow(data,at,previous){
 hostIncidents(data)
 const rows=validate(expand(data),at)
 const result={window:pack(at,rows),status:'baseline'}
 if(!previous)return result
 const before=unpack(previous)
 check(at>previous.at)
 const elapsed=Date.parse(at)-Date.parse(previous.tick)
 if(elapsed<0)return {...result,status:'same interval'}
 if(elapsed>=hour)return {...result,status:'skipped interval'}
 const audit=compareTick(previous.tick,before,rows)
 return {...result,status:'compared',audit}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [capture,at,prior]=process.argv.slice(2)
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 console.log(JSON.stringify(cycleWindow(read(capture),at,prior?read(prior):undefined)))
}
