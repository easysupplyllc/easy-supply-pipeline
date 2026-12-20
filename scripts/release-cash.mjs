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

// Optional documented non-revolving USD facility. Draws settle after
// same-day debits. Principal plus simple interest is due in one payment.
// Each draw rounds up separately. Other finance fees stay in o.finance.
function funding(o,flow,event,expense){
 if(!Object.hasOwn(flow,'facility')){
  requireInput(!Object.hasOwn(o,'draws'))
  return {principal:0,interest:0}
 }
 const f=flow.facility
 requireInput(supported(f)&&f.eligible===true&&typeof f.borrower==='string'&&f.borrower.trim()&&
  typeof f.hash==='string'&&/^[0-9a-f]{64}$/.test(f.hash)&&f.terms==='USD simple bullet per draw ceiling'&&
  f.route===flow.route&&f.path===flow.path&&f.quote===flow.quote&&f.revision===flow.revision&&
  [f.from,f.lastDraw,f.due].every(day)&&f.from<=f.lastDraw&&f.lastDraw<f.due&&f.due<=flow.until&&
  uint(f.limitCents)&&f.limitCents>0&&uint(f.annualBps)&&[360,365].includes(f.dayBasis)&&bounded(o.draws))
 let principal=0,interest=0
 const ids=new Set(),divisor=10000n*BigInt(f.dayBasis)
 for(const d of o.draws){
  requireInput(supported(d)&&typeof d.id==='string'&&d.id.trim()&&!ids.has(d.id)&&
   uint(d.cents)&&d.cents>0&&d.on>=f.from&&d.on<=f.lastDraw)
  ids.add(d.id)
  const e=event(d.on)
  principal=sum(principal,d.cents)
  requireInput(principal<=f.limitCents)
  e.draw=sum(e.draw,d.cents)
  const n=BigInt(d.cents)*BigInt(f.annualBps)*days(d.on,f.due)
  interest=sum(interest,checked((n+divisor-1n)/divisor))
 }
 if(principal){
  event(f.due).repay=principal
  expense(f.due,sum(principal,interest))
 }
 return {principal,interest}
}

function outcome(o,{line,plan,basis,flow}){
 requireInput(supported(o)&&uint(o.bps)&&o.bps>0&&o.bps<=10000&&uint(o.extraMinutes)&&
  (basis.lots?bounded(o.purchases)&&!('purchase' in o):typeof o.purchase==='boolean'&&!('purchases' in o))&&bounded(o.releases)&&bounded(o.payments)&&bounded(o.finance))
 const events=new Map()
 function event(at){
  requireInput(day(at)&&at>=line.asOf&&at<=flow.until)
  if(!events.has(at))events.set(at,{at,out:0,in:0,shipped:0,arrived:0,draw:0,repay:0})
  return events.get(at)
 }
 function expense(at,cents){
  const e=event(at)
  e.out=sum(e.out,cents)
 }
 expense(flow.pursuitOn,basis.sampleCents+basis.bidCents)
 event(flow.until)
 let financing=0,units=0,collected=0,missed=0
 // Inventory is fungible within one verified SKU and destination only.
 // Require a complete payment schedule for each chosen lot independently.
 const selected=new Map()
 if(basis.lots){
  for(const id of o.purchases){
   const index=line[plan.route].lots.findIndex(l=>l.id===id)
   requireInput(index>=0&&!selected.has(id))
   selected.set(id,{...basis.lots[index]})
  }
 }else if(o.purchase){
  selected.set(null,{stockOn:flow.stockOn,each:basis.packs*line[plan.route].pack,
   order:line.order,deliveredCents:basis.deliveredCents})
 }
 for(const p of o.payments){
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
  requireInput(supported(p)&&uint(p.cents)&&p.cents>0)
  expense(p.on,p.cents)
  financing=sum(financing,p.cents)
 }
 const {principal,interest}=funding(o,flow,event,expense)
 financing=sum(financing,interest)
 requireInput(uint(o.financeCents)&&o.financeCents===financing)
 const ids=new Set()
 for(const r of o.releases){
  requireInput(selected.size&&supported(r)&&typeof r.id==='string'&&r.id.trim()&&!ids.has(r.id)&&
   uint(r.units)&&r.units>0&&r.on<=line.requiredBy&&bounded(r.receipts)&&uint(r.unpaidCents))
  ids.add(r.id)
  units=sum(units,r.units)
  requireInput(units<=line.release)
  const e=event(r.on)
  e.shipped=sum(e.shipped,r.units*line.buyerPack)
  let paid=0
  for(const p of r.receipts){
   requireInput(supported(p)&&uint(p.cents)&&p.cents>0&&p.on>=r.on)
   const receipt=event(p.on)
   receipt.in=sum(receipt.in,p.cents)
   paid=sum(paid,p.cents)
  }
  requireInput(sum(paid,r.unpaidCents)===r.units*basis.targetUnitCents)
  missed=sum(missed,r.unpaidCents)
  collected=sum(collected,paid)
 }
 if(units)expense(flow.returnOn,plan.returnLossCents)
 let debt=0,balance=0,peak=0,stock=0,carry=0n,exposure=0n,prior=line.asOf,shortOn=null
 const timeline=[]
 for(const e of [...events.values()].sort((a,b)=>a.at.localeCompare(b.at))){
  const elapsed=days(prior,e.at)
  carry+=BigInt(stock)*elapsed
  exposure+=BigInt(Math.max(0,-balance))*elapsed
  prior=e.at
  stock=sum(stock,e.arrived)
  stock-=e.shipped
  requireInput(uint(stock))
  // Charges clear before receipts on the same day.
  balance=sum(balance,-e.out)
  peak=Math.max(peak,-balance)
  if(peak>plan.availableCents)shortOn??=e.at
  debt=sum(debt,e.draw-e.repay)
  balance=sum(sum(balance,e.in),e.draw)
  timeline.push({on:e.at,outCents:e.out,inCents:e.in,drawCents:e.draw,repaidCents:e.repay,principalCents:debt,balanceCents:balance,stockEach:stock})
 }
 requireInput(debt===0)
 const minutes=sum(sum(plan.pursuitMinutes,units?plan.fulfillmentMinutes:0),o.extraMinutes)
 return {bps:o.bps,units,drawnCents:principal,interestCents:interest,collectedCents:collected,unpaidCents:missed,financeCents:financing,minutes,
  remainingEach:stock,inventoryEachDays:checked(carry),exposureCentDays:checked(exposure),
  peakCents:peak,shortOn,shortfallCents:Math.max(0,peak-plan.availableCents),netCents:balance,timeline}
}

export function releaseCash({line,plan,basis}){
 try{
  const flow=plan.cashFlow
  requireInput(supported(flow)&&!Object.hasOwn(plan,'paidRelease')&&!Object.hasOwn(plan,'commitment')&&
   ['revision','sku','destination','buyerPack','buyerUom','release','path','quote','route','asOf'].every(k=>flow[k]===plan[k])&&
   flow.reference===line.reference.evidence&&flow.order===line.order&&flow.requiredBy===line.requiredBy&&
   [flow.pursuitOn,flow.returnOn,flow.until].every(day)&&flow.pursuitOn>=line.asOf&&flow.pursuitOn<=line.order&&
   (basis.lots?!Object.hasOwn(flow,'stockOn'):day(flow.stockOn)&&
     days(line.order,flow.stockOn)>=BigInt(line[plan.route].calendarDays)&&flow.stockOn<=line.requiredBy)&&
   flow.returnOn>=line.requiredBy&&flow.until>=flow.returnOn&&Array.isArray(flow.outcomes)&&flow.outcomes.length<=24)
  const outcomes=flow.outcomes.map(o=>outcome(o,{line,plan,basis,flow}))
  requireInput(outcomes.reduce((s,o)=>s+o.bps,0)===10000)
  const result={route:plan.route,path:plan.path,until:flow.until,outcomes,cashAtRiskCents:Math.max(...outcomes.map(o=>o.peakCents))}
  if(outcomes.some(o=>o.shortOn))return {...result,status:'cash shortfall'}
  const weighted=k=>outcomes.reduce((s,o)=>s+BigInt(o.bps)*BigInt(o[k]),0n)
  return {...result,status:'modeled',expectedNetCents:floor(weighted('netCents'),10000n),
   conservativeCentsPerHour:floor(60n*weighted('netCents'),weighted('minutes'))}
 }catch{return {status:'verify cash schedule'}}
}
