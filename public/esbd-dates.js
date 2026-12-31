// A SmartBuy detail URL can be shared by different agencies. The exact
// pair is the identity. No page, including the newest, wins a disagreement.
export const esbdKey=(id,buyer)=>JSON.stringify([id,buyer])
export const esbdTime=v=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)?v:''
// Ascending display order for simultaneous issuer observations. A valid
// later publication outranks a printed time on an earlier posting.
// The clock stays on its own row. This never settles a dispute.
export function esbdPosting(posted,due,checked){
 if(typeof posted!=='string'||!/^20\d\d-\d\d-\d\d$/.test(posted)||
    !due||posted>due||typeof checked!=='string'||posted>checked.slice(0,10)||
    !Number.isFinite(Date.parse(posted))||!new Date(posted).toISOString().startsWith(posted))return 99999999
 return 99999999-Number(posted.replaceAll('-',''))
}
export function esbdDisputes(){
 const times=new Map()
 const observations=new Map()
 return {
  add(id,buyer,date,time){
   const key=esbdKey(id,buyer)
   if(!observations.has(key))observations.set(key,new Set())
   observations.get(key).add(date||'')
   // An older capture without a clock cannot settle a disagreement
   // or supply a second time. Multiple dates already require review.
   if(esbdTime(time)){
    if(!times.has(key))times.set(key,new Set())
    times.get(key).add(time)
   }
  },
  reportedTimes(key){return [...(times.get(key)||[])].sort()},
  conflicts(){
   const out=new Map()
   for(const [key,days] of observations)if(days.size>1||times.get(key)?.size>1)out.set(key,[...days].sort())
   return out
  }
 }
}
// Protect a decision's own cutoff even after the last state page leaves
// the register. This identifies a project, never an owner of a listing.
const regional=p=>p.code==='MAIN2729'&&p.agency==='Region 7 ESC'
export const esbdDetail=url=>typeof url==='string'&&url.startsWith('https://www.txsmartbuy.gov/esbd/')
// A prefix may warn of a possible reassignment. A product pairing
// or an additional clickable route requires a literal detail.
export const esbdLink=href=>typeof href==='string'&&/^https:\/\/www\.txsmartbuy\.gov\/esbd\/[A-Za-z0-9_-](?:[A-Za-z0-9._~()+-]|%20)*$/.test(href)
export const esbdProject=p=>regional(p)||esbdDetail(p.url)||p.links?.some(l=>esbdDetail(l.url))

// Even a previously linked state detail does not establish the buyer.
// Keep the existing reviewed alias conditional on its exact day.
export function esbdRecord({id,buyer,due},records){
 const owners=records.filter(p=>p.code===id&&(p.agency===buyer||
  (regional(p)&&buyer==='Texas agency E0920'&&
   due&&p.due?.slice(0,10)===due)))
 if(owners.length===1)return owners[0]
}

// Compare one observation with one decision. A shared URL can flag a
// reassignment, but cannot grant ownership. A dispute can include the
// only day that establishes a reviewed alias on a different route.
export function esbdHold(i,p){
 const linked=i.href&&(p.url===i.href||p.links?.some(l=>l.url===i.href))
 if(!linked&&p.code!==i.id)return false
 const owner=esbdRecord(i,[p])
 const contested=i.esbdDates&&i.esbdDates.some(due=>esbdRecord({...i,due},[p]))
 // A missing listing day cannot confirm a dated decision.
 const mismatch=owner&&p.due&&p.due.slice(0,10)!==i.due
 return !!(linked&&!owner||contested||mismatch||owner&&i.statusTitle)
}

// Display-only grouping of repeated negative screens. Require unanimity
// across every record on the detail. A generic agency never establishes
// ownership of a live numbered buyer, even with the same code and day.
export function parkedScreens(records){
 const routes=new Map(),groups=new Map()
 for(const p of records){
  const urls=p.links?.map(l=>l.url)??[p.url]
  for(const url of new Set(urls.filter(esbdLink))){
   if(!routes.has(url))routes.set(url,[])
   routes.get(url).push(p)
  }
 }
 for(const [url,list] of routes){
  const [a]=list
  if(list.length<2||!a.name||!/^20\d\d-\d\d-\d\d$/.test(a.due)||
     !Number.isFinite(Date.parse(a.due))||!new Date(a.due).toISOString().startsWith(a.due)||
     new Set(list.map(p=>p.id)).size!==list.length||
     !list.every(p=>/^ES-\d{3,}$/.test(p.id)&&p.parked===true&&p.stage==='Screened out'&&
      !p.choice&&!p.duplicateOf&&!p.review&&!p.groupedUnder&&!p.milestone&&
      p.agency==='Texas agency'&&p.name===a.name&&p.due===a.due&&
      url==='https://www.txsmartbuy.gov/esbd/'+p.code&&
      (p.links?p.links.length===1&&p.links[0].url===url:p.url===url)))continue
  const ids=list.map(p=>p.id).sort((x,y)=>x.length-y.length||x.localeCompare(y))
  for(const id of ids)groups.set(id,{screenPeers:ids.filter(other=>other!==id),
   ...(id===ids[0]?{}:{groupedUnder:ids[0]})})
 }
 return groups
}
