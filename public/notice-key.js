import {indianaEvent} from './indiana.js'
// Apply only when an exact identifier, jurisdiction and deadline agree.
export function noticeKey(id,state,due,label){
 const key=String(id||'').toUpperCase().replace(/^(?:IFB|RFP|RFQ|RFB)\s+#?/,'').replace(/[^A-Z0-9]/g,'')
 // A four-digit number alone can refer to unrelated buyers. Require a matching title too.
 if(key.length===4&&/^\d+$/.test(key)&&state&&state!=='US'&&due&&label){
  const title=label.replace(/\s*\(\d{4}\)\s*$/,'').toLowerCase().replace(/[^a-z0-9]/g,'')
  if(title.length>=15)return [state,key,due,title].join('|')
 }
 return state&&state!=='US'&&key.length>=5&&due&&/\d/.test(key)?[state,key,due].join('|'):null
}

// CivicEngage numbers may be reused for several independently closing lots.
// The detail route, unlike a landing page, identifies the individual posting.
export function civicPosting(url){
 return /^https:\/\/[^/?#]+\/bids\.aspx\?bidID=\d+$/i.test(url)?url:''
}
// Bonfire reference numbers can recur across projects. Keep the public
// project route in the identity, and scope changes to that posting.
export const bonfireDetail=url=>/^https:\/\/[a-z0-9-]+\.bonfirehub\.com\/opportunities\/([1-9]\d*)$/.exec(url)?.[1]
// Bonfire references can recur and the reference on a project can be
// corrected. Require both literal values and one tracker match.
export function bonfireRecord(href,id,records){
 if(typeof id!=='string'||!id.trim())return
 const matches=records.filter(p=>p.code===id&&(p.url===href||p.links?.some(l=>l.url===href)))
 if(matches.length===1)return matches[0]
}
// A state tag can distinguish otherwise identical secondary postings.
// Conflicting states are a review signal, never proof of two purchases.
export function bidAuthorStates(rows){
 const tags=new Map()
 for(const {id,buyer,state} of rows){
  const key=JSON.stringify([id,buyer])
  if(!tags.has(key))tags.set(key,new Set())
  tags.get(key).add(state||'US')
 }
 return (id,buyer)=>tags.get(JSON.stringify([id,buyer]))?.size>1
}
// A syndicated link and reference can belong to more than one buyer.
// Resolve only a single matching project on its reviewed calendar day.
export function bidAuthorRecord(item,records){
 if(!item.buyer||!item.due||!item.id?.startsWith('BA-'))return
 const matches=records.filter(p=>p.code===item.id&&p.agency===item.buyer&&
  p.due?.slice(0,10)===item.due&&(p.url===item.href||p.links?.some(l=>l.url===item.href)))
 if(matches.length===1)return matches[0]
}
// A Washington component link can be used again under a new
// solicitation number. Neither field alone transfers a decision.
export const washingtonDetail=url=>/^https:\/\/washco-md\.ionwave\.net\/PublicDetail\.aspx\?bidID=([1-9]\d{0,14})&SourceType=1$/.exec(url)?.[1]
export function washingtonLink(p,href){
 return p.url===href||p.components?.includes(href)||p.links?.some(l=>l.url===href)
}
export function washingtonRecord(href,id,records){
 if(!washingtonDetail(href)||!/^PUR-[1-9]\d{2,5}$/.test(id))return
 const owners=records.filter(p=>p.code===id&&washingtonLink(p,href))
 if(owners.length===1)return owners[0]
}
// The SCBO ad number identifies a posting even when the buyer repeats
// a reference. A county publication can also have a separate primary URL.
export const scAd=url=>/^https:\/\/scbo\.sc\.gov\/printad\?a=([1-9]\d{0,11})$/.exec(url)?.[1]
export const scTime=value=>typeof value==='string'&&/^(?:1[012]|[1-9]):[0-5]\d [AP]M$/.test(value)
export function scClock(feed,checked,now,i){
 const age=now-Date.parse(checked)
 const hours=feed==='sc'?3:/^sc(?:more|[2346789]|11|13)$/.test(feed)?11:0
 return hours&&age>=0&&age<=hours*3600000&&scAd(i.href)&&!i.missingSince&&
  dayValue(i.posted)&&dayValue(i.due)&&i.posted<=i.due&&!statusAlert(i.label)&&
  scTime(i.close)?i.close:''
}
export function postingId(url){
 const ad=scAd(url)
 if(ad)return 'sc-'+ad
 const local=/^https:\/\/www\.(richlandcountyoh|columbiacountyor)\.gov\/bids\/([1-9]\d{0,8})\/$/.exec(url)
 if(local)return local[1]+'-'+local[2]
 const lake=/^https:\/\/c\.lakecountyfl\.gov\/offices\/procurement_services\/(?:rfq_details\.aspx\?rfqnumber=(Q20\d\d-\d{5})|bid_details\.aspx\?bid_number=(\d\d-[A-Z]?\d{3}))$/.exec(url)
 if(lake)return 'lakefl-'+(lake[1]||lake[2])
 const feed=/^https:\/\/www\.cumberlandcountynj\.gov\/bids\/\?FeedID=([1-9]\d{3,7})$/.exec(url)?.[1]
 if(feed)return 'nj-'+feed
 // Washington County issues multiple distinct technical and price
 // postings under one code. Each public detail requires its own review.
 const wash=washingtonDetail(url)
 if(wash)return 'iw-'+wash
 if(civicPosting(url))return url.split('=')[1]
 const id=bonfireDetail(url)
 return id?'bf-'+id:''
}
// A detail link in the Maryland index can be reused for different lots
// or numbered addenda. Keep the subject, but allow an ordinary date
// correction on the same subject to stay a revision.
export function marylandSubject(i){
 if(i.state==='MD'&&i.buyer==='Maryland · verify issuer'&&/^\d{7}$/.test(i.id)&&
    /^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/\d+\.htm$/.test(i.href))
  return JSON.stringify([i.id,subject(i.label)])
}
// Retained dates still identify a reused index path after the old job
// expires. They are never a reason to extend or reopen that job.
export function retainedIndexDate(due,today){
 return dayValue(due)&&Date.parse(today)-Date.parse(due)<=30*86400000
}
// Montgomery open data can reuse one department, number and query
// URL across multiple literal subjects. Dates can change on each.
export const montgomeryUrl='https://data.montgomerycountymd.gov/resource/eeq6-nnwe.json?$select=number,description,issuancedate,closingdate,department,type,status&$where=status%3D%27Active%27&$limit=500'
export const countyListing=({id,href})=>/^\d{7}$/.test(id)&&href===montgomeryUrl+'&number='+id
export function listingIdentity(i){
 if(indianaEvent(i))return JSON.stringify([i.id,i.href])
 const key=[i.event||i.id,i.buyer]
 if(i.href?.startsWith('https://bidauthor.com/bid/'))key.push(i.state||'US')
 if(/ · verify issuer$/.test(i.buyer))key.push(i.href)
 if(postingId(i.href))key.push(i.href)
 const md=marylandSubject(i)
 // Retention and revision tracking operate before exact issuer
 // matching. A surviving spelling cannot retire a different copy.
 if(md)key.push(md,i.label)
 if(countyListing(i))key.push(i.label)
 return JSON.stringify(key)
}

const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'')
// A county department name need not end in a state abbreviation.
// Even a previously linked index URL can be reused outside Maryland.
export function outsideCounty(item,project){
 if(!project||item.state==='MD'||!/ · verify issuer$/.test(item.buyer))return false
 const county=href=>countyListing({id:project.code,href})
 return county(project.url)||!!project.links?.some(link=>county(link.url))
}
// The county query identifies a number, not a department. After a
// different department disappears, its explicit decision stays with it.
// Retain the existing county-wide alias only on a linked county query.
export function countyBuyer(item,project){
 if(!countyListing(item))return true
 const agency=norm(project.agency),buyer=norm(item.buyer)
 if(!buyer||!agency||norm(item.id)!==norm(project.code))return false
 if(agency===buyer||agency===buyer+'md')return true
 return agency==='montgomerycountymd'&&(project.url===item.href||!!project.links?.some(l=>l.url===item.href))
}
export function compatibleBuyer(item,project){
 if(!countyBuyer(item,project))return false
 if(outsideCounty(item,project))return false
 const links=project.links?.map(l=>l.url)||[project.url]
 const {buyer,href,due}=item
 if(href?.startsWith('https://www.fairfaxva.gov/Property-Business/Business-with-the-City/Procurement/Current-Solicitations/'))
  return (project.url===href||links.includes(href))&&norm(item.id)===norm(project.code)
 if(href==='https://www.johnstonnc.gov/finweb/br.cfm'||href==='https://jeffcobids.jccal.org/Search/Login.aspx')return (project.url===href||links.includes(href))&&norm(item.id)===norm(project.code)
 if(href?.startsWith('https://purchasingbids.charlottecountyfl.gov/ContractsCatalogs/DetailsTabs/'))return (project.url===href||links.includes(href))&&norm(item.id)===norm(project.code)
 // Once county history ages out, the query link alone cannot
 // identify an index subject, even when number and due day match.
 // An independently linked index detail remains eligible for review.
 if(marylandSubject(item))return (project.url===href||links.includes(href))&&norm(item.id)===norm(project.code)
 // Never attach a neighboring posting to the tracked lot just by number.
 if(postingId(href)&&!links.includes(href)&&(!scAd(href)||links.some(scAd)))return false
 if(href&&links.includes(href)&&norm(item.event||item.id)===norm(project.code))return true
 if(!buyer||!project.agency)return true
 const agency=norm(project.agency),name=norm(buyer.replace(/ · (?:JAGGAER|Bonfire|IonWave)$/i,''))
 if(!agency||!name)return false
 if(name===agency||agency===name+norm(item.state))return true
 if(item.state&&name.endsWith('countypurchasing')&&agency===name.slice(0,-10)+norm(item.state))return true
 if(/ · verify issuer$/.test(buyer)){
  // A secondary index can only flag a possible match. Preserve known updated
  // deadlines for manual recheck. Do not use it to attach a different state.
  return /\b[A-Z]{2}$/.test(project.agency)&&item.state&&item.state!=='US'?
   project.agency.endsWith(' '+item.state):true
 }
 if(href?.includes('#')&&links.includes(href.split('#')[0])&&norm(href.split('#')[1])===norm(project.code))return true
 if(due!==project.due?.slice(0,10))return false
 // Verified Texas member alias. Do not generalize from the code or day.
 return name==='texasagencye0920'&&agency==='region7esc'&&norm(project.code)==='main2729'
}

// State, number and day locate candidates. They cannot select a buyer or lot.
// Strip the index's trailing reference, but retain lot and cancellation text.
export function supplement(label){
 const m=label?.match(/^(.*\()([^()]{1,50}\d[^()]{0,48}?)\s+addendum\s+([1-9]\d{0,4})\)\s*$/i)
 if(m)return {base:m[1]+m[2]+')',number:Number(m[3])}
}
function subject(label){
 const extra=supplement(label)
 if(extra)return subject(extra.base)+' addendum '+extra.number
 return (label||'').replace(/\s+\((?!(?:lot|round|phase|group|package|district|addendum|revision|amendment)\b)[^()]*\d[^()]*\)\s*$/i,'').toLowerCase()
  .replace(/[^a-z0-9]+/g,' ').replace(/\baccesories\b/g,'accessories').trim()
}
// The index can use one detail for several lots, even on the same
// closing day. Compare explicit lot designations before transferring
// a decision. Keep suffixes and leading zeroes, ignoring only formatting.
function lotNumbers(label){
 const markers=String(label||'').matchAll(/\blot(?:\s+(?:no\.?|number))?[\s#:-]+((?:\d+[a-z]?|[a-z])(?:-[a-z0-9]+)*)\b/gi)
 return [...new Set(Array.from(markers,m=>m[1].toLowerCase()))].sort().join('|')
}
export function indexLots(records,active){
 const routes=new Map()
 const key=i=>JSON.stringify([norm(i.id),i.href])
 function add(i){
  const number=lotNumbers(i.label)
  if(!number||!i.href)return
  const k=key(i)
  if(!routes.has(k))routes.set(k,number)
  else if(routes.get(k)!==number)routes.set(k,null)
 }
 function resolve(i,project){
  const number=lotNumbers(i.label)
  if(!number||!i.due)return {project}
  const linked=p=>i.href&&(p.url===i.href||p.links?.some(l=>l.url===i.href)||p.indexLots?.includes(i.href))
  const sameCode=p=>norm(i.id)&&norm(i.id)===norm(p.code)
  const reviewed=p=>p.due?.slice(0,10)===i.due
  // Never reopen a passed or elapsed decision on a changed day.
  // A live project still needs its existing deadline recheck.
  const result=p=>reviewed(p)||active(p)?{project:p}:{conflict:true}
  // Keep the county-specific history, department and posting checks.
  if(i.href&&!marylandSubject(i)){
   const owners=records.filter(p=>linked(p)&&sameCode(p)&&!outsideCounty(i,p))
   if(owners.length){
    const matching=owners.filter(p=>lotNumbers(p.name)===number)
    const exact=matching.filter(reviewed)
    if(exact.length===1)return {project:exact[0]}
    if(matching.length===1)return result(matching[0])
    // An unnumbered record previously identified by the detail
    // alone stops identifying a lot once the path is shared.
    if(owners.length>1||lotNumbers(owners[0].name)||routes.get(key(i))===null)return {conflict:true}
   }
  }
  if(!project)return {}
  const prior=lotNumbers(project.name)
  if(prior&&prior!==number)return {conflict:true}
  if(reviewed(project)&&(!sameCode(project)||!linked(project)))return {conflict:true}
  return result(project)
 }
 return {add,resolve}
}
export function secondaryKey(i){
 return JSON.stringify([i.state,i.id,i.due,subject(i.label)])
}
const statusPattern=/\b(?:cancel(?:l?ed|lation)|withdrawn|rescinded|postponed|re[- ]?opened|re[- ]?scheduled)\b/i
const trailingStatus=new RegExp(statusPattern.source+'$','i')
export const statusAlert=label=>statusPattern.test(label||'')
// Preserve a literal review cue, never assert the issuer's disposition.
// Only call with a title that passed the board's public text filter.
export function statusExcerpt(title,limit){
 if(title.length<=limit)return title
 // A cut inside a word must not manufacture a standalone status.
 const clip=n=>{
  const part=title.slice(0,n).replace(/[\uD800-\uDBFF]$/,'')
  const partial=/\w/.test(title[n])&&part.match(trailingStatus)
  return partial?part.slice(0,partial.index).trimEnd()+'…':part
 }
 const clipped=clip(limit)
 const cues=new Map()
 let hidden=false
 for(const hit of title.matchAll(new RegExp(statusPattern.source,'ig'))){
  const key=hit[0].toLowerCase().replace(/[- ]/g,'')
  if(cues.has(key))continue
  cues.set(key,hit[0])
  if(hit.index+hit[0].length>clipped.length)hidden=true
 }
 if(!hidden)return clipped
 // At most eight distinct spellings after normalizing re- separators.
 // Keep first-occurrence order so a later change renews the review.
 const suffix='… (title mentions “'+[...cues.values()].join(', ')+'”)'
 return clip(limit-suffix.length).trimEnd().replace(/…$/,'')+suffix
}
const lot=s=>s.match(/\b(?:lot|round|group|district|phase|package|addendum|amendment|revision) (?:no |number )?[a-z0-9]+\b/g)?.join('|')||''
function sameSubject(a,b){
 if(!a||!b||lot(a)!==lot(b))return false
 if(a===b)return true
 // The index may clip a prefix or suffix. Require substantial shared wording.
 if(Math.min(a.length,b.length)>=24&&(a.includes(b)||b.includes(a)))return true
 return (a.length>=40&&b.length>=40)&&(a.includes(b.slice(0,40))||b.includes(a.slice(0,40)))
}
// A direct county card and its state advertisement can both match a
// secondary directory hit. Keep both official links. Hide only the
// exact index duplicate, without joining votes or changing work keys.
function advertisedCounty(rows,copy,label){
 if(!copy||copy.state!=='SC'||copy.buyer!=='South Carolina · verify issuer'||
    !/^FY\d\d-\d{4}$/.test(copy.id)||!dayValue(copy.posted)||!dayValue(copy.due)||copy.posted>copy.due||
    !/^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/[1-9]\d*\.htm$/.test(copy.href))return
 const ad=rows.find(i=>i.feed==='sc'&&i.buyer==='Orangeburg County'&&i.posted===copy.posted&&
  i.initial===false&&i.stale===false&&/^https:\/\/scbo\.sc\.gov\/printad\?a=[1-9]\d*$/.test(i.href))
 const card=rows.find(i=>i.feed==='county45075'&&i.buyer==='Orangeburg County, SC'&&
  (i.initial===true||i.stale===false)&&/^https:\/\/sc-orangeburgcounty\.civicplus\.com\/bids\.aspx\?bidID=[1-9]\d*$/.test(i.href))
 if(!ad||!card||ad.label!==card.label||rows.some(i=>i.omitted!==0||i.state!=='SC'||i.id!==copy.id||i.due!==copy.due))return
 if(label.replaceAll('–','-')===ad.label.replaceAll('–','-')+' ('+copy.id+')')return ad
}
export function issuerIndex(){
 const groups=new Map()
 return {
  add(key,item,bySubject=false){
   if(!key)return
   if(!groups.has(key))groups.set(key,new Map())
   // A single SmartBuy detail can advertise a product and a change
   // on the same day. Preserve both exact subjects when comparing
   // directory mirrors. Keep the usual one-route rule elsewhere.
   const route=[item.buyer,item.href]
   if(bySubject)route.push(subject(item.label))
   groups.get(key).set(JSON.stringify(route),item)
  },
  resolve(key,label,copy){
   const group=groups.get(key)
   if(statusAlert(label))return {conflict:true}
   // LaPAC department 181 explicitly refers this rebid to SWBNO.
   // The state opening and buyer receipt agree for this event only.
   // Keep different issuances, amended titles and tracker keys separate.
   if(!group&&key==='LA|1234602026SWB11REBID|2027-01-21'&&
      label==='Paper Products and Janitorial Supplies (123460-2026-SWB-11Rebid)'&&
      copy?.id==='123460-2026-SWB-11Rebid'&&copy.buyer==='Louisiana · verify issuer'&&
      copy.posted==='2026-12-22'&&!copy.missingSince&&
      copy.href==='https://www.governmentcontracts.us/government-contracts/opportunity-details/25629482383211472.htm'){
    const rows=groups.get('LA|2026SWB11|2027-01-21')
    const target=rows?.size===1&&rows.values().next().value
    if(target?.id==='2026-SWB-11'&&target.label==='Paper Products and Janitorial Supplies'&&
       target.buyer==='Sewerage & Water Board of New Orleans'&&!target.missingSince&&
       target.posted==='2026-12-23'&&target.close==='11:30 AM'&&
       target.href==='https://swbno.org/Bids/Details/2109')return {target}
   }
   if(!group)return {}
   const title=subject(label)
   const candidates=[...group.values()].filter(i=>!statusAlert(i.label))
   const exact=candidates.filter(i=>title&&subject(i.label)===title)
   if(exact.length===1)return {target:exact[0]}
   if(group.size===2&&exact.length===2){
    const ad=advertisedCounty(exact,copy,label)
    if(ad)return {target:ad}
   }
   if(group.size===1&&candidates.length===1){
    const target=candidates[0],other=subject(target.label)
    // Keep a conflicting fiscal year visible alongside the issuer. This
    // secondary observation must never change the issuer's deadline.
    const strip=s=>s.replace(/\s+fy ?20\d\d$/,'')
    if(title!==other&&strip(title).length>=12&&strip(title)===strip(other))return {conflict:true,yearPeer:target}
    if(sameSubject(title,other)&&lotNumbers(label)===lotNumbers(target.label))return {target}
   }
   return {conflict:true}
  }
 }
}

// Collapse a superseded secondary hit only when the explicit update is newer
// and the entire remaining subject, jurisdiction, date and code still agree.
// Keep both directory records for review. Never infer a cancellation.
export function currentIndexRows(items){
 const updated=new Map()
 const key=(i,title)=>JSON.stringify([i.state,i.id,i.due,title])
 for(const i of items){
  const title=subject(i.label)
  if(!i.state||!i.due||!i.posted||!title.endsWith(' updated')||statusAlert(title))continue
  const k=key(i,title.slice(0,-8))
  if(!updated.has(k)||updated.get(k)<i.posted)updated.set(k,i.posted)
 }
 // Only the literal Maryland wording can anchor an issuer date
 // dispute. A later UPDATED headline may be a stale search result
 // or a different URL. Keep the original for county reconciliation.
 return items.filter(i=>marylandSubject(i)||!i.posted||!(updated.get(key(i,subject(i.label)))>i.posted))
}

// A query URL is not a unique event. Distinguish dates only when
// multiple versions actually coexist, so one-to-one edits stay revisions.
export const countyTitle=i=>i.label+' ('+i.id+')'
// A decision tied only to the county number cannot identify one
// subject when the same URL has carried multiple literal descriptions.
// Retained versions count even when their deadline has passed.
export function sharedCountyNumbers(rows){
 const first=new Map(),shared=new Set()
 for(const i of rows){
  if(!countyListing(i))continue
  if(first.has(i.id)&&first.get(i.id)!==i.label)shared.add(i.id)
  first.set(i.id,i.label)
 }
 return shared
}
export function parallelCounty(rows){
 const first=new Map(),multiple=new Set()
 for(const i of rows){
  if(!countyListing(i))continue
  const title=countyTitle(i),version=JSON.stringify([i.buyer,i.due,i.posted])
  if(first.has(title)&&first.get(title)!==version)multiple.add(title)
  first.set(title,version)
 }
 return multiple
}

// An issuer can recycle the entire query and description after a close.
// A shared calendar day is still overlap. Unknown dates cannot separate
// two windows. Only compare literal subjects on the reviewed MD routes.
const dayValue=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
export function afterCountyClose(item,prior){
 const due=typeof prior?.due==='string'?prior.due.slice(0,10):''
 return dayValue(due)&&dayValue(item.posted)&&due<item.posted
}
export function countyHistory(officials,today,index=[]){
 const starts=new Map(),titles=new Set()
 function record(title,row){
  if(dayValue(row.due)&&row.due<today)return
  for(const posted of row.indexPostings||[row.posted]){
   // Even without a close, a verified posting day is a lower bound.
   // Never backdate a later supplement to a department that had closed.
   // Invalid, contradictory and future observations cannot separate them.
   const start=dayValue(posted)&&posted<=today&&
    (row.due==null||row.due===''||dayValue(row.due)&&posted<=row.due)?posted:''
   if(!starts.has(title)||starts.get(title)>start)starts.set(title,start)
  }
 }
 // A repost may appear in the index after every matching department
 // has closed. Compare against that exact title even if the county
 // has no active row left. Same-day and unknown starts still overlap.
 for(const r of officials)if(countyListing(r)){
  titles.add(countyTitle(r))
  record(countyTitle(r),r)
 }
 for(const r of index)if(marylandSubject(r)){
  const title=supplement(r.label)?.base||r.label
  if(titles.has(title))record(title,r)
 }
 return new Set(officials.filter(r=>countyListing(r)&&dayValue(r.due)&&dayValue(r.posted)&&
  r.posted<=r.due&&(!retainedIndexDate(r.due,today)||r.due<starts.get(countyTitle(r)))))
}

// A single edit is a revision. When several posting intervals were
// observed together on one search page, a surviving day cannot retire
// the other dates. Use the same literal keys in both history stores.
export function preserveIndexDates(previous,incoming,today){
 const groups=new Map(),parallel=new Set()
 for(const i of previous){
  if(!marylandSubject(i)||i.due&&!retainedIndexDate(i.due,today))continue
  const id=listingIdentity(i)
  if(!groups.has(id))groups.set(id,{old:new Map(),live:new Map()})
  groups.get(id).old.set(JSON.stringify([i.posted||'',i.due||'']),i)
 }
 if(!groups.size)return ()=>false
 for(const i of incoming)if(marylandSubject(i))
  groups.get(listingIdentity(i))?.live.set(JSON.stringify([i.posted||'',i.due||'']),i)
 for(const [id,{old,live}] of groups){
  if(old.size<2)continue
  // A single correction to an earlier posting on the same deadline
  // still covers the previous interval. Never discard a prior absence,
  // a shortened overlap or multiple simultaneous substitutions.
  if(old.size===live.size){
   const changed=[...old.keys()].filter(k=>!live.has(k))
   if(changed.length===1){
    const a=old.get(changed[0]),b=live.get([...live.keys()].find(k=>!old.has(k)))
    if(!a.missingSince&&a.due===b.due&&dayValue(a.due)&&dayValue(a.posted)&&
       dayValue(b.posted)&&b.posted<a.posted&&a.posted<=a.due)continue
   }
  }
  parallel.add(id)
 }
 return i=>parallel.size>0&&!!marylandSubject(i)&&parallel.has(listingIdentity(i))
}

// Compare prior versions only within the same purchase. Old retained
// disputes must not turn the next ordinary correction into a withdrawal.
export function preserveCounty(previous,incoming,today){
 const history=countyHistory([...previous,...incoming],today)
 const active=parallelCounty(previous.filter(i=>!history.has(i)))
 return i=>history.has(i)||active.has(countyTitle(i))
}

// A secondary date is never authoritative. If a tracked issuer query or
// one of its exact index copies has a conflicting date, keep the separate
// observations visible. A previous department may own the linked pass.
export function linkedCountyConflicts(officials,copies,projects,today,parallel=new Set(),unverified=new Map()){
 const grouped=new Map(),conflicts=new Map()
 // Combined copies can have a newer display date than their first
 // observed posting. Use only actual valid days from this exact copy.
 const overlaps=(row,end)=>(row.indexPostings||[row.posted]).some(d=>
  dayValue(d)&&d<=today&&d<=row.due&&d<=end)
 // A missing issue or close day cannot prove agreement. Keep an
 // exact linked alias on hold without treating an incomplete observation
 // as a witness for other projects. Known disjoint intervals stay apart.
 const retained=row=>!row.due||retainedIndexDate(row.due,today)
 const starts=row=>row.indexPostings||[row.posted]
 // The newest dated copy is only a display choice. A second,
 // undated sighting on another page still needs its own evidence.
 // A future issue or a posting after its own close cannot establish
 // disjoint periods, even if both strings represent calendar dates.
 const validStart=(d,row)=>dayValue(d)&&d<=today&&(!row.due||d<=row.due)
 const incomplete=row=>!row.due||!starts(row).length||starts(row).some(d=>!validStart(d,row))
 const later=(row,end)=>dayValue(end)&&starts(row).length&&starts(row).every(d=>validStart(d,row)&&d>end)
 for(const row of copies){
  if(!marylandSubject(row)||!retained(row))continue
  const title=supplement(row.label)?.base||row.label
  if(!grouped.has(title))grouped.set(title,[])
  grouped.get(title).push(row)
 }
 for(const issuer of officials){
  if(!countyListing(issuer)||!retained(issuer))continue
  const title=countyTitle(issuer)
  const links=new Set(),uncertain=new Map()
  let disputed=parallel.has(title)
  for(const row of grouped.get(title)||[]){
   if(row.id!==issuer.id||issuer.due&&issuer.due<today&&row.due&&row.due<today)continue
   if(incomplete(issuer)||incomplete(row)){
    if(!later(row,issuer.due)&&!later(issuer,row.due)){
     if(!uncertain.has(row.href))uncertain.set(row.href,[])
     uncertain.get(row.href).push(row)
    }
   }
   // A mixed set can also contain a genuine dated witness. Preserve
   // that conflict for projects linked directly to the issuer.
   if(overlaps(row,issuer.due)&&overlaps(issuer,row.due)){
    links.add(row.href)
    if(row.due!==issuer.due)disputed=true
   }
  }
  if(!links.size&&!uncertain.size)continue
  for(const p of projects){
   if(p.code!==issuer.id||later(issuer,p.due?.slice(0,10)))continue
   const linked=set=>set.has(p.url)||p.links?.some(l=>set.has(l.url))
   if(linked(uncertain)){
    // An elapsed fragment may have no live job. Bind that fragment
    // separately so a correction still renews the exact review.
    if(!unverified.has(title))unverified.set(title,new Set())
    const facts=r=>[r.href,r.buyer,r.label,r.posted,r.due,r.missingSince,
     ...(r.indexPostings?[[...r.indexPostings].sort()]:[])]
    for(const url of new Set([p.url,...(p.links||[]).map(l=>l.url)])){
     for(const row of uncertain.get(url)||[])
      unverified.get(title).add(JSON.stringify([facts(issuer),facts(row)]))
    }
   }else{
    const detail=linked(links)
    if(!links.size||!detail&&p.url!==issuer.href&&!p.links?.some(l=>l.url===issuer.href))continue
    // Both listings can change before the same refresh.
    if(!disputed&&(!detail||p.due?.slice(0,10)===issuer.due))continue
   }
   if(!conflicts.has(title))conflicts.set(title,new Set())
   conflicts.get(title).add(p.id)
  }
 }
 return conflicts
}

// The park district has no bid number on its board. A recycled news
// slug cannot inherit a decision from an older post or a different buyer.
export function parkRecord({href,id,buyer,posted,label},records){
 const matches=records.filter(p=>p.url===href||p.links?.some(x=>x.url===href))
 if(matches.length!==1||matches[0].agency!==buyer||buyer!=='Naperville Park District')return
 const project=matches[0]
 if(project.code===id)return project
 // Existing title-only reference, bound to this single publication.
 if(project.code==='2027 title'&&project.due?.startsWith('2027-01-05T')&&
    href==='https://napervilleparks.org/news/TShirtBid2027'&&posted==='2026-12-08'&&
    id==='NPD TShirtBid2027 2026-12-08'&&label==='T-Shirt Bid 2027')return project
}

// Alaska also posts notices led by the fiscal solicitation number alone.
// A tracker match needs both the literal code and the exact public notice.
// A secondary index date can prompt verification but cannot change a due date.
const alaskaRoot='https://aws.state.ak.us/OnlinePublicNotices/Notices/View.aspx?id='
export function alaskaNumber(title){
 return /^(20\d\d-\d{4}-\d{4}) [A-Za-z]/.exec(title)?.[1]
}
function alaskaLinks(p){
 return new Set([p.url,...(p.links||[]).map(x=>x.url)].filter(h=>h?.startsWith(alaskaRoot)&&/^\d{5,9}$/.test(h.slice(alaskaRoot.length))))
}
export function alaskaRecord(i,records){
 const code=alaskaNumber(i.label)
 if(!code||i.buyer!=='Alaska Online Public Notices'||!/^AK-\d{5,9}$/.test(i.id)||i.href!==alaskaRoot+i.id.slice(3))return
 const matches=records.filter(p=>alaskaLinks(p).has(i.href))
 if(matches.length===1&&matches[0].code===code)return matches[0]
}
export function alaskaDateConflict(i,records){
 if(i.state!=='AK'||i.buyer!=='Alaska · verify issuer'||!i.due||i.missingSince||
    !/^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/\d+\.htm$/.test(i.href))return
 const code=alaskaNumber(i.label)
 if(!code)return
 const matches=records.filter(p=>p.code===code&&alaskaLinks(p).size===1)
 const p=matches[0],date=p?.due?.slice(0,10)
 if(matches.length===1&&/^20\d\d-\d\d-\d\d$/.test(date)&&date!==i.due&&
    p.name&&i.label.slice(code.length+1).toLowerCase()===p.name.toLowerCase())return date
}

// Drupal's numeric route is a posting reference, never an EV number.
export function bostonDetail(id,href){
 const slug=/^EV\d{8}$/.test(id)?id.toLowerCase():/^Boston posting (\d{6,10})$/.exec(id)?.[1]
 return !!slug&&href==='https://www.boston.gov/bid-listings/'+slug
}
// The city revision already records both stamps. Project just the second
// into the register without revising a previously screened event.
export function bostonDue(item){
 if(item.buyer!=='City of Boston'||!bostonDetail(item.id,item.href))return ''
 const m=/^(?:1[012]|[1-9]):[0-5]\d[ap]m ((?:1[012]|[1-9]):[0-5]\d)([ap]m)$/.exec(item.rev)
 return m?m[1]+' '+m[2].toUpperCase():''
}
