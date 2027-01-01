// A statewide solicitation number and contract series must agree on
// the two official channels. Keep tracker and loss evidence independent.
const issuer='Division of Purchase and Property'
const register='https://www.nj.gov/treasury/purchase/#rfp'
const series=s=>/^(?:Amended · )?(?:Check date · )?(T\d{4}[A-Z]?)\b/i.exec(s)?.[1]?.toUpperCase()
export function njPairs(legal,start,now,tracked){
 const pairs=new Map()
 const recent=s=>s.current&&now>=Date.parse(s.checked)&&now-Date.parse(s.checked)<=11*3600000
 if(!legal||!start||!recent(legal))return pairs
 const unique=items=>{
  const m=new Map()
  for(const i of items)m.set(i.id,m.has(i.id)?null:i)
  return m
 }
 const dpp=unique(legal.items)
 for(const [id,p] of unique(start.items)){
  const d=dpp.get(id)
  if(!d||!p||!/^\d\dDPP\d{5}$/.test(id)||d.state!=='NJ'||p.state!=='NJ'||p.missingSince||d.missingSince||
    d.buyer!==issuer||p.buyer!==issuer||d.href!==register||d.due||!d.posted||
    p.href!=='https://www.njstart.gov/bso/external/bidDetail.sda?docId='+id+'&external=true&parentUrl=close'||
    !series(d.label)||series(p.label)!==series(d.label)||d.fit!==p.fit||tracked(d)||tracked(p)||
    /cancel|postpon|withdraw|rescind|closed|\baward\b/i.test(p.label))continue
  // Suppress an obsolete display copy only in favor of a successful
  // register observation. Never let an initial capture win either way.
  if(start.stale&&Date.parse(start.checked)<Date.parse(legal.checked))pairs.set(p.row,d.row)
  else if(recent(start)&&p.due&&p.due>=d.posted&&Date.parse(start.checked)>=Date.parse(d.posted+'T00:00:00-05:00')&&
    p.due>=new Date(now).toLocaleDateString('sv-SE',{timeZone:'America/New_York'}))pairs.set(d.row,p.row)
 }
 return pairs
}
export function njCards(blocks,now,records){
 const source=key=>{
  const b=blocks.find(x=>x.key===key)
  if(!b||b.initial!==false||b.historyGap||b.omitted!==0)return
  return {checked:b.checked,current:b.stale===false,stale:b.stale===true,items:b.rows.map(row=>{
   const [id,label,buyer,due,href,fit,missingSince,posted,,state=b.state]=row
   return {id,label,buyer,due,href,fit,missingSince,posted,state,row}
  })}
 }
 return njPairs(source('njdpp'),source('nj2'),Number(now),i=>records.some(p=>p.code===i.id||p.url===i.href&&i.href!==register))
}
