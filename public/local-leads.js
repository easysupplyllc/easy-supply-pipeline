import {prepare} from './trades.js'
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')
export function localLeads(data,projects,now=new Date()){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(now)
 const local=/\b(city|county|town|village|borough|parish)\b|, [A-Z]{2}$/i
 const seen=new Set(),rows=[]
 for(const r of prepare(data,now)){
  if(r.status!=='Import match'||!['Open','Due today'].includes(r.phase)||r.project||r.removed||!local.test(r.buyer)||!r.due||r.due<today)continue
  if(!/^https:\/\//.test(r.url)||/\banimal (food|feed)\b/i.test(r.label))continue
  const name=norm(r.buyer.split(/,| ·/)[0]).replace(/^(city|county)of/,'')
  if(projects.some(p=>name&&norm(p.agency).includes(name)&&norm(r.id)&&norm(p.code).replace(/add\d+$/,'')===norm(r.id)))continue
  const key=[r.state,name,norm(r.id)||r.url].join('|')
  if(seen.has(key))continue
  seen.add(key)
  rows.push(r)
 }
 return rows.sort((a,b)=>Number(a.stale)-Number(b.stale)||a.due.localeCompare(b.due))
}
