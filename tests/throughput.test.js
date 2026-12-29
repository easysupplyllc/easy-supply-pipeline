import test from 'node:test'
import assert from 'node:assert/strict'
import {throughput,fulfillmentDigest,reconcileFulfillment,ordersDigest,costsDigest,reconcileBaseOrders} from '../scripts/throughput.mjs'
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

function batch(){
 const review=actuals(),[order,sale]=review.rows
 review.rows.push({...order,evidence:'reorder',unit:'EA',quantity:10,unitCents:200,cents:2000},
  {...sale,evidence:'third',order:'reorder',quantity:8,unit:'EA',cents:1600,directCostCents:900})
 const {rows,cash,...header}=review
 const costs={...header,proofs:rows.filter(r=>r.type==='sale'||r.type==='bidCost').map(r=>({
  evidence:'cost-'+r.evidence,verified:true,order:r.order,orderVersion:1,appliedTo:r.evidence,
  version:r.version,cents:r.directCostCents??r.cents}))}
 const apply=(appliedTo,cents)=>({order:appliedTo==='third'?'reorder':'order',orderVersion:1,version:1,appliedTo,cents})
 review.cash=cash.map(({appliedTo,...row})=>({...row,version:1,applications:[apply(appliedTo,row.cents)]}))
 review.cash.push({...review.cash[0],version:2,cents:3300,applications:[apply('third',1300),apply('invoice',2000)]},
  {...review.cash[2],evidence:'c6',cents:1000,applications:[apply('third',800),apply('invoice',200)]})
 return {review,costs}
}
const reconcile=({review,costs},entries=review.rows,pin=ordersDigest(review),proof=costsDigest(costs))=>
 reconcileBaseOrders(review.asOf,entries,review,pin,costs,proof)
test('one bank movement across two orders and one shared effort count once through cash corrections',()=>{
 const b=batch(),{review:r}=b
 const expected={status:'reconciled',path:'partner',orderCount:2,salesCents:5600,directCostCents:3400,
  bidCostCents:250,grossProfitCents:2200,afterBidCostCents:1950,minutes:70,grossCentsPerHour:1885,
  receivedCents:4050,paidCents:3550,receivableCents:1550,unpaidCostCents:100,peakCashNeededCents:3050,
  closingCashChangeCents:500}
 assert.deepEqual(reconcile(b),expected)
 r.cash.push(structuredClone(r.cash[5]))
 r.cash.reverse()
 r.rows.reverse()
 const entries=[...r.rows,r.rows.find(row=>row.type==='effort'),offer]
 assert.deepEqual(reconcile(b,entries),expected)
 for(const k of ['grossProfitCents','salesCents','minutes','bidCostCents'])assert.equal(calc(...entries)[k],expected[k])
 assert.deepEqual(checkActual(r),{status:'verify fulfillment evidence'})
})
test('updated sale requires renewed proof and explicit reapplication of both partial cash movements',()=>{
 const b=batch(),{review:r,costs:c}=b
 const prior=structuredClone(r.rows[6])
 r.rows[6].version=2
 r.rows[6].directCostCents=910
 const entries=[...r.rows,prior]
 const hold={status:'verify fulfillment evidence'}
 assert.deepEqual(reconcile(b,entries),hold)
 const old=costsDigest(c)
 Object.assign(c.proofs[3],{version:2,cents:910})
 assert.deepEqual(reconcile(b,entries),hold)
 for(const i of [5,6]){
  assert.deepEqual(reconcile(b,entries),hold)
  r.cash[i].applications[0].version=2
 }
 assert.deepEqual(reconcile(b,entries,ordersDigest(r),old),hold)
 assert.equal(reconcile(b,entries).grossProfitCents,2190)
 assert.equal(reconcile(b,entries.toReversed()).unpaidCostCents,110)
})
test('no partial metrics from unsupported allocations, proof reuse or contradictory prior cash records',()=>{
 const hold={status:'verify fulfillment evidence'}
 const b=batch()
 assert.deepEqual(reconcile(b,b.review.rows,fulfillmentDigest(b.review)),hold)
 for(const edit of [
  (r,c)=>c.proofs.pop(),(r,c)=>c.proofs.push(c.proofs[0]),(r,c)=>c.proofs[0].cents++,
  (r,c)=>c.proofs[1].order='reorder',(r,c)=>c.proofs[1].orderVersion++,(r,c)=>c.proofs[1].verified=1,
  (r,c)=>c.proofs[0].evidence='c1',(r,c)=>c.proofs[1].evidence=c.proofs[0].evidence,
  (r,c)=>c.proofs[2].evidence='time',(r,c)=>c.asOf='2026-12-19',(r,c)=>c.revision='r2',
  r=>r.cash[6].cents--,r=>r.cash[5].applications.reverse()[0].order='reorder',
  r=>r.cash[6].applications[0].orderVersion++,r=>r.cash[5].kind='payment',
  r=>r.cash[5].applications[0].appliedTo='invoice',r=>r.cash[5].applications[0].appliedTo='fees',
  r=>r.cash[6].applications[1].appliedTo='second',r=>r.cash[5].day='2026-12-09',
  r=>r.rows.push(r.rows[4]),r=>r.rows[5].unit='CS',r=>r.rows[5].basis='option',
  r=>r.cash.push({...r.cash[0],day:'2026-12-12'}),r=>r.cash[0].applications[0].cents--]){
  const x=batch()
  edit(x.review,x.costs)
  assert.deepEqual(reconcile(x),hold,edit.toString())
  x.review.cash.reverse()
  assert.deepEqual(reconcile(x),hold,edit.toString())
 }
})

import {adjustmentsDigest,reconcileAdjustedOrders} from '../scripts/throughput.mjs'
function adjustedBatch(){
 const b=batch(),{review,costs}=b
 const common={verified:true,day:'2026-12-10'}
 const link={...common,saleVersion:1,orderVersion:1}
 const adjustments={asOf:review.asOf,verified:true,complete:true,ordersHash:ordersDigest(review),costsHash:costsDigest(costs),
  credits:[{...link,evidence:'memo',sale:'invoice',order:'order',quantity:2,cents:1000,kind:'return'},
   {...link,evidence:'discount',sale:'third',order:'reorder',quantity:0,cents:100,kind:'price credit'}],
  refunds:[{...common,evidence:'refund',credit:'memo',receipt:'c1',receiptVersion:2,cents:500}]}
 return {...b,adjustments}
}
function adjust({review,costs,adjustments},entries=review.rows,pin=adjustmentsDigest(adjustments)){
 return reconcileAdjustedOrders(review.asOf,entries,review,ordersDigest(review),costs,costsDigest(costs),adjustments,pin)
}
test('partial returns reduce recognized sales once and refunds move cash without offsetting other orders',()=>{
 const b=adjustedBatch()
 const expected={...reconcile(b),invoicedCents:5600,creditedCents:1100,salesCents:4500,
  grossProfitCents:1100,afterBidCostCents:850,grossCentsPerHour:942,refundedCents:500,
  netReceivedCents:3550,receivableCents:1200,refundDueCents:250,peakCashNeededCents:3550,closingCashChangeCents:0}
 assert.deepEqual(adjust(b),expected)
 assert.deepEqual(adjust(b,b.review.rows.toReversed()),expected)
 const a=b.adjustments
 a.credits.reverse()
 a.refunds[0].day='2026-12-16'
 assert.deepEqual(adjust(b),{...expected,peakCashNeededCents:3050})
 a.refunds=[]
 assert.deepEqual(adjust(b),{...expected,peakCashNeededCents:3050,refundedCents:0,netReceivedCents:4050,
  closingCashChangeCents:500,refundDueCents:750})
 a.credits[1].quantity=6
 a.credits[1].cents=3000
 assert.equal(adjust(b).grossCentsPerHour,-772)
})
test('credits and repayments must match the current sale, evidence, per-invoice receipt allocation and cost review',()=>{
 const hold={status:'verify fulfillment evidence'}
 for(const edit of [
  (c,r,a)=>a.credits.push({...c,evidence:'copy',quantity:5,cents:2500}),
  (c,r,a)=>a.credits.push({...c,evidence:'copy',kind:'price credit',quantity:0,cents:2001}),
  (c,r,a)=>a.refunds.push({...r,evidence:'copy',cents:501}),
  (c,r,a)=>a.refunds.push({...r}), (c,r,a)=>a.credits[1].quantity=1,
  (c,r,a)=>a.complete=1,(c,r,a)=>a.costsHash=a.ordersHash,(c,r,a)=>a.asOf='2026-12-21',
  c=>c.cents--,c=>c.saleVersion++,c=>c.order='reorder',c=>c.orderVersion++,c=>c.kind='void',
  c=>c.day='2026-12-09',c=>c.evidence='c1',c=>c.evidence='cost-third',c=>c.verified=1,
  (c,r)=>r.day='2026-12-21',(c,r)=>r.day='2026-12-09',(c,r)=>r.evidence=c.evidence,
  (c,r)=>r.receiptVersion--,(c,r)=>r.credit='missing',(c,r)=>r.verified=false,
  (c,r)=>{r.receipt='c3';r.receiptVersion=1},
  (c,r)=>{r.receipt='c2';r.receiptVersion=1},
  (c,r)=>{r.receipt='c2';r.receiptVersion=1;r.day='2026-12-16';r.cents=751}
 ]){
  const b=adjustedBatch(),a=b.adjustments
  edit(a.credits[0],a.refunds[0],a)
  assert.deepEqual(adjust(b),hold,edit.toString())
 }
 const b=adjustedBatch(),{review,costs,adjustments:a}=b
 const prior=structuredClone(review.rows[6]),original=adjustmentsDigest(a)
 review.rows[6].version=2
 review.rows[6].directCostCents+=100
 review.rows[4].minutes+=10
 const entries=[prior,...review.rows]
 for(const i of [5,6])review.cash[i].applications[0].version=2
 a.ordersHash=ordersDigest(review)
 a.credits[1].saleVersion=2
 assert.deepEqual(adjust(b,entries),hold)
 Object.assign(costs.proofs[3],{version:2,cents:1000})
 assert.deepEqual(adjust(b,entries),hold)
 a.costsHash=costsDigest(costs)
 assert.deepEqual(adjust(b,entries,original),hold)
 assert.equal(adjust(b,entries).grossCentsPerHour,750)
})

import {returnCostsDigest,reconcileReturnCosts} from '../scripts/throughput.mjs'
function returnBatch(){
 const b=adjustedBatch()
 const common={verified:true,day:'2026-12-10'}
 const link={...common,credit:'memo',proof:'cost-invoice',saleVersion:1,orderVersion:1}
 const costs={verified:true,complete:true,asOf:b.review.asOf,adjustmentsHash:adjustmentsDigest(b.adjustments),
  entries:[{...link,evidence:'supplier',kind:'supplier credit',cents:650},
   {...link,evidence:'freight',kind:'handling',cents:200},
   {...link,evidence:'allowance',kind:'supplier credit',credit:'discount',proof:'cost-third',cents:75}],
  settlements:[{...common,evidence:'collection',entry:'supplier',payment:'c3',paymentVersion:1,cents:400},
   {...common,evidence:'paid',entry:'freight',cents:150}]}
 return {...b,returns:costs}
}
function recover({review:r,costs:c,adjustments:a,returns:x},pin=returnCostsDigest(x)){
 return reconcileReturnCosts(r.asOf,r.rows,r,ordersDigest(r),c,costsDigest(c),a,adjustmentsDigest(a),x,pin)
}
test('supplier allowances change margin only once and leave outstanding cash separate by cost and order',()=>{
 const b=returnBatch(),x=b.returns
 const expected={...adjust(b),originalDirectCostCents:3400,supplierCreditCents:725,handlingCents:200,
  supplierReceivedCents:400,handlingPaidCents:150,supplierReceivableCents:250,
  directCostCents:2875,grossProfitCents:1625,afterBidCostCents:1375,grossCentsPerHour:1392,
  unpaidCostCents:75,peakCashNeededCents:3700,closingCashChangeCents:250}
 assert.deepEqual(recover(b),expected)
 x.entries.reverse()
 x.settlements.reverse()
 assert.deepEqual(recover(b),expected)
 x.settlements[0].day='2026-12-16'
 assert.deepEqual(recover(b),{...expected,peakCashNeededCents:3550})
 x.settlements=[]
 assert.deepEqual(recover(b),{...expected,supplierReceivedCents:0,handlingPaidCents:0,
  supplierReceivableCents:650,unpaidCostCents:225,peakCashNeededCents:3550,closingCashChangeCents:0})
 x.entries=x.entries.filter(e=>e.kind==='handling')
 x.entries[0].cents=1301
 assert.equal(recover(b).grossCentsPerHour,-173)
 assert.equal(recover(b).minutes,70)
})
test('return costs never borrow cash, credits, evidence or stale versions from a different invoice',()=>{
 const hold={status:'verify fulfillment evidence'}
 for(const edit of [
  (x,e)=>e.proof='cost-fees',(x,e)=>e.credit='discount',(x,e)=>e.saleVersion++,(x,e)=>e.orderVersion++,
  (x,e)=>e.kind='inventory',(x,e)=>e.verified=1,(x,e)=>e.cents=2001,(x,e)=>e.day='2026-12-09',
  (x,e)=>e.evidence='cost-third',(x,e)=>e.evidence='memo',x=>x.entries[1].credit='discount',
  x=>x.entries[2].kind='handling',x=>x.entries[1].quantity=2,x=>x.complete=false,
  x=>x.asOf='2026-12-21',x=>x.adjustmentsHash='x',x=>x.entries=[],
  (x,e)=>x.entries.push({...e,evidence:'again',cents:1351}),
  (x,e,s)=>s.paymentVersion++,(x,e,s)=>s.payment='c2',(x,e,s)=>s.payment='c5',
  (x,e,s)=>s.payment='c6',(x,e,s)=>s.day='2026-12-09',(x,e,s)=>s.day='2026-12-21',
  (x,e,s)=>s.evidence='refund',(x,e,s)=>s.evidence='c1',(x,e,s)=>s.entry='freight',
  (x,e,s)=>s.cents=651,x=>x.settlements[1].cents=201,
  (x,e,s)=>x.settlements.push({...s,evidence:'repeat',cents:251}),
  (x,e,s)=>{s.payment='c6';s.cents=125;x.settlements.push({...s,evidence:'duplicate'})}
 ]){
  const b=returnBatch(),x=b.returns
  edit(x,x.entries[0],x.settlements[0])
  assert.deepEqual(recover(b),hold,edit.toString())
 }
 const b=returnBatch(),x=b.returns,a=b.adjustments,old=returnCostsDigest(x)
 b.review.rows[1].version=2
 b.review.rows[1].directCostCents+=100
 b.costs.proofs[0].version=2
 b.costs.proofs[0].cents+=100
 for(const r of b.review.cash)for(const v of r.applications)if(v.appliedTo==='invoice')v.version=2
 a.ordersHash=ordersDigest(b.review)
 a.costsHash=costsDigest(b.costs)
 a.credits[0].saleVersion=2
 assert.equal(adjust(b).grossProfitCents,1000)
 assert.deepEqual(recover(b),hold)
 x.adjustmentsHash=adjustmentsDigest(a)
 assert.deepEqual(recover(b),hold)
 x.entries[0].saleVersion=x.entries[1].saleVersion=2
 assert.deepEqual(recover(b,old),hold)
 assert.equal(recover(b).grossProfitCents,1525)
 a.credits[1].cents++
 assert.deepEqual(recover(b),hold)
})

import {supplierSettlementsDigest,reconcileSupplierSettlements} from '../scripts/throughput.mjs'
function deposits(){
 const b=returnBatch()
 const allocation=(entry,payment,sale,order,credit,cents)=>({entry,payment,paymentVersion:1,
  sale,saleVersion:1,order,orderVersion:1,credit,proof:'cost-'+sale,cents})
 const allocations=[allocation('supplier','c6','invoice','order','memo',200),
  allocation('allowance','c6','third','reorder','discount',75),
  allocation('supplier','c3','invoice','order','memo',50)]
 const row={evidence:'deposit',version:2,day:'2026-12-11',verified:true,
  returnsHash:returnCostsDigest(b.returns),cents:325,allocations}
 const earlier={...row,version:1,day:'2026-12-10',cents:200,allocations:[{...allocations[0]}]}
 return {...b,bank:{asOf:b.review.asOf,verified:true,complete:true,receipts:[row,earlier]}}
}
function settle({review:r,costs:c,adjustments:a,returns:x,bank},pin=supplierSettlementsDigest(bank)){
 return reconcileSupplierSettlements(r.asOf,r.rows,r,ordersDigest(r),c,costsDigest(c),a,adjustmentsDigest(a),
  x,returnCostsDigest(x),bank,pin)
}
test('split supplier deposits reconcile current applications once without pooling the two orders',()=>{
 const b=deposits(),{bank}=b
 const expected={...recover(b),supplierReceivedCents:725,supplierReceivableCents:0,
  unpaidCostCents:150,closingCashChangeCents:575}
 assert.deepEqual(settle(b),expected)
 bank.receipts.reverse()
 bank.receipts.push(structuredClone(bank.receipts[1]))
 assert.deepEqual(settle(b),expected)
 bank.receipts=bank.receipts.slice(0,1)
 assert.deepEqual(settle(b),{...expected,supplierReceivedCents:600,supplierReceivableCents:50,
  unpaidCostCents:75,closingCashChangeCents:450})
 assert.equal(recover(b).supplierReceivedCents,400)
})
test('each supplier bank proof, credit and payment allocation has one shared capacity across deposit versions',()=>{
 const hold={status:'verify fulfillment evidence'}
 for(const edit of [
  (r,a)=>a.credit='discount',(r,a)=>a.proof='cost-third',(r,a)=>a.entry='freight',
  (r,a)=>a.sale='third',(r,a)=>a.order='reorder',(r,a)=>a.saleVersion++,(r,a)=>a.orderVersion++,
  (r,a)=>a.paymentVersion++,(r,a)=>a.payment='c1',(r,a)=>a.payment='c5',
  (r,a)=>a.cents=0,(r,a)=>{a.cents++;r.allocations[2].cents--},
  (r,a)=>{a.cents--;r.allocations[1].cents++},
  (r,a)=>{a.cents-=50;r.allocations[2]={...a,cents:100}},
  r=>r.cents++,r=>r.day='2026-12-09',r=>r.day='2026-12-21',r=>r.verified=1,
  r=>r.version=1,r=>r.version=-1,r=>r.evidence='refund',r=>r.evidence='c6',
  r=>r.evidence='collection',r=>r.evidence='allowance',r=>r.kind='buyer',
  (r,a,b)=>b.bank.complete=false,(r,a,b)=>b.bank.asOf='2026-12-19',
  (r,a,b)=>b.bank.receipts.push({...r,evidence:'second deposit',cents:1,allocations:[{...a,cents:1}]}),
  (r,a,b)=>b.bank.receipts[1].cents++,(r,a,b)=>b.bank.receipts=[]
 ]){
  const b=deposits(),r=b.bank.receipts[0]
  edit(r,r.allocations[0],b)
  assert.deepEqual(settle(b),hold,String(edit))
 }
})
test('payment corrections require fresh supplier evidence even when net costs and line totals agree',()=>{
 const b=deposits(),r=b.bank.receipts[0],old=supplierSettlementsDigest(b.bank)
 const expected=settle(b),hold={status:'verify fulfillment evidence'}
 const correction=structuredClone(b.review.cash.at(-1))
 correction.version++
 correction.day='2026-12-12'
 b.review.cash.push(correction)
 b.adjustments.ordersHash=ordersDigest(b.review)
 b.returns.adjustmentsHash=adjustmentsDigest(b.adjustments)
 assert.deepEqual(settle(b),hold)
 r.returnsHash=returnCostsDigest(b.returns)
 assert.deepEqual(settle(b),hold)
 for(const row of r.allocations)if(row.payment==='c6')row.paymentVersion++
 assert.deepEqual(settle(b),hold)
 r.day='2026-12-12'
 assert.deepEqual(settle(b,old),hold)
 assert.deepEqual(settle(b),{...expected,peakCashNeededCents:2700})
})
test('a later bank correction cannot wash out a disputed older distribution or a changed return',()=>{
 const b=deposits(),hold={status:'verify fulfillment evidence'}
 const expected=settle(b)
 const conflict=structuredClone(b.bank.receipts[1])
 conflict.day='2026-12-11'
 b.bank.receipts.unshift(conflict)
 assert.deepEqual(settle(b),hold)
 b.bank.receipts.reverse()
 assert.deepEqual(settle(b),hold)
 b.bank.receipts.pop()
 const current=b.bank.receipts[1]
 b.returns.entries[0].day='2026-12-12'
 b.returns.settlements[0].day='2026-12-12'
 assert.equal(recover(b).status,'reconciled')
 current.returnsHash=returnCostsDigest(b.returns)
 assert.deepEqual(settle(b),hold)
 current.day='2026-12-12'
 assert.deepEqual(settle(b),expected)
 b.returns.entries[0].cents--
 current.returnsHash=returnCostsDigest(b.returns)
 assert.deepEqual(settle(b),hold)
})

import {reversalsDigest,reconcileSupplierReversals} from '../scripts/throughput.mjs'

function reversedBatch(){
 const b=deposits()
 const debit={verified:true,day:'2026-12-12',deposit:'deposit',depositVersion:2,
  evidence:'bank debit',entry:'supplier',payment:'c6',cents:125}
 b.reversals={asOf:b.review.asOf,complete:true,verified:true,bankHash:supplierSettlementsDigest(b.bank),debits:[debit]}
 return b
}
function reverseBank({review:r,costs:c,adjustments:a,returns:x,bank,reversals:v},pin=reversalsDigest(v)){
 return reconcileSupplierReversals(r.asOf,r.rows,r,ordersDigest(r),c,costsDigest(c),a,adjustmentsDigest(a),
  x,returnCostsDigest(x),bank,supplierSettlementsDigest(bank),v,pin)
}
test('a supplier bank reversal reopens only its own balance and keeps gross receipts, profit and effort',()=>{
 const b=reversedBatch(),expected={...settle(b),supplierReversedCents:125,netSupplierReceivedCents:600,
  supplierReceivableCents:125,closingCashChangeCents:450}
 const original=structuredClone(b)
 assert.deepEqual(reverseBank(b),expected)
 assert.deepEqual(b,original)
 const [d]=b.reversals.debits
 b.reversals.debits.push({...d,evidence:'second debit',entry:'allowance',cents:55})
 const split={...expected,supplierReversedCents:180,netSupplierReceivedCents:545,
  closingCashChangeCents:395,unpaidCostCents:95}
 assert.deepEqual(reverseBank(b),split)
 b.reversals.debits.reverse()
 assert.deepEqual(reverseBank(b),split)
 // Same-day funding still requires debits before the receipt.
 b.bank.receipts[0].day=d.day='2026-12-10'
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b),{...split,peakCashNeededCents:3825})
})
test('a corrected return and a separately corrected allowance each require a new bank and reversal review',()=>{
 const b=reversedBatch(),hold={status:'verify fulfillment evidence'}
 const original=reverseBank(b)
 for(const [i,amount] of [[0,25],[2,10]]){
  const old=reversalsDigest(b.reversals)
  b.returns.entries[i].cents+=amount
  assert.deepEqual(reverseBank(b),hold)
  const previous=b.bank.receipts[0],next=structuredClone(previous)
  next.version++
  next.returnsHash=returnCostsDigest(b.returns)
  b.bank.receipts.unshift(next)
  assert.deepEqual(reverseBank(b),hold)
  b.reversals.bankHash=supplierSettlementsDigest(b.bank)
  assert.deepEqual(reverseBank(b),hold)
  b.reversals.debits[0].depositVersion=next.version
  assert.deepEqual(reverseBank(b,old),hold)
  const result=reverseBank(b)
  assert.equal(result.grossProfitCents,original.grossProfitCents+(i?35:25))
  assert.equal(result.supplierReceivableCents,150)
  assert.equal(result.unpaidCostCents,i?140:150)
  assert.equal(result.netSupplierReceivedCents,600)
  assert.equal(result.closingCashChangeCents,original.closingCashChangeCents)
 }
})
test('unverified or pooled supplier debits cannot net against deposits or restore gross settlement capacity',()=>{
 const hold={status:'verify fulfillment evidence'}
 for(const edit of [
  d=>d.evidence='deposit',d=>d.evidence='collection',d=>d.evidence='c6',d=>d.evidence='refund',
  d=>d.depositVersion--,d=>d.entry='freight',d=>d.payment='c3',d=>d.cents=201,d=>d.cents=-1,
  d=>d.verified=false,d=>d.deposit='collection',d=>d.day='2026-12-10',d=>d.day='2026-12-21',
  d=>d.sale='third',(d,v)=>v.bankHash='x',(d,v)=>v.complete=1,(d,v)=>v.asOf='2026-12-19',
  (d,v)=>v.debits.push({...d,evidence:'duplicate',cents:76}),(d,v)=>v.debits.push({...d,cents:1}),
  (d,v,b)=>{
   const r=b.bank.receipts[0]
   b.bank.receipts.push({...r,evidence:'extra',day:'2026-12-13',cents:1,allocations:[{...r.allocations[0],cents:1}]})
   v.bankHash=supplierSettlementsDigest(b.bank)
  }
 ]){
  const b=reversedBatch()
  edit(b.reversals.debits[0],b.reversals,b)
  assert.deepEqual(reverseBank(b),hold,edit.toString())
 }
})

function splitReversal(){
 const b=reversedBatch()
 const {entry,payment,...common}=b.reversals.debits[0]
 b.reversals.debits=[{...common,cents:230,allocations:[
  {entry,payment,cents:125},{entry:'allowance',payment,cents:55},{entry,payment:'c3',cents:50}]}]
 return b
}

test('one supplier debit can reverse several distinct allocations without pooling either invoice',()=>{
 const b=splitReversal(),[d]=b.reversals.debits
 const expected={...settle(b),supplierReversedCents:230,netSupplierReceivedCents:495,
  supplierReceivableCents:175,unpaidCostCents:95,closingCashChangeCents:345}
 const original=structuredClone(b)
 assert.deepEqual(reverseBank(b),expected)
 assert.deepEqual(b,original)
 d.allocations.reverse()
 assert.deepEqual(reverseBank(b),expected)
 const single={...reversedBatch().reversals.debits[0],evidence:'separate bank debit',cents:75}
 b.reversals.debits.push(single)
 const full={...expected,supplierReversedCents:305,netSupplierReceivedCents:420,
  supplierReceivableCents:250,closingCashChangeCents:270}
 assert.deepEqual(reverseBank(b),full)
 b.reversals.debits.reverse()
 assert.deepEqual(reverseBank(b),full)
 b.bank.receipts[0].day=d.day='2026-12-10'
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 // Day 10 combines 3,550 paid, 150 handling and the 230 debit.
 // The independent 75 debit belongs to day 12.
 assert.deepEqual(reverseBank(b),{...full,peakCashNeededCents:3550+150+230})
 single.cents++
 for(let i=0;i<2;i++){
  b.reversals.debits.reverse()
  assert.deepEqual(reverseBank(b),{status:'verify fulfillment evidence'})
 }
})

test('split debits require complete, distinct, current allocations on just one deposit',()=>{
 const hold={status:'verify fulfillment evidence'}
 for(const edit of [
  d=>d.cents--,d=>d.depositVersion--,d=>d.entry='supplier',d=>d.payment='c6',
  d=>d.evidence='deposit',d=>d.evidence='refund',d=>d.day='2026-12-10',d=>d.verified=false,
  d=>d.allocations=[],d=>d.allocations=null,d=>d.allocations=Array(33).fill(d.allocations[0]),
  (d,a)=>{d.allocations=[a];d.cents=a.cents},(d,a)=>a.depositVersion=2,(d,a)=>a.payment='c1',
  (d,a)=>{d.allocations[2]={...a,cents:50}},(d,a)=>{a.cents--;d.allocations[2].cents++},
  (d,a)=>{a.cents=0;d.cents-=125},(d,a)=>{a.cents=125.5;d.allocations[2].cents=49.5},
  (d,a,b)=>b.reversals.debits.push({...d,cents:2,allocations:[{...a,cents:1},{...d.allocations[1],cents:1}]}),
  (d,a,b)=>b.reversals.debits.push({...d,evidence:'other debit',cents:96,
   allocations:[{...a,cents:75},{...d.allocations[1],cents:21}]})
 ]){
  const b=splitReversal(),[d]=b.reversals.debits
  edit(d,d.allocations[0],b)
  assert.deepEqual(reverseBank(b),hold,String(edit))
 }
 const b=splitReversal(),[d]=b.reversals.debits,old=reversalsDigest(b.reversals)
 const r=structuredClone(b.bank.receipts[0])
 r.version++
 r.allocations[0].cents-=100
 r.cents-=100
 b.bank.receipts.push(r)
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b),hold)
 d.depositVersion++
 assert.deepEqual(reverseBank(b),hold)
 d.allocations[0].cents-=25
 d.cents-=25
 assert.deepEqual(reverseBank(b,old),hold)
 assert.equal(reverseBank(b).supplierReversedCents,205)
})

function correctedDebits(){
 const b=reversedBatch()
 const [r]=b.bank.receipts
 const next=structuredClone(r)
 next.evidence='later deposit'
 next.day='2026-12-14'
 for(const [receipt,a,c] of [[r,120,30],[next,80,45]]){
  receipt.cents=a+c
  receipt.allocations.splice(2)
  receipt.allocations[0].cents=a
  receipt.allocations[1].cents=c
 }
 next.cents+=50
 next.allocations.push(deposits().bank.receipts[0].allocations[2])
 b.bank.receipts.push(next)
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 const [first]=b.reversals.debits
 first.version=1
 first.cents=120
 const {entry,payment,...base}=first
 const second={...first,evidence:'second debit',deposit:next.evidence,cents:80,day:'2026-12-15'}
 b.reversals.debits.push(second,{...base,version:2,day:'2026-12-13',cents:85,
  allocations:[{entry,payment,cents:55},{entry:'allowance',payment,cents:30}]},
  {...second,version:2,day:'2026-12-16',cents:25})
 return b
}

test('only explicit corrections replace debits, preserving each deposit and its cash date',()=>{
 const b=correctedDebits(),original=structuredClone(b)
 const expected={...settle(b),supplierReversedCents:110,netSupplierReceivedCents:615,
  supplierReceivableCents:80,unpaidCostCents:120,closingCashChangeCents:465}
 assert.deepEqual(reverseBank(b),expected)
 assert.deepEqual(b,original)
 const pin=reversalsDigest(b.reversals)
 const [first,,split]=b.reversals.debits
 b.reversals.debits.reverse()
 b.bank.receipts.reverse()
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b),expected)
 b.bank.receipts.at(-1).day=first.day=split.day='2026-12-10'
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b),{...expected,peakCashNeededCents:3785})
 assert.deepEqual(reverseBank(b,pin),{status:'verify fulfillment evidence'})
})

test('corrections cannot hide conflicting evidence or spend a sibling deposit balance',()=>{
 for(const edit of [
  a=>delete a.version,(a,b,c)=>delete c.version,a=>a.version=-1,a=>a.version=1.5,
  a=>a.verified=false,a=>a.day='2026-12-30',a=>a.deposit='later deposit',
  (a,b,c)=>c.version=1,(a,b,c)=>c.allocations[0].cents--,
  (a,b,c,d)=>d.day='2026-12-13',(a,b,c,d)=>d.cents=81,(a,b,c,d)=>d.depositVersion=1,
  (a,b,c,d,rows)=>rows.push({...a,cents:119}),
  (a,b,c,d,rows)=>rows.push({...d,cents:56,evidence:'independent debit'})
 ]){
  const x=correctedDebits(),rows=x.reversals.debits
  edit(...rows,rows)
  for(let i=0;i<2;i++){
   assert.deepEqual(reverseBank(x),{status:'verify fulfillment evidence'},String(edit))
   rows.reverse()
  }
 }
})

test('a superseded debit may cite its own superseded deposit without funding current cash',()=>{
 const hold={status:'verify fulfillment evidence'}
 const b=correctedDebits(),expected=reverseBank(b)
 const [a,,split]=b.reversals.debits
 const oldPin=reversalsDigest(b.reversals)
 a.depositVersion=1
 a.cents=175 // allowed on the original allocation only
 assert.deepEqual(reverseBank(b,oldPin),hold)
 assert.deepEqual(reverseBank(b),expected)
 const [receipt,earlier]=b.bank.receipts
 const next=structuredClone(receipt)
 next.version++
 b.bank.receipts.push(next)
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b),hold)
 b.reversals.debits.push({...split,version:3,depositVersion:3})
 assert.deepEqual(reverseBank(b),expected)
 const pin=reversalsDigest(b.reversals)
 earlier.day='2026-12-11'
 assert.deepEqual(reverseBank(b),hold)
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b,pin),hold)
 for(const edit of [
  r=>r.day='2026-12-13',r=>r.returnsHash='a'.repeat(64),
  (r,l)=>l.proof='other',(r,l)=>l.paymentVersion++,(r,l)=>l.saleVersion++,
  (r,l)=>{l.cents=r.cents=174},(r,l)=>{l.cents=r.cents=3000},
  (r,l,d)=>d.depositVersion=0,(r,l,d)=>d.depositVersion='1',
  (r,l,d)=>d.depositVersion=3,(r,l,d)=>d.day='2026-12-10',
  (r,l,d,x)=>x.reversals.debits.at(-1).depositVersion=2,
  (r,l,d,x)=>x.reversals.debits.push({...d,evidence:'new debit'}),
  (r,l,d,x)=>x.bank.receipts.push({...r,day:'2026-12-12'})
 ]){
  const x=structuredClone(b),r=x.bank.receipts[1]
  edit(r,r.allocations[0],x.reversals.debits[0],x)
  for(let i=0;i<2;i++){
   x.bank.receipts.reverse()
   x.reversals.debits.reverse()
   x.reversals.bankHash=supplierSettlementsDigest(x.bank)
   assert.deepEqual(reverseBank(x),hold,String(edit))
  }
 }
 b.bank.receipts.reverse()
 b.reversals.debits.reverse()
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b),expected)
})

test('distinct debit histories cannot overdraw a superseded allocation or borrow a sibling balance',()=>{
 const b=correctedDebits(),hold={status:'verify fulfillment evidence'}
 const [a,,split]=b.reversals.debits
 const old=b.bank.receipts[1]
 old.allocations.push({...b.bank.receipts[0].allocations[1],cents:30})
 old.cents+=30
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 const latest={...a,evidence:'another debit',version:4,cents:64}
 b.reversals.debits.push(latest)
 const expected=reverseBank(b)
 assert.equal(expected.supplierReversedCents,174)
 const prior={...split,evidence:latest.evidence,version:2,depositVersion:1,cents:55,
  allocations:split.allocations.map((x,i)=>({...x,cents:i?30:25}))}
 a.depositVersion=1
 a.cents=175
 b.reversals.debits.push(prior,{...latest,depositVersion:1,version:1,cents:23})
 // Replacement versions of a single debit do not stack. Each
 // independent evidence chain must fit even without a shared clock.
 const pin=reversalsDigest(b.reversals)
 assert.deepEqual(reverseBank(b),expected)
 for(const edit of [
  (rows)=>rows[0].cents++,
  (rows)=>rows.at(-1).cents=26,
  (rows)=>{const d=rows.at(-2);d.allocations[0].cents++;d.allocations[1].cents--},
  (rows)=>rows.push({...a,entry:'allowance',evidence:'third debit',cents:1},
   {...latest,evidence:'third debit',cents:1,version:2,entry:'supplier'})
 ]){
  const x=structuredClone(b)
  edit(x.reversals.debits)
  for(let i=0;i<2;i++){
   assert.deepEqual(reverseBank(x,pin),hold)
   assert.deepEqual(reverseBank(x),hold,String(edit))
   x.reversals.debits.reverse()
   x.bank.receipts.reverse()
   x.reversals.bankHash=supplierSettlementsDigest(x.bank)
  }
 }
 b.reversals.debits.reverse()
 b.bank.receipts.reverse()
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b),expected)
})

test('shared historical allocation objects stay isolated by deposit and correction version',()=>{
 const b=correctedDebits(),hold={status:'verify fulfillment evidence'}
 const [current,old,sibling]=b.bank.receipts
 const [a,second,split,last]=b.reversals.debits
 const extra={...a,evidence:'independent debit',cents:65,version:5}
 b.reversals.debits.push(extra)
 const expected=reverseBank(b)
 assert.equal(expected.supplierReversedCents,175)
 const previous=reversalsDigest(b.reversals)
 old.allocations.push({...current.allocations[1],cents:30})
 old.cents+=30
 current.version=3
 split.depositVersion=extra.depositVersion=3
 split.version=4
 // Both historical versions and a second deposit deliberately share
 // the same allocation array. None of these amounts moves current cash.
 b.bank.receipts.push({...old,version:2},{...old,evidence:sibling.evidence})
 a.depositVersion=second.depositVersion=1
 a.cents=second.cents=190
 const correction=(d,version,depositVersion,cents)=>({...split,evidence:d.evidence,version,
  depositVersion,cents:cents+30,allocations:split.allocations.map((line,i)=>({...line,cents:i?30:cents}))})
 const first=correction(extra,1,1,10)
 const next=correction(extra,2,2,20)
 const moved={...a,version:2,depositVersion:2,cents:180}
 const other={...second,evidence:'independent sibling',cents:10}
 const final={...last,evidence:other.evidence,cents:1}
 b.reversals.debits.push(first,next,moved,other,final)
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b,previous),hold)
 const original=structuredClone(b),result=reverseBank(b)
 assert.deepEqual(b,original)
 assert.equal(result.supplierReversedCents,176)
 assert.equal(result.netSupplierReceivedCents,expected.netSupplierReceivedCents-1)
 assert.equal(result.closingCashChangeCents,expected.closingCashChangeCents-1)
 const pin=reversalsDigest(b.reversals)
 for(const d of [a,second,first,next,moved,other]){
  const x=structuredClone(b),line=x.reversals.debits[b.reversals.debits.indexOf(d)]
  line.cents++
  if(line.allocations)line.allocations[0].cents++
  for(let i=0;i<2;i++){
   assert.deepEqual(reverseBank(x,pin),hold)
   assert.deepEqual(reverseBank(x),hold)
   x.reversals.debits.reverse()
   x.bank.receipts.reverse()
   x.reversals.bankHash=supplierSettlementsDigest(x.bank)
  }
 }
 b.reversals.debits.reverse()
 b.bank.receipts.reverse()
 b.reversals.bankHash=supplierSettlementsDigest(b.bank)
 assert.deepEqual(reverseBank(b,pin),hold)
 assert.deepEqual(reverseBank(b),result)
})

test('sourcing keeps complete final outcomes by exact buyer, product and path without ranking new buyers last',async()=>{
 const {sourcingDigest,sourcingOutcomes}=await import('../scripts/throughput.mjs')
 const asOf='2026-12-20',day='2026-12-08'
 const scope={buyer:'Private buyer',product:'Private product',path:'direct'}
 const win={...offer,status:'won',evidence:'final',sequence:2}
 const award={...base,type:'award',day,evidence:'letter',cents:500,path:'direct'}
 const loss={...offer,event:'two',evidence:'another'}
 const pending={...offer,event:'three',evidence:'open',status:'received'}
 const journal=[offer,win,award,{...award,evidence:'second lot'},loss,pending,
  {...offer,event:'old',day:'2025-12-20',evidence:'expired'},
  {...offer,event:'other',evidence:'voided',void:true}]
 const row=(r,evidence)=>({...scope,event:r.event,receipt:r.evidence,version:r.version,
  result:evidence?{status:r.status,evidence,day,verified:true}:null})
 const candidate={...scope,event:'new'}
 const review={complete:true,verified:true,history:[row(win,'letter'),{...row(loss,'notice'),path:'partner'},
  row(pending)],candidates:[{...candidate,event:'first look',buyer:'Unknown'},candidate,{...candidate,path:'partner'},
   {...candidate,event:'new line',product:'Different'}]}
 const run=(r=review,entries=journal,pin=sourcingDigest(asOf,entries,r))=>sourcingOutcomes(asOf,entries,r,pin)
 const empty=index=>({index,won:0,lost:0,pending:0})
 const expected={status:'reviewed sourcing history',reviewRequired:true,release:false,start:'2025-12-21',
  context:[empty(0),{...empty(1),won:1,pending:1},{...empty(2),lost:1},empty(3)]}
 const hold={status:'verify sourcing evidence',reviewRequired:true,release:false}
 assert.deepEqual(run(),expected)
 assert.deepEqual(run({...review,history:review.history.toReversed()},journal.toReversed()),expected)
 assert.deepEqual(run(review,[...journal,loss,award]),expected)
 assert.deepEqual(run({...review,history:[]},[]),{...expected,context:[0,1,2,3].map(empty)})
 const pin=sourcingDigest(asOf,journal,review)
 for(const edit of [
  r=>r.history.splice(1,1),r=>r.history.push(r.history[0]),r=>r.history[0].receipt=offer.evidence,
  r=>r.history[0].path='partner',r=>r.history[0].result.evidence='notice',
  r=>r.history[1].result.verified=false,r=>r.history[1].result.evidence=offer.evidence,
  r=>r.history[1].result.day='2026-11-30',r=>r.history[1].result.day='2026-12-21',
  r=>r.history[1].result=null,r=>r.history[2].result=r.history[1].result,
  r=>r.candidates[2].product='different',r=>r.candidates[0].event=win.event,
  r=>r.candidates.push(candidate),r=>r.complete=false,r=>r.verified=1,r=>r.release=true
 ]){
  const changed=structuredClone(review)
  edit(changed)
  assert.deepEqual(run(changed),hold,String(edit))
 }
 for(const extra of [{...award,version:2,void:true},{...award,evidence:'contradiction',event:loss.event},
  {...award,evidence:'early',day:'2026-11-30'},{...award,evidence:'sale',type:'sale',event:pending.event},
  {...loss,version:2,verified:false},{...pending,sequence:2,evidence:'newer',timely:false},
  {...loss,evidence:'conflicting sequence'},{...loss,version:2,status:'won'}]){
  assert.deepEqual(run(review,[...journal,extra]),hold)
 }
 for(const extra of [{...award,evidence:'wrong',buyer:'Other'},{...award,evidence:'different',product:'Other'},
  {...award,evidence:'different',path:'partner'}])assert.deepEqual(run(review,[...journal,extra]),hold)
 assert.deepEqual(run(review,[...journal,{...base,event:'new',type:'effort',evidence:'effort',minutes:5}]),expected)
 const updated=[...journal,{...loss,version:2,status:'received'}]
 const corrected={...review,history:review.history.with(1,{...review.history[1],version:2,result:null})}
 assert.deepEqual(run(corrected,updated,pin),hold)
 assert.deepEqual(run(corrected,updated),{...expected,context:expected.context.with(2,{...empty(2),pending:1})})
 assert.deepEqual(run({...review,candidates:review.candidates.toReversed()},journal,pin),hold)
 assert.deepEqual(run(),expected)
})

import {sourcingDigest,sourcingVolume,sourcingVolumeDigest} from '../scripts/throughput.mjs'
function repeatOrders(){
 const {review:orders,costs,adjustments}=adjustedBatch(),asOf=orders.asOf
 orders.rows[5].day='2026-12-09'
 const scope={buyer:'Private institution',product:'Private item',path:'partner'}
 const win={...offer,...scope,status:'won',revision:'r1',basis:'base'}
 const award={...base,...scope,evidence:'award',type:'award',revision:'r1',cents:9500000}
 const event='unknown',other={...win,event,evidence:'other'},letter={...award,event,evidence:'letter'}
 const row=(r,a)=>({...scope,event:r.event,receipt:r.evidence,version:r.version,
  result:{day:a.day,verified:true,status:'won',evidence:a.evidence}})
 const candidate={...scope,event:'new'}
 const review={verified:true,complete:true,history:[row(win,award),row(other,letter)],
  candidates:[{...candidate,buyer:'Other',event:'explore'},candidate,{...candidate,path:'direct'},
   {...candidate,event:'probe'}]}
 return {asOf,entries:[win,award,other,letter,...orders.rows],review,orders,costs,adjustments}
}
function volumeProof(b){
 const {orders,costs}=b,orderPin=ordersDigest(orders),costPin=costsDigest(costs)
 const adjustments={...b.adjustments,ordersHash:orderPin,costsHash:costPin}
 return {orders,orderPin,costs,costPin,adjustments,adjustmentPin:adjustmentsDigest(adjustments)}
}
function volumeRun(b,batches=[volumeProof(b)],selection=sourcingDigest(b.asOf,b.entries,b.review),
 pin=sourcingVolumeDigest(selection,batches)){
 return sourcingVolume(b.asOf,b.entries,b.review,selection,batches,pin)
}

test('repeat sourcing volume counts distinct later base orders with net sales on the same reviewed win',()=>{
 const b=repeatOrders(),saved=structuredClone(b)
 const result=volumeRun(b)
 const volume={reviewedWins:1,baseOrders:2,fullyCredited:0,netSalesCents:4500,
  laterOrdersWithSales:1,laterNetSalesCents:1500}
 const row=index=>({index,won:0,lost:0,pending:0,unknownWins:0,volume:null})
 const hit=index=>({...row(index),won:2,unknownWins:1,volume})
 assert.deepEqual(result,{status:'reviewed sourcing volume',release:false,reviewRequired:true,start:'2025-12-21',
  context:[row(0),hit(1),row(2),hit(3)]})
 assert.notEqual(result.context[1].volume,result.context[3].volume)
 assert.deepEqual(b,saved)
 assert.deepEqual(volumeRun(b,[]).context[1],{...row(1),won:2,unknownWins:2})
 b.entries.push({...b.orders.rows[5]})
 b.entries.reverse()
 b.orders.rows.reverse()
 assert.deepEqual(volumeRun(b),result)
 // Several invoices are still one order. Same-day splits do not
 // prove another release, including after a corrected order date.
 const same=repeatOrders()
 same.orders.rows[5].day=same.orders.rows[0].day
 assert.deepEqual(volumeRun(same).context[1].volume,{...volume,laterOrdersWithSales:0,laterNetSalesCents:0})
 const paid=repeatOrders()
 paid.adjustments.credits=[]
 paid.adjustments.refunds=[]
 assert.deepEqual(volumeRun(paid).context[1].volume,{...volume,netSalesCents:5600,laterNetSalesCents:1600})
 const returned=repeatOrders()
 Object.assign(returned.adjustments.credits[1],{kind:'return',quantity:8,cents:1600})
 assert.deepEqual(volumeRun(returned).context[1].volume,{...volume,fullyCredited:1,netSalesCents:3000,
  laterOrdersWithSales:0,laterNetSalesCents:0})
 assert.doesNotMatch(JSON.stringify(result),/Private|award|probe|invoice|partner|9500000/)
})

test('recurring volume holds on withdrawn, reused, superseded or incomplete proof even after repinning',()=>{
 const b=repeatOrders(),batch=volumeProof(b),pin=sourcingDigest(b.asOf,b.entries,b.review)
 const prior=sourcingVolumeDigest(pin,[batch])
 const hold={status:'verify sourcing volume',release:false,reviewRequired:true}
 assert.deepEqual(volumeRun(b,[batch,batch]),hold)
 assert.deepEqual(volumeRun(b,[],pin,prior),hold)
 for(const field of ['orderPin','costPin','adjustmentPin'])assert.deepEqual(volumeRun(b,[{...batch,[field]:'x'}]),hold)
 for(const edit of [
  x=>x.entries[0].revision='superseded',x=>x.entries[1].revision='another',
  x=>x.entries[1].basis='renewal',x=>x.orders.rows[5].basis='renewal',
  x=>x.orders.rows[5].day='2026-11-30',x=>x.entries[1].void=true,
  x=>x.entries.push({...x.orders.rows[5],version:2,void:true}),
  x=>x.entries.push({...x.orders.rows[6],version:2,quantity:7}),
  x=>x.entries.push({...x.orders.rows[0],version:1,unit:'other'}),
  x=>x.adjustments.credits[1].saleVersion=2,x=>x.adjustments.complete=false,
  x=>x.costs.proofs[0].evidence='letter',x=>x.orders.cash[1].evidence='other',
  x=>x.adjustments.credits[1].evidence='letter',x=>x.review.history[0].path='direct',
  x=>x.review.history[0].product='something else',x=>x.review.history[0].version=2,
  x=>x.adjustments={...x.adjustments,credits:[],refunds:[],verified:false},
  x=>x.adjustments={...x.adjustments,credits:[],refunds:[],extra:true}
 ]){
  const next=repeatOrders()
  edit(next)
  assert.deepEqual(volumeRun(next),hold,String(edit))
 }
 b.review.candidates.reverse()
 assert.deepEqual(volumeRun(b,[batch],pin,prior),hold)
 assert.deepEqual(volumeRun(b).context[0].volume,volumeRun(repeatOrders()).context[1].volume)
})

import {renewalDigest,sourcingRenewals} from '../scripts/throughput.mjs'
function renewals(){
 const b=repeatOrders()
 // An earlier award for the same scope is insufficient on its own.
 b.entries[2].day=b.entries[3].day=b.review.history[1].result.day='2026-04-10'
 const links=[{from:'unknown',fromVersion:1,to:'one',toVersion:1,evidence:'independent link',
  verified:true,day:'2026-12-02'}]
 return {b,links}
}
function renewalRun({b,links},batches=[volumeProof(b)],selection=sourcingDigest(b.asOf,b.entries,b.review),
 volume=sourcingVolumeDigest(selection,batches),pin=renewalDigest(volume,links)){
 return sourcingRenewals(b.asOf,b.entries,b.review,selection,batches,volume,links,pin)
}
const renewalHold={reviewRequired:true,release:false,status:'verify renewal evidence'}
test('renewal attribution is a separately pinned subset of adjusted sales, never a second source of revenue',()=>{
 const pair=renewals(),{b,links}=pair,saved=structuredClone(pair)
 const raw=volumeRun(b),result=renewalRun(pair)
 const subset={linkedWins:1,unknownVolume:0,linkedBaseNetSalesCents:4500}
 assert.deepEqual(result,{...raw,status:'reviewed sourcing renewals',
  context:raw.context.map(r=>({...r,renewalSubset:[1,3].includes(r.index)?subset:null}))})
 assert.notEqual(result.context[1].renewalSubset,result.context[3].renewalSubset)
 assert.doesNotMatch(JSON.stringify(result),/Private|award|invoice|partner|independent|9500000/)
 assert.deepEqual(pair,saved)
 assert.deepEqual(renewalRun(pair,[]).context[1].renewalSubset,
  {linkedWins:1,unknownVolume:1,linkedBaseNetSalesCents:null})
 assert.ok(renewalRun({b,links:[]}).context.every(r=>r.renewalSubset===null))
 const selection=sourcingDigest(b.asOf,b.entries,b.review),batch=volumeProof(b)
 const volume=sourcingVolumeDigest(selection,[batch]),pin=renewalDigest(volume,links)
 const sale=b.orders.rows[6]
 b.entries.push({...sale})
 Object.assign(sale,{version:2,quantity:9,cents:1800,directCostCents:1000})
 assert.deepEqual(renewalRun(pair),renewalHold)
 for(const i of [5,6])b.orders.cash[i].applications[0].version=2
 Object.assign(b.costs.proofs[3],{version:2,cents:1000})
 assert.deepEqual(renewalRun(pair),renewalHold)
 b.adjustments.credits[1].saleVersion=2
 assert.deepEqual(renewalRun(pair,undefined,undefined,undefined,pin),renewalHold)
 b.entries.reverse()
 assert.deepEqual(renewalRun(pair).context[1].renewalSubset,{...subset,linkedBaseNetSalesCents:4700})
})

test('renewal proof must bind unique awards, exact paths, dates and an unused independent record',()=>{
 for(const change of [
  (b,r)=>r.from='one',(b,r)=>r.fromVersion++,(b,r)=>r.toVersion++,(b,r)=>r.day='2026-11-30',
  (b,r)=>r.day='2026-12-21',(b,r)=>r.verified=false,(b,r)=>r.evidence='memo',(b,r)=>r.evidence='c1',
  (b,r)=>r.evidence='cost-invoice',(b,r)=>r.evidence='refund',(b,r)=>r.evidence='letter',
  (b,r)=>r.to='not a win',(b,r)=>r.extra=true,b=>b.entries[2].revision='other',
  b=>b.entries[3].basis='option',b=>b.entries[3].version++,
  b=>b.entries[3].day=b.review.history[1].result.day='2026-12-01',
  (b,r,links)=>links.push({...r,evidence:'different'}),
  (b,r)=>[r.from,r.to]=[r.to,r.from]
 ]){
  const pair=renewals()
  change(pair.b,pair.links[0],pair.links)
  assert.deepEqual(renewalRun(pair),renewalHold,String(change))
 }
 const pair=renewals(),{b}=pair
 for(const row of [b.entries[2],b.entries[3],b.review.history[1]])row.path='direct'
 assert.deepEqual(volumeRun(b).context.map(x=>x.won),[0,1,1,1])
 assert.deepEqual(renewalRun(pair),renewalHold)
})

test('independent renewal chains keep path, win counts and corrected cash proofs separate',()=>{
 const pair=renewals(),{b,links}=pair
 // Add complete, independent orders with the same commercial terms.
 // Rewrite every external reference, including the older bank version.
 function add(prefix,path,earlier){
  const source=repeatOrders()
  const moved=JSON.parse(JSON.stringify(source,(field,value)=>{
   if(['event','evidence','order','appliedTo','sale','receipt','credit'].includes(field))return prefix+value
   if(field==='path')return path
   if(field==='day'&&earlier)return value.replace('2026-12','2026-08')
   return value
  }))
  b.entries.push(...moved.entries.slice(0,2),...moved.orders.rows)
  b.review.history.push(moved.review.history[0])
  return moved
 }
 const middle=add('middle-','partner',true)
 const direct=add('direct-','direct',false)
 links[0].to='middle-one'
 links.push({...links[0],from:'middle-one',to:'one',evidence:'other renewal'})
 const batches=()=>[b,middle,direct].map(volumeProof)
 const result=renewalRun(pair,batches())
 assert.deepEqual(result.context[1].renewalSubset,{linkedWins:2,unknownVolume:0,linkedBaseNetSalesCents:9000})
 assert.deepEqual(result.context[2].renewalSubset,null)
 assert.equal(result.context[2].volume.netSalesCents,4500)
 assert.equal(result.context[1].won,3)
 b.entries.reverse()
 links.reverse()
 assert.deepEqual(renewalRun(pair,batches().reverse()),result)
 const missing=renewalRun(pair,[volumeProof(b),volumeProof(direct)])
 assert.deepEqual(missing.context[1].renewalSubset,{linkedWins:2,unknownVolume:1,linkedBaseNetSalesCents:4500})
 for(const [record,conflict] of [[direct.costs.proofs[0],'cost-invoice'],[middle.adjustments.refunds[0],'refund'],
  [links[0],'middle-discount'],[links[1],links[0].evidence]]){
  const saved=record.evidence
  record.evidence=conflict
  assert.deepEqual(renewalRun(pair,batches()),renewalHold)
  record.evidence=saved
 }
})

import {sourcingContribution} from '../scripts/throughput.mjs'
function contributionRun(b,batches=[volumeProof(b)],selection=sourcingDigest(b.asOf,b.entries,b.review),
 pin=sourcingVolumeDigest(selection,batches)){
 return sourcingContribution(b.asOf,b.entries,b.review,selection,batches,pin)
}
const contributionHold={reviewRequired:true,release:false,status:'verify sourcing contribution'}
test('recorded contribution uses adjusted sales and actual minutes only for reconciled wins',()=>{
 const b=repeatOrders(),saved=structuredClone(b)
 const result=contributionRun(b)
 const one={directCostCents:3400,bidCostCents:250,minutes:70,grossProfitCents:1100,
  afterBidCostCents:850,grossCentsPerHour:942,afterBidCostCentsPerHour:728}
 assert.equal(result.status,'reviewed sourcing contribution')
 assert.equal(result.release,false)
 assert.equal(result.reviewRequired,true)
 assert.deepEqual(result.context.map(x=>x.reviewedContribution),[null,one,null,one])
 assert.equal(result.context[1].unknownWins,1)
 assert.notEqual(result.context[1].reviewedContribution,result.context[3].reviewedContribution)
 assert.deepEqual(b,saved)
 assert.doesNotMatch(JSON.stringify(result),/Private|probe|invoice|partner|9500000/)
 assert.ok(contributionRun(b,[]).context.every(r=>r.reviewedContribution===null))
 const selection=sourcingDigest(b.asOf,b.entries,b.review),old=sourcingVolumeDigest(selection,[volumeProof(b)])
 Object.assign(b.adjustments.credits[1],{kind:'return',quantity:8,cents:1600})
 assert.deepEqual(contributionRun(b,undefined,selection,old),contributionHold)
 assert.deepEqual(contributionRun(b).context[1].reviewedContribution,{...one,grossProfitCents:-400,
  afterBidCostCents:-650,grossCentsPerHour:-343,afterBidCostCentsPerHour:-558})
 const prior=structuredClone(b.orders.rows[4])
 b.entries.push(prior)
 Object.assign(b.orders.rows[4],{minutes:80,version:2})
 assert.deepEqual(contributionRun(b,undefined,selection),contributionHold)
 assert.equal(contributionRun(b).context[1].reviewedContribution.grossCentsPerHour,-300)
 for(const patch of [{minutes:0},{minutes:1.5},{verified:false},{void:true}]){
  const next=repeatOrders()
  Object.assign(next.orders.rows[4],patch)
  assert.deepEqual(contributionRun(next),contributionHold)
 }
})

test('two renewal chains on a shared scope pool minutes once and bind distinct corrected awards and receipts',()=>{
 const pair=renewals(),{b,links}=pair
 const second=JSON.parse(JSON.stringify(renewals(),(k,v)=>
  ['event','evidence','order','appliedTo','sale','receipt','credit','from','to'].includes(k)?'next-'+v:v))
 const extra=second.b
 extra.orders.rows[4].minutes=30
 extra.adjustments.credits[1].cents=200
 b.entries.push(...extra.entries.slice(0,4),...extra.orders.rows)
 b.review.history.push(...extra.review.history)
 links.push(...second.links)
 const batches=()=>[b,extra].map(volumeProof)
 const stats=()=>contributionRun(b,batches())
 const subset=()=>renewalRun(pair,batches())
 const first=stats()
 assert.deepEqual(first.context[1].reviewedContribution,{directCostCents:6800,bidCostCents:500,
  minutes:100,grossProfitCents:2100,afterBidCostCents:1600,grossCentsPerHour:1260,afterBidCostCentsPerHour:960})
 assert.equal(first.context[1].unknownWins,2)
 assert.deepEqual(subset().context[1].renewalSubset,{linkedWins:2,unknownVolume:0,linkedBaseNetSalesCents:8900})
 b.entries.reverse()
 assert.deepEqual(contributionRun(b,batches().reverse()),first)
 b.entries.push({...extra.entries[3],version:2})
 assert.deepEqual(subset(),renewalHold)
 links[1].fromVersion=2
 assert.equal(subset().context[1].renewalSubset.linkedWins,2)
 extra.review.history[1].receipt='other'
 assert.deepEqual(subset(),renewalHold)
 assert.deepEqual(stats(),contributionHold)
 extra.review.history[1].receipt='next-other'
 assert.deepEqual(stats(),first)
 extra.adjustments.refunds[0].receipt='c1'
 assert.deepEqual(stats(),contributionHold)
 assert.deepEqual(subset(),renewalHold)
})

test('direct and partner hourly rates isolate a fully returned reorder, corrected allocations and effort',()=>{
 const partner=repeatOrders()
 const direct=JSON.parse(JSON.stringify(repeatOrders(),(k,v)=>{
  if(['event','evidence','order','appliedTo','sale','receipt','credit'].includes(k))return 'own-'+v
  return k==='path'?'direct':v
 }))
 direct.orders.rows[4].minutes=19
 Object.assign(direct.adjustments.credits[1],{kind:'return',quantity:8,cents:1600})
 partner.entries.push(...direct.entries.slice(0,2),...direct.orders.rows)
 partner.review.history.push(direct.review.history[0])
 const batches=()=>[partner,direct].map(volumeProof)
 const run=()=>contributionRun(partner,batches())
 const original=run(),row=original.context[2]
 assert.deepEqual([row.won,row.unknownWins,row.volume.fullyCredited],[1,0,1])
 assert.deepEqual(row.reviewedContribution,{directCostCents:3400,bidCostCents:250,minutes:19,
  grossProfitCents:-400,afterBidCostCents:-650,grossCentsPerHour:-1264,afterBidCostCentsPerHour:-2053})
 const selection=sourcingDigest(partner.asOf,partner.entries,partner.review)
 const previous=sourcingVolumeDigest(selection,batches())
 const [a,b]=direct.orders.cash[6].applications
 a.cents+=50
 assert.deepEqual(run(),contributionHold)
 b.cents-=50
 assert.deepEqual(contributionRun(partner,batches(),selection,previous),contributionHold)
 assert.deepEqual(run(),original)
 const proof=batches()
 proof[1].adjustmentPin=proof[0].adjustmentPin
 assert.deepEqual(contributionRun(partner,proof),contributionHold)
 partner.entries.push({...direct.orders.rows[4]})
 Object.assign(direct.orders.rows[4],{version:2,minutes:20})
 assert.deepEqual(contributionRun(partner,batches(),selection),contributionHold)
 const corrected=run()
 assert.equal(corrected.context[2].reviewedContribution.afterBidCostCentsPerHour,-1950)
 assert.deepEqual(corrected.context[1],original.context[1])
 assert.deepEqual(contributionRun(partner,batches().reverse()),corrected)
})

test('a safe gross hourly rate cannot hide an out-of-range rate after pursuit costs',()=>{
 const b=repeatOrders()
 b.orders.rows[4].minutes=1
 const limit=Math.floor(Number.MAX_SAFE_INTEGER/60)
 const set=fee=>{b.costs.proofs[2].cents=b.orders.rows[3].cents=fee}
 set(limit+1100)
 const row=contributionRun(b).context[1].reviewedContribution
 assert.equal(row.grossCentsPerHour,66000)
 assert.equal(row.afterBidCostCentsPerHour,-limit*60)
 set(limit+1101)
 assert.deepEqual(contributionRun(b),contributionHold)
 assert.equal(volumeRun(b).context[1].volume.netSalesCents,4500)
})
