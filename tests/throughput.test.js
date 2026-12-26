import test from 'node:test'
import assert from 'node:assert/strict'
import {throughput,fulfillmentDigest,reconcileFulfillment} from '../scripts/throughput.mjs'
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

test('a superseding correction never hides conflicting evidence in an earlier version',()=>{
 const old={...base,type:'sale',cents:400},changed={...old,cents:500},newer={...old,version:2}
 for(const rows of [[old,changed,newer],[newer,old,changed],[old,newer,changed]])assert.throws(()=>calc(...rows))
 assert.equal(calc(newer,old,{cents:400,...base,type:'sale'}).salesCents,400)
})

function actuals(){
 const meta={...base,path:'partner',basis:'base',revision:'r1'}
 const order={...meta,type:'order',evidence:'order',unit:'CS',quantity:12,unitCents:500,cents:6000}
 const item={...meta,order:'order'}
 const first={...item,evidence:'invoice',day:'2026-12-10',type:'sale',quantity:6,unit:'CS',
  recognized:true,cents:3000,directCostCents:2000}
 const rows=[order,first,{...first,evidence:'second',quantity:2,cents:1000,directCostCents:500,day:'2026-12-15'},
  {...item,evidence:'fees',type:'bidCost',cents:250},{...item,evidence:'time',type:'effort',minutes:70}]
 const cash=(evidence,day,appliedTo,kind,cents)=>({evidence,day:'2026-12-'+day,appliedTo,kind,cents,verified:true})
 return {event:'one',path:'partner',revision:'r1',asOf:'2026-12-20',currency:'USD',verified:true,complete:true,rows,
  cash:[cash('c1','10','invoice','receipt',2000),cash('c2','15','invoice','receipt',750),
   cash('c3','10','invoice','payment',1800),cash('c4','01','fees','payment',250),cash('c5','15','second','payment',500)]}
}
const checkActual=(r,rows=r.rows,pin=fulfillmentDigest(r))=>reconcileFulfillment('2026-12-20',rows,r,pin)
test('base fulfillment separates recognized sales, applied cash, partial orders and human time',()=>{
 const r=actuals(),entries=[offer,...r.rows,{...base,type:'award',evidence:'won',cents:99999},
  {...r.rows[1],version:2,day:'2026-12-21',void:true}]
 const result=checkActual(r,entries)
 assert.deepEqual(result,{status:'reconciled',path:'partner',units:8,remainingUnits:4,salesCents:4000,
  directCostCents:2500,bidCostCents:250,grossProfitCents:1500,afterBidCostCents:1250,minutes:70,grossCentsPerHour:1285,
  receivedCents:2750,paidCents:2550,receivableCents:1250,unpaidCostCents:200,peakCashNeededCents:2050,
  closingCashChangeCents:200})
 for(const k of ['grossProfitCents','salesCents','minutes','bidCostCents'])assert.equal(calc(...entries)[k],result[k])
 assert.deepEqual(checkActual({...r,cash:r.cash.toReversed(),rows:r.rows.toReversed()},entries.toReversed()),result)
 r.rows[2].directCostCents=2001
 assert.equal(checkActual(r).grossCentsPerHour,-1)
 r.cash=[]
 assert.equal(checkActual(r).unpaidCostCents,4251)
 assert.equal(checkActual(r).receivableCents,4000)
})
test('stale pins, duplicate proof, extra activity and invalid cash applications withhold all metrics',()=>{
 const hold={status:'verify fulfillment evidence'}
 const r=actuals()
 for(const delta of [{void:true},{verified:false},{minutes:99}]){
  const revised={...r.rows[4],...delta,version:2}
  assert.deepEqual(checkActual(r,[revised,...r.rows]),hold)
 }
 assert.deepEqual(checkActual(r,[...r.rows,{...r.rows[4],evidence:'extra'}]),hold)
 assert.deepEqual(checkActual({...r,cash:r.cash.slice(1)},r.rows,fulfillmentDigest(r)),hold)
 for(const edit of [x=>x.complete=false,x=>x.currency='CAD',x=>x.rows[1].basis='option',x=>x.rows[1].recognized=false,
  x=>x.rows[1].path='direct',x=>x.rows[1].unit='EA',x=>x.rows[1].cents++,x=>x.rows[1].revision='r0',
  x=>x.rows[0].quantity=7,x=>Object.assign(x.rows[0],{quantity:7,cents:3500}),x=>x.rows[1].verified=1,
  x=>x.rows[1].directCostCents=null,x=>x.rows[1].void=true,x=>x.rows[1].order='alias',x=>x.rows[4].minutes=0,
  x=>x.cash[0].appliedTo='second',x=>x.cash[0].day='2026-12-09',x=>x.cash[0].day='2026-12-22',
  x=>x.cash[1].cents=1001,x=>x.cash[2].cents=2001,x=>x.cash[2].verified=false,x=>x.cash[2].evidence='invoice',
  x=>x.cash[0].evidence='c2',x=>x.cash[1].kind='promise',x=>x.rows[1].directCostCents=Number.MAX_SAFE_INTEGER]){
  const bad=actuals()
  edit(bad)
  assert.deepEqual(checkActual(bad),hold)
 }
})
