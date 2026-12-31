import {statusAlert} from './notice-key.js'

export const impacs='https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=DASIowa'
export const iowaDetail=href=>/^https:\/\/bidopportunities\.iowa\.gov\/Home\/BidInfo\?bidId=[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(href)
const date=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
export function iowaTime(href,clock){
 return iowaDetail(href)&&typeof clock==='string'&&/^(1[0-2]|[1-9]):[0-5]\d [AP]M$/.test(clock)?clock:''
}
export function recentIowa(key,checked,now){
 const age=now-Date.parse(checked)
 return age>=0&&age<=(key==='ia'?3:11)*3600000
}

// Keep the agency detail as the primary route. A matching number alone
// is insufficient (even two DOT trucks have different descriptions).
// Count retained siblings before deciding uniqueness. Never hide a loss.
export function iowaPairs(das,portal,tracked){
 function unique(rows){
  const map=new Map()
  for(const i of rows)map.set(i.id,map.has(i.id)?null:i)
  return map
 }
 const details=unique(das),pairs=new Map()
 for(const [id,p] of unique(portal)){
  const d=details.get(id)
  if(!d||!p||d.state!=='IA'||p.state!=='IA'||d.missingSince||p.missingSince||
     !/^(?=.{7,50}$)(?=.*\d)[A-Z\d]+(?:-[A-Z\d]+)+$/.test(id)||
     !d.buyer||d.buyer==='Iowa DAS'||p.buyer!=='Iowa IMPACS · JAGGAER'||p.href!==impacs||
     !date(d.posted)||d.posted!==p.posted||!date(d.due)||d.due!==p.due||d.posted>d.due||
     !iowaTime(d.href,d.close)||d.close!==p.close||d.fit!==p.fit||
     typeof d.label!=='string'||!d.label||typeof p.label!=='string'||d.label==='Title unavailable'||d.label!==p.label.replaceAll('&ndash;','–')||
     statusAlert(d.label)||/\b(?:amend\w*|addend\w*|revised|rebid|withdrawn|postponed)\b/i.test(d.label)||
     tracked(d)||tracked(p))continue
  pairs.set(p.row,d.row)
 }
 return pairs
}

const normalize=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'')
export function iowaTracked(records){
 const codes=new Set(records.map(p=>normalize(p.code)))
 const links=new Set(records.flatMap(p=>[p.url,...(p.links||[]).map(l=>l.url)]))
 return i=>codes.has(normalize(i.id))||i.href!==impacs&&links.has(i.href)
}
export function iowaCards(blocks,now,records){
 const tracked=iowaTracked(records)
 const rows=key=>{
  const b=blocks.find(b=>b.key===key)
  if(b?.state!=='IA'||b.initial!==false||b.stale!==false||b.omitted!==0||b.historyGap||
     !recentIowa(key,b.checked,now))return []
  return b.rows.map(row=>{
   const [id,label,buyer,due,href,fit,missingSince,posted,close,state=b.state]=row
   return {id,label,buyer,due,href,fit,missingSince,posted,close,state,row}
  })
 }
 return iowaPairs(rows('ia'),rows('jgDASIowa'),tracked)
}
