import {mataRecord,mataUrl} from '../public/memphis.js'
import {alaskaNumber,alaskaRecord,parkRecord} from '../public/notice-key.js'
import {esbdRecord} from '../public/esbd-dates.js'
import {reporter,reporterRecord} from './nyscr.js'
// Triage only. Source listings are never admission to the pipeline.
import {washingtonDetail,washingtonRecord,bonfireDetail,bonfireRecord,bidAuthorRecord,countyBuyer,outsideCounty,sharedCountyNumbers,afterCountyClose,countyListing,countyHistory,parallelCounty,countyTitle,marylandSubject,listingIdentity as noticeKey,compatibleBuyer,postingId,scAd} from '../public/notice-key.js'
const tidy=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'')
// Retain historical screens without creating a second research or delivery job.
// Merge only reviewed aliases. A shared buyer landing page is not an event ID.
const replacement=new Map([['ES-041','ES-056']])
export const canonicalId=id=>replacement.get(id)||id
const healthy=s=>['updated','backup','initial'].includes(s.status)
export const recordFor=(i,records)=>{
 if(i.href===mataUrl)return mataRecord(i,records)
 if(i.buyer==='Alaska Online Public Notices'&&alaskaNumber(i.label))return alaskaRecord(i,records)
 if(i.href?.startsWith('https://napervilleparks.org/news/'))return parkRecord(i,records)
 if(i.href?.startsWith('https://www.txsmartbuy.gov/esbd/')&&i.buyer?.startsWith('Texas agency '))return esbdRecord(i,records)
 if(washingtonDetail(i.href))return washingtonRecord(i.href,i.id,records)
 if(bonfireDetail(i.href))return bonfireRecord(i.href,i.id,records)
 if(i.href?.startsWith('https://bidauthor.com/bid/'))return bidAuthorRecord(i,records)
 if(i.href===reporter)return reporterRecord(i,records)
 if(countyListing(i)||marylandSubject(i))records=records.filter(p=>!afterCountyClose(i,p))
 const code=tidy(i.event||i.id)
 const canonical=p=>{
  const id=canonicalId(p.id)
  if(p.id===id)return p
  return records.find(r=>r.id===id&&tidy(p.code)===tidy(r.code)&&r.due===p.due)||p
 }
 const byLink=records.filter(p=>i.href&&p.links?.some(x=>x.url===i.href)&&!outsideCounty(i,p))
 if((countyListing(i)||marylandSubject(i))&&byLink.filter(p=>tidy(p.code)===code).length>1)return
 const exact=byLink.find(p=>tidy(p.code)===code)
 if(exact)return countyBuyer(i,exact)?canonical(exact):undefined
 // A county document cannot transfer another solicitation's decision.
 if(byLink.length&&i.href.startsWith('https://www.sedgwickcounty.org/media/'))return
 if(byLink.length===1&&URL.canParse(i.href)&&!i.href.includes('/idoa/procurement/current-business-opportunities/')){
  const url=new URL(i.href,'https://invalid.local')
  if(/\.(?:pdf|xlsx?|docx?)$/i.test(url.pathname)||/[?&](?:bidID|docId|eventId|a)=/i.test(url.search)||/\/(?:opportunities|Bid_Record|Details)\/\d+/i.test(url.pathname))return canonical(byLink[0])
 }
 if(code.length<4)return
 const same=[...new Set(records.filter(p=>tidy(p.code)===code&&compatibleBuyer(i,p)).map(canonical))]
 if(same.length===1)return same[0]
}
export function noticeChanges(before,after,texas=false){
 // Compare all dates for the same Maryland wording as one revision.
 // Page order alone must not reopen reviews.
 function map(list){
  const result=new Map()
  for(const row of list)if(row.kind==='Solicitation'){
   const key=noticeKey(row)
   if(!marylandSubject(row)&&!countyListing(row)){result.set(key,row);continue}
   if(!result.has(key))result.set(key,{id:row.id,href:row.href,observations:new Set()})
   result.get(key).observations.add(JSON.stringify([row.due,row.posted,row.rev,row.close]))
  }
  return result
 }
 const old=map(before),next=map(after)
 const added=[],revised=[],removed=[],postings=[],routes=[]
 function flag(list,row){
  // Texas uses the exact routes for receipts. Apply its snapshot byte
  // limit atomically instead of silently dropping later buyers.
  if(!texas&&list.length>=50)return
  list.push(row.id)
  if(texas)routes.push([row.id,row.buyer,row.href])
  const id=postingId(row.href)
  if(id)postings.push([row.id,id])
 }
 for(const [k,row] of next){
  if(!old.has(k))flag(added,row)
  else if(row.observations){
   const previous=old.get(k).observations
   if(previous.size!==row.observations.size||[...row.observations].some(x=>!previous.has(x)))flag(revised,row)
  }else{
   const prior=old.get(k)
   // Learning a previously unrecorded SCBO time is not an amendment.
   // The work queue compares it to the tracked time independently.
   const clockChanged=prior.close!==row.close&&(!scAd(row.href)||!!prior.close)
   if(clockChanged||['due','posted','label','href','rev','lapacAt'].some(x=>prior[x]!==row[x]))flag(revised,row)
  }
 }
 for(const [k,row] of old)if(!next.has(k))removed.push(row.id)
 return {added,revised,removed:removed.slice(0,50),...(postings.length?{postings}:{}),...(routes.length?{routes}:{})}
}
export function review(sources,records,now,today,horizon,choices){
 const queue=[],known=[],expiry=[],buyers=new Map(),events=new Set(),updates=[]
 let undated=0,past=0,unavailable=0,screened=0,rows=0
 const feeds=sources.filter(s=>['ia','ny','sc','mdopen','la','de'].includes(s.key))
 for(const s of feeds){
  if(!healthy(s)){unavailable++;continue}
  rows+=s.read
  for(const row of s.changes||[])if(Date.parse(now)-Date.parse(row.at)<86400000)updates.push({...row,source:s.name})
  const county=s.key==='mdopen'?[...s.items,...(s.missing?.items||[])]:[]
  const shared=sharedCountyNumbers(county)
  const history=countyHistory(county,today)
  const parallel=parallelCounty(county.filter(i=>!history.has(i)))
  for(const i of s.items){
   if(i.kind!=='Solicitation')continue
   const disputed=parallel?.has(countyTitle(i))
   // An export may still include the old purchase alongside its reissue.
   // Separate historical versions before deduplication so an earlier
   // elapsed row cannot consume the key of the active one.
   const key=s.key+'|'+(disputed||history.has(i)?JSON.stringify([noticeKey(i),i.due,i.posted]):noticeKey(i))
   if(events.has(key))continue
   events.add(key)
   if(!i.due){undated++;continue}
   if(i.due<today){past++;continue}
   const p=disputed||shared.has(i.id)?null:recordFor(i,records)
   const item={id:i.id,source:s.name,buyer:i.buyer,href:i.href,label:i.label||i.groups.join(', '),due:i.due}
   if(disputed)item.verifyDate=true
   if(p){
    const passed=choices?.some(c=>c.id===p.id&&c.revision===p.revision&&c.choice==='pass')
    const status=passed?'Passed':p.parked?'Parked':p.stage
    if(!['Sourcing','Preparing','Active review','Research hold'].includes(status))screened++
    known.push({...item,project:p.id,status})
   }else queue.push(item)
  }
 }
 for(const s of sources.filter(healthy)){
  if(s.key==='md')for(const i of s.items){
   if(i.kind==='Contract'&&i.until>=today&&i.until<=horizon)expiry.push({...i,source:s.name})
  }
  if(s.key==='va')for(const i of s.items){
   const k=[i.buyer,i.label].join('|')
   if(!buyers.has(k))buyers.set(k,{buyer:i.buyer,label:i.label,orders:new Set(),days:new Set(),last:i.posted})
   const b=buyers.get(k)
   b.orders.add(i.id);b.days.add(i.posted)
   if(i.posted>b.last)b.last=i.posted
  }
 }
 const repeated=[...buyers.values()].filter(b=>b.days.size>1&&b.orders.size>1)
  .map(b=>({...b,days:b.days.size,orders:b.orders.size}))
  .sort((a,b)=>b.days-a.days||b.orders-a.orders||a.buyer.localeCompare(b.buyer))
 const byDate=(a,b)=>a.due.localeCompare(b.due)
 return {rows,feeds:feeds.length,unavailable,past,undated,screened,updates,queue:queue.sort(byDate),known:known.sort(byDate),
  expiry:expiry.sort((a,b)=>a.until.localeCompare(b.until)),repeated,decisionsAvailable:!!choices}
}
