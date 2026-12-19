// Explicit first-delivery evidence only. A missing calendar day breaks a verified streak.
export function output(day,records,ledger={}){
 const entries=new Map(),seen=new Set(),events=new Set()
 const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')
 for(const d of Object.keys(ledger).sort()){
  if(!/^\d{4}-\d\d-\d\d$/.test(d)||d>day||!Array.isArray(ledger[d]))continue
  const ids=[]
  for(const entry of ledger[d]){
   const p=records.find(x=>x.id===entry?.id)
   if(!p||seen.has(p.id)||!entry.revision||!p.code||!p.agency)continue
   const k=norm(p.agency)+'|'+norm(p.code)
   if(events.has(k))continue
   const files=p.files.filter(x=>x.revision===entry.revision&&x.sha256)
   if(!files.some(x=>/decision/i.test(x.path))||!files.some(x=>/rfq/i.test(x.path)))continue
   seen.add(p.id)
   events.add(k)
   ids.push(p.id)
  }
  entries.set(d,ids)
 }
 const previous=n=>new Date(Date.parse(day)-86400000*n).toISOString().slice(0,10)
 let streak=0
 while(entries.get(previous(streak+1))?.length>=3)streak++
 const ids=entries.get(day)||[]
 return {day,ids,shortfall:Math.max(0,3-ids.length),streak,goal:3,days:7}
}
