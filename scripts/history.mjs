// Local comparison of ONE captured Virginia public order line and ONE
// independently supported current comparable. Neither creates an offer,
// a competitive reference, recognized revenue, or a volume commitment.
// node scripts/history.mjs CAPTURE.json [COMPARABLE_FILE] < private-review.json
// The third input is supplied independently of the review JSON. Open only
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
  const diff=BigInt(r.cents)*each-n
  return {...out,status:'compared',currentMinusHistory:{centsNumerator:exact(diff),denominator:exact(each)},
   varianceBpsTowardZero:exact(diff*10000n/n)}
 }catch{return {...out,status:out.perBuyerUnit?'verify competitive reference':'verify delivered equivalence'}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(history(readFileSync(process.argv[2]),JSON.parse(readFileSync(0,'utf8')),comparableFile(process.argv[3]))))
