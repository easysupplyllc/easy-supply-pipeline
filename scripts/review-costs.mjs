// Local only. node scripts/review-costs.mjs EVENT_FOLDER < private.json
// Compare mutually exclusive alternatives for ONE line and quantity using
// revisions.py output. No summation, approval, price release or probability inference.
// reviewDigest pins submitted evidence and economics, not reviewer identity.
// Regenerate it only when independently reviewing a changed scenario.
import {createHash} from 'node:crypto'
import {types} from 'node:util'
import {readFileSync,openSync,closeSync,fstatSync,lstatSync,constants} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {pathToFileURL} from 'node:url'
import {handlingBasis} from './release-cash.mjs'
import {rank} from './contribution.mjs'
import {compare} from './delivered.mjs'

const valid=x=>typeof x==='string'&&x.trim().length>0
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const instant=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x)&&
 Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x.replace('Z','.000Z')
const empty=x=>Array.isArray(x)&&!x.length
function canonical(x){
 if(Array.isArray(x))return x.map(canonical)
 if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]))
 return x
}
export function reviewDigest(context,option){
 const {scenario,evidence}=option
 return createHash('sha256').update(JSON.stringify(canonical({context,scenario,evidence}))).digest('hex')
}
function currentIssuer(c){
 const m=c?.matrix
 if(!hash(m?.event)||!hash(m.revision)||!valid(m.key)||!/^[a-f0-9]{24}$/.test(m.key)||
    ![m.blockers,m.stale,m.unclassified].every(empty)||!Array.isArray(m.rows)||!m.rows.length||
    !Array.isArray(m.controls)||!m.controls.length||new Set(m.controls).size!==m.controls.length||
    new Set(m.rows.map(r=>r.id)).size!==m.rows.length)return false
 const controls=m.rows.filter(r=>r.controlling===true)
 return controls.length===m.controls.length&&controls.every(r=>m.controls.includes(r.id))&&
  m.rows.every(r=>valid(r.id)&&hash(r.sha256)&&r.state==='matched'&&typeof r.controlling==='boolean')&&
  instant(c.reviewedAt)&&instant(c.deadline)&&c.deadline>c.reviewedAt&&valid(c.bidder)&&valid(c.lineId)&&
  valid(c.deadlineEvidence)&&m.controls.includes(c.deadlineSource)&&m.controls.includes(c.lineSource)
}
function current(c){
 return currentIssuer(c)&&valid(c.reference)&&Number.isSafeInteger(c.referenceCents)&&c.referenceCents>0
}
// Explicit opt-in. Each option must name its own independently reviewed
// movement basis, including when the supplier covers the whole shipment.
const mixed='individually reviewed movement terms'
function check(c,option){
 const {scenario:s,evidence:e,review}=option
 if(!hash(review?.digest)||review.digest!==reviewDigest(c,option)||review.verified!==true||
    review.at!==c.reviewedAt||!valid(review.evidence))return 'renew review'
 const {plan,line,route}=s
 if(!['domestic','import'].includes(route)||plan.route!==route)return 'verify route'
 const q=line[route]
 // A point-weighted cash schedule and a paid-release interval are different
 // bases. Every compared path must share the same explicit review horizon.
 if(Object.hasOwn(c,'cashUntil')||Object.hasOwn(plan,'cashFlow')){
  if(!Object.hasOwn(c,'cashUntil')||!plan.cashFlow||plan.cashFlow.until!==c.cashUntil||
     line.order<c.deadline.slice(0,10))return 'verify cash horizon'
 }
 if(line.revision!==c.matrix.revision||line.asOf!==c.reviewedAt.slice(0,10)||
    ['sku','destination','buyerPack','buyerUom','release','order','requiredBy'].some(k=>line[k]!==c[k])||
    e.lineId!==c.lineId||e.event!==c.matrix.event||e.key!==c.matrix.key||e.revision!==c.matrix.revision||
    e.line!==line.evidence||!valid(e.quote)||e.quote!==q?.evidence||!hash(e.quoteHash)||
    e.reference!==c.reference||e.reference!==line.reference?.evidence||c.referenceCents!==line.reference.cents||
    e.route!==route||e.path!==plan.path)return 'verify evidence'
 if(!instant(e.validUntil)||e.validUntil<c.deadline||!valid(e.bidderEvidence)||
    e.bidder!==c.bidder||e.bidderEligible!==true||e.skuEligible!==true||!valid(e.skuEvidence))return 'verify eligibility'
 // With separate originals, quoteHash pins the allocation document.
 // Each lot has a distinct, independently reviewed source. A supplier
 // cannot silently become a second qualifying partner or a credit line.
 if(q.separateQuotes){
  if(!Array.isArray(q.lots)||!plan.cashFlow)return 'verify lot sources'
  for(const lot of q.lots){
   const a=lot?.source
   if(!hash(a?.hash)||a.hash===e.quoteHash||a.hash===plan.cashFlow.facility?.hash||c.matrix.rows.some(r=>r.sha256===a.hash)||
      a.route!==route||a.path!==plan.path||a.bidder!==c.bidder||a.lineId!==c.lineId||
      a.event!==c.matrix.event||a.key!==c.matrix.key||a.sku!==line.sku||
      a.destination!==line.destination||a.buyerPack!==line.buyerPack||a.buyerUom!==line.buyerUom||
      a.partner!==e.partner||a.interchangeable!==true||!valid(a.interchangeabilityEvidence))
    return 'verify lot sources'
  }
 }
 if(Object.hasOwn(q,'supplierLimits')){
  if(!q.separateQuotes||!Array.isArray(q.supplierLimits)||q.supplierLimits.length>24||
     q.supplierLimits.some(a=>!hash(a?.hash)||a.hash===e.quoteHash||a.hash===plan.cashFlow?.facility?.hash||c.matrix.rows.some(r=>r.sha256===a.hash)||
      a.bidder!==c.bidder||a.event!==c.matrix.event||a.lineId!==c.lineId||a.key!==c.matrix.key||
      a.path!==plan.path||a.route!==route||a.partner!==e.partner))return 'verify supplier capacity'
 }
 if(plan.cashFlow&&Object.hasOwn(plan.cashFlow,'inventory')){
  const rows=plan.cashFlow.inventory
  if(!q.separateQuotes||!Array.isArray(rows)||rows.length!==q.lots.length||
     rows.some(a=>!hash(a?.hash)||a.hash===e.quoteHash||c.matrix.rows.some(r=>r.sha256===a.hash)))
   return 'verify inventory evidence'
 }
 if(Object.hasOwn(c,'expiryTreatment')||Object.hasOwn(plan.cashFlow??{},'disposal')){
  const terms=plan.cashFlow?.disposal
  if(c.expiryTreatment!=='priced removal'||!Array.isArray(terms)||terms.length>24||
     terms.some(d=>!hash(d?.hash)||d.hash===e.quoteHash||c.matrix.rows.some(r=>r.sha256===d.hash)))
   return 'verify disposal evidence'
 }
 if(Object.hasOwn(c,'storageTreatment')||Object.hasOwn(plan.cashFlow??{},'storage')){
  const terms=plan.cashFlow?.storage
  if(c.storageTreatment!=='priced overnight per lot'||!Array.isArray(terms)||terms.length>24||
     terms.some(d=>!d||[d.hash,...(Object.hasOwn(d,'settlement')?[d.settlement?.hash]:[])]
      .some(h=>!hash(h)||h===e.quoteHash||c.matrix.rows.some(r=>r.sha256===h))))
   return 'verify storage evidence'
 }
 if(Object.hasOwn(c,'handlingTreatment')||Object.hasOwn(plan.cashFlow??{},'handling')||Object.hasOwn(e,'handlingTreatment')){
  const terms=plan.cashFlow?.handling
  const basis=c.handlingTreatment===mixed?e.handlingTreatment:c.handlingTreatment
  if(!Array.isArray(terms)||!terms.length||terms.length>24||basis!==handlingBasis(terms)||
     Object.hasOwn(e,'handlingTreatment')&&e.handlingTreatment!==basis||
     terms.some(d=>!hash(d?.hash)||d.hash===e.quoteHash||c.matrix.rows.some(r=>r.sha256===d.hash)))
   return 'verify handling evidence'
 }
 if(plan.cashFlow?.facility){
  const f=plan.cashFlow.facility
  if(f.borrower!==c.bidder)return 'verify borrower'
  if(f.hash===e.quoteHash||c.matrix.rows.some(r=>r.sha256===f.hash))return 'verify facility evidence'
 }
 if(plan.path==='partner'&&(!valid(e.partner)||e.partner===c.bidder||!valid(e.partnerEvidence)||
    e.partnerEligible!==true||e.partnerAllowed!==true||!c.matrix.controls.includes(e.permissionSource)))return 'verify partner'
 if(plan.path==='direct'&&e.partner!=null)return 'verify direct path'
 return null
}
// Within a single line review, the same original cannot support different
// service inclusions, rates, labor or lot bindings. Hold all affected options,
// regardless of input order. Never serialize the conflicting terms in output.
function movementProofs(option){
 const {line,plan,route}=option.scenario
 const q=line[route],f=plan.cashFlow
 // Warehouse bills and pickup schedules can both apply without a
 // separately priced movement. Compare every independently sourced lot.
 // A single quote may support multiple pricing assumptions. It
 // cannot also be the independent allocation, capacity or service
 // document of a competing route on this line.
 if(!q.separateQuotes)return [[option.evidence.quoteHash,'supplier price']]
 const entries=[[option.evidence.quoteHash,'allocation',q.lots.map(l=>[l.id,l.source.hash,l.order,l.stockOn,l.quote.release])]]
 for(const lot of q.lots)entries.push([lot.source.hash,'quote',lot])
 for(const group of ['inventory','disposal','storage','handling'])
  for(const term of f[group]??[]){
   entries.push([term.hash,group,term])
   if(group==='storage'&&term.settlement)entries.push([term.settlement.hash,'calendar',term.settlement])
  }
 for(const cap of q.supplierLimits??[])entries.push([cap.hash,'capacity',cap])
 return entries.map(([key,kind,value])=>[key,JSON.stringify(canonical([kind,value]))])
}
// Financing may be present without handling schedules. Compare the
// independent facility terms across reviewed alternatives even then.
// One original cannot double as a supplier quote or service proof.
function fundingProofs(option){
 const {line,plan,route}=option.scenario
 const q=line[route],flow=plan.cashFlow
 const sources=[option.evidence.quoteHash]
 if(q.separateQuotes)for(const lot of q.lots)sources.push(lot.source.hash)
 for(const cap of q.supplierLimits??[])sources.push(cap.hash)
 for(const group of ['inventory','disposal','storage','handling'])
  for(const entry of flow?.[group]??[]){
   sources.push(entry.hash)
   if(group==='storage'&&entry.settlement)sources.push(entry.settlement.hash)
  }
 const uses=sources.map(h=>[h,null])
 if(flow?.facility)uses.push([flow.facility.hash,JSON.stringify(canonical(flow.facility))])
 return uses
}
export function compareReviewed({context,alternatives}){
 if(!Array.isArray(alternatives))throw Error('Expected alternatives')
 const out={reviewRequired:true,exclusive:true,modeled:[],unranked:[]}
 const evidence=new Map(),conflicts=new Set(),funding=new Map(),collisions=new Set()
 let ready=false
 try{ready=current(context)}catch{}
 alternatives.forEach((option,index)=>{
  try{
   const status=ready?check(context,option):'refresh issuer matrix'
   if(status){out.unranked.push({index,status});return}
   const result=rank([option.scenario])
   // Stage both sets before recording a single claim. A missing late
   // proof must not veto an independent option through an earlier hash.
   const funds=fundingProofs(option),movements=movementProofs(option)
   if([...funds,...movements].some(([key])=>!hash(key)))throw Error('Missing evidence')
   for(const [key,value] of funds){
    if(!funding.has(key))funding.set(key,{value,indices:[]})
    const proof=funding.get(key)
    proof.indices.push(index)
    if(proof.value!==value)collisions.add(proof)
   }
   for(const [key,value] of movements){
    if(!evidence.has(key))evidence.set(key,{value,indices:[]})
    const proof=evidence.get(key)
    proof.indices.push(index)
    if(proof.value!==value)conflicts.add(proof)
   }
   if(result.modeled.length)out.modeled.push({...result.modeled[0],index})
   else out.unranked.push({index,status:result.unranked[0].status})
  }catch{out.unranked.push({index,status:'verify inputs'})}
 })
 if(conflicts.size||collisions.size){
  const held=new Set(),finance=new Set()
  for(const proof of collisions)for(const i of proof.indices){held.add(i);finance.add(i)}
  for(const proof of conflicts)for(const i of proof.indices)held.add(i)
  out.modeled=out.modeled.filter(r=>!held.has(r.index))
  out.unranked=out.unranked.filter(r=>!held.has(r.index))
  for(const index of held)out.unranked.push({index,status:finance.has(index)?'resolve facility evidence conflict':'resolve movement evidence conflict'})
  out.unranked.sort((a,b)=>a.index-b.index)
 }
 out.modeled.sort((a,b)=>b.conservativeCentsPerHour-a.conservativeCentsPerHour||a.index-b.index)
 return out
}
// No file path from scenario data. Require the private event directory explicitly.
// Quotes are unmodified evidence files at quotes/<sha256> (no extension).
// A matching digest establishes byte identity only. Review and eligibility still apply.
function localBytes(path,current){
 if(!lstatSync(path).isFile())throw Error('Missing local evidence')
 // A path lookup can race withdrawal before an open, and descriptor
 // metadata can race a replacement before the first byte is consumed.
 if(current&&!current())throw Error('Changed review')
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
 try{
  if(current&&!current())throw Error('Changed review')
  const stat=fstatSync(fd)
  if(!stat.isFile()||!stat.size||stat.size>12000000)throw Error('Invalid local evidence')
  if(current&&!current())throw Error('Changed review')
  const bytes=readFileSync(fd)
  // The close callback must not restore a review withdrawn during read.
  if(bytes.length!==stat.size||current&&!current())throw Error('Changed evidence')
  return bytes
 }catch(error){
  // A failed descriptor check or read can also precede a restoration
  // on close. Observe the loss before the descriptor is released.
  if(current)current()
  throw error
 }finally{closeSync(fd)}
}
function confirmIssuer(folder,expected,read=localBytes,io){
 if(!folder||!(io?.stat??lstatSync)(folder).isDirectory())throw Error()
 const issuer=read(join(folder,'issuer.json'))
 const receipt=read(join(folder,'manifest.json'))
 if(!receipt.equals(read(join(folder,'attempt.json'))))throw Error()
 const script=fileURLToPath(new URL('./revisions.py',import.meta.url))
 const result=(io?.rebuild??execFileSync)('python3',['-I',script,folder],{input:issuer,timeout:15000,
  maxBuffer:2000000,stdio:['pipe','pipe','pipe']})
 const matrix=JSON.parse(result)
 if(JSON.stringify(canonical(matrix))!==JSON.stringify(canonical(expected))||
   !issuer.equals(read(join(folder,'issuer.json')))||
   !receipt.equals(read(join(folder,'manifest.json')))||
   !receipt.equals(read(join(folder,'attempt.json'))))throw Error()
}
export function compareLocal(folder,input){
 return compareEvidence(folder,input)
}
function compareEvidence(folder,input,session,read=localBytes,io){
 const file=io?.file??fileStamp,dirStamp=io?.directory??directoryStamp
 const {context,alternatives}=input
 const reject=status=>({reviewRequired:true,exclusive:true,modeled:[],unranked:alternatives.map((_,index)=>({index,status}))})
 let issuer
 try{
  issuer=issuerSnapshot(folder,read,io)
  confirmIssuer(folder,context.matrix,read,io)
 }catch{return reject('refresh local issuer matrix')}
 const result=compareReviewed(input)
 const dir=join(folder,'quotes')
 // Pin every dependency before reading the first quote. A shared original
 // has one snapshot across options, including when a replacement has the
 // same bytes. Finish all byte reads and closes before checking any pins.
 const claims=new Map(),proofs=new Map()
 let directory
 try{directory=dirStamp(dir)}catch{}
 for(const {index} of result.modeled){
  if(!directory)break
  const keys=fundingProofs(alternatives[index]).map(([key])=>key)
  claims.set(index,keys)
  for(const key of keys)if(!proofs.has(key)){
   try{
    if(!hash(key))throw Error()
    const path=join(dir,key)
    proofs.set(key,{path,stamp:file(path)})
   }catch{proofs.set(key,null)}
  }
 }
 // Pin price and settlement originals before reading any supplier
 // bytes. A later close can invalidate an earlier, otherwise valid path.
 if(session){
  const stresses=new Map()
  for(const {index} of result.modeled){
   const key=alternatives[index].evidence?.stress?.hash
   if(!hash(key)||stresses.has(key))continue
   try{stresses.set(key,file(join(dir,key)))}catch{stresses.set(key,null)}
  }
  session.issuer=issuer
  // Only the pool replay supplies an issuer sweep with a final
  // descriptor check. Pin the selected dependencies as private path
  // and stamp pairs before rechecking them alongside the bank files.
  if(io?.issuerSweep)session.pinSelected=index=>{
   const key=alternatives[index].evidence.stress.hash
   const terms=stresses.get(key),keys=claims.get(index)
   if(!terms||!directory||!keys)throw Error()
   const stamps=[[fileStamp,join(dir,key),terms],[directoryStamp,dir,directory]]
   for(const k of keys){
    const proof=proofs.get(k)
    if(!proof)throw Error()
    stamps.push([fileStamp,proof.path,proof.stamp])
   }
   return ()=>issuer()&&io.selectedSweep(stamps)
  }
  session.current=index=>{
   const key=alternatives[index].evidence.stress.hash
   if(!stresses.get(key)||file(join(dir,key))!==stresses.get(key))return 'verify sensitivity inputs'
   try{
    if(dirStamp(dir)===directory&&claims.get(index)?.every(k=>{
     const proof=proofs.get(k)
     return proof&&file(proof.path)===proof.stamp
    }))return
   }catch{}
   return 'verify local quote bytes'
  }
 }
 for(const [key,proof] of proofs)if(proof){
  try{
   if(createHash('sha256').update(read(proof.path)).digest('hex')===key)continue
  }catch{}
  proofs.set(key,null)
 }
 for(const [key,proof] of proofs)if(proof){
  try{if(file(proof.path)===proof.stamp)continue}catch{}
  proofs.set(key,null)
 }
 try{if(dirStamp(dir)!==directory)claims.clear()}catch{claims.clear()}
 try{if(!issuer())throw Error()}catch{return reject('refresh local issuer matrix')}
 result.modeled=result.modeled.filter(({index})=>{
  if(claims.get(index)?.every(key=>proofs.get(key)))return true
  result.unranked.push({index,status:'verify local quote bytes'})
  return false
 })
 result.unranked.sort((a,b)=>a.index-b.index)
 return result
}
// Offline planning for unresolved lines only. Supply local folders and
// independent per-line review pins separately from the requests. A pin
// covers the issuer matrix, demand and permission, never a supplier quote.
// Output positions only. No buyer text, price, combined quantities, RFQ,
// recipient or authorization to release anything.
export function requestDigest(request){
 return createHash('sha256').update(JSON.stringify(canonical(['private quote need v1',request]))).digest('hex')
}
export function groupQuoteNeeds(folders,requests,pins,now=new Date().toISOString().slice(0,19)+'Z'){
 return reviewNeeds(folders,requests,pins,now,[])
}
// Pin each request separately before its first proof read. A local
// withdrawal must not promote or invalidate an unrelated request.
function fileStamp(path){
 const s=lstatSync(path,{bigint:true})
 if(!s.isFile())throw Error()
 return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/')
}
function directoryStamp(path){
 const s=lstatSync(path,{bigint:true})
 if(!s.isDirectory())throw Error()
 return [s.dev,s.ino].join('/')
}
function issuerSnapshot(folder,read=localBytes,io){
 const file=io?.file??fileStamp,dirStamp=io?.directory??directoryStamp
 const directory=dirStamp(folder),files=new Map()
 const track=path=>files.set(path,file(path))
 for(const name of ['issuer.json','manifest.json','attempt.json'])track(join(folder,name))
 const manifest=JSON.parse(read(join(folder,'manifest.json')))
 if(!Array.isArray(manifest.documents))throw Error()
 for(const doc of manifest.documents){
  if(!hash(doc.sha256)||!['pdf','docx','xlsx','txt'].some(ext=>doc.file===doc.sha256+'.'+ext))throw Error()
  track(join(folder,doc.file))
 }
 if(Object.hasOwn(manifest,'resumedFrom')){
  if(!hash(manifest.resumedFrom))throw Error()
  track(join(folder,manifest.resumedFrom+'.receipt.json'))
 }
 // A cash replay has a private, fixed list of paths and stamps.
 // Nothing reads caller data between consecutive comparisons. Use
 // each post-I/O check as the precondition of the following stamp.
 if(io?.issuerSweep){
  const entries=[...files]
  return ()=>io.issuerSweep(folder,directory,entries)
 }
 return ()=>dirStamp(folder)===directory&&
  [...files].every(([path,stamp])=>file(path)===stamp)
}
function needSnapshot(folder,request,pin,additional=[],io,proofs){
 const read=io?.read??localBytes,file=io?.file??fileStamp,dirStamp=io?.directory??directoryStamp
 const dir=join(folder,'quotes'),directory=dirStamp(dir)
 const files=[request.specHash,request.termsHash,...additional].map(h=>{
  if(!hash(h))throw Error()
  const path=join(dir,h)
  const stamp=file(path)
  proofs?.push([path,stamp])
  return [path,stamp]
 })
 const issuer=issuerSnapshot(folder,read,io)
 return ()=>{
  try{
   return requestDigest(request)===pin&&issuer()&&dirStamp(dir)===directory&&
    files.every(([path,stamp])=>file(path)===stamp)
  }catch{return false}
 }
}
function reviewNeeds(folders,requests,pins,now,stable,io,proofs){
 const read=io?.read??localBytes,stat=io?.stat??lstatSync
 const result={reviewRequired:true,release:false,groups:[],held:[]}
 if(!instant(now)||![folders,requests,pins].every(Array.isArray)||!requests.length||requests.length>32||
    folders.length!==requests.length||pins.length!==requests.length)throw Error('Expected bounded private requests')
 const scopes=new Map(),counts=new Map(),invalid=new Set()
 const label=x=>valid(x)&&x===x.trim()&&x.length<=160&&!/[\x00-\x1f\x7f]/.test(x)
 const amount=n=>Number.isSafeInteger(n)&&n>0&&n<=1e9
 const scope=['supplier','manufacturer','sku','skuRevision','specHash','termsHash','bidder','path','partner','route',
  'pack','packUom','release','buyerUom','buyerPack','destination','order','requiredBy','currency']
 for(let i=0;i<requests.length;i++){
  try{
   const r=requests[i],folder=folders[i],m=r.matrix
   const id=JSON.stringify([m.event,r.lineId,r.supplier,r.route,r.path])
   counts.set(id,(counts.get(id)||0)+1)
   if(!exactKeys(r,[...scope,'matrix','lineId','lineSource','deadlineSource','deadline','deadlineEvidence',
         'reviewedAt','approved','permission','through','status','eligibility','partnerSource'])||
      !hash(pins[i])||requestDigest(r)!==pins[i]||r.status!=='quote needed'||r.approved!==true||
      !currentIssuer(r)||!label(r.permission)||!label(r.eligibility)||
      ![r.lineId,r.bidder,r.supplier,r.manufacturer,r.sku,r.skuRevision,r.packUom,r.buyerUom,r.destination].every(label)||
      !['domestic','import'].includes(r.route)||!['direct','partner'].includes(r.path)||
      (r.path==='partner'?(!label(r.partner)||!m.controls.includes(r.partnerSource)):r.partner!==null||r.partnerSource!==null)||
      r.currency!=='USD'||![r.pack,r.release,r.buyerPack].every(amount)||!Number.isSafeInteger(r.buyerPack*r.release)||
      !calendarDay(r.order)||!calendarDay(r.requiredBy)||r.order>r.requiredBy||r.order<r.deadline.slice(0,10)||
      !instant(r.through)||r.through<r.deadline||r.through.slice(0,10)<r.order||
      r.reviewedAt>now||now>=r.deadline||now.slice(0,10)!==r.reviewedAt.slice(0,10)||
      r.specHash===r.termsHash||!stat(folder).isDirectory()||!stat(join(folder,'quotes')).isDirectory())throw Error()
   stable[i]=needSnapshot(folder,r,pins[i],[],io,proofs?.[i])
   for(const h of [r.specHash,r.termsHash]){
    if(!hash(h)||createHash('sha256').update(read(join(folder,'quotes',h))).digest('hex')!==h)throw Error()
   }
   confirmIssuer(folder,m,read,io)
   const key=JSON.stringify(scope.map(k=>r[k]))
   if(!scopes.has(key))scopes.set(key,[])
   scopes.get(key).push({id,i})
  }catch{invalid.add(i)}
 }
 for(const rows of scopes.values()){
  const group=[]
  for(const {id,i} of rows){
   if(counts.get(id)!==1||!stable[i]())invalid.add(i)
   else group.push(i)
  }
  if(group.length)result.groups.push(group)
 }
 result.held=[...invalid].sort((a,b)=>a-b)
 return result
}

// Offline comparison of already reviewed SINGLE releases. Call with local
// event directories selected by the operator. Each line requires its own
// reviewed reuse grant. Never pool quantities, infer concurrent supply,
// copy an approval, select a seller or disclose identities in the result.
export function quoteOverlap(entries,now=new Date().toISOString().slice(0,19)+'Z'){
 return compareOverlap(entries,now,()=>true)
}
function compareOverlap(entries,now,bound,io,finish,retained=()=>true){
 const read=io?.read??localBytes,stat=io?.stat??lstatSync
 if(!instant(now)||!Array.isArray(entries)||!entries.length||entries.length>32)throw Error('Expected bounded quote review')
 // Pin originals before the first comparison. A later file read can
 // withdraw an earlier reply, even if the path has identical bytes.
 const candidates=[]
 const receipts=entries.map(entry=>{
  try{
   const {folder,option}=entry,g=option.evidence.reuse
   const initial=JSON.stringify(entry)
   const current=needSnapshot(folder,g,requestDigest(g),[option.evidence.quoteHash],io)
   return ()=>JSON.stringify(entry)===initial&&current()
  }catch{return ()=>false}
 })
 const groups=new Map(),proofs=new Map(),repeats=new Map(),held=[],shared=[]
 const pinned=(folder,hashValue)=>{
  if(!hash(hashValue))return false
  const dir=join(folder,'quotes')
  return stat(dir).isDirectory()&&createHash('sha256').update(read(join(dir,hashValue))).digest('hex')===hashValue
 }
 const exact=v=>valid(v)&&v===v.trim()&&v.length<=160
 entries.forEach(({folder,context:c,option:o},index)=>{
  try{
   const a=o.evidence,g=a.reuse,{line,route,plan}=o.scenario,q=line[route]
   // A fresh digest over a withdrawn offer does not restore it.
   // Limit shared comparisons to the reviewed single-release schemas
   // before recording any identities that can hold other lines.
   const partner=plan.path==='partner'
   if(!receipts[index]()||!bound(index)||!exactKeys(g,['event','revision','lineId','quoteHash','approved','sku','skuRevision','bidder','route','path',
        'supplier','manufacturer','pack','packUom','permission','use','through','specHash','termsHash',
        ...(partner||Object.hasOwn(g,'partner')?['partner']:[])])||
      !exactKeys(a,['event','key','revision','path','route','lineId','line','quote','quoteHash','reference','bidder',
        'bidderEligible','bidderEvidence','skuEligible','skuEvidence','validUntil','reuse',
        ...(partner?['partner','partnerEligible','partnerAllowed','partnerEvidence','permissionSource']:
         Object.hasOwn(a,'partner')?['partner']:[])])||
      !exactKeys(q,['sku','revision','destination','buyerPack','buyerUom','release','verified','evidence','currency',
        'packUom','pack','packCents','minimumPacks','maxPacks','costedPacks','exclusions','calendarDays','expires','costs'])||
      g.approved!==true||g.use!=='private comparison'||!exact(g.permission)||
      ![g.supplier,g.manufacturer,g.skuRevision].every(exact)||
      g.event!==c.matrix.event||g.revision!==c.matrix.revision||g.lineId!==c.lineId||
      g.quoteHash!==a.quoteHash||g.sku!==line.sku||g.bidder!==c.bidder||
      g.route!==route||g.path!==plan.path||g.partner!==a.partner||
      g.pack!==q.pack||g.packUom!==q.packUom||q.lots||!instant(g.through)||
      g.through<c.deadline||g.through.slice(0,10)<line.order||c.reviewedAt>now||now>=c.deadline||
      c.reviewedAt.slice(0,10)!==now.slice(0,10)||line.order<c.deadline.slice(0,10)||
      new Set([g.specHash,g.termsHash,a.quoteHash]).size!==3||
      !pinned(folder,g.specHash)||!pinned(folder,g.termsHash)||
      !compareEvidence(folder,{context:c,alternatives:[o]},undefined,read,io).modeled.length)throw Error()
   const basis=compare(line)[route]
   const scope=JSON.stringify([g.supplier,g.manufacturer,g.skuRevision,g.specHash,g.sku,
    g.bidder,g.route,g.path,g.partner,g.pack,g.packUom,line.destination,line.release,
    line.buyerPack,line.buyerUom,line.order,line.requiredBy])
   const terms=JSON.stringify([g.termsHash,q.currency,q.minimumPacks,q.maxPacks,q.costedPacks,
    q.calendarDays,q.expires,q.packCents,Object.entries(q.costs).sort(([a],[b])=>a.localeCompare(b))
     .map(([key,v])=>[key,v.cents,v.basis])])
   const identity=JSON.stringify([g.event,g.lineId,g.path,g.route,g.supplier])
   // Signed change per supplier pack before the planning margin is
   // crossed. No repricing of taxes, tiers or financing is assumed.
   const room=Math.floor(basis.targetUnitCents/2)*line.release-basis.deliveredCents
   if(!Number.isSafeInteger(room))throw Error()
   candidates.push({scope,index,identity,terms,hash:a.quoteHash,slackDays:basis.slackDays,
    packHeadroomCents:Math.floor(room/basis.packs)})
  }catch{held.push({index,status:'refresh line and grant'})}
 })
 // Only stable responses participate in conflict detection. Otherwise
 // a revoked offer could still force a hold on every valid sibling.
 // Finish all metadata and unanswered-request reads before building
 // any conflict set. A final lookup can invalidate an earlier line.
 const ready=candidates.filter(({index})=>{
  try{if(receipts[index]()&&bound(index))return true}catch{}
  held.push({index,status:'refresh line and grant'})
  return false
 })
 finish?.(ready.map(row=>row.index))
 for(const row of ready){
  const {index,scope,identity,terms,hash}=row
  if(!retained(index)){held.push({index,status:'refresh line and grant'});continue}
  if(!repeats.has(identity))repeats.set(identity,new Set())
  repeats.get(identity).add(index)
  if(!proofs.has(hash))proofs.set(hash,new Set())
  proofs.get(hash).add(JSON.stringify([scope,terms]))
  if(!groups.has(scope))groups.set(scope,[])
  groups.get(scope).push(row)
 }
 for(const rows of groups.values()){
  const conflict=rows.some(r=>repeats.get(r.identity).size!==1||proofs.get(r.hash).size!==1||
   r.hash!==rows[0].hash||r.terms!==rows[0].terms)
  if(conflict||rows.length<2){
   for(const {index} of rows)held.push({index,status:conflict?'resolve quote conflict':'separate review'})
  }else shared.push(rows.map(({index,slackDays,packHeadroomCents})=>({index,slackDays,packHeadroomCents})))
 }
 return {reviewRequired:true,release:false,shared,held:held.sort((a,b)=>a.index-b.index)}
}

// A partial response never closes the rest of a request group. Supply
// parallel arrays and null for both response and pin on unanswered lines.
// Pins come from separate reviews, never from the supplier response.
export function responseDigest(needPin,response){
 return createHash('sha256').update(JSON.stringify(canonical(['private quote response v1',needPin,response]))).digest('hex')
}
export function reviewQuoteResponses(folders,needs,pins,responses,responsePins,now=new Date().toISOString().slice(0,19)+'Z',explain=false){
 const stable=[]
 if(!Array.isArray(needs)||!needs.length||needs.length>32||
    ![folders,pins,responses,responsePins].every(rows=>Array.isArray(rows)&&rows.length===needs.length))
  throw Error('Expected one response slot per request')
 // Bind every line before the first issuer read. A different line's
 // proof can outlive an approval, even if the next operation restores
 // it. Keep withdrawals local and exclude them before conflict checks.
 const lost=new Set()
 const snapshot=i=>JSON.stringify([folders[i],needs[i],pins[i],responses[i],responsePins[i]])
 const original=Array.from({length:needs.length},(_,i)=>{
  try{return snapshot(i)}catch{lost.add(i)}
 })
 const observe=()=>{
  for(let i=0;i<original.length;i++){
   if(lost.has(i))continue
   try{if(snapshot(i)===original[i])continue}catch{}
   lost.add(i)
  }
  return true
 }
 const io=selectionIO(observe)
 // Preserve the individual original stamps even when two requests
 // refer to identical bytes in different folders.
 const proofFiles=needs.map(()=>[])
 // A quote can be replaced while an unanswered request is being
 // checked, before the first comparison opens the quote itself.
 const approvals=needs.map((_,i)=>{
  const folder=folders[i],need=pins[i],reply=responsePins[i],answer=responses[i]
  const same=()=>!lost.has(i)&&folder===folders[i]&&need===pins[i]&&reply===responsePins[i]
  if(answer===null&&reply===null)return ()=>same()&&responses[i]===null
  try{
   const key=answer.option.evidence.quoteHash
   if(!hash(key)||!hash(need)||!hash(reply)||responseDigest(need,answer)!==reply)throw Error()
   const dir=join(folder,'quotes'),path=join(dir,key)
   const root=io.directory(folder),directory=io.directory(dir),stamp=io.file(path)
   proofFiles[i].push([path,stamp])
   return ()=>same()&&responseDigest(need,responses[i])===reply&&io.directory(folder)===root&&
    io.directory(dir)===directory&&io.file(path)===stamp
  }catch{return ()=>false}
 })
 const pending=reviewNeeds(folders,needs,pins,now,stable,io,proofFiles)
 const reasons=new Map(pending.held.map(i=>[i,'renew request review']))
 const held=new Set(pending.held),entries=[],indices=[],unanswered=new Set()
 for(let i=0;i<needs.length;i++){
  if(held.has(i))continue
  const response=responses[i],r=needs[i]
  if(response===null&&responsePins[i]===null){unanswered.add(i);continue}
  try{
   const {context:c,option:o}=response,g=o.evidence.reuse
   if(!exactKeys(response,['context','option'])||!hash(responsePins[i])||
      responseDigest(pins[i],response)!==responsePins[i]||
      JSON.stringify(canonical(c.matrix))!==JSON.stringify(canonical(r.matrix))||
      c.reviewedAt<r.reviewedAt||g.through>r.through||
      ['lineId','bidder','lineSource','deadlineSource','deadline','deadlineEvidence','sku','buyerUom',
       'buyerPack','destination','release','order','requiredBy'].some(k=>c[k]!==r[k])||
      ['supplier','manufacturer','skuRevision','specHash','termsHash','path','route','pack','packUom'].some(k=>g[k]!==r[k])||
      (g.partner??null)!==r.partner||(o.evidence.permissionSource??null)!==r.partnerSource)throw Error()
   entries.push({folder:folders[i],context:c,option:o})
   indices.push(i)
  }catch{held.add(i);reasons.set(i,'verify response binding')}
 }
 const finish=(ready=[])=>{
  // A rename can occur on the last quote lookup, after a sibling
  // was checked. Watch each parent during this pass. Directory churn
  // triggers a bounded recheck of the original per-line pins, never
  // an assumption that every line in the directory was replaced.
  const parents=new Map()
  for(const i of [...unanswered,...ready.map(index=>indices[index])]){
   if(lost.has(i))continue
   const dir=join(folders[i],'quotes')
   if(!parents.has(dir))parents.set(dir,[])
   parents.get(dir).push(i)
  }
  const version=dir=>{
   try{
    const s=io.stat(dir,{bigint:true})
    if(s.isDirectory())return [s.dev,s.ino,s.mtimeNs,s.ctimeNs].join('/')
   }catch{}
  }
  const before=new Map()
  for(const dir of parents.keys())before.set(dir,version(dir))
  const check=i=>{
   if(lost.has(i))return
   try{if(stable[i]()&&approvals[i]())return}catch{}
   lost.add(i)
  }
  for(const index of ready)check(indices[index])
  // An unanswered line can lose its terms in place during a quote
  // check, with no change to the parent directory.
  for(const i of unanswered)check(i)
  // A pending lookup or a different directory's recovery follows
  // even the last reply. It can rewrite that quote in place without
  // touching its parent. Check one stamp against every original owner.
  const replies=ready.map(index=>indices[index])
  const participants=[...replies,...unanswered]
  const lastIndex=replies.at(-1)
  const last=!lost.has(lastIndex)&&proofFiles[lastIndex]?.[0]?.[0]
  const checkLast=()=>{
   if(!last)return
   let actual
   try{actual=io.file(last)}catch{}
   for(const i of participants){
    if(proofFiles[i].some(([path,stamp])=>path===last&&stamp!==actual))lost.add(i)
   }
  }
  if(unanswered.size)checkLast()
  const retry=[]
  for(const [dir,lines] of parents){
   const stamp=version(dir)
   if(!stamp||!before.get(dir))for(const i of lines)lost.add(i)
   else if(stamp!==before.get(dir)){
    before.set(dir,stamp)
    retry.push(...lines)
   }
  }
  // A sibling may rewrite a previously checked file in place. A
  // directory timestamp cannot detect that. Compare earlier proofs
  // once per distinct path, with each line's own original grant.
  const retrying=new Set(retry)
  // A successful last reply has already checked its quote after
  // every preceding sibling. A failed reply cannot vouch for a
  // shared path. This is a bounded cross-check, not a file lock.
  const verifyPaths=lines=>{
   const paths=new Map()
   for(const i of lines){
    if(lost.has(i))continue
    for(const [path,stamp] of proofFiles[i]){
     if(path===last)continue
     if(!paths.has(path))paths.set(path,[])
     paths.get(path).push([i,stamp])
    }
   }
   for(const [path,owners] of paths){
    let actual
    try{actual=io.file(path)}catch{}
    for(const [i,stamp] of owners)if(actual!==stamp)lost.add(i)
   }
   return paths.size
  }
  const checked=verifyPaths(replies.filter(i=>!retrying.has(i)))
  if(retry.length||checked){
   for(const i of retry)check(i)
   if(retry.length){
    // A replacement may coincide with an in-place edit in the
    // unanswered folder even if only the other parent changed.
    for(const i of unanswered)if(!retrying.has(i))check(i)
    // Recovery itself can rewrite a previously checked sibling's
    // terms, specification or quote without touching its directory.
    // Check both sets of owners after the last recovery read.
    verifyPaths(participants)
    checkLast()
   }
   // Repeated changes during recovery are ambiguous. Check even the
   // parents that were quiet on the first pass, without looping.
   for(const [dir,lines] of parents){
    if(version(dir)!==before.get(dir))for(const i of lines)lost.add(i)
   }
  }
 }
 const separate=[],shared=[]
 if(entries.length){
  const compared=compareOverlap(entries,now,index=>{
   const i=indices[index]
   return stable[i]()&&approvals[i]()&&requestDigest(needs[i])===pins[i]
  },io,finish,index=>!lost.has(indices[index]))
  for(const {index,status} of compared.held){
   if(status==='separate review')separate.push(indices[index])
   else{held.add(indices[index]);reasons.set(indices[index],status)}
  }
  for(const group of compared.shared)shared.push(group.map(({index})=>indices[index]))
 }else finish()
 for(const i of unanswered)if(lost.has(i)){
  held.add(i)
  reasons.set(i,'renew request review')
 }
 const remaining=pending.groups.map(group=>group.filter(i=>unanswered.has(i)&&!held.has(i))).filter(group=>group.length)
 const positions=[...held].sort((a,b)=>a-b)
 // Optional fixed reason labels. Do not disclose responses, prices,
 // individual grant text or identities, even for an unbound reply.
 return {reviewRequired:true,release:false,remaining,separate,shared,held:positions,
  ...(explain===true?{checks:positions.map(index=>({index,status:reasons.get(index)}))}:{})}
}

// Single paid release only. Same horizon for every price and route. Each
// allocation is a reviewed subset of available cash, never assumed credit.
// Model every debit before any same-day collection. No financing, buyer deposits,
// unreconciled receipts, revenue recognition or reuse of baseline probabilities.
const calendarDay=d=>typeof d==='string'&&instant(d+'T00:00:00Z')
// Either one payment of all delivered costs or a complete allocation of
// each expense across reviewed supplier debits. The supplier schedule
// cannot also include pursuit, returns, financing or buyer payments.
function supplierPayments(s,line,plan,basis,point,until){
 const split=Object.hasOwn(s,'supplierDebits')
 if(split===Object.hasOwn(s,'supplierOn'))throw Error()
 const eligible=d=>calendarDay(d)&&d>=line.order&&d<=until
 if(!split){
  if(!eligible(s.supplierOn))throw Error()
  return [[s.supplierOn,BigInt(basis.deliveredCents)+BigInt(point.additionalDeliveredCents)]]
 }
 const rows=s.supplierDebits
 if(!Array.isArray(rows)||rows.length<2||rows.length>24)throw Error()
 const q=line[plan.route],remaining=new Map([
  ['goods',BigInt(basis.packs)*BigInt(q.packCents)],
  ['increment',BigInt(point.additionalDeliveredCents)]
 ])
 for(const [name,cost] of Object.entries(q.costs))
  if(!['bid','sample'].includes(name)&&cost.basis==='additional')remaining.set(name,BigInt(cost.cents))
 const ids=new Set(),payments=[]
 for(const r of rows){
  if(r?.verified!==true||!valid(r.evidence)||typeof r.id!=='string'||!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(r.id)||
     ids.has(r.id)||!eligible(r.on)||!Number.isSafeInteger(r.cents)||r.cents<=0||
     !r.allocations||typeof r.allocations!=='object'||Array.isArray(r.allocations)||
     Object.keys(r).some(k=>!['id','verified','evidence','on','cents','allocations'].includes(k)))throw Error()
  ids.add(r.id)
  let total=0n
  for(const [name,value] of Object.entries(r.allocations)){
   if(!remaining.has(name)||!Number.isSafeInteger(value)||value<=0||BigInt(value)>remaining.get(name))throw Error()
   total+=BigInt(value)
   remaining.set(name,remaining.get(name)-BigInt(value))
  }
  if(total!==BigInt(r.cents))throw Error()
  payments.push([r.on,total])
 }
 if([...remaining.values()].some(n=>n!==0n))throw Error()
 return payments
}
// One extended line, fully paid by the horizon. Reconcile individual
// installments against the rounded extension, never a rounded unit price.
// Keep IDs, source references and raw evidence private.
function buyerPayments(s,line,until,revenue){
 const eligible=d=>calendarDay(d)&&d>=line.requiredBy&&d<=until
 if(!Object.hasOwn(s,'buyerReceipts')){
  if(s.basis!=='single full USD receipt, own cash'||!eligible(s.collectedOn))throw Error()
  return new Map([[s.collectedOn,revenue]])
 }
 const rows=s.buyerReceipts
 if(s.basis!=='full USD installments, own cash'||'collectedOn' in s||
    !Array.isArray(rows)||rows.length<2||rows.length>24)throw Error()
 const ids=new Set(),credits=new Map()
 let remaining=revenue
 for(const r of rows){
  if(r?.verified!==true||!valid(r.evidence)||r.source!==s.source||r.price!==s.price||
     typeof r.id!=='string'||!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(r.id)||ids.has(r.id)||
     !eligible(r.on)||!Number.isSafeInteger(r.cents)||r.cents<=0||
     Object.keys(r).some(k=>!['id','source','price','verified','evidence','on','cents'].includes(k)))throw Error()
  ids.add(r.id)
  remaining-=BigInt(r.cents)
  if(remaining<0n)throw Error()
  credits.set(r.on,(credits.get(r.on)??0n)+BigInt(r.cents))
 }
 if(remaining!==0n)throw Error()
 return credits
}
// Reconcile each installment independently before combining same-day cash.
// IDs are unique across the entire scenario, including on-time receipts.
function datedCredits(r,cents,until,ids,credits){
 if(!Array.isArray(r.tranches)||r.tranches.length>24)throw Error()
 let remaining=cents,delayed=0n,centDays=0n
 for(const t of r.tranches){
  if(t?.verified!==true||!valid(t.evidence)||t.installment!==r.id||
     typeof t.id!=='string'||!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(t.id)||ids.has(t.id)||
     !calendarDay(t.receivedOn)||t.receivedOn<r.on||t.receivedOn>until||
     !Number.isSafeInteger(t.cents)||t.cents<=0||
     Object.keys(t).some(k=>!['id','installment','verified','evidence','receivedOn','cents'].includes(k)))throw Error()
  ids.add(t.id)
  const amount=BigInt(t.cents)
  remaining-=amount
  if(remaining<0n)throw Error()
  credits.set(t.receivedOn,(credits.get(t.receivedOn)??0n)+amount)
  if(t.receivedOn!==r.on)delayed+=amount
  centDays+=amount*BigInt((Date.parse(t.receivedOn)-Date.parse(r.on))/86400000)
 }
 if(remaining!==0n)throw Error()
 return {delayed,centDays}
}
// Timing only. Bind every installment to its reviewed due date and cents.
// A delay cannot alter face value, assume recovery of losses, or borrow funds.
function delayedReceipts(s,until,safe){
 const d=s.collectionDelay
 if(!s.buyerReceipts||'collectionDownside' in s||d?.verified!==true||!valid(d.evidence)||
    d.price!==s.price||d.source!==s.source||d.until!==until||
    !Array.isArray(d.rows)||d.rows.length!==s.buyerReceipts.length||
    Object.keys(d).some(k=>!['verified','evidence','price','source','until','rows'].includes(k)))throw Error()
 const due=new Map(s.buyerReceipts.map(r=>[r.id,r])),credits=new Map()
 const split=d.rows.some(r=>r&&Object.hasOwn(r,'tranches')),ids=new Set()
 const fields=['id','verified','evidence','on','scheduledCents',split?'tranches':'receivedOn']
 let delayed=0n,centDays=0n
 for(const r of d.rows){
  const original=due.get(r?.id)
  if(!original||r.verified!==true||!valid(r.evidence)||r.on!==original.on||
     r.scheduledCents!==original.cents||Object.keys(r).some(k=>!fields.includes(k)))throw Error()
  due.delete(r.id)
  const cents=BigInt(original.cents)
  if(split){
   const totals=datedCredits(r,cents,until,ids,credits)
   delayed+=totals.delayed
   centDays+=totals.centDays
   continue
  }
  if(!calendarDay(r.receivedOn)||r.receivedOn<original.on||r.receivedOn>until)throw Error()
  credits.set(r.receivedOn,(credits.get(r.receivedOn)??0n)+cents)
  if(r.receivedOn!==original.on){
   delayed+=cents
   centDays+=cents*BigInt((Date.parse(r.receivedOn)-Date.parse(original.on))/86400000)
  }
 }
 if(due.size||!delayed)throw Error()
 return {credits,...(split?{trancheCount:ids.size}:{}),delayedCents:safe(delayed),delayCentDays:safe(centDays)}
}
function settlementAt(point,context,line,plan,basis,cost,revenue,safe,record){
 const s=point.settlement,until=context.priceGrid.settleThrough
 if(!s||s.verified!==true||!valid(s.evidence)||s.price!==point.price||
    !context.matrix.controls.includes(s.source)||
    Object.keys(s).some(k=>!['verified','evidence','price','source','basis','availableCents',
     'pursuitOn','supplierOn','supplierDebits','returnOn','collectedOn','receiptCents','buyerReceipts','collectionDownside','collectionDelay'].includes(k))||
    !Number.isSafeInteger(s.availableCents)||s.availableCents<0||s.availableCents>plan.availableCents||
    s.receiptCents!==safe(revenue)||
    ![s.pursuitOn,s.returnOn,until].every(calendarDay)||
    s.pursuitOn<line.asOf||s.pursuitOn>context.deadline.slice(0,10)||
    s.returnOn<line.requiredBy||s.returnOn>until)throw Error()
 const credits=buyerPayments(s,line,until,revenue)
 // Preserve the reviewed debit identities before aggregating same-day cash.
 const debits=new Map(),charges=[]
 function charge(id,on,cents){
  charges.push({id,on,cents})
  debits.set(on,(debits.get(on)??0n)+cents)
 }
 charge('pursuit',s.pursuitOn,BigInt(basis.sampleCents)+BigInt(basis.bidCents))
 for(const [i,[on,cents]] of supplierPayments(s,line,plan,basis,point,until).entries()){
  charge(s.supplierDebits?'supplier:'+s.supplierDebits[i].id:'supplier',on,cents)
 }
 charge('returns',s.returnOn,BigInt(plan.returnLossCents))
 record?.({debits,charges,scheduled:credits,installments:s.buyerReceipts})
 const base=liquidity(s,line,credits,debits,until,revenue,cost,safe)
 if(Object.hasOwn(s,'collectionDelay')){
  const {credits:late,...delay}=delayedReceipts(s,until,safe)
  record?.({delay:late})
  return {...base,collectionDelay:{...liquidity(s,line,late,debits,until,revenue,cost,safe),...delay}}
 }
 if(!Object.hasOwn(s,'collectionDownside'))return base
 // A second, mutually exclusive view of the same reviewed installments.
 // Every receipt must be accounted for, even when unchanged or fully lost.
 // Never offset uncollected balances with a later recovery or a loan.
 const d=s.collectionDownside
 if(!s.buyerReceipts||d?.verified!==true||!valid(d.evidence)||d.source!==s.source||
    d.price!==s.price||d.until!==until||!Array.isArray(d.rows)||d.rows.length!==s.buyerReceipts.length||
    Object.keys(d).some(k=>!['verified','evidence','price','source','until','rows'].includes(k)))throw Error()
 const due=new Map(s.buyerReceipts.map(r=>[r.id,r])),reduced=new Map()
 // With dated collections every row must specify its own reviewed cash
 // flows, including an explicit empty list for a total loss. Never fill
 // gaps with the scheduled date or move money between installments.
 const dated=d.rows.some(r=>r&&Object.hasOwn(r,'tranches'))
 const ids=new Set()
 let collected=0n,centDays=0n
 for(const r of d.rows){
  const scheduled=due.get(r?.id)
  if(!scheduled||r.verified!==true||!valid(r.evidence)||r.on!==scheduled.on||
     r.scheduledCents!==scheduled.cents||!Number.isSafeInteger(r.collectedCents)||
     r.collectedCents<0||r.collectedCents>scheduled.cents||
     Object.keys(r).some(k=>!['id','verified','evidence','on','scheduledCents','collectedCents','tranches'].includes(k)))throw Error()
  due.delete(r.id)
  const cents=BigInt(r.collectedCents)
  if(dated){
   centDays+=datedCredits(r,cents,until,ids,reduced).centDays
  }else if(cents)reduced.set(r.on,(reduced.get(r.on)??0n)+cents)
  collected+=cents
 }
 if(due.size||collected>=revenue)throw Error()
 const net=collected-BigInt(cost.cashRequiredCents),rate=net*60n,minutes=BigInt(cost.minutes)
 record?.({downside:reduced})
 return {...base,collectionDownside:{
  ...liquidity(s,line,reduced,debits,until,collected,cost,safe),
  ...(dated?{trancheCount:ids.size,delayCentDays:safe(centDays)}:{}),
  collectedCents:safe(collected),uncollectedCents:safe(revenue-collected),
  netCashCents:safe(net),cashCentsPerHour:safe(rate/minutes-(rate%minutes<0n?1n:0n))}}
}
function liquidity(s,line,credits,debits,until,revenue,cost,safe){
 const funds=BigInt(s.availableCents)
 let previous=line.asOf,balance=0n,peak=0n,exposure=0n,shortOn=null
 for(const date of [...new Set([...debits.keys(),...credits.keys(),until])].sort()){
  if(balance<0n)exposure-=balance*BigInt((Date.parse(date)-Date.parse(previous))/86400000)
  previous=date
  balance-=debits.get(date)??0n
  if(-balance>peak)peak=-balance
  if(peak>funds)shortOn??=date
  balance+=credits.get(date)??0n
 }
 if(balance!==revenue-BigInt(cost.cashRequiredCents))throw Error()
 return {until,collectedOn:[...credits.keys()].sort().at(-1)??null,
  ...(s.buyerReceipts?{installments:s.buyerReceipts.length}:{}),availableCents:s.availableCents,peakCents:safe(peak),
  cashRoomCents:safe(funds-peak),shortOn,shortfallCents:safe(peak>funds?peak-funds:0n),
  exposureCentDays:safe(exposure),endingCashCents:safe(funds+balance)}
}

// Per-price terms are additive to the reviewed baseline. No interpolation,
// inherited defaults, mixed fixed terms or partial grids. All points refer to
// the same release. Every increment (including zero) needs explicit review.
function priceCosts(t,grid){
 const validCosts=x=>[x.additionalDeliveredCents,x.additionalMinutes].every(v=>Number.isSafeInteger(v)&&v>=0)
 const timed=Object.hasOwn(grid,'settleThrough')
 if(Object.keys(t).some(k=>!['verified','event','revision','lineId','at','route','path','partner','bidder',
    'quoteHash','fixedAcrossPrices','prices','baseline','additionalDeliveredCents','additionalMinutes',
    'evidence','points'].includes(k)))throw Error()
 if(t.fixedAcrossPrices===true){
  if(timed)throw Error()
  if('points' in t||!validCosts(t))throw Error()
  return grid.prices.map(()=>t)
 }
 if(t.fixedAcrossPrices!==false||'additionalDeliveredCents' in t||'additionalMinutes' in t||
    !Array.isArray(t.points)||t.points.length!==grid.prices.length)throw Error()
 for(const [i,p] of t.points.entries()){
  if(p?.verified!==true||!valid(p.evidence)||p.price!==grid.prices[i]||
     Object.hasOwn(p,'settlement')!==timed||Object.keys(p).length!==(timed?6:5)||!validCosts(p))throw Error()
 }
 return t.points
}

// Private conditional sensitivity, separate from the default probability ranking.
// node scripts/review-costs.mjs EVENT_FOLDER --sensitivity < private.json
// Existing same-day reviewed baseline required. One fully paid release,
// no lots or financing. Never project baseline odds to other prices.
// context.priceGrid and evidence.stress are pinned by each reviewDigest.
// Each stress original is the exact UTF-8 JSON of its terms, in quotes/<hash>.
export function sensitivityLocal(folder,input,now=new Date().toISOString().slice(0,19)+'Z'){
 return evaluateSensitivity(folder,input,now)
}
function evaluateSensitivity(folder,input,now,capture,session={},io){
 const read=io?.read??localBytes
 const {context:c,alternatives}=input
 if(!Array.isArray(alternatives)||!alternatives.length||alternatives.length>24)throw Error('Review alternatives')
 const out={reviewRequired:true,release:false,exclusive:true,conditional:[],held:[]}
 const grid=c?.priceGrid
 const reject=()=>({...out,held:alternatives.map((_,index)=>({index,status:'review buyer rule'}))})
 if(!instant(now)||!instant(c?.reviewedAt)||!instant(c.deadline)||now<c.reviewedAt||now>=c.deadline||
    now.slice(0,10)!==c.reviewedAt.slice(0,10)||c.order<c.deadline.slice(0,10)||
    grid?.verified!==true||grid.currency!=='USD'||!valid(grid.evidence)||
    !Array.isArray(c.matrix?.controls)||!c.matrix.controls.includes(grid.source)||
    ![2,3,4].includes(grid.decimals)||!['half up','truncate'].includes(grid.extension)||
    !Array.isArray(grid.prices)||grid.prices.length<2||grid.prices.length>16||
    new Set(grid.prices).size!==grid.prices.length)return reject()
 const divisor=10n**BigInt(grid.decimals-2)
 const syntax=new RegExp('^(?:0|[1-9][0-9]{0,8})\\.[0-9]{'+grid.decimals+'}$')
 if(grid.prices.some(p=>typeof p!=='string'||!syntax.test(p)||!BigInt(p.replace('.',''))))return reject()
 const base=compareEvidence(folder,input,session,read,io)
 out.held.push(...base.unranked)
 const quotes=new Map(),conflicts=new Set()
 const safe=n=>{
  if(!Number.isSafeInteger(Number(n)))throw Error()
  return Number(n)
 }
 for(const {index,route,path} of base.modeled){
  try{
   const {scenario:{line,plan},evidence:e}=alternatives[index]
   const q=line[route],s=e.stress
   if(['settlement','collectionDownside','collectionDelay','tranches','supplierDebits','supplierOn','buyerReceipts','collectedOn','receiptCents','facility','financing','draws','financeCents'].some(k=>k in plan||k in q||k in grid)||
      'commitment' in plan||'cashFlow' in plan||'lots' in q||!hash(s?.hash)||s.hash===e.quoteHash||
      c.matrix.rows.some(r=>[s.hash,e.quoteHash].includes(r.sha256)))throw Error()
   const bytes=read(join(folder,'quotes',s.hash))
   if(createHash('sha256').update(bytes).digest('hex')!==s.hash)throw Error()
   const t=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(bytes))
   const {stress,...evidence}=e
   if(t.baseline!==reviewDigest(c,{scenario:alternatives[index].scenario,evidence}))throw Error()
   if(t.verified!==true||!valid(t.evidence)||t.at!==c.reviewedAt||t.event!==c.matrix.event||
      t.revision!==c.matrix.revision||t.lineId!==c.lineId||t.route!==route||t.path!==path||
      t.partner!==e.partner||t.quoteHash!==e.quoteHash||t.bidder!==c.bidder||
      JSON.stringify(t.prices)!==JSON.stringify(grid.prices))throw Error()
   const costs=priceCosts(t,grid)
   const original=JSON.stringify(canonical(q))
   if(quotes.has(e.quoteHash)&&quotes.get(e.quoteHash)!==original)conflicts.add(e.quoteHash)
   quotes.set(e.quoteHash,original)
   const basis=compare(line)[route]
   const burden=term=>{
    const landed=BigInt(basis.deliveredCents)+BigInt(term.additionalDeliveredCents)
    const cash=landed+BigInt(plan.returnLossCents)+BigInt(basis.sampleCents)+BigInt(basis.bidCents)
    const minutes=BigInt(plan.pursuitMinutes)+BigInt(plan.fulfillmentMinutes)+BigInt(term.additionalMinutes)
    return {minutes:safe(minutes),deliveredCents:safe(landed),cashRequiredCents:safe(cash),
     cashRoomCents:safe(BigInt(plan.availableCents)-cash)}
   }
   const fixed=t.fixedAcrossPrices?burden(t):null
   const points=grid.prices.map((price,point)=>{
    const cost=fixed??burden(costs[point])
    const landed=BigInt(cost.deliveredCents),cash=BigInt(cost.cashRequiredCents),minutes=BigInt(cost.minutes)
    const amount=BigInt(price.replace('.',''))*BigInt(line.release)
    const revenue=(amount+(grid.extension==='half up'?divisor/2n:0n))/divisor
    if(!revenue)throw Error()
    // Keep legacy undated outputs unchanged. A dated point distinguishes
    // total expenses from peak cash required after earlier collections.
    let amounts=fixed?{}:cost
    if(Object.hasOwn(grid,'settleThrough')){
     const settlement=settlementAt(costs[point],c,line,plan,basis,cost,revenue,safe,
      capture&&((flows)=>capture(index,point,flows)))
     amounts={minutes:cost.minutes,deliveredCents:cost.deliveredCents,totalOutCents:cost.cashRequiredCents,settlement}
    }
    const net=revenue-cash
    // Round only the extended line. Floor negative hourly rates as well.
    const rate=net*60n
    return {point,...amounts,extendedCents:safe(revenue),grossCents:safe(revenue-landed),
     marginRoomCents:safe(revenue/2n-landed),netCents:safe(net),
     centsPerHour:safe(rate/minutes-(rate%minutes<0n?1n:0n))}
   })
   out.conditional.push({index,route,path,...(fixed??{fixedAcrossPrices:false}),points})
  }catch{out.held.push({index,status:'verify sensitivity inputs'})}
 }
 out.conditional=out.conditional.filter(({index})=>{
  let status
  if(conflicts.has(alternatives[index].evidence.quoteHash))status='resolve quote conflict'
  else try{status=session.current(index)}catch{status='verify sensitivity inputs'}
  if(!status)return true
  out.held.push({index,status})
  return false
 })
 if(session.issuer){
  try{if(!session.issuer())throw Error()}catch{
   return {...out,conditional:[],held:alternatives.map((_,index)=>({index,status:'refresh local issuer matrix'}))}
  }
 }
 for(const list of [out.conditional,out.held])list.sort((a,b)=>a.index-b.index)
 return out
}

// Offline only. One independently reviewed price and collection case per
// distinct event. Pass trusted event directories separately, in review order.
// The shared balance is unencumbered own cash after outside commitments.
// A receipt can restore deployed capital but its surplus stays with that event.
// The digest covers the pool and ordered selections, never reviewer identity.
export function poolDigest(pool){
 return createHash('sha256').update(JSON.stringify(canonical(pool))).digest('hex')
}
// --reserved CASH_FOLDER EVENT_FOLDER ... uses gross opening cash. Keep
// statement and outside-obligation evidence in CASH_FOLDER/<sha256>.
// An expense consumes funds through the horizon. A hold restores only its
// original principal, after every debit on its documented release day.
// Exact proof hashes bind reviewed facts, not reviewer identity or solvency.
const exactKeys=(o,keys)=>o&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
// Keep the statement and its supporting bank files stable across the
// entire replay, including any follow-up windows read after the close.
function cashEvidence(folder,seen,current,unchanged){
 const directory=lstatSync(folder,{bigint:true})
 if(!directory.isDirectory()||!unchanged())throw Error()
 const files=new Map()
 function proof(h){
  if(!hash(h)||seen.has(h)||!current())throw Error()
  const path=join(folder,h)
  files.set(path,fileStamp(path))
  // Opening a later statement can coincide with a change to a
  // different principal's earlier proof. Check before reading any
  // bytes, after reading and after close, even for equal replacements.
  const intact=()=>{
   if(!current())return false
   // Check scope between individual lookups, even inside one sweep.
   verify()
   return true
  }
  // A stamp for this statement is not confirmation of any earlier
  // statement. Stop before the next lookup if this one invalidated it.
  if(!intact())throw Error()
  const bytes=localBytes(path,intact)
  if(!intact()||createHash('sha256').update(bytes).digest('hex')!==h)throw Error()
  seen.add(h)
 }
 function verify(){
  const end=lstatSync(folder,{bigint:true})
  if(!end.isDirectory()||end.ino!==directory.ino||end.dev!==directory.dev||!unchanged())throw Error()
  for(const [path,before] of files)if(fileStamp(path)!==before||!unchanged())throw Error()
 }
 return {proof,verify}
}
function outsideSchedule(pool,proof,dates){
 const {opening,obligations}=pool
 if(!exactKeys(opening,['verified','at','cents','hash'])||opening.verified!==true||opening.at!==pool.at||
    !Number.isSafeInteger(opening.cents)||opening.cents<0||
    !Array.isArray(obligations)||!obligations.length||obligations.length>32)throw Error()
 proof(opening.hash)
 const ids=new Set(),credits=new Map(),debits=new Map()
 const post=(map,on,cents)=>{
  if(!calendarDay(on)||on<pool.at.slice(0,10)||on>pool.until)throw Error()
  dates.add(on)
  map.set(on,(map.get(on)??0n)+BigInt(cents))
 }
 for(const row of obligations){
  if(!exactKeys(row,['id','hash','on','cents','kind','releaseOn','verified','outsideSelections'])||
     row.verified!==true||row.outsideSelections!==true||!Number.isSafeInteger(row.cents)||row.cents<=0||
     typeof row.id!=='string'||!/^[A-Z0-9][A-Z0-9-]{0,47}$/.test(row.id)||ids.has(row.id))throw Error()
  ids.add(row.id)
  proof(row.hash)
  post(debits,row.on,row.cents)
  if(row.kind==='hold'){
   if(!calendarDay(row.releaseOn)||row.releaseOn<row.on)throw Error()
   // Beyond the modeled period no cash comes back.
   if(row.releaseOn<=pool.until)post(credits,row.releaseOn,row.cents)
  }else if(row.kind!=='expense'||row.releaseOn!==null)throw Error()
 }
 return {credits,debits,balance:0n}
}
export function concurrentCashLocal(folders,input,now=new Date().toISOString().slice(0,19)+'Z',cashFolder){
 return runPool(folders,input,now,cashFolder)
}
// Re-encoding the entire statement after every individual file stamp
// dominates large mutable replays. Pin the shape, reference and value of
// every plain JSON member once, including nested arrays. Check all pins
// at each boundary. A replaced subtree also interrupts the review.
function requestGuard(root){
 const seen=new Set(),pins=[],stack=[root]
 while(stack.length){
  const obj=stack.pop()
  if(!obj||typeof obj!=='object'||seen.has(obj))continue
  seen.add(obj)
  const array=Array.isArray(obj),proto=array?Array.prototype:Object.prototype
  if(types.isProxy(obj)||Object.getPrototypeOf(obj)!==proto||'toJSON' in obj)throw Error()
  const keys=Object.keys(obj),values=[]
  if(array&&keys.length!==obj.length)throw Error()
  for(const key of keys){
   const descriptor=Object.getOwnPropertyDescriptor(obj,key)
   if(!Object.hasOwn(descriptor,'value')||array&&String(values.length)!==key)throw Error()
   const value=descriptor.value
   values.push(value)
   if(value&&typeof value==='object')stack.push(value)
  }
  // Only this object's own data descriptors become immutable.
  // Children were queued above and retain their own checks. Preserve
  // strict inequality for NaN and watch inherited serializers even on
  // frozen objects. Sealed objects can still contain writable data.
  if(Object.isFrozen(obj)&&!values.some(Number.isNaN))pins.push({obj,proto})
  else pins.push({obj,proto,keys,values})
 }
 return ()=>{
  for(const {obj,proto,keys,values} of pins){
   if(Object.getPrototypeOf(obj)!==proto||'toJSON' in obj)return false
   if(!keys)continue
   const now=Object.keys(obj)
   if(now.length!==keys.length||Array.isArray(obj)&&obj.length!==keys.length)return false
   // An enumerable data property can become an accessor without
   // changing its name or apparent value. Do not call it, even if
   // cleanup will restore the original descriptor after this check.
   for(let i=0;i<keys.length;i++){
    if(now[i]!==keys[i])return false
    const current=Object.getOwnPropertyDescriptor(obj,keys[i])
    if(!current||!Object.hasOwn(current,'value')||current.value!==values[i])return false
   }
  }
  return true
 }
}
// Do not let per-alternative error handling resume IO after a withdrawal.
// The descriptor still closes normally. The outer review stays held.
function selectionIO(current){
 const guard=fn=>(...args)=>{
  if(!current())throw Error()
  try{return fn(...args)}finally{if(!current())throw Error()}
 }
 return {file:guard(fileStamp),directory:guard(directoryStamp),stat:guard(lstatSync),
  rebuild:guard(execFileSync),read:guard(path=>localBytes(path,current))}
}
function runPool(folders,input,now,cashFolder,capture,scope=input){
 const hold={reviewRequired:true,release:false,status:'verify concurrent cash'}
 const exact=exactKeys
 try{
  if(!exact(input,['pool','review','entries']))return hold
  const {pool,review,entries}=input
  const reserved=cashFolder!==undefined
  const funding=reserved?['opening','obligations']:['availableCents']
  const basis=reserved?'gross own cash before outside obligations':'unencumbered own cash, independent releases'
  if(!Array.isArray(entries)||entries.length<2||entries.length>12||
     !Array.isArray(folders)||folders.length!==entries.length||
     !exact(pool,['bidder','currency','at','until',...funding,'evidence','selections','basis'])||
     pool.basis!==basis||!valid(pool.bidder)||!valid(pool.evidence)||
     pool.currency!=='USD'||(!reserved&&(!Number.isSafeInteger(pool.availableCents)||pool.availableCents<0))||
     !instant(now)||!instant(pool.at)||pool.at>now||pool.at.slice(0,10)!==now.slice(0,10)||
     !calendarDay(pool.until)||!Array.isArray(pool.selections)||pool.selections.length!==entries.length||
     !exact(review,['verified','evidence','at','digest'])||review.verified!==true||
     review.at!==pool.at||!valid(review.evidence)||review.digest!==poolDigest(pool))return hold
  // Every selected path remains provisional through the last external
  // proof close. Keep private checks local even for historical replays.
  const pin=poolDigest([folders,input]),selections=[]
  // The outer replay may include statements still to come. Observe
  // the entire request across each bank read, including its close.
  // A later return must never restore an already withdrawn review.
  // Only the private CLI owns a recursively frozen JSON tree. Mutable
  // caller input (including shallow freezes) needs every scope check.
  // Folder arguments and all physical file stamps remain independent.
  const fixed=scope===frozenRequest&&scope!==undefined
  const check=requestGuard(fixed?folders:[folders,scope])
  let lost=false
  const unchanged=()=>{
   if(!lost)try{if(check())return true}catch{}
   lost=true
   return false
  }
  const io=selectionIO(unchanged)
  io.issuerSweep=(folder,directory,entries)=>{
   if(io.directory(folder)!==directory)return false
   for(let i=0;i<entries.length;i++){
    try{
     if(fileStamp(entries[i][0])!==entries[i][1])return false
    }finally{
     // Pin withdrawal even when the lookup failed or mismatched.
     if(!unchanged())throw Error()
    }
   }
   return true
  }
  // The issuer's final check immediately precedes this fixed list.
  // No caller properties are read between stamps. Each lookup still
  // checks the entire request on success, mismatch and exception.
  io.selectedSweep=stamps=>{
   for(let i=0;i<stamps.length;i++){
    const entry=stamps[i]
    try{
     if(entry[0](entry[1])!==entry[2])return false
    }finally{if(!unchanged())throw Error()}
   }
   return true
  }
  const seen=new Set(),schedules=[],dates=new Set([pool.until]),lineHolds=[]
  for(const [i,entry] of entries.entries()){
   const pick=pool.selections[i]
   if(!exact(pick,['digest','price','collection'])||!hash(pick.digest)||
      !['scheduled','delay','downside'].includes(pick.collection))return hold
   const {context:c,alternatives}=entry
   if(c.bidder!==pool.bidder||c.reviewedAt>pool.at||c.priceGrid.settleThrough!==pool.until||
      !Array.isArray(alternatives)||alternatives.length>24||
      alternatives.filter(a=>a.review.digest===pick.digest).length!==1)return hold
   const index=alternatives.findIndex(a=>a.review.digest===pick.digest)
   const point=c.priceGrid.prices.indexOf(pick.price)
   const flows={},session={}
   const result=evaluateSensitivity(folders[i],entry,now,(a,p,part)=>{
    if(a===index&&p===point)Object.assign(flows,part)
   },session,io)
   const selected=result.conditional.find(x=>x.index===index)?.points[point]
   if(!selected?.settlement||!flows[pick.collection])return hold
   // The next selection can never restore a review withdrawn while
   // checking the issuer or the selected quote on this one.
   selections.push(session.pinSelected(index))
   const {evidence:e,scenario:{plan,line,route}}=alternatives[index]
   if('reuse' in e||[c,plan,line,line[route],c.priceGrid].some(obj=>
    ['options','optionVolume','sharedEstimate','facility','financing','revenue','recognizedRevenue','draws'].some(k=>k in obj)))return hold
   // Hold repeated event aliases, controlling originals, supplier quotes
   // and stress schedules, even if line numbers or paths differ.
   for(const id of [c.matrix.event,c.matrix.key,e.quoteHash,e.stress.hash,
    ...c.matrix.rows.filter(r=>r.controlling).map(r=>r.sha256)]){
    if(seen.has(id))return hold
    seen.add(id)
   }
   const terms=selected.settlement
   const outcome=pick.collection==='scheduled'?terms:
    pick.collection==='delay'?terms.collectionDelay:terms.collectionDownside
   if(outcome.shortfallCents)lineHolds.push(i)
   const credits=flows[pick.collection],debits=flows.debits
   for(const map of [credits,debits])for(const date of map.keys())dates.add(date)
   schedules.push({credits,debits,balance:0n,charges:flows.charges,installments:flows.installments})
  }
  const evidence=reserved?cashEvidence(cashFolder,seen,()=>
   unchanged()&&selections.every(current=>current()),unchanged):null
  const outside=reserved?outsideSchedule(pool,evidence.proof,dates):null
  if(outside)schedules.push(outside)
  const funds=BigInt(reserved?pool.opening.cents:pool.availableCents)
  const tied=()=>schedules.reduce((n,s)=>s.balance<0n?n-s.balance:n,0n)
  let peak=0n,shortOn=null,peakOn=null,exposure=0n,previous=pool.at.slice(0,10)
  const closes=new Map()
  let last=0n
  for(const date of [...dates].sort()){
   exposure+=tied()*BigInt((Date.parse(date)-Date.parse(previous))/86400000)
   previous=date
   for(const s of schedules)s.balance-=s.debits.get(date)??0n
   const required=tied()
   if(required>peak){peak=required;peakOn=date}
   if(required>funds)shortOn??=date
   for(const s of schedules)s.balance+=s.credits.get(date)??0n
   if(capture){
    const close=tied()
    closes.set(date,close-last)
    last=close
   }
  }
  if(![peak,exposure].every(x=>Number.isSafeInteger(Number(x))))return hold
  capture?.({proof:evidence?.proof,schedules,closes,last})
  evidence?.verify()
  if(!unchanged()||poolDigest([folders,input])!==pin||!selections.every(current=>current()))return hold
  return {...hold,status:shortOn?'shared cash shortfall':lineHolds.length?'allocation shortfall':'modeled',
   releases:entries.length,until:pool.until,
   ...(reserved?{openingCents:pool.opening.cents,endingOutsideCents:Number(-outside.balance),
    obligations:pool.obligations.length}:{availableCents:pool.availableCents}),
   peakCents:Number(peak),
   peakOn,shortOn,shortfallCents:Number(peak>funds?peak-funds:0n),lineHolds,
   exposureCentDays:Number(exposure),endingTiedCents:Number(tied())}
 }catch{return hold}
}

// Closed-horizon comparisons only. Outside obligations stay modeled unless separately compared.
// --expenses requires a complete set of dated charge matches in each reviewed
// release, including explicit empty arrays for zero spend. Unmatched expenses,
// refunds and pooled transfers need separate review. Below schedule is neither
// savings nor evidence that a liability is settled. Never pool cash or infer sales.
function compareExpenses(rows,charges,pool,proof,ids,totals){
 if(!Array.isArray(rows)||rows.length!==charges.length)throw Error()
 const remaining=new Map(charges.map(c=>[c.id,c]))
 let count=0
 for(const row of rows){
  const c=remaining.get(row.id)
  if(!c||!exactKeys(row,['id','on','scheduledCents','payments'])||
     row.on!==c.on||!Number.isSafeInteger(row.scheduledCents)||BigInt(row.scheduledCents)!==c.cents||
     !Array.isArray(row.payments)||(count+=row.payments.length)>96)throw Error()
  remaining.delete(row.id)
  let actual=0n
  for(const p of row.payments){
   if(!exactKeys(p,['id','on','cents','hash','cleared'])||p.cleared!==true||
      typeof p.id!=='string'||!/^[A-Z0-9][A-Z0-9-]{0,47}$/.test(p.id)||ids.has(p.id)||
      !calendarDay(p.on)||p.on<pool.at.slice(0,10)||p.on>pool.until||
      !Number.isSafeInteger(p.cents)||p.cents<=0)throw Error()
   proof(p.hash)
   ids.add(p.id)
   const cents=BigInt(p.cents)
   actual+=cents
   const delta=BigInt((Date.parse(p.on)-Date.parse(c.on))/86400000)
   if(delta<0n)totals.earlyCentDays-=delta*cents
   else totals.lateCentDays+=delta*cents
  }
  totals.scheduledCents+=c.cents
  totals.clearedCents+=actual
  if(actual>c.cents)totals.aboveScheduleCents+=actual-c.cents
  else totals.belowScheduleCents+=c.cents-actual
 }
 if(remaining.size)throw Error()
}
export function reconcileCashLocal(folders,input,folder,now){
 return closedCash(folders,input,folder,now,false)
}
export function reconcileExpensesLocal(folders,input,folder,now){
 return closedCash(folders,input,folder,now,true)
}
// --outside additionally requires a separately reviewed, statement-bound
// record for every original obligation, including explicit cancellations.
// One debit per obligation. Legacy single returns must still be full.
// Each split return references the exact principal debit and has its own
// unique cleared proof. No pooling, credit to selections or revenue.
// A hold still outstanding at the cutoff cannot be treated as returned.
function compareOutside(input,statement,pool,proof,ids,changes){
 if(!exactKeys(input,['report','review']))throw Error()
 const {report:r,review:v}=input
 if(!exactKeys(r,['at','statementDigest','complete','hash','rows'])||
    r.at!==statement.at||r.statementDigest!==poolDigest(statement)||r.complete!==true||
    !Array.isArray(r.rows)||r.rows.length>64||
    !exactKeys(v,['verified','at','digest','evidence'])||v.at!==r.at||v.verified!==true||
    !valid(v.evidence)||v.digest!==poolDigest(r))throw Error()
 proof(r.hash)
 const pending=new Map(pool.obligations.map(o=>[o.id,o]))
 const inPeriod=on=>calendarDay(on)&&on>=pool.at.slice(0,10)&&on<=statement.through
 // Sum daily closing principal through the statement date, inclusive.
 // A same-day return contributes zero nights. No intraday liquidity inference.
 const nights=on=>1n+BigInt((Date.parse(statement.through)-Date.parse(on))/86400000)
 let heldCentDays=0n,partialHolds=0,parts=0
 let added=0,cancelled=0,changed=0,paid=0n,placed=0n,returned=0n,scheduled=0n
 for(const row of r.rows){
  if(!exactKeys(row,['id','originalHash','hash','outsideSelections','kind','disposition','debit','return'])||
     row.outsideSelections!==true||typeof row.id!=='string'||!/^[A-Z0-9][A-Z0-9-]{0,47}$/.test(row.id))throw Error()
  const old=pending.get(row.id)
  if(old){
   if(row.originalHash!==old.hash||row.kind!==old.kind)throw Error()
   pending.delete(row.id)
   if(old.kind==='expense'||old.releaseOn>statement.through)scheduled+=BigInt(old.cents)
  }else{
   if(row.originalHash!==null||ids.has(row.id)||!['expense','hold'].includes(row.kind))throw Error()
   ids.add(row.id)
   added++
  }
  proof(row.hash)
  if(row.debit===null){
   if(!old||row.disposition!=='cancelled'||row.return!==null)throw Error()
   cancelled++
   continue
  }
  const movement=(p,split=false)=>{
   if(!exactKeys(p,['id','on','cents','hash','cleared',...(split?['principalId','principalHash']:[])])||p.cleared!==true||!inPeriod(p.on)||
      !Number.isSafeInteger(p.cents)||p.cents<=0||typeof p.id!=='string'||
      !/^[A-Z0-9][A-Z0-9-]{0,47}$/.test(p.id)||ids.has(p.id))throw Error()
   ids.add(p.id)
   proof(p.hash)
   return BigInt(p.cents)
  }
  const amount=movement(row.debit)
  changes.set(row.debit.on,(changes.get(row.debit.on)??0n)+amount)
  let datesChanged=false
  if(row.kind==='expense'){
   if(row.disposition!=='paid'||row.return!==null)throw Error()
   paid+=amount
  }else{
   const split=Array.isArray(row.return)
   const refunds=split?row.return:row.return===null?[]:[row.return]
   if((split&&!refunds.length)||refunds.length>32||(parts+=refunds.length)>128)throw Error()
   placed+=amount
   heldCentDays+=amount*nights(row.debit.on)
   let back=0n
   for(const p of refunds){
    if(split&&(p.principalId!==row.debit.id||p.principalHash!==row.debit.hash))throw Error()
    const cents=movement(p,split)
    changes.set(p.on,(changes.get(p.on)??0n)-cents)
    back+=cents
    if(p.on<row.debit.on||back>amount||(!split&&back!==amount))throw Error()
    heldCentDays-=cents*nights(p.on)
    if(old&&p.on!==old.releaseOn)datesChanged=true
   }
   const status=back===0n?'held':back===amount?'returned':'partial'
   if(row.disposition!==status)throw Error()
   if(status==='partial')partialHolds++
   if(old&&old.releaseOn<=statement.through&&back!==amount)datesChanged=true
   returned+=back
  }
  if(old&&(old.on!==row.debit.on||old.cents!==row.debit.cents||datesChanged))changed++
 }
 if(pending.size||![paid,placed,returned,scheduled,paid+placed-returned,heldCentDays].every(n=>Number.isSafeInteger(Number(n))))throw Error()
 return {added,cancelled,changed,partialHolds,heldCentDays:Number(heldCentDays),paidCents:Number(paid),placedCents:Number(placed),
  returnedCents:Number(returned),heldCents:Number(placed-returned),
  scheduledEndingCents:Number(scheduled),observedEndingCents:Number(paid+placed-returned)}
}
export function reconcileOutsideLocal(folders,input,folder,now){
 return closedCash(folders,input,folder,now,true,true)
}
// Historical daily closing balances only. Each change applies through
// the day before the next change, or through the statement cutoff inclusive.
// Index by reviewed selection order. No raw IDs, transfer of surplus between
// releases, assumed intraday ordering, outside cash, or recognized revenue.
function actualExposure(statement,deltas){
 const safe=n=>{
  if(!Number.isSafeInteger(Number(n)))throw Error()
  return Number(n)
 }
 let total=0n,recovered=0n,excess=0n
 const releases=statement.releases.map((r,index)=>{
  const days=new Map()
  function record(p,kind){
   if(!days.has(p.on))days.set(p.on,{paid:0n,received:0n})
   days.get(p.on)[kind]+=BigInt(p.cents)
  }
  for(const e of r.expenses)for(const p of e.payments)record(p,'paid')
  for(const p of r.payments)record(p,'received')
  let paid=0n,received=0n,tied=0n,area=0n,peak=0n,peakOn=null
  const dates=[...days.keys()].sort()
  const changes=dates.map((on,i)=>{
   const d=days.get(on)
   paid+=d.paid
   received+=d.received
   const closing=paid>received?paid-received:0n
   deltas.set(on,(deltas.get(on)??0n)+closing-tied)
   tied=closing
   if(tied>peak){peak=tied;peakOn=on}
   const end=dates[i+1]?Date.parse(dates[i+1]):Date.parse(statement.through)+86400000
   area+=tied*BigInt((end-Date.parse(on))/86400000)
   return {on,paidCents:safe(d.paid),receivedCents:safe(d.received),closingTiedCents:safe(tied)}
  })
  total+=area
  recovered+=paid-tied
  excess+=received-(paid-tied)
  return {index,changes,peakClosingCents:safe(peak),peakOn,exposureCentDays:safe(area),
   endingTiedCents:safe(tied),recoveredCents:safe(paid-tied),excessCents:safe(received-(paid-tied))}
 })
 let tied=0n,peak=0n,peakOn=null
 for(const on of [...deltas.keys()].sort()){
  tied+=deltas.get(on)
  if(tied>peak){peak=tied;peakOn=on}
 }
 return {releases,peakClosingCents:safe(peak),peakOn,exposureCentDays:safe(total),
  endingTiedCents:safe(tied),recoveredCents:safe(recovered),excessCents:safe(excess)}
}

// Combine verified changes only after both independent comparisons pass.
// Release deltas already cap recovery at that release's own paid costs.
// Compare daily closes with opening principal. This does not reconstruct
// the bank balance or assume funds were available earlier in the day.
function combinedClosing(pool,deltas,expected){
 const funds=BigInt(pool.opening.cents)
 const dates=[...deltas.keys()].sort()
 let tied=0n,peak=0n,area=0n,shortArea=0n,shortDays=0,peakOn=null,shortOn=null
 for(const [i,on] of dates.entries()){
  tied+=deltas.get(on)
  if(tied<0n||on<pool.at.slice(0,10)||on>pool.until)throw Error()
  const end=dates[i+1]?Date.parse(dates[i+1]):Date.parse(pool.until)+86400000
  const days=(end-Date.parse(on))/86400000
  area+=tied*BigInt(days)
  if(tied>peak){peak=tied;peakOn=on}
  if(tied>funds){
   shortOn??=on
   shortDays+=days
   shortArea+=(tied-funds)*BigInt(days)
  }
 }
 if(tied!==expected||
    ![peak,area,shortArea].every(x=>Number.isSafeInteger(Number(x))))throw Error()
 return {openingCents:pool.opening.cents,peakClosingCents:Number(peak),peakOn,
  exposureCentDays:Number(area),endingTiedCents:Number(tied),shortOn,shortDays,
  shortfallCents:Number(peak>funds?peak-funds:0n),shortfallCentDays:Number(shortArea)}
}

// Two historical comparisons using actual expenses on each release.
// First keep the original receipt schedule. Then put only the portions
// proven cleared by the horizon on their installment dates. Neither is
// cash evidence. The final step to actual closes isolates clearance lag.
// Apply the recovery cap before summing, including later expenses.
function releaseBridges(schedules,statement){
 const scheduled=new Map(),clearedDue=new Map(),chargeDue=new Map()
 for(const [i,r] of statement.releases.entries()){
  const {credits,installments}=schedules[i]
  const due=new Map(installments.map(p=>[p.id,p.on]))
  const paid=new Map(),received=new Map()
  const add=(m,on,cents)=>m.set(on,(m.get(on)??0n)+BigInt(cents))
  // Reprice each validated charge with just its cleared portions. Keep
  // original charge dates and customer credits to isolate amount effects.
  // Zero clearances do not imply settlement or cancellation.
  const repriced=new Map()
  for(const e of r.expenses)for(const p of e.payments){
   add(paid,p.on,p.cents)
   add(repriced,e.on,p.cents)
  }
  for(const p of r.payments)add(received,due.get(p.installment),p.cents)
  const dates=[...new Set([...credits.keys(),...paid.keys(),...repriced.keys()])].sort()
  let cost=0n,face=0n,cleared=0n,prior=0n,priorDue=0n,priced=0n,priorCharge=0n
  for(const on of dates){
   cost+=paid.get(on)??0n
   face+=credits.get(on)??0n
   cleared+=received.get(on)??0n
   if(cleared>face)throw Error()
   priced+=repriced.get(on)??0n
   const atCharge=priced>face?priced-face:0n
   add(chargeDue,on,atCharge-priorCharge)
   priorCharge=atCharge
   const full=cost>face?cost-face:0n
   const partial=cost>cleared?cost-cleared:0n
   add(scheduled,on,full-prior)
   add(clearedDue,on,partial-priorDue)
   prior=full
   priorDue=partial
  }
 }
 return {scheduled,clearedDue,chargeDue}
}

// Compare shortages on matching dates. A later recovery cannot erase an
// earlier miss. Intraday modeled needs remain separate in --reserved.
// Only called on statement-bound rows after compareOutside has verified
// their completeness, identities, proofs and every cleared movement.
// Compare matched principal at scheduled dates first. Then move that
// amount to the cleared dates, including each actual return. Treat a
// later debit and earlier planned refund as a single timing change,
// so no intermediate schedule borrows against unplaced principal.
function outsideBridges(pool,rows){
 const planned=new Map(pool.obligations.map(o=>[o.id,o]))
 // Split timing through a counterfactual close: use the cleared debit
 // date, retaining the planned return date but never before placement.
 // A missed return window gives a zero-length modeled hold at placement.
 // Actual settlement still uses only verified cleared principal movements.
 const placement=new Map()
 // Classify each cleared tranche against its own placement-safe date
 // before aggregating. Opposite directions may cancel across obligations.
 const directions={accelerated:new Map(),delayed:new Map()}
 const returns={clearedTiming:new Map(),outstanding:new Map(),earlyBeyondHorizon:new Map()}
 const parts={matchedAmount:new Map(),matchedTiming:new Map(),added:new Map(),cancelled:new Map()}
 const post=(map,on,cents)=>map.set(on,(map.get(on)??0n)+cents)
 function schedule(map,old,amount){
  post(map,old.on,amount)
  if(old.releaseOn&&old.releaseOn<=pool.until)post(map,old.releaseOn,-amount)
 }
 for(const row of rows){
  const old=planned.get(row.id)
  if(!row.debit){
   schedule(parts.cancelled,old,-BigInt(old.cents))
   continue
  }
  const amount=BigInt(row.debit.cents)
  const on=row.debit.on
  const safe=old?.releaseOn&&old.releaseOn<on?on:old?.releaseOn
  if(old){
   schedule(parts.matchedAmount,old,amount-BigInt(old.cents))
   schedule(parts.matchedTiming,old,-amount)
   schedule(placement,old,-amount)
   schedule(placement,{on,releaseOn:safe},amount)
  }
  const map=old?parts.matchedTiming:parts.added
  post(map,row.debit.on,amount)
  // Attribute only matched holds. At the safe planned return, split
  // principal by what actually cleared through the statement date.
  // The remainder is still tied up, never classified as a loss.
  let outstanding=amount
  for(const p of Array.isArray(row.return)?row.return:row.return?[row.return]:[]){
   const cents=BigInt(p.cents)
   post(map,p.on,-cents)
   if(!safe)continue
   outstanding-=cents
   if(safe<=pool.until){
    post(returns.clearedTiming,safe,cents)
    post(returns.clearedTiming,p.on,-cents)
    if(p.on!==safe){
     const lane=p.on<safe?directions.accelerated:directions.delayed
     post(lane,safe,cents)
     post(lane,p.on,-cents)
    }
   }else post(returns.earlyBeyondHorizon,p.on,-cents)
  }
  if(safe&&safe<=pool.until)post(returns.outstanding,safe,outstanding)
 }
 return {parts,placement,returns,directions}
}
function compareCloses(pool,model,actual,expected,outside,release,bridges,split){
 const {parts,placement,returns,directions}=split||{}
 const modeledClosing=combinedClosing(pool,model,expected)
 const funds=BigInt(pool.opening.cents)
 const shortage=n=>n>funds?n-funds:0n
 const dates=[...new Set([...model.keys(),...actual.keys(),...release.keys()])].sort()
 let planned=0n,observed=0n,plannedOutside=0n,paidRelease=0n
 const gap=()=>({firstOn:null,days:0,peakCents:0,peakOn:null,centDays:0})
 const pair=()=>({above:gap(),below:gap()})
 const variance=pair()
 const components=()=>({expenses:pair(),uncollected:pair(),clearanceLag:pair()})
 const releaseDrivers={exposure:components(),shortfall:{...components(),interaction:pair()}}
 const expenseParts=()=>({clearedAmount:pair(),paymentTiming:pair()})
 const expenseDrivers={exposure:expenseParts(),shortfall:{...expenseParts(),interaction:pair()}}
 let atFace=0n,atDue=0n,atCharge=0n
 const running={}
 const timingParts=()=>({debitPlacement:pair(),principalReturn:pair()})
 const timingDrivers={exposure:timingParts(),shortfall:{...timingParts(),interaction:pair()}}
 const returnParts=()=>({clearedTiming:pair(),outstanding:pair(),earlyBeyondHorizon:pair()})
 const returnDrivers={exposure:returnParts(),shortfall:{...returnParts(),interaction:pair()}}
 const clearanceDrivers={exposure:{accelerated:pair(),delayed:pair()},
  shortfall:{accelerated:pair(),delayed:pair(),interaction:pair()}}
 let accelerated=0n,delayed=0n
 const returnBalance={}
 let placementDelta=0n
 const outsideDrivers={exposure:{},shortfall:{interaction:pair()}}
 for(const key of Object.keys(parts||{})){
  running[key]=0n
  outsideDrivers.exposure[key]=pair()
  outsideDrivers.shortfall[key]=pair()
 }
 const exposure={outside:pair(),releases:pair()}
 const shortfall={outside:pair(),releases:pair(),interaction:pair()}
 for(const [i,on] of dates.entries()){
  planned+=model.get(on)??0n
  observed+=actual.get(on)??0n
  plannedOutside+=(outside.debits.get(on)??0n)-(outside.credits.get(on)??0n)
  paidRelease+=release.get(on)??0n
  if(plannedOutside<0n||plannedOutside>planned||paidRelease<0n||paidRelease>observed)throw Error()
  const end=dates[i+1]?Date.parse(dates[i+1]):Date.parse(pool.until)+86400000
  const days=(end-Date.parse(on))/86400000
  function record(target,diff){
   if(!diff)return
   const side=diff>0n?target.above:target.below
   const cents=Number(diff>0n?diff:-diff)
   side.firstOn??=on
   side.days+=days
   if(cents>side.peakCents){side.peakCents=cents;side.peakOn=on}
   side.centDays+=days*cents
   if(!Number.isSafeInteger(side.centDays))throw Error()
  }
  // Replace each component alone against the same scheduled close.
  // Threshold effects shared by the two changes stay in interaction.
  // Only signed cent-days add across components, never peak values.
  const outsideDelta=observed-paidRelease-plannedOutside
  const releaseDelta=paidRelease-(planned-plannedOutside)
  record(exposure.outside,outsideDelta)
  record(exposure.releases,releaseDelta)
  const base=shortage(planned)
  const total=shortage(observed)-base
  const external=shortage(planned+outsideDelta)-base
  const internal=shortage(planned+releaseDelta)-base
  if(parts){
   let remaining=outsideDelta,interaction=external
   for(const [key,map] of Object.entries(parts)){
    const diff=running[key]+=map.get(on)??0n
    remaining-=diff
    record(outsideDrivers.exposure[key],diff)
    const effect=shortage(planned+diff)-base
    record(outsideDrivers.shortfall[key],effect)
    interaction-=effect
   }
   if(remaining!==0n)throw Error()
   record(outsideDrivers.shortfall.interaction,interaction)
   // Subdivide matchedTiming alone. Use the same original threshold as
   // its parent. Never sum the detailed results with that parent.
   placementDelta+=placement.get(on)??0n
   const intermediate=plannedOutside+running.matchedAmount+placementDelta
   if(intermediate<0n)throw Error()
   const timing={debitPlacement:placementDelta,principalReturn:running.matchedTiming-placementDelta}
   let shared=shortage(planned+running.matchedTiming)-base
   for(const [key,change] of Object.entries(timing)){
    record(timingDrivers.exposure[key],change)
    const effect=shortage(planned+change)-base
    record(timingDrivers.shortfall[key],effect)
    shared-=effect
   }
   record(timingDrivers.shortfall.interaction,shared)
   // Reconcile each close against principalReturn alone, with all
   // isolated shortage effects evaluated at the same scheduled balance.
   let residual=timing.principalReturn
   let joint=shortage(planned+residual)-base
   for(const [key,map] of Object.entries(returns)){
    const change=returnBalance[key]=(returnBalance[key]??0n)+(map.get(on)??0n)
    residual-=change
    record(returnDrivers.exposure[key],change)
    const effect=shortage(planned+change)-base
    record(returnDrivers.shortfall[key],effect)
    joint-=effect
   }
   if(residual!==0n)throw Error()
   record(returnDrivers.shortfall.interaction,joint)
   // Subdivide clearedTiming only. Both gross effects use the original
   // shortage threshold. No outstanding or beyond-window principal here.
   accelerated+=directions.accelerated.get(on)??0n
   delayed+=directions.delayed.get(on)??0n
   if(accelerated>0n||delayed<0n||accelerated+delayed!==returnBalance.clearedTiming)throw Error()
   let overlap=shortage(planned+returnBalance.clearedTiming)-base
   for(const [key,change] of Object.entries({accelerated,delayed})){
    record(clearanceDrivers.exposure[key],change)
    const effect=shortage(planned+change)-base
    record(clearanceDrivers.shortfall[key],effect)
    overlap-=effect
   }
   record(clearanceDrivers.shortfall.interaction,overlap)
  }
  // Exposure follows the ordered comparisons above. Measure each
  // shortage effect in isolation against the original scheduled close.
  atFace+=bridges.scheduled.get(on)??0n
  atDue+=bridges.clearedDue.get(on)??0n
  if(atFace<0n||atFace>atDue||atDue>paidRelease||on===pool.until&&atDue!==paidRelease)throw Error()
  atCharge+=bridges.chargeDue.get(on)??0n
  if(atCharge<0n||on===pool.until&&atCharge!==atFace)throw Error()
  // These two drivers subdivide expenses only. Each threshold effect
  // uses the original scheduled close, keeping nonadditivity explicit.
  let expenseResidual=shortage(plannedOutside+atFace)-base
  const amounts={clearedAmount:atCharge-(planned-plannedOutside),paymentTiming:atFace-atCharge}
  for(const [key,change] of Object.entries(amounts)){
   record(expenseDrivers.exposure[key],change)
   const effect=shortage(planned+change)-base
   record(expenseDrivers.shortfall[key],effect)
   expenseResidual-=effect
  }
  record(expenseDrivers.shortfall.interaction,expenseResidual)
  const changes={expenses:atFace-(planned-plannedOutside),uncollected:atDue-atFace,clearanceLag:paidRelease-atDue}
  let residual=internal
  for(const [key,change] of Object.entries(changes)){
   record(releaseDrivers.exposure[key],change)
   const effect=shortage(planned+change)-base
   record(releaseDrivers.shortfall[key],effect)
   residual-=effect
  }
  record(releaseDrivers.shortfall.interaction,residual)
  record(variance,total)
  record(shortfall.outside,external)
  record(shortfall.releases,internal)
  record(shortfall.interaction,total-external-internal)
 }
 if(accelerated||delayed)throw Error()
 return {modeledClosing,...(parts?{outsideDrivers,timingDrivers,returnDrivers,clearanceDrivers}:{}),expenseDrivers,releaseDrivers,closingShortfallVariance:variance,closingDrivers:{exposure,shortfall}}
}

export function outsideDriversLocal(folders,input,folder,now){
 return closedCash(folders,input,folder,now,true,true,true)
}
function closedCash(folders,input,folder,now=new Date().toISOString().slice(0,19)+'Z',expenses,outside=false,drivers=false,afterClose,scope=input){
 const hold={reviewRequired:true,release:false,status:outside?'verify outside evidence':expenses?'verify expense and receipt evidence':'verify receipt evidence'}
 try{
  if(!exactKeys(input,['original','statement','review',...(outside?['outside']:[])]))return hold
  // runPool binds the original selections. The bank close and outside
  // review are separate inputs and can change during the last proof.
  const pin=poolDigest(input)
  const {original,statement:s,review}=input
  const {pool}=original
  if(!instant(now)||!exactKeys(s,['poolDigest','at','through','currency','complete','hash','releases'])||
     !instant(s.at)||s.at>now||s.at.slice(0,10)!==now.slice(0,10)||s.through!==pool.until||
     !calendarDay(s.through)||s.through>=s.at.slice(0,10)||s.poolDigest!==poolDigest(pool)||
     s.currency!=='USD'||s.complete!==true||!Array.isArray(s.releases)||s.releases.length!==folders.length||
     !exactKeys(review,['verified','at','digest','evidence'])||review.verified!==true||review.at!==s.at||
     review.digest!==poolDigest(s)||!valid(review.evidence)||!lstatSync(folder).isDirectory())return hold
  let result
  const base=runPool(folders,original,pool.at,folder,({proof,schedules,closes,last})=>{
   const ids=new Set()
   proof(s.hash)
   const totals={scheduledCents:0n,clearedCents:0n,aboveScheduleCents:0n,belowScheduleCents:0n,
    earlyCentDays:0n,lateCentDays:0n}
   if(expenses)for(const row of pool.obligations)ids.add(row.id)
   let cleared=0n,unpaid=0n,restored=0n,excess=0n,late=0n
   for(const [i,r] of s.releases.entries()){
    const pick=pool.selections[i],schedule=schedules[i]
    if(pick.collection!=='scheduled'||!Array.isArray(schedule.installments)||
       !exactKeys(r,['digest','event','revision','price','complete','payments',...(expenses?['expenses']:[])])||
       r.digest!==pick.digest||r.price!==pick.price||r.complete!==true||
       r.event!==original.entries[i].context.matrix.event||r.revision!==original.entries[i].context.matrix.revision||
       !Array.isArray(r.payments)||r.payments.length>48)throw Error()
    if(expenses)compareExpenses(r.expenses,schedule.charges,pool,proof,ids,totals)
    const due=new Map(schedule.installments.map(p=>[p.id,{on:p.on,left:BigInt(p.cents)}]))
    let collected=0n
    for(const p of r.payments){
     const d=due.get(p.installment)
     if(!d||!exactKeys(p,['id','installment','on','cents','hash','cleared'])||p.cleared!==true||
        !calendarDay(p.on)||p.on<d.on||p.on>s.through||typeof p.id!=='string'||
        !/^[A-Z0-9][A-Z0-9-]{0,47}$/.test(p.id)||ids.has(p.id)||
        !Number.isSafeInteger(p.cents)||p.cents<=0||BigInt(p.cents)>d.left)throw Error()
     proof(p.hash)
     ids.add(p.id)
     const amount=BigInt(p.cents)
     d.left-=amount
     collected+=amount
     late+=amount*BigInt((Date.parse(p.on)-Date.parse(d.on))/86400000)
    }
    for(const d of due.values())unpaid+=d.left
    const cost=[...schedule.debits.values()].reduce((n,x)=>n+x,0n)
    const recovered=cost<collected?cost:collected
    restored+=recovered
    excess+=collected-recovered
    cleared+=collected
   }
   if(![cleared,unpaid,restored,excess,late].every(n=>Number.isSafeInteger(Number(n))))throw Error()
   result={...hold,status:'historical receipt comparison',through:s.through,
    clearedCents:Number(cleared),uncollectedCents:Number(unpaid),clearedLateCentDays:Number(late),
    modeledCostRecoveredCents:Number(restored),aboveModeledCostCents:Number(excess)}
   const deltas=new Map()
   if(expenses){
    if(!Object.values(totals).every(n=>Number.isSafeInteger(Number(n))))throw Error()
    result.actualExposure=actualExposure(s,deltas)
    result.status='historical expense and receipt comparison'
    result.expenses=Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,Number(v)]))
   }
   if(outside){
    const release=new Map(deltas)
    result.outside=compareOutside(input.outside,s,pool,proof,ids,deltas)
    const ending=BigInt(result.actualExposure.endingTiedCents)+BigInt(result.outside.observedEndingCents)
    result.combinedClosing=combinedClosing(pool,deltas,ending)
    const parts=drivers?outsideBridges(pool,input.outside.report.rows):null
    Object.assign(result,compareCloses(pool,closes,deltas,last,schedules.at(-1),release,releaseBridges(schedules,s),parts))
    result.status='historical expenses, receipts and outside obligations'
    afterClose?.(result.outside,proof,ids)
   }
  },scope)
  return result&&base.status!=='verify concurrent cash'&&poolDigest(input)===pin?result:hold
 }catch{return hold}
}

// --outside-recovery CASH_FOLDER EVENT_FOLDER ... < private.json
// Replay the frozen close, then trace only the principal held at its cutoff.
// Each consecutive statement binds the complete prior input (base, then
// previous window). No inferred loss, revenue or revision of earlier closes.
export function outsideRecoveryLocal(folders,input,folder,now=new Date().toISOString().slice(0,19)+'Z'){
 return replayRecovery(folders,input,folder,now)
}
function replayRecovery(folders,input,folder,now,frozen){
 const hold={reviewRequired:true,release:false,status:'verify recovery evidence'}
 try{
  if(!exactKeys(input,['base','windows'])||!instant(now))return hold
  const pin=poolDigest(input)
  const {base,windows}=input
  if(!Array.isArray(windows)||(!windows.length&&!frozen)||windows.length>24||base.statement.at>now)return hold
  let outcome
  const replay=closedCash(folders,base,folder,base.statement.at,true,true,false,(outside,proof,ids)=>{
   const balances=new Map()
   for(const row of base.outside.report.rows){
    if(row.disposition!=='held'&&row.disposition!=='partial')continue
    const back=(row.return||[]).reduce((n,p)=>n+p.cents,0)
    balances.set(row.debit.id,{hash:row.debit.hash,left:row.debit.cents-back})
   }
   let through=base.statement.through,at=base.statement.at,prior=poolDigest(base)
   let held=outside.heldCents,count=0
   // A frozen statement with fully cleared placements is terminal.
   // Do not accept a vacuous period or invent a later reporting day.
   if(!windows.length&&(balances.size||!outside.placedCents||outside.placedCents!==outside.returnedCents))throw Error()
   if((!held&&windows.length)||[...balances.values()].reduce((n,x)=>n+x.left,0)!==held)throw Error()
   const history=[]
   for(const window of windows){
    if(!exactKeys(window,['report','review']))throw Error()
    const {report:r,review:v}=window
    if(!exactKeys(r,['at','from','through','priorDigest','currency','complete','hash','rows'])||
       !instant(r.at)||r.at<=at||r.at>now||!calendarDay(r.from)||!calendarDay(r.through)||
       Date.parse(r.from)!==Date.parse(through)+86400000||r.through<r.from||r.through>=r.at.slice(0,10)||
       r.priorDigest!==prior||r.currency!=='USD'||r.complete!==true||!Array.isArray(r.rows)||
       !balances.size||r.rows.length!==balances.size||
       !exactKeys(v,['at','verified','evidence','digest'])||v.at!==r.at||v.verified!==true||
       !valid(v.evidence)||v.digest!==poolDigest(r))throw Error()
    proof(r.hash)
    const pending=new Set(balances.keys()),opening=held
    for(const row of r.rows){
     if(!exactKeys(row,['principalId','principalHash','openingCents','closingCents','returns'])||
        !pending.delete(row.principalId)||!Array.isArray(row.returns)||row.returns.length>32||
        (count+=row.returns.length)>256)throw Error()
     const balance=balances.get(row.principalId)
     if(row.principalHash!==balance.hash||row.openingCents!==balance.left)throw Error()
     for(const p of row.returns){
      if(!exactKeys(p,['id','on','hash','cents','cleared','principalId','principalHash'])||
         p.principalId!==row.principalId||p.principalHash!==balance.hash||p.cleared!==true||
         typeof p.id!=='string'||!/^[A-Z0-9][A-Z0-9-]{0,47}$/.test(p.id)||ids.has(p.id)||
         !calendarDay(p.on)||p.on<r.from||p.on>r.through||
         !Number.isSafeInteger(p.cents)||p.cents<=0||p.cents>balance.left)throw Error()
      ids.add(p.id)
      proof(p.hash)
      balance.left-=p.cents
      held-=p.cents
     }
     if(row.closingCents!==balance.left)throw Error()
     if(!balance.left)balances.delete(row.principalId)
    }
    history.push({through:r.through,openingCents:opening,recoveredCents:opening-held,heldCents:held,openHolds:balances.size})
    prior=poolDigest(window)
    through=r.through
    at=r.at
   }
   if(at.slice(0,10)!==now.slice(0,10))throw Error()
   outcome={...hold,status:'historical principal recovery',cutoff:base.statement.through,
    heldAtCutoffCents:outside.heldCents,recoveredAfterCutoffCents:outside.heldCents-held,heldCents:held,through,history}
  },input)
  // A later proof can withdraw an earlier report. Expose neither the
  // frozen balances nor the recovery history until both passes agree.
  if(!replay.outside||!outcome||poolDigest(input)!==pin)return hold
  if(frozen)Object.assign(frozen,replay.outside)
  return outcome
 }catch{return hold}
}

// --outside-continuity initial|PREVIOUS_DIGEST CASH_FOLDER EVENT_FOLDER ...
// Supply the last accepted digest separately from the statement JSON.
// Only one additional complete window may follow it. A fully re-reviewed
// replacement can balance to the cent and still contradict an earlier
// declaration. Never issue a successor digest for a correction or reversal.
// For zero windows, supply poolDigest(base) independently instead of
// "initial". Only a close with all placed principal returned is eligible.
// Pinning establishes continuity only, not authorship or clearance.
export function recoveryContinuityLocal(folders,input,folder,previous,now=new Date().toISOString().slice(0,19)+'Z'){
 const hold={reviewRequired:true,release:false,status:'verify recovery continuity'}
 try{
  if(!exactKeys(input,['base','windows'])||!Array.isArray(input.windows)||
     input.windows.length>24)return hold
  const pin=poolDigest(input)
  const {base,windows}=input
  if(!windows.length){
   if(!hash(previous)||previous!==poolDigest(base))return hold
  }else if(windows.length===1){
   if(previous!=='initial')return hold
  }else if(!hash(previous)||previous!==poolDigest({base,windows:windows.slice(0,-1)}))return hold
  // Revalidate all original proof bytes, including earlier periods.
  const frozen={}
  const result=replayRecovery(folders,input,folder,now,frozen)
  if(result.status!=='historical principal recovery')return hold
  // Use positions among open debits at cutoff, never the incoming
  // statement order. Only validated complete windows can close a hold.
  // Keep bank identifiers and proof paths out of the private summary.
  const open=base.outside.report.rows.filter(r=>['held','partial'].includes(r.disposition))
  const balances=new Map(open.map(({debit},i)=>[debit.id,{position:i+1,heldCentDays:0}]))
  // Closing balances only, starting the day after the frozen cutoff.
  // A cleared dollar ties up no capital on the day it comes back.
  // Reconcile two independent calculations: duration by returned tranche
  // plus remaining balance, against aggregate closes between clearances.
  const days=(a,b)=>BigInt((Date.parse(b)-Date.parse(a))/86400000)
  const safe=n=>{
   if(n<0n||n>BigInt(Number.MAX_SAFE_INTEGER))throw Error()
   return Number(n)
  }
  let total=0n
  for(const [i,{report}] of windows.entries()){
   const history=result.history[i],daily=new Map()
   const length=days(report.from,report.through)+1n
   let byPrincipal=0n
   for(const row of report.rows){
    const summary=balances.get(row.principalId)
    if(!summary||summary.clearedThrough)return hold
    summary.atCutoffCents??=row.openingCents
    summary.recoveredCents=summary.atCutoffCents-row.closingCents
    summary.heldCents=row.closingCents
    summary.clearedThrough=row.closingCents===0?report.through:null
    let area=BigInt(row.closingCents)*length
    for(const p of row.returns){
     area+=BigInt(p.cents)*days(report.from,p.on)
     daily.set(p.on,(daily.get(p.on)||0n)+BigInt(p.cents))
    }
    summary.heldCentDays=safe(BigInt(summary.heldCentDays)+area)
    byPrincipal+=area
   }
   let prior=report.from,held=BigInt(history.openingCents),area=0n
   for(const on of [...daily.keys()].sort()){
    area+=held*days(prior,on)
    held-=daily.get(on)
    if(held<0n)return hold
    prior=on
   }
   area+=held*(days(prior,report.through)+1n)
   if(byPrincipal!==area||held!==BigInt(history.heldCents))return hold
   history.heldCentDays=safe(area)
   total+=area
  }
  const rows=[...balances.values()]
  const sum=key=>rows.reduce((n,r)=>n+BigInt(r[key]),0n)
  if(sum('atCutoffCents')!==BigInt(result.heldAtCutoffCents)||
     sum('heldCents')!==BigInt(result.heldCents)||sum('heldCentDays')!==total||
     sum('recoveredCents')!==BigInt(result.recoveredAfterCutoffCents))return hold
  // Trace every cleared return back to its original placement, including
  // principal already returned in full at the frozen close. This measure
  // does not split durations at the cutoff. Check it against the two
  // statement periods so the boundary close is counted exactly once.
  const lifetime=[],later=new Map()
  for(const {report} of windows)for(const r of report.rows){
   if(!later.has(r.principalId))later.set(r.principalId,[])
   later.get(r.principalId).push(...r.returns)
  }
  let placed=0n,returned=0n,lifetimeArea=0n
  for(const r of base.outside.report.rows){
   if(r.kind!=='hold'||!r.debit)continue
   const d=r.debit,follow=balances.get(d.id)
   const refunds=Array.isArray(r.return)?r.return:r.return?[r.return]:[]
   let left=BigInt(d.cents),area=0n
   placed+=left
   const settle=p=>{
    left-=BigInt(p.cents)
    area+=BigInt(p.cents)*days(d.on,p.on)
   }
   for(const p of refunds)settle(p)
   returned+=BigInt(d.cents)-left
   if(left!==BigInt(follow?.atCutoffCents??0))return hold
   const frozenArea=area+left*(days(d.on,result.cutoff)+1n)
   for(const p of later.get(d.id)||[])settle(p)
   area+=left*(days(d.on,result.through)+1n)
   const after=follow?.heldCentDays??0
   if(left!==BigInt(follow?.heldCents??0)||area!==frozenArea+BigInt(after))return hold
   lifetimeArea+=area
   lifetime.push({position:lifetime.length+1,openPosition:follow?.position??null,
    throughCutoffCentDays:safe(frozenArea),afterCutoffCentDays:after,heldCentDays:safe(area)})
  }
  if(placed!==BigInt(frozen.placedCents)||returned!==BigInt(frozen.returnedCents)||
     lifetimeArea!==BigInt(frozen.heldCentDays)+total)return hold
  result.lifetime={throughCutoffCentDays:frozen.heldCentDays,heldCentDays:safe(lifetimeArea),principals:lifetime}
  result.principalBalances=rows
  result.heldAfterCutoffCentDays=safe(total)
  if(poolDigest(input)!==pin)return hold
  return {...result,continuityDigest:pin,windowsVerified:windows.length}
 }catch{return hold}
}

// --outside-cutoff PREVIOUS CURRENT_DIGEST DAY CASH_FOLDER EVENT_FOLDER ...
// --outside-movements PREVIOUS CURRENT_DIGEST DAY CASH_FOLDER EVENT_FOLDER ...
// Historical replay only. Use the independently retained continuity result
// for this exact chain, together with the usual preceding checkpoint.
// Repartition the same cleared movements at an arbitrary close without
// changing the frozen selection horizon or issuing another checkpoint.
export function recoveryCutoffLocal(folders,input,folder,previous,current,day,now){
 const hold={reviewRequired:true,release:false,status:'verify principal cutoff'}
 try{
  if(!calendarDay(day)||!hash(current)||current!==poolDigest(input))return hold
  const verified=recoveryContinuityLocal(folders,input,folder,previous,now)
  if(verified.continuityDigest!==current||day<input.base.original.pool.at.slice(0,10)||day>verified.through)return hold
  const moves=new Map(),principals=[]
  const add=(id,on,cents)=>{
   const ledger=moves.get(id)
   ledger.set(on,(ledger.get(on)||0n)+BigInt(cents))
  }
  for(const row of input.base.outside.report.rows){
   if(row.kind!=='hold'||!row.debit)continue
   const {id,on,cents}=row.debit
   moves.set(id,new Map())
   add(id,on,cents)
   for(const p of Array.isArray(row.return)?row.return:row.return?[row.return]:[])add(id,p.on,-p.cents)
  }
  for(const {report} of input.windows)for(const row of report.rows)
   for(const p of row.returns)add(row.principalId,p.on,-p.cents)
  // Sweep end-of-day net movements. Include the selected close in
  // the first interval, even when it coincides with a clearance.
  const ordinal=d=>BigInt(Date.parse(d)/86400000)
  const stop=ordinal(verified.through)+1n
  let carried=0n,before=0n,after=0n,ending=0n
  for(const ledger of moves.values()){
   const trace=verified.lifetime.principals[principals.length]
   const dates=[...ledger.keys()].sort()
   let held=0n
   for(let i=0;i<dates.length;i++){
    held+=ledger.get(dates[i])
    if(held<0n)return hold
    ledger.set(dates[i],held)
   }
   const split=d=>{
    const end=ordinal(d)+1n
    let left=0n,right=0n,balance=0n
    for(const [i,on] of dates.entries()){
     const from=ordinal(on),to=i+1===dates.length?stop:ordinal(dates[i+1])
     const middle=end<=from?from:end>=to?to:end
     if(from<end)balance=ledger.get(on)
     left+=ledger.get(on)*(middle-from)
     right+=ledger.get(on)*(to-middle)
    }
    return {left,right,balance}
   }
   const frozen=split(verified.cutoff),open=trace.openPosition?verified.principalBalances[trace.openPosition-1]:null
   if(frozen.left!==BigInt(trace.throughCutoffCentDays)||frozen.right!==BigInt(trace.afterCutoffCentDays)||
      frozen.balance!==BigInt(open?.atCutoffCents??0)||held!==BigInt(open?.heldCents??0))return hold
   const {left,right,balance}=split(day)
   if(left+right!==BigInt(trace.heldCentDays))return hold
   before+=left;after+=right;carried+=balance;ending+=held
   principals.push({position:trace.position,carriedCents:Number(balance),
    throughDayCentDays:Number(left),afterDayCentDays:Number(right)})
  }
  if(principals.length!==verified.lifetime.principals.length||ending!==BigInt(verified.heldCents)||
     carried>BigInt(Number.MAX_SAFE_INTEGER)||before+after!==BigInt(verified.lifetime.heldCentDays))return hold
  return {reviewRequired:true,release:false,status:'historical principal cutoff',day,through:verified.through,
   carriedCents:Number(carried),endingCents:Number(ending),throughDayCentDays:Number(before),
   afterDayCentDays:Number(after),heldCentDays:verified.lifetime.heldCentDays,principals}
 }catch{return hold}
}

// Reconcile gross principal movements separately from the net day-end
// sweep. A placement returned the same day still has two proof events.
// These are returns of held funds only, never sales or new proceeds.
export function recoveryMovementsLocal(folders,input,folder,previous,current,day,now){
 const hold={reviewRequired:true,release:false,status:'verify principal movements'}
 try{
  const cut=recoveryCutoffLocal(folders,input,folder,previous,current,day,now)
  if(!cut.principals)return hold
  const rows=new Map()
  function movement(id,on,cents,placed=false){
   const r=rows.get(id),value=BigInt(cents)
   if(on<day)r.openingCents+=placed?value:-value
   if(on===day){
    if(placed){r.placedCents+=value;r.placements++}
    else{
     r.returnedCents+=value;r.returns++
     if(r.placedCents){r.sameDayReturnedCents+=value;r.sameDayReturns++}
    }
   }
   if(on>day){
    if(placed)r.laterPlacedCents+=value
    else r.laterReturnedCents+=value
   }
  }
  const blank=()=>({openingCents:0n,placements:0n,placedCents:0n,returns:0n,returnedCents:0n,
   sameDayReturns:0n,sameDayReturnedCents:0n,
   priorReturns:0n,priorReturnedCents:0n,priorStillHeldCents:0n,newStillHeldCents:0n,
   partialPlacements:0n,clearedPlacements:0n,
   openingPositions:0n,unchangedPrior:0n,partialPrior:0n,clearedPrior:0n,
   partialPriorReturnedCents:0n,clearedPriorReturnedCents:0n,
   closingCents:0n,laterPlacedCents:0n,laterReturnedCents:0n,endingCents:0n})
  for(const row of input.base.outside.report.rows){
   if(row.kind!=='hold'||!row.debit)continue
   const {id,on,cents}=row.debit
   rows.set(id,blank())
   movement(id,on,cents,true)
   for(const p of [row.return].flat())if(p)movement(id,p.on,p.cents)
  }
  for(const {report} of input.windows)for(const row of report.rows)
   for(const p of row.returns)movement(row.principalId,p.on,p.cents)
  const totals=blank(),principals=[]
  const numeric=r=>Object.fromEntries(Object.entries(r).map(([k,n])=>{
   if(n<0n||n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('amount')
   return [k,Number(n)]
  }))
  for(const row of rows.values()){
   const trace=cut.principals[principals.length]
   // Split each closing balance into older principal still held
   // and new principal carried beyond placement day. Count placements
   // rather than proofs when several installments clear one debit.
   row.priorReturns=row.returns-row.sameDayReturns
   row.priorReturnedCents=row.returnedCents-row.sameDayReturnedCents
   row.priorStillHeldCents=row.openingCents-row.priorReturnedCents
   row.newStillHeldCents=row.placedCents-row.sameDayReturnedCents
   // Classify once per debit, after every installment on this day.
   // Previously cleared balances never reappear as untouched holds.
   if(row.openingCents){
    row.openingPositions++
    if(!row.priorReturns)row.unchangedPrior++
    else if(row.priorStillHeldCents){
     row.partialPrior++
     row.partialPriorReturnedCents=row.priorReturnedCents
    }else{
     row.clearedPrior++
     row.clearedPriorReturnedCents=row.priorReturnedCents
    }
   }
   if(row.sameDayReturns){
    if(row.newStillHeldCents)row.partialPlacements++
    else row.clearedPlacements++
   }
   row.closingCents=row.openingCents+row.placedCents-row.returnedCents
   row.endingCents=row.closingCents+row.laterPlacedCents-row.laterReturnedCents
   // A clearance of older principal must not offset a different
   // placement in the same-day subtotal. Every debit is a separate proof.
   if(row.placements>1n||row.sameDayReturnedCents>row.placedCents||
      row.closingCents!==BigInt(trace.carriedCents))return hold
   for(const k of Object.keys(totals))totals[k]+=row[k]
   principals.push({...trace,...numeric(row)})
  }
  if(rows.size!==cut.principals.length||totals.endingCents!==BigInt(cut.endingCents)||
     totals.priorStillHeldCents+totals.newStillHeldCents!==totals.closingCents||
     totals.partialPlacements+totals.clearedPlacements>totals.placements||
     totals.unchangedPrior+totals.partialPrior+totals.clearedPrior!==totals.openingPositions||
     totals.partialPriorReturnedCents+totals.clearedPriorReturnedCents!==totals.priorReturnedCents||
     totals.closingCents!==BigInt(cut.carriedCents))return hold
  return {...cut,status:'historical principal movements',...numeric(totals),principals}
 }catch{return hold}
}

// Cross-check every requested interval independently of the running
// balance sweep. Weight each gross movement by its remaining closes.
// Return counts are installments, including same-day returns even when
// an entire placement nets to zero. Never count a refund as income.
function agingMovements(closes,first,holds,later){
 const day=t=>Date.parse(t)/86400000
 const intervals=closes.map(({day:through},i)=>({
  from:i?new Date(Date.parse(closes[i-1].day)+86400000).toISOString().slice(0,10):first,
  through,openingCents:i?closes[i-1].heldCents:0,placements:0,placedCents:0,returns:0,
  returnedCents:0,sameDayReturns:0,sameDayReturnedCents:0,
  clearedPlacements:0,partialPlacements:0,carriedFromPlacementCents:0,
  openingPositions:0,unchangedPrior:0,partialPrior:0,clearedPrior:0,
  priorReturnedCents:0,priorStillHeldCents:0,newStillHeldCents:0,returnedAfterPlacementCents:0,
  priorCentDays:0,newCentDays:0,priorReturns:0,returnsAfterPlacement:0,
  openingAgeCentDays:0,returnedCentDays:0,closingAgeCentDays:0,principals:[],
  closingCents:closes[i].heldCents,intervalCentDays:closes[i].intervalCentDays
 }))
 let index=0
 for(const row of holds){
  if(row.kind!=='hold'||!row.debit)continue
  const debit=row.debit
  let placedIn,sameDay=0n
  const changes=intervals.map(()=>({net:0n,weighted:0n,returnedAge:0n,returns:0,returned:0n,sameDayReturns:0}))
  function post({on,cents},placed){
   const n=intervals.findIndex(x=>on<=x.through)
   if(n<0)throw Error('missing final close')
   const period=intervals[n]
   if(on<period.from)throw Error('outside interval')
   if(placed){
    placedIn=period
    period.placements++
    period.placedCents+=cents
   }else{
    changes[n].returns++
    changes[n].returned+=BigInt(cents)
    period.returns++
    period.returnedCents+=cents
    // A refund retires all nights since its own placement, including
    // any before this interval. A same-day reversal retires zero.
    changes[n].returnedAge+=BigInt(cents)*BigInt(day(on)-day(debit.on))
    if(period!==placedIn)period.priorReturns++
    else if(on!==debit.on)period.returnsAfterPlacement++
    if(on===debit.on){
     sameDay+=BigInt(cents)
     changes[n].sameDayReturns++
     period.sameDayReturns++
     period.sameDayReturnedCents+=cents
    }
   }
   const amount=placed?BigInt(cents):-BigInt(cents)
   changes[n].net+=amount
   changes[n].weighted+=amount*BigInt(day(period.through)-day(on)+1)
  }
  post(debit,true)
  for(const p of [row.return].flat())if(p)post(p,false)
  for(const p of later.get(debit.id)||[])post(p,false)
  // Count once per placement. A later clearance in this same
  // interval does not change what was carried on placement night.
  const carried=BigInt(debit.cents)-sameDay
  if(!placedIn||carried<0n)throw Error('placement')
  if(!carried)placedIn.clearedPlacements++
  else if(sameDay)placedIn.partialPlacements++
  placedIn.carriedFromPlacementCents+=Number(carried)
  let opening=0n,openingAge=0n
  for(const [n,{from,through}] of intervals.entries()){
   const close=closes[n].principals[index]
   const area=opening*BigInt(day(through)-day(from)+1)+changes[n].weighted
   const before=opening
   opening+=changes[n].net
   // Each principal belongs to one cohort in each interval. Refunds
   // of a new placement on later days in the interval are neither
   // same-day reversals nor returns of the opening balance.
   const period=intervals[n]
   if(before){
    if(opening<0n||opening>before)throw Error('prior balance')
    // Attribute the actual daily exposure, including principal that
    // was fully cleared before the next requested closing date.
    period.priorCentDays+=Number(area)
    period.openingPositions++
    period.priorReturnedCents+=Number(before-opening)
    period.priorStillHeldCents+=Number(opening)
    if(opening===before)period.unchangedPrior++
    else if(opening)period.partialPrior++
    else period.clearedPrior++
   }else if(period===placedIn){
    if(opening<0n||opening>carried)throw Error('new balance')
    period.newCentDays+=Number(area)
    period.returnedAfterPlacementCents+=Number(carried-opening)
    period.newStillHeldCents+=Number(opening)
   }else if(opening)throw Error('unplaced balance')
   // Reconcile separately for each debit. Age of the outstanding
   // balance is a stock at a close. Only interval exposure and the
   // lifetime age retired by returns are additive across periods.
   const closingAge=opening*BigInt(close.ageDays??0)
   if(changes[n].returnedAge<0n||openingAge+area!==changes[n].returnedAge+closingAge||
      area!==BigInt(close.intervalCentDays)||opening!==BigInt(close.heldCents))throw Error('interval mismatch')
   period.openingAgeCentDays+=Number(openingAge)
   period.returnedCentDays+=Number(changes[n].returnedAge)
   period.closingAgeCentDays+=Number(closingAge)
   // A paid-off placement still has gross movements even when every
   // requested close is zero. Use the verified debit order, never the
   // statement row order or any external account or receipt identifier.
   const placed=period===placedIn,paid=changes[n]
   const placedCents=placed?debit.cents:0
   if(close.position!==index+1||before+BigInt(placedCents)-paid.returned!==opening)
    throw Error('principal reconciliation')
   period.principals.push({position:close.position,openingCents:Number(before),placedCents,
    returns:paid.returns,returnedCents:Number(paid.returned),sameDayReturns:paid.sameDayReturns,
    sameDayReturnedCents:placed?Number(sameDay):0,closingCents:Number(opening),
    openingAgeCentDays:Number(openingAge),intervalCentDays:Number(area),
    returnedCentDays:Number(paid.returnedAge),closingAgeCentDays:Number(closingAge)})
   openingAge=closingAge
  }
  index++
 }
 for(const [n,r] of intervals.entries()){
  for(const field of ['openingCents','placedCents','returns','returnedCents','sameDayReturns','sameDayReturnedCents',
    'closingCents','openingAgeCentDays','intervalCentDays','returnedCentDays','closingAgeCentDays']){
   if(r.principals.some(p=>!Number.isSafeInteger(p[field])||p[field]<0)||
      r.principals.reduce((sum,p)=>sum+BigInt(p[field]),0n)!==BigInt(r[field]))throw Error('principal total')
  }
  if(![r.placedCents,r.returnedCents,r.sameDayReturnedCents,r.carriedFromPlacementCents,
      r.priorReturnedCents,r.priorStillHeldCents,r.newStillHeldCents,r.returnedAfterPlacementCents].every(Number.isSafeInteger)||
     ![r.priorCentDays,r.newCentDays,r.openingAgeCentDays,r.returnedCentDays,r.closingAgeCentDays].every(Number.isSafeInteger)||
     r.openingAgeCentDays!==(intervals[n-1]?.closingAgeCentDays??0)||
     BigInt(r.openingAgeCentDays)+BigInt(r.intervalCentDays)!==BigInt(r.returnedCentDays)+BigInt(r.closingAgeCentDays)||
     BigInt(r.priorCentDays)+BigInt(r.newCentDays)!==BigInt(r.intervalCentDays)||
     r.priorReturns+r.returnsAfterPlacement+r.sameDayReturns!==r.returns||
     r.openingPositions!==(closes[n-1]?.openPositions??0)||
     r.unchangedPrior+r.partialPrior+r.clearedPrior!==r.openingPositions||
     r.priorStillHeldCents+r.priorReturnedCents!==r.openingCents||
     r.newStillHeldCents+r.returnedAfterPlacementCents!==r.carriedFromPlacementCents||
     r.priorReturnedCents+r.returnedAfterPlacementCents+r.sameDayReturnedCents!==r.returnedCents||
     r.newStillHeldCents+r.priorStillHeldCents!==r.closingCents||
     r.clearedPlacements+r.partialPlacements>r.placements||
     BigInt(r.carriedFromPlacementCents)+BigInt(r.sameDayReturnedCents)!==BigInt(r.placedCents)||
     BigInt(r.openingCents)+BigInt(r.placedCents)-BigInt(r.returnedCents)!==BigInt(closes[n].heldCents))
   throw Error('gross amount')
 }
 return intervals
}

// A sparse interval spanning the statement boundary has two distinct
// opening cohorts. Partition each debit by actual movement date. Reconcile
// gross returns as well as exposure so equal balances cannot mask a swap.
function cutoffPrincipals(rows,later,opening,frozen,end,left,right,whole){
 const parts=[]
 for(const row of rows){
  if(row.kind!=='hold'||!row.debit)continue
  const k=parts.length,debit=row.debit
  const refunds=[...[row.return].flat().filter(Boolean),...(later.get(debit.id)||[])]
  const mid=frozen.principals[k],last=end.principals[k]
  if(mid.position!==last.position||mid.position!==k+1)throw Error('position')
  function portion(period,start,finish,area){
   const placed=debit.on>=period.from&&debit.on<=period.through
   const placedCents=placed?debit.cents:0
   let returns=0,returnedCents=0,sameDayReturns=0,sameDayReturnedCents=0
   for(const r of refunds)if(r.on>=period.from&&r.on<=period.through){
    returns++
    returnedCents+=r.cents
    if(r.on===debit.on){sameDayReturns++;sameDayReturnedCents+=r.cents}
   }
   if(!Number.isSafeInteger(returnedCents)||!Number.isSafeInteger(area)||area<0||
      BigInt(start)+BigInt(placedCents)-BigInt(returnedCents)!==BigInt(finish))
    throw Error('principal movement')
   // A placement and a full same-day reversal have no overnight
   // balance. Distinguish that from a debit already closed before
   // the interval, even when both sides of the cutoff end at zero.
   const carriedFromPlacementCents=placedCents-sameDayReturnedCents
   if(carriedFromPlacementCents<0)throw Error('placement')
   const detail=period.principals[k]
   if(detail.position!==mid.position||detail.openingCents!==start||detail.closingCents!==finish||
      detail.placedCents!==placedCents||detail.returns!==returns||detail.returnedCents!==returnedCents||
      detail.sameDayReturns!==sameDayReturns||detail.sameDayReturnedCents!==sameDayReturnedCents||
      detail.intervalCentDays!==area)throw Error('split principal')
   const {openingAgeCentDays,returnedCentDays,closingAgeCentDays}=detail
   return {openingAgeCentDays,returnedCentDays,closingAgeCentDays,openingCents:start,placements:Number(placed),placedCents,returns,returnedCents,
    sameDayReturns,sameDayReturnedCents,carriedFromPlacementCents,
    clearedPlacements:Number(placed&&!carriedFromPlacementCents),
    partialPlacements:Number(sameDayReturnedCents>0&&carriedFromPlacementCents>0),
    closingCents:finish,intervalCentDays:area}
  }
  const a=left.principals[k],b=right.principals[k],total=whole.principals[k]
  if(a.openingAgeCentDays!==total.openingAgeCentDays||a.closingAgeCentDays!==b.openingAgeCentDays||
     b.closingAgeCentDays!==total.closingAgeCentDays)throw Error('split principal age')
  for(const field of ['placedCents','returns','returnedCents','sameDayReturns','sameDayReturnedCents','intervalCentDays','returnedCentDays'])
   if(BigInt(a[field])+BigInt(b[field])!==BigInt(total[field]))throw Error('split principal sum')
  parts.push({position:mid.position,
   throughCutoff:portion(left,opening?.principals[k].heldCents??0,mid.heldCents,mid.intervalCentDays),
   afterCutoff:portion(right,mid.heldCents,last.heldCents,last.intervalCentDays-mid.intervalCentDays)})
 }
 for(const [name,period] of [['throughCutoff',left],['afterCutoff',right]]){
  for(const field of ['openingCents','placements','placedCents','returns','returnedCents','sameDayReturns',
    'clearedPlacements','partialPlacements','carriedFromPlacementCents',
    'sameDayReturnedCents','closingCents','intervalCentDays'])
   if(parts.reduce((sum,p)=>sum+BigInt(p[name][field]),0n)!==BigInt(period[field]))throw Error('split total')
 }
 return parts
}

// Cross-check the individual clearances against the portfolio's closing
// balances. Only movement days are materialized, even over long holds.
function clearanceDays(positions,through,closing,area){
 const dates=new Map()
 function movement(on){
  if(!dates.has(on))dates.set(on,{on,placements:0,placedCents:0,principalsReturning:0,
   returns:0,returnedCents:0,cleared:0,returnedCentDays:0,
   sameDayReturnedCents:0,clearedPlacements:0,partialPlacements:0})
  return dates.get(on)
 }
 for(const p of positions){
  const start=movement(p.placedOn)
  start.placements++
  start.placedCents+=p.placedCents
  start.sameDayReturnedCents+=p.sameDayReturnedCents
  if(p.sameDayReturnedCents===p.placedCents)start.clearedPlacements++
  else if(p.sameDayReturnedCents)start.partialPlacements++
  for(const r of p.returnDays){
   const day=movement(r.on)
   day.principalsReturning++
   day.returns+=r.returns
   day.returnedCents+=r.returnedCents
   day.returnedCentDays+=r.returnedCents*r.heldNights
   if(!r.closingCents)day.cleared++
  }
 }
 const days=[...dates.values()].sort((a,b)=>a.on.localeCompare(b.on))
 let held=0n,exposure=0n,returned=0n,open=0
 for(const [i,d] of days.entries()){
  if(![d.placedCents,d.returnedCents,d.returnedCentDays].every(Number.isSafeInteger))throw Error()
  // Separate money released from prior nights from reversals on
  // placement. Gross settlement cannot be inferred from net movement.
  if(!Number.isSafeInteger(d.sameDayReturnedCents))throw Error()
  d.openingCents=Number(held)
  d.openingPositions=open
  d.priorReturnedCents=d.returnedCents-d.sameDayReturnedCents
  d.priorStillHeldCents=d.openingCents-d.priorReturnedCents
  d.carriedFromPlacementCents=d.placedCents-d.sameDayReturnedCents
  d.priorCleared=d.cleared-d.clearedPlacements
  if(d.priorReturnedCents<0||d.priorStillHeldCents<0||d.carriedFromPlacementCents<0||
     d.priorCleared<0||d.priorCleared>open||d.partialPlacements+d.clearedPlacements>d.placements)throw Error()
  open+=d.placements-d.cleared
  d.closingPositions=open
  held+=BigInt(d.placedCents)-BigInt(d.returnedCents)
  if(held!==BigInt(d.priorStillHeldCents)+BigInt(d.carriedFromPlacementCents)||
     open<0||(!open)!==(held===0n))throw Error()
  if(held<0n||held>BigInt(Number.MAX_SAFE_INTEGER))throw Error()
  d.closingCents=Number(held)
  const next=days[i+1]?.on
  d.nights=(Date.parse(next||through)-Date.parse(d.on))/86400000+(next?0:1)
  if(d.nights<1)throw Error()
  exposure+=held*BigInt(d.nights)
  returned+=BigInt(d.returnedCentDays)
 }
 for(const p of positions)returned+=BigInt(p.closingCents)*BigInt(p.heldNights)
 if(held!==closing||exposure!==area||returned!==area||
    open!==positions.filter(p=>p.closingCents>0).length)throw Error()
 return days
}

// --outside-clearance PREVIOUS CURRENT_DIGEST CASH_FOLDER EVENT_FOLDER ...
// A statement confirms a return through its end date. Cash stopped
// accruing exposure on the actual posting day, even for installments
// that cleared the same debit in different statement windows.
export function recoveryClearanceLocal(folders,input,folder,previous,current,now){
 const hold={reviewRequired:true,release:false,status:'verify principal clearance'}
 try{
  if(!hash(current)||poolDigest(input)!==current)return hold
  const verified=recoveryContinuityLocal(folders,input,folder,previous,now)
  if(verified.continuityDigest!==current)return hold
  const positions=[],later=new Map()
  for(const {report} of input.windows)for(const row of report.rows){
   if(!later.has(row.principalId))later.set(row.principalId,[])
   later.get(row.principalId).push(...row.returns)
  }
  let closing=0n,area=0n,atCutoff=0n
  for(const row of input.base.outside.report.rows){
   if(row.kind!=='hold'||!row.debit)continue
   const d=row.debit,trace=verified.lifetime.principals[positions.length]
   const end=trace.openPosition?verified.principalBalances[trace.openPosition-1]:null
   const events=[...[row.return].flat().filter(Boolean),...(later.get(d.id)||[])].sort((a,b)=>a.on.localeCompare(b.on))
   // Collapse only the display of returns posted on the same day.
   // Distinct proof and principal checks still cover every installment.
   const returnDays=[]
   const days=(start,end)=>(Date.parse(end)-Date.parse(start))/86400000
   let held=BigInt(d.cents),from=d.on,exposure=0n,early=0n,sameDay=0n
   const nights=day=>BigInt((Date.parse(day)-Date.parse(from))/86400000)
   for(const e of events){
    exposure+=held*nights(e.on)
    from=e.on
    held-=BigInt(e.cents)
    if(held<0n)return hold
    if(returnDays.at(-1)?.on!==e.on)returnDays.push({
     on:e.on,returns:0,returnedCents:0,heldNights:days(d.on,e.on),closingCents:0})
    const day=returnDays.at(-1)
    day.returns++
    day.returnedCents+=e.cents
    day.closingCents=Number(held)
    if(e.on===d.on)sameDay+=BigInt(e.cents)
    if(e.on<=verified.cutoff)early+=BigInt(e.cents)
   }
   exposure+=held*(nights(verified.through)+1n)
   const frozen=BigInt(d.cents)-early
   const clearedOn=held===0n?from:null
   const confirmedThrough=clearedOn?(end?end.clearedThrough:verified.cutoff):null
   // A return stops accruing that night. An outstanding balance
   // still occupies capital on the last confirmed night. The delay to
   // the statement end must never add to the clearance duration.
   const heldNights=clearedOn?days(d.on,clearedOn):days(d.on,verified.through)+1
   const confirmationLagDays=clearedOn?days(clearedOn,confirmedThrough):null
   const weighted=returnDays.reduce((area,r)=>area+BigInt(r.returnedCents)*BigInt(r.heldNights),
    held*BigInt(heldNights))
   if(weighted!==exposure||held!==BigInt(end?.heldCents??0)||frozen!==BigInt(end?.atCutoffCents??0)||
      exposure!==BigInt(trace.heldCentDays)||clearedOn&&(!confirmedThrough||clearedOn>confirmedThrough))return hold
   closing+=held
   area+=exposure
   atCutoff+=frozen
   positions.push({position:trace.position,placedOn:d.on,placedCents:d.cents,
    sameDayReturnedCents:Number(sameDay),atCutoffCents:Number(frozen),returns:events.length,
    lastReturnOn:events.at(-1)?.on??null,clearedOn,confirmedThrough,confirmationLagDays,heldNights,returnDays,
    closingCents:Number(held),heldCentDays:Number(exposure)})
  }
  if(positions.length!==verified.lifetime.principals.length||closing!==BigInt(verified.heldCents)||
     atCutoff!==BigInt(verified.heldAtCutoffCents)||area!==BigInt(verified.lifetime.heldCentDays)||
     poolDigest(input)!==current)return hold
  return {...hold,status:'historical principal clearance',cutoff:verified.cutoff,through:verified.through,
   closingCents:Number(closing),heldCentDays:Number(area),positions,
   movementDays:clearanceDays(positions,verified.through,closing,area)}
 }catch{return hold}
}

// --outside-aging PREVIOUS CURRENT_DIGEST DAY[,DAY...] CASH_FOLDER EVENT_FOLDER ...
// One proof replay for a series of closing dates. Age counts inclusive
// overnight balances since placement, not days since the last refund.
// A closed debit has no outstanding age, even if it incurred prior exposure.
export function recoveryAgingLocal(folders,input,folder,previous,current,days,now){
 const hold={reviewRequired:true,release:false,status:'verify principal aging'}
 try{
  if(!Array.isArray(days)||!days.length||days.length>31||!hash(current)||current!==poolDigest(input))return hold
  const closes=[]
  for(const day of days){
   if(!calendarDay(day)||day<=closes.at(-1)?.day)return hold
   closes.push({day,heldCents:0,openPositions:0,oldestDays:0,intervalCentDays:0,principals:[]})
  }
  const result=recoveryContinuityLocal(folders,input,folder,previous,now)
  if(result.continuityDigest!==current||days[0]<input.base.original.pool.at.slice(0,10)||days.at(-1)>result.through)return hold
  const later=new Map()
  for(const {report} of input.windows)for(const row of report.rows){
   if(!later.has(row.principalId))later.set(row.principalId,[])
   later.get(row.principalId).push(...row.returns)
  }
  const length=(from,to)=>(Date.parse(to)-Date.parse(from))/86400000
  const valid=n=>Number.isSafeInteger(n)&&n>=0
  // Walk cleared installments by principal. A return on the requested
  // date reduces that close, not the earlier ones. Missing activity
  // between dates accrues at the last known principal balance.
  const dates=[...new Set([...days,result.cutoff,result.through])].sort()
  // Always reconcile through the verified statement. Return any
  // unrequested remainder separately, keeping the requested cuts exact.
  const remainder=days.at(-1)<result.through
  if(remainder)closes.push({day:result.through,heldCents:0,openPositions:0,oldestDays:0,intervalCentDays:0,principals:[]})
  // A requested interval may span both the original statement and
  // later recovery proofs. Capture the frozen close in the same pass.
  const boundary=closes.findIndex(c=>c.day>result.cutoff)
  const split=boundary>=0&&closes[boundary-1]?.day!==result.cutoff
  const frozen=split?{day:result.cutoff,heldCents:0,openPositions:0,oldestDays:0,intervalCentDays:0,principals:[]}:null
  const byDay=new Map(closes.map(c=>[c.day,c]))
  if(split)byDay.set(result.cutoff,frozen)
  let count=0
  for(const row of input.base.outside.report.rows){
   if(row.kind!=='hold'||!row.debit)continue
   const trace=result.lifetime.principals[count++]
   const open=trace.openPosition?result.principalBalances[trace.openPosition-1]:null
   const d=row.debit
   const refunds=[...[row.return].flat().filter(Boolean),...(later.get(d.id)||[])].sort((a,b)=>a.on.localeCompare(b.on))
   let i=0,balance=d.cents,from=d.on,area=0,prior=0
   for(const day of dates){
    while(i<refunds.length&&refunds[i].on<=day){
     const p=refunds[i++]
     area+=balance*length(from,p.on)
     balance-=p.cents
     from=p.on
     if(!valid(area)||!valid(balance))return hold
    }
    const held=day<d.on?0:balance
    const accrued=area+(held?held*(1+length(from,day)):0)
    if(!valid(accrued)||day===result.cutoff&&
       (accrued!==trace.throughCutoffCentDays||held!==(open?.atCutoffCents??0))||
       day===result.through&&(accrued!==trace.heldCentDays||held!==(open?.heldCents??0)))return hold
    const close=byDay.get(day)
    if(!close)continue
    const ageDays=held?1+length(d.on,day):null
    const intervalCentDays=accrued-prior
    if(!valid(intervalCentDays))return hold
    if(close!==frozen)prior=accrued
    close.principals.push({position:trace.position,heldCents:held,ageDays,intervalCentDays})
    close.heldCents+=held
    if(held)close.openPositions++
    close.oldestDays=Math.max(close.oldestDays,ageDays??0)
    close.intervalCentDays+=intervalCentDays
    if(!valid(close.heldCents)||!valid(close.intervalCentDays))return hold
   }
   if(i!==refunds.length)return hold
  }
  if(count!==result.lifetime.principals.length||poolDigest(input)!==current)return hold
  const intervals=agingMovements(closes,input.base.original.pool.at.slice(0,10),input.base.outside.report.rows,later)
  if(intervals.reduce((n,r)=>n+BigInt(r.intervalCentDays),0n)!==BigInt(result.lifetime.heldCentDays)||
     closes.at(-1).heldCents!==result.heldCents)return hold
  if(split){
   // Replay with the boundary inserted. Only the second subinterval
   // has a different opening cohort. Never add positions across cuts.
   const end=closes[boundary],whole=intervals[boundary]
   const tail={...end,intervalCentDays:end.intervalCentDays-frozen.intervalCentDays,
    principals:end.principals.map((p,k)=>({...p,intervalCentDays:p.intervalCentDays-frozen.principals[k].intervalCentDays}))}
   const series=closes.toSpliced(boundary,1,frozen,tail)
   const parts=agingMovements(series,input.base.original.pool.at.slice(0,10),input.base.outside.report.rows,later)
   const left=parts[boundary],right=parts[boundary+1]
   if(left.openingAgeCentDays!==whole.openingAgeCentDays||left.closingAgeCentDays!==right.openingAgeCentDays||
      right.closingAgeCentDays!==whole.closingAgeCentDays)return hold
   for(const key of ['placements','placedCents','returns','returnedCents','sameDayReturns','sameDayReturnedCents','intervalCentDays','returnedCentDays'])
    if(BigInt(left[key])+BigInt(right[key])!==BigInt(whole[key]))return hold
   if(left.closingCents!==right.openingCents||right.closingCents!==whole.closingCents||
      parts.slice(0,boundary+1).reduce((sum,p)=>sum+BigInt(p.intervalCentDays),0n)!==BigInt(result.lifetime.throughCutoffCentDays))return hold
   whole.cutoffSplit={throughCutoff:left,afterCutoff:right}
   whole.cutoffPrincipals=cutoffPrincipals(input.base.outside.report.rows,later,
    closes[boundary-1],frozen,end,left,right,whole)
  }
  const afterLastClose=remainder?intervals.pop():null
  if(remainder)closes.pop()
  return {...hold,status:'historical principal aging',through:result.through,closes,intervals,afterLastClose}
 }catch{return hold}
}

// The parser creates every object in this tree. Do not opt callers
// into this shortcut by inspecting, copying or freezing their objects.
let frozenRequest
function freezeRequest(root){
 const stack=[root]
 while(stack.length){
  const value=stack.pop()
  if(value&&typeof value==='object'){
   for(const child of Object.values(value))if(child&&typeof child==='object')stack.push(child)
   Object.freeze(value)
  }
 }
 return root
}

// Run after all module constants have initialized, including calendarDay.
// node scripts/review-costs.mjs --concurrent EVENT_FOLDER ... < private.json
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const input=JSON.parse(readFileSync(0,'utf8'))
 if(/^--(?:outside(?:-|$)|receipts$|expenses$|reserved$)/.test(process.argv[2]))frozenRequest=freezeRequest(input)
 if(process.argv[2]==='--outside-clearance')console.log(JSON.stringify(recoveryClearanceLocal(process.argv.slice(6),input,process.argv[5],process.argv[3],process.argv[4])))
 else if(process.argv[2]==='--outside-aging')console.log(JSON.stringify(recoveryAgingLocal(process.argv.slice(7),input,process.argv[6],process.argv[3],process.argv[4],process.argv[5]?.split(','))))
 else if(process.argv[2]==='--outside-movements')console.log(JSON.stringify(recoveryMovementsLocal(process.argv.slice(7),input,process.argv[6],process.argv[3],process.argv[4],process.argv[5])))
 else if(process.argv[2]==='--outside-cutoff')console.log(JSON.stringify(recoveryCutoffLocal(process.argv.slice(7),input,process.argv[6],process.argv[3],process.argv[4],process.argv[5])))
 else if(process.argv[2]==='--outside-continuity')console.log(JSON.stringify(recoveryContinuityLocal(process.argv.slice(5),input,process.argv[4],process.argv[3])))
 else if(process.argv[2]==='--outside-recovery')console.log(JSON.stringify(outsideRecoveryLocal(process.argv.slice(4),input,process.argv[3])))
 else if(process.argv[2]==='--outside-drivers')console.log(JSON.stringify(outsideDriversLocal(process.argv.slice(4),input,process.argv[3])))
 else if(process.argv[2]==='--outside')console.log(JSON.stringify(reconcileOutsideLocal(process.argv.slice(4),input,process.argv[3])))
 else if(process.argv[2]==='--expenses')console.log(JSON.stringify(reconcileExpensesLocal(process.argv.slice(4),input,process.argv[3])))
 else if(process.argv[2]==='--receipts')console.log(JSON.stringify(reconcileCashLocal(process.argv.slice(4),input,process.argv[3])))
 else if(process.argv[2]==='--reserved')console.log(JSON.stringify(concurrentCashLocal(process.argv.slice(4),input,undefined,process.argv[3])))
 else if(process.argv[2]==='--concurrent')console.log(JSON.stringify(concurrentCashLocal(process.argv.slice(3),input)))
 else{
  const run=process.argv[3]==='--sensitivity'?sensitivityLocal:compareLocal
  console.log(JSON.stringify(run(process.argv[2],input)))
 }
}
