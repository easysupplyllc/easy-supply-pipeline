// Local-only single release scenarios. Integer USD cents. No quote or bid approval.
// Input per tests/delivered.test.js. Use extended costs for the entire purchase,
// including excess packs. No revenue credit for unrequested or leftover inventory.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().startsWith(x)
const id=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=120
const count=x=>Number.isSafeInteger(x)&&x>0&&x<=1e9
const money=x=>Number.isSafeInteger(x)&&x>=0
const costs=['duty','freight','fees','delivery','packaging','qc','tax','insurance','other','sample','bid']
const checked=x=>{
 if(!Number.isSafeInteger(x))throw Error('Amount out of range')
 return x
}
function scenario(line,q){
 if(!q||q.verified!==true||!id(q.evidence)||q.currency!=='USD'||
    ['sku','revision','destination','release','buyerPack','buyerUom'].some(k=>q[k]!==line[k]))return {status:'verify basis'}
 if(!date(q.expires)||q.expires<line.asOf||q.expires<line.order)return {status:'refresh price'}
 if(!count(q.pack)||!count(q.minimumPacks)||!count(q.packCents)||!id(q.packUom)||
    !count(q.maxPacks)||!Number.isSafeInteger(q.calendarDays)||q.calendarDays<0||q.calendarDays>3650)
   return {status:'verify quote'}
 const required=checked(line.buyerPack*line.release)
 const packs=Math.max(q.minimumPacks,Math.ceil(required/q.pack))
 if(packs>q.maxPacks||q.costedPacks!==packs)return {status:'reprice quantity',packs}
 if(!Array.isArray(q.exclusions)||q.exclusions.length)return {status:'resolve exclusions'}
 if(!q.costs||Object.keys(q.costs).some(k=>!costs.includes(k)))return {status:'verify costs'}
 let total=checked(packs*q.packCents)
 const missing=[]
 for(const name of costs){
  const c=q.costs[name]
  if(!id(c?.evidence)||!money(c.cents)||!['additional','included','not applicable'].includes(c.basis)||
     (c.basis==='additional')!==(c.cents>0))missing.push(name)
  else if(name!=='sample'&&name!=='bid')total=checked(total+c.cents)
 }
 if(missing.length)return {status:'verify costs',missing}
 const slackDays=(Date.parse(line.requiredBy)-Date.parse(line.order))/86400000-q.calendarDays
 const preAward=checked(q.costs.sample.cents+q.costs.bid.cents)
 const result={status:slackDays<0?'late':'costed',slackDays,packs,excessEach:checked(packs*q.pack)-required,
  deliveredCents:total,perBuyerUnitCeilingCents:Math.ceil(total/line.release),
  sampleCents:q.costs.sample.cents,bidCents:q.costs.bid.cents,firstReleaseOutlayCents:checked(total+preAward)}
 // A reference must be for the same buyer unit, destination, release and revision.
 const r=line.reference
 if(r?.verified===true&&id(r.evidence)&&count(r.cents)&&r.currency==='USD'&&
    ['sku','revision','destination','release','buyerPack','buyerUom'].every(k=>r[k]===line[k])){
  const sale=Math.floor(r.cents*4/5)
  const revenue=checked(sale*line.release)
  result.targetUnitCents=sale
  result.planningGrossCents=revenue-total
  result.meetsMargin=total<=Math.floor(sale/2)*line.release
  result.afterBidCostsCents=revenue-result.firstReleaseOutlayCents
 }
 return result
}
export function compare(line){
 if(!line||line.verified!==true||!id(line.evidence)||!id(line.sku)||!id(line.revision)||!id(line.destination)||
    !id(line.buyerUom)||!count(line.release)||!count(line.buyerPack)||
    ![line.asOf,line.order,line.requiredBy].every(date)||line.order<line.asOf||line.requiredBy<line.order)
  return {status:'verify release'}
 const out={}
 for(const route of ['domestic','import']){
  try{out[route]=scenario(line,line[route])}catch{out[route]={status:'verify range'}}
 }
 if(out.domestic.status==='costed'&&out.import.status==='costed'){
  out.importSavingsCents=out.domestic.deliveredCents-out.import.deliveredCents
  out.firstReleaseSavingsCents=out.domestic.firstReleaseOutlayCents-out.import.firstReleaseOutlayCents
 }
 return out
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const input=JSON.parse(readFileSync(0,'utf8'))
 console.log(JSON.stringify(compare(input)))
}
