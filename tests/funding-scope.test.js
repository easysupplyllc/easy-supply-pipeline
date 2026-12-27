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
