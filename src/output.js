import {overlappingEvents} from './event-view.js'
import {canonicalId} from './review.js'
// Explicit first-delivery evidence only. A missing calendar day breaks a verified streak.
export function output(day,records,ledger={}){
 const entries=new Map(),seen=new Set(),events=new Set()
 const issuerEvents=new Map(),credited=new Set()
 for(const group of overlappingEvents(records).values())for(const record of group)issuerEvents.set(record,group)
 const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')
 for(const d of Object.keys(ledger).sort()){
  if(!/^\d{4}-\d\d-\d\d$/.test(d)||d>day||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d||!Array.isArray(ledger[d]))continue
  const ids=[]
  for(const entry of ledger[d]){
   const p=records.find(x=>x.id===entry?.id)
   if(!p||seen.has(canonicalId(p.id))||!entry.revision||!p.code||!p.agency)continue
   const k=norm(p.agency)+'|'+norm(p.code)
   const group=issuerEvents.get(p)
   if(events.has(k)||group&&credited.has(group))continue
   const files=p.files.filter(x=>x.revision===entry.revision&&x.sha256)
   if(!files.some(x=>/decision/i.test(x.path))||!files.some(x=>/rfq/i.test(x.path)))continue
   seen.add(canonicalId(p.id))
   events.add(k)
   if(group)credited.add(group)
   ids.push(p.id)
  }
  entries.set(d,ids)
 }
 const previous=n=>new Date(Date.parse(day)-86400000*n).toISOString().slice(0,10)
 let streak=0
 while(entries.get(previous(streak+1))?.length>=3)streak++
 const ids=entries.get(day)||[]
 // Distinguish an explicitly empty day from a missing log. Today is partial.
 const recent=Array.from({length:7},(_,i)=>previous(i+1))
 const month=day.slice(0,7)
 const logged=[...entries].filter(([d])=>d.startsWith(month+'-'))
 const pace={month,firstDeliveries:logged.reduce((sum,[,list])=>sum+list.length,0),
  loggedDates:logged.length,unloggedCompletedDates:Number(day.slice(8))-1-logged.filter(([d])=>d<day).length,
  completedWeek:recent.map(d=>({day:d,count:entries.get(d)?.length??null}))}
 return {day,ids,pace,shortfall:Math.max(0,3-ids.length),streak,goal:3,days:7}
}
