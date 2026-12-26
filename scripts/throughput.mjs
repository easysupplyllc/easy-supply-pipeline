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
export function throughput(asOf,entries){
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
 return {asOf,rollingStart:start,excluded,month:windowStats(asOf.slice(0,7)+'-01',rows),rolling:windowStats(start,rows)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {asOf,entries}=JSON.parse(readFileSync(0,'utf8'))
 const result=throughput(asOf,entries)
 const ready=output(asOf,snapshot.records,updates.deliveries)
 console.log(JSON.stringify({...result,ready:ready.pace},null,2))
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
 const hold={status:'verify fulfillment evidence'}
 try{
  function check(ok){if(!ok)throw Error('verify')}
  function exact(o,fields){
   check(o&&Object.getPrototypeOf(o)===Object.prototype&&isDeepStrictEqual(Object.keys(o).sort(),fields.split(' ').sort()))
  }
  const positive=n=>money(n)&&n>0
  check(date(asOf)&&Array.isArray(entries)&&typeof pin==='string'&&pin===fulfillmentDigest(review))
  exact(review,'asOf event path revision currency verified complete rows cash')
  const {event,path,revision,rows,cash}=review
  check(asOf===review.asOf&&key(event)&&key(revision)&&['direct','partner'].includes(path)&&review.currency==='USD'&&
   review.verified===true&&review.complete===true&&Array.isArray(rows)&&rows.length<=1000&&Array.isArray(cash)&&cash.length<=2000)
  const selected=new Map([...current(asOf,entries)].filter(([,r])=>r.event===event&&['order','sale','effort','bidCost'].includes(r.type)))
  const used=new Set(entries.map(r=>r.evidence)),open=new Map(),dates=new Map()
  const orders=rows.filter(r=>r.type==='order')
  check(orders.length===1&&rows.length===selected.size)
  const [order]=orders
  const common='event evidence day version type verified path revision basis'
  exact(order,common+' unit quantity unitCents cents')
  check(key(order.unit)&&positive(order.quantity)&&positive(order.unitCents)&&positive(order.cents)&&
   order.quantity*order.unitCents===order.cents)
  let units=0,sales=0,direct=0,pursuit=0,minutes=0,received=0,paid=0
  for(const row of rows){
   check(isDeepStrictEqual(selected.get(row.evidence),row)&&selected.delete(row.evidence)&&row.verified===true&&
    row.path===path&&row.revision===revision&&row.basis==='base')
   if(row.type==='order')continue
   check(row.order===order.evidence)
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
    units=sum(units,row.quantity)
    sales=sum(sales,row.cents)
    direct=sum(direct,row.directCostCents)
    open.set(row.evidence,{debit:row.directCostCents,credit:row.cents,day:row.day})
   }
  }
  check(!selected.size&&units>0&&units<=order.quantity&&minutes>0)
  for(const r of cash){
   exact(r,'evidence verified day appliedTo kind cents')
   check(key(r.evidence)&&!used.has(r.evidence)&&r.verified===true&&date(r.day)&&r.day<=asOf&&positive(r.cents))
   used.add(r.evidence)
   const account=open.get(r.appliedTo),inflow=r.kind==='receipt',field=inflow?'credit':'debit'
   check(account&&account[field]>=r.cents&&(inflow?r.day>=account.day:r.kind==='payment'))
   account[field]-=r.cents
   const total=dates.get(r.day)||{debit:0,credit:0}
   total[field]=sum(total[field],r.cents)
   dates.set(r.day,total)
   if(inflow)received=sum(received,r.cents)
   else paid=sum(paid,r.cents)
  }
  let balance=0,peak=0
  for(const day of [...dates.keys()].sort()){
   const {debit,credit}=dates.get(day)
   balance=sum(balance,-debit)
   peak=Math.max(peak,-balance)
   balance=sum(balance,credit)
  }
  const gross=sales-direct,net=sum(gross,-pursuit),cost=sum(direct,pursuit)
  const numerator=BigInt(gross)*60n,denominator=BigInt(minutes)
  const rate=Number(numerator/denominator-(numerator%denominator<0n?1n:0n))
  check(Number.isSafeInteger(rate)&&balance===received-paid)
  return {status:'reconciled',path,units,remainingUnits:order.quantity-units,salesCents:sales,
   directCostCents:direct,bidCostCents:pursuit,grossProfitCents:gross,afterBidCostCents:net,
   minutes,grossCentsPerHour:rate,receivedCents:received,paidCents:paid,receivableCents:sales-received,
   unpaidCostCents:cost-paid,peakCashNeededCents:peak,closingCashChangeCents:balance}
 }catch{return hold}
}
