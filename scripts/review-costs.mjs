// Local only. node scripts/review-costs.mjs EVENT_FOLDER < private.json
// Compare mutually exclusive alternatives for ONE line and quantity using
// revisions.py output. No summation, approval, price release or probability inference.
// reviewDigest pins submitted evidence and economics, not reviewer identity.
// Regenerate it only when independently reviewing a changed scenario.
import {createHash} from 'node:crypto'
import {readFileSync,openSync,closeSync,fstatSync,lstatSync,constants} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {pathToFileURL} from 'node:url'
import {rank} from './contribution.mjs'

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
function current(c){
 const m=c?.matrix
 if(!hash(m?.event)||!hash(m.revision)||!valid(m.key)||!/^[a-f0-9]{24}$/.test(m.key)||
    ![m.blockers,m.stale,m.unclassified].every(empty)||!Array.isArray(m.rows)||!m.rows.length||
    !Array.isArray(m.controls)||!m.controls.length||new Set(m.controls).size!==m.controls.length||
    new Set(m.rows.map(r=>r.id)).size!==m.rows.length)return false
 const controls=m.rows.filter(r=>r.controlling===true)
 return controls.length===m.controls.length&&controls.every(r=>m.controls.includes(r.id))&&
  m.rows.every(r=>valid(r.id)&&hash(r.sha256)&&r.state==='matched'&&typeof r.controlling==='boolean')&&
  instant(c.reviewedAt)&&instant(c.deadline)&&c.deadline>c.reviewedAt&&valid(c.bidder)&&valid(c.lineId)&&
  valid(c.reference)&&Number.isSafeInteger(c.referenceCents)&&c.referenceCents>0&&
  valid(c.deadlineEvidence)&&m.controls.includes(c.deadlineSource)&&m.controls.includes(c.lineSource)
}
function check(c,option){
 const {scenario:s,evidence:e,review}=option
 if(!hash(review?.digest)||review.digest!==reviewDigest(c,option)||review.verified!==true||
    review.at!==c.reviewedAt||!valid(review.evidence))return 'renew review'
 const {plan,line,route}=s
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
   if(!a||a.hash===e.quoteHash||a.hash===plan.cashFlow.facility?.hash||
      a.route!==route||a.path!==plan.path||a.bidder!==c.bidder||a.lineId!==c.lineId||
      a.event!==c.matrix.event||a.key!==c.matrix.key||a.sku!==line.sku||
      a.destination!==line.destination||a.buyerPack!==line.buyerPack||a.buyerUom!==line.buyerUom||
      a.partner!==e.partner||a.interchangeable!==true||!valid(a.interchangeabilityEvidence))
    return 'verify lot sources'
  }
 }
 if(plan.cashFlow?.facility&&plan.cashFlow.facility.borrower!==c.bidder)return 'verify borrower'
 if(plan.path==='partner'&&(!valid(e.partner)||e.partner===c.bidder||!valid(e.partnerEvidence)||
    e.partnerEligible!==true||e.partnerAllowed!==true||!c.matrix.controls.includes(e.permissionSource)))return 'verify partner'
 if(plan.path==='direct'&&e.partner!=null)return 'verify direct path'
 return null
}
export function compareReviewed({context,alternatives}){
 if(!Array.isArray(alternatives))throw Error('Expected alternatives')
 const out={reviewRequired:true,exclusive:true,modeled:[],unranked:[]}
 let ready=false
 try{ready=current(context)}catch{}
 alternatives.forEach((option,index)=>{
  try{
   const status=ready?check(context,option):'refresh issuer matrix'
   if(status){out.unranked.push({index,status});return}
   const result=rank([option.scenario])
   if(result.modeled.length)out.modeled.push({...result.modeled[0],index})
   else out.unranked.push({index,status:result.unranked[0].status})
  }catch{out.unranked.push({index,status:'verify inputs'})}
 })
 out.modeled.sort((a,b)=>b.conservativeCentsPerHour-a.conservativeCentsPerHour||a.index-b.index)
 return out
}
// No file path from scenario data. Require the private event directory explicitly.
// Quotes are unmodified evidence files at quotes/<sha256> (no extension).
// A matching digest establishes byte identity only. Review and eligibility still apply.
function localBytes(path){
 if(!lstatSync(path).isFile())throw Error('Missing local evidence')
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
 try{
  const stat=fstatSync(fd)
  if(!stat.isFile()||!stat.size||stat.size>12000000)throw Error('Invalid local evidence')
  const bytes=readFileSync(fd)
  if(bytes.length!==stat.size)throw Error('Changed evidence')
  return bytes
 }finally{closeSync(fd)}
}
export function compareLocal(folder,input){
 const {context,alternatives}=input
 const reject=status=>({reviewRequired:true,exclusive:true,modeled:[],unranked:alternatives.map((_,index)=>({index,status}))})
 try{
  if(!folder||!lstatSync(folder).isDirectory())throw Error()
  const issuer=localBytes(join(folder,'issuer.json'))
  const receipt=localBytes(join(folder,'manifest.json'))
  if(!receipt.equals(localBytes(join(folder,'attempt.json'))))throw Error()
  const script=fileURLToPath(new URL('./revisions.py',import.meta.url))
  const result=execFileSync('python3',['-I',script,folder],{input:issuer,timeout:15000,
   maxBuffer:2000000,stdio:['pipe','pipe','pipe']})
  const matrix=JSON.parse(result)
  if(JSON.stringify(canonical(matrix))!==JSON.stringify(canonical(context.matrix))||
    !issuer.equals(localBytes(join(folder,'issuer.json')))||
    !receipt.equals(localBytes(join(folder,'manifest.json')))||
    !receipt.equals(localBytes(join(folder,'attempt.json'))))throw Error()
 }catch{return reject('refresh local issuer matrix')}
 const result=compareReviewed(input)
 const dir=join(folder,'quotes')
 result.modeled=result.modeled.filter(row=>{
  try{
   const option=alternatives[row.index]
   const proofs=[option.evidence.quoteHash]
   const {line,route,plan}=option.scenario
   if(line[route].separateQuotes)for(const lot of line[route].lots)proofs.push(lot.source.hash)
   const facility=plan.cashFlow?.facility
   if(facility)proofs.push(facility.hash)
   if(lstatSync(dir).isDirectory()&&proofs.every(expected=>hash(expected)&&
      createHash('sha256').update(localBytes(join(dir,expected))).digest('hex')===expected))return true
  }catch{}
  result.unranked.push({index:row.index,status:'verify local quote bytes'})
  return false
 })
 result.unranked.sort((a,b)=>a.index-b.index)
 return result
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const input=JSON.parse(readFileSync(0,'utf8'))
 console.log(JSON.stringify(compareLocal(process.argv[2],input)))
}
