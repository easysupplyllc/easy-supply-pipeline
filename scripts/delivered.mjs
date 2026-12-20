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
// One reviewed allocation can combine independent quote originals. Reprice each
// allocation including MOQ, freight, extras and lead time. The comparable
// belongs to the whole buyer release. Never scale it into a new reference.
// Optional capacity statements cap complete allocations, including overpack.
// Aggregate repeated suppliers across all quote originals. No stock credit,
// no pooling and no assumption that smaller outcomes free up capacity.
function capacity(q,lots,proofs){
 if(!q.separateQuotes||!Array.isArray(q.supplierLimits)||q.supplierLimits.length>lots.length)return false
 const groups=new Map()
 for(const [i,lot] of q.lots.entries()){
  const supplier=lot.source.supplier
  if(!groups.has(supplier))groups.set(supplier,[])
  groups.get(supplier).push(i)
 }
 for(const cap of q.supplierLimits){
  const indexes=groups.get(cap?.supplier)
  if(!indexes||!id(cap.evidence)||cap.verified!==true||cap.revision!==q.revision||
     cap.sku!==q.sku||cap.destination!==q.destination||!date(cap.from)||!date(cap.through)||
     !money(cap.maxEach)||!Array.isArray(cap.quotes)||cap.quotes.length!==indexes.length||
     typeof cap.hash!=='string'||!/^[a-f0-9]{64}$/.test(cap.hash)||proofs.has(cap.hash))return false
  let units=0
  for(const i of indexes){
   if(!cap.quotes.includes(q.lots[i].source.hash)||lots[i].order<cap.from||lots[i].stockOn>cap.through)return false
   units=checked(units+lots[i].each)
  }
  if(units>cap.maxEach)return false
  proofs.add(cap.hash)
  groups.delete(cap.supplier)
 }
 return groups.size===0
}
function schedule(line,q){
 if(Object.hasOwn(q,'separateQuotes')&&q.separateQuotes!==true||!Array.isArray(q.lots)||q.lots.length<2||q.lots.length>24||q.independent!==true||
    Object.keys(q).some(k=>!['lots','supplierLimits','separateQuotes','evidence','verified','independent','currency','sku','revision',
     'destination','release','buyerPack','buyerUom'].includes(k)))return {status:'verify lot schedule'}
 const ids=new Set(),quotes=new Set(),proofs=new Set(),lots=[]
 let total=0,allocated=0,sample=0,bid=0,excess=0
 for(const lot of q.lots){
  const price=lot?.quote
  if(!id(lot?.id)||ids.has(lot.id)||!price||quotes.has(price.evidence)||'lots' in price||
     !count(price.release)||!date(lot.order)||!date(lot.stockOn)||lot.order<line.order||
     lot.stockOn<lot.order||lot.stockOn>line.requiredBy)return {status:'verify lot schedule'}
  if(q.separateQuotes){
   const source=lot.source
   if(!id(source?.supplier)||!id(source.eligibility)||source.verified!==true||source.eligible!==true||
      source.quote!==price.evidence||source.quote===q.evidence||source.lot!==lot.id||
      source.release!==price.release||source.order!==lot.order||source.revision!==line.revision||
      typeof source.hash!=='string'||!/^[a-f0-9]{64}$/.test(source.hash)||proofs.has(source.hash))
    return {status:'verify lot sources'}
   proofs.add(source.hash)
  }else if(Object.hasOwn(lot,'source'))return {status:'verify lot sources'}
  const cost=scenario({...line,release:price.release,order:lot.order,requiredBy:lot.stockOn,reference:null},price)
  if(cost.status!=='costed')return {status:cost.status}
  ids.add(lot.id)
  quotes.add(price.evidence)
  allocated=checked(allocated+price.release)
  total=checked(total+cost.deliveredCents)
  excess=checked(excess+cost.excessEach)
  sample=checked(sample+cost.sampleCents)
  bid=checked(bid+cost.bidCents)
  lots.push({order:lot.order,stockOn:lot.stockOn,each:checked(cost.packs*price.pack),deliveredCents:cost.deliveredCents})
 }
 if(Object.hasOwn(q,'supplierLimits')&&!capacity(q,lots,proofs))return {status:'verify supplier capacity'}
 if(allocated!==line.release)return {status:'verify lot allocation'}
 return withReference(line,{status:'costed',lots,excessEach:excess,deliveredCents:total,
  perBuyerUnitCeilingCents:Math.ceil(total/line.release),sampleCents:sample,bidCents:bid,
  firstReleaseOutlayCents:checked(total+sample+bid)})
}
function scenario(line,q){
 if(!q||q.verified!==true||!id(q.evidence)||q.currency!=='USD'||
    ['sku','revision','destination','release','buyerPack','buyerUom'].some(k=>q[k]!==line[k]))return {status:'verify basis'}
 if(Object.hasOwn(q,'lots'))return schedule(line,q)
 if(Object.hasOwn(q,'supplierLimits')||Object.hasOwn(q,'separateQuotes'))return {status:'verify lot schedule'}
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
 return withReference(line,result)
}
function withReference(line,result){
 const total=result.deliveredCents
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
