// Local only. Read verified private events as JSON on stdin. Never serve this file
// or a journal through the public site. Monetary fields are integer USD cents.
// Use one canonical event key per buyer/solicitation, including all offered lots.
// Each distinct receipt, order, invoice or work entry has a unique evidence key.
// Corrections use the same key and a higher integer version. A later final offer
// replaces the previous offer for its event, regardless of receipt identifier.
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
export function throughput(asOf,entries){
 if(!date(asOf)||!Array.isArray(entries))throw Error('Use an ET calendar date and an array')
 const prior=+asOf.slice(0,4)-1
 const anniversary=prior+asOf.slice(4)
 const start=new Date(Date.parse(date(anniversary)?anniversary:prior+'-02-28')+86400000).toISOString().slice(0,10)
 const latest=new Map(),offers=new Map(),sequences=new Set(),rows=[]
 let excluded=0
 for(const r of entries){
  if(!r||!key(r.evidence)||!date(r.day)||!key(r.event)||!stages.has(r.type)||!money(r.version))throw Error('Invalid journal row')
  if(r.day>asOf)continue
  const old=latest.get(r.evidence)
  if(old&&(old.event!==r.event||old.type!==r.type||old.version===r.version&&JSON.stringify(old)!==JSON.stringify(r)))throw Error('Conflicting evidence')
  if(!old||old.version<r.version)latest.set(r.evidence,r)
 }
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
