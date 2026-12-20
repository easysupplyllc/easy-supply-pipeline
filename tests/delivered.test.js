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
