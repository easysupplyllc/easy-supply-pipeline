import {parkedScreens} from '../public/esbd-dates.js'
import {easternCutoff} from '../public/cutoff.js'

// Only reviewed detail aliases with identical official solicitation and
// amendment bytes. An opaque IonWave link alone proves no equivalence.
const wfl='https://wflboces.ionwave.net/PublicDetail.aspx?'
const details=new Set([
 wfl+'SourceType=1&bidID=358',
 wfl+'e=UTYlFWdJ6Kn-8u1N9Y8fQhY7dCuo6SriVwenoRcglG9fZ2Gp8QvcYAlrvPTIfcA5'
])
const originals=[
 ['f8b88a059819a87e9b3902e94b02dd57b9f58629de7cf4c7a7b6b7ce41c2fa9c',684701],
 ['572e136277c050a1f2bb71642f94714142696adb61fad888b43ae4e0c3c719ec',528028]
]
const wflKey=Symbol('wflboces:358')
function eventKey(p){
 if(p.agency==='Wayne-Finger Lakes BOCES'&&/^WFL 2027-62(?: Add\. 1)?$/.test(p.code))return wflKey
 return p.code
}
function verified(p,key){
 if(key===wflKey){
  const pages=new Set(p.links?.filter(l=>l.url?.startsWith(wfl)).map(l=>l.url))
  return pages.size===1&&details.has([...pages][0])&&
   originals.every(([sha,size])=>p.files?.some(f=>f.sha256===sha&&f.size===size))
 }
 if(!/^B[0-9]{7}$/.test(p.code)||!/^City of Philadelphia(?:, PA)?$/.test(p.agency))return false
 const url='https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId='+p.code+'&external=true'
 return p.links?.some(l=>l.url===url||l.url===url+'&parentUrl=close')
}
// Group only for reconciliation. Never transfer decisions or receipts.
export function overlappingEvents(records){
 const byCode=new Map()
 for(const p of records){
  const key=eventKey(p)
  if(!verified(p,key))continue
  if(!byCode.has(key))byCode.set(key,[])
  byCode.get(key).push(p)
 }
 for(const [code,rows] of byCode)if(rows.length<2)byCode.delete(code)
 return byCode
}

// A dated retirement identifies its survivor in both a structured field
// and local navigation. Neither is issuer evidence. Require the same
// reviewed WFL originals and instant as for the legacy marker.
function retired(r,p,code){
 if(r.parked!==true||r.id===p.id||p.duplicateOf!=null)return false
 if(r.stage==='Screened out')return r.milestone==='Archived duplicate · '+p.id&&
  (r.duplicateOf===undefined||r.duplicateOf===p.id)
 if(code!==wflKey||r.stage!=='Archived duplicate'||r.duplicateOf!==p.id||
    !/^ES-\d{3,}$/.test(p.id)||r.review?.complete!==false||r.review.viable!==false||
    r.review.version!==r.revision)return false
 const date=/^(20\d\d-\d\d-\d\d)-R\d{2}$/.exec(r.revision)?.[1]
 if(!date||!Number.isFinite(Date.parse(date))||!new Date(date).toISOString().startsWith(date))return false
 const stamp=new Date(date).toLocaleDateString('en-US',{timeZone:'UTC',dateStyle:'medium'})
 const local=r.links.filter(l=>l.url?.startsWith('/#'))
 return r.milestone==='Archived duplicate · '+stamp&&local.length===1&&local[0].url==='/#'+p.id
}

// An explicit archive marker resolves an event listing only. Require
// the same verified event, Eastern instant and one remaining live project.
// Never use this to alias votes, receipts, deliveries or audit records.
export function archivedMirrors(records,live){
 const resolved=new Map()
 for(const [code,rows] of overlappingEvents(records)){
  const active=rows.filter(r=>live.includes(r))
  if(active.length!==1||records.filter(r=>eventKey(r)===code).length!==rows.length)continue
  const p=active[0],end=easternCutoff(p.due)
  if(end===null)continue
  if(rows.every(r=>r===p||retired(r,p,code)&&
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
  // Display the revision with the decision packet first. Both stay held.
  if(eventKey(group[0])===wflKey)group.sort((a,b)=>Number(!!b.revision)-Number(!!a.revision))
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
  const root=resolved.get(eventKey(p))
  if(!root||root===p)continue
  if(!archives.has(root))archives.set(root,[])
  archives.get(root).push(p.id)
 }
 // Two parked screens can share one event row without changing
 // their decisions, revisions or the status of any live listing.
 const screens=parkedScreens(source.records)
 return {...source,records:source.records.map(p=>
  screens.has(p.id)?{...p,...screens.get(p.id)}:
  archives.has(p)?{...p,archivedProjects:archives.get(p)}:
  resolved.has(eventKey(p))?{...p,
   // Local navigation renders through archiveOf, never as a buyer URL.
   ...(p.stage==='Archived duplicate'?{links:p.links.filter(l=>l.url!=='/#'+p.duplicateOf)}:{}),
   groupedUnder:resolved.get(eventKey(p)).id,archiveOf:resolved.get(eventKey(p)).id}:
  held.has(p)?
  {...p,relatedProjects:held.get(p),groupedUnder:related.get(p)}:p)}
}
