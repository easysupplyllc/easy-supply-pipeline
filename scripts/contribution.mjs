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
