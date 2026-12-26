// Compact per-listing rows, separate from the import queue. Retain at most 30 days of history.
import {marylandSubject} from '../public/notice-key.js'
const key=([id,label,buyer,,href,,,,,state])=>JSON.stringify([id,buyer,href,marylandSubject({id,label,buyer,href,state})])
const plain=v=>String(v||'').replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim().slice(0,170)
const safe=v=>/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|[<>]/i.test(v)?'':plain(v)
export function register(rows,prior,at){
 const today=at.slice(0,10),cut=new Date(Date.parse(at)-30*86400000).toISOString().slice(0,10)
 const map=new Map()
 for(const row of rows){
  if(row.kind!=='Solicitation'||(row.due&&row.due<cut)||!row.href?.startsWith('https://'))continue
  const title=safe(row.directoryTitle||row.label)||row.groups?.join(', ')||'Title unavailable'
  // Dallas solicitation numbers resemble phone numbers. Preserve only
  // the exact public code at the verified county listing.
  const code=row.buyer==='Dallas County, TX'&&row.href==='https://dallascounty.org/departments/purchasing/current-business-ops.php'&&
   typeof row.id==='string'&&/^20\d\d-\d{3}-\d{4}$/.test(row.id)?row.id:safe(row.id)
  const r=[code,title,safe(row.buyer),row.due||'',row.href,row.groups?.length?1:0,'',row.posted||'',row.close||'']
  if(row.state)r.push(row.state)
  if(r[0])map.set(key(r),r)
 }
 for(const r of prior?.rows||[]){
  if(map.has(key(r))||r[3]&&r[3]<cut||r[6]&&r[6]<cut)continue
  const old=r.slice()
  old[6]||=today
  map.set(key(old),old)
 }
 const list=[...map.values()].sort((a,b)=>Number(!!a[6]||!!a[3]&&a[3]<today)-Number(!!b[6]||!!b[3]&&b[3]<today))
 const encoder=new TextEncoder()
 let size=0
 const kept=list.filter(r=>{
  const bytes=encoder.encode(JSON.stringify(r)).length+1
  if(size+bytes>115000)return false
  size+=bytes
  return true
 })
 return {checked:at,rows:kept,omitted:list.length-kept.length}
}
