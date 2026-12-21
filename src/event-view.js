import {easternCutoff} from '../public/cutoff.js'

// Repeated tracker rows on the very same issuer detail page are a
// reconciliation hold. Never pick a winner, merge decisions, or transfer
// a receipt. A common buyer homepage or an index match is insufficient.
export function overlappingEvents(records){
 const byCode=new Map()
 for(const p of records){
  if(!/^B[0-9]{7}$/.test(p.code)||!/^City of Philadelphia(?:, PA)?$/.test(p.agency))continue
  const url='https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId='+p.code+'&external=true'
  // The optional window-close hint does not identify the event. Accept only
  // these two complete public links, never arbitrary query parameters.
  if(!p.links?.some(l=>l.url===url||l.url===url+'&parentUrl=close'))continue
  if(!byCode.has(p.code))byCode.set(p.code,[])
  byCode.get(p.code).push(p)
 }
 for(const [code,rows] of byCode)if(rows.length<2)byCode.delete(code)
 return byCode
}

// An explicit archive marker resolves an event listing only. Require
// the same detail URL, code, Eastern instant and one remaining live project.
// Never use this to alias votes, receipts, deliveries or audit records.
export function archivedMirrors(records,live){
 const resolved=new Map()
 for(const [code,rows] of overlappingEvents(records)){
  const active=rows.filter(r=>live.includes(r))
  if(active.length!==1||records.filter(r=>r.code===code).length!==rows.length)continue
  const p=active[0],end=easternCutoff(p.due)
  if(end===null)continue
  if(rows.every(r=>r===p||r.parked===true&&r.stage==='Screened out'&&
     r.milestone==='Archived duplicate · '+p.id&&
     easternCutoff(r.due)===end))resolved.set(code,p)
 }
 return resolved
}
// One list entry for the same issuer event at the same Eastern instant.
// Keep every project addressable, including independent reviews, attachments
// and prior decisions. Conflicting or unverifiable cutoffs stay visible.
export function eventView(source){
 const held=new Map(),related=new Map()
 const candidates=source.records.filter(p=>!p.parked&&
  ['Active review','Research hold','Preparing','Sourcing'].includes(p.stage))
 for(const group of overlappingEvents(candidates).values()){
  const cutoff=easternCutoff(group[0].due)
  const same=cutoff!==null&&group.every(p=>easternCutoff(p.due)===cutoff)
  for(const [i,p] of group.entries()){
   held.set(p,group.filter(q=>q!==p).map(q=>q.id))
   if(same&&i>0)related.set(p,group[0].id)
  }
 }
 // Exact, explicitly retired copies are navigable history, never a
 // duplicate hold on the surviving record or a source of review state.
 const resolved=archivedMirrors(source.records,candidates)
 const archives=new Map()
 for(const p of source.records){
  const root=resolved.get(p.code)
  if(!root||root===p)continue
  if(!archives.has(root))archives.set(root,[])
  archives.get(root).push(p.id)
 }
 return {...source,records:source.records.map(p=>
  archives.has(p)?{...p,archivedProjects:archives.get(p)}:
  resolved.has(p.code)?{...p,groupedUnder:resolved.get(p.code).id,archiveOf:resolved.get(p.code).id}:
  held.has(p)?
  {...p,relatedProjects:held.get(p),groupedUnder:related.get(p)}:p)}
}
