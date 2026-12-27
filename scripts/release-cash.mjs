// Private planning only. One quoted schedule and one buyer quantity cap.
// Outcomes are mutually exclusive, unconditional and exhaustive (including loss).
// No assumed credit line, income on leftover stock or collection on unpaid units.
// Financing is the documented incremental charge, never an implied loan draw.
const supported=o=>o?.verified===true&&typeof o.evidence==='string'&&!!o.evidence.trim()
const uint=n=>Number.isSafeInteger(n)&&n>=0
const day=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s)
function requireInput(ok){if(!ok)throw Error('verify cash schedule')}
function checked(n){
 const v=Number(n)
 requireInput(Number.isSafeInteger(v))
 return v
}
const sum=(a,b)=>checked(BigInt(a)+BigInt(b))
const days=(a,b)=>BigInt((Date.parse(b)-Date.parse(a))/86400000)
const floor=(n,d)=>checked(n/d-(n%d<0n?1n:0n))
const bounded=x=>Array.isArray(x)&&x.length<=120

// Real refunds belong to reconciliation. An ignored credit, repayment
// or second facility can otherwise leave a plausible but incorrect rank.
// Check event rows too, including plans without any approved borrowing.
const overrides=['return','refund','refunds','refundCents','facilities','facilityId',
 'financing','installments','repayments','interestCents','principalCents',
 'credit','credits','creditCents','creditMemo','creditMemos','refundOn','returns',
 'draw','alternativeDraws','drawCents','loans','loan','alternateFacility','alternativeFacility',
 'disposalCents','storageCents','settlement','handlingCents','handlingMinutes','receivingCents','shippingCents']
// Only descend into schedules with a dedicated validator. An unmodeled
// nested adjustment can otherwise bury actual credits or a second loan
// under an innocuous field name, even on a zero-cost line.
const nested={
 plan:['cashFlow'],flow:['outcomes','facility','inventory','handling','disposal','storage'],
 outcome:['draws','purchases','payments','finance','releases'],
 price:['costs','exclusions','lots','supplierLimits','includedMovements'],
 lot:['source','quote'],capacity:['quotes'],release:['receipts','shipment','allocations']
}
function checkFundingScope(row,scope){
 for(const [key,value] of Object.entries(row))
  if(value!==null&&typeof value==='object')requireInput(nested[scope]?.includes(key))
 requireInput(!overrides.some(k=>Object.hasOwn(row,k))&&
  (scope==='plan'||!Object.hasOwn(row,'returnLossCents'))&&
  (scope==='flow'||!['facility','returnOn','handling','disposal','storage'].some(k=>Object.hasOwn(row,k)))&&
  (scope==='outcome'||!Object.hasOwn(row,'draws')&&!Object.hasOwn(row,'finance')&&!Object.hasOwn(row,'financeCents')))
}

// A quote can contain independently sourced lots or a single price.
// Check only the selected route. Another route is a separate scenario.
// Cash credits and borrowing cannot be priced into a cost component.
function checkPurchase(q){
 function price(row){
  checkFundingScope(row,'price')
  for(const cost of Object.values(row.costs??{}))checkFundingScope(cost)
 }
 price(q)
 for(const lot of q.lots??[]){
  checkFundingScope(lot,'lot')
  if(lot.source)checkFundingScope(lot.source)
  price(lot.quote)
 }
 for(const cap of q.supplierLimits??[])checkFundingScope(cap,'capacity')
}

// Optional documented non-revolving USD facility. Draws settle after
// same-day debits. A bullet pays once at maturity. Installments pay
// principal and simple interest on the prior balance each period.
// Round each draw/period up separately. Other fees stay in o.finance.
function funding(o,flow,event,expense){
 const only=(obj,keys)=>Object.keys(obj).every(k=>keys.includes(k))
 checkFundingScope(o,'outcome')
 if(!Object.hasOwn(flow,'facility')){
  requireInput(!Object.hasOwn(o,'draws'))
  return {principal:0,interest:0,area:0n}
 }
 const f=flow.facility
 const split=f.terms==='USD simple installments per draw period ceiling'
 requireInput(only(f,['verified','evidence','borrower','eligible','hash','path','route','revision','quote',
  'terms','limitCents','annualBps','dayBasis','from','lastDraw','due']))
 requireInput(supported(f)&&f.eligible===true&&typeof f.borrower==='string'&&f.borrower.trim()&&
  typeof f.hash==='string'&&/^[0-9a-f]{64}$/.test(f.hash)&&(split||f.terms==='USD simple bullet per draw ceiling')&&
  f.route===flow.route&&f.path===flow.path&&f.quote===flow.quote&&f.revision===flow.revision&&
  [f.from,f.lastDraw,f.due].every(day)&&f.from<=f.lastDraw&&f.lastDraw<f.due&&f.due<=flow.until&&
  uint(f.limitCents)&&f.limitCents>0&&uint(f.annualBps)&&[360,365].includes(f.dayBasis)&&bounded(o.draws))
 let principal=0,interest=0,periods=0,area=0n
 const ids=new Set(),divisor=10000n*BigInt(f.dayBasis)
 for(const d of o.draws){
  requireInput(only(d,['verified','evidence','on','id','cents','installments'])&&supported(d)&&
   typeof d.id==='string'&&d.id.trim()===d.id&&d.id.length>0&&!ids.has(d.id.toLowerCase())&&
   uint(d.cents)&&d.cents>0&&d.on>=f.from&&d.on<=f.lastDraw)
  ids.add(d.id.toLowerCase())
  const e=event(d.on)
  principal=sum(principal,d.cents)
  requireInput(principal<=f.limitCents)
  e.draw=sum(e.draw,d.cents)
  requireInput(Object.hasOwn(d,'installments')===split)
  const payments=split?d.installments:[{on:f.due,principalCents:d.cents}]
  requireInput(bounded(payments)&&(periods+=payments.length)<=120)
  let prior=d.on,outstanding=d.cents
  for(const p of payments){
   requireInput(day(p.on)&&p.on>prior&&p.on<=f.due&&uint(p.principalCents)&&
    p.principalCents>0&&p.principalCents<=outstanding)
   const span=BigInt(outstanding)*days(prior,p.on)
   area+=span
   const n=span*BigInt(f.annualBps)
   const charge=checked((n+divisor-1n)/divisor)
   if(split)requireInput(only(p,['on','principalCents','interestCents','verified','evidence'])&&
    supported(p)&&p.interestCents===charge)
   interest=sum(interest,charge)
   const entry=event(p.on)
   entry.repay=sum(entry.repay,p.principalCents)
   entry.interest=sum(entry.interest??0,charge)
   expense(p.on,sum(p.principalCents,charge))
   outstanding-=p.principalCents
   prior=p.on
  }
  requireInput(outstanding===0)
 }
 return {principal,interest,area}
}

// Optional shelf-life schedule for separately sourced lots. These are the
// purchased units only. Never introduce opening stock, pool expiry windows,
// or treat an unshippable remainder as a recovery. through is the last
// acceptable ship day, including any buyer shelf-life and transit buffer.
function eligibility(line,plan,basis,flow){
 const q=line[plan.route]
 if(!Object.hasOwn(flow,'inventory'))return
 requireInput(q.separateQuotes===true&&basis.lots&&Array.isArray(flow.inventory)&&
  flow.inventory.length===basis.lots.length)
 const hashes=new Set([flow.facility?.hash,...q.lots.map(l=>l.source.hash),
  ...(q.supplierLimits??[]).map(c=>c.hash)])
 const windows=new Map()
 for(const proof of flow.inventory){
  checkFundingScope(proof)
  const i=q.lots.findIndex(l=>l.id===proof.lot)
  requireInput(i>=0&&!windows.has(proof.lot)&&supported(proof)&&proof.eligible===true&&
   typeof proof.hash==='string'&&/^[0-9a-f]{64}$/.test(proof.hash)&&!hashes.has(proof.hash))
  const source=q.lots[i].source,lot=basis.lots[i]
  requireInput(proof.quoteHash===source.hash&&proof.each===lot.each&&proof.stockOn===lot.stockOn&&
   ['supplier','event','key','lineId','revision','sku','destination','buyerPack','buyerUom',
    'bidder','route','path','partner'].every(k=>proof[k]===source[k])&&
   day(proof.from)&&day(proof.through)&&day(proof.expires)&&proof.from>=lot.stockOn&&
   proof.from<=proof.through&&proof.through<=proof.expires)
  hashes.add(proof.hash)
  windows.set(proof.lot,proof)
 }
 return windows
}

function allocate(r,selected,windows){
 requireInput(Object.hasOwn(r,'allocations')===!!windows)
 if(!windows)return
 requireInput(Array.isArray(r.allocations)&&r.allocations.length<=selected.size)
 let units=0
 const used=new Set()
 for(const part of r.allocations){
  checkFundingScope(part)
  const lot=selected.get(part.lot),proof=windows.get(part.lot)
  requireInput(lot&&proof&&!used.has(part.lot)&&r.on>=proof.from&&r.on<=proof.through&&
   uint(part.units)&&part.units>0&&part.units<=r.units)
  used.add(part.lot)
  units=sum(units,part.units)
  lot.left-=checked(part.units*proof.buyerPack)
  requireInput(uint(lot.left))
 }
 requireInput(units===r.units)
}

// Independent all-in USD pickup terms for each expiring lot. No salvage
// proceeds. Prices are per physical unit plus one fixed fee per nonempty
// pickup, with same-day removal and payment. Only within-horizon expiry.
function disposalTerms(flow,windows,line,plan){
 if(!Object.hasOwn(flow,'disposal'))return
 requireInput(windows&&Array.isArray(flow.disposal)&&flow.disposal.length<=windows.size)
 const terms=new Map()
 const q=line[plan.route]
 const used=new Set([flow.facility?.hash,...q.lots.map(l=>l.source.hash),
  ...(q.supplierLimits??[]).map(c=>c.hash),...flow.inventory.map(i=>i.hash)])
 for(const d of flow.disposal){
  const w=windows.get(d.lot)
  requireInput(w&&w.expires<flow.until&&!terms.has(d.lot)&&supported(d)&&
   Object.keys(d).every(k=>['lot','inventoryHash','expires','on','currency','basis','fixedCents',
    'eachCents','minutes','hash','verified','evidence','validThrough'].includes(k))&&
   d.inventoryHash===w.hash&&d.expires===w.expires&&day(d.on)&&d.on>w.expires&&
   d.on<=flow.until&&day(d.validThrough)&&d.validThrough>=d.on&&
   d.currency==='USD'&&d.basis==='all-in per lot'&&uint(d.fixedCents)&&uint(d.eachCents)&&
   uint(d.minutes)&&typeof d.hash==='string'&&/^[a-f0-9]{64}$/.test(d.hash)&&!used.has(d.hash))
  used.add(d.hash)
  terms.set(d.lot,d)
 }
 for(const [id,w] of windows)requireInput(w.expires>=flow.until||terms.has(id))
 return terms
}

// The legacy contract settles once at horizon. An independently reviewed
// calendar can instead reset the minimum and rounding at each cutoff.
// Days are [start, endExclusive). No partial calendars or guessed cycles.
function calendar(s,used){
 if(!Object.hasOwn(s,'settlement')){
  requireInput(s.payOn===s.until)
  return [{endExclusive:s.until,payOn:s.until}]
 }
 const t=s.settlement
 requireInput(!Object.hasOwn(s,'payOn')&&supported(t)&&
  Object.keys(t).every(k=>['lot','storageHash','basis','periods','hash','verified','evidence','validThrough'].includes(k))&&
  t.lot===s.lot&&t.storageHash===s.hash&&t.basis==='reset minimum and ceiling per used period'&&
  day(t.validThrough)&&t.validThrough>=s.until&&
  typeof t.hash==='string'&&/^[a-f0-9]{64}$/.test(t.hash)&&!used.has(t.hash)&&
  Array.isArray(t.periods)&&t.periods.length>=2&&t.periods.length<=36)
 used.add(t.hash)
 let from=s.from,previous=s.from
 for(const p of t.periods){
  requireInput(Object.keys(p).every(k=>k==='endExclusive'||k==='payOn')&&
   day(p.endExclusive)&&day(p.payOn)&&p.endExclusive>from&&p.payOn>=p.endExclusive&&
   p.payOn<=s.until&&p.payOn>=previous)
  from=p.endExclusive
  previous=p.payOn
 }
 requireInput(from===s.until)
 return t.periods
}
function storageTerms(flow,windows,line,plan){
 if(!Object.hasOwn(flow,'storage'))return
 requireInput(windows&&Array.isArray(flow.storage)&&flow.storage.length===windows.size)
 const q=line[plan.route],terms=new Map()
 const used=new Set([flow.facility?.hash,...q.lots.map(l=>l.source.hash),
  ...(q.supplierLimits??[]).map(c=>c.hash),...flow.inventory.map(i=>i.hash),
  ...(flow.disposal??[]).map(d=>d.hash)])
 for(const s of flow.storage){
  const w=windows.get(s.lot)
  requireInput(w&&!terms.has(s.lot)&&supported(s)&&
   Object.keys(s).every(k=>['lot','inventoryHash','from','until','payOn','settlement','currency','basis','minimumCents',
    'centsPerThousandEachDays','hash','verified','evidence','validThrough'].includes(k))&&
   s.inventoryHash===w.hash&&s.from===w.stockOn&&s.until===flow.until&&
   day(s.validThrough)&&s.validThrough>=s.until&&s.currency==='USD'&&
   s.basis==='overnight per lot ceiling, minimum on use'&&
   uint(s.minimumCents)&&uint(s.centsPerThousandEachDays)&&
   typeof s.hash==='string'&&/^[a-f0-9]{64}$/.test(s.hash)&&!used.has(s.hash))
  used.add(s.hash)
  terms.set(s.lot,{...s,periods:calendar(s,used)})
 }
 return terms
}
function warehouse(o,selected,windows,terms,storage,expense){
 const held=new Map()
 for(const id of selected.keys())held.set(id,storage.get(id).periods.map(()=>0n))
 // Accrue each quantity up to its exit, whether shipped, removed or held.
 function accrue(id,each,exit){
  const s=storage.get(id),volumes=held.get(id)
  let from=s.from
  for(const [i,p] of s.periods.entries()){
   if(exit<=from)break
   const end=exit<p.endExclusive?exit:p.endExclusive
   volumes[i]+=each*days(from,end)
   from=end
  }
 }
 for(const [id,lot] of selected)
  accrue(id,BigInt(lot.left),terms?.get(id)?.on??storage.get(id).until)
 for(const r of o.releases)for(const part of r.allocations)
  accrue(part.lot,BigInt(part.units)*BigInt(windows.get(part.lot).buyerPack),r.on)
 let cents=0,eachDays=0n
 for(const [id,volumes] of held){
  const s=storage.get(id)
  for(const [i,volume] of volumes.entries()){
   if(!volume)continue
   const charge=Math.max(s.minimumCents,checked((volume*BigInt(s.centsPerThousandEachDays)+999n)/1000n))
   expense(s.periods[i].payOn,charge)
   cents=sum(cents,charge)
   eachDays+=volume
  }
 }
 return {cents,eachDays}
}
// One receipt per purchased lot. Each release must represent exactly one
// independently identified shipment. Fixed outbound charges apply once per
// participating lot, never per buyer pack or to disposal. Same-day USD only.
// No inference from freight, no pooling, no unverified zero-priced services.
// A quote can cover all receipts, every dispatch, or both. Bind each
// inclusion to one original lot and the entire review horizon. The separate
// movement review still supplies labor, even for prepaid services.
export function handlingBasis(terms){
 return terms.some(t=>t.receiving?.included===true||t.shipping?.included===true)
  ?'quote inclusions and incremental movements':'incremental per lot movement'
}
function includedServices(lot,until){
 const {source,quote}=lot
 const services=new Set()
 if(!Object.hasOwn(quote,'includedMovements')){
  requireInput(source.handlingExcluded===true)
  return services
 }
 const proof=quote.includedMovements
 requireInput(!Object.hasOwn(source,'handlingExcluded')&&supported(proof)&&
  Object.keys(proof).every(k=>['lot','quoteHash','validThrough','verified','evidence','receiving','shipping'].includes(k))&&
  proof.lot===lot.id&&proof.quoteHash===source.hash&&day(proof.validThrough)&&proof.validThrough>=until)
 for(const key of ['receiving','shipping']){
  const term=proof[key]
  requireInput(supported(term)&&Object.keys(term).every(k=>['scope','basis','evidence','verified'].includes(k))&&
   term.scope===(key==='receiving'?'entire purchased lot':'every shipment including partial releases')&&
   ['included in delivered price','excluded'].includes(term.basis))
  if(term.basis==='included in delivered price')services.add(key)
 }
 requireInput(services.size>0)
 return services
}
function movementTerms(flow,windows,line,plan){
 requireInput(!Object.hasOwn(line[plan.route],'includedMovements')&&!Object.hasOwn(flow,'includedMovements'))
 if(!Object.hasOwn(flow,'handling')){
  requireInput(!line[plan.route].lots?.some(l=>Object.hasOwn(l.quote,'includedMovements')||l.source?.handlingExcluded===true))
  return
 }
 requireInput(windows&&Array.isArray(flow.handling)&&flow.handling.length===windows.size)
 const q=line[plan.route],rates=new Map()
 // Review the delivered quote independently of the warehouse tariff.
 const coverage=new Map()
 for(const l of q.lots){
  requireInput(!Object.hasOwn(l.quote,'handlingExcluded')&&!Object.hasOwn(l.source,'includedMovements'))
  coverage.set(l.id,includedServices(l,flow.until))
 }
 const used=new Set([flow.facility?.hash,...q.lots.map(l=>l.source.hash),
  ...(q.supplierLimits??[]).map(c=>c.hash),...flow.inventory.map(i=>i.hash),
  ...(flow.disposal??[]).map(d=>d.hash),...(flow.storage??[]).flatMap(s=>[s.hash,s.settlement?.hash])])
 for(const t of flow.handling){
  const w=windows.get(t.lot)
  requireInput(w&&!rates.has(t.lot)&&supported(t)&&
   Object.keys(t).every(k=>['lot','inventoryHash','quoteHash','currency','basis','receiving','shipping',
    'incrementalOnly','separateMinutes','hash','verified','evidence','validThrough'].includes(k))&&
   t.inventoryHash===w.hash&&t.quoteHash===w.quoteHash&&t.currency==='USD'&&
   t.basis==='per lot on receipt and per lot per shipment, paid on movement'&&
   t.incrementalOnly===true&&t.separateMinutes===true&&day(t.validThrough)&&t.validThrough>=flow.until&&
   typeof t.hash==='string'&&/^[a-f0-9]{64}$/.test(t.hash)&&!used.has(t.hash))
  for(const key of ['receiving','shipping']){
   const fee=t[key]
   if(coverage.get(t.lot).has(key)){
    requireInput(supported(fee)&&fee.included===true&&uint(fee.minutes)&&
     Object.keys(fee).every(k=>['included','minutes','verified','evidence'].includes(k)))
    continue
   }
   requireInput(supported(fee)&&Object.keys(fee).every(k=>['fixedCents','eachCents','minutes','verified','evidence'].includes(k))&&
    uint(fee.fixedCents)&&uint(fee.eachCents)&&uint(fee.minutes)&&
    (fee.fixedCents>0||fee.eachCents>0))
  }
  used.add(t.hash)
  rates.set(t.lot,t)
 }
 return rates
}
function movements(o,selected,windows,rates,expense){
 let receivingCents=0,shippingCents=0,handlingMinutes=0,includedReceipts=0,includedDispatches=0
 const shipped=new Map()
 function apply(fee,at,each,receipt=false){
  handlingMinutes=sum(handlingMinutes,fee.minutes)
  if(fee.included===true){
   if(receipt)includedReceipts++
   else includedDispatches++
   return 0
  }
  const cents=sum(fee.fixedCents,checked(BigInt(fee.eachCents)*BigInt(each)))
  expense(at,cents)
  return cents
 }
 for(const [id,lot] of selected)
  receivingCents=sum(receivingCents,apply(rates.get(id).receiving,lot.stockOn,lot.each,true))
 for(const r of o.releases)for(const a of r.allocations){
  const each=checked(BigInt(a.units)*BigInt(windows.get(a.lot).buyerPack))
  shipped.set(a.lot,sum(shipped.get(a.lot)??0,each))
  shippingCents=sum(shippingCents,apply(rates.get(a.lot).shipping,r.on,each))
 }
 for(const [id,lot] of selected)requireInput((shipped.get(id)??0)===lot.each-lot.left)
 return {receivingCents,shippingCents,includedReceipts,includedDispatches,handlingCents:sum(receivingCents,shippingCents),handlingMinutes}
}
function outcome(o,{line,plan,basis,flow,windows,terms,storage,rates}){
 requireInput(supported(o)&&uint(o.bps)&&o.bps>0&&o.bps<=10000&&uint(o.extraMinutes)&&
  (basis.lots?bounded(o.purchases)&&!('purchase' in o):typeof o.purchase==='boolean'&&!('purchases' in o))&&bounded(o.releases)&&bounded(o.payments)&&bounded(o.finance))
 const events=new Map()
 function event(at){
  requireInput(day(at)&&at>=line.asOf&&at<=flow.until)
  if(!events.has(at))events.set(at,{at,out:0,in:0,shipped:0,removed:0,arrived:0,draw:0,repay:0})
  return events.get(at)
 }
 function expense(at,cents){
  const e=event(at)
  e.out=sum(e.out,cents)
 }
 expense(flow.pursuitOn,basis.sampleCents+basis.bidCents)
 event(flow.until)
 let financing=0,units=0,collected=0,missed=0
 // Each outcome starts with a fresh lot ledger.
 // Require a complete payment schedule for each chosen lot independently.
 const selected=new Map()
 if(basis.lots){
  for(const id of o.purchases){
   const index=line[plan.route].lots.findIndex(l=>l.id===id)
   requireInput(index>=0&&!selected.has(id))
   selected.set(id,{...basis.lots[index],left:basis.lots[index].each})
  }
 }else if(o.purchase){
  selected.set(null,{stockOn:flow.stockOn,each:basis.packs*line[plan.route].pack,
   order:line.order,deliveredCents:basis.deliveredCents})
 }
 for(const p of o.payments){
  checkFundingScope(p)
  requireInput(basis.lots?Object.hasOwn(p,'lot'):!Object.hasOwn(p,'lot'))
  const lot=selected.get(basis.lots?p.lot:null)
  requireInput(lot&&supported(p)&&uint(p.cents)&&p.cents>0&&p.on>=lot.order&&p.cents<=lot.deliveredCents)
  expense(p.on,p.cents)
  lot.deliveredCents-=p.cents
 }
 for(const lot of selected.values()){
  requireInput(lot.deliveredCents===0)
  const e=event(lot.stockOn)
  e.arrived=sum(e.arrived,lot.each)
 }
 for(const p of o.finance){
  checkFundingScope(p)
  requireInput(supported(p)&&uint(p.cents)&&p.cents>0)
  expense(p.on,p.cents)
  financing=sum(financing,p.cents)
 }
 const {principal,interest,area}=funding(o,flow,event,expense)
 financing=sum(financing,interest)
 requireInput(uint(o.financeCents)&&o.financeCents===financing)
 const ids=new Set(),shipments=new Set()
 for(const r of o.releases){
  checkFundingScope(r,'release')
  requireInput(Object.hasOwn(r,'shipment')===!!rates)
  if(rates){
   const s=r.shipment
   requireInput(supported(s)&&typeof s.id==='string'&&s.id.trim()===s.id&&s.id.length>0&&
    !shipments.has(s.id.toLowerCase())&&s.release===r.id&&s.on===r.on&&s.units===r.units&&
    Object.keys(s).every(k=>['id','release','on','units','evidence','verified'].includes(k))&&
    bounded(r.allocations)&&r.allocations.every(a=>Object.keys(a).every(k=>k==='lot'||k==='units')))
   shipments.add(s.id.toLowerCase())
  }
  requireInput(selected.size&&supported(r)&&typeof r.id==='string'&&r.id.trim()&&!ids.has(r.id)&&
   uint(r.units)&&r.units>0&&r.on<=line.requiredBy&&bounded(r.receipts)&&uint(r.unpaidCents))
  allocate(r,selected,windows)
  ids.add(r.id)
  units=sum(units,r.units)
  requireInput(units<=line.release)
  const e=event(r.on)
  e.shipped=sum(e.shipped,r.units*line.buyerPack)
  let paid=0
  for(const p of r.receipts){
   checkFundingScope(p)
   requireInput(supported(p)&&uint(p.cents)&&p.cents>0&&p.on>=r.on)
   const receipt=event(p.on)
   receipt.in=sum(receipt.in,p.cents)
   paid=sum(paid,p.cents)
  }
  requireInput(sum(paid,r.unpaidCents)===r.units*basis.targetUnitCents)
  missed=sum(missed,r.unpaidCents)
  collected=sum(collected,paid)
 }
 const charges=rates&&movements(o,selected,windows,rates,expense)
 const bill=storage&&warehouse(o,selected,windows,terms,storage,expense)
 let disposed=0,fees=0,handling=0
 if(terms)for(const [id,d] of terms){
  const lot=selected.get(id)
  if(!lot?.left)continue
  const fee=sum(d.fixedCents,checked(BigInt(lot.left)*BigInt(d.eachCents)))
  expense(d.on,fee)
  const e=event(d.on)
  e.removed=sum(e.removed,lot.left)
  disposed=sum(disposed,lot.left)
  fees=sum(fees,fee)
  handling=sum(handling,d.minutes)
  lot.left=0
 }
 if(units)expense(flow.returnOn,plan.returnLossCents)
 let debt=0,balance=0,peak=0,stock=0,carry=0n,exposure=0n,prior=line.asOf,shortOn=null
 let principalDays=0n,charged=0n
 const timeline=[]
 for(const e of [...events.values()].sort((a,b)=>a.at.localeCompare(b.at))){
  const elapsed=days(prior,e.at)
  // Independent event replay checks the sum of per-draw periods,
  // including dates with simultaneous receipts and repayments.
  principalDays+=BigInt(debt)*elapsed
  charged+=BigInt(e.interest??0)
  carry+=BigInt(stock)*elapsed
  exposure+=BigInt(Math.max(0,-balance))*elapsed
  prior=e.at
  stock=sum(stock,e.arrived)
  stock-=sum(e.shipped,e.removed)
  requireInput(uint(stock))
  // Charges clear before receipts on the same day.
  balance=sum(balance,-e.out)
  peak=Math.max(peak,-balance)
  if(peak>plan.availableCents)shortOn??=e.at
  requireInput(e.repay<=debt)
  debt=sum(debt,e.draw-e.repay)
  balance=sum(sum(balance,e.in),e.draw)
  timeline.push({on:e.at,...(flow.facility?{interestCents:e.interest??0}:{}),outCents:e.out,inCents:e.in,drawCents:e.draw,repaidCents:e.repay,principalCents:debt,balanceCents:balance,stockEach:stock})
 }
 requireInput(debt===0&&principalDays===area&&charged===BigInt(interest))
 const inventory={}
 if(bill){
  requireInput(bill.eachDays===carry)
  inventory.storageCents=bill.cents
 }
 if(windows){
  let held=0,expired=0,unavailable=0
  for(const [id,lot] of selected){
   const proof=windows.get(id)
   held=sum(held,lot.left)
   if(proof.expires<flow.until)expired=sum(expired,lot.left)
   if(proof.through<flow.until||proof.from>flow.until)unavailable=sum(unavailable,lot.left)
  }
  requireInput(held===stock)
  if(terms)Object.assign(inventory,{disposedEach:disposed,disposalCents:fees,disposalMinutes:handling})
  Object.assign(inventory,{expiredEach:expired,ineligibleEach:unavailable})
 }
 if(charges){
  // Conservative scenario check on collected cash, not recognized revenue.
  // Include all selected purchases and incremental warehouse/return costs.
  let cost=sum(charges.handlingCents,sum(fees,bill?.cents??0))
  for(const p of o.payments)cost=sum(cost,p.cents)
  if(units)cost=sum(cost,plan.returnLossCents)
  Object.assign(inventory,charges,{collectionLessCostsCents:sum(collected,-cost),
   coversHalfMargin:(!bill&&carry>0n)||inventory.expiredEach>0?null:
    collected>0&&cost<=Math.floor(collected/2)})
  handling=sum(handling,charges.handlingMinutes)
 }
 const minutes=sum(sum(plan.pursuitMinutes,units?plan.fulfillmentMinutes:0),sum(o.extraMinutes,handling))
 return {bps:o.bps,units,drawnCents:principal,interestCents:interest,
  ...(flow.facility?{principalCentDays:checked(area)}:{}),collectedCents:collected,unpaidCents:missed,financeCents:financing,minutes,
  remainingEach:stock,...inventory,inventoryEachDays:checked(carry),exposureCentDays:checked(exposure),
  peakCents:peak,shortOn,shortfallCents:Math.max(0,peak-plan.availableCents),netCents:balance,timeline}
}

export function releaseCash({line,plan,basis}){
 try{
  const flow=plan.cashFlow
  checkFundingScope(plan,'plan')
  checkFundingScope(flow,'flow')
  checkPurchase(line[plan.route])
  requireInput(supported(flow)&&!Object.hasOwn(plan,'paidRelease')&&!Object.hasOwn(plan,'commitment')&&
   ['revision','sku','destination','buyerPack','buyerUom','release','path','quote','route','asOf'].every(k=>flow[k]===plan[k])&&
   flow.reference===line.reference.evidence&&flow.order===line.order&&flow.requiredBy===line.requiredBy&&
   [flow.pursuitOn,flow.returnOn,flow.until].every(day)&&flow.pursuitOn>=line.asOf&&flow.pursuitOn<=line.order&&
   (basis.lots?!Object.hasOwn(flow,'stockOn'):day(flow.stockOn)&&
     days(line.order,flow.stockOn)>=BigInt(line[plan.route].calendarDays)&&flow.stockOn<=line.requiredBy)&&
   flow.returnOn>=line.requiredBy&&flow.until>=flow.returnOn&&Array.isArray(flow.outcomes)&&flow.outcomes.length<=24)
  const windows=eligibility(line,plan,basis,flow)
  const terms=disposalTerms(flow,windows,line,plan)
  const storage=storageTerms(flow,windows,line,plan)
  const rates=movementTerms(flow,windows,line,plan)
  const outcomes=flow.outcomes.map(o=>outcome(o,{line,plan,basis,flow,windows,terms,storage,rates}))
  requireInput(outcomes.reduce((s,o)=>s+o.bps,0)===10000)
  const result={route:plan.route,path:plan.path,until:flow.until,outcomes,cashAtRiskCents:Math.max(...outcomes.map(o=>o.peakCents))}
  if(windows)result.handlingTreatment=rates?handlingBasis(flow.handling):'not separately estimated'
  if(storage)result.storageTreatment='priced overnight per lot'
  if(windows)result.expiryTreatment=terms?'priced removal':'held without disposal estimate'
  if(outcomes.some(o=>o.shortOn))return {...result,status:'cash shortfall'}
  const weighted=k=>outcomes.reduce((s,o)=>s+BigInt(o.bps)*BigInt(o[k]),0n)
  return {...result,status:'modeled',expectedNetCents:floor(weighted('netCents'),10000n),
   conservativeCentsPerHour:floor(60n*weighted('netCents'),weighted('minutes'))}
 }catch{return {status:'verify cash schedule'}}
}
