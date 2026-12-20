// Private planning only. One quoted purchase and one buyer quantity cap.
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

function outcome(o,{line,plan,basis,flow}){
 requireInput(supported(o)&&uint(o.bps)&&o.bps>0&&o.bps<=10000&&uint(o.extraMinutes)&&
  typeof o.purchase==='boolean'&&bounded(o.releases)&&bounded(o.payments)&&bounded(o.finance))
 const events=new Map()
 function event(at){
  requireInput(day(at)&&at>=line.asOf&&at<=flow.until)
  if(!events.has(at))events.set(at,{at,out:0,in:0,shipped:0})
  return events.get(at)
 }
 function expense(at,cents){
  const e=event(at)
  e.out=sum(e.out,cents)
 }
 expense(flow.pursuitOn,basis.sampleCents+basis.bidCents)
 event(flow.until)
 let purchased=0,financing=0,units=0,collected=0,missed=0
 for(const p of o.payments){
  requireInput(supported(p)&&uint(p.cents)&&p.cents>0&&p.on>=line.order)
  expense(p.on,p.cents)
  purchased=sum(purchased,p.cents)
 }
 requireInput(purchased===(o.purchase?basis.deliveredCents:0))
 for(const p of o.finance){
  requireInput(supported(p)&&uint(p.cents)&&p.cents>0)
  expense(p.on,p.cents)
  financing=sum(financing,p.cents)
 }
 requireInput(uint(o.financeCents)&&o.financeCents===financing)
 const ids=new Set()
 if(o.purchase)event(flow.stockOn)
 for(const r of o.releases){
  requireInput(o.purchase&&supported(r)&&typeof r.id==='string'&&r.id.trim()&&!ids.has(r.id)&&
   uint(r.units)&&r.units>0&&r.on>=flow.stockOn&&r.on<=line.requiredBy&&bounded(r.receipts)&&uint(r.unpaidCents))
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
 let balance=0,peak=0,stock=0,carry=0n,exposure=0n,prior=line.asOf,shortOn=null
 const timeline=[]
 for(const e of [...events.values()].sort((a,b)=>a.at.localeCompare(b.at))){
  const elapsed=days(prior,e.at)
  carry+=BigInt(stock)*elapsed
  exposure+=BigInt(Math.max(0,-balance))*elapsed
  prior=e.at
  if(o.purchase&&e.at===flow.stockOn)stock=basis.packs*line[plan.route].pack
  stock-=e.shipped
  requireInput(uint(stock))
  // Charges clear before receipts on the same day.
  balance=sum(balance,-e.out)
  peak=Math.max(peak,-balance)
  if(peak>plan.availableCents)shortOn??=e.at
  balance=sum(balance,e.in)
  timeline.push({on:e.at,outCents:e.out,inCents:e.in,balanceCents:balance,stockEach:stock})
 }
 const minutes=sum(sum(plan.pursuitMinutes,units?plan.fulfillmentMinutes:0),o.extraMinutes)
 return {bps:o.bps,units,collectedCents:collected,unpaidCents:missed,financeCents:financing,minutes,
  remainingEach:stock,inventoryEachDays:checked(carry),exposureCentDays:checked(exposure),
  peakCents:peak,shortOn,shortfallCents:Math.max(0,peak-plan.availableCents),netCents:balance,timeline}
}

export function releaseCash({line,plan,basis}){
 try{
  const flow=plan.cashFlow
  requireInput(supported(flow)&&!Object.hasOwn(plan,'paidRelease')&&!Object.hasOwn(plan,'commitment')&&
   ['revision','sku','destination','buyerPack','buyerUom','release','path','quote','route','asOf'].every(k=>flow[k]===plan[k])&&
   flow.reference===line.reference.evidence&&flow.order===line.order&&flow.requiredBy===line.requiredBy&&
   [flow.stockOn,flow.pursuitOn,flow.returnOn,flow.until].every(day)&&flow.pursuitOn>=line.asOf&&flow.pursuitOn<=line.order&&
   days(line.order,flow.stockOn)>=BigInt(line[plan.route].calendarDays)&&flow.stockOn<=line.requiredBy&&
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
