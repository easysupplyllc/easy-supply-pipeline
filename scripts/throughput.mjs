// Local only. Read verified private events as JSON on stdin. Never serve this file
// or a journal through the public site. Monetary fields are integer USD cents.
// Use one canonical event key per buyer/solicitation, including all offered lots.
// Each distinct receipt, order, invoice or work entry has a unique evidence key.
// Corrections use the same key and a higher integer version. A later final offer
// replaces the previous offer for its event, regardless of receipt identifier.
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {output} from '../src/output.js'
import {snapshot} from '../src/pipeline.js'
import updates from '../src/updates.json' with {type:'json'}

const date=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
const money=n=>Number.isSafeInteger(n)&&n>=0
const key=k=>typeof k==='string'&&k.trim()===k&&k.length>0&&k.length<=160
const stages=new Set(['approved','prepared','offer','award','order','sale','effort','bidCost'])
const tally=()=>({approved:0,prepared:0,submitted:0,unpriced:0,offeredCents:0,estimatedCents:0,
 won:0,awardCents:0,orderCents:0,salesCents:0,grossProfitCents:0,bidCostCents:0,
 minutes:0,missingCosts:0})
function sum(a,b){
 if(!Number.isSafeInteger(a+b))throw Error('Out of range')
 return a+b
}
function count(lines){
 if(!Array.isArray(lines)||!lines.length)return null
 let value=0,estimated=0,unpriced=false
 const seen=new Set()
 for(const line of lines){
  if(line?.basis==='option'||line?.basis==='alternative')continue
  if(!key(line?.line)||seen.has(line.line))return null
  seen.add(line.line)
  if(line.basis==='rateOnly'){unpriced=true;continue}
  if(!['base','evaluated'].includes(line.basis)||!money(line.extendedCents))return null
  value=sum(value,line.extendedCents)
  if(line.basis==='evaluated')estimated=sum(estimated,line.extendedCents)
 }
 return seen.size?{value,estimated,unpriced}:null
}
function windowStats(start,rows){
 const t=tally(),unique=new Set()
 for(const row of rows){
  if(row.day<start)continue
  const id=row.type+'|'+row.event
  const first=!unique.has(id)
  unique.add(id)
  if(row.type==='approved'||row.type==='prepared'){if(first)t[row.type]++;continue}
  if(row.type==='offer'){
   t.submitted++
   t.offeredCents=sum(t.offeredCents,row.offer.value)
   t.estimatedCents=sum(t.estimatedCents,row.offer.estimated)
   if(row.offer.unpriced)t.unpriced++
  }else if(row.type==='effort')t.minutes=sum(t.minutes,row.minutes)
  else if(row.type==='sale'){
   t.salesCents=sum(t.salesCents,row.cents)
   if(money(row.directCostCents))t.grossProfitCents=sum(t.grossProfitCents,row.cents-row.directCostCents)
   else t.missingCosts++
  }else{
   if(first&&row.type==='award')t.won++
   const k=row.type+'Cents'
   t[k]=sum(t[k],row.cents)
  }
 }
 // Unknown cost is not free. Never imply full time coverage or net income.
 if(t.missingCosts||!unique.size||!rows.some(r=>r.type==='sale'&&r.day>=start))t.grossProfitCents=null
 t.recordedMinutesPerSubmission=t.minutes&&t.submitted?t.minutes/t.submitted:null
 return t
}
function current(asOf,entries){
 const latest=new Map(),seen=new Map()
 for(const r of entries){
  if(!r||!key(r.evidence)||!date(r.day)||!key(r.event)||!stages.has(r.type)||!money(r.version))throw Error('Invalid journal row')
  if(r.day>asOf)continue
  // A newer correction must not conceal two conflicting versions of
  // the same older observation when a journal is replayed in reverse.
  const old=latest.get(r.evidence),id=JSON.stringify([r.evidence,r.version])
  if(old&&(old.event!==r.event||old.type!==r.type)||seen.has(id)&&!isDeepStrictEqual(seen.get(id),r))throw Error('Conflicting evidence')
  seen.set(id,r)
  if(!old||old.version<r.version)latest.set(r.evidence,r)
 }
 return latest
}
function journalRows(asOf,entries){
 if(!date(asOf)||!Array.isArray(entries))throw Error('Use an ET calendar date and an array')
 const prior=+asOf.slice(0,4)-1
 const anniversary=prior+asOf.slice(4)
 const start=new Date(Date.parse(date(anniversary)?anniversary:prior+'-02-28')+86400000).toISOString().slice(0,10)
 const latest=current(asOf,entries),offers=new Map(),sequences=new Set(),rows=[]
 let excluded=0
 for(const r of latest.values()){
  if(r.type==='offer'){
   if(!money(r.sequence))throw Error('Require an explicit final offer sequence')
   const prev=offers.get(r.event)
   const token=JSON.stringify([r.event,r.sequence])
   if(sequences.has(token))throw Error('Ambiguous final offer')
   sequences.add(token)
   if(!prev||prev.sequence<r.sequence)offers.set(r.event,r)
   continue
  }
  if(r.verified!==true||r.void===true){excluded++;continue}
  if(r.type==='effort'?!money(r.minutes):!['approved','prepared'].includes(r.type)&&!money(r.cents))throw Error('Missing effort or amount')
  rows.push(r)
 }
 for(const r of offers.values()){
  const offer=count(r.lines)
  if(!offer||r.verified!==true||r.timely!==true||r.void===true||!['received','won','lost'].includes(r.status)){
   excluded++
   continue
  }
  rows.push({...r,offer})
 }
 return {start,excluded,rows}
}
export function throughput(asOf,entries){
 const {start,excluded,rows}=journalRows(asOf,entries)
 return {asOf,rollingStart:start,excluded,month:windowStats(asOf.slice(0,7)+'-01',rows),rolling:windowStats(start,rows)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {asOf,entries}=JSON.parse(readFileSync(0,'utf8'))
 const result=throughput(asOf,entries)
 const ready=output(asOf,snapshot.records,updates.deliveries)
 console.log(JSON.stringify({...result,ready:ready.pace},null,2))
}

// Private sourcing context for an already ordered set of candidates.
// A trusted reviewer supplies the pin independently over the entire
// JSON selection, including document assignments and journal corrections.
// One canonical event per offer. No fuzzy buyer or product matching,
// scoring, rate extrapolation, sales credit or change to discovery order.
export function sourcingDigest(asOf,entries,review){
 return createHash('sha256').update(JSON.stringify(['sourcing results v1',asOf,entries,review])).digest('hex')
}
export function sourcingOutcomes(asOf,entries,review,pin){
 const hold={reviewRequired:true,release:false,status:'verify sourcing evidence'}
 try{
  const check=ok=>{if(!ok)throw Error('review')}
  const fields=(o,s)=>check(o&&Object.getPrototypeOf(o)===Object.prototype&&
   isDeepStrictEqual(Object.keys(o).sort(),s.split(' ').sort()))
  check(Array.isArray(entries)&&entries.length<=50000&&typeof pin==='string'&&pin===sourcingDigest(asOf,entries,review))
  fields(review,'verified complete history candidates')
  const {history,candidates}=review
  check(review.verified===true&&review.complete===true&&Array.isArray(history)&&history.length<=10000&&
   Array.isArray(candidates)&&candidates.length>0&&candidates.length<=1000)
  const {start,rows}=journalRows(asOf,entries)
  const submitted=new Map(),evidence=new Map(),used=new Set(entries.map(r=>r.evidence))
  for(const r of rows){
   if(r.type==='offer'&&r.day>=start)submitted.set(r.event,r)
   if(['award','order','sale'].includes(r.type)){
    if(!evidence.has(r.event))evidence.set(r.event,[])
    evidence.get(r.event).push(r)
   }
  }
  // A prospective candidate may already have screening effort or
  // approval. Never feed an event its own submission or outcome.
  const events=new Set(entries.filter(r=>['offer','award','order','sale'].includes(r.type)).map(r=>r.event))
  const counts=new Map()
  const scope=r=>{
   check(key(r.event)&&key(r.buyer)&&key(r.product)&&['direct','partner'].includes(r.path))
   return JSON.stringify([r.buyer,r.product,r.path])
  }
  // Reconcile all qualifying final offers, even losses and pending
  // results outside the proposed buyers. A missing row is not a loss.
  for(const row of history){
   fields(row,'event buyer product path receipt version result')
   const id=scope(row),offer=submitted.get(row.event),result=row.result
   check(offer&&offer.evidence===row.receipt&&offer.version===row.version&&submitted.delete(row.event))
   const actual=evidence.get(row.event)??[]
   const consistent=r=>['buyer','product','path'].every(k=>r[k]===undefined||r[k]===row[k])
   check(consistent(offer)&&actual.every(r=>consistent(r)&&offer.status==='won'&&r.day>=offer.day))
   const totals=counts.get(id)??{won:0,lost:0,pending:0}
   if(offer.status==='received'){
    check(result===null)
    totals.pending++
   }else{
    fields(result,'day status evidence verified')
    check(result.verified===true&&result.status===offer.status&&key(result.evidence)&&
     date(result.day)&&result.day>=offer.day&&result.day<=asOf)
    if(offer.status==='won'){
     // Several awarded lots can support only one event outcome.
     const award=actual.find(r=>r.type==='award'&&r.evidence===result.evidence)
     check(award&&award.day===result.day)
     totals.won++
    }else{
     // A loss needs a separate reviewed source, never an old
     // receipt, a recycled observation or an absence of orders.
     check(offer.status==='lost'&&!used.has(result.evidence))
     used.add(result.evidence)
     totals.lost++
    }
   }
   counts.set(id,totals)
  }
  check(!submitted.size)
  const selected=new Map()
  const context=candidates.map((candidate,index)=>{
   fields(candidate,'event buyer product path')
   const totals=counts.get(scope(candidate))
   check(!events.has(candidate.event))
   const prior=selected.get(candidate.event)
   if(prior)check(prior.buyer===candidate.buyer&&prior.product===candidate.product&&!prior.paths.has(candidate.path))
   else selected.set(candidate.event,{buyer:candidate.buyer,product:candidate.product,paths:new Set()})
   selected.get(candidate.event).paths.add(candidate.path)
   return {index,...(totals??{won:0,lost:0,pending:0})}
  })
  return {...hold,status:'reviewed sourcing history',start,context}
 }catch{return hold}
}

// Optional private supplement to sourcingOutcomes. A second trusted
// review binds the exact selection to independently pinned fulfillment,
// costs and adjustments. Omitted wins have unknown volume. Never use a
// second invoice, a same-day split or a renewal as a later release.
export function sourcingVolumeDigest(selectionPin,batches){
 return createHash('sha256').update(JSON.stringify(['sourcing base volume v1',selectionPin,batches])).digest('hex')
}
export function sourcingVolume(asOf,entries,review,selectionPin,batches,pin){
 return reviewedVolume(asOf,entries,review,selectionPin,batches,pin,false)
}
// Private, descriptive subset only. Use the same complete batch proofs,
// including credits and recorded effort. No rate for unreviewed wins,
// no imputation for losses and no extrapolation to an upcoming offer.
export function sourcingContribution(asOf,entries,review,selectionPin,batches,pin){
 return reviewedVolume(asOf,entries,review,selectionPin,batches,pin,true)
}
function grossRate(gross,minutes){
 const numerator=BigInt(gross)*60n,denominator=BigInt(minutes)
 const rate=Number(numerator/denominator-(numerator%denominator<0n?1n:0n))
 if(!Number.isSafeInteger(rate))throw Error('Rate out of range')
 return rate
}
function reviewedVolume(asOf,entries,review,selectionPin,batches,pin,contribution){
 const hold={reviewRequired:true,release:false,status:contribution?'verify sourcing contribution':'verify sourcing volume'}
 try{
  const check=ok=>{if(!ok)throw Error('review')}
  const history=sourcingOutcomes(asOf,entries,review,selectionPin)
  check(history.context&&Array.isArray(batches)&&batches.length<=review.history.length&&
   typeof pin==='string'&&pin===sourcingVolumeDigest(selectionPin,batches))
  const wins=new Map(),journals=new Map(),used=new Set()
  for(const r of review.history){
   if(r.result?.status==='won'){
    wins.set(r.event,r)
    journals.set(r.event,[])
   }else if(r.result)used.add(r.result.evidence)
  }
  for(const r of entries){
   used.add(r.evidence)
   journals.get(r.event)?.push(r)
  }
  const keyOf=r=>JSON.stringify([r.buyer,r.product,r.path])
  const totals=new Map(),costByScope=new Map()
  for(const batch of batches){
   const {orders,orderPin,costs,costPin,adjustments,adjustmentPin}=batch
   check(isDeepStrictEqual(batch,{orders,orderPin,costs,costPin,adjustments,adjustmentPin}))
   const {event,path,revision}=orders,row=wins.get(event)
   check(row&&wins.delete(event)&&path===row.path)
   const journal=journals.get(event),latest=current(asOf,journal)
   for(const id of [row.receipt,row.result.evidence]){
    const proof=latest.get(id)
    check(proof.revision===revision&&(proof.basis===undefined||proof.basis==='base'))
   }
   // Even no credits requires a separately pinned complete register.
   const empty={asOf,ordersHash:orderPin,costsHash:costPin,verified:true,complete:true,credits:[],refunds:[]}
   const none=isDeepStrictEqual(adjustments,empty)
   check(adjustmentPin===adjustmentsDigest(adjustments))
   const args=[asOf,journal,orders,orderPin,costs,costPin]
   const result=none?reconcileBaseOrders(...args):reconcileAdjustedOrders(...args,adjustments,adjustmentPin)
   check(result.status==='reconciled')
   // Each reconciliation enforces local uniqueness. Also reject
   // evidence spent in a different event or as a loss document.
   const external=new Set()
   for(const list of [orders.cash,costs.proofs,adjustments.credits,adjustments.refunds])
    for(const x of list)external.add(x.evidence)
   for(const id of external){check(!used.has(id));used.add(id)}
   const days=new Map(),net=new Map()
   for(const r of orders.rows){
    if(r.type==='order'){
     check(r.day>=row.result.day)
     days.set(r.evidence,r.day)
    }
    if(r.type==='sale')net.set(r.order,sum(net.get(r.order)??0,r.cents))
   }
   for(const c of adjustments.credits)net.set(c.order,sum(net.get(c.order),-c.cents))
   const first=[...days.values()].sort()[0]
   const id=keyOf(row),volume=totals.get(id)??{reviewedWins:0,baseOrders:0,fullyCredited:0,
    netSalesCents:0,laterOrdersWithSales:0,laterNetSalesCents:0}
   if(contribution){
    const costs=costByScope.get(id)??{directCostCents:0,bidCostCents:0,minutes:0}
    for(const k of Object.keys(costs))costs[k]=sum(costs[k],result[k])
    costByScope.set(id,costs)
   }
   volume.reviewedWins++
   volume.baseOrders+=result.orderCount
   volume.netSalesCents=sum(volume.netSalesCents,result.salesCents)
   let total=0
   for(const [order,cents] of net){
    check(money(cents)&&days.has(order))
    total=sum(total,cents)
    if(!cents)volume.fullyCredited++
    else if(days.get(order)>first){
     volume.laterOrdersWithSales++
     volume.laterNetSalesCents=sum(volume.laterNetSalesCents,cents)
    }
   }
   check(total===result.salesCents&&net.size===result.orderCount)
   totals.set(id,volume)
  }
  const context=history.context.map(r=>{
   const id=keyOf(review.candidates[r.index]),volume=totals.get(id)
   const row={...r,unknownWins:r.won-(volume?.reviewedWins??0),volume:volume?{...volume}:null}
   if(!contribution)return row
   const costs=costByScope.get(id)
   if(!costs)return {...row,reviewedContribution:null}
   // Combine the underlying totals, never average per-order rates.
   const gross=sum(volume.netSalesCents,-costs.directCostCents)
   // Only this reviewed subset's recorded bid costs and minutes.
   // Keep the gross rate distinct and round each from its own total.
   const afterBidCostCents=sum(gross,-costs.bidCostCents)
   return {...row,reviewedContribution:{...costs,grossProfitCents:gross,
    afterBidCostCents,grossCentsPerHour:grossRate(gross,costs.minutes),
    afterBidCostCentsPerHour:grossRate(afterBidCostCents,costs.minutes)}}
  })
  return {...history,status:contribution?'reviewed sourcing contribution':'reviewed sourcing volume',context}
 }catch{return hold}
}

// Private supplement for separately submitted, separately won base
// contracts. A matching buyer, product and path never establish lineage.
// The trusted caller pins independent renewal documentation against the
// reviewed volume selection, including corrections. This is a subset of
// existing sales, never additional revenue or an option on an old award.
export function renewalDigest(volumePin,links){
 return createHash('sha256').update(JSON.stringify(['sourcing renewal links v1',volumePin,links])).digest('hex')
}
export function sourcingRenewals(asOf,entries,review,selectionPin,batches,volumePin,links,pin){
 const hold={reviewRequired:true,release:false,status:'verify renewal evidence'}
 try{
  const check=ok=>{if(!ok)throw Error('review')}
  const result=sourcingVolume(asOf,entries,review,selectionPin,batches,volumePin)
  check(result.context&&Array.isArray(links)&&links.length<=review.history.length&&
   typeof pin==='string'&&pin===renewalDigest(volumePin,links))
  const latest=current(asOf,entries),spent=new Set(entries.map(r=>r.evidence))
  const won=new Map(),sales=new Map()
  for(const r of review.history){
   if(r.result)spent.add(r.result.evidence)
   if(r.result?.status==='won')won.set(r.event,r)
  }
  // Only use batches that already reconciled as a set. The external
  // proofs cannot be recycled as evidence of a successor award.
  for(const {orders,costs,adjustments} of batches){
   for(const list of [orders.cash,costs.proofs,adjustments.credits,adjustments.refunds])
    for(const x of list)spent.add(x.evidence)
   let net=0
   for(const r of orders.rows)if(r.type==='sale')net=sum(net,r.cents)
   for(const c of adjustments.credits)net=sum(net,-c.cents)
   check(money(net))
   sales.set(orders.event,net)
  }
  const scope=r=>JSON.stringify([r.buyer,r.product,r.path])
  const prior=new Set(),successors=new Set(),groups=new Map()
  function verifiedWin(event,version){
   const r=won.get(event)
   const offer=latest.get(r.receipt),award=latest.get(r.result.evidence)
   check(award.version===version&&key(award.revision)&&award.revision===offer.revision&&
    [offer,award].every(x=>x.basis===undefined||x.basis==='base'))
   return r
  }
  for(const link of links){
   const {from,fromVersion,to,toVersion,evidence,day}=link
   check(isDeepStrictEqual(link,{from,fromVersion,to,toVersion,evidence,day,verified:true})&&
    key(evidence)&&!spent.has(evidence)&&!prior.has(from)&&!successors.has(to))
   const a=verifiedWin(from,fromVersion),b=verifiedWin(to,toVersion)
   // No branches, merges, same-day assumptions or circular links.
   const id=scope(b)
   check(id===scope(a)&&a.result.day<latest.get(b.receipt).day&&
    date(day)&&day>=b.result.day&&day<=asOf)
   spent.add(evidence)
   prior.add(from)
   successors.add(to)
   const g=groups.get(id)??{linkedWins:0,unknownVolume:0,linkedBaseNetSalesCents:null}
   g.linkedWins++
   if(!sales.has(to))g.unknownVolume++
   else g.linkedBaseNetSalesCents=sum(g.linkedBaseNetSalesCents??0,sales.get(to))
   groups.set(id,g)
  }
  const context=result.context.map(r=>{
   const g=groups.get(scope(review.candidates[r.index]))
   return {...r,renewalSubset:g?{...g}:null}
  })
  return {...result,status:'reviewed sourcing renewals',context}
 }catch{return hold}
}

// Local, single base order, one buyer unit and price. A trusted reviewer
// independently pins the complete selected journal rows and the cash
// applications through asOf. Pass only JSON data. No forecasts, credit
// memos, prepayments from buyers, inventory pools or unallocated cash.
// Receipts settle a verified sale, never create one. Payments settle
// recognized direct or pursuit costs, never deduct the same cost twice.
export function fulfillmentDigest(review){
 return createHash('sha256').update(JSON.stringify(['base order actuals v1',review])).digest('hex')
}
export function reconcileFulfillment(asOf,entries,review,pin){
 return reconcileOrders(asOf,entries,review,pin,null)
}

// Multiple base orders for one event, path and revision. An independent
// cost register proves each sale cost and pursuit expense. A cash record
// is one complete bank movement, even if applied across several invoices.
// Reviews (including cash history) and cost records need separate trusted
// pins. The digest helpers do not establish trust. No voids or refunds.
export function ordersDigest(review){
 return createHash('sha256').update(JSON.stringify(['multiple base orders v1',review])).digest('hex')
}
export function costsDigest(costs){
 return createHash('sha256').update(JSON.stringify(['actual order costs v1',costs])).digest('hex')
}
export function reconcileBaseOrders(asOf,entries,review,pin,costs,costPin){
 return reconcileOrders(asOf,entries,review,pin,{costs,costPin})
}
// A separately reviewed, complete adjustment register for already
// recognized base sales. No inventory recovery or cost reversal is
// inferred. Renew the cost register and effort records independently.
export function adjustmentsDigest(input){
 return createHash('sha256').update(JSON.stringify(['base sale adjustments v1',input])).digest('hex')
}
export function reconcileAdjustedOrders(asOf,entries,review,pin,costs,costPin,adjustments,adjustmentPin){
 return reconcileOrders(asOf,entries,review,pin,{costs,costPin,adjustments,adjustmentPin})
}
// Optional fourth reviewed register. The adjustments pin already binds
// the exact cost and order reviews. Each allowance reduces recognized
// cost once. Only a separate settlement moves cash. No salvage value,
// unverified recovery, pooled balances or automatic labor adjustment.
export function returnCostsDigest(input){
 return createHash('sha256').update(JSON.stringify(['base return costs v1',input])).digest('hex')
}
export function reconcileReturnCosts(asOf,entries,review,pin,costs,costPin,adjustments,adjustmentPin,returns,returnPin){
 return reconcileOrders(asOf,entries,review,pin,{costs,costPin,adjustments,adjustmentPin,returns,returnPin})
}
// Optional independent review of complete supplier bank credits. Each
// current deposit binds the exact returns register and all of its
// allocations. Bank corrections replace the entire prior distribution.
// The same deposit cannot also appear as a single-line settlement.
export function supplierSettlementsDigest(bank){
 return createHash('sha256').update(JSON.stringify(['supplier bank credits v1',bank])).digest('hex')
}
export function reconcileSupplierSettlements(asOf,entries,review,pin,costs,costPin,adjustments,adjustmentPin,
 returns,returnPin,bank,bankPin){
 return reconcileOrders(asOf,entries,review,pin,{costs,costPin,adjustments,adjustmentPin,returns,returnPin,bank,bankPin})
}
// Local, opt-in review of actual bank debits. A correction to a
// deposit replaces that receipt. A reversal instead leaves the gross
// receipt and the supplier allowance intact and moves cash on its day.
export function reversalsDigest(review){
 return createHash('sha256').update(JSON.stringify(['supplier bank reversals v1',review])).digest('hex')
}
export function reconcileSupplierReversals(asOf,entries,review,pin,costs,costPin,adjustments,adjustmentPin,
 returns,returnPin,bank,bankPin,reversals,reversalPin){
 return reconcileOrders(asOf,entries,review,pin,
  {costs,costPin,adjustments,adjustmentPin,returns,returnPin,bank,bankPin,reversals,reversalPin})
}
function bankReversals(multi,asOf,{current:receipts,versions:history},open,dates,movement,exact,check){
 const {reversals:x,reversalPin,bankPin}=multi
 check(typeof reversalPin==='string'&&reversalPin===reversalsDigest(x))
 exact(x,'asOf verified complete bankHash debits')
 check(x.asOf===asOf&&x.complete===true&&x.verified===true&&x.bankHash===bankPin&&
  Array.isArray(x.debits)&&x.debits.length>0&&x.debits.length<=2000)
 // Each correction is explicit. Never silently replace an unversioned
 // debit, move its identity to another deposit or mask a disputed pair.
 const versions=new Set(),current=new Map(),ordered=[],historical=new Map()
 for(const d of x.debits){
  // One bank debit has one custody record and one cash date. Allow
  // an explicit split only within the same named deposit version.
  const split=Object.hasOwn(d,'allocations')
  const versioned=Object.hasOwn(d,'version')
  exact(d,'evidence verified day cents deposit depositVersion '+(versioned?'version ':'')+(split?'allocations':'entry payment'))
  const old=current.get(d.evidence)
  check(key(d.evidence)&&d.verified===true&&date(d.day)&&d.day<=asOf&&
   (!versioned||money(d.version))&&(!old||versioned&&Object.hasOwn(old,'version')&&old.deposit===d.deposit))
  const id=JSON.stringify([d.evidence,versioned?d.version:null])
  check(!versions.has(id))
  versions.add(id)
  check(key(d.deposit)&&money(d.depositVersion))
  const receipt=history.get(JSON.stringify([d.deposit,d.depositVersion]))
  if(versioned)ordered.push(d)
  check(receipt&&receipt.version===d.depositVersion&&receipt.day<=d.day)
  const parts=split?d.allocations:[d]
  check(Array.isArray(parts)&&parts.length>=(split?2:1)&&parts.length<=receipt.allocations.length)
  let total=0
  const lines=new Map()
  for(const part of parts){
   if(split)exact(part,'entry payment cents')
   const line=receipt.allocations.find(a=>a.entry===part.entry&&a.payment===part.payment)
   check(line&&!lines.has(line)&&money(part.cents)&&part.cents>0&&part.cents<=line.cents)
   // Key on the pinned receipt version, even for shared JS objects.
   // Corrections within one evidence chain replace each other. Across
   // independent chains there is no shared revision clock, so require
   // even the largest claims to fit together on that historical line.
   if(receipts.get(d.deposit).version!==d.depositVersion){
    const key=JSON.stringify([d.deposit,d.depositVersion,line.entry,line.payment])
    if(!historical.has(key))historical.set(key,{limit:line.cents,claims:new Map()})
    const {claims}=historical.get(key)
    claims.set(d.evidence,Math.max(claims.get(d.evidence)??0,part.cents))
   }
   lines.set(line,part.cents)
   total=sum(total,part.cents)
  }
  check(total===d.cents)
  if(!old||old.version<d.version)current.set(d.evidence,{...d,lines})
 }
 for(const {limit,claims} of historical.values()){
  let used=0
  for(const cents of claims.values())used=sum(used,cents)
  check(used<=limit)
 }
 // Check the whole chain, even when the newest correction arrived
 // first. Only a superseded debit may still cite an earlier receipt.
 ordered.sort((a,b)=>a.version-b.version)
 const deposits=new Map(),last=new Map()
 for(const d of ordered){
  check(d.depositVersion>=(last.get(d.evidence)??0))
  last.set(d.evidence,d.depositVersion)
 }
 let reversed=0
 for(const d of current.values()){
  check(receipts.get(d.deposit).version===d.depositVersion)
  movement(d)
  const consumed=deposits.get(d.deposit)??new Map()
  deposits.set(d.deposit,consumed)
  for(const [line,cents] of d.lines){
   // Single and split debits draw from the same original allocation.
   // A reversal never restores gross settlement capacity.
   const used=sum(consumed.get(line)??0,cents)
   check(used<=line.cents)
   consumed.set(line,used)
   const account=open.get(line.sale)
   account.debit=sum(account.debit,-cents)
  }
  const cash=dates.get(d.day)??{credit:0,debit:0}
  cash.debit=sum(cash.debit,d.cents)
  dates.set(d.day,cash)
  reversed=sum(reversed,d.cents)
 }
 return reversed
}
function supplierReceipts(multi,asOf,entries,movement,exact,check,apply){
 const {bank,bankPin,returnPin}=multi
 check(typeof bankPin==='string'&&bankPin===supplierSettlementsDigest(bank))
 exact(bank,'asOf verified complete receipts')
 check(bank.asOf===asOf&&bank.verified===true&&bank.complete===true&&Array.isArray(bank.receipts)&&
  bank.receipts.length>0&&bank.receipts.length<=2000)
 const versions=new Map(),current=new Map()
 for(const r of bank.receipts){
  exact(r,'evidence version verified day cents returnsHash allocations')
  check(key(r.evidence)&&money(r.version)&&r.verified===true&&date(r.day)&&r.day<=asOf&&
   money(r.cents)&&r.cents>0&&typeof r.returnsHash==='string'&&/^[a-f0-9]{64}$/.test(r.returnsHash)&&
   Array.isArray(r.allocations)&&r.allocations.length>0&&r.allocations.length<=32)
  let total=0
  const pairs=new Set()
  for(const a of r.allocations){
   exact(a,'entry payment paymentVersion sale saleVersion order orderVersion credit proof cents')
   const pair=JSON.stringify([a.entry,a.payment])
   check([a.entry,a.payment,a.sale,a.order,a.credit,a.proof].every(key)&&
    [a.paymentVersion,a.saleVersion,a.orderVersion,a.cents].every(money)&&a.cents>0&&!pairs.has(pair))
   pairs.add(pair)
   total=sum(total,a.cents)
  }
  const id=JSON.stringify([r.evidence,r.version])
  check(total===r.cents&&(!versions.has(id)||isDeepStrictEqual(versions.get(id),r)))
  versions.set(id,r)
  if(!current.has(r.evidence)||current.get(r.evidence).version<r.version)current.set(r.evidence,r)
 }
 // Replay each historical receipt cited by a debit in isolation
 // against the pinned allowances and payments. It neither supplies
 // cash nor consumes capacity from the corrected distribution.
 const validate=(r,trial)=>{
  check(r.returnsHash===returnPin)
  for(const a of r.allocations){
   const e=entries.get(a.entry)
   check(e?.allowance&&e.sale===a.sale&&e.credit===a.credit&&e.proof===a.proof&&
    e.order===a.order&&e.orderVersion===a.orderVersion&&e.saleVersion===a.saleVersion)
   apply(a,r.day,trial)
  }
 }
 if(Object.hasOwn(multi,'reversals')){
  const debits=multi.reversals.debits
  check(Array.isArray(debits)&&debits.length<=2000)
  const seen=new Set()
  for(const d of debits){
   const r=versions.get(JSON.stringify([d.deposit,d.depositVersion]))
   check(r)
   if(current.get(d.deposit)===r||seen.has(r))continue
   seen.add(r)
   validate(r,{entries:new Map(),payments:new Map()})
  }
 }
 for(const r of current.values()){
  movement(r)
  validate(r)
 }
 return {current,versions}
}
function returnCosts(multi,asOf,credits,latest,open,dates,direct,movement,exact,check){
 const x=multi.returns
 check(typeof multi.returnPin==='string'&&multi.returnPin===returnCostsDigest(x))
 exact(x,'asOf adjustmentsHash verified complete entries settlements')
 check(x.asOf===asOf&&x.adjustmentsHash===multi.adjustmentPin&&x.verified===true&&x.complete===true&&
  Array.isArray(x.entries)&&x.entries.length>0&&x.entries.length<=2000&&
  Array.isArray(x.settlements)&&x.settlements.length<=2000)
 const proofs=new Map(multi.costs.proofs.map(p=>[p.evidence,p]))
 const entries=new Map(),claimed=new Map(),collected=new Map()
 let supplierCreditCents=0,handlingCents=0,supplierReceivedCents=0,handlingPaidCents=0
 for(const e of x.entries){
  exact(e,'day evidence verified credit proof saleVersion orderVersion kind cents')
  movement(e)
  const c=credits.get(e.credit)?.row,p=proofs.get(e.proof)
  check(c&&p&&p.appliedTo===c.sale&&p.order===c.order&&e.saleVersion===c.saleVersion&&
   e.orderVersion===c.orderVersion&&e.day>=c.day)
  const allowance=e.kind==='supplier credit'
  if(allowance){
   const amount=sum(claimed.get(e.proof)??0,e.cents)
   check(amount<=p.cents)
   claimed.set(e.proof,amount)
   supplierCreditCents=sum(supplierCreditCents,e.cents)
   const account=open.get(c.sale)
   account.debit=sum(account.debit,-e.cents)
  }else{
   check(e.kind==='handling'&&c.kind==='return')
   handlingCents=sum(handlingCents,e.cents)
  }
  entries.set(e.evidence,{sale:c.sale,order:c.order,credit:e.credit,proof:e.proof,orderVersion:e.orderVersion,
   saleVersion:e.saleVersion,day:e.day,remaining:e.cents,allowance})
 }
 // One capacity per allowance and per paid invoice allocation, shared
 // by legacy single settlements and independently checked bank splits.
 const apply=(r,day,trial)=>{
  const e=entries.get(r.entry)
  const available=trial?.entries.get(r.entry)??e?.remaining
  check(e&&day>=e.day&&available>=r.cents)
  if(trial)trial.entries.set(r.entry,available-r.cents)
  else e.remaining-=r.cents
  const cash=dates.get(day)??{credit:0,debit:0}
  if(e.allowance){
   const payment=latest.get(r.payment)
   check(payment?.kind==='payment'&&payment.version===r.paymentVersion&&day>=payment.day)
   const allocation=payment.applications.find(row=>row.appliedTo===e.sale)
   const id=JSON.stringify([r.payment,e.sale]),amount=sum(trial?.payments.get(id)??collected.get(id)??0,r.cents)
   check(allocation&&amount<=allocation.cents)
   if(trial)return trial.payments.set(id,amount)
   collected.set(id,amount)
   supplierReceivedCents=sum(supplierReceivedCents,r.cents)
   const account=open.get(e.sale)
   account.debit=sum(account.debit,r.cents)
   cash.credit=sum(cash.credit,r.cents)
  }else{
   handlingPaidCents=sum(handlingPaidCents,r.cents)
   cash.debit=sum(cash.debit,r.cents)
  }
  dates.set(day,cash)
 }
 for(const r of x.settlements){
  exact(r,'day evidence verified entry cents'+(entries.get(r.entry)?.allowance?' payment paymentVersion':''))
  movement(r)
  apply(r,r.day)
 }
 let reversals
 if(Object.hasOwn(multi,'bank')){
  const receipts=supplierReceipts(multi,asOf,entries,movement,exact,check,apply)
  if(Object.hasOwn(multi,'reversals')){
   const supplierReversedCents=bankReversals(multi,asOf,receipts,open,dates,movement,exact,check)
   reversals={supplierReversedCents,netSupplierReceivedCents:supplierReceivedCents-supplierReversedCents}
  }
 }
 // Keep excess supplier payments on the original invoice. They are
 // neither incoming cash nor offsets against unrelated freight bills.
 let supplierReceivableCents=0,unpaidCostCents=handlingCents-handlingPaidCents
 for(const {debit} of open.values()){
  if(debit<0)supplierReceivableCents=sum(supplierReceivableCents,-debit)
  else unpaidCostCents=sum(unpaidCostCents,debit)
 }
 return {originalDirectCostCents:direct,supplierCreditCents,handlingCents,supplierReceivedCents,
  handlingPaidCents,supplierReceivableCents,unpaidCostCents,...reversals}
}
function reconcileOrders(asOf,entries,review,pin,multi){
 const hold={status:'verify fulfillment evidence'}
 try{
  function check(ok){if(!ok)throw Error('verify')}
  function exact(o,fields){
   check(o&&Object.getPrototypeOf(o)===Object.prototype&&isDeepStrictEqual(Object.keys(o).sort(),fields.split(' ').sort()))
  }
  const positive=n=>money(n)&&n>0
  check(date(asOf)&&Array.isArray(entries)&&typeof pin==='string'&&pin===(multi?ordersDigest:fulfillmentDigest)(review))
  exact(review,'asOf event path revision currency verified complete rows cash')
  const {event,path,revision,rows,cash}=review
  check(asOf===review.asOf&&key(event)&&key(revision)&&['direct','partner'].includes(path)&&review.currency==='USD'&&
   review.verified===true&&review.complete===true&&Array.isArray(rows)&&rows.length<=1000&&Array.isArray(cash)&&cash.length<=2000)
  const selected=new Map([...current(asOf,entries)].filter(([,r])=>r.event===event&&['order','sale','effort','bidCost'].includes(r.type)))
  const used=new Set(entries.map(r=>r.evidence)),open=new Map(),dates=new Map()
  const orders=rows.filter(r=>r.type==='order')
  check((multi?orders.length>=2:orders.length===1)&&rows.length===selected.size)
  const byOrder=new Map(),fulfilled=new Map()
  const common='event evidence day version type verified path revision basis'
  for(const order of orders){
   exact(order,common+' unit quantity unitCents cents')
   check(key(order.unit)&&positive(order.quantity)&&positive(order.unitCents)&&positive(order.cents)&&
    order.quantity*order.unitCents===order.cents)
   byOrder.set(order.evidence,order)
   fulfilled.set(order.evidence,0)
  }
  const supported=new Map()
  if(multi){
   const {costs,costPin}=multi
   check(typeof costPin==='string'&&costsDigest(costs)===costPin)
   exact(costs,'asOf event path revision currency verified complete proofs')
   check(costs.asOf===asOf&&costs.event===event&&costs.path===path&&costs.revision===revision&&
    costs.currency==='USD'&&costs.verified===true&&costs.complete===true&&Array.isArray(costs.proofs)&&costs.proofs.length<=rows.length)
   for(const proof of costs.proofs){
    exact(proof,'evidence verified order orderVersion appliedTo version cents')
    check(key(proof.evidence)&&!used.has(proof.evidence)&&proof.verified===true&&!supported.has(proof.appliedTo))
    used.add(proof.evidence)
    supported.set(proof.appliedTo,proof)
   }
  }
  let sales=0,direct=0,pursuit=0,minutes=0,received=0,paid=0
  for(const row of rows){
   check(isDeepStrictEqual(selected.get(row.evidence),row)&&selected.delete(row.evidence)&&row.verified===true&&
    row.path===path&&row.revision===revision&&row.basis==='base')
   if(row.type==='order')continue
   const order=byOrder.get(row.order)
   check(order)
   if(multi&&row.type!=='effort'){
    const proof=supported.get(row.evidence)
    check(proof&&proof.order===order.evidence&&proof.orderVersion===order.version&&proof.version===row.version&&
     proof.cents===(row.type==='sale'?row.directCostCents:row.cents))
    supported.delete(row.evidence)
   }
   if(row.type==='effort'){
    exact(row,common+' order minutes')
    check(positive(row.minutes))
    minutes=sum(minutes,row.minutes)
   }else if(row.type==='bidCost'){
    exact(row,common+' order cents')
    check(positive(row.cents))
    pursuit=sum(pursuit,row.cents)
    open.set(row.evidence,{debit:row.cents,credit:0})
   }else{
    exact(row,common+' order cents directCostCents quantity unit recognized')
    check(row.type==='sale'&&row.recognized===true&&row.day>=order.day&&row.unit===order.unit&&positive(row.quantity)&&
     positive(row.cents)&&row.cents===row.quantity*order.unitCents&&money(row.directCostCents))
    fulfilled.set(row.order,sum(fulfilled.get(row.order),row.quantity))
    sales=sum(sales,row.cents)
    direct=sum(direct,row.directCostCents)
    open.set(row.evidence,{debit:row.directCostCents,credit:row.cents,day:row.day})
   }
  }
  check(!selected.size&&!supported.size&&minutes>0)
  for(const order of orders){
   const n=fulfilled.get(order.evidence)
   check(n>0&&n<=order.quantity)
  }
  const live=new Map(rows.map(r=>[r.evidence,r]))
  const latest=new Map(),history=new Map()
  for(const r of cash){
   exact(r,multi?'evidence version verified day applications kind cents':'evidence verified day appliedTo kind cents')
   check(key(r.evidence)&&!used.has(r.evidence)&&r.verified===true&&date(r.day)&&r.day<=asOf&&positive(r.cents))
   const prev=latest.get(r.evidence)
   if(!multi)check(!prev)
   else{
    check(money(r.version)&&(!prev||prev.kind===r.kind)&&Array.isArray(r.applications)&&
     r.applications.length>0&&r.applications.length<=rows.length)
    const id=JSON.stringify([r.evidence,r.version])
    check(!history.has(id)||isDeepStrictEqual(history.get(id),r))
    history.set(id,r)
    let applied=0
    const seen=new Set()
    for(const a of r.applications){
     exact(a,'appliedTo order orderVersion version cents')
     check(key(a.order)&&key(a.appliedTo)&&!seen.has(a.appliedTo)&&money(a.version)&&money(a.orderVersion)&&positive(a.cents))
     seen.add(a.appliedTo)
     applied=sum(applied,a.cents)
    }
    check(applied===r.cents)
   }
   if(!prev||prev.version<r.version)latest.set(r.evidence,r)
  }
  for(const r of latest.values()){
   const inflow=r.kind==='receipt',field=inflow?'credit':'debit'
   for(const a of multi?r.applications:[r]){
    const account=open.get(a.appliedTo),target=live.get(a.appliedTo)
    check(account&&account[field]>=a.cents&&(inflow?r.day>=account.day:r.kind==='payment'))
    if(multi)check(target.order===a.order&&target.version===a.version&&byOrder.get(target.order).version===a.orderVersion)
    account[field]-=a.cents
   }
   const total=dates.get(r.day)||{debit:0,credit:0}
   total[field]=sum(total[field],r.cents)
   dates.set(r.day,total)
   if(inflow)received=sum(received,r.cents)
   else paid=sum(paid,r.cents)
  }
  let refunded=0,adjusted,costCash=0
  if(multi&&Object.hasOwn(multi,'adjustments')){
   const a=multi.adjustments
   check(typeof multi.adjustmentPin==='string'&&multi.adjustmentPin===adjustmentsDigest(a))
   exact(a,'asOf ordersHash costsHash verified complete credits refunds')
   check(a.asOf===asOf&&a.ordersHash===pin&&a.costsHash===multi.costPin&&a.verified===true&&a.complete===true&&
    Array.isArray(a.credits)&&a.credits.length>0&&a.credits.length<=2000&&Array.isArray(a.refunds)&&a.refunds.length<=2000)
   const credits=new Map(),credited=new Map(),returned=new Map(),repaid=new Map()
   const movement=r=>{
    check(key(r.evidence)&&!used.has(r.evidence)&&!latest.has(r.evidence)&&r.verified===true&&
     date(r.day)&&r.day<=asOf&&positive(r.cents))
    used.add(r.evidence)
   }
   const invoicedCents=sales
   for(const c of a.credits){
    exact(c,'evidence day verified kind sale saleVersion order orderVersion quantity cents')
    movement(c)
    const sale=live.get(c.sale),order=byOrder.get(c.order)
    check(sale?.type==='sale'&&sale.version===c.saleVersion&&sale.order===c.order&&
     order.version===c.orderVersion&&c.day>=sale.day)
    if(c.kind==='return'){
     check(positive(c.quantity)&&c.quantity*order.unitCents===c.cents)
     const units=sum(returned.get(c.sale)||0,c.quantity)
     check(units<=sale.quantity)
     returned.set(c.sale,units)
    }else check(c.kind==='price credit'&&c.quantity===0)
    const account=open.get(c.sale)
    account.credit=sum(account.credit,-c.cents)
    const amount=sum(credited.get(c.sale)||0,c.cents)
    check(amount<=sale.cents)
    credited.set(c.sale,amount)
    sales=sum(sales,-c.cents)
    credits.set(c.evidence,{row:c,remaining:c.cents})
   }
   for(const r of a.refunds){
    exact(r,'evidence day verified credit receipt receiptVersion cents')
    movement(r)
    const credit=credits.get(r.credit),receipt=latest.get(r.receipt)
    check(credit&&credit.remaining>=r.cents&&r.day>=credit.row.day&&receipt?.kind==='receipt'&&
     receipt.version===r.receiptVersion&&r.day>=receipt.day)
    const sale=credit.row.sale,application=receipt.applications.find(row=>row.appliedTo===sale)
    const id=JSON.stringify([r.receipt,sale]),amount=sum(repaid.get(id)||0,r.cents)
    check(application&&amount<=application.cents)
    repaid.set(id,amount)
    credit.remaining-=r.cents
    open.get(sale).credit=sum(open.get(sale).credit,r.cents)
    const total=dates.get(r.day)||{debit:0,credit:0}
    total.debit=sum(total.debit,r.cents)
    dates.set(r.day,total)
    refunded=sum(refunded,r.cents)
   }
   // Never offset a buyer overpayment on one invoice with an unpaid
   // balance on another. Only actual refunds affect dated cash.
   let refundDueCents=0,receivableCents=0
   for(const {credit} of open.values()){
    if(credit<0)refundDueCents=sum(refundDueCents,-credit)
    else receivableCents=sum(receivableCents,credit)
   }
   check(receivableCents-refundDueCents===sales-(received-refunded))
   adjusted={invoicedCents,creditedCents:invoicedCents-sales,refundedCents:refunded,
    netReceivedCents:received-refunded,refundDueCents,receivableCents}
   if(Object.hasOwn(multi,'returns')){
    const r=returnCosts(multi,asOf,credits,latest,open,dates,direct,movement,exact,check)
    direct=sum(direct-r.supplierCreditCents,r.handlingCents)
    costCash=(r.netSupplierReceivedCents??r.supplierReceivedCents)-r.handlingPaidCents
    check(r.unpaidCostCents-r.supplierReceivableCents===sum(sum(direct,pursuit)-paid,costCash))
    Object.assign(adjusted,r)
   }
  }
  let balance=0,peak=0
  for(const day of [...dates.keys()].sort()){
   const {debit,credit}=dates.get(day)
   balance=sum(balance,-debit)
   peak=Math.max(peak,-balance)
   balance=sum(balance,credit)
  }
  const gross=sales-direct,net=sum(gross,-pursuit),cost=sum(direct,pursuit)
  const rate=grossRate(gross,minutes)
  check(balance===sum(sum(received-paid,-refunded),costCash))
  // Do not aggregate unlike units. Report quantity only for the original single order interface.
  const units=fulfilled.get(orders[0].evidence)
  const quantity=multi?{orderCount:orders.length}:{units,remainingUnits:orders[0].quantity-units}
  return {status:'reconciled',path,...quantity,salesCents:sales,
   directCostCents:direct,bidCostCents:pursuit,grossProfitCents:gross,afterBidCostCents:net,
   minutes,grossCentsPerHour:rate,receivedCents:received,paidCents:paid,receivableCents:sales-received,
   unpaidCostCents:cost-paid,peakCashNeededCents:peak,closingCashChangeCents:balance,...adjusted}
 }catch{return hold}
}
