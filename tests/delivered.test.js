import test from 'node:test'
import assert from 'node:assert/strict'
import {compare} from '../scripts/delivered.mjs'
const basis={sku:'EXAMPLE',revision:'R1',destination:'Depot A',buyerPack:24,buyerUom:'case',release:100,verified:true}
const cost=cents=>({cents,evidence:'schedule A',basis:cents?'additional':'included'})
const quote={...basis,evidence:'quote A',currency:'USD',packUom:'carton',pack:60,packCents:500,minimumPacks:1,
 maxPacks:100,costedPacks:40,exclusions:[],calendarDays:30,expires:'2027-01-02',
 costs:{duty:cost(0),freight:cost(500),delivery:cost(500),fees:cost(0),packaging:cost(0),qc:cost(0),tax:cost(0),
  insurance:cost(0),other:cost(0),sample:cost(500),bid:cost(1000)}}
const line={...basis,evidence:'line 1',asOf:'2026-12-20',order:'2027-01-01',requiredBy:'2027-01-31',
 reference:{...basis,evidence:'same release',currency:'USD',cents:527},domestic:quote,
 import:{...quote,pack:100,minimumPacks:25,costedPacks:25,packCents:680,costs:{...quote.costs,duty:cost(2000),sample:cost(3000)}}}
test('compare the same release, charge full MOQ and separate pre-award costs',()=>{
 const x=compare(line)
 assert.equal(x.domestic.slackDays,0)
 assert.equal(x.domestic.targetUnitCents,421)
 assert.equal(x.domestic.deliveredCents,21000)
 assert.equal(x.domestic.planningGrossCents,21100)
 assert.equal(x.domestic.meetsMargin,true)
 assert.equal(x.import.excessEach,100)
 assert.equal(x.importSavingsCents,1000)
 assert.equal(x.firstReleaseSavingsCents,-1500)
 assert.equal(x.import.afterBidCostsCents,18100)
})
test('late, stale, mismatched or incomplete routes do not produce savings',()=>{
 for(const change of [{calendarDays:31},{expires:'2026-12-31'},{destination:'Depot B'},{buyerPack:12},{currency:'CAD'},
  {verified:false},{maxPacks:39},{exclusions:['brokerage']},{costedPacks:52},{sku:'Other'},{revision:'R2'},
  {costs:{...quote.costs,other:{cents:0}}},{costs:{...quote.costs,extra:cost(100)}},{packCents:1e12}]){
  const x=compare({...line,domestic:{...quote,...change}})
  assert.equal(x.importSavingsCents,undefined)
  assert.equal(x.import.status,'costed')
 }
})
test('unknown inputs and out-of-range amounts are never filled or rounded into a pass',()=>{
 for(const name of Object.keys(quote.costs)){
  const costs={...quote.costs}
  delete costs[name]
  assert.deepEqual(compare({...line,domestic:{...quote,costs}}).domestic.missing,[name])
 }
 assert.equal(compare({...line,requiredBy:'2027-02-29'}).status,'verify release')
 assert.equal(compare({...line,reference:{...line.reference,release:1}}).domestic.meetsMargin,undefined)
 assert.equal(compare({...line,domestic:{...quote,costs:{...quote.costs,fees:cost(Number.MAX_SAFE_INTEGER)}}}).domestic.status,'verify range')
 assert.equal(compare({...line,domestic:{...quote,costs:{...quote.costs,fees:cost(1)}}}).domestic.meetsMargin,false)
})

import {rank} from '../scripts/contribution.mjs'
const plan={...basis,evidence:'reviewed time and liquidity',asOf:line.asOf,route:'domestic',
 quote:quote.evidence,path:'direct',pursuitMinutes:60,fulfillmentMinutes:120,
 availableCents:23000,returnLossCents:100,
 paidRelease:{...basis,route:'domestic',path:'direct',asOf:line.asOf,evidence:'reviewed paid-release history',lowBps:1000,highBps:5000}}
const sample={line,route:'domestic',plan}
test('paid-release sensitivity charges pursuit on losses and fulfillment time only on wins',()=>{
 const r=rank([sample,{...sample,plan:{...plan,pursuitMinutes:30}}])
 assert.deepEqual(r.modeled.map(x=>x.index),[1,0])
 const x=r.modeled[1]
 assert.equal(x.breakEvenBps,715)
 assert.equal(x.cashAtRiskCents,22600)
 assert.deepEqual(x.low,{bps:1000,netCents:600,centsPerHour:500})
 assert.deepEqual(x.high,{bps:5000,netCents:9000,centsPerHour:4500})
 assert.doesNotMatch(JSON.stringify(r),/history|quote A|Depot A/)
})
test('unknown odds, unsupported effort, late supply and capital gaps stay out of rankings',()=>{
 const cases=[{paidRelease:null},{paidRelease:{...plan.paidRelease,lowBps:6000}},
  {paidRelease:{...plan.paidRelease,evidence:''}},{availableCents:22599},{revision:'R2'},
  {path:'other'},{quote:'stale'},{pursuitMinutes:0},{returnLossCents:null},{release:50}]
 const x=rank([...cases.map(change=>({...sample,plan:{...plan,...change}})),
  {...sample,line:{...line,requiredBy:'2027-01-30'}},{...sample,line:{...line,reference:null}}])
 assert.deepEqual(x.modeled,[])
 assert.equal(x.unranked[0].status,'unknown odds')
 assert.equal(x.unranked[3].status,'cash shortfall')
 assert.equal(x.unranked.at(-2).status,'late')
 assert.equal(x.unranked.at(-1).status,'verify comparable')
})
test('loss sensitivity uses the worse endpoint and negative fractional cents round down',()=>{
 const [x]=rank([{...sample,plan:{...plan,returnLossCents:25001,availableCents:50000,
   paidRelease:{...plan.paidRelease,lowBps:0}}}]).modeled
 assert.equal(x.low.netCents,-1500)
 assert.equal(x.high.netCents,-3451)
 assert.equal(x.breakEvenBps,null)
 assert.equal(x.conservativeCentsPerHour,-1726)
})
test('partner and low-take scenarios need their own odds and charge all excess inventory',()=>{
 const small={...line,release:10,reference:{...line.reference,release:10},
  import:{...line.import,release:10}}
 const partner={...plan,path:'partner',route:'import',release:10,availableCents:50000}
 const option={line:small,route:'import',plan:partner}
 const x=rank([option,{...option,plan:{...partner,paidRelease:{...plan.paidRelease,
  path:'partner',route:'import',release:10}}}])
 assert.equal(x.unranked[0].status,'unknown odds')
 assert.equal(x.modeled[0].excessEach,2260)
 assert.equal(x.modeled[0].cashAtRiskCents,24100)
 assert.equal(x.modeled[0].breakEvenBps,null)
 assert.ok(x.modeled[0].conservativeCentsPerHour<0)
})
