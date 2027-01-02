import {tenantTime} from './bonfire.js'
import {campusDay} from './campus-tables.js'
import {beforeCutoff,easternCutoff} from '../public/cutoff.js'
// Keep missing listings separate from live offers. Never interpret disappearance as a cancellation.
import {washingtonDetail,bonfireDetail,preserveIndexDates,preserveCounty,countyListing,marylandSubject,listingIdentity as identity} from '../public/notice-key.js'
import {washComponent} from './county-ion.js'
import {additions} from './opportunities.js'
const countyPrefix=additions.find(x=>x.key==='mdopen').url+'&number='
export function recentCounty(i,today){
 if(!/^\d{7}$/.test(i.id)||i.href!==countyPrefix+i.id||i.kind!=='Solicitation'||!i.label||
    ![i.posted,i.due].every(d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)))return false
 return i.posted<=i.due&&i.due<today&&Date.parse(today)-Date.parse(i.due)<=30*86400000
}
// A missing, undated Maryland search hit stops being a job after
// seven days. It can still establish URL reuse while the directory
// retains its removal day (UTC, unlike an issuer's Eastern due date).
export function retiredAlias(i,now){
 return !i.due&&i.missingSince&&now-Date.parse(i.missingSince)>=7*86400000&&!!marylandSubject(i)
}
export function aliasCut(now){
 return new Date(now-30*86400000).toISOString().slice(0,10)
}
// Match date-only listings to the calendars used by their parsers.
// Never assign a zone to a printed clock or change a tracker cutoff.
export function listingDay(at,source,easternDay){
 const timeZone=source==='county08031'||source==='denver'?'America/Denver':source==='iddpw'||source==='idDpw'?'America/Boise':['newtonks','fdlwi','county20103','leavenworth','omuky','owensboro','sddot','sdLettings','uwprojects','uwProjects','tx','ia','jgDASIowa','county29510','albuilds','alBuilds','ilcdb','ilCdb','mofmdc','msdfa','fargond','topekametro','topeka','okdot','hutchks','wichitaks','wichita'].includes(source)?'America/Chicago':['wa','sandpoint','berkeleyca','berkeleyCA'].includes(source)?'America/Los_Angeles':null
 if(timeZone)return new Date(at).toLocaleDateString('sv-SE',{timeZone})
 return tenantTime(source,at)?.slice(0,10)??campusDay(source,at)??easternDay??new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
}
export function retain(old,prior,current,at,format,present){
 const rows=new Map(),today=listingDay(at,format)
 // Preserve all observed dates when a Maryland copy disappears.
 // A live correction of that same literal notice is a revision.
 const now=Date.parse(at),removedCut=aliasCut(now)
 const saved=[...(old?.items||[]),...(old?.mdHistory||[])].filter(i=>
  !retiredAlias(i,now)||i.missingSince.slice(0,10)>=removedCut)
 const previous=[...saved,...prior.items]
 const priorRows=previous.filter(countyListing)
 const parallel=preserveIndexDates(previous,current.items,today)
 const separate=preserveCounty(priorRows,current.items.filter(countyListing),today)
 const key=i=>parallel(i)||countyListing(i)&&separate(i)?JSON.stringify([identity(i),i.due,i.posted]):identity(i)
 const live=new Set(current.items.filter(i=>i.kind==='Solicitation').map(key))
 function keep(i,missing=false){
  // Never charge a visible linked posting against the absence budget.
  if(present?.has(JSON.stringify([i.href,i.id])))return
  const k=key(i)
  if(!live.has(k))rows.set(marylandSubject(i)?JSON.stringify([k,i.due,i.posted]):k,missing?{...i,missingSince:at}:i)
 }
 for(const i of saved)keep(i)
 for(const i of prior.items)if(i.kind==='Solicitation')keep(i,true)
 // Preserve recently elapsed Montgomery candidates as conflict evidence
 // across issuer or index removal. Reserve space for all live missing work first.
 const cut=new Date(Date.parse(today)-30*86400000).toISOString().slice(0,10)
 // A listing can close before the linked project's recorded cutoff.
 // Keep a recent absence behind current work for status checks only.
 // An observed replacement reference on that exact detail supersedes
 // the elapsed row. A sibling with the same code cannot do that.
 const listed=new Set(current.items.map(i=>i.href))
 const absent=i=>bonfireDetail(i.href)&&!listed.has(i.href)&&
  /^20\d\d-\d\d-\d\d$/.test(i.due)&&Number.isFinite(Date.parse(i.due))&&
  new Date(i.due).toISOString().startsWith(i.due)
 const archive=i=>i.due<today&&i.due>=cut&&
  (absent(i)||i.posted<=i.due&&(!!marylandSubject(i)||recentCounty(i,today)))
 const items=[...rows.values()].filter(i=>i.due?i.due>=today||archive(i):Date.parse(at)-Date.parse(i.missingSince)<7*86400000)
  .sort((a,b)=>Number(archive(a))-Number(archive(b))||b.missingSince.localeCompare(a.missingSince))
 // Keep a bounded warning for exact Maryland paths whose evidence
 // could not fit. A gap is not a listing, a removal or proof of reuse.
 const gaps=new Map()
 // Keep each omitted code's own cutoff even when multiple notices
 // shared one path. Legacy path-only warnings remain unattributed.
 function gap(path,until,code){
  if(!Number.isSafeInteger(until)||until<=now)return
  const key=JSON.stringify([path,code])
  if((gaps.get(key)?.[1]||0)<until)gaps.set(key,code?[path,until,code]:[path,until])
 }
 for(const row of old?.mdGaps||[])gap(...row)
 function omitted(i){
  if(!marylandSubject(i))return
  const path=i.href.split('/').at(-1).slice(0,-4)
  const day=i.due||i.missingSince.slice(0,10)
  const end=Date.parse(day)+31*86400000
  if(!Number.isFinite(end))return
  const until=i.due?easternCutoff(new Date(end).toISOString().slice(0,10)+'T00:00'):end
  gap(path,until,i.id)
 }
 const encoder=new TextEncoder()
 let bytes=0
 // Only retained rows consume space. An oversized earlier entry must
 // not discard every smaller notice or date witness behind it.
 function fits(i){
  const size=encoder.encode(JSON.stringify(i)).length+1
  if(bytes+size>=96000){omitted(i);return false}
  bytes+=size
  return true
 }
 const kept=items.filter(fits)
 // Ordinary work and dated overlap evidence have first claim on space.
 const aliases=[...rows.values()].filter(i=>retiredAlias(i,now))
  .sort((a,b)=>b.missingSince.localeCompare(a.missingSince))
 const mdHistory=aliases.filter(fits)
 // Bound the metadata with the atomic 115 KB snapshot check,
 // including on 304. Never truncate an earlier warning to fit.
 const mdGaps=[...gaps.values()].sort(([a,,x=''],[b,,y=''])=>a.localeCompare(b)||x.localeCompare(y))
 return {items:kept,...(mdGaps.length?{mdGaps}:{}),overflow:items.length-kept.length+aliases.length-mdHistory.length,
  ...(mdHistory.length?{mdHistory}:{})}
}

function linkedRoutes(records,at,detail=bonfireDetail){
 const linked=new Map()
 for(const p of records){
  if(p.parked||!['Active review','Research hold','Preparing','Sourcing'].includes(p.stage))continue
  // An explicit but unresolved Eastern deadline remains under review.
  // Losing the original evidence now would silently clear the hold on
  // correction. Keep the existing exclusion for undated Bonfire leads.
  const unresolved=(detail===washingtonDetail||p.due)&&easternCutoff(p.due)===null
  if(!unresolved&&!beforeCutoff(p.due,Date.parse(at)))continue
  for(const href of [p.url,...(p.links||[]).map(l=>l.url)])if(detail(href)){
   if(!linked.has(href))linked.set(href,new Set())
   linked.get(href).add(p.code)
  }
 }
 return linked
}

// A validator covers the response bytes. The saved projection omits
// unrelated, off-filter details. If a decision now needs one of those
// routes, use the same scheduled GET without a conditional header.
export function bonfireReusable(board,prior,records,at){
 const known=new Set(prior.items.map(row=>row.href))
 for(const group of [prior.missing?.statusNotices,prior.missing?.outsideScreen])
  for(const [href] of group||[])known.add(href)
 // Each accepted public project has a unique detail on this tenant.
 // A complete projection also proves which routes were absent.
 if(prior.read===known.size)return true
 const prefix=new URL(board.url).origin+'/opportunities/'
 for(const href of linkedRoutes(records,at).keys())
  if(href.startsWith(prefix)&&!known.has(href))return false
 return true
}

// Retain the latest observed reference for a missing project and the
// last disappearance of each linked exact code. No tracker attributes
// enter the board snapshot. A return clears only that exact absence.
export function keepBonfireStatus(missing,prior,current,at,records,notices,outside){
 return keepPostingStatus(missing,prior,current,at,linkedRoutes(records,at),notices,outside,'bonfire')
}
// The county can reuse both the reference and the public details
// while moving the technical response to a pricing link. A successful
// download establishes what is there now, not permission to swap roles.
// Keep the first witnessed role for each active exact pair through
// intervening disappearances, filtered rows and reference changes.
export async function keepWashingtonStatus(prior,current,at,records,notices,outside,verified,observed){
 const linked=linkedRoutes(records,at,washingtonDetail)
 const pins=new Map(),changed=[]
 const key=(detail,id)=>detail+'/'+id
 async function observe({href,id,label},live){
  if(!linked.get(href)?.has(id))return
  const detail=washingtonDetail(href),k=key(detail,id),match=washComponent(label)
  // A single response becoming one part of a split changes what
  // must be submitted, even if its URL and reference stay fixed.
  const type=match?.role||'SINGLE'
  let lot=''
  if(match?.qualifier){
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(match.qualifier))
   lot=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
  }
  const pin=pins.get(k)
  // Three-field pricing pins predate lot tracking. A three-field
  // technical pin denotes the plain technical response. Keep the
  // first witnessed assignment across failures and repeated changes.
  if(!pin)pins.set(k,type==='PRICING'||lot?[detail,id,type,lot]:[detail,id,type])
  else if(pin[2]==='PRICING'&&type===pin[2]&&pin.length===3)pins.set(k,[...pin,lot])
  else if(live&&(pin[2]!==type||(pin[3]??'')!==lot))changed.push(detail)
 }
 if(verified){
  for(const pin of prior.missing?.rolePins||[]){
   const [detail,id]=pin
   const href='https://washco-md.ionwave.net/PublicDetail.aspx?bidID='+detail+'&SourceType=1'
   if(linked.get(href)?.has(id))pins.set(key(detail,id),pin)
  }
  // Also covers a newly linked project and pre-upgrade snapshots.
  for(const row of prior.items)await observe(row,false)
 }
 // Filtered rows can establish the original role, but already
 // have their own scope or status hold while outside the screen.
 for(const row of observed||current.items)await observe(row,!!row.groups?.length)
 const missing=keepPostingStatus(null,prior,current,at,linked,notices,outside,'ion')
 if(pins.size)missing.rolePins=[...pins.values()].sort()
 if(changed.length)missing.roleChanges=changed.sort()
 return missing
}
function keepPostingStatus(missing,prior,current,at,linked,notices,outside,format){
 // Washington validates a single grid of at most 100 distinct routes.
 // Store its complete public identity pairs for decisions added between
 // observations. No titles, clocks or owner information enter this list.
 const visible=(rows,name)=>format==='ion'?rows:
  (rows??(prior===current&&prior.missing?.[name]||[])).filter(([href])=>linked.has(href))
 const alerts=visible(notices,'statusNotices')
 const excluded=visible(outside,'outsideScreen')
 const postings=[...alerts,...excluded]
 const present=new Set(postings.filter(([href])=>linked.has(href)).map(row=>JSON.stringify(row)))
 missing??=retain(prior.missing,prior,current,at,format,present)
 // A reassigned detail replaces the generic fallback. Another
 // linked code on that route can still be absent, even if its full
 // backlog row was evicted and only a compact witness remains.
 const listed=new Set()
 // A 304 revalidates the previous public status, never a new title.
 // A full list replaces it, even when no status notices remain.
 if(alerts.length)missing.statusNotices=alerts
 if(excluded.length)missing.outsideScreen=excluded
 if(!linked.size)return missing
 for(const [href,id] of postings){
  listed.add(href)
  linked.get(href)?.delete(id)
 }
 if(present.size)missing.items=missing.items.filter(i=>!present.has(JSON.stringify([i.href,i.id])))
 for(const row of current.items){
  listed.add(row.href)
  linked.get(row.href)?.delete(row.id)
 }
 const latest=new Map(),exact=new Map()
 const pair=(href,id)=>JSON.stringify([href,id])
 function note(href,id,since){
  if(!linked.has(href)||!id||!Number.isFinite(Date.parse(since)))return
  const key=pair(href,id),previous=exact.get(key),ms=Date.parse(since)
  if(!previous||ms>Date.parse(previous[2])||
     ms===Date.parse(previous[2])&&since<previous[2])exact.set(key,[href,id,since])
  latest.set(href,Math.max(latest.get(href)??-Infinity,ms))
 }
 for(const [href,id] of prior.missing?.statusNotices||[])note(href,id,at)
 for(const [href,id] of prior.missing?.outsideScreen||[])note(href,id,at)
 for(const row of prior.missing?.statusOnly||[])note(...row)
 for(const row of prior.missing?.items||[])note(row.href,row.id,row.missingSince)
 for(const row of prior.items)if(row.kind==='Solicitation')note(row.href,row.id,at)
 // An instant is not an ordering between different codes. A later
 // tracker correction can match any of the newest tied references.
 // Keep them alongside older exact links, never older unrelated codes.
 for(const [key,[href,id,since]] of exact)
  if(!linked.get(href).has(id)&&(listed.has(href)||Date.parse(since)<latest.get(href)))exact.delete(key)
 for(const row of missing.items){
  const key=pair(row.href,row.id)
  if(Date.parse(exact.get(key)?.[2])===Date.parse(row.missingSince))exact.delete(key)
 }
 if(exact.size)missing.statusOnly=[...exact.keys()].sort().map(key=>exact.get(key))
 return missing
}
