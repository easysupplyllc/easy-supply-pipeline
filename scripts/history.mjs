// Local comparison of ONE captured Virginia public order line and ONE
// independently supported current comparable. Neither creates an offer,
// a competitive reference, recognized revenue, or a volume commitment.
// node scripts/history.mjs CAPTURE.json [COMPARABLE_FILE [AWARD_FILE REVIEW_DIGEST]] < private-review.json
// Evidence paths are supplied independently of the review JSON. Open only
// that explicit path, never an evidence label or URI from a captured line.
// Absence or mismatch preserves the historical math but blocks comparison.
import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,openSync,readFileSync,readSync} from 'node:fs'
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
function comparableFile(path){
 if(!path)return
 let fd
 try{
  fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  const stat=fstatSync(fd,{bigint:true})
  check(stat.isFile()&&stat.size>0n&&stat.size<=BigInt(maxComparable))
  const data=Buffer.alloc(Number(stat.size))
  let offset=0
  while(offset<data.length){
   const count=readSync(fd,data,offset,data.length-offset,offset)
   check(count>0)
   offset+=count
  }
  const final=fstatSync(fd,{bigint:true})
  check(stat.size===final.size&&stat.ctimeNs===final.ctimeNs&&stat.mtimeNs===final.mtimeNs)
  return data
 }catch{return}
 finally{if(fd!==undefined)closeSync(fd)}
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
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const bytes=readFileSync(process.argv[2]),review=JSON.parse(readFileSync(0,'utf8'))
 const comparable=comparableFile(process.argv[3])
 console.log(JSON.stringify(process.argv.length>4||review?.award?
  awardHistory(bytes,review,comparable,comparableFile(process.argv[4]),process.argv[5]):
  history(bytes,review,comparable)))
}
