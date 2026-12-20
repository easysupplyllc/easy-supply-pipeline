import {releaseCash} from './release-cash.mjs'
// Local-only sensitivity analysis. No bid price, release, award or revenue posting.
// node scripts/contribution.mjs < private.json (array of scenarios as in delivered.test.js)
// Each scenario is one conditional first release. Probability is of that paid
// release, not just contract award. Loss means zero sales and full pursuit cost.
// Additional return costs are net of recovery, excluding delivered costs already
// charged. Minutes are incremental human effort without a second labor charge.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {compare} from './delivered.mjs'

const valid=v=>Number.isSafeInteger(v)&&v>=0
const supported=x=>x?.verified===true&&typeof x.evidence==='string'&&!!x.evidence.trim()
const scale=10000n
function floor(n,d){
 const value=Number(n/d-(n%d<0n?1n:0n))
 if(!Number.isSafeInteger(value))throw Error('range')
 return value
}
// One optional award commitment. This is the portion of the delivered cost
// payable even without a release, not an incremental cost on fulfilled orders.
// Both probabilities are unconditional and refer to the same review horizon.
// No-order recovery is net of disposal and cannot exceed the amount committed.
function awardRange({out,basis,line,plan,p,gross,cost}){
 const c=plan.commitment
 const day=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s)
 if(!supported(c)||['revision','sku','destination','release','buyerPack','buyerUom','route','path','asOf','quote'].some(k=>c[k]!==plan[k])||
    ![c.minutes,c.committedCents,c.recoveryCents,c.lowBps,c.highBps].every(valid)||
    c.committedCents>basis.deliveredCents||c.recoveryCents>c.committedCents||
    c.lowBps>c.highBps||c.highBps>10000||c.highBps<p.lowBps||
    ![c.committedOn,c.balanceOn,c.collectedOn,c.recoveredOn].every(day)||
    c.committedOn<line.asOf||c.committedOn>line.order||c.balanceOn<line.order||
    c.collectedOn<line.requiredBy||c.collectedOn<c.balanceOn||c.recoveredOn<c.committedOn)
  return {...out,status:'verify commitment'}
 const loss=BigInt(c.committedCents-c.recoveryCents)
 const days=(from,to)=>BigInt((Date.parse(to)-Date.parse(from))/86400000)
 const committed=BigInt(c.committedCents)
 const rest=BigInt(basis.deliveredCents)-committed
 // Exposure before recovery excludes pursuit, returns and finance charges.
 const paidDays=committed*days(c.committedOn,c.collectedOn)+rest*days(c.balanceOn,c.collectedOn)
 const noOrderDays=committed*days(c.committedOn,c.recoveredOn)
 // Linear-fractional rates with positive minutes attain extrema at vertices.
 // Intersect the rectangle with paid <= awarded, including diagonal endpoints.
 const points=[]
 for(const paid of new Set([p.lowBps,p.highBps,c.lowBps,c.highBps])){
  if(paid<p.lowBps||paid>p.highBps||paid>c.highBps)continue
  for(const award of new Set([Math.max(paid,c.lowBps),c.highBps])){
   const net=gross*BigInt(paid)-loss*BigInt(award-paid)-cost*scale
   const minutes=BigInt(plan.pursuitMinutes)*scale+BigInt(plan.fulfillmentMinutes)*BigInt(paid)+BigInt(c.minutes)*BigInt(award)
   points.push({paidBps:paid,awardBps:award,netCents:floor(net,scale),centsPerHour:floor(net*60n,minutes)})
  }
 }
 return {...out,status:'modeled',breakEvenBps:null,awardOnlyNetCents:floor(-cost-loss,1n),
  paidInventoryCentDays:floor(paidDays,1n),awardOnlyInventoryCentDays:floor(noOrderDays,1n),
  points,conservativeCentsPerHour:Math.min(...points.map(x=>x.centsPerHour))}
}
function assess({line,route,plan}){
 if(!['domestic','import'].includes(route))return {status:'verify route'}
 const q=compare(line)
 const basis=q[route]
 if(!basis||basis.status!=='costed')return {status:basis?.status||q.status}
 if(!Number.isSafeInteger(basis.planningGrossCents))return {status:'verify comparable'}
 if(!supported(plan)||plan.route!==route||plan.quote!==line[route].evidence||
    ['revision','sku','destination','buyerPack','buyerUom','release','asOf'].some(k=>plan[k]!==line[k])||
    !['direct','partner'].includes(plan.path)||
    !['pursuitMinutes','fulfillmentMinutes','returnLossCents','availableCents'].every(k=>valid(plan[k]))||
    !plan.pursuitMinutes)return {status:'verify assumptions'}
 if(Object.hasOwn(plan,'cashFlow'))return releaseCash({line,plan,basis})
 if(basis.lots)return {status:'verify cash schedule'}
 const gross=BigInt(basis.planningGrossCents)-BigInt(plan.returnLossCents)
 const cost=BigInt(basis.sampleCents)+BigInt(basis.bidCents)
 const outlay=BigInt(basis.firstReleaseOutlayCents)+BigInt(plan.returnLossCents)
 const out={route,path:plan.path,slackDays:basis.slackDays,excessEach:basis.excessEach,
  pursuitCents:Number(cost),cashAtRiskCents:floor(outlay,1n),conditionalGrossCents:floor(gross,1n),
  breakEvenBps:gross>0n&&cost<=gross?Number((cost*scale+gross-1n)/gross):null}
 if(outlay>BigInt(plan.availableCents))return {...out,status:'cash shortfall'}
 const p=plan.paidRelease
 if(!supported(p)||['revision','sku','destination','release','buyerPack','buyerUom','route','path','asOf'].some(k=>p[k]!==plan[k])||
    ![p.lowBps,p.highBps].every(valid)||p.lowBps>p.highBps||p.highBps>10000)
  return {...out,status:'unknown odds'}
 if(Object.hasOwn(plan,'commitment'))return awardRange({out,basis,line,plan,p,gross,cost})
 function at(bps){
  const net=gross*BigInt(bps)-cost*scale
  const minutes=BigInt(plan.pursuitMinutes)*scale+BigInt(plan.fulfillmentMinutes)*BigInt(bps)
  return {bps,netCents:floor(net,scale),centsPerHour:floor(net*60n,minutes)}
 }
 const low=at(p.lowBps),high=at(p.highBps)
 return {...out,status:'modeled',low,high,
  conservativeCentsPerHour:Math.min(low.centsPerHour,high.centsPerHour)}
}
export function rank(scenarios){
 if(!Array.isArray(scenarios))throw Error('Expected scenarios')
 const results=scenarios.map((s,index)=>{
  try{return {index,...assess(s)}}catch{return {index,status:'verify input or range'}}
 })
 const modeled=results.filter(x=>x.status==='modeled')
 modeled.sort((a,b)=>b.conservativeCentsPerHour-a.conservativeCentsPerHour||a.index-b.index)
 return {reviewRequired:true,modeled,unranked:results.filter(x=>x.status!=='modeled')}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(rank(JSON.parse(readFileSync(0,'utf8')))))
