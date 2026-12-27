import test from 'node:test'
import assert from 'node:assert/strict'
import {releaseCash} from '../scripts/release-cash.mjs'

function example(){
 const start='2027-01-01',turn='2027-01-11',end='2027-01-21'
 const proof={verified:true,evidence:'synthetic schedule'}
 const amount=(on,cents)=>({...proof,on,cents})
 const identity={route:'domestic',path:'direct',quote:'Q',revision:'R'}
 const common={...identity,sku:'fixture',destination:'test',buyerPack:1,buyerUom:'each',release:1,asOf:start}
 const line={...common,order:start,requiredBy:turn,reference:proof,domestic:{pack:1,calendarDays:1}}
 const basis={packs:1,sampleCents:0,bidCents:0,deliveredCents:7000,targetUnitCents:16000}
 const facility={...proof,...identity,borrower:'Fixture',eligible:true,hash:'6'.repeat(64),
  terms:'USD simple installments per draw period ceiling',limitCents:10000,annualBps:360,dayBasis:360,
  from:start,lastDraw:turn,due:end}
 const draw=(id,on,cents,due)=>({...amount(on,cents),id,installments:[
  {...proof,on:due,principalCents:cents,interestCents:cents/1000}]})
 const win={...proof,purchase:true,bps:10000,extraMinutes:0,
  payments:[amount(start,7000)],finance:[amount(turn,50)],financeCents:60,
  draws:[draw('A',start,3000,turn),draw('B',start,4000,turn),draw('C',turn,3000,end)],
  releases:[{...proof,id:'ship',on:turn,units:1,receipts:[amount(turn,16000)],unpaidCents:0}]}
 const cashFlow={...common,...proof,reference:proof.evidence,order:start,requiredBy:turn,
  pursuitOn:start,stockOn:'2027-01-02',returnOn:turn,until:end,facility,outcomes:[win]}
 const plan={...common,pursuitMinutes:30,fulfillmentMinutes:30,availableCents:7057,returnLossCents:0,cashFlow}
 return {line,basis,plan}
}

test('two maturities precede replacement funding and buyer payment even on the same date',()=>{
 const input=example(),result=releaseCash(input)
 assert.equal(result.status,'modeled')
 const w=result.outcomes[0],turn=w.timeline.find(r=>r.on==='2027-01-11')
 assert.deepEqual([turn.outCents,turn.drawCents,turn.inCents,turn.principalCents],[7057,3000,16000,3000])
 assert.deepEqual([w.peakCents,w.netCents,w.principalCentDays,w.interestCents],[7057,8940,100000,10])
 input.plan.availableCents--
 const short=releaseCash(input)
 assert.equal(short.status,'cash shortfall')
 assert.equal(short.outcomes[0].shortOn,turn.on)
 assert.equal(short.outcomes[0].shortfallCents,1)
})

test('actual partial returns and alternative loans cannot silently enter a modeled cash event',()=>{
 const keys=['return','refund','refundCents','refunds','facilities','repayments','financing','facilityId',
  'facility','draws','installments','interestCents','principalCents']
 for(const key of keys){
  for(const scope of ['plan','flow','win','payment','fee','release','receipt']){
   if(scope==='flow'&&key==='facility'||scope==='win'&&key==='draws')continue
   const input=example(),plan=input.plan,flow=plan.cashFlow,win=flow.outcomes[0],release=win.releases[0]
   const row={plan,flow,win,payment:win.payments[0],fee:win.finance[0],release,receipt:release.receipts[0]}[scope]
   const amounts=[{verified:true,evidence:'private actual',on:'2027-01-11',cents:100},
    {verified:true,evidence:'private actual',on:'2027-01-21',cents:150}]
   const values={refundCents:250,facilityId:'other',facilities:[flow.facility],facility:flow.facility,
    draws:win.draws,installments:win.draws[0].installments,interestCents:7,principalCents:7000}
   row[key]=values[key]??amounts
   assert.deepEqual(releaseCash(input),{status:'verify cash schedule'},scope+' '+key)
  }
 }
})

test('an unfunded outcome cannot borrow a facility inside a fee or post a partial return as a receipt',()=>{
 const input=example(),flow=input.plan.cashFlow,win=flow.outcomes[0],loan=flow.facility
 delete flow.facility
 delete win.draws
 win.financeCents=50
 assert.equal(releaseCash(input).expectedNetCents,8950)
 win.finance[0].facility=loan
 assert.deepEqual(releaseCash(input),{status:'verify cash schedule'})
 delete win.finance[0].facility
 win.releases[0].receipts[0].refundCents=200
 assert.deepEqual(releaseCash(input),{status:'verify cash schedule'})
})

function lotExample(){
 const input=example(),{line,plan,basis}=input
 const flow=plan.cashFlow,win=flow.outcomes[0]
 const source={hash:'a'.repeat(64),buyerPack:1,supplier:'Fixture',route:plan.route,path:plan.path,
  revision:plan.revision,sku:plan.sku,destination:plan.destination,buyerUom:plan.buyerUom,
  event:'Test',key:'Line',lineId:'L',bidder:'Test'}
 const stockOn=flow.stockOn
 delete flow.stockOn
 line.domestic={separateQuotes:true,lots:[{id:'A',source,quote:{}}]}
 basis.lots=[{order:line.order,stockOn,each:1,deliveredCents:7000}]
 flow.inventory=[{...source,verified:true,evidence:'inventory',lot:'A',eligible:true,each:1,
  hash:'b'.repeat(64),quoteHash:source.hash,stockOn,from:stockOn,through:flow.until,expires:flow.until}]
 delete win.purchase
 win.purchases=['A']
 win.payments[0].lot='A'
 win.releases[0].allocations=[{lot:'A',units:1}]
 return input
}

test('only the outcome can declare financing fees, only the plan can estimate returns',()=>{
 for(const make of [example,lotExample]){
  const input=make(),{plan}=input,flow=plan.cashFlow,win=flow.outcomes[0],sale=win.releases[0]
  plan.returnLossCents=300
  plan.availableCents+=300
  const baseline=releaseCash(input)
  assert.equal(baseline.expectedNetCents,8640)
  assert.equal(baseline.cashAtRiskCents,7357)
  const rows=[plan,flow,win,win.payments[0],win.finance[0],sale,sale.receipts[0]]
  if(flow.inventory)rows.push(flow.inventory[0],sale.allocations[0])
  for(const row of rows){
   for(const [key,value] of [['financeCents',125],['finance',[{...win.finance[0],cents:125}]],
    ['returnLossCents',125],['returnOn',flow.until]]){
    if(row===win&&key.startsWith('finance')||row===plan&&key==='returnLossCents'||row===flow&&key==='returnOn')continue
    row[key]=value
    assert.deepEqual(releaseCash(input),{status:'verify cash schedule'},key)
    delete row[key]
   }
  }
  assert.deepEqual(releaseCash(input),baseline)
 }
})

test('inventory and allocations cannot add another facility or reconcile actual partial returns',()=>{
 const input=lotExample(),flow=input.plan.cashFlow,win=flow.outcomes[0]
 const baseline=releaseCash(input)
 assert.equal(baseline.expectedNetCents,8940)
 const refunds=win.draws.slice(1).map(d=>({on:d.installments[0].on,cents:125,verified:true,evidence:'actual'}))
 for(const row of [flow.inventory[0],win.releases[0].allocations[0]]){
  for(const [key,value] of [['return',refunds],['refundCents',250],['facility',flow.facility],
   ['draws',win.draws],['repayments',win.draws[0].installments]]){
   row[key]=value
   assert.deepEqual(releaseCash(input),{status:'verify cash schedule'},key)
   delete row[key]
  }
 }
 assert.deepEqual(releaseCash(input),baseline)
})

test('renewing a replacement draw cannot cure a withdrawn payoff or inventory proof',()=>{
 const input=lotExample(),flow=input.plan.cashFlow,win=flow.outcomes[0]
 const baseline=releaseCash(input)
 const hold=()=>assert.deepEqual(releaseCash(input),{status:'verify cash schedule'})
 const first=win.draws[0].installments[0],next=win.draws[2],lot=flow.inventory[0]
 first.verified=false
 next.verified=false
 lot.verified=false
 hold()
 next.verified=true
 next.evidence='replacement confirmed'
 hold()
 first.verified=true
 hold()
 first.verified=false
 lot.verified=true
 hold()
 first.verified=true
 assert.deepEqual(releaseCash(input),baseline)
})

test('nested partial credits cannot offset maturity debits or same-day replacement draws',()=>{
 for(const make of [example,lotExample]){
  const input=make(),{line,plan}=input,flow=plan.cashFlow,win=flow.outcomes[0]
  const price=flow.inventory?line.domestic.lots[0].quote:line.domestic
  const sale=win.releases[0],base=releaseCash(input)
  assert.equal(base.expectedNetCents,8940)
  const dates=['2027-01-10','2027-01-11','2027-01-12','2027-01-20','2027-01-21']
  const memo={schedule:dates.map(on=>({on,refundCents:50,verified:true,evidence:'private actuals'}))}
  const rows=[plan,flow,price,win,win.finance[0],win.payments[0],sale,sale.receipts[0]]
  if(flow.inventory)rows.push(flow.inventory[0],sale.allocations[0],line.domestic.lots[0].source)
  for(const row of rows){
   row.adjustments=memo
   assert.deepEqual(releaseCash(input),{status:'verify cash schedule'})
   delete row.adjustments
  }
  win.draws[0].installments[0].verified=false
  win.draws[2].evidence='renewed credit terms'
  assert.deepEqual(releaseCash(input),{status:'verify cash schedule'})
  win.draws[0].installments[0].verified=true
  assert.deepEqual(releaseCash(input),base)
 }
})
