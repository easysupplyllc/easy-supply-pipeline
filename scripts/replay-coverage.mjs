// Offline regression comparison only. Take these three read-only captures
// between ticks: /api/coverage?pages=1, /api/markets, /api/jurisdictions.
// A match on counts is necessary but not proof of any individual mapping.
import {isDeepStrictEqual} from 'node:util'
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
 if(report.vintage!==2026||rows.size!==51||!rows.has('DC')||report.totals.areas!==3144||
    report.totals.states!==50)throw Error('Incomplete geography')
 for(const [key,field] of [['currentDirect','current'],['areas','areas'],['direct','direct']]){
  let n=0
  for(const r of rows.values()){
   if(!Number.isSafeInteger(r[field])||r[field]<0||r.current>r.direct||r.direct>r.areas)throw Error('Invalid counts')
   n+=r[field]
  }
  if(n!==report.totals[key])throw Error('Inconsistent counts')
 }
 for(const r of rows.values()){
  if(r.gaps!==r.areas-r.direct||r.check!==r.direct-r.current||
     (r.state==='DC'?r.portal!==null:!['gap','current','check'].includes(r.portal?.status)))
   throw Error('Inconsistent state counts')
 }
 if([...rows.values()].filter(s=>s.portal&&s.portal.status!=='gap').length!==report.totals.statePortals||
    [...rows.values()].filter(s=>s.portal?.status==='current').length!==report.totals.currentStatePortals)
  throw Error('Inconsistent portal counts')
 return rows
}
// Same-tick /api/jurisdictions?state=XX responses are optional. Equal
// state counts can conceal a swapped county, sibling or access status.
// Compare the exact reported evidence, without printing listings or URLs.
const same=(a,b)=>isDeepStrictEqual(JSON.parse(JSON.stringify(a)),JSON.parse(JSON.stringify(b)))
function detailAudit(details,projection,prev,vintage){
 const seen=new Set(),results=[]
 for(const d of details){
  if(d?.vintage!==vintage||!Array.isArray(d.states)||d.states.length!==1)throw Error('Incomplete state detail')
  const {counties,...summary}=d.states[0]
  const state=summary.state
  if(!prev.has(state)||seen.has(state)||!same(summary,prev.get(state)))throw Error('Inconsistent state detail')
  seen.add(state)
  const detail=unique(counties,'code')
  const candidate=jurisdictionReport(projection,state)
  const expected=candidate.states[0]
  if(detail.size!==expected.areas)throw Error('Incomplete county list')
  const changed=[]
  for(const row of expected.counties){
   const actual=detail.get(row.code)
   if(!actual||actual.name!==row.name)throw Error('Different county geography')
   if(!same(actual,row))changed.push(row.code)
  }
  results.push({state,areas:detail.size,changed,portalChanged:!same(summary.portal,expected.portal),
   sharedChanged:!same(d.shared??null,candidate.shared),scopeChanged:d.scope!==candidate.scope,
   totalsChanged:!same(d.totals,candidate.totals),qualityChanged:!same(d.quality,candidate.quality)||!same(summary.quality,expected.quality)})
 }
 return results
}
export function replayCoverage(coverage,markets,geography,...details){
 const prev=checkCounts(geography)
 const sources=unique(coverage,'key'),core=unique(markets.sources,'key')
 const missing=[],moved=[],extra=[],scopeChanged=[]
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
  // Apply newly documented limits to an existing board, preserving
  // captured health. A guidance URL is never a replacement source.
  if(b.scopeSource||row.scopeSource){
   // Detect both directions. A changed portal or a removed limitation
   // can be invisible in national totals and unrequested state detail.
   if(b.scopeSource!==row.scopeSource||b.officeScope!==row.officeScope||
      !!b.limited!==!!row.limited)scopeChanged.push(key)
   projection.push({...row,limited:!!b.limited,officeScope:b.officeScope,scopeSource:b.scopeSource})
  }else projection.push(row)
 }
 for(const key of sources.keys())if(!catalog.has(key))extra.push(key)
 for(const {key} of feeds.filter(f=>f.hourly||f.key==='ny'||f.key==='sc')){
  if(!core.has(key)||sources.has(key)||!core.get(key).status)throw Error('Missing or ambiguous core source')
  projection.push(core.get(key))
 }
 const next=jurisdictionReport(projection),rows=checkCounts(next)
 const delta=[],configured=[],sharedChanged=[],structureChanged=[],portalChanged=[],qualityChanged=[]
 for(const [state,r] of rows){
  const old=prev.get(state)
  if(!old||old.areas!==r.areas)throw Error('Different geography')
  // Include timing and channel changes even when both sides have
  // identical direct counts and the same number of shared areas.
  if(!isDeepStrictEqual(old.noCountyGovernment,r.noCountyGovernment)||
     !isDeepStrictEqual(old.planningCouncils,r.planningCouncils))structureChanged.push(state)
  if(!isDeepStrictEqual(old.sharedAuthorities,r.sharedAuthorities))sharedChanged.push(state)
  // National responses already include complete state portal evidence.
  // A changed sample or sibling condition need not change a single total.
  if(!same(old.portal,r.portal))portalChanged.push(state)
  if(!old.quality||!same(old.quality,r.quality))qualityChanged.push(state)
  if(old.direct!==r.direct)configured.push({state,from:old.direct,to:r.direct})
  if(old.current!==r.current||old.portal?.status!==r.portal?.status)
   delta.push({state,current:[old.current,r.current],portal:[old.portal?.status,r.portal?.status]})
 }
 const detail=detailAudit(details,projection,prev,geography.vintage)
 // Identical national counts do not establish which individual county
 // rows were examined. Count inputs separately from matching results.
 const examined=new Set(detail.map(d=>d.state))
 const detailCoverage={reports:detail.length,areas:detail.reduce((n,d)=>n+d.areas,0),
  unexamined:[...rows.keys()].filter(state=>!examined.has(state)).sort()}
 return {missing,moved,extra,scopeChanged,configured,delta,sharedChanged,structureChanged,portalChanged,qualityChanged,
  detailCoverage,scopeTextChanged:geography.scope!==next.scope,
  qualityTotalsChanged:!isDeepStrictEqual(geography.quality,next.quality),
  sharedTotalsChanged:!isDeepStrictEqual(geography.shared,next.shared),shared:next.shared,...(detail.length?{detail}:{}),before:geography.totals,replay:next.totals,quality:next.quality}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const files=process.argv.slice(2)
 if(files.length<3||files.length>54)throw Error('Expected coverage, markets, jurisdictions and optional state details')
 console.log(JSON.stringify(replayCoverage(...files.map(path=>JSON.parse(readFileSync(path,'utf8'))))))
}
