import {easternCutoff} from '../public/cutoff.js'

// Repeated tracker rows on the very same issuer detail page are a
// reconciliation hold. Never pick a winner, merge decisions, or transfer
// a receipt. A common buyer homepage or an index match is insufficient.
export function overlappingEvents(records){
 const byCode=new Map()
 for(const p of records){
  if(!/^B[0-9]{7}$/.test(p.code)||!/^City of Philadelphia(?:, PA)?$/.test(p.agency))continue
  const url='https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId='+p.code+'&external=true&parentUrl=close'
  if(!p.links?.some(l=>l.url===url))continue
  if(!byCode.has(p.code))byCode.set(p.code,[])
  byCode.get(p.code).push(p)
 }
 for(const [code,rows] of byCode)if(rows.length<2)byCode.delete(code)
 return byCode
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
 return {...source,records:source.records.map(p=>held.has(p)?
  {...p,relatedProjects:held.get(p),groupedUnder:related.get(p)}:p)}
}
