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

// Group only tasks that would independently survive every existing gate.
// Never carry a receipt or project decision from one version to another.
export async function reviewVersions(jobs,sources,fingerprint){
 const merged=new Set()
 const indexed=jobs.filter(j=>j.feed==='gc'&&!j.indexVersions&&j.due&&!statusAlert(j.label))
 const attach=async(target,rows)=>{
  if(!rows.length)return
  const all=rows.slice().sort((a,b)=>a.key.localeCompare(b.key))
  target.indexChecks=all.map(({href,label,due})=>({href,label,due}))
  target.key=await fingerprint([target.key,all.map(r=>r.key)])
  target.note=[target.note,'Verify index dates and amendments at the issuer.'].filter(Boolean).join(' ')
  for(const r of all)merged.add(r)
 }
 // A JCPS detail anchor identifies a single district event. Keep unrelated
 // lots and cancellation flags separate, even if the code was reused.
 const district=sources.find(s=>s.key==='kyjcps'&&s.status==='updated')
 if(district)for(const target of jobs){
  if(target.feed!=='kyjcps'||target.type!=='screen'||!/^JCPS-\d+$/.test(target.id)||
     !target.href.endsWith('#'+target.id)||!target.label.startsWith(target.id+' ')||
     statusAlert(target.label)||district.items.filter(i=>i.id===target.id).length!==1)continue
  await attach(target,indexed.filter(j=>j.buyer==='Kentucky · verify issuer'&&j.id===target.id&&
   !j.project&&['screen','verify date'].includes(j.type)&&j.label.replace(/^ADDENDUM #\d+:\s*/i,'')===target.label))
 }
 // Indiana publishes a numeric identifier and department prefix on one
 // shared page. Require the exact current title, date AND tracked project.
 const state=sources.find(s=>s.key==='in'&&s.status==='updated')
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
 return jobs.filter(j=>!merged.has(j))
}
