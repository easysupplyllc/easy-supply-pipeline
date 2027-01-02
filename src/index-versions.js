import {currentRegister} from './current-register.js'
import {indianaBoard} from '../public/indiana.js'
// Same-day supplemental index notices can arrive in either order across
// searches. Keep every distinct link for verification on a single task.
// Never treat a secondary sequence as proof of issuer precedence.
import {additions} from './opportunities.js'
import {marylandSubject,retainedIndexDate,secondaryKey,statusAlert,supplement} from '../public/notice-key.js'

export function indexOccurrence(i){
 const key=secondaryKey(i)
 // Montgomery open data has no issuer link per index hit. Preserve the
 // observed URLs through parsing, page combination and missing reviews.
 if(i.state==='MD'&&i.buyer==='Maryland · verify issuer'&&/^\d{7}$/.test(i.id)&&
    /^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/\d+\.htm$/.test(i.href))
  return JSON.stringify([key,i.href])
 return key
}

// Preserve the normal one-row index display. During a district
// outage the other literal postings still participate in a deadline
// check. Keep those inputs local to this combined snapshot, off the wire.
const districtCopies=new WeakMap()
export function collapseIndex(items){
 const display=new Map(),district=new Map()
 for(const i of items){
  const key=indexOccurrence(i)
  display.set(key,i)
  if(i.state!=='KY'||i.buyer!=='Kentucky · verify issuer'||!/^JCPS-\d+$/.test(i.id)||
     i.kind!=='Solicitation'||!i.href||i.missingSince||i.indexVersions)continue
  if(!district.has(key))district.set(key,[])
  district.get(key).push(i)
 }
 for(const [key,rows] of district){
  const selected=display.get(key)
  if(rows.length<2||!rows.includes(selected))continue
  // The index normalizes punctuation. Its newest display title need
  // not be the literal title on the district's own posting.
  const copy={...selected}
  districtCopies.set(copy,rows)
  display.set(key,copy)
 }
 return [...display.values()]
}

// Pick the actual published row for the work comparison. The directory
// still displays its normal index representative. A punctuation variant
// cannot stand in for an earlier date or a numbered amendment.
const districtBase=label=>label.replace(/^ADDENDUM #\d+:\s*/i,'')
export function matchDistrictTitles(sources,missingTitles=new WeakMap()){
 const district=sources.find(s=>s.key==='kyjcps')
 if(!district)return sources
 const titles=new Map()
 for(const i of district.items){
  if(!/^JCPS-\d+$/.test(i.id))continue
  const valid=i.href?.endsWith('#'+i.id)&&i.label?.startsWith(i.id+' ')&&!statusAlert(i.label)
  titles.set(i.id,valid&&!titles.has(i.id)?i.label:null)
 }
 const select=i=>{
  const rows=districtCopies.get(i),title=titles.get(i.id)
  if(!rows||!title||statusAlert(i.label))return i
  const exact=rows.filter(r=>districtBase(r.label)===title)
  if(!exact.length)return i
  // Resolve same-instant ties without using page arrival order.
  const tie=r=>JSON.stringify([r.href,r.label,r.rev,r.groups])
  exact.sort((a,b)=>(b.posted||'').localeCompare(a.posted||'')||
   (tie(a)<tie(b)?-1:tie(a)>tie(b)?1:0))
  const selected={...exact[0]}
  districtCopies.set(selected,exact)
  return selected
 }
 return sources.map(s=>{
  if(s.key!=='gc')return s
  const items=s.items.map(select)
  // A normalized live hit ordinarily retires the matching absence.
  // An exact district amendment, however, cannot be retired by a
  // punctuation variant. Scope the exception to this planning pass.
  if(s.missing?.items?.length&&titles.size){
   // Numbered addenda can be removed and restored independently.
   // Check all literal live links, including the suppressed siblings.
   // Ordinary agreeing copies still share one subject-level review.
   const evidence=i=>JSON.stringify([secondaryKey(i),i.label,/^ADDENDUM #/i.test(i.label)?i.href:null])
   const live=new Set()
   for(const row of items)if(titles.has(row.id)&&!row.missingSince){
    for(const copy of districtCopies.get(row)||[row])live.add(evidence(copy))
   }
   const groups=new Map(),kept=[]
   for(const i of s.missing.items){
    const title=titles.get(i.id)
    if(title&&i.state==='KY'&&i.buyer==='Kentucky · verify issuer'&&i.href&&
       i.kind==='Solicitation'&&i.due&&i.missingSince&&Number.isFinite(Date.parse(i.missingSince))&&
       !i.indexVersions&&i.label&&districtBase(i.label)===title&&
       !live.has(evidence(i))){
     const key=evidence(i)
     if(!groups.has(key))groups.set(key,new Map())
     groups.get(key).set(JSON.stringify([i.href,i.posted,i.rev,i.groups,i.missingSince]),i)
    }else kept.push(i)
   }
   // A detail can drop off several pages at different times. Display
   // the last disappearance and bind every distinct observation to
   // the same review. Never mutate a cached page or its input order.
   if(groups.size){
    for(const copies of groups.values()){
     const ordered=[...copies].sort(([a,x],[b,y])=>
      Date.parse(y.missingSince)-Date.parse(x.missingSince)||(a<b?-1:a>b?1:0))
     const selected=ordered[0][1]
     missingTitles.set(selected,ordered.slice(1).map(([key])=>key))
     kept.push(selected)
    }
    return {...s,items,missing:{...s.missing,items:kept}}
   }
  }
  return {...s,items}
 })
}

// Restore an observed exact title before matching Maryland dates. Never
// transplant the posting day, revision or classification of another copy.
// Regroup supplements only when an actual display row has changed.
export function matchCountyTitles(sources){
 const md=sources.find(s=>s.key==='mdopen')
 if(!md)return sources
 const titles=new Set([...md.items,...(md.missing?.items||[])].map(i=>i.label+' ('+i.id+')'))
 const select=i=>{
  if(!i.indexTitleCopies)return i
  const exact=i.indexTitleCopies.filter(x=>titles.has(supplement(x.label)?.base||x.label))
  if(!exact.length||exact.length===1&&exact[0].label===i.label)return i
  // A retained exact title must not displace the only live wording.
  // Keep that listing in its own supplement group. Otherwise a county
  // rename can hide a still-current addendum under a missing receipt.
  // The higher posting can itself disappear or move to another
  // deadline. Its presence cannot decide whether this link is live.
  const live=supplement(i.label)&&!i.missingSince&&exact.every(row=>row.missingSince)?
   i.indexTitleCopies.find(row=>!row.missingSince&&!titles.has(supplement(row.label)?.base||row.label)):null
  const selected=live?[...exact,live]:exact
  // Preserve every exact witness. They share a URL but cannot share
  // a deadline, receipt, posting day or amendment history.
  if(selected.length===1||!i.indexVariants||i.indexVariantTitles?.length!==i.indexVariants?.length)
   return selected.map(row=>({...row,indexVariants:i.indexVariants,indexUnavailable:i.indexUnavailable}))
  // Multiple literal county subjects can normalize to the same index
  // occurrence. Keep the shared-link warning and bind the other names,
  // but only attach their revision or outage to their own checks.
  // A spelling with no exact county match remains ambiguous for all.
  const named=new Set(exact.map(x=>x.label))
  return selected.map(row=>{
   const relevant=i.indexVariants.filter((_,n)=>{
    const name=i.indexVariantTitles[n]
    return name===row.label||!named.has(name)
   })
   const siblings=[...named].filter(name=>name!==row.label).sort()
   const variants=[...relevant,...siblings.map(name=>['other county title',name])]
   return {...row,indexVariants:variants,
    ...(relevant.some(([,live])=>!live)?{indexUnavailable:variants}:{})}
  })
 }
 return sources.map(s=>{
  if(s.key!=='gc')return s
  const rows=s.items.flatMap(i=>i.countyVersions||[i])
  const selected=rows.flatMap(select)
  const missing=s.missing?.items?{...s.missing,items:s.missing.items.flatMap(select)}:s.missing
  if(selected.length===rows.length&&selected.every((row,n)=>row===rows[n]))return {...s,missing}
  const county=selected.filter(row=>!row.missingSince&&marylandSubject(row))
  const lost=selected.filter(row=>row.missingSince&&marylandSubject(row))
  const items=[...s.items.filter(i=>!marylandSubject(i)),...indexVersions(county)]
   .sort((a,b)=>(a.posted||'').localeCompare(b.posted||''))
  return {...s,items,missing:lost.length?{...missing,items:[...(missing?.items||[]),...lost]}:missing}
 })
}

export function indexRouteOrder(a,b){
 return Number(!!a.indexUnavailable)-Number(!!b.indexUnavailable)||a.href.localeCompare(b.href)
}

// After reuse expires, equivalent Maryland results normally share one
// screen. If the remaining positive is only a saved copy, a disappearance
// on another path is new evidence. Keep it in that one review, even if
// the saved copy was deferred before the disappearance.
export function retainedIndexLosses(items,missing,reused,countyIds){
 const losses=new Map(),result=new WeakMap()
 const key=i=>JSON.stringify([i.id,i.label,i.due,i.posted])
 const ordinary=i=>marylandSubject(i)&&i.kind==='Solicitation'&&i.posted&&i.due&&
  !countyIds.has(i.id)&&!reused.has(i.href)&&!supplement(i.label)&&!statusAlert(i.label)&&
  !i.indexVersions&&!i.versionConflict
 for(const i of missing)if(i.missingSince&&Number.isFinite(Date.parse(i.missingSince))&&ordinary(i)){
  const k=key(i)
  if(!losses.has(k))losses.set(k,[])
  losses.get(k).push(i)
 }
 if(!losses.size)return result
 // If no equivalent positive survives, the first missing detail is
 // the entire review. Include every other literal loss in its receipt.
 // Use the same preference as the candidate order, once per group.
 for(const rows of losses.values())if(rows.length>1){
  rows.sort(indexRouteOrder)
  result.set(rows[0],rows.slice(1))
 }
 for(const i of items){
  if(!i.indexUnavailable||i.missingSince||!ordinary(i)||!losses.has(key(i)))continue
  const rows=losses.get(key(i)).filter(r=>r.href!==i.href)
   .sort((a,b)=>a.href.localeCompare(b.href))
  if(rows.length)result.set(i,rows)
 }
 return result
}

// Bind each reused link to the same set regardless of search page
// order or repeated copies. A missing observation is not corroboration.
export async function reusedMaryland(sources,day,fingerprint){
 const links=new Map(),result=new Map()
 for(const s of sources)if(s.key==='gc'){
  for(const i of [...s.items.flatMap(x=>x.countyVersions||[x]),...(s.missing?.items||[])]){
   const key=marylandSubject(i)
   if(!key||i.kind!=='Solicitation'||i.due&&!retainedIndexDate(i.due,day))continue
   if(!links.has(i.href))links.set(i.href,{subjects:new Set(),rows:new Set(),bases:new Set(),earlier:[]})
   const group=links.get(i.href)
   const base=JSON.stringify([i.id,supplement(i.label)?.base||i.label])
   // The display row alone can stay identical while another posting
   // date changes or one copy becomes unavailable. Bind the sorted
   // evidence supplied by combine, preserving ordinary receipt keys.
   const evidence=[key,i.label,i.due,i.posted,i.rev,i.groups,i.missingSince]
   if(i.indexVariants||i.indexUnavailable)evidence.push(i.indexVariants,i.indexUnavailable)
   const value=JSON.stringify(evidence)
   if(i.due&&i.due<day)group.earlier.push({base,key,value})
   else{
    group.bases.add(base)
    group.subjects.add(key)
    group.rows.add(value)
   }
  }
 }
 for(const [href,group] of links){
  if(!group.bases.size)continue
  // Earlier copies of the same purchase are handled by the county
  // overlap rules. Only a different code or lot proves path reuse.
  for(const {base,key,value} of group.earlier)if(!group.bases.has(base)){
   group.subjects.add(key)
   group.rows.add(value)
  }
  if(group.subjects.size>1)result.set(href,await fingerprint(['reused MD detail',href,[...group.rows].sort()]))
 }
 return result
}

export function indexVersions(items){
 const groups=new Map(),other=[]
 for(const i of items){
  const suffix=supplement(i.label)
  const base=suffix?suffix.base:i.label
  const ref=base?.match(/\(([^()]+)\)\s*$/)?.[1]
  if(!i.state||i.state==='US'||!i.due||!i.posted||!i.href||!ref||ref!==i.id||statusAlert(i.label)){
   other.push(i)
   continue
  }
  const key=JSON.stringify([i.state,i.id,i.due,base,i.buyer])
  if(!groups.has(key))groups.set(key,new Map())
  const versions=groups.get(key)
  const id=JSON.stringify([secondaryKey(i),i.href])
  if(!versions.has(id)||versions.get(id).posted<i.posted)versions.set(id,i)
 }
 for(const versions of groups.values()){
  const rows=[...versions.values()]
  if(rows.length===1||!rows.some(i=>supplement(i.label))){
   other.push(...rows)
   continue
  }
  rows.sort((a,b)=>b.posted.localeCompare(a.posted)||
   (supplement(b.label)?.number||0)-(supplement(a.label)?.number||0)||
   a.href.localeCompare(b.href)||a.label.localeCompare(b.label))
  const evidence=rows.map(({href,label,posted})=>({href,label,posted}))
  // Work can discover a conflicting county date only after the issuer
  // and index feeds meet. Keep the original parsed rows for that case,
  // so a supplement never inherits another link's revision or groups.
  const first=rows[0]
  const county=first.state==='MD'&&first.buyer==='Maryland · verify issuer'&&/^\d{7}$/.test(first.id)
  other.push({...first,indexVersions:evidence,...(county?{countyVersions:rows}:{})})
 }
 return other
}

// Group only tasks that would independently survive every existing gate.
// Never carry a receipt or project decision from one version to another.
export async function reviewVersions(jobs,sources,fingerprint,history=new Set(),districtMirrors=new Map(),districtRows=new Map()){
 const merged=new Set()
 const indexed=jobs.filter(j=>j.feed==='gc'&&!j.indexVersions&&j.due&&!statusAlert(j.label))
 const attach=async(target,rows)=>{
  if(!rows.length)return
  const all=rows.slice().sort((a,b)=>a.key.localeCompare(b.key))
  target.indexChecks=all.map(({href,label,due,indexEvidence})=>({href,label,due,indexEvidence}))
  target.key=await fingerprint([target.key,all.map(r=>r.key)])
  target.note=[target.note,'Verify index dates and amendments at the issuer.'].filter(Boolean).join(' ')
  for(const r of all)merged.add(r)
 }
 // A JCPS detail anchor identifies a single district event. Keep unrelated
 // lots and cancellation flags separate, even if the code was reused.
 const unavailableSource=s=>s.status!=='updated'||s.originVerified===false||s.health&&(
  s.health.stale||s.health.manualHold||s.health.condition!=='current')||s.pages&&s.pages!==s.refreshed
 const district=sources.find(s=>s.key==='kyjcps')
 if(district)for(const target of jobs){
  if(target.feed!=='kyjcps'||target.type!=='screen'||!/^JCPS-\d+$/.test(target.id)||
     !target.href.endsWith('#'+target.id)||!target.label.startsWith(target.id+' ')||
     statusAlert(target.label)||district.items.filter(i=>i.id===target.id).length!==1)continue
  // A retained missing index row still witnesses the conflict during
  // an outage. Keep its task independent even after district recovery.
  const down=unavailableSource(district)
  const peers=indexed.filter(j=>j.buyer==='Kentucky · verify issuer'&&j.id===target.id&&
   !j.project&&(['screen','verify date'].includes(j.type)||
    down&&j.type==='missing'&&typeof j.missingSince==='string'&&Number.isFinite(Date.parse(j.missingSince)))&&
   districtBase(j.label)===target.label)
  // Only expand a peer that actually reached this review. Never infer
  // task ownership, restore a suppressed lot or re-add an identical row.
  const siblings=new Map()
  for(const peer of peers){
   const row=districtRows.get(peer),rows=districtCopies.get(row)
   if(!rows||peer.missingSince)continue
   const signature=r=>JSON.stringify([r.id,r.label,r.buyer,r.href,r.due,r.groups,r.posted,r.rev])
   const primary=signature(row)
   for(const r of rows){
    if(r.label!==peer.label||r.due!==peer.due||signature(r)===primary)continue
    const key=await fingerprint(['JCPS sibling',signature(r)])
    siblings.set(key,{key,feed:'gc',href:r.href,due:r.due,label:r.label,indexEvidence:{content:key}})
   }
  }
  if(!down){
   await attach(target,[...peers,...siblings.values()])
   continue
  }
  // An outage separates the tasks, but it cannot resolve a date
  // disagreement or remove the amendment from the review. Keep
  // receipts independent and invalidate each on any evidence change.
  if(!peers.some(j=>j.due!==target.due||j.label!==target.label))continue
  const checks=[target,...peers.sort((a,b)=>a.href.localeCompare(b.href)||a.key.localeCompare(b.key))]
  // Include an agreeing secondary copy in the comparison, never
  // as a vote or an extra task. Bind its actual content, independent
  // of the index page it appeared on. Keep existing keys when absent.
  const copies=new Map()
  for(const mirror of districtMirrors.get(target.id)||[])for(const r of districtCopies.get(mirror)||[mirror]){
   if(r.id!==target.id||r.label!==target.label||r.due!==target.due)continue
   const content=await fingerprint(['JCPS mirror',r.id,r.buyer,r.due,r.href,r.label,r.groups,r.posted,r.rev])
   copies.set(content,{feed:'gc',href:r.href,due:r.due,indexEvidence:{content}})
  }
  for(const [key,{href,due,label,indexEvidence}] of siblings){
   const n=/^ADDENDUM #([1-9]\d{0,4}):/i.exec(label)
   copies.set(key,{feed:'gc',href,due,indexEvidence,...(n?{addendum:Number(n[1])}:{})})
  }
  const keys=checks.map(j=>j.key),ordered=[...copies.keys()].sort()
  if(ordered.length)keys.push(['mirrors',ordered])
  const group=await fingerprint(['JCPS unavailable',keys])
  const evidence=checks.map(({feed,href,due,label,indexEvidence,missingSince})=>{
   const n=/^ADDENDUM #([1-9]\d{0,4}):/i.exec(label)
   return {feed,href,due,indexEvidence,...(missingSince?{missingSince}:{}),...(n?{addendum:Number(n[1])}:{})}
  })
  for(const key of ordered)evidence.push(copies.get(key))
  for(const [pos,job] of checks.entries()){
   job.key=await fingerprint([group,job.key])
   job.deadlineChecks=pos&&evidence.length>9?[evidence[0],evidence[pos]]:evidence
   if(evidence.length>9)job.deadlineGroup={group,observations:evidence.length}
   if(job.type!=='missing')job.type='verify date'
   job.due=null
   job.note='District listing unavailable. Confirm the deadline and all amendments with JCPS.'
  }
 }
 // PA eMarketplace stores the state on the board, not on each row.
 // Pair only independently actionable notices. A separate receipt,
 // retained loss, amendment, conflicting lot or stale copy stays separate.
 const calendar=v=>typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&
  Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
 const currentBoard=key=>sources.find(s=>s.key===key&&s.health&&!unavailableSource(s)&&
  s.health.lastAttempt&&!s.health.retryAt&&!s.health.failures&&!s.missing?.overflow)
 const pa=currentBoard('pa'),national=currentBoard('gc')
 if(pa&&currentRegister(pa)&&national)for(const target of jobs){
  if(target.feed!=='pa'||!['screen','recheck'].includes(target.type)||!/^\d{10}$/.test(target.id)||
     !calendar(target.due)||!target.label||target.href!=='https://www.emarketplace.state.pa.us/Solicitations.aspx?SID='+target.id||
     statusAlert(target.label)||/\b(?:lot|addendum|amendment|revision|updated)\b/i.test(target.label))continue
  const same=i=>i.id===target.id
  const peers=indexed.filter(same)
  if(peers.length!==1||jobs.filter(same).length!==2||[pa,national].some(s=>
     s.items.filter(same).length!==1||s.missing?.items?.some(same)))continue
  const peer=peers[0],original=pa.items.find(same),copy=national.items.find(same)
  if(peer.project!==target.project||peer.type!==target.type||peer.due!==target.due||
     peer.buyer!=='Pennsylvania · verify issuer'||peer.label!==target.label+' ('+target.id+')'||
     !/^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/\d+\.htm$/.test(peer.href)||
     peer.deadlineChecks||peer.indexChecks||!peer.indexEvidence||peer.indexEvidence.unavailable||
     original.href!==target.href||original.buyer!==target.buyer||original.label!==target.label||
     original.due!==target.due||original.state&&original.state!=='PA'||!calendar(original.posted)||original.posted>target.due||
     copy.state!=='PA'||copy.posted!==original.posted||copy.href!==peer.href||copy.label!==peer.label||
     copy.due!==peer.due||copy.buyer!==peer.buyer||copy.indexVersions||copy.indexUnavailable||
     copy.missingSince||original.missingSince)continue
  await attach(target,[peer])
 }
 // Indiana publishes a numeric identifier and department prefix on one
 // shared page. Require the exact current title, date AND tracked project.
 const state=sources.find(s=>s.key==='in'&&currentRegister(s)&&!s.missing?.overflow)
 // If IDOA itself has a clock revision, put both index claims under
 // the issuer recheck. Preserve conflicting dates and all receipts.
 if(state)for(const direct of jobs){
  if(direct.feed!=='in'||direct.type!=='recheck'||!direct.project||!direct.clock?.utc||
     direct.href!==indianaBoard||statusAlert(direct.label)||!/^\d{15}$/.test(direct.id))continue
  const same=i=>i.id===direct.id
  if(state.items.filter(same).length!==1||state.missing?.items?.some(same))continue
  const peers=indexed.filter(j=>same(j)&&j.buyer==='Indiana · verify issuer'&&j.type==='recheck'&&
   j.project===direct.project&&!merged.has(j)&&!j.indexChecks&&!j.deadlineChecks&&!j.indexHistoryGap&&!j.reusedIndex&&
   j.indexEvidence&&!j.indexEvidence.unavailable&&/^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/\d+\.htm$/.test(j.href))
  const full=peers.filter(j=>j.due===direct.due&&j.label===direct.label+' ('+direct.id+')')
  if(full.length!==1)continue
  const short=full[0].label.replace(/^\d{5} [A-Z]{2,8} /,'')
  const older=direct.label.startsWith(direct.id.slice(0,5)+' ')&&short!==full[0].label?
   peers.filter(j=>j.label===short&&j.due<direct.due):[]
  await attach(direct,[...full,...older])
 }
 if(state)for(const target of indexed){
  if(target.buyer!=='Indiana · verify issuer'||!target.project||target.type!=='recheck'||
     !/^\d{15}$/.test(target.id)||merged.has(target))continue
  const hits=state.items.filter(i=>i.id===target.id)
  const row=hits[0]
  if(hits.length!==1||row.due!==target.due||row.label+' ('+row.id+')'!==target.label||
     !row.label.startsWith(row.id.slice(0,5)+' '))continue
  const shorter=target.label.replace(/^\d{5} [A-Z]{2,8} /,'')
  if(shorter===target.label)continue
  await attach(target,indexed.filter(j=>j.type==='recheck'&&j.project===target.project&&
   j.id===target.id&&j.buyer===target.buyer&&j.label===shorter&&j.due<target.due))
 }
 // Some Texas index entries repeat the solicitation number before the
 // complete title. Never collapse a different lot, date or project.
 for(const j of indexed){
  if(j.type!=='recheck'||!j.project||j.buyer!=='Texas · verify issuer'||merged.has(j)||
     !/^[A-Z0-9]{2,12}-[A-Z0-9]{2,12}$/.test(j.id)||!j.label.startsWith(j.id+' ')||
     !j.label.endsWith(' ('+j.id+')')||/\b(?:addendum|amendment|revision|updated)\b/i.test(j.label))continue
  const peers=indexed.filter(k=>k.project===j.project&&k.id===j.id&&k.buyer===j.buyer)
  const other=peers.find(k=>k.type==='recheck'&&k.due===j.due&&k.href!==j.href&&k.label===j.label.slice(j.id.length+1))
  if(other&&peers.length===2&&!merged.has(other))await attach(j,[other])
 }
 // Two issuer listings disagree. Keep every date and its source under a
 // verification task, never assign the latest date or infer an extension.
 const current=feed=>sources.find(s=>s.key===feed&&s.status==='updated')
 // A Montgomery open-data department name is not a jurisdiction key.
 // Merge only one active official record and two independent index links
 // with the exact full title, one corroborating the county's date. Keep
 // both dates unresolved. Never infer an extension from the newer link.
 // An hourly feed ages into status 'stale' even without a transport
 // failure. Its retained rows can still contradict a live index, but
 // only fresh issuer evidence can consolidate the conflicting checks.
 const md=sources.find(s=>s.key==='mdopen')
 const endpoint=additions.find(x=>x.key==='mdopen').url
 const indexSet=new Set(indexed)
 const retained=j=>j.type==='missing'&&typeof j.missingSince==='string'&&Number.isFinite(Date.parse(j.missingSince))
 if(md)for(const target of jobs){
  if(target.feed!=='mdopen'||(target.type!=='screen'&&!retained(target))||target.project||!target.due||
     !/^\d{7}$/.test(target.id)||target.href!==endpoint+'&number='+target.id||
     !target.buyer||!target.label||target.label.length<20||statusAlert(target.label)||
     /\b(?:addendum|amendment|revision|updated)\b/i.test(target.label))continue
  const same=r=>r.id===target.id
  // An identical county row may occur twice in one export. Count
  // it once without collapsing a different posting or missing record.
  const siblings=[...new Map([...md.items,...(md.missing?.items||[])].filter(i=>same(i)&&!history.has(i))
   .map(i=>[JSON.stringify(i),i])).values()]
  const official=siblings.filter(i=>i.label===target.label)
  if(official.length!==1||official[0].href!==target.href||official[0].buyer!==target.buyer||
     official[0].label!==target.label||official[0].due!==target.due||
     official[0].missingSince!==target.missingSince)continue
  // A number can cover several lots. Only bind exact subjects, and
  // never merge tasks when the number also names a different listing.
  const concurrent=jobs.filter(j=>j!==target&&same(j))
  const peers=concurrent.filter(j=>indexSet.has(j)&&!merged.has(j)&&
   !j.project&&j.buyer==='Maryland · verify issuer'&&
   (supplement(j.label)?.base||j.label)===target.label+' ('+target.id+')'&&
   /^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/\d+\.htm$/.test(j.href))
  const amended=peers.some(j=>j.reusedIndex||supplement(j.label))
  if(!peers.length||!peers.every(j=>j.type==='screen'||amended&&j.type==='verify date'||retained(j))||
     !peers.some(j=>j.due!==target.due))continue
  const incomplete=peers.length===1
  // A second URL on the same date does not corroborate the issuer.
  // More than two observations or a reused URL require separate checks.
  const different=peers.some(j=>j.indexEvidence?.variants>1)
  const ambiguous=siblings.length>1||different||target.elapsed||amended||concurrent.length!==peers.length||!incomplete&&(peers.length!==2||peers[0].href===peers[1].href||
   !peers.some(j=>j.due===target.due))
  const unavailable=unavailableSource(md)
  const indexDown=peers.some(j=>j.indexEvidence?.unavailable)
  const warning=(siblings.length>1?'County number shared by multiple listings. ':'')+(unavailable?'County feed unavailable. ':'')+(indexDown?'Index evidence unavailable. ':'')+
   (different?'Index copies disagree. ':'')
  const checks=[target,...peers.sort((a,b)=>a.href.localeCompare(b.href)||a.due.localeCompare(b.due)||a.label.localeCompare(b.label))]
  const evidence=checks.map(({feed,href,due,indexEvidence,missingSince,label,elapsed})=>({
   feed,href,due,indexEvidence,...(elapsed?{elapsed:true}:{}),...(missingSince?{missingSince}:{}),
   ...(amended&&supplement(label)?{addendum:supplement(label).number}:{})
  }))
  // Avoid duplicating a large source list on every job. Keep all
  // observations on the county check, each URL on its own task and
  // bind every receipt to the entire ordered set, even during outages.
  if(peers.length>8){
   const group=await fingerprint(['Maryland date set',!!unavailable,checks.map(j=>j.key)])
   for(const [pos,job] of checks.entries()){
    job.key=await fingerprint([group,job.key])
    job.deadlineChecks=pos?[evidence[0],evidence[pos]]:evidence
    job.deadlineGroup={group,observations:checks.length}
    if(!retained(job))job.type='verify date'
    job.due=null
    job.note=warning+
     'Multiple dates. Verify every listing against the county source before using a deadline.'
   }
   continue
  }
  if(checks.some(retained)){
   // Disappearance is not cancellation or corroboration. Keep every
   // surviving check separate and retain the original missing tier.
   const keys=checks.map(j=>j.key)
   for(const job of checks){
    job.key=await fingerprint(['absent Maryland listing',!!unavailable,job.key,keys])
    job.deadlineChecks=evidence
    if(!retained(job))job.type='verify date'
    job.due=null
    job.note=warning+
     'A listing disappeared. Dates disagree. Check the issuer for current status, lot and deadline.'
   }
   continue
  }
  if(unavailable||indexDown||incomplete||ambiguous){
   // A lone secondary listing is only a possible match. Never merge it
   // or allow a receipt from the full conflict to defer either check.
   const reason=siblings.length>1?('shared Maryland issuer number '+!!unavailable):ambiguous?('ambiguous Maryland index dates '+!!unavailable):incomplete?(unavailable?'incomplete unavailable county date conflict':
    'incomplete county date conflict'):unavailable?'unavailable county date conflict':'unavailable index date conflict'
   // Retained data cannot justify merging jobs, but an outage does
   // not resolve a date conflict. Bind each review to its own source
   // as well as all conflicting evidence. A receipt covers only one.
   const keys=checks.map(j=>j.key)
   for(const job of checks){
    job.key=await fingerprint([reason,job.key,keys])
    job.deadlineChecks=evidence
    job.type='verify date'
    job.due=null
    job.note=target.elapsed?warning+
     'County date passed. Verify any extension directly with the issuer before relying on the index.':ambiguous?warning+
     'Conflicting index listings. Check each source, lot and deadline separately.':incomplete?warning+
     'Possible index match with a different date. Verify the issuer, lot and deadline separately.':
     warning+'Retained dates disagree. Verify the issuer deadline and amendments.'
   }
   continue
  }
  target.deadlineChecks=evidence
  target.key=await fingerprint(['county index date conflict',checks.map(j=>j.key)])
  target.type='verify date'
  target.due=null
  target.note='Index dates disagree. Check the county solicitation and amendments for the response deadline.'
  for(const j of peers)merged.add(j)
 }
 const dot=current('bftxdot'),esbd=current('tx')
 if(dot&&esbd)for(const target of jobs){
  if(target.feed!=='bftxdot'||target.type!=='screen'||target.project||!target.due||
     target.buyer!=='TxDOT · Bonfire'||!/^601\d{12}$/.test(target.id)||statusAlert(target.label)||
     !/^https:\/\/txdot\.bonfirehub\.com\/opportunities\/\d+$/.test(target.href))continue
  const same=j=>j.id===target.id
  if(dot.items.filter(same).length!==1||esbd.items.filter(same).length!==1)continue
  const stateRows=jobs.filter(j=>j.feed==='tx'&&same(j)),stateRow=stateRows[0]
  if(stateRows.length!==1||stateRow.type!=='screen'||stateRow.project||!stateRow.due||
     stateRow.buyer!=='Texas agency 601'||stateRow.href!=='https://www.txsmartbuy.gov/esbd/'+target.id||
     stateRow.label!==target.label||stateRow.due===target.due)continue
  const secondary=indexed.filter(j=>same(j)&&j.buyer==='Texas · verify issuer'&&j.type==='screen'&&
   !j.project&&j.label===target.label+' ('+target.id+')'&&!merged.has(j))
  const checks=[target,stateRow,...secondary]
  target.deadlineChecks=checks.map(({feed,href,due,indexEvidence})=>({feed,href,due,indexEvidence}))
  target.key=await fingerprint(['deadline conflict',checks.map(j=>j.key)])
  target.type='verify date'
  target.due=null
  target.note='Conflicting dates. Verify current issuer documents and addenda before relying on any deadline.'
  for(const j of checks.slice(1))merged.add(j)
 }
 return jobs.filter(j=>!merged.has(j))
}

// Several issuer observations can share even the literal department,
// query and title. Keep each independently reviewable. An index mirror
// cannot break the tie, including one that agrees with a surviving row.
export async function disputedCountyDates(groups,fingerprint,unavailable,linked=new Map(),unverified=new Map()){
 for(const [title,rows] of groups){
  rows.sort((a,b)=>Number(a.job.feed==='gc')-Number(b.job.feed==='gc')||
   String(a.job.due).localeCompare(String(b.job.due))||a.job.key.localeCompare(b.job.key))
  const binding=['parallel county listings',unavailable,rows.map(r=>r.job.key)]
  if(unverified.has(title))binding.push([...unverified.get(title)].sort())
  const group=await fingerprint(binding)
  const evidence=rows.map(({job,posted})=>{
   const {feed,href,due,indexEvidence,elapsed,missingSince,label,buyer}=job
   return {feed,href,due,posted,indexEvidence,elapsed,missingSince,
    ...(feed==='mdopen'?{buyer}:{addendum:supplement(label)?.number})}
  })
  // Keep response size linear for high fan-out. Put the full set on
  // a nonelapsed observation so it survives the final work filter.
  // Carry the warning to truncated groups even when the affected
  // supplement is visible only on the full comparison.
  const indexDown=evidence.some(r=>r.indexEvidence?.unavailable)
  const incomplete=unverified.has(title)
  const datesDiffer=linked.has(title)&&new Set(evidence.map(r=>r.due)).size>1
  const singleIssuer=linked.has(title)&&evidence.filter(r=>r.feed==='mdopen').length===1
  const first=rows.findIndex(r=>!r.job.elapsed)
  for(const [n,{job}] of rows.entries()){
   if(job.elapsed)continue
   job.key=await fingerprint([group,job.key])
   job.deadlineChecks=evidence
   if(rows.length>9&&n!==first){
    job.deadlineGroup={group,observations:rows.length}
    job.deadlineChecks=[evidence[first],evidence[n]]
   }
   if(job.type!=='missing')job.type='verify date'
   job.due=null
   job.note=(unavailable?'County feed unavailable. ':'')+(indexDown?'Index evidence unavailable. ':'')+(incomplete?
    'The linked listing dates are incomplete. Verify the issuance and closing dates with the issuer.':
    datesDiffer?
    'The index and county show different dates. Verify each posting and deadline with the issuer.':
    singleIssuer?
    'The listing deadline differs from the linked project. Verify the current cutoff with the issuer.':
    'Multiple county listings share this title and number. Verify each posting and deadline with the issuer.')
  }
 }
}
