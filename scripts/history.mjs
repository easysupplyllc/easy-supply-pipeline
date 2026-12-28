// Local comparison of ONE captured Virginia public order line and ONE
// independently supported current comparable. Neither creates an offer,
// a competitive reference, recognized revenue, or a volume commitment.
// node scripts/history.mjs CAPTURE.json [COMPARABLE_FILE [AWARD_FILE REVIEW_DIGEST]] < private-review.json
// Evidence paths are supplied independently of the review JSON. Open only
// that explicit path, never an evidence label or URI from a captured line.
// Absence or mismatch preserves the historical math but blocks comparison.
import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,readSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {virginia,vaLink} from '../src/opportunities.js'
const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=1e9
const label=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=160
const day=x=>typeof x==='string'&&/^20\d\d-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().startsWith(x)
function check(v){if(!v)throw Error('review')}
function cents(s){
 check(typeof s==='string'&&/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2}0{0,6})?$/.test(s))
 const [n,f='']=s.split('.')
 return BigInt(n)*100n+BigInt(f.padEnd(2,'0').slice(0,2))
}
function exact(n){const v=Number(n);check(Number.isSafeInteger(v));return v}
export function purchase(bytes){
 check(Buffer.isBuffer(bytes)&&bytes.length<=500000)
 const body=new TextDecoder('utf8',{fatal:true}).decode(bytes)
 const {success,result:r}=JSON.parse(body)
 check(success===true&&r.total===1&&r.total_was_estimated===false&&r.records.length===1)
 const [row]=r.records,[p]=virginia(body).items
 const href=vaLink(p)
 check(r.resource_id===new URL(href).searchParams.get('resource_id')&&
  Object.keys(r.filters).length===2&&r.filters['Order_#']===p.id&&r.filters.Order_Line_Number===p.line&&
  row['Order_#']===p.id&&row.Order_Line_Number===p.line&&row.Entity_Description===p.buyer&&
  row.Ordered_Date===p.posted&&day(p.posted)&&typeof row.Quantity_Ordered==='string'&&
  new RegExp('^'+p.qty+'(?:\\.0+)?$').test(row.Quantity_Ordered))
 const price=cents(row.Unit_Price)
 check(price*BigInt(p.qty)===cents(row.Line_Total))
 return {kind:'historical order',buyer:p.buyer,order:p.id,line:p.line,posted:p.posted,unit:p.unit,
  quantity:p.qty,unitCents:exact(price),freight:p.freight,href,hash:createHash('sha256').update(bytes).digest('hex'),
  incumbent:null,competitive:false,guaranteedEach:null,allocation:null}
}
const maxComparable=12000000
function comparableFile(path,verify){
 if(!path)return
 let fd
 try{
  fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  verify?.()
  const stat=fstatSync(fd,{bigint:true})
  verify?.()
  check(stat.isFile()&&stat.size>0n&&stat.size<=BigInt(maxComparable))
  const data=Buffer.alloc(Number(stat.size))
  let offset=0
  while(offset<data.length){
   const count=readSync(fd,data,offset,data.length-offset,offset)
   verify?.()
   check(count>0)
   offset+=count
  }
  const final=fstatSync(fd,{bigint:true})
  verify?.()
  check(stat.size===final.size&&stat.ctimeNs===final.ctimeNs&&stat.mtimeNs===final.mtimeNs)
  return data
 }catch{return}
 finally{
  if(fd!==undefined){
   closeSync(fd)
   verify?.()
  }
 }
}
// The reviewer still owns interpretation of the source. Hash equality
// verifies which bytes were reviewed, never a supplier or an award.
export function history(bytes,{mapping:m,reference:r}={},comparable){
 let order
 try{order=purchase(bytes)}catch{return {reviewRequired:true,status:'verify public order'}}
 const out={order,reviewRequired:true}
 try{
  check(m.verified===true&&m.hash===order.hash&&m.buyer===order.buyer&&m.unit===order.unit&&
   m.quantity===order.quantity&&m.currency==='USD'&&m.delivered===true&&order.freight!=='Extra freight'&&
   label(m.specEvidence)&&label(m.packEvidence)&&label(m.deliveryEvidence)&&positive(m.eachPerUnit)&&
   (m.unit!=='EA'||m.eachPerUnit===1)&&day(m.asOf)&&order.posted<=m.asOf&&
   ['destination','sku','revision','buyerUom'].every(k=>label(m[k]))&&positive(m.buyerPack)&&positive(m.release))
  const each=BigInt(m.eachPerUnit),pack=BigInt(m.buyerPack)
  check(each*BigInt(order.quantity)===pack*BigInt(m.release))
  const n=BigInt(order.unitCents)*pack
  // A repeating fraction stays a fraction. Never round a partial cent
  // into an apparent price or scale a different quantity into this tier.
  out.perBuyerUnit={centsNumerator:exact(n),denominator:exact(each)}
  check(r.verified===true&&r.kind==='competitive'&&r.currency==='USD'&&r.delivered===true&&
   positive(r.cents)&&label(r.evidence)&&r.evidence!==order.href&&r.evidence!==order.hash&&
   /^[a-f0-9]{64}$/.test(r.hash)&&r.hash!==order.hash&&
   ['buyer','sku','revision','release','buyerPack','buyerUom','destination','asOf'].every(k=>r[k]===m[k])&&
   Buffer.isBuffer(comparable)&&comparable.length>0&&comparable.length<=maxComparable&&
   createHash('sha256').update(comparable).digest('hex')===r.hash)
  if(Object.hasOwn(r,'from')||Object.hasOwn(r,'through'))
   check(day(r.from)&&day(r.through)&&r.from<=m.asOf&&m.asOf<=r.through)
  const diff=BigInt(r.cents)*each-n
  return {...out,status:'compared',currentMinusHistory:{centsNumerator:exact(diff),denominator:exact(each)},
   varianceBpsTowardZero:exact(diff*10000n/n)}
 }catch{return {...out,status:out.perBuyerUnit?'verify competitive reference':'verify delivered equivalence'}}
}
// Optional private cross-check, limited to a reviewed fixed share on an
// effective award line. A trusted reviewer supplies the separate digest
// over the exact JSON values in this order. It is a change detector only.
// Never use a price list or order quantity to fill a missing award field.
export function awardDigest({mapping,reference,award}){
 return createHash('sha256').update(JSON.stringify(['reviewed award line v1',mapping,reference,award])).digest('hex')
}
export function awardHistory(bytes,review,comparable,document,pin){
 const historical=history(bytes,review,comparable)
 const hold={...historical,awardStatus:'verify award line',release:false}
 try{
  check(historical.status==='compared'&&typeof pin==='string'&&pin===awardDigest(review))
  const {mapping:m,reference:r,award:a}=review
  // A fresh review digest cannot resolve extra, possibly conflicting status fields.
  const basis=['buyer','sku','revision','destination','asOf','buyerPack','buyerUom','release','verified','currency','delivered','hash']
  const terms=[...basis,'from','through','cents','contract','line','incumbent','shareBps','kind']
  check(exactFields(m,[...basis,'eachPerUnit','unit','quantity','specEvidence','packEvidence','deliveryEvidence'])&&
   exactFields(r,[...terms,'evidence'])&&
   exactFields(a,[...terms,'current','amendmentsReviewed','allocation','lineEvidence','incumbentEvidence','allocationEvidence']))
  check(Buffer.isBuffer(document)&&document.length>0&&document.length<=maxComparable&&
   a.hash!==m.hash&&a.hash!==r.hash&&createHash('sha256').update(document).digest('hex')===a.hash)
  check(a.kind==='executed award'&&a.verified===true&&a.current===true&&a.amendmentsReviewed===true&&
   a.allocation==='fixed share'&&positive(a.shareBps)&&a.shareBps<=10000&&
   ['contract','line','incumbent','lineEvidence','incumbentEvidence','allocationEvidence'].every(k=>label(a[k])))
  check(a.contract===r.contract&&a.line===r.line&&a.incumbent===r.incumbent&&a.shareBps===r.shareBps)
  check(['buyer','sku','revision','release','buyerPack','buyerUom','destination','asOf','currency','delivered','cents']
   .every(k=>a[k]===r[k]))
  for(const entry of [a,r])
   check(day(entry.from)&&day(entry.through)&&entry.from<=m.asOf&&m.asOf<=entry.through)
  return {...historical,release:false,awardStatus:'reviewed fixed share',
   award:{incumbentMatched:true,allocationBps:a.shareBps,guaranteedEach:null,
    validFrom:[a.from,r.from].sort()[1],validThrough:[a.through,r.through].sort()[0]}}
 }catch{return hold}
}
// --shares ORDER COMPARABLE EXECUTED_AWARD REVIEW_DIGEST < review.json
// One buyer, contract and lot in a single executed document. The reviewer
// separately confirms the full fixed-share schedule for the period. Bound
// the result to the selected competitive line and exact overlap only.
// Other suppliers' prices, volumes and future options are never inferred.
export function shareDigest({mapping,reference,award,schedule}){
 return createHash('sha256').update(JSON.stringify(
  ['reviewed fixed shares v1',mapping,reference,award,schedule])).digest('hex')
}
export function shareHistory(bytes,review,comparable,document,pin){
 const hold={reviewRequired:true,release:false,status:'verify award shares'}
 try{
  check(typeof pin==='string'&&pin===shareDigest(review))
  const {award:a,schedule:s,mapping:m,reference:r}=review
  // The outer pin covers the full single-line input as well.
  const selected=awardHistory(bytes,review,comparable,document,awardDigest(review))
  check(selected.awardStatus==='reviewed fixed share')
  check(exactFields(review,['mapping','reference','award','schedule']))
  const periods=schedulePeriods(s,a)
  let result
  for(const {date,last,active} of periods){
   if(date<=a.through&&a.from<=last){
    const match=active.find(x=>x.incumbent===a.incumbent)
    check(match&&match.shareBps===a.shareBps&&match.evidence===a.allocationEvidence&&
     match.from===a.from&&match.through===a.through)
   }
   if(date<=m.asOf&&m.asOf<=last){
    // A complete split schedule can have a single 10,000 bps row
    // between changes. Require an actual split elsewhere in the same
    // instrument. A full allocation cannot establish exclusive rights.
    check(active.length>=2||active.length===1&&a.shareBps===10000&&periods.some(p=>p.active.length>=2))
    result={...selected.award,validFrom:[date,r.from].sort()[1],validThrough:[last,r.through].sort()[0],
     activeShares:active.length,totalBps:10000}
   }
  }
  check(result)
  return {...hold,status:'reviewed fixed shares',periods:periods.length,award:result}
 }catch{return hold}
}

const exactFields=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k))
const previousDay=d=>new Date(Date.parse(d)-86400000).toISOString().slice(0,10)
function schedulePeriods(s,a){
 const scope=['buyer','contract','line','sku','revision','destination','release','buyerUom','buyerPack','hash']
 check(exactFields(s,[...scope,'from','through','verified','complete','evidence','rows'])&&
  scope.every(k=>s[k]===a[k])&&s.verified===true&&s.complete===true&&label(s.evidence)&&
  day(s.from)&&day(s.through)&&s.from<=s.through&&
  Array.isArray(s.rows)&&s.rows.length>=2&&s.rows.length<=64)
 // Inclusive endpoints. Reconcile on each change, including the day
 // after an ending share. Never average across a gap or excess day.
 const changes=new Set([s.from]),locators=new Set()
 const norm=x=>x.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase()
 for(const row of s.rows){
  check(exactFields(row,['incumbent','shareBps','allocation','from','through','verified','evidence'])&&
   row.verified===true&&row.allocation==='fixed share'&&positive(row.shareBps)&&row.shareBps<=10000&&
   label(row.incumbent)&&label(row.evidence)&&!locators.has(norm(row.evidence))&&
   day(row.from)&&day(row.through)&&s.from<=row.from&&row.from<=row.through&&row.through<=s.through)
  locators.add(norm(row.evidence))
  changes.add(row.from)
  if(row.through<s.through)changes.add(new Date(Date.parse(row.through)+86400000).toISOString().slice(0,10))
 }
 const periods=[]
 const dates=[...changes].sort()
 for(const [i,date] of dates.entries()){
  const active=s.rows.filter(x=>x.from<=date&&date<=x.through)
  check(new Set(active.map(x=>norm(x.incumbent))).size===active.length&&
   active.reduce((n,x)=>n+x.shareBps,0)===10000)
  const last=i+1===dates.length?s.through:previousDay(dates[i+1])
  periods.push({date,last,active})
 }
 return periods
}

// --replacements ORDER COMPARABLE DOC_1 PIN_1 DOC_2 PIN_2 [...] < review.json
// Only entire, executed replacements of the same lot's fixed-share schedule
// through the same term end. A later signature alone does not confer priority.
// Each independent review binds its ordinal and the complete ordered chain,
// including later changes already executed but not yet effective.
export function replacementDigest(review,position){
 return createHash('sha256').update(JSON.stringify(['full allocation replacement v1',position,review])).digest('hex')
}
const replacementHold=()=>({reviewRequired:true,release:false,status:'verify award replacements'})
export function replacementHistory(bytes,review,comparable,documents,pins,showWindow=false){
 try{
  check(exactFields(review,['mapping','reference','award','replacements']))
  const {mapping,reference,award,replacements}=review
  check(Array.isArray(replacements)&&replacements.length>=2&&replacements.length<=8&&
   Array.isArray(documents)&&Array.isArray(pins)&&documents.length===replacements.length&&pins.length===documents.length)
  const hashes=new Set([mapping.hash,reference.hash])
  let selected=-1,period,selectedPeriods
  for(const [i,entry] of replacements.entries()){
   const doc=documents[i],prior=replacements[i-1]
   check(pins[i]===replacementDigest(review,i+1)&&Buffer.isBuffer(doc)&&doc.length>0&&doc.length<=maxComparable)
   check(exactFields(entry,['kind','executedOn','effective','replaces','precedenceEvidence','verified','schedule'])&&
    entry.verified===true&&label(entry.precedenceEvidence)&&day(entry.executedOn)&&day(entry.effective)&&
    entry.executedOn<=entry.effective&&entry.executedOn<=mapping.asOf)
   const s=entry.schedule
   check(!hashes.has(s.hash)&&createHash('sha256').update(doc).digest('hex')===s.hash&&
    s.from===entry.effective&&s.through===replacements[0].schedule.through)
   hashes.add(s.hash)
   if(!i)check(entry.kind==='executed award'&&entry.replaces===null)
   else check(entry.kind==='executed full replacement'&&entry.replaces===prior.schedule.hash&&
    entry.executedOn>=prior.executedOn&&entry.effective>prior.effective)
   // Verify even the superseded and future schedules independently.
   // No stitching complementary percentages from different documents.
   const periods=schedulePeriods(s,{...award,hash:s.hash})
   if(entry.effective<=mapping.asOf){
    selected=i
    selectedPeriods=periods
    period=periods.find(p=>p.date<=mapping.asOf&&mapping.asOf<=p.last)
   }
  }
  check(selected>=0)
  const schedule=replacements[selected].schedule
  const current={mapping,reference,award,schedule}
  const checked=shareHistory(bytes,current,comparable,documents[selected],shareDigest(current))
  check(checked.status==='reviewed fixed shares')
  const next=replacements[selected+1]
  if(next&&next.effective<=checked.award.validThrough)
   checked.award.validThrough=previousDay(next.effective)
  // Optional redacted review window. Include every cause of a tie, even
  // when the selected supplier's own allocation does not change. Never
  // carry an expired price to a successor or imply future eligibility.
  if(showWindow===true||showWindow==='transition'){
   const end=checked.award.validThrough,limits=[]
   if(end===reference.through)limits.push('comparable expires')
   if(end===period.last)limits.push(end===schedule.through?'term ends':'share period ends')
   if(next&&end===previousDay(next.effective))limits.push('schedule replaced')
   check(limits.length&&checked.award.validFrom<=mapping.asOf&&mapping.asOf<=end)
   checked.window={through:end,limits}
   if(showWindow==='transition'){
    // The signed schedule includes superseded rows. Count only the
    // intervals that can take effect under this instrument, separately
    // from the selected supplier's narrower price comparison window.
    const through=next?previousDay(next.effective):schedule.through
    const effective=selectedPeriods.filter(p=>p.date<=through)
    checked.allocationTerm={from:schedule.from,through,periods:effective.length,
     splitPeriods:effective.filter(p=>p.active.length>1).length}
   }
   // Compare only the executed successor in force on the very next
   // day. A superseded schedule may itself change on that same date.
   // No identity inference, price carry, sales or volume projection.
   if(showWindow==='transition'&&limits.includes('schedule replaced')){
    const active=next.schedule.rows.filter(row=>row.from===next.effective)
    const supplier=active.find(row=>row.incumbent===award.incumbent)
    const others=rows=>rows.filter(row=>row.incumbent!==award.incumbent)
    const prior=others(period.active),following=others(active)
    const shares=new Map(following.map(row=>[row.incumbent,row.shareBps]))
    const sameNames=prior.length===shares.size&&prior.every(row=>shares.has(row.incumbent))
    const changed=sameNames?prior.filter(row=>shares.get(row.incumbent)!==row.shareBps).length:null
    checked.window.transition={effective:next.effective,reviewRequired:true,
     incumbent:!supplier?'no exact match':supplier.shareBps===award.shareBps?'same share':'changed share',
     otherSuppliers:!sameNames?'different names':!prior.length?'none listed':changed?'changed shares':'same shares',
     ...(sameNames&&prior.length>1?{changedCoAwardees:changed}:{})}
   }
  }
  return {...checked,status:'reviewed award replacements',documents:documents.length,activeDocument:selected+1}
 }catch{return replacementHold()}
}

// Keep the complete file selection stable across consecutive opens.
// A prior instrument can be withdrawn while its successor is read.
// No partial history, successor or pricing output survives a change.
export function replacementFiles(order,reference,review,args,mode){
 try{
  check(Array.isArray(args)&&args.length>=4&&args.length<=16&&args.length%2===0)
  // Bind the complete approval chain before opening the order. Do
  // not adopt a new selection or a replacement review mid-comparison.
  const snapshot=()=>JSON.stringify([review,args])
  const initial=snapshot(),pins=args.filter((_,i)=>i%2)
  check(pins.length===review.replacements.length&&
   pins.every((pin,i)=>pin===replacementDigest(review,i+1)))
  const paths=[order,reference,...args.filter((_,i)=>i%2===0)]
  // A later lookup can restore a lapsed review. Observe the whole
  // selection between calls, including short reads and descriptor close.
  const verify=()=>check(snapshot()===initial)
  function identity(path){
   const s=lstatSync(path,{bigint:true})
   verify()
   check(s.isFile()&&s.size>0n&&s.size<=BigInt(maxComparable))
   return [s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join('/')
  }
  const before=paths.map(identity)
  const [bytes,comparable,...docs]=paths.map((path,i)=>{
   verify()
   const data=comparableFile(path,verify)
   check(data&&identity(path)===before[i])
   return data
  })
  const result=replacementHistory(bytes,review,comparable,docs,pins,mode)
  check(paths.every((path,i)=>identity(path)===before[i])&&snapshot()===initial)
  return result
 }catch{return replacementHold()}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(['--replacements','--replacement-window','--replacement-transition'].includes(process.argv[2])){
  const args=process.argv.slice(5)
  let result=replacementHold()
  if(args.length>=4&&args.length<=16&&args.length%2===0)try{
   const review=JSON.parse(readFileSync(0,'utf8'))
   result=replacementFiles(process.argv[3],process.argv[4],review,args,
    process.argv[2]==='--replacement-transition'?'transition':process.argv[2]==='--replacement-window')
  }catch{ /* No partial output on malformed reviews. */ }
  console.log(JSON.stringify(result))
 }else if(process.argv[2]==='--shares'){
  const result=shareHistory(comparableFile(process.argv[3]),JSON.parse(readFileSync(0,'utf8')),
   comparableFile(process.argv[4]),comparableFile(process.argv[5]),process.argv[6])
  console.log(JSON.stringify(result))
 }else{
  const bytes=readFileSync(process.argv[2]),review=JSON.parse(readFileSync(0,'utf8'))
  const comparable=comparableFile(process.argv[3])
  console.log(JSON.stringify(review&&Object.hasOwn(review,'replacements')?replacementHold():review&&Object.hasOwn(review,'schedule')?
   {reviewRequired:true,release:false,status:'verify award shares'}:process.argv.length>4||review?.award?
   awardHistory(bytes,review,comparable,comparableFile(process.argv[4]),process.argv[5]):
   history(bytes,review,comparable)))
 }
}
