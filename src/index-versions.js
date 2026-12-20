// Same-day supplemental index notices can arrive in either order across
// searches. Keep every distinct link for verification on a single task.
// Never treat a secondary sequence as proof of issuer precedence.
import {secondaryKey,statusAlert,supplement} from '../public/notice-key.js'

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
  other.push({...rows[0],indexVersions:evidence})
 }
 return other
}
