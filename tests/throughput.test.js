import test from 'node:test'
import assert from 'node:assert/strict'
import {throughput} from '../scripts/throughput.mjs'
const base={day:'2026-12-01',event:'one',evidence:'receipt',version:1,verified:true}
const offer={...base,type:'offer',sequence:1,status:'lost',timely:true,
 lines:[{line:'A',basis:'base',extendedCents:500},{line:'B',basis:'evaluated',extendedCents:1000},
 {line:'option',basis:'option',extendedCents:900},{line:'ALT',basis:'alternative',extendedCents:700}]}
const calc=(...rows)=>throughput('2026-12-20',rows).month
test('verified offers retain lost bids, separate estimates, replace earlier offers and exclude optional scope',()=>{
 const res=calc(offer,offer,{...offer,evidence:'new',sequence:2,status:'received'})
 assert.equal(res.offeredCents,1500)
 assert.equal(res.estimatedCents,1000)
 assert.equal(res.submitted,1)
 assert.equal(res.salesCents,0)
 assert.equal(res.grossProfitCents,null)
 for(const status of ['withdrawn','invalid','canceled','draft'])assert.equal(calc(offer,{...offer,version:2,status}).submitted,0)
 for(const patch of [{verified:false},{timely:false},{lines:[offer.lines[0],offer.lines[0]]}])assert.equal(calc({...offer,...patch}).submitted,0)
 assert.equal(calc({...offer,lines:[{basis:'rateOnly',line:'A'}]}).unpriced,1)
 assert.throws(()=>calc(offer,{...offer,evidence:'other'}))
})
test('verified actuals remain separate and missing cost propagates',()=>{
 const sale={...base,type:'sale',cents:400,evidence:'invoice'}
 const rows=['award','order','bidCost'].map(type=>({...base,type,evidence:type,cents:550}))
 const r=calc(offer,...rows,{...sale,directCostCents:200},{...base,evidence:'time',type:'effort',minutes:20})
 assert.equal(r.grossProfitCents,200)
 assert.equal(r.salesCents,400)
 assert.equal(r.awardCents,550)
 assert.equal(r.orderCents,550)
 assert.equal(r.bidCostCents,550)
 assert.equal(r.recordedMinutesPerSubmission,20)
 assert.equal(calc(sale).grossProfitCents,null)
 assert.throws(()=>calc(sale,{...sale,type:'order'}))
})
test('trailing twelve months and calendar month have separate boundaries',()=>{
 const r=throughput('2026-12-20',[{...offer,day:'2025-12-21'}])
 assert.equal(r.month.submitted,0)
 assert.equal(r.rolling.submitted,1)
 assert.equal(throughput('2026-12-20',[{...offer,day:'2025-12-20'}]).rolling.submitted,0)
 assert.equal(throughput('2024-02-29',[]).rollingStart,'2023-03-01')
})
