// Offline regression comparison only. Take these three read-only captures
// between ticks: /api/coverage?pages=1, /api/markets, /api/jurisdictions.
// A match on counts is necessary but not proof of any individual mapping.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {slots,combine} from '../src/network.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {feeds} from '../src/markets.js'

function unique(rows,field){
 const map=new Map()
 for(const row of rows){
  if(!row[field]||map.has(row[field]))throw Error('Missing or duplicate '+field)
  map.set(row[field],row)
 }
 return map
}
function checkCounts(report){
 const rows=unique(report.states,'state')
 if(rows.size!==51||!rows.has('DC')||report.totals.areas!==3144||
    report.totals.states!==50)throw Error('Incomplete geography')
 for(const [key,field] of [['currentDirect','current'],['areas','areas'],['direct','direct']]){
  let n=0
  for(const r of rows.values()){
   if(!Number.isSafeInteger(r[field])||r[field]<0||r.current>r.direct||r.direct>r.areas)throw Error('Invalid counts')
   n+=r[field]
  }
  if(n!==report.totals[key])throw Error('Inconsistent counts')
 }
 if([...rows.values()].filter(s=>s.portal?.status==='current').length!==report.totals.currentStatePortals)
  throw Error('Inconsistent portal counts')
 return rows
}
export function replayCoverage(coverage,markets,geography){
 const prev=checkCounts(geography)
 const sources=unique(coverage,'key'),core=unique(markets.sources,'key')
 const missing=[],moved=[],extra=[]
 // Build the candidate's public identities only. Never count a fallback,
 // older origin or offline sample as a new successful check.
 const projection=[]
 const catalog=unique(combine(slots,Date.now()),'key')
 for(const [key,b] of catalog){
  const row=sources.get(key)
  if(!row){missing.push(key);continue}
  if(row.url!==b.url||row.pages!==b.pages||row.referral!==b.referral){
   moved.push(key)
   continue
  }
  if(!row.health||!row.status||typeof row.health.stale!=='boolean'||!Number.isInteger(row.refreshed)||
    row.refreshed<0||row.refreshed>row.pages)throw Error('Incomplete board')
  projection.push(row)
 }
 for(const key of sources.keys())if(!catalog.has(key))extra.push(key)
 for(const {key} of feeds.filter(f=>f.hourly||f.key==='ny'||f.key==='sc')){
  if(!core.has(key)||sources.has(key)||!core.get(key).status)throw Error('Missing or ambiguous core source')
  projection.push(core.get(key))
 }
 const next=jurisdictionReport(projection),rows=checkCounts(next)
 const delta=[],configured=[]
 for(const [state,r] of rows){
  const old=prev.get(state)
  if(!old||old.areas!==r.areas)throw Error('Different geography')
  if(old.direct!==r.direct)configured.push({state,from:old.direct,to:r.direct})
  if(old.current!==r.current||old.portal?.status!==r.portal?.status)
   delta.push({state,current:[old.current,r.current],portal:[old.portal?.status,r.portal?.status]})
 }
 return {missing,moved,extra,configured,delta,before:geography.totals,replay:next.totals,quality:next.quality}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const files=process.argv.slice(2)
 if(files.length!==3)throw Error('Expected coverage, markets, jurisdictions')
 console.log(JSON.stringify(replayCoverage(...files.map(path=>JSON.parse(readFileSync(path,'utf8'))))))
}
