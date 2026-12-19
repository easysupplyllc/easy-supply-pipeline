// Triage only. Source listings are never admission to the pipeline.
const tidy=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'')
const healthy=s=>['updated','backup','initial'].includes(s.status)
export const recordFor=(i,records)=>{
 const byLink=records.find(p=>i.href&&(!i.href.includes('/idoa/procurement/current-business-opportunities/')||tidy(i.id)===tidy(p.code)||p.code?.includes(i.id))&&p.links?.some(x=>x.url===i.href))
 if(byLink)return byLink
 const code=tidy(i.event||i.id)
 if(code.length<4)return
 const same=records.filter(p=>tidy(p.code)===code)
 if(same.length===1)return same[0]
}
const noticeKey=i=>[i.event||i.id,i.buyer].join('|')
export function noticeChanges(before,after){
 const map=list=>new Map(list.filter(i=>i.kind==='Solicitation').map(i=>[noticeKey(i),i]))
 const old=map(before),next=map(after)
 const added=[],revised=[],removed=[]
 for(const [k,row] of next){
  if(!old.has(k))added.push(row.id)
  else if(['due','posted','label','href','rev'].some(x=>old.get(k)[x]!==row[x]))revised.push(row.id)
 }
 for(const [k,row] of old)if(!next.has(k))removed.push(row.id)
 return {added:added.slice(0,50),revised:revised.slice(0,50),removed:removed.slice(0,50)}
}
export function review(sources,records,now,today,horizon,choices){
 const queue=[],known=[],expiry=[],buyers=new Map(),events=new Set(),updates=[]
 let undated=0,past=0,unavailable=0,screened=0,rows=0
 const feeds=sources.filter(s=>['ia','ny','sc','mdopen','la','de'].includes(s.key))
 for(const s of feeds){
  if(!healthy(s)){unavailable++;continue}
  rows+=s.read
  for(const row of s.changes||[])if(Date.parse(now)-Date.parse(row.at)<86400000)updates.push({...row,source:s.name})
  for(const i of s.items){
   if(i.kind!=='Solicitation')continue
   const key=s.key+'|'+noticeKey(i)
   if(events.has(key))continue
   events.add(key)
   if(!i.due){undated++;continue}
   if(i.due<today){past++;continue}
   const p=recordFor(i,records)
   const item={id:i.id,source:s.name,buyer:i.buyer,href:i.href,label:i.label||i.groups.join(', '),due:i.due}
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
