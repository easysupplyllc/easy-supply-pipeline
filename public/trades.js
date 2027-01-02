import {njCards} from './nj.js'
import {reporter,reporterCopies,reporterTime} from './ny-reporter.js'
import {iowaCards,iowaTime,impacs,recentIowa} from './iowa.js'
import {websCard} from './webs.js'
import {indianaClock} from './indiana.js'
import {mataRecord} from './memphis.js'
import {bostonDetail,scClock,alaskaNumber,alaskaRecord,alaskaDateConflict,parkRecord} from './notice-key.js'
import {washingtonDetail,washingtonLink,washingtonRecord,bonfireDetail,bonfireRecord,bidAuthorRecord,bidAuthorStates,statusAlert,linkedCountyConflicts,countyBuyer,outsideCounty,sharedCountyNumbers,countyHistory,parallelCounty,countyTitle,afterCountyClose,countyListing,marylandSubject,retainedIndexDate,noticeKey,compatibleBuyer,issuerIndex,secondaryKey,indexLots,supplement} from './notice-key.js'
import {esbdTime,esbdPosting,esbdKey,esbdDisputes,esbdRecord,esbdHold,esbdDetail,esbdLink,esbdProject} from './esbd-dates.js'
const groups=[
 ['Painting',/\b(?:paint(?:ers?|ing|s)?|repaint\w*|sandblast\w*|protective coatings?|wall ?covering\w*|striping)\b/i],
 ['Alarms & security',/\b(?:alarm\w*|intrusion|burglar\w*|fire detection|security systems?|access control|surveillance|cctv|smoke detectors?|card readers?|security cameras?|video monitoring|intercoms?)\b/i],
 ['Electrical',/\b(?:electri\w*|wiring|lighting|generator\w*|transformers?|solar|switchgear|substation\w*)\b/i],
 ['HVAC & plumbing',/\b(?:hvac|air conditioning|heating|refrigerat\w*|ventilation|boiler\w*|chillers?|plumb\w*|piping|water heaters?|sprinklers?)\b/i],
 ['Roofing',/\b(?:roof\w*|reroof\w*|gutters?|waterproofing)\b/i],
 ['Grounds & landscaping',/\b(?:landscap\w*|mowing|turf|trees?|irrigation|grounds|snow removal|arborist\w*)\b/i],
 ['Cleaning & waste',/\b(?:cleaning|janitorial|custodial|waste|trash|refuse|recycling|sanitation|dumpsters?|debris|laundry|pest control)\b/i],
 ['Apparel & textiles',/\b(?:shirts?|uniforms?|apparel|clothing|garments?|mattresses|bedding|blankets?|linen\w*|work boots|towels?|gloves?)\b/i],
 ['Promotional & print',/\b(?:print\w*|promotional|branded|totes?|decals?|(?:envelope|bumper|custom|vinyl|promotional|die[ -]cut|logo|adhesive|printed) stickers?(?! (?:machines?|printers?|applicators?|remov(?:er|al)|dispensers?))|signage|banners?|signs|imprinted|key[ -]?(?:tags?|chains?|rings?|fobs?)|embroidery|giveaways?|awards?|lanyards?)\b/i],
 ['Supplies & equipment',/\b(?:supplies|supply|equipment|furniture|furnishings|tools|consumables|materials?|kits?|bags?|disposables?|personal care|trays?|cutlery)\b/i],
 ['Roads & utilities',/\b(?:roads?|streets?|bridges?|asphalt|concrete|pav\w*|sidewalks?|traffic|storm\w*|wastewater|sewer|water main|drainage|utilities|pipeline\w*)\b/i],
 ['Building & construction',/\b(?:construction|buildings?|repairs?|demolition|renovat\w*|remodel\w*|improvements?|floors?|flooring|doors?|windows?|carpentr\w*|masonry|fenc\w*|drywall|facilities)\b/i],
 ['IT & communications',/\b(?:software|digital|network\w*|telecom\w*|comput\w*|information technology|broadband|fiber|radio\w*|website\w*|cloud|wireless|cybersecurity)\b/i],
 ['Fleet & transport',/\b(?:vehicles?|trucks?|automotive|buses|transport\w*|cars?|tractors?|fuel|tires?|fleet|transit)\b/i],
 ['Professional services',/\b(?:consult\w*|design|architect\w*|engineering|audit\w*|professional|legal|accounting|insurance|planning|management|staffing|survey\w*)\b/i],
 ['Health & community',/\b(?:health\w*|hospital|medical|nursing|housing|social services|care|education|outreach|shelter)\b/i],
 ['Food service',/\b(?:food|catering|cafeteria|kitchen|meals?|concession\w*|bakery|dairy|produce)\b/i]
]
export function trades(title){
 const found=groups.filter(([tag,re])=>{
  if(tag==='Alarms & security'&&/\b(medical surveillance|sewer|line cleaning|wildland fire|cctv equipment storage)\b/i.test(title)&&!/(alarm|intrusion|burglar)/i.test(title))return false
  if(tag==='Painting'&&/\b(?:striping trucks?|traffic paint|line paint|paint and paint supplies|paint-road)\b/i.test(title)&&!/\b(?:painting|repainting|application)\b/i.test(title))return false
  return re.test(title)
 }).map(([label])=>label)
 if(/\b(?:paint|paints)\b/i.test(title)&&!found.includes('Painting')&&!found.includes('Supplies & equipment')&&!found.includes('Fleet & transport'))found.push('Supplies & equipment')
 return found.length?found:['Other']
}
export function fitScore(item,day){
 const text=item.label||''
 const days=(Date.parse(item.due)-Date.parse(day))/86400000
 let score=50
 if(/\b(?:draw[ -]?string|plastic bags?|poly ?liners?|can liners?|trash bags?|laundry bags?|paper towels?|disposable cutlery)\b/i.test(text))score+=24
 if(/\b(?:\d{5,}|\d{2,3},\d{3}|\d+(?:\.\d+)? million) (?:plastic |drawstring |plastic drawstring )?(?:bags|pieces|units|cases|each|ea|pairs)\b/i.test(text))score+=10
 if(/\b(?:mandatory site|bid bond|domestic only|in-house production|on-site fitting|installation required)\b/i.test(text))score-=28
 if(item.groups?.some(g=>/Promotional|outreach|insignia/.test(g)))score+=28
 if(item.groups?.some(g=>/Apparel|Institutional|Packaging|Foodservice|Personal care/.test(g)))score+=15
 if(/\b(annual|term contract|bulk|recurring|as needed|statewide)\b/i.test(text))score+=8
 if(/\b(install\w*|maintenance|repairs?|rental|services?|construction|firefight\w*|consulting|used|tailoring)\b/i.test(text))score-=30
 if(!Number.isFinite(days)||days>548||days<4)score-=35
 else if(days>=12)score+=10
 return Math.max(0,Math.min(100,score))
}
const regions={Eastern:'America/New_York',Central:'America/Chicago',Mountain:'America/Denver',Pacific:'America/Los_Angeles'}
const zones={AK:'America/Anchorage',AZ:'America/Phoenix',HI:'Pacific/Honolulu'}
for(const [zone,states] of Object.entries({Eastern:'CT DE FL GA IN KY MA MD ME MI NC NH NJ NY OH PA RI SC VA VT WV',Central:'AL AR IA IL KS LA MN MO MS ND NE OK SD TN TX WI',Mountain:'CO ID MT NM UT WY',Pacific:'CA NV OR WA'}))
 for(const st of states.split(' '))zones[st]=regions[zone]
const code=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'')
function phase(due,removed,local,clock){
 if(removed)return 'Removed'
 const date=due?.slice(0,10)
 if(!date||!Number.isFinite(Date.parse(date))||Date.parse(date)-Date.parse(local.slice(0,10))>548*86400000)return 'Verify date'
 if(date<local.slice(0,10))return 'Expired'
 if(date>local.slice(0,10))return 'Open'
 const m=clock?.match(/^(\d{1,2}):(\d\d)\s*([AP])M$/i)
 const time=m?String(Number(m[1])%12+(/p/i.test(m[3])?12:0)).padStart(2,'0')+':'+m[2]:due.slice(11,16)
 return time&&time<=local.slice(11,16)?'Expired':'Due today'
}
// Purchasing and HuskyBuy publish different release dates for one UConn
// event. Only collapse exact subject, number and closing day on these two
// routes. The independent registers remain intact for audit and recovery.
export function uconnPair(dept,portal){
 return dept?.href==='https://purchasing.procurement.uconn.edu/home-2/bid-opportunities-2020/'&&
  portal?.href==='https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=UConnFullSuite'&&
  dept.buyer==='University of Connecticut'&&portal.buyer===dept.buyer+' · JAGGAER'&&
  /^[A-Z]{2,4}-?\d{6}(?:-[A-Z]{2,4})?$/.test(dept.id)&&portal.id===dept.id&&
  dept.label&&portal.label===dept.label&&!statusAlert(dept.label)&&
  /^20\d\d-\d\d-\d\d$/.test(dept.due)&&portal.due===dept.due&&
  !dept.missingSince&&!portal.missingSince
}
const campusBoards=new Set(['uwprojects','boise','uconn','msstate','iu','wright','truman','occmi','usao','ums','lssu','usm','kentstate','harper','hsu','ualr','msumi','minnstate','kean','cwi','waubonsee','wlu','uofl','tntech','uncsystem','marshall','jsual'])
function huskyRows(blocks){
 const board=blocks.find(b=>b.key==='jgUConnFullSuite')
 const result=new Map()
 if(board?.state==='CT'&&board.stale===false&&board.initial===false&&!board.omitted&&!board.historyGap){
  for(const [id,label,buyer,due,href,fit,gone,,,state='CT'] of board.rows)
   if(!gone&&state==='CT')result.set(id,result.has(id)?null:{id,label,buyer,due,href,fit})
 }
 return result
}
// A regional listing has its own reference, not the city event number.
// Only collapse a unique title/day pair from the same buyer. Preserve
// ambiguous siblings, retained history and both sides of a tracked event.
export function beachDetail(id,href){
 if(!/^(?:ITB|RFQ|RFP) 20\d\d-\d{3}-[A-Z]{2}$/.test(id))return false
 const path=/^https:\/\/events\.miamibeachfl\.gov\/event\/(?:bid-opening-(?:invitation-to-bid-)?|proposal-due-date-|responses-due-for-)((?:itb|rfq|rfp)-20\d\d-\d{3}-[a-z]{2})(?:-[a-z0-9]+)*\/$/.exec(href)
 return path?.[1]===id.toLowerCase().replace(' ','-')
}
const cities={
 epri:['RI','city of east providence',(id,url)=>/^EP\d\d\/\d\d-\d{2,3}R?$/.test(id)&&
  /^https:\/\/eastprovidenceri\.gov\/rfp\/20\d\d\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(url),'city-of-east-providence-ri'],
 miamibeach:['FL','city of miami beach',beachDetail,'city-of-miami-beach-fl'],
 boston:['MA','city of boston',bostonDetail,'city-of-boston-ma'],
 county24510:['MD','city of baltimore',(id,url)=>/^RFQ-\d{6}$/.test(id)&&url==='https://cityservices.baltimorecity.gov/suppliers/bid-details/'+id,'city-of-baltimore-md'],
 worcesterma:['MA','city of worcester',(id,url)=>/^(?:[A-Z]{1,4}-)?\d{4,6}-[A-Z]\d$/.test(id)&&url==='https://www.worcesterma.gov/finance/purchasing-bids/bids/'+id.toLowerCase(),'city-of-worcester-ma']
}
// A screened-out city notice still owns its exact regional mirror. A
// different deadline, another owner or a separately tracked copy stays
// visible. The index cannot supply an issuer ID or inherit a decision.
function bostonConflict(item,copy,records,tracked){
 const slug=item.label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
 const owns=(p,url)=>p.url===url||p.links?.some(x=>x.url===url)
 const owners=records.filter(p=>p.code===item.id||owns(p,item.href)||p.code===copy.id||owns(p,copy.href))
 const p=owners[0]
 if(!owners.length)return tracked(item)
 return !(slug&&copy.href==='https://bidauthor.com/bid/city-of-boston-ma-'+slug+'-'+copy.id.slice(3)&&
  owners.length===1&&p.parked===true&&p.stage==='Screened out'&&p.agency==='City of Boston'&&
  p.code===item.id&&p.due===item.due&&(p.url||p.links?.[0]?.url)===item.href&&!owns(p,copy.href))
}
export function cityMirrors(city,index,tracked,source,records=[]){
 const [state,buyer,detail,slug]=cities[source]
 const route=new RegExp('^https://bidauthor\\.com/bid/'+slug+'-[a-z0-9_-]+$')
 const hidden=new Set()
 function group(items){
  const result=new Map()
  for(const i of items){
   if(i.state!==state||i.buyer?.toLowerCase()!==buyer||!i.label||!/^20\d\d-\d\d-\d\d$/.test(i.due))continue
   const key=JSON.stringify([i.label.toLowerCase().replace(/[- ]+/g,' '),i.due])
   result.set(key,result.has(key)?null:i)
  }
  return result
 }
 const targets=group(city)
 for(const [key,copy] of group(index)){
  const item=targets.get(key)
  if(!item||!copy||item.missingSince||copy.missingSince||statusAlert(item.label)||
     !detail(item.id,item.href)||
     !/^BA-[a-f0-9]{12}$/.test(copy.id)||!route.test(copy.href)||
     !copy.href.endsWith('-'+copy.id.slice(3))||tracked(copy))continue
  if(source==='boston'?bostonConflict(item,copy,records,tracked):tracked(item))continue
  // East Providence also has non-product copies. Require identical
  // titles, both product flags and the exact city slug in the index.
  if(source==='epri'){
   if(!!item.fit!==!!copy.fit||item.label!==copy.label||
      copy.href!=='https://bidauthor.com/bid/'+slug+'-'+item.href.split('/').at(-1)+'-'+copy.id.slice(3))continue
  }else if(!item.fit||source!=='boston'&&!copy.fit)continue
  hidden.add(copy.row)
 }
 return hidden
}
// The regional index abbreviates the distributor title and supplies
// no issuer reference. Require the observed title pair and URL schema,
// a unique live date on both sides and no missing history.
export function sparcMirrors(issuer,index,tracked,records=[]){
 const hidden=new Set()
 const related=i=>i.state==='MI'&&i.buyer==='Wayne RESA'&&/\bSPARC\b/i.test(i.label)&&/\bNonfood Supplies\b/i.test(i.label)
 const targets=issuer.filter(related),copies=index.filter(related)
 if(targets.length!==1||copies.length!==1)return hidden
 const a=targets[0],b=copies[0]
 if(a.missingSince||b.missingSince||!a.fit||!b.fit||a.due!==b.due||!/^20\d\d-\d\d-\d\d$/.test(a.due)||
    !Number.isFinite(Date.parse(a.due))||!new Date(a.due).toISOString().startsWith(a.due)||
    a.label!=='Food and Nonfood Supplies Distribution, Storage and Management of Commodity, Commercial Purchasing on behalf of the SPARC Consortium'||
    b.label!=='SPARC - Food and Nonfood Supplies, Distribution, etc.'||
    !/^WRESA-\d{1,4}-20\d\d-20\d\d-(?:0[1-9]|1[012])$/.test(a.id)||!/^BA-[a-f0-9]{12}$/.test(b.id)||
    a.href!=='https://www.resa.net/administrative-support/purchasing/request-for-proposal/'||
    b.href!=='https://bidauthor.com/bid/wayne-resa-mi-sparc-food-and-nonfood-supplies-distribution-etc-'+b.id.slice(3)||
    tracked(b))return hidden
 // A parked distributor notice still owns its exact issuer card. Retire
 // only the redundant index hit, never the official row or its changes.
 const owns=(p,url)=>p.url===url||p.links?.some(x=>x.url===url)
 const owners=records.filter(p=>p.code===a.id||p.code===b.id||owns(p,a.href)||owns(p,b.href))
 if(owners.length||tracked(a)){
  const p=owners[0]
  if(owners.length!==1||p.parked!==true||p.stage!=='Screened out'||p.code!==a.id||
     p.agency!=='Wayne RESA / SPARC Consortium'||p.due!==a.due||
     p.name!=='Food and nonfood supplies distribution, storage and management'||
     (p.url||p.links?.[0]?.url)!==a.href||owns(p,b.href))return hidden
 }
 hidden.add(b.row)
 return hidden
}
// The MD deadline index drops "Public" and the IFB number. Only
// suppress an unowned copy corroborated by a single active project,
// its precise district receipt time and its original detail route.
// Never transfer a review, deadline, or project ID to the index.
export function districtMirrors(issuer,index,tracked,records){
 const hidden=new Set()
 const owns=(p,url)=>p.url===url||p.links?.some(x=>x.url===url)
 for(const copy of index){
  if(copy.state!=='MD'||copy.buyer!=='Montgomery County Schools'||!copy.fit||copy.missingSince||
     !/^BA-[a-f0-9]{12}$/.test(copy.id)||!copy.label||statusAlert(copy.label)||tracked(copy))continue
  const slug=copy.label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
  if(!slug||copy.href!=='https://bidauthor.com/bid/montgomery-county-schools-md-'+slug+'-'+copy.id.slice(3))continue
  const related=i=>i.label?.toLowerCase()===copy.label.toLowerCase()
  const matches=issuer.filter(related),a=matches[0]
  if(matches.length!==1||index.filter(related).length!==1||!a.fit||a.missingSince||
     a.state!=='MD'||a.buyer!=='Montgomery County Public Schools'||a.label!==copy.label||
     !/^\d{4}\.\d+$/.test(a.id)||!/^https:\/\/procurement\.montgomeryschoolsmd\.org\/Home\/Bid_Record\/[1-9]\d*$/.test(a.href)||
     a.due!==copy.due||!/^20\d\d-\d\d-\d\d$/.test(a.due)||!Number.isFinite(Date.parse(a.due))||
     !new Date(a.due).toISOString().startsWith(a.due)||issuer.some(i=>i!==a&&(i.href===a.href||i.id===a.id)))continue
  const clock=/^(0[1-9]|1[012]):([0-5]\d) (AM|PM)$/.exec(a.close)
  if(!clock)continue
  const hour=+clock[1]%12+(clock[3]==='PM'?12:0)
  const owners=records.filter(p=>owns(p,a.href)||owns(p,copy.href)||p.code===copy.id||p.code===a.id||p.code==='IFB '+a.id)
  const p=owners[0]
  if(owners.length!==1||p.stage!=='Active review'||p.parked||p.name!==a.label||
     p.agency!==a.buyer+', MD'||p.code!=='IFB '+a.id||(p.url||p.links?.[0]?.url)!==a.href||owns(p,copy.href)||
     p.due!==a.due+'T'+String(hour).padStart(2,'0')+':'+clock[2])continue
  hidden.add(copy.row)
 }
 return hidden
}
function cityCopies(blocks,tracked,records){
 const rows=(key,state)=>{
  const b=blocks.find(b=>b.key===key)
  if(b?.state!==state||b.stale!==false||b.initial!==false||b.omitted||b.historyGap)return []
  return b.rows.map(row=>{
   const [id,label,buyer,due,href,fit,missingSince,,close,state=b.state]=row
   return {id,label,buyer,due,href,fit,missingSince,close,state,row}
  })
 }
 return new Set([...sparcMirrors(rows('wresa','MI'),rows('deadlineMI','MI'),tracked,records),
  ...cityMirrors(rows('epri','RI'),rows('deadlineRI','RI'),tracked,'epri'),
  ...districtMirrors(rows('mdmcps','MD'),rows('deadlineMD','MD'),tracked,records),
  ...cityMirrors(rows('county24510','MD'),rows('deadlineMD','MD'),tracked,'county24510'),
  ...cityMirrors(rows('worcesterma','MA'),rows('deadlineMA','MA'),tracked,'worcesterma'),
  ...cityMirrors(rows('boston','MA'),rows('deadlineMA','MA'),tracked,'boston',records),
  ...cityMirrors(rows('miamibeach','FL'),rows('deadlineFL','FL'),tracked,'miamibeach')])
}
// Vermont's preview confirms a wall time without publishing a zone.
// Keep it on its exact route and out of same-day expiration.
export function vermontReceipt(id,href,clock){
 const number=/^VT-([1-9]\d*)$/.exec(id)?.[1]
 return number&&href==='https://www.vermontbusinessregistry.com/BidPreview.aspx?BidID='+number&&
  typeof clock==='string'&&/^(1[0-2]|0?[1-9]):[0-5]\d(?::[0-5]\d)? [AP]M$/.test(clock)?clock:''
}
export function paReceipt(clock){
 return /^Due ((?:0?[1-9]|1[012]):[0-5]\d(?::[0-5]\d)? [AP]M)$/.exec(clock)?.[1]||''
}

// Retain date warnings through a full scheduled search interval plus
// the same three-hour grace used by the directory. Never extend
// evidence for a buyer or an index with an unknown cadence.
export function comparisonAge(b){
 const slow=b.platform==='GovernmentContracts.us'&&/^gc[1-9]\d*$/.test(b.key)&&b.indexPeriodHours===16
 return (slow?19:11)*3600000
}

// A tracked Bonfire project can absorb the newer index entry while an
// earlier copy still looks open. Keep that copy and its literal day.
// Only flag a conflict on independent current index links. Neither the
// tracker nor a retained tenant row confirms the actual deadline.
function earlierIndexDays(blocks,byCode,now,valid,today){
 const groups=new Map(),verify=new WeakSet()
 for(const b of blocks){
  if(b.platform!=='GovernmentContracts.us'||b.initial!==false||b.stale!==false||b.omitted!==0||b.historyGap)continue
  const age=now-Date.parse(b.checked)
  if(!(age>=0&&age<=comparisonAge(b)))continue
  for(const row of b.rows){
   const [id,label,buyer,due,href,fit,gone,posted,,state=b.state]=row
   const p=byCode.get(code(id))
   if(!p||p.code!==id||!bonfireDetail(p.url)||!p.name||fit!==1||gone||!valid(due)||due<today||
      !valid(posted)||posted>today||posted>due||!valid(p.due?.slice(0,10))||!/^([A-Z]{2})$/.test(state)||state==='US'||
      !/^.+ · verify issuer$/.test(buyer)||!/^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/[1-9]\d*\.htm$/.test(href)||
      !label?.endsWith(' ('+id+')')||label.slice(0,-id.length-3).toLowerCase()!==p.name.toLowerCase()||statusAlert(label))continue
   const key=JSON.stringify([id,label,buyer,state])
   if(!groups.has(key))groups.set(key,{day:p.due.slice(0,10),rows:[]})
   groups.get(key).rows.push(row)
  }
 }
 for(const {day,rows} of groups.values()){
  const later=rows.filter(r=>r[3]===day)
  if(later.length!==1)continue
  for(const row of rows)if(row[3]<day&&row[4]!==later[0][4]&&row[7]<later[0][7])verify.add(row)
 }
 return verify
}
export function prepare(data,now=new Date()){
 const local=new Map(),rows=new Map(),linked=new Set()
 const wall=(state,zone=zones[state]||regions.Eastern)=>{
  if(!local.has(zone))local.set(zone,now.toLocaleString('sv-SE',{timeZone:zone}))
  return local.get(zone)
 }
 const agedOut=date=>date&&Date.parse(date)<now.getTime()-31*86400000
 const byURL=new Map(),byCode=new Map(),byNotice=new Map()
 // Some board links are shared or reassigned after a listing ages out.
 // The URL alone cannot carry a previous pass to the next notice.
 const notice=(url,id)=>JSON.stringify([url,code(id)])
 for(const p of data.tracker){
  const key=code(p.code)
  if(key.length>=5)byCode.set(key,byCode.has(key)?null:p)
  if(p.url){
   byURL.set(p.url,byURL.has(p.url)?null:p)
   const k=notice(p.url,p.code)
   byNotice.set(k,byNotice.has(k)?null:p)
  }
 }
 const status=(p,match)=>p?.choice==='pass'?'Passed':p?.stage==='No bid'?'No bid':p?.stage==='Screened out'?'Screened out':p?'Tracked':match?'Import match':'Other trade'
 const currentOrders=new WeakMap(),timedOrders=new WeakSet()
 const reviewedDays=new Map(data.tracker.filter(p=>typeof p.due==='string').map(p=>[p.id,p.due.slice(0,10)]))
 // A numbered removal can lack a detail URL. Keep the issuer's
 // provenance out of the public card and independent of the link.
 const stateRows=new WeakMap()
 const staleScreen=2,elapsedScreen=3
 // Compare only rows already assigned to the same decision. Its
 // reviewed issuer day wins first, then that day on a local board.
 // Neither a changed link nor a later crawl can transfer the pass.
 function historyRank(r){
  if(!r.project||!valid(r.due)||reviewedDays.get(r.project)!==r.due)return 0
  if(stateRows.has(r)||esbdLink(r.url))return 2
  return r.state==='TX'&&texasDecisions.has(r.project)?1:0
 }
 const historyKey=x=>JSON.stringify([stateRows.has(x),esbdLink(x.url),
  x.removed,x.due,x.url,x.buyer,x.label,x.source,x.posted,x.status,x.id,x.platform,x.stale,x.state])
 function preferHistory(a,b){
  const rank=historyRank(a)-historyRank(b)
  if(rank)return rank>0
  // Rechecking an already withdrawn page is not a new withdrawal.
  // Use one ordering for local and state rows, even on a three-way tie.
  const day=r=>valid(r.removed)?r.removed:''
  if(day(a)!==day(b))return day(a)>day(b)
  if(a.checked!==b.checked)return a.checked>b.checked
  return historyKey(a)>=historyKey(b)
 }
 // Resolve simultaneous notices consistently even if the directory
 // streams the pages in reverse. Prefer an actual link over a blank.
 // A disputed card can mask both the original day and which page
 // was stale. Rank the source observation before comparing routes.
 const orderKey=r=>JSON.stringify([stateRows.get(r)??3,
  esbdLink(r.url)?0:!r.url?2:esbdDetail(r.url)?3:1,
  // Only break ties between comparable routes. Never take a time
  // from another page, or treat the reported clock as a cutoff.
  timedOrders.has(r)?0:1,r.url,r.buyer,
  ...(stateRows.get(r)===0&&!r.project&&!r.texasReview&&!r.removed&&esbdLink(r.url)?
   [statusAlert(r.label)?0:1,esbdPosting(r.posted,r.due,r.checked),r.label,r.esbdTime?0:1]:[r.label]),
  r.source,r.posted,r.id,r.platform,r.status,r.phase])
 // A recrawl may return two equivalent paths in either order. This
 // only selects a whole display row *after* matching. Do not change
 // identity, merge supplements, or outrank another configured source.
 const indexPages=new WeakMap()
 const indexTitle=r=>r.id&&r.label.startsWith(r.id+' ')?r.label.slice(r.id.length+1):r.label
 function comparableCopies(a,b){
  return a.id===b.id&&a.buyer===b.buyer&&a.state===b.state&&a.status===b.status&&
   a.phase===b.phase&&valid(a.due)&&valid(a.posted)&&valid(b.posted)&&
   !supplement(a.label)&&!supplement(b.label)&&indexTitle(a)===indexTitle(b)
 }
 function preferCopy(a,b){
  const linked=r=>r.project&&byURL.get(r.url)?.id===r.project
  if(linked(a)!==linked(b))return linked(a)
  if(a.posted!==b.posted)return a.posted>b.posted
  if(a.label.length!==b.label.length)return a.label.length<b.label.length
  return a.url<=b.url
 }
 const put=(k,r,rank=0,observation,clock,indexPage)=>{
  if(indexPage)indexPages.set(r,indexPage)
  if(rank&&esbdTime(clock))timedOrders.add(r)
  if(observation!==undefined)stateRows.set(r,observation)
  const before=rows.get(k)
  // During a day dispute all cards display a null deadline. A dated,
  // current amendment still takes precedence over an undated warning.
  const priorRank=currentOrders.get(before)||0
  const sameDay=(before?.due||null)===(r.due||null)
  // A later mirror of the same detail does not settle an ESBD
  // disagreement. Prefer live evidence, then the latest observation.
  if(before){
   if(!!before.removed!==!!r.removed){if(r.removed)return}
   // Keep the whole winning row for History, CSV and search.
   // Equivalent untracked index listings can disappear on different
   // days. Use the last observed removal, even if an older copy was
   // rechecked later. A live copy still wins above. Distinct lots,
   // reused paths and numbered supplements keep their separate keys.
   else if(r.removed&&(!r.project&&k.startsWith('GC|')||
      texasDecisions.has(r.project)||esbdDetail(r.url)||
      stateRows.has(before)||stateRows.has(r))){
    if(preferHistory(before,r))return
   }
   // A live product on the route is not a live copy of an amendment.
   // Prefer a confirmed county observation only within one revision.
   else if(r.project&&washingtonDetail(r.url)&&washingtonDetail(before.url)&&r.checked===before.checked){
    // Choose the tracked primary component first regardless of grid order.
    const primary=url=>byURL.get(url)?.id===r.project
    if(primary(before.url)!==primary(r.url)?primary(before.url):before.url<=r.url)return
   }
   else if(r.localChange&&!!before.stale!==!!r.stale){if(r.stale)return}
   else if(!!before.texasReview!==!!r.texasReview){if(before.texasReview)return}
   // A future date elsewhere keeps both routes under review. The
   // newest crawl can still show an expired product on this route.
   // Compare actual screen dates before their masked display dates.
   else if(!r.removed&&r.reportedDates&&before.reportedDates&&
      (stateRows.get(before)===elapsedScreen)!==(stateRows.get(r)===elapsedScreen)){
    if(stateRows.get(r)===elapsedScreen)return
   }
   // Keep stale evidence in the group warning. Do not
   // let a later failed or seed page supply the product title or fit
   // when this same detail has a current, unexpired issuer screen.
   else if(r.reportedDates&&before.reportedDates&&
      (stateRows.get(before)===staleScreen)!==(stateRows.get(r)===staleScreen)){
    if(stateRows.get(r)===staleScreen)return
   }
   // Even when both rows carry a separate alias warning, a newer
   // mirror cannot clear a current notice on the same decision day.
   else if(sameDay&&priorRank!==rank){if(priorRank>rank)return}
   else if(indexPage&&indexPages.get(before)===indexPage&&sameDay&&comparableCopies(before,r)){
    // Two removed copies may also share a tracked project. A recrawl
    // cannot backdate the last disappearance, even when the project
    // link identifies the first copy to leave. Keep the whole row.
    if(r.removed&&valid(before.removed)&&valid(r.removed)&&before.removed!==r.removed){
     if(before.removed>r.removed)return
    }else if(preferCopy(before,r))return
   }
   // Multiple current pages can also share the same capture instant.
   // Compare whole rows only after resolving holds and change orders.
   else if(before.checked===r.checked&&sameDay&&
      (r.localChange||rank&&priorRank||r.project&&texasDecisions.has(r.project)||
       stateRows.has(before)||stateRows.has(r))){
    if(orderKey(before)<=orderKey(r))return
   }else if(before.checked>=r.checked)return
  }
  // The warning list is gathered before directory blocks regain
  // their configured order. Normalize it before deriving search aliases
  // so storage arrival order cannot change an otherwise identical card.
  if(r.texasReview)r.texasReview=[...r.texasReview].sort((a,b)=>
   a.page-b.page||a.id.localeCompare(b.id)||a.buyer.localeCompare(b.buyer))
  if(rank)currentOrders.set(r,rank)
  // Preserve the subjects behind a generic notice. Classify titles
  // separately so exclusions in one title cannot mask another trade.
  const titles=rank?r.texasReview.flatMap(x=>[x.changeTitle,x.productTitle,...(x.products||[]).map(p=>p.label)])
   .filter(t=>t&&t!==r.label).sort():[]
  r.tags=trades(r.label)
  if(titles.length){
   const tags=new Set([...r.tags,...titles.flatMap(trades)])
   if(tags.size>1)tags.delete('Other')
   r.tags=[...tags]
  }
  r.search=[r.id,r.label,...titles,r.buyer,r.source,r.platform,r.state,...r.tags].join(' ').toLowerCase()
  if(r.impacs)r.search+=' iowa impacs jaggaer '+impacs.toLowerCase()
  if(r.websNotice)r.search+=' '+r.websNotice.toLowerCase()
  // A reassigned number is searchable evidence, never a new owner.
  // Search the original status wording without changing product classification.
  if(r.texasReview?.some(c=>c.statusTitle))
   r.search+=' '+r.texasReview.filter(c=>c.statusTitle).map(c=>c.statusTitle).join(' ').toLowerCase()
  if(r.project&&r.texasReview){
   const aliases=new Set(r.texasReview.map(x=>[x.id,x.buyer].join(' ').toLowerCase()))
   r.search+=' '+[...aliases].join(' ')
  }
  rows.set(k,r)
 }
 // Include retained rows so an active lot never inherits a tracker
 // decision from a different notice formerly using the same detail URL.
 const subjects=new Map(),shared=new Set(),indexGaps=new Set()
 for(const b of data.blocks)if(b.platform==='GovernmentContracts.us')
  for(const [path,until] of b.mdPaths||[])
   if(typeof path==='string'&&/^\d+$/.test(path)&&Number.isSafeInteger(until)&&until>now.getTime())
    indexGaps.add('https://www.governmentcontracts.us/government-contracts/opportunity-details/'+path+'.htm')
 // Retained dates can contradict a current county listing even when
 // the surviving mirror agrees. Require exact titles and overlapping
 // publication intervals. This is a warning only, never an extension.
 const dates=new Map(),today=wall('MD').slice(0,10)
 const cut=new Date(Date.parse(today)-30*86400000).toISOString().slice(0,10)
 // Undated removals carry the directory's UTC observation date.
 // Only dated closes have a local midnight boundary.
 const removedCut=new Date(now.getTime()-30*86400000).toISOString().slice(0,10)
 const valid=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
 const esbd=esbdDisputes(),staleTexas=new Set()
 const texas=b=>b.state==='TX'&&/^tx(?:[1-9]\d*)?$/.test(b.key)
 const decisions=data.tracker.filter(p=>p.choice!=='pass'&&!p.parked&&
  ['Active review','Research hold','Preparing','Sourcing'].includes(p.stage))
 const activeIds=new Set(decisions.map(p=>p.id))
 const lots=indexLots(data.tracker,p=>activeIds.has(p.id)&&phase(p.due,'',wall('VA'))!=='Expired')
 const incomplete=[]
 const observed=(posted,due)=>valid(posted)&&valid(due)&&posted<=today&&posted<=due&&due>=cut
 for(const b of data.blocks){
  for(const [id,label,buyer,due,href,,removed,posted,clock,state=b.state] of b.rows){
   if(texas(b)&&!removed){
    esbd.add(id,buyer,due,clock)
    if(b.stale||b.initial)staleTexas.add(esbdKey(id,buyer))
   }
   if(b.platform==='GovernmentContracts.us'&&!agedOut(removed||due))lots.add({id,label,href})
   const md=b.key==='mdopen'&&countyListing({id,href})?label:b.platform==='GovernmentContracts.us'&&marylandSubject({id,label,buyer,href,state})
   if(md&&b.platform==='GovernmentContracts.us'&&!observed(posted,due)&&
      (due?retainedIndexDate(due,today):!removed||removed>=removedCut))
    incomplete.push({id,due,posted,buyer,label,href,state})
   // A missing close does not establish that this URL is unique.
   if(!md||b.platform==='GovernmentContracts.us'&&(due?!retainedIndexDate(due,today):removed&&removed<removedCut))continue
   if(b.platform==='GovernmentContracts.us'&&marylandSubject({id,label,buyer,href,state})&&
      observed(posted,due)){
    // The removal can predate the close by weeks. Use the retained
    // interval for conflicts even after the removed card is hidden.
    const title=supplement(label)?.base||label
    if(!dates.has(title))dates.set(title,[])
    dates.get(title).push({id,due,posted,buyer,label,href,state})
   }
   if(subjects.has(href)&&subjects.get(href)!==md)shared.add(href)
   subjects.set(href,md)
  }
 }
 const disputed=esbd.conflicts()
 const officials=data.blocks.filter(b=>b.key==='mdopen').flatMap(b=>b.rows.map(
  ([id,label,buyer,due,href,,,posted])=>({id,label,buyer,due,href,posted})))
 const copies=[...dates.values()].flat()
 const sharedNumbers=sharedCountyNumbers(officials)
 // Use the same observations as the queue when separating old and
 // current departments. Missing days are never overlap witnesses.
 const evidence=[...copies,...incomplete]
 const history=countyHistory(officials,today,evidence)
 const parallel=parallelCounty(officials.filter(i=>!history.has(i)))
 const held=new Set()
 // A component with a new reference cannot clear the original
 // decision. Only the exact live detail can resolve an old removal.
 for(const b of data.blocks)if(b.key==='iwwashcomd'&&!b.initial){
  for(const [id,label,,,href,match,removed] of b.rows){
   if(!washingtonDetail(href)||agedOut(removed))continue
   for(const p of decisions)if(washingtonLink(p,href)&&
     (removed?p.code===id:b.roleChanges?.includes(washingtonDetail(href))||
      match===0||statusAlert(label)||washingtonRecord(href,id,data.tracker)!==p))held.add(p.id)
  }
 }
 for(const [title,ids] of linkedCountyConflicts(officials,evidence,data.tracker,today,parallel)){
  parallel.add(title)
  for(const id of ids)held.add(id)
 }
 // A single elapsed department may still overlap a live secondary
 // repost. Keep the same verification warning as the work queue even
 // when every other department has closed and no tracker link exists.
 for(const r of officials){
  if(history.has(r)||!countyListing(r)||!observed(r.posted,r.due)||r.due>=today)continue
  const title=countyTitle(r)
  if(dates.get(title)?.some(x=>x.id===r.id&&x.due>=today&&x.posted<=r.due))parallel.add(title)
 }
 const recycled=new Set([...history].map(i=>i.href))
 // A disputed ESBD listing is deliberately detached from the tracker.
 // Carry its verification hold to the separate project card too, before
 // choosing a display row. Off-filter and stale observations still count.
 // Keep page evidence separate from the display row. Two copies of a
 // single route can have different days, screens and refresh status.
 const texasProjects=new Map(),texasListings=new Map()
 function remember(map,key,copy){
  if(!map.has(key))map.set(key,[])
  map.get(key).push(copy)
 }
 // Resolve exact ownership independently from disputes. Even a clean
 // listing has no authority to move a decision's Eastern cutoff, and a
 // removal on the last known page does not cancel a tracked project.
 // Choose a whole current screen for an exact route and day. A
 // routine off-filter copy cannot hide a fit or change order. A failed or
 // initial page still contributes deadline evidence, never priority.
 const screens=new Map(),orderPages=new Map(),projectOrders=new Map()
 const products=new Map(),listingTitles=new WeakMap()
 const changeOrder=label=>/^Change Order Notice/i.test(label)
 const screenRank=(b,match,label)=>b.stale||b.initial?0:changeOrder(label)?3:match?2:1
 const liveRoutes=new Set()
 // Secondary SmartBuy links disappear from the directory when the
 // last state page leaves. The tracker still identifies numbered
 // agencies and the reviewed regional project independently of URLs.
 const numbered=buyer=>/^Texas agency [A-Z0-9]+$/.test(buyer)
 const texasDecision=p=>numbered(p.agency)||esbdProject(p)
 const texasDecisions=new Set(data.tracker.filter(texasDecision).map(p=>p.id))
 const texasOwners=new Set(decisions.filter(p=>texasDecisions.has(p.id)).map(p=>p.id))
 // Numbered observations can be the only connection between a
 // regional project and a reissued state notice. Keep the exact pair
 // even if only its dated removal still identifies that decision.
 const inactivePairs=new Map(),liveMirrors=new Set(),issuerDays=new Map(),datedRoutes=new Set()
 const issuerNotices=new Map(),routeClocks=new Map(),clockRoutes=new WeakMap()
 const mirrorKey=(url,id,buyer,due)=>JSON.stringify([url,id,buyer,due])
 const primary=issuerIndex()
 for(const b of data.blocks)if(b.platform!=='GovernmentContracts.us'){
  for(const [id,label,buyer,due,href,match,removed,posted,clock,state=b.state] of b.rows){
   let owner
   if(texas(b)&&!agedOut(removed||due)){
    if(state==='TX'&&esbdLink(href)&&(!due||valid(due))&&(!removed||valid(removed))){
     const route=JSON.stringify([id,buyer,href])
     const current=!b.stale&&!b.initial
     if(current&&due)datedRoutes.add(route)
     if(current&&!removed){
      if(!issuerNotices.has(route))issuerNotices.set(route,new Set())
      issuerNotices.get(route).add(JSON.stringify([due||'',label]))
     }
     if(current&&!removed&&due){
      const exact=mirrorKey(href,id,buyer,due)
      liveMirrors.add(exact)
      if(!issuerDays.has(exact))issuerDays.set(exact,new Set())
      issuerDays.get(exact).add(JSON.stringify([label,match]))
     }
    }
    owner=esbdRecord({id,buyer,due},data.tracker)
    if(owner)texasDecisions.add(owner.id)
    if(owner&&activeIds.has(owner.id)){
     texasOwners.add(owner.id)
     if(!removed)liveRoutes.add(JSON.stringify([id,buyer,href]))
    }else if(owner&&valid(due)&&owner.due?.slice(0,10)===due){
     inactivePairs.set(esbdKey(id,buyer),{project:owner.id,due})
    }
   }
   if(removed)continue
   if(!texas(b)&&state==='TX'&&href&&valid(due)&&!b.stale&&!b.initial&&
      (esbdLink(href)||!bonfireDetail(href)&&!esbdDetail(href)&&byURL.has(href)))
    liveMirrors.add(mirrorKey(href,id,buyer,due))
   if(texas(b)){
    const key=esbdKey(id,buyer),esbdDates=disputed.get(key)
    const observation={id,buyer,due,href,esbdDates}
    const copy={page:Number(b.key.slice(2)||1),id,buyer,due,clock:esbdTime(clock),
     outside:match===0,stale:!!(b.stale||b.initial),unlinked:!esbdLink(href)}
    // A missing day on one page can mask a separate same-day time
    // dispute. Compare only current observations on one literal detail.
    if(esbdDates&&state==='TX'&&copy.clock&&!copy.stale&&!copy.unlinked&&valid(due)&&due>=wall('TX').slice(0,10)){
     const exact=mirrorKey(href,id,buyer,due)
     if(!routeClocks.has(exact))routeClocks.set(exact,new Set())
     routeClocks.get(exact).add(copy.clock)
     clockRoutes.set(copy,href)
    }
    if(statusAlert(label)){
     observation.statusTitle=label
     copy.statusNotice=true
     copy.statusTitle=label
     copy.href=href
    }
    if(changeOrder(label)){
     copy.changeOrder=true
     copy.href=href
    }
    // The last dated copy can leave before the undated amendments.
    // It cannot pair with a product or establish a project deadline.
    // A blank route still groups by code and buyer after the last
    // dated page leaves. Keep titles on that exact card even if
    // only a clock dispute remains. Never group navigation URLs.
    const localTitle=esbdLink(href)||href===''
    if(!due&&copy.changeOrder&&!copy.stale&&localTitle){
     const route=JSON.stringify([id,buyer,href,''])
     // Keep the neutral copy in any linked project's warning list.
     remember(orderPages,route,{...copy,changeTitle:label})
     listingTitles.set(copy,{route,changeTitle:label,dayConflict:esbdDates?.length>1})
    }else if(valid(due)&&!agedOut(due)){
     const route=JSON.stringify([id,buyer,href,due])
     // A disagreement between days has no winning product screen.
     // Keep live amendment subjects on their own pages for review.
     const dayConflict=esbdDates?.length>1
     if(!dayConflict)screens.set(route,Math.max(screens.get(route)??0,screenRank(b,match,label)))
     if(copy.changeOrder&&!copy.stale&&(!dayConflict||due>=wall('TX').slice(0,10)&&localTitle)){
      const order=esbdDates?copy:{...copy,changeTitle:label}
      remember(orderPages,route,order)
      if(!esbdDates||localTitle)listingTitles.set(copy,{route,changeTitle:label,dayConflict})
      // Different routes can collapse onto one decision. Keep each
      // page once, only for an exact active owner on its reviewed day.
      // Disputes already carry every copy through the hold below.
      if(!esbdDates&&owner&&activeIds.has(owner.id)&&owner.due?.slice(0,10)===due)
       remember(projectOrders,owner.id,order)
     }else if(!esbdDates&&match===1&&!copy.stale&&esbdLink(href)){
      const product={page:copy.page,label,due,clock:copy.clock}
      remember(products,route,product)
      listingTitles.set(copy,{route,product})
     }
    }
    remember(texasListings,key,copy)
    for(const p of decisions)if(esbdHold(observation,p)){
     held.add(p.id)
     remember(texasProjects,p.id,copy)
    }
    if(esbdDates)continue
   }
   if((b.key==='opks'||b.key==='omuky'||b.key==='epri'||b.key==='sddot'||b.key==='berkeleyca'||b.key==='pwdme')&&(b.initial||b.stale))continue
   primary.add(noticeKey(id,state,due,label),{buyer,href,label,id,state,due,posted,close:clock,missingSince:removed,
    feed:b.key,initial:b.initial,stale:b.stale,omitted:b.omitted},state==='TX'&&esbdLink(href))
  }
 }
 // A local mirror can spell out the regional name instead of the
 // agency number. It cannot settle a conflict or revive a retired
 // day alongside a reissue. An unrelated buyer has its own key.
 const detachedMirrors=new Set(),reviewedPairs=new Set()
 for(const [key,{project,due}] of inactivePairs){
  reviewedPairs.add(project)
  if(disputed.has(key)||texasListings.get(key)?.some(row=>row.due!==due))
   detachedMirrors.add(project)
 }
 // Only attach supporting matches to the winning current orders,
 // never to a hold on a different buyer or a disputed deadline.
 // Repeated change pages for the same route share one product list.
 const words=s=>' '+s.toLowerCase().replace(/\s+/g,' ').trim()+' '
 for(const [route,matches] of products){
  const orders=orderPages.get(route)
  if(!orders)continue
  // One notice cannot speak for another subject or clock on a shared
  // route. Omit a product page only if every notice covers both.
  const extra=matches.filter(p=>orders.some(o=>
   o.clock!==p.clock||!words(o.changeTitle).includes(words(p.label))))
  if(!extra.length)continue
  const first=orders.reduce((a,b)=>a.page<=b.page?a:b)
  first.products=extra.sort((a,b)=>a.page-b.page||a.label.localeCompare(b.label))
 }
 const multiState=bidAuthorStates(data.blocks.filter(b=>b.key==='syndication').flatMap(b=>
  b.rows.filter(r=>!agedOut(r[6]||r[3])).map(r=>({id:r[0],buyer:r[2],state:r[9]}))))
 // Restore listing precedence when the server streams in storage order.
 const ordered=data.blocks.every(b=>Number.isInteger(b.order))?[...data.blocks].sort((a,b)=>a.order-b.order):data.blocks
 const husky=huskyRows(ordered)
 const trackedCopy=i=>byCode.has(code(i.id))||byURL.has(i.href)
 const cityIndex=cityCopies(ordered,trackedCopy,data.tracker)
 const njCopies=njCards(ordered,now,data.tracker)
 const iaPairs=iowaCards(ordered,now,data.tracker)
 const iaDetails=new Set(iaPairs.values())
 const earlierDays=earlierIndexDays(ordered,byCode,now,valid,today)
 const nyAds=[],nySecondary=[]
 for(const b of ordered)if(b.key==='nyscr'||b.platform==='GovernmentContracts.us'){
  const held=b.stale!==false||b.initial!==false||b.omitted!==0||b.historyGap
  for(const row of b.rows){
   const [id,label,buyer,due,href,fit,missingSince,posted,close,state=b.state]=row
   if(state==='NY')(b.key==='nyscr'?nyAds:nySecondary).push({row,id,label,buyer,due,href,fit,missingSince,posted,close,state,held})
  }
 }
 // All Contract Reporter results share one search URL. A decision on
 // another CR number must neither own this card nor disable its mirror.
 // A superseded tracker day leaves the issuer and tracker as separate
 // verification cards. An exact copy of that same issuer revision must
 // not create a third, apparently open lead. Keep ambiguous codes apart.
 const nyPairs=reporterCopies(nyAds,nySecondary,i=>{
  if(i.href!==reporter)return trackedCopy(i)
  const key=code(i.id)
  if(!byCode.has(key))return false
  const prior=byCode.get(key),day=prior?.due?.slice(0,10)
  return !(prior&&prior.code===i.id&&prior.url===reporter&&prior.name===i.label&&
   valid(day)&&valid(i.due)&&day<i.due&&i.due>=today&&valid(i.posted)&&i.posted<=today&&
   nyAds.filter(ad=>ad.id===i.id).length===1)
 })
 // A later index check may win the dated card. Keep the independently
 // observed buyer link searchable without assigning that date to the issuer.
 const districtNotices=new Map()
 const counties=new Map()
 for(const b of ordered)for(const [index,code,route] of b.countyMatches||[])counties.set(b.rows[index],{county:code,countyRoute:route})
 for(const b of ordered)for(const rowData of b.rows){
  const [id,label,buyer,due,url,match,removed,posted,clock,state=b.state]=rowData
  if(njCopies.has(rowData)||nyPairs.has(rowData)||cityIndex.has(rowData)||iaPairs.has(rowData))continue
  if(b.key==='uconn'&&state==='CT'&&!removed&&(!b.stale||b.initial)&&valid(due)&&
     !byCode.has(code(id))&&husky.get(id)?.fit===match&&
     uconnPair({id,label,buyer,due,href:url},husky.get(id)))continue
  const secondary=b.platform==='GovernmentContracts.us'
  const identity=noticeKey(id,state,due,label)
  const reused=shared.has(url)&&(countyListing({id,href:url})?label:secondary&&marylandSubject({id,label,buyer,href:url,state}))
  const contested=b.key==='mdopen'&&countyListing({id,href:url})?parallel.has(label+' ('+id+')'):
   secondary&&marylandSubject({id,label,buyer,href:url,state})&&parallel.has(supplement(label)?.base||label)
  // Keep the displayed index notice separate while any page lacks
  // evidence for that URL. Do not turn the gap into an issuer conflict.
  const gap=secondary&&indexGaps.has(url)&&!!marylandSubject({id,label,buyer,href:url,state})
  const resolution=gap||reused||contested?{conflict:true}:secondary?primary.resolve(identity,label,{id,state,buyer,due,href:url,posted,missingSince:removed}):{}
  if(secondary&&alaskaDateConflict({state,buyer,href:url,label,due,missingSince:removed},data.tracker))resolution.conflict=true
  if(resolution.target)continue
  if(agedOut(removed||due))continue
  const disputedState=b.key==='syndication'&&multiState(id,buyer)
  const ref=byCode.get(code(id))
  // Shared portals can identify an agency by number instead of the tracker name.
  const sameDeadline=ref&&(code(id).length>=7||secondary&&code(id).length>=5)&&due&&ref.due?.slice(0,10)===due
  const compatible=ref&&compatibleBuyer({id,label,buyer,href:url,due,state},ref)
  const sameAgency=compatible&&!secondary&&code(buyer)
  const countyPortal=b.key==='county34013'||b.key==='county34031'
  // A title-derived reference on a shared table cannot transfer a
  // tracked decision to every other notice under the same URL.
  const requireCode=b.key==='topekametro'||b.key==='okdot'||b.key==='wichitaks'||b.key==='wresa'||b.key==='albuilds'||b.key==='ilcdb'||b.key==='iddpw'||b.key==='mofmdc'||b.key==='msdfa'||b.key==='njdpp'||b.key==='fargond'||b.key==='meridianmi'||countyPortal||campusBoards.has(b.key)||['merrimacknh','county26085','enfieldnh','derrynh','newtonks','randwv','fdlwi','county20103','dovernh','ctdot','hcsky','cassmi','ucaar','esuhsd','westfield','wvpa','idsde','idjc','mht','pvdri','smcps'].includes(b.key)||['county51600','county37101','county01073','county20173','county39133','county39139','county41009','county12069'].includes(b.key)||b.key==='county55079'||b.key==='county12015'||b.key==='county01003'||b.key==='county34011'||b.key==='county36093'||b.key==='county51087'||b.key==='county36119'||b.key==='county48061'||secondary&&marylandSubject({id,label,buyer,href:url,state})
  const linkedProject=requireCode?byNotice.get(notice(url,id)):byURL.get(url)
  const dispute=(texas(b)||state==='TX'||esbdDetail(url))&&disputed.get(esbdKey(id,buyer))
  const days=texas(b)&&dispute
  const nyBoard=b.key==='nyscr'
  const cr=nyBoard&&state==='NY'&&url===reporter&&/^\d{7}$/.test(id)&&byNotice.get(notice(url,id))
  // A different receipt day or title on a reused reference remains
  // independent of the reviewed record, even for a parked project.
  const changedCR=cr&&cr.code===id&&(!valid(due)||cr.due?.slice(0,10)!==due||
   !cr.name||!label||cr.name.toLowerCase()!==label.toLowerCase())
  if(changedCR&&!removed&&due>=today)held.add(cr.id)
  const nyOwner=cr&&cr.code===id&&!changedCR&&!removed?cr:null
  let candidate=nyBoard?nyOwner:
   b.key==='tnmata'?mataRecord({id,href:url,buyer},data.tracker):
   b.key==='ak'&&alaskaNumber(label)?alaskaRecord({id,label,buyer,href:url},data.tracker):
   b.key==='ilnpd'?parkRecord({id,label,href:url,buyer,posted},data.tracker):disputedState?null:texas(b)?(days&&!removed?null:esbdRecord({id,buyer,due},data.tracker)):
   b.key==='syndication'?bidAuthorRecord({id,buyer,due,href:url},data.tracker):
   b.key==='iwwashcomd'||washingtonDetail(url)?washingtonRecord(url,id,data.tracker):
   bonfireDetail(url)?bonfireRecord(url,id,data.tracker):
   resolution.conflict||outsideCounty({buyer,state},linkedProject)?null:
   (b.platform!=='JAGGAER'&&!['in','gpo'].includes(b.key)&&linkedProject)||
   ((sameAgency||compatible&&sameDeadline)?ref:null)
  if(secondary&&!resolution.conflict){
   const lot=lots.resolve({id,label,due,href:url,state,buyer},candidate)
   candidate=lot.project
   if(lot.conflict)resolution.conflict=true
  }
  // Check both sides. A reused local link can omit the numbered
  // buyer entirely, even while the original project has a pass.
  // Bonfire already requires its exact tenant, project and code.
  if(candidate&&!texas(b)&&(esbdDetail(url)||state==='TX'&&numbered(buyer)||
     !bonfireDetail(url)&&texasDecision(candidate))&&
     esbdRecord({id,buyer,due},data.tracker)!==candidate)candidate=null
  // Live disagreements concern the current pages. A removal can
  // still identify an inactive project on its reviewed day. A newer
  // local copy cannot settle the dispute or displace that history.
  // A remaining secondary change has no issuer authority. Preserve
  // its own cutoff without letting a shared code carry a decision,
  // product screen or amendment clock into this separate listing.
  const indexChange=secondary&&state==='TX'&&changeOrder(label)
  if(indexChange)candidate=null
  // A county change can share a detail with the state product.
  // Retain its own cutoff (or missing day) independently. Otherwise
  // its later crawl can retire the product or absorb its pass when
  // the second issuer clock disappears. Collapse only a literal twin.
  // The detail identifies a local change even when the final state
  // observation ages out. Only a current issuer twin can suppress it.
  const localOrder=!secondary&&!texas(b)&&state==='TX'&&changeOrder(label)&&esbdLink(url)
  if(localOrder&&issuerNotices.get(JSON.stringify([id,buyer,url]))?.has(JSON.stringify([due||'',label])))continue
  // A stale alias otherwise survives as a second listing when its
  // fresh twin links to the project, or wins by a later check time.
  // Never suppress a different code, agency, date or state observation.
  if(!localOrder&&(esbdLink(url)||candidate&&reviewedPairs.has(candidate.id))&&!removed&&!texas(b)&&state==='TX'&&
     !secondary&&(b.stale||b.initial)&&liveMirrors.has(mirrorKey(url,id,buyer,due)))continue
  // A county can post multiple changes under one title. Keep each
  // posting and its reported time together, including in History.
  const localClock=localOrder&&/^(?:0?[1-9]|1[0-2]):[0-5]\d\s?[AP]M$/i.test(clock)?
   clock.toUpperCase().replace(/\s?([AP]M)$/,' $1').padStart(8,'0'):''
  const localPosted=localOrder&&valid(posted)?posted:''
  const retainedChange=localOrder&&(b.stale||b.initial)
  const localChange=localOrder&&(retainedChange?'Stale local notice · ':'Local notice · ')+(localPosted?'Posted '+localPosted:'Posting date unavailable')+
   ' · '+(localClock?localClock+' (verify zone)':'Time unavailable')
  // An otherwise identical mirror may already have closed locally.
  // Keep the live issuer row through its calendar day. The SmartBuy
  // clock has no verified zone, and the mirror cannot set one for it.
  if(!removed&&!secondary&&!texas(b)&&state==='TX'&&clock&&due===wall('TX').slice(0,10)&&
     !changeOrder(label)&&issuerDays.has(mirrorKey(url,id,buyer,due))&&
     phase(due,'',wall('TX'),clock)==='Expired')continue
  // A newer mirror can confirm the same screen, but cannot turn an
  // off-filter state listing into a lead or hide a current product.
  // Supply leads also checks keywords on off-filter titles. Require
  // the whole title and filter pair from one current observation.
  // Leave amendments, disputes and secondary indexes to their own rules.
  if(!removed&&!secondary&&!texas(b)&&state==='TX'&&!dispute&&!changeOrder(label)&&esbdLink(url)){
   const titles=issuerDays.get(mirrorKey(url,id,buyer,due))
   if(titles){
    const best=screens.get(JSON.stringify([id,buyer,url,due]))
    if((best===1||best===2)&&(best!==screenRank(b,match,label)||!titles.has(JSON.stringify([label,match]))))continue
   }
  }
  // A fresh county copy can corroborate another local observation,
  // but cannot settle a state withdrawal or a reissue on a different
  // day. Keep it searchable on its own day until that day returns.
  const unmatchedMirror=!removed&&!texas(b)&&!secondary&&state==='TX'&&valid(due)&&
   datedRoutes.has(JSON.stringify([id,buyer,url]))&&!issuerDays.has(mirrorKey(url,id,buyer,due))
  // A second county may report the same number and buyer on a
  // different SmartBuy path. It cannot supply the reviewed clock or
  // inherit a pass without a literal decision or live issuer link.
  const unconfirmedRoute=candidate&&!texas(b)&&!secondary&&state==='TX'&&esbdDetail(url)&&
   (!esbdLink(url)||candidate.url!==url&&!candidate.links?.some(l=>l.url===url)&&
    !issuerDays.has(mirrorKey(url,id,buyer,due)))
  const inactiveDispute=candidate&&!activeIds.has(candidate.id)&&(
   dispute&&(texas(b)||texasDecision(candidate)||esbdDetail(url))||
   !texas(b)&&!bonfireDetail(url)&&(detachedMirrors.has(candidate.id)||
    // An older regional snapshot cannot establish that the numbered
    // notice is live again. Keep it separate even after dates converge.
    (b.stale||b.initial)&&reviewedPairs.has(candidate.id)))
  if(inactiveDispute&&removed&&(!valid(due)||candidate.due?.slice(0,10)!==due))candidate=null
  const owner=(countyListing({id,href:url})||secondary&&marylandSubject({id,label,buyer,href:url,state}))&&
   (candidate&&!countyBuyer({id,buyer,href:url},candidate)||afterCountyClose({posted},candidate)||recycled.has(url)||sharedNumbers.has(id))?null:candidate
  // An ESBD wall time is evidence for comparison only. Its zone is
  // unverified, so it cannot expire a same-day notice.
  // A fresh IDOA timestamp belongs only to its own event. Compare to
  // the exact second and leave tracked decisions on their existing path.
  const response=b.key==='in'&&state==='IN'&&!removed&&!b.stale&&!b.initial&&!b.historyGap&&
   b.omitted===0&&now>=Date.parse(b.checked)&&now-Date.parse(b.checked)<=11*3600000&&
   indianaClock({id,href:url,due,close:clock})
  const listingPhase=response&&!owner&&!response.utc?'Verify date':
   response&&!owner&&Date.parse(response.utc)<=now.getTime()?'Expired':
   phase(due,removed,wall(state,b.key==='tntech'&&state==='TN'||b.key==='omuky'&&state==='KY'?regions.Central:b.key==='sandpoint'&&state==='ID'?regions.Pacific:undefined),texas(b)||['vt','ia','jgDASIowa','boston','miamibeach'].includes(b.key)?undefined:localOrder?localClock:clock)
  // A local board or search index can also match the held project.
  // Its removal, revised day or earlier close must not hide the
  // decision. An elapsed decision cannot reopen on a later local close.
  const guarded=owner&&(texasProjects.has(owner.id)||texasOwners.has(owner.id))
  // Two missing days are not a reviewed day. Keep each detail
  // independent of the decision even if both fields are empty strings.
  // An inactive decision still owns its exact dated history. Never
  // transfer its pass or cancellation onto a live reissue or an undated lot.
  const changedDay=owner&&(!due||owner.due?.slice(0,10)!==due)
  const reissue=changedDay&&(!removed||!due)&&(texas(b)||texasDecision(owner)||esbdDetail(url))
  // A past component cannot hide the later cutoff of a held project.
  // Leave the elapsed row in history and render the decision separately.
  const componentLoss=owner&&held.has(owner.id)&&washingtonDetail(url)&&
   (removed||listingPhase==='Expired'&&['Open','Due today'].includes(phase(owner.due,'',wall('VA'))))
  const separate=!!componentLoss||!!localOrder||unmatchedMirror||unconfirmedRoute||reissue||inactiveDispute&&!removed||guarded&&(removed||changedDay||
   (listingPhase==='Expired')!==(phase(owner.due,'',wall('VA'))==='Expired')||
   listingPhase==='Expired'&&texasProjects.has(owner.id))
  // A move between pages can leave a removal alongside the live
  // route. Keep only the live card even if it uses a project key.
  if(removed&&texas(b)&&(!owner||separate)&&liveRoutes.has(JSON.stringify([id,buyer,url])))continue
  const p=separate?null:owner
  if(b.key==='ilnpd'&&p&&p.url===url&&b.state==='IL'&&state==='IL'&&
     !removed&&!due&&valid(posted)&&b.stale===false&&b.initial===false&&!b.historyGap&&b.omitted===0&&
     /^https:\/\/napervilleparks\.org\/news\/[A-Za-z0-9_-]{3,75}$/.test(url)&&
     id==='NPD '+url.split('/').pop()+' '+posted&&b.checked&&now>=Date.parse(b.checked)&&
     now-Date.parse(b.checked)<=19*3600000){
   districtNotices.set(p.id,districtNotices.has(p.id)?null:
    {buyer,url,posted,label,checked:b.checked,code:p.code,day:p.due?.slice(0,10)})
  }
  let orders
  if(!removed&&texas(b)){
   const route=JSON.stringify([id,buyer,url,due||''])
   const best=screens.get(route)
   // An inactive decision keeps its own status and never inherits
   // change-order priority. A later failed or initial copy still
   // cannot replace a fresh title on that exact route and day.
   const active=!p||activeIds.has(p.id)
   if(best&&(active?screenRank(b,match,label)<best:b.stale||b.initial))continue
   if(active&&(listingPhase==='Open'||listingPhase==='Due today'||!due)&&
      (due&&!(days?.length>1)||changeOrder(label)&&!b.stale&&!b.initial))orders=orderPages.get(route)
  }
  if(p&&orders)orders=projectOrders.get(p.id)||orders
  if(p)linked.add(p.id)
  // An undated secondary amendment has no notice key. Falling back to
  // the bare route merges unrelated changes and even the issuer card.
  // Keep the actual posting separate until a dated mirror resolves.
  const key=disputedState?JSON.stringify([url,id,buyer,state]):
   indexChange&&!identity?'TX-index-change|'+JSON.stringify([url,id,buyer,label,due,posted,clock]):
   localOrder?'TX-change|'+JSON.stringify([url,id,buyer,due||'',label,localPosted,localClock]):
   unmatchedMirror?'TX-local|'+mirrorKey(url,id,buyer,due):
   gap||contested||recycled.has(url)||reused?JSON.stringify([url,id,buyer,label,due,posted]):secondary&&supplement(label)?JSON.stringify([url,id,buyer,label]):p?p.id:secondary&&identity?'GC|'+secondaryKey({state,id,due,label}):JSON.stringify([url,id,buyer])
  const conflict=b.key==='mdopen'&&countyListing({id,href:url})&&observed(posted,due)&&due>=today&&
   dates.get(label+' ('+id+')')?.some(x=>x.id===id&&due!==x.due&&x.posted<=due&&posted<=x.due)
  // An expired county or index row can still hold a different, live
  // lot. Keep the date evidence without reopening that expired card.
  const elapsedMaryland=valid(due)&&due<today&&(
   b.key==='mdopen'&&countyListing({id,href:url})||
   secondary&&marylandSubject({id,label,buyer,href:url,state}))
  // Keep a single warning for a disputed listing, including a close
  // that has passed on just one copy. Never reopen fully elapsed rows.
  // An undated page contributes its own review, even when stale.
  // Let that row win over elapsed titles on the same route. Only
  // another dated day can keep an expired observation in dispute.
  const verify=days&&!removed&&days.some(d=>valid(d)?d>=wall('TX').slice(0,10):listingPhase!=='Expired')
  // A live sibling URL may link this project even though a different
  // exact alias still needs verification. Neither the tracker nor the
  // listing may revive an elapsed or removed card.
  const trackedHold=p&&held.has(p.id)&&['Open','Due today'].includes(listingPhase)&&
   ['Open','Due today'].includes(phase(p.due,'',wall('VA')))
  // Keep the warning on every open issuer route for the exact pair.
  // A pass or cancellation still belongs to its own reviewed decision.
  const statusReview=texas(b)&&!p&&!removed&&listingPhase!=='Expired'&&
   texasListings.get(esbdKey(id,buyer))?.some(copy=>copy.statusNotice)
  const verifyListing=verify||statusReview||(changedCR||separate||!p&&earlierDays.has(rowData))&&!removed&&listingPhase!=='Expired'
  // Keep a change notice tied to its exact page, including when a
  // different link holds the decision. A disputed listing already
  // includes every observation, so never append the same page twice.
  let review=verifyListing&&texas(b)?texasListings.get(esbdKey(id,buyer)):trackedHold&&texasProjects.get(p.id)
  if(orders&&!verifyListing){
   // One page can be both a status warning and a change notice.
   review=review?[...review.filter(c=>!c.statusNotice||!orders.some(o=>
    o.page===c.page&&o.id===c.id&&o.buyer===c.buyer)),...orders]:orders
  }
  else if(orders){
   // A shifted or elapsed decision leaves a separate listing. Its
   // review already includes every page, including the product rows.
   // With conflicting clocks only the notice titles survive, never
   // supporting products. Label this route only. The original copies
   // also back unrelated holds on a shared URL and must stay neutral.
   const route=JSON.stringify([id,buyer,url,due||''])
   review=review.map(copy=>{
    const title=listingTitles.get(copy)
    // A disputed listing groups days by exact buyer, code and link.
    // The title stays beside its own reported date, never a product.
    if(!title||(title.dayConflict?copy.href!==url:title.route!==route))return copy
    if(title.changeTitle){
     const named={...copy,changeTitle:title.changeTitle}
     if(clockRoutes.has(copy))clockRoutes.set(named,clockRoutes.get(copy))
     return named
    }
    return orders.some(o=>o.products?.includes(title.product))?{...copy,productTitle:title.product.label}:copy
   })
  }
  // A clean listing can carry the clock printed on this exact page.
  // Never borrow it from another copy, turn it into a local cutoff,
  // or put it beside a reviewed decision, a hold or a change order.
  const age=texas(b)?now-Date.parse(b.checked):NaN
  const printed=age>=0&&age<=11*3600000&&state==='TX'&&!secondary&&!p&&!verifyListing&&!review&&!removed&&
   b.stale===false&&b.initial===false&&b.omitted===0&&!b.historyGap&&
   esbdLink(url)&&valid(due)&&!changeOrder(label)&&!statusAlert(label)&&
   (listingPhase==='Open'||listingPhase==='Due today')&&esbdTime(clock)
  const receipt=!b.initial&&!b.stale&&!p&&!removed&&(
   state==='SC'&&b.initial===false&&b.stale===false&&!secondary&&!separate&&!verifyListing&&
    b.omitted===0&&!b.historyGap&&(listingPhase==='Open'||listingPhase==='Due today')&&
    scClock(b.key,b.checked,now,{href:url,label,posted,due,close:clock})||
   b.key==='ia'&&state==='IA'&&valid(due)&&valid(posted)&&posted<=due&&!separate&&!verifyListing&&
    b.initial===false&&b.stale===false&&b.omitted===0&&!b.historyGap&&recentIowa(b.key,b.checked,now)&&
    (listingPhase==='Open'||listingPhase==='Due today')&&iowaTime(url,clock)||
   nyBoard&&!verifyListing&&reporterTime(clock,due)||
   b.key==='vt'&&state==='VT'&&valid(due)&&valid(posted)&&posted<=due&&!secondary&&!separate&&!verifyListing&&
    b.initial===false&&b.stale===false&&b.omitted===0&&!b.historyGap&&now>=Date.parse(b.checked)&&now-Date.parse(b.checked)<=11*3600000&&
    (listingPhase==='Open'||listingPhase==='Due today')&&vermontReceipt(id,url,clock)||
   (b.key==='boston'&&state==='MA'&&buyer==='City of Boston'&&bostonDetail(id,url)&&valid(posted)&&posted<=due||
    b.key==='miamibeach'&&state==='FL'&&buyer==='City of Miami Beach'&&beachDetail(id,url))&&
    valid(due)&&!secondary&&!separate&&!verifyListing&&
    b.initial===false&&b.stale===false&&b.omitted===0&&!b.historyGap&&now>=Date.parse(b.checked)&&
    now-Date.parse(b.checked)<=19*3600000&&(listingPhase==='Open'||listingPhase==='Due today')&&
    /^(?:1[012]|[1-9]):[0-5]\d [AP]M$/.test(clock)&&clock||
   b.key==='pa'&&state==='PA'&&valid(due)&&!separate&&!verifyListing&&
    (listingPhase==='Open'||listingPhase==='Due today')&&paReceipt(clock))
  const webs=b.key==='wa'&&!p&&!separate&&websCard(b,rowData,now)
  put(key,{id,label,buyer,source:b.name,platform:b.platform,state,due,url,posted,removed,checked:b.checked,stale:b.stale,
   ...(b.county?{county:b.county,countyRoute:'direct'}:counties.get(rowData)),
   ...(iaDetails.has(rowData)?{impacs:true}:{}),
   ...(printed?{esbdTime:printed}:{}),
   ...(receipt?{responseTime:receipt+' (verify zone)'}:{}),
   ...(webs?{websNotice:webs}:{}),
   ...(response&&!separate&&(!p||p.code===id&&p.url===url&&p.due?.slice(0,10)===due)?
    {responseTime:clock+(response.utc?'':' (verify zone)')}:{}),
   ...(review?{texasReview:review}:{}),
   ...(localChange?{localChange,...(retainedChange?{stale:true}:{})}:{}),
   ...(gap?{indexHistoryGap:true}:{}),
   ...(verify&&days.length===1?{reportedTimes:esbd.reportedTimes(esbdKey(id,buyer))}:{}),
   ...(verify?{due:null,reportedDates:days,stale:staleTexas.has(esbdKey(id,buyer))}:{}),
   phase:verifyListing?'Verify date':p?.stage==='Canceled'?'Removed':
    trackedHold||(resolution.conflict||conflict)&&!removed&&!elapsedMaryland&&!(indexChange&&listingPhase==='Expired')||
    (disputedState||changeOrder(label)||(bonfireDetail(url)||b.key==='syndication')&&statusAlert(label))&&!removed&&listingPhase!=='Expired'?'Verify date':listingPhase,
   status:status(p,match&&!localOrder&&!indexChange&&!(texas(b)&&changeOrder(label))),project:p?.id,at:p?.at},orders?(due?2:1):0,
    texas(b)?(verify&&listingPhase==='Expired'?elapsedScreen:b.stale||b.initial?staleScreen:valid(due)?0:1):undefined,clock,secondary?b:undefined)
 }
 for(const p of data.tracker){
  if(linked.has(p.id))continue
  const state=p.agency.match(/, ([A-Z]{2})(?:\b|$)/)?.[1]||''
  // A detached tracker row can still have an unresolved alias.
  // Preserve its decision and expiry without advertising it as open.
  const stateOfBid=p.stage==='Canceled'?'Removed':phase(p.due,'',wall('VA'))
  const verify=held.has(p.id)&&['Open','Due today'].includes(stateOfBid)
  put(p.id,{id:p.code||p.id,label:p.name,buyer:p.agency,state,source:'Easy Supply',due:p.due?.slice(0,10),url:p.url,project:p.id,
   ...(verify&&texasProjects.has(p.id)?{texasReview:texasProjects.get(p.id)}:{}),
   phase:verify?'Verify date':stateOfBid,status:status(p,false),at:p.at})
 }
 // Raw routes are identity evidence until all holds and removals are
 // resolved. Navigation URLs must not become title links or CSV targets.
 for(const r of rows.values()){
  const district=districtNotices.get(r.project)
  if(district&&r.platform==='GovernmentContracts.us'&&r.state==='IL'&&r.buyer==='Illinois · verify issuer'&&
     !r.stale&&!r.removed&&!r.indexHistoryGap&&['Open','Due today'].includes(r.phase)&&
     r.posted===district.posted&&r.label===district.label&&r.id===district.code&&r.due===district.day){
   r.issuerNotice=district.url
   r.issuerBuyer=district.buyer
   r.issuerChecked=district.checked
   r.search+=' '+district.buyer.toLowerCase()
  }
  if((stateRows.has(r)||esbdDetail(r.url))&&!esbdLink(r.url))r.url=''
  // Reviews can be shared by multiple aliases. Never decorate the
  // shared copy or attribute one route's conflict to another card.
  if(r.url&&r.phase==='Verify date'&&r.texasReview&&routeClocks.size)
   r.texasReview=r.texasReview.map(c=>clockRoutes.get(c)===r.url&&c.id===r.id&&c.buyer===r.buyer&&
    routeClocks.get(mirrorKey(r.url,c.id,c.buyer,c.due))?.size>1?{...c,timeConflict:true}:c)
 }
 return [...rows.values()]
}
