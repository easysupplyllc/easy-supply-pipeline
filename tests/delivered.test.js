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

import {compareReviewed,reviewDigest} from '../scripts/review-costs.mjs'
const event='1'.repeat(64),key='2'.repeat(24),revision='3'.repeat(64)
const context={sku:basis.sku,destination:basis.destination,buyerPack:basis.buyerPack,buyerUom:basis.buyerUom,release:basis.release,
 reference:line.reference.evidence,referenceCents:line.reference.cents,order:line.order,requiredBy:line.requiredBy,lineId:'L1',bidder:'Bidder',
 reviewedAt:'2026-12-20T12:00:00Z',deadline:'2026-12-26T14:30:00Z',deadlineEvidence:'page 2',
 deadlineSource:'notice',lineSource:'notice',
 matrix:{event,key,revision,blockers:[],stale:[],unclassified:[],controls:['notice'],
 rows:[{id:'notice',sha256:'4'.repeat(64),state:'matched',controlling:true}]}}
function option(path='direct'){
 const scenario=JSON.parse(JSON.stringify(sample).replaceAll('"R1"','"'+revision+'"'))
 scenario.plan.path=scenario.plan.paidRelease.path=path
 const evidence={event,key,revision,path,route:'domestic',lineId:'L1',line:line.evidence,
  quote:quote.evidence,quoteHash:'5'.repeat(64),reference:line.reference.evidence,
  bidder:context.bidder,bidderEligible:true,bidderEvidence:'bidder check',
  skuEligible:true,skuEvidence:'sku check',validUntil:context.deadline}
 if(path==='partner')Object.assign(evidence,{partner:'Factory',partnerEligible:true,partnerAllowed:true,
  partnerEvidence:'partner check',permissionSource:'notice'})
 return {scenario,evidence}
}
function reviewed(o,c=context){
 return {...o,review:{verified:true,digest:reviewDigest(c,o),at:c.reviewedAt,evidence:'review'}}
}
const compareOptions=(alternatives,c=context)=>compareReviewed({context:c,alternatives})
test('one issuer line ranks reviewed alternatives separately without leaking evidence or summing',()=>{
 const result=compareOptions([reviewed(option()),reviewed(option('partner'))])
 assert.equal(result.exclusive,true)
 assert.deepEqual(result.modeled.map(x=>x.conservativeCentsPerHour),[500,500])
 assert.doesNotMatch(JSON.stringify(result),/Factory|quote A|Bidder|Depot A|evidence|total/i)
 const o=reviewed(option())
 o.scenario.line.domestic.packCents++
 assert.equal(compareOptions([o]).unranked[0].status,'renew review')
 assert.equal(compareOptions([reviewed(option())],{...context,reviewedAt:'2026-12-20T13:00:00Z'}).modeled.length,0)
})
test('bad issuer state, wrong entity, expired evidence or a different quantity cannot enter rankings',()=>{
 for(const change of [{blockers:['verify status']},{stale:['out']},{controls:[]},{revision:'b'.repeat(64)},
  {rows:[]},{unclassified:['x']}]){
  const c={...context,matrix:{...context.matrix,...change}}
  assert.equal(compareOptions([reviewed(option(),c)],c).modeled.length,0)
 }
 for(const change of [{partnerAllowed:false},{partnerEligible:false},{bidderEligible:false},{partner:'Bidder'},
  {permissionSource:'other'},{skuEligible:false},{quoteHash:null},{validUntil:'2026-12-25T12:00:00Z'},
  {revision:'b'.repeat(64)},{event:key},{lineId:'L2'}]){
  const o=option('partner')
  Object.assign(o.evidence,change)
  assert.equal(compareOptions([reviewed(o)]).modeled.length,0)
 }
 for(const change of [{release:1},{referenceCents:528},{deadline:context.reviewedAt},{reviewedAt:'2026-02-31T00:00:00Z'}]){
  const c={...context,...change}
  assert.equal(compareOptions([reviewed(option(),c)],c).modeled.length,0)
 }
})

import {compareLocal,sensitivityLocal} from '../scripts/review-costs.mjs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,writeFileSync,symlinkSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
test('private review binds recomputed issuer, cached originals and each alternative quote to exact bytes',t=>{
 const folder=mkdtempSync(join(tmpdir(),'local-review-'))
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 const write=(name,data)=>writeFileSync(join(folder,name),data)
 const sha=s=>createHash('sha256').update(s).digest('hex')
 const h=sha('issuer'),page='https://example.org/notice'
 const manifest={event,key,code:'123',page,status:'new',documents:[{file:h+'.pdf',size:6,sha256:h}]}
 write(h+'.pdf','issuer')
 for(const name of ['manifest','attempt'])write(name+'.json',JSON.stringify(manifest))
 const issuer={event,key,code:'123',page,status:'open',inventoryChecked:true,listingHash:sha('table'),
  references:[{id:'notice',sha256:h,kind:'notice',controlling:true,locator:page}]}
 write('issuer.json',JSON.stringify(issuer))
 const matrix=JSON.parse(execFileSync('python3',['-I','scripts/revisions.py',folder],{input:JSON.stringify(issuer)}))
 const c={...context,matrix}
 const input={context:c,alternatives:['direct','partner'].map(path=>{
  const o=JSON.parse(JSON.stringify(option(path)).replaceAll(revision,matrix.revision))
  o.evidence.quoteHash=sha(path)
  return reviewed(o,c)
 })}
 const run=()=>compareLocal(folder,input)
 assert.equal(compareLocal(undefined,input).modeled.length,0)
 mkdirSync(join(folder,'quotes'))
 write('quotes/'+sha('direct'),'direct')
 const partner='quotes/'+sha('partner')
 write(partner,'partner')
 assert.equal(run().modeled.length,2)
 // One paid release. The same buyer prices apply to both paths, without
 // reusing probabilities or adding the two alternatives.
 const grid={verified:true,source:'notice',currency:'USD',evidence:'private schedule',
  decimals:4,extension:'half up',prices:['2.2850','4.2150']}
 const stress=(rule=grid,change={},mutate=()=>{})=>{
  const ctx={...c,release:99,priceGrid:rule}
  const alternatives=input.alternatives.map(raw=>{
   const o=structuredClone(raw)
   const {line,plan}=o.scenario,e=o.evidence
   for(const x of [line,line.domestic,line.reference,plan,plan.paidRelease])x.release=99
   const term=JSON.stringify({verified:true,event,revision:matrix.revision,lineId:'L1',at:ctx.reviewedAt,
    route:e.route,path:e.path,partner:e.partner,bidder:e.bidder,quoteHash:e.quoteHash,
    fixedAcrossPrices:true,prices:rule.prices,baseline:reviewDigest(ctx,o),
    additionalDeliveredCents:e.partner?600:100,additionalMinutes:10,evidence:'private stress',...change})
   e.stress={hash:sha(term)}
   write('quotes/'+sha(term),term)
   mutate(o)
   return reviewed(o,ctx)
  })
  return {context:ctx,alternatives}
 }
 const sensitivity=(x=stress(),at=c.reviewedAt)=>sensitivityLocal(folder,x,at)
 const report=sensitivity()
 assert.deepEqual(report.held,[])
 assert.equal(report.release,false)
 assert.equal(report.reviewRequired,true)
 assert.doesNotMatch(JSON.stringify(report),/private|Factory|Bidder|quote A|Bps|probability|Depot A/)
 const [direct,via]=report.conditional
 assert.equal(direct.minutes,190)
 assert.equal(direct.cashRoomCents,300)
 assert.equal(via.cashRoomCents,-200)
 assert.equal(direct.points[0].extendedCents,22622)
 assert.equal(direct.points[0].netCents,-78)
 assert.equal(direct.points[0].centsPerHour,-25)
 assert.equal(direct.points[1].marginRoomCents,Math.floor(41729/2)-21100)
 assert.equal(via.points[1].netCents,direct.points[1].netCents-500)
 assert.equal(sensitivity(stress({...grid,extension:'truncate'})).conditional[0].points[0].extendedCents,22621)
 for(const change of [{prices:['1.1111','1.1111']},{prices:[1.2,'2.3400']},{decimals:3},{verified:false},
  {source:'unknown'},{extension:'unknown'},{currency:'CAD'}])assert.equal(sensitivity(stress({...grid,...change})).conditional.length,0)
 for(const change of [{at:'yesterday'},{additionalMinutes:-1},{additionalDeliveredCents:null},
  {verified:false},{fixedAcrossPrices:false},{prices:grid.prices.toReversed()},{lineId:'other'}])
  assert.equal(sensitivity(stress(grid,change)).conditional.length,0)
 assert.equal(sensitivity(stress(grid,{},o=>o.scenario.plan.pursuitMinutes++)).conditional.length,0)
 assert.equal(sensitivity(stress(),c.deadline).conditional.length,0)
 // The signed-off local stress original must describe each price explicitly.
 const variable={fixedAcrossPrices:false,additionalDeliveredCents:undefined,additionalMinutes:undefined,
  points:grid.prices.map((price,i)=>({price,verified:true,evidence:'private worksheet '+i,
   additionalDeliveredCents:i?1200:0,additionalMinutes:i?60:0}))}
 const varying=sensitivity(stress(grid,variable))
 assert.deepEqual(varying.held,[])
 assert.equal(varying.release,false)
 assert.doesNotMatch(JSON.stringify(varying),/private|worksheet|probability|Bps/)
 const v=varying.conditional[0]
 assert.equal(v.fixedAcrossPrices,false)
 assert.ok(!('minutes' in v)&&!('cashRoomCents' in v))
 assert.deepEqual(v.points.map(p=>[p.minutes,p.deliveredCents,p.cashRoomCents,p.netCents,p.centsPerHour]),
  [[180,21000,400,22,7],[240,22200,-800,17929,4482]])
 const [low,high]=variable.points
 for(const change of [{fixedAcrossPrices:true},{additionalMinutes:0},{additionalDeliveredCents:0},
  {points:[low]},{points:[high,low]},{points:[low,low]},{points:[low,high,low]},
  ...[{verified:false},{evidence:' '},{price:4.215},{additionalMinutes:-1},{additionalDeliveredCents:1.1},
      {additionalMinutes:Number.MAX_SAFE_INTEGER},{additionalDeliveredCents:Number.MAX_SAFE_INTEGER},
      {odds:1}].map(p=>({points:[low,{...high,...p}]}))]){
  const rejected=sensitivity(stress(grid,{...variable,...change}))
  assert.equal(rejected.conditional.length,0)
  assert.equal(rejected.held.length,2)
 }
 // Review the whole dated price grid or hold the path. Actual lender
 // schedules remain on the separate cashFlow model.
 const dated={...grid,settleThrough:'2027-02-28'}
 const timed={...variable,points:variable.points.map((p,i)=>({...p,settlement:{
  verified:true,evidence:'private payment review',price:p.price,source:'notice',
  basis:'single full USD receipt, own cash',availableCents:i?2000:22599,
  pursuitOn:'2026-12-22',supplierOn:i?'2027-02-02':'2027-01-01',returnOn:'2027-01-31',
  collectedOn:'2027-01-31',receiptCents:i?41729:22622}}))}
 const timedReport=sensitivity(stress(dated,timed))
 assert.equal(timedReport.release,false)
 assert.deepEqual(timedReport.held,[])
 assert.doesNotMatch(JSON.stringify(timedReport),/private|quote A|Bidder|Factory|probability|Bps/)
 const [a,b]=timedReport.conditional[0].points
 assert.equal(a.totalOutCents,22600)
 assert.ok(!('cashRequiredCents' in a)&&!('cashRoomCents' in a))
 assert.deepEqual(a.settlement,{until:dated.settleThrough,collectedOn:'2027-01-31',availableCents:22599,
  peakCents:22600,cashRoomCents:-1,shortOn:'2027-01-31',shortfallCents:1,
  exposureCentDays:1500*10+22500*30,endingCashCents:22621})
 assert.equal(b.totalOutCents,23800)
 assert.deepEqual(b.settlement,{until:dated.settleThrough,collectedOn:'2027-01-31',availableCents:2000,
  peakCents:1600,cashRoomCents:400,shortOn:null,shortfallCents:0,exposureCentDays:1500*40,endingCashCents:19929})
 const [early,later]=timed.points
 // A supplier deposit, balance on collection day and later delivery
 // charge. Each debit and each expense must reconcile independently.
 const debit=(id,on,cents,allocations)=>({verified:true,evidence:'private schedule',id,on,cents,allocations})
 const deposit=debit('A','2027-01-01',6000,{goods:6000})
 const balance=debit('B','2027-01-31',14500,{goods:14000,freight:500})
 const final=debit('C','2027-02-02',1700,{delivery:500,increment:1200})
 const split=(supplierDebits,extra={})=>({...timed,points:[early,{...later,
  settlement:{...later.settlement,supplierOn:undefined,supplierDebits,...extra}}]})
 const splitReport=sensitivity(stress(dated,split([final,deposit,balance])))
 assert.deepEqual(splitReport.held,[])
 assert.equal(splitReport.release,false)
 assert.doesNotMatch(JSON.stringify(splitReport),/private|supplierDebits|allocations|probability|Bps/)
 for(const route of splitReport.conditional){
  const point=route.points[1]
  assert.deepEqual(point,{...b,settlement:{...b.settlement,peakCents:22100,cashRoomCents:-20100,
   shortOn:'2027-01-01',shortfallCents:20100,exposureCentDays:1500*10+7500*30}})
 }
 const sameDay=[deposit,balance,final].map(d=>({...d,on:later.settlement.supplierOn}))
 assert.deepEqual(sensitivity(stress(dated,split(sameDay))),timedReport)
 for(const change of [{verified:false},{id:'A'},{evidence:''},{cents:1699},{on:'2027-02-29'},
  {on:'2026-12-31'},{on:'2027-03-01'},{feeCents:0},{allocations:{delivery:501,increment:1199}},
  {allocations:{goods:500,increment:1200}},{allocations:{sample:500,increment:1200}},
  {allocations:{delivery:500,increment:1200,duty:0}},{allocations:{delivery:499.5,increment:1200.5}}]){
  const bad=sensitivity(stress(dated,split([deposit,balance,{...final,...change}])))
  assert.equal(bad.conditional.length,0)
  assert.equal(bad.held.length,2)
 }
 for(const terms of [split([]),split([deposit,balance]),split([deposit,balance,final],{supplierOn:final.on}),
  split([deposit,balance,final,final]),split([deposit,balance,{...final,cents:500,allocations:{delivery:500}}])])
  assert.equal(sensitivity(stress(dated,terms)).conditional.length,0)
 for(const change of [{availableCents:23001},{availableCents:-1},{availableCents:0.5},
  {supplierOn:'2026-12-31'},{supplierOn:'2027-03-01'},{collectedOn:'2027-01-30'},{collectedOn:'2027-02-29'},
  {collectedOn:'2027-03-01'},{returnOn:'2027-01-30'},{pursuitOn:'2026-12-27'},{receiptCents:41728},
  {basis:'net 30'},{source:'unmatched'},{verified:false},{price:early.price},{evidence:''},{draws:[]}]){
  const x=sensitivity(stress(dated,{...timed,points:[early,{...later,settlement:{...later.settlement,...change}}]}))
  assert.equal(x.conditional.length,0)
  assert.equal(x.held.length,2)
 }
 for(const x of [stress(dated),stress(grid,timed),stress(dated,variable),
  stress(dated,{...timed,points:[early,high]}),stress(dated,{...timed,facility:{}}),
  stress({...dated,settleThrough:'2027-02-30'},timed)])assert.equal(sensitivity(x).conditional.length,0)
 // An installment can cover later expenses, never earlier or same-day debits.
 const first={id:'R1',price:later.price,source:'notice',verified:true,evidence:'private receipt',
  on:'2027-01-31',cents:10000}
 const last={...first,id:'R2',on:'2027-02-05',cents:31729}
 const collect=(buyerReceipts,extra={})=>({...timed,points:[early,{...later,
  settlement:{...later.settlement,basis:'full USD installments, own cash',collectedOn:undefined,buyerReceipts,...extra}}]})
 const paid=sensitivity(stress(dated,collect([last,first])))
 assert.deepEqual(paid.held,[])
 assert.equal(paid.conditional.length,2)
 assert.equal(paid.release,false)
 assert.doesNotMatch(JSON.stringify(paid),/private|buyerReceipts|probability|Bps|R1|R2/)
 for(const path of paid.conditional){
  assert.deepEqual(path.points[1],{...b,settlement:{...b.settlement,collectedOn:last.on,installments:2,
   peakCents:13800,cashRoomCents:-11800,shortOn:'2027-02-02',shortfallCents:11800,
   exposureCentDays:1500*40+13800*3}})
 }
 // The optional downside must remain separate from the paid comparison.
 const reduction=(r,collectedCents)=>({verified:true,evidence:'private downside',id:r.id,on:r.on,
  scheduledCents:r.cents,collectedCents})
 const downside={verified:true,evidence:'private analysis',price:later.price,source:'notice',
  until:dated.settleThrough,rows:[reduction(last,0),reduction(first,5000)]}
 const reduced=(d=downside,rows=[first,last])=>stress(dated,collect(rows,{collectionDownside:d}))
 const analysis=reduced(),loss=sensitivity(analysis)
 assert.equal(loss.release,false)
 assert.doesNotMatch(JSON.stringify(loss),/private|Bps|odds|R1|R2|probability|quoteHash/)
 assert.equal(loss.conditional.length,2)
 for(const x of loss.conditional){
  const {collectionDownside:r,...paidTerms}=x.points[1].settlement
  assert.deepEqual(paidTerms,paid.conditional[x.index].points[1].settlement)
  assert.equal(r.collectedCents,5000)
  assert.equal(r.uncollectedCents,36729)
  assert.equal(r.collectedOn,first.on)
  assert.equal(r.shortfallCents,16800)
  assert.equal(r.netCashCents,-18800)
  assert.equal(r.cashCentsPerHour,Math.floor(-18800*60/x.points[1].minutes))
  assert.equal(r.exposureCentDays,1500*40+18800*26)
  assert.equal(r.endingCashCents,-16800)
 }
 const zero=sensitivity(reduced({...downside,rows:[reduction(first,0),reduction(last,0)]}))
 const none=zero.conditional[0].points[1].settlement.collectionDownside
 assert.equal(none.collectedOn,null)
 assert.equal(none.peakCents,23800)
 assert.equal(none.exposureCentDays,1500*40+1600*2+23800*26)
 const sameReceiptDay={...last,on:first.on}
 const together=sensitivity(reduced({...downside,rows:[reduction(first,500),reduction(sameReceiptDay,22000)]},[first,sameReceiptDay]))
 assert.equal(together.conditional[0].points[1].settlement.collectionDownside.peakCents,1600)
 for(const change of [{source:'other'},{until:first.on},{price:early.price},{verified:false},{evidence:''},
  {recoveryCents:1},{odds:1},{rows:[downside.rows[0]]},{rows:[reduction(last,last.cents),reduction(first,first.cents)]},
  ...[{id:'R1'},{on:first.on},{scheduledCents:1},{verified:false},{evidence:' '},{collectedCents:31730},
      {collectedCents:-1},{collectedCents:0.2},{draws:[]},{probability:1}].map(diff=>({
       rows:[{...downside.rows[0],...diff},downside.rows[1]]}))]){
  assert.equal(sensitivity(reduced({...downside,...change})).conditional.length,0)
 }
 write('quotes/'+analysis.alternatives[0].evidence.stress.hash,'changed downside')
 assert.deepEqual(sensitivity(analysis).conditional.map(x=>x.index),[1])
 // Full collection delayed without changing the paid schedule or inferring recovery.
 const late=(r,receivedOn)=>({verified:true,evidence:'private timing',id:r.id,on:r.on,scheduledCents:r.cents,receivedOn})
 const delay={...downside,rows:[late(last,last.on),late(first,'2027-02-02')]}
 const deferred=(d=delay,extra={})=>stress(dated,collect([last,first],{collectionDelay:d,...extra}))
 const scenario=deferred(),result=sensitivity(scenario)
 assert.equal(result.release,false)
 assert.deepEqual(result.held,[])
 assert.equal(result.conditional.length,2)
 assert.doesNotMatch(JSON.stringify(result),/private|R1|R2|probability|Bps|quoteHash/)
 for(const path of result.conditional){
  const {collectionDelay:r,...terms}=path.points[1].settlement
  assert.deepEqual(terms,paid.conditional[path.index].points[1].settlement)
  assert.deepEqual(r,{...terms,delayedCents:10000,delayCentDays:20000,
   peakCents:23800,cashRoomCents:-21800,shortfallCents:21800,
   exposureCentDays:1500*40+1600*2+13800*3})
 }
 const coincident=sensitivity(deferred({...delay,rows:[late(first,last.on),late(last,last.on)]}))
 assert.equal(coincident.conditional[0].points[1].settlement.collectionDelay.exposureCentDays,1500*40+1600*2+23800*3)
 const boundary=sensitivity(deferred({...delay,rows:[late(first,dated.settleThrough),late(last,last.on)]}))
 const moved=boundary.conditional[0].points[1].settlement.collectionDelay
 assert.equal(moved.collectedOn,dated.settleThrough)
 assert.equal(moved.delayCentDays,280000)
 assert.equal(moved.endingCashCents,19929)
 assert.equal(moved.exposureCentDays,1500*40+1600*2+23800*3)
 for(const change of [{price:early.price},{source:'other'},{until:first.on},{verified:false},{evidence:' '},
  {draws:[]},{probability:1},{rows:[late(last,last.on)]},{rows:[late(last,last.on),late(first,first.on)]},
  ...[{id:first.id},{on:first.on},{scheduledCents:10000},{evidence:''},{verified:false},{receivedOn:'2027-02-04'},
      {receivedOn:'2027-02-29'},{receivedOn:'2027-03-01'},{receivedOn:null},{collectedCents:1},
      {facility:{}},{recoveryCents:0}].map(diff=>({rows:[{...delay.rows[0],...diff},delay.rows[1]]}))])
  assert.equal(sensitivity(deferred({...delay,...change})).conditional.length,0)
 assert.equal(sensitivity(deferred(delay,{collectionDownside:downside})).conditional.length,0)
 assert.equal(sensitivity(stress({...dated,collectionDelay:delay},timed)).conditional.length,0)
 write('quotes/'+scenario.alternatives[0].evidence.stress.hash,'changed timing')
 assert.deepEqual(sensitivity(scenario).conditional.map(x=>x.index),[1])
 // Explicit dated cash receipts under a loss cap, without netting installments.
 const part=(id,installment,receivedOn,cents)=>({id,installment,receivedOn,cents,verified:true,evidence:'private tranche'})
 const p1=part('T1','R1',first.on,1001),p2=part('T2','R1','2027-02-02',3999)
 const p3=part('T3','R2',dated.settleThrough,10000)
 // Delay alone requires every scheduled cent, even on rows paid on time.
 const fullTiming=(r,tranches)=>({...late(r,undefined),tranches})
 const a2={...p2,cents:8999},z2=part('T4','R2',last.on,21729)
 const slices=(a=[a2,p1],z=[p3,z2])=>({...delay,rows:[fullTiming(first,a),fullTiming(last,z)]})
 const stagedDelay=deferred(slices()),splitPaid=sensitivity(stagedDelay)
 assert.equal(splitPaid.release,false)
 assert.deepEqual(splitPaid.held,[])
 assert.equal(splitPaid.conditional.length,2)
 assert.doesNotMatch(JSON.stringify(splitPaid),/private|R1|R2|T1|T2|T3|T4|quoteHash|tranches/)
 for(const path of splitPaid.conditional){
  const {collectionDelay:r,...terms}=path.points[1].settlement
  assert.deepEqual(terms,paid.conditional[path.index].points[1].settlement)
  assert.deepEqual(r,{...terms,trancheCount:4,delayedCents:18999,delayCentDays:8999*2+10000*23,
   collectedOn:dated.settleThrough,peakCents:22799,cashRoomCents:-20799,shortfallCents:20799,
   exposureCentDays:1500*40+599*2+13800*3})
 }
 const onTime={...p1,cents:first.cents},lastFull={...z2,cents:last.cents}
 const pairedCredits=sensitivity(deferred(slices([{...onTime,receivedOn:last.on}],[lastFull])))
 assert.equal(pairedCredits.conditional[0].points[1].settlement.collectionDelay.exposureCentDays,1500*40+1600*2+23800*3)
 for(const d of [slices([onTime],[lastFull]),slices([]),slices(null),slices([p1,a2,a2]),
   slices([{...onTime,cents:9999}],[{...lastFull,cents:31730}]),
   slices([onTime],[{...lastFull,id:onTime.id,receivedOn:dated.settleThrough}]),
   slices(Array.from({length:25},(_,i)=>part('N'+i,'R1',last.on,400))),
   {...delay,rows:[fullTiming(first,[p1,a2]),late(last,last.on)]},
   {...delay,rows:[{...fullTiming(first,[p1,a2]),receivedOn:last.on},fullTiming(last,[lastFull])]},
   ...[{verified:false},{evidence:''},{installment:'R2'},{cents:8998},{cents:8999.1},
      {receivedOn:'2027-01-30'},{receivedOn:'2027-02-29'},{receivedOn:'2027-03-01'},
      {collectedCents:8999},{recoveryCents:1},{facility:{}}].map(diff=>slices([p1,{...a2,...diff}]))])
  assert.equal(sensitivity(deferred(d)).conditional.length,0)
 assert.equal(sensitivity(deferred(slices(),{collectionDownside:downside})).conditional.length,0)
 write('quotes/'+stagedDelay.alternatives[0].evidence.stress.hash,'changed installment timing')
 assert.deepEqual(sensitivity(stagedDelay).conditional.map(x=>x.index),[1])
 const tranches=(a=[p2,p1],z=[p3])=>({...downside,rows:[
  {...reduction(first,5000),tranches:a},{...reduction(last,10000),tranches:z}]})
 const chunked=reduced(tranches()),splitLoss=sensitivity(chunked)
 assert.equal(splitLoss.release,false)
 assert.equal(splitLoss.conditional.length,2)
 assert.doesNotMatch(JSON.stringify(splitLoss),/private|R1|R2|T1|T2|T3|quoteHash|probability/)
 for(const path of splitLoss.conditional){
  const {collectionDownside:r,...base}=path.points[1].settlement
  assert.deepEqual(base,paid.conditional[path.index].points[1].settlement)
  assert.equal(r.trancheCount,3)
  assert.equal(r.collectedOn,dated.settleThrough)
  assert.equal(r.delayCentDays,3999*2+10000*23)
  assert.equal(r.peakCents,22799)
  assert.equal(r.shortfallCents,20799)
  assert.equal(r.exposureCentDays,1500*40+599*2+18800*26)
  assert.equal(r.collectedCents,15000)
  assert.equal(r.uncollectedCents,26729)
  assert.equal(r.netCashCents,-8800)
  assert.equal(r.endingCashCents,-6800)
 }
 const same=tranches([p1,{...p2,receivedOn:first.on}],[])
 same.rows[1].collectedCents=0
 assert.deepEqual(sensitivity(reduced(same)).conditional[0].points[1].settlement.collectionDownside,
  {...loss.conditional[0].points[1].settlement.collectionDownside,trancheCount:2,delayCentDays:0})
 for(const d of [tranches([]),tranches(null),tranches([p1,p2,p2]),tranches([p1,p2],[{...p3,id:p1.id}]),
  tranches([{...p1,cents:1000},p2],[{...p3,cents:10001}]),
  {...downside,rows:[tranches().rows[0],reduction(last,0)]},
  ...[{verified:false},{evidence:' '},{installment:'R2'},{id:'T2'},{id:''},{cents:1001.5},{cents:0},
   {receivedOn:'2027-01-30'},{receivedOn:'2027-02-29'},{receivedOn:'2027-03-01'},
   {facility:{}},{recoveryCents:0},{probability:1}].map(diff=>tranches([{...p1,...diff},p2]))])
  assert.equal(sensitivity(reduced(d)).conditional.length,0)
 assert.equal(sensitivity(deferred(delay,{collectionDownside:tranches()})).conditional.length,0)
 write('quotes/'+chunked.alternatives[0].evidence.stress.hash,'changed tranches')
 assert.deepEqual(sensitivity(chunked).conditional.map(x=>x.index),[1])
 const concurrent=sensitivity(stress(dated,collect([first,{...last,on:first.on}])))
 assert.deepEqual(concurrent.conditional[0].points[1].settlement,{...b.settlement,installments:2})
 const splitBoth=sensitivity(stress(dated,collect([first,last],{supplierOn:undefined,supplierDebits:[balance,final,deposit]})))
 assert.deepEqual(splitBoth.conditional[0].points[1].settlement,{...b.settlement,collectedOn:last.on,installments:2,
  peakCents:22100,cashRoomCents:-20100,shortOn:'2027-01-01',shortfallCents:20100,
  exposureCentDays:1500*10+7500*30+12100*2+13800*3})
 const many=Array.from({length:25},(_,i)=>({...first,id:'P'+i,cents:i===24?41705:1}))
 const maximum=many.slice(1)
 maximum[maximum.length-1]={...last,id:'P24',on:dated.settleThrough,cents:41706}
 const endOfTerm=stress(dated,collect(maximum))
 const full=sensitivity(endOfTerm)
 assert.equal(full.conditional[0].points[1].settlement.installments,24)
 assert.equal(full.conditional[0].points[1].settlement.collectedOn,dated.settleThrough)
 write('quotes/'+endOfTerm.alternatives[0].evidence.stress.hash,'changed receipt')
 assert.deepEqual(sensitivity(endOfTerm).conditional.map(x=>x.index),[1])
 for(const bad of [collect([]),collect([{...first,cents:41729}]),collect(many),
  collect([first,last],{collectedOn:first.on}),collect([first,last],{basis:later.settlement.basis}),
  collect([first,last],{receiptCents:41728}),collect([{...first,cents:0},{...last,cents:41729}]),
  collect([{...first,cents:-1},{...last,cents:41730}]),
  ...[{verified:false},{evidence:' '},{id:'R1'},{id:'r2'},{price:early.price},{source:'other'},
   {on:'2027-01-30'},{on:'2027-03-01'},{on:'2027-02-29'},{cents:31728},{cents:31730},
   {cents:31729.5},{odds:1},{financing:true},{deposit:true}].map(change=>collect([first,{...last,...change}]))]){
  const held=sensitivity(stress(dated,bad))
  assert.deepEqual(held.conditional,[])
  assert.equal(held.held.length,2)
 }
 const changedTiming=stress(dated,timed)
 const hashTiming=changedTiming.alternatives[0].evidence.stress.hash
 write('quotes/'+hashTiming,'changed settlement')
 assert.deepEqual(sensitivity(changedTiming).conditional.map(x=>x.index),[1])
 const replaced=stress(grid,variable)
 write('quotes/'+replaced.alternatives[0].evidence.stress.hash,'changed price inputs')
 assert.deepEqual(sensitivity(replaced).conditional.map(r=>r.index),[1])
 const distinct=stress()
 const conflicting=stress()
 const copy=structuredClone(distinct.alternatives[0])
 copy.scenario.line.domestic.packCents++
 const oldTerm=JSON.parse(readFileSync(join(folder,'quotes',copy.evidence.stress.hash)))
 delete copy.evidence.stress
 oldTerm.baseline=reviewDigest(distinct.context,copy)
 const file=JSON.stringify(oldTerm)
 write('quotes/'+sha(file),file)
 copy.evidence.stress={hash:sha(file)}
 conflicting.alternatives.push(reviewed(copy,distinct.context))
 for(const order of [conflicting.alternatives,conflicting.alternatives.toReversed()]){
  const result=sensitivity({...conflicting,alternatives:order})
  assert.deepEqual(result.conditional.map(r=>r.path),['partner'])
  assert.deepEqual(result.held.map(r=>r.status),['resolve quote conflict','resolve quote conflict'])
 }
 // An earlier stress proof, a shared quote or the issuer can disappear
 // when the last stress schedule closes. Preserve unrelated paths.
 for(const x of [stress(),stress(dated,timed),deferred()]){
  const [first,last]=x.alternatives.map(o=>o.evidence.stress.hash)
  const trigger=readFileSync(join(folder,'quotes',last))
  x.alternatives.splice(1,0,structuredClone(x.alternatives[0]))
  const inspect=()=>sensitivity(x)
  assert.deepEqual(inspect().conditional.map(r=>r.index),[0,1,2])
  duringClose(inspect,trigger,'quotes/'+first,[2],true)
  duringClose(inspect,trigger,'quotes/'+sha('direct'),[2])
  duringClose(inspect,trigger,'quotes/'+last,[0,1])
  duringClose(inspect,trigger,h+'.pdf',[],true)
  duringClose(inspect,trigger,'manifest.json',[])
 }
 const lastConflict=readFileSync(join(folder,'quotes',conflicting.alternatives[2].evidence.stress.hash))
 duringClose(()=>sensitivity(conflicting),lastConflict,'quotes/'+sha('direct'),[1],true)
 const stale=stress()
 write('quotes/'+stale.alternatives[0].evidence.stress.hash,'changed terms')
 assert.deepEqual(sensitivity(stale).conditional.map(r=>r.index),[1])
 stale.context.priceGrid={...grid,extension:'truncate'}
 assert.equal(sensitivity(stale).conditional.length,0)

 const f=JSON.parse(JSON.stringify(financed()).replaceAll(revision,matrix.revision))
 f.evidence.quoteHash=sha('direct')
 f.scenario.plan.cashFlow.facility.hash=sha('terms')
 const capital={...horizon,matrix}
 const cash=()=>compareLocal(folder,{context:capital,alternatives:[reviewed(f,capital)]})
 assert.equal(cash().modeled.length,0)
 write('quotes/'+sha('terms'),'terms')
 assert.equal(cash().modeled.length,1)
 duringClose(cash,'terms','quotes/'+sha('terms'),[])
 write('quotes/'+sha('terms'),'substituted')
 assert.equal(cash().modeled.length,0)
 const multiple=JSON.parse(JSON.stringify(separatelySourced()).replaceAll(revision,matrix.revision))
 multiple.evidence.quoteHash=sha('allocation')
 const localLots=()=>compareLocal(folder,{context:capital,alternatives:[reviewed(multiple,capital)]})
 write('quotes/'+sha('allocation'),'allocation')
 for(const name of ['original 0','original 1']){
  assert.equal(localLots().modeled.length,0)
  write('quotes/'+sha(name),name)
 }
 assert.equal(localLots().modeled.length,1)
 addLimits(multiple)
 assert.equal(localLots().modeled.length,0)
 write('quotes/'+sha('capacity 0'),'capacity 0')
 assert.equal(localLots().modeled.length,0)
 write('quotes/'+sha('capacity 1'),'capacity 1')
 assert.equal(localLots().modeled.length,1)
 write('quotes/'+sha('capacity 1'),'changed')
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('capacity 1'),'capacity 1')
 perishable(multiple)
 assert.equal(localLots().modeled.length,0)
 for(const name of ['inventory 0','inventory 1'])write('quotes/'+sha(name),name)
 assert.equal(localLots().modeled.length,1)
 write('quotes/'+sha('inventory 1'),'changed')
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('inventory 1'),'inventory 1')
 capital.expiryTreatment='priced removal'
 removal(multiple)
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('pickup'),'pickup')
 assert.equal(localLots().modeled.length,1)
 write('quotes/'+sha('pickup'),'changed')
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('pickup'),'pickup')
 capital.storageTreatment='priced overnight per lot'
 stored(multiple)
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 for(const v of ['storage 0','storage 1'])write('quotes/'+sha(v),v)
 assert.equal(localLots().modeled.length,1)
 write('quotes/'+sha('storage 1'),'other')
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('storage 1'),'storage 1')
 periodic(multiple)
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('calendar A'),'calendar A')
 assert.equal(localLots().modeled.length,1)
 write('quotes/'+sha('calendar A'),'changed')
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('calendar A'),'calendar A')
 capital.handlingTreatment='incremental per lot movement'
 handled(multiple)
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 for(const v of ['handling 0','handling 1'])write('quotes/'+sha(v),v)
 assert.equal(localLots().modeled.length,1)
 write('quotes/'+sha('handling 1'),'other')
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('handling 1'),'handling 1')
 const separate=structuredClone(multiple)
 prepaid(multiple,0,'shipping')
 capital.handlingTreatment=prepaidContext.handlingTreatment
 assert.equal(localLots().modeled.length,1)
 const mixed={...mixedContext,matrix}
 const both={context:mixed,alternatives:[mixedOption(separate,mixed),mixedOption(distinctOffer(multiple,write),mixed)]}
 const combined=()=>compareLocal(folder,both)
 assert.equal(combined().modeled.length,2)
 // During the last quote close, withdraw or replace an earlier
 // original. Even identical replacement bytes need fresh local review.
 function duringClose(compare,trigger,name,expected,withdraw=false){
  const target=join(folder,name),saved=readFileSync(target)
  const open=fs.openSync,close=fs.closeSync
  let fd,changed=false
  const opened=t.mock.method(fs,'openSync',function(path,...args){
   const n=open.call(this,path,...args)
   if(path===join(folder,'quotes',sha(trigger)))fd=n
   return n
  })
  const closed=t.mock.method(fs,'closeSync',function(n){
   const result=close.call(this,n)
   if(n===fd&&!changed){
    changed=true
    if(withdraw)rmSync(target)
    else{
     writeFileSync(target+'.next',saved)
     fs.renameSync(target+'.next',target)
    }
   }
   return result
  })
  try{
   syncBuiltinESMExports()
   const result=compare()
   assert.equal(changed,true)
   assert.deepEqual((result.modeled??result.conditional).map(r=>r.index),expected,name)
   const statuses=name.startsWith('quotes/')?result.held?
    ['verify local quote bytes','verify sensitivity inputs','resolve quote conflict']:['verify local quote bytes']:['refresh local issuer matrix']
   const denied=result.unranked??result.held
   assert.ok(denied.length&&denied.every(r=>statuses.includes(r.status)))
   if(result.held)assert.equal(result.release,false)
   assert.doesNotMatch(JSON.stringify(result),/local-review-|quotes\/|alternative\.next/)
  }finally{
   opened.mock.restore();closed.mock.restore();syncBuiltinESMExports()
   writeFileSync(target,saved)
  }
 }
 for(const name of ['allocation alternative','original 0 alternative','capacity 0 alternative','calendar A alternative',
  'handling 0 alternative','inventory 0 alternative','storage 0 alternative','pickup alternative']){
  duringClose(combined,'handling 0','quotes/'+sha(name),[0],name.startsWith('inventory'))
 }
 duringClose(combined,'handling 0','quotes/'+sha('original 1'),[],true)
 duringClose(combined,'handling 0',h+'.pdf',[])
 duringClose(combined,'handling 0','attempt.json',[],true)
 duringClose(run,'partner','quotes/'+sha('direct'),[1])
 assert.equal(combined().modeled.length,2)
 write('quotes/'+sha('handling 0 alternative'),'substituted')
 assert.deepEqual(combined().modeled.map(x=>x.index),[0])
 assert.equal(combined().unranked[0].status,'verify local quote bytes')
 write('quotes/'+sha('original 0'),'substituted')
 assert.equal(localLots().unranked[0].status,'verify local quote bytes')
 write(partner,'changed')
 const changed=run()
 assert.deepEqual(changed.modeled.map(x=>x.index),[0])
 assert.equal(changed.unranked[0].status,'verify local quote bytes')
 rmSync(join(folder,partner))
 write('alias','partner')
 symlinkSync(join(folder,'alias'),join(folder,partner))
 assert.equal(run().modeled.length,1)
 assert.doesNotMatch(JSON.stringify(run()),/alias|local-review-|Factory|example.org|quote A/)
 write('issuer.json',JSON.stringify({...issuer,listingHash:sha('different listing')}))
 assert.equal(run().modeled.length,0)
 write('issuer.json',JSON.stringify(issuer))
 write(h+'.pdf','broken')
 assert.equal(run().modeled.length,0)
 write(h+'.pdf','issuer')
 write('attempt.json','{}')
 assert.equal(run().modeled.length,0)
})

test('award without an order loses committed capital net of recovery and counts award labor once',()=>{
 const commitment={...plan.paidRelease,quote:plan.quote,lowBps:2000,highBps:4000,minutes:60,
  committedCents:10000,recoveryCents:2000,committedOn:'2026-12-31',balanceOn:'2027-01-01',
  collectedOn:'2027-02-01',recoveredOn:'2027-01-10',evidence:'synthetic award and payment evidence'}
 const evaluate=c=>rank([{...sample,plan:{...plan,commitment:c}}])
 const [x]=evaluate(commitment).modeled
 assert.equal(x.awardOnlyNetCents,-9500)
 assert.equal(x.paidInventoryCentDays,10000*32+11000*31)
 assert.equal(x.awardOnlyInventoryCentDays,10000*10)
 assert.equal(x.breakEvenBps,null)
 assert.ok(x.points.every(p=>p.paidBps<=p.awardBps))
 assert.ok(x.points.some(p=>p.paidBps===2000&&p.awardBps===2000))
 assert.ok(x.points.some(p=>p.paidBps===4000&&p.netCents===6900))
 assert.equal(x.conservativeCentsPerHour,-1125)
 for(const change of [{committedCents:21001},{recoveryCents:10001},{quote:'other'},{minutes:null},
  {lowBps:100,highBps:900},{collectedOn:'2027-02-29'},{balanceOn:'2026-12-31'},{path:'partner'},{verified:false}]){
  assert.equal(evaluate({...commitment,...change}).unranked[0].status,'verify commitment')
 }
 assert.equal(evaluate(null).modeled.length,0)
})

const horizon={...context,cashUntil:'2027-02-04'}
const cashReview=o=>compareOptions([reviewed(o,horizon)],horizon)
function phased(){
 const o=option()
 const {line,plan}=o.scenario
 delete plan.paidRelease
 line.domestic.calendarDays=4
 const proof={verified:true,evidence:'synthetic terms'}
 const amount=(on,cents)=>({...proof,on,cents})
 const release=(id,on,units,receipts,unpaidCents)=>({...proof,id,on,units,receipts,unpaidCents})
 const loss={...proof,bps:5000,purchase:false,extraMinutes:0,finance:[],financeCents:0,payments:[],releases:[]}
 const win={...proof,bps:4000,purchase:true,extraMinutes:20,finance:[amount('2027-01-10',200)],financeCents:200,
  payments:[amount('2027-01-01',10000),amount('2027-01-15',11000)],
  releases:[release('first','2027-01-05',50,[amount('2027-01-10',10000),amount('2027-01-20',11050)],0),
   release('second','2027-01-15',50,[amount('2027-02-02',21050)],0)]}
 const partial={...win,bps:1000,extraMinutes:60,releases:[release('first','2027-01-05',50,[],21050)]}
 plan.cashFlow={...basis,...proof,revision,path:plan.path,route:plan.route,quote:plan.quote,asOf:line.asOf,
  order:line.order,requiredBy:line.requiredBy,reference:line.reference.evidence,
  stockOn:'2027-01-05',pursuitOn:line.asOf,returnOn:'2027-02-03',until:'2027-02-04',outcomes:[loss,win,partial]}
 return o
}
test('single purchase funds split releases without credit for failed collections or excess stock',()=>{
 const o=phased()
 const [x]=cashReview(o).modeled
 const [loss,win,partial]=x.outcomes
 assert.equal(loss.netCents,-1500)
 assert.equal(win.netCents,19300)
 assert.equal(win.peakCents,12700)
 assert.equal(win.inventoryEachDays,1200*10)
 assert.equal(win.remainingEach,0)
 assert.equal(partial.remainingEach,1200)
 assert.equal(partial.inventoryEachDays,1200*30)
 assert.equal(partial.netCents,-22800)
 assert.equal(partial.unpaidCents,21050)
 assert.equal(x.expectedNetCents,4690)
 assert.equal(x.conservativeCentsPerHour,2100)
 assert.doesNotMatch(JSON.stringify(x),/synthetic|quote A|Depot|first/)
 const approved=reviewed(o,horizon)
 o.scenario.plan.cashFlow.outcomes[1].extraMinutes++
 assert.equal(compareOptions([approved],horizon).unranked[0].status,'renew review')
})
test('debits precede same-day receipts, gaps block ranking even on a low-probability path',()=>{
 const {scenario:s}=phased()
 s.plan.availableCents=12700
 const [x]=rank([s]).unranked
 assert.equal(x.status,'cash shortfall')
 assert.equal(x.outcomes[2].shortOn,'2027-01-15')
 assert.equal(x.outcomes[2].shortfallCents,10100)
 const [loss,win]=s.plan.cashFlow.outcomes
 win.bps=5000
 s.plan.cashFlow.outcomes=[loss,win]
 assert.equal(rank([s]).modeled[0].cashAtRiskCents,12700)
 win.releases[0].receipts[0].on='2027-01-15'
 assert.equal(rank([s]).unranked[0].outcomes[1].peakCents,22700)
})
test('no inferred weights, free financing, unverified shipments or receipt overstatement',()=>{
 for(const change of [
  (f,w)=>w.bps++,(f,w)=>w.payments.pop(),(f,w)=>w.finance.pop(),(f,w)=>w.releases[0].receipts[0].cents++,
  (f,w)=>w.releases[1].id='first',(f,w)=>w.releases[1].units++,(f,w)=>w.releases[1].verified=false,
  (f,w)=>w.releases[1].receipts[0].on='2027-01-10',f=>f.returnOn='2027-02-29',f=>f.stockOn='2027-01-02',
  f=>f.reference='other',f=>f.path='partner',f=>f.quote='wrong',f=>f.outcomes[2].releases[0].unpaidCents=0,
  (f,w,p)=>p.paidRelease={},(f,w,p)=>p.commitment={},(f,w)=>w.finance[0].evidence='',
  (f,w)=>w.extraMinutes=Number.MAX_SAFE_INTEGER]){
  const o=phased(),p=o.scenario.plan,f=p.cashFlow
  change(f,f.outcomes[1],p)
  assert.equal(cashReview(o).unranked[0].status,'verify cash schedule')
 }
})
test('comparison cannot mix different horizons, probability bases or orders before the bid',()=>{
 const o=phased()
 assert.equal(compareOptions([reviewed(o)]).unranked[0].status,'verify cash horizon')
 assert.equal(cashReview(option()).unranked[0].status,'verify cash horizon')
 o.scenario.plan.cashFlow.until='2027-02-05'
 assert.equal(cashReview(o).unranked[0].status,'verify cash horizon')
 const c={...horizon,deadline:'2027-01-02T00:00:00Z'}
 assert.equal(compareOptions([reviewed(phased(),c)],c).unranked[0].status,'verify cash horizon')
})

function splitLots(){
 const o=phased(),{line,plan}=o.scenario,f=plan.cashFlow,q=line.domestic
 const lot=(id,order,stockOn,packCents,pack,freight)=>({id,order,stockOn,
  quote:{...q,evidence:'schedule '+id,release:50,expires:order,pack,packCents,costedPacks:20,
   costs:{...q.costs,freight:cost(freight),delivery:cost(0),sample:cost(id==='A'?500:0),bid:cost(id==='A'?1000:0)}}})
 line.domestic={...basis,revision,independent:true,currency:'USD',evidence:plan.quote,
  lots:[lot('A','2027-01-01','2027-01-05',500,61,0),lot('B','2027-01-10','2027-01-14',530,60,400)]}
 delete f.stockOn
 for(const [i,w] of f.outcomes.entries()){
  delete w.purchase
  w.purchases=[[],['A','B'],['A']][i]
  w.payments=w.payments.slice(0,w.purchases.length).map((p,j)=>({...p,lot:w.purchases[j]}))
 }
 return o
}
test('independent lot terms reconcile per purchase, charge pursuit once and carry excess until horizon',()=>{
 const o=splitLots(),[x]=cashReview(o).modeled
 const [loss,win,partial]=x.outcomes
 assert.equal(loss.netCents,-1500)
 assert.equal(win.netCents,19300)
 assert.equal(win.remainingEach,20)
 assert.equal(win.inventoryEachDays,20*30+1200)
 assert.equal(partial.remainingEach,20)
 assert.equal(partial.netCents,-11800)
 assert.equal(x.expectedNetCents,5790)
 assert.equal(x.cashAtRiskCents,12700)
 assert.doesNotMatch(JSON.stringify(x),/schedule A|Depot A|synthetic/)
 for(const change of [
  (a,b,w)=>w.payments[1].lot='A',(a,b,w)=>w.releases[1].on='2027-01-13',
  (a,b,w)=>w.purchases.push('A'),(a,b,w)=>w.payments[1].on='2027-01-09',
  (a,b)=>b.quote.expires='2027-01-09',(a,b)=>b.quote.calendarDays=5,
  (a,b)=>b.quote.sku='other',(a,b)=>b.quote.release=49,(a,b)=>b.quote.minimumPacks=21,
  (a,b)=>b.quote.costs.freight=cost(0),(a,b)=>b.quote.evidence=a.quote.evidence,
  (a,b)=>b.quote.buyerPack=23,(a,b)=>b.id=a.id]){
  const alt=splitLots(),s=alt.scenario
  change(...s.line.domestic.lots,s.plan.cashFlow.outcomes[1])
  assert.equal(cashReview(alt).modeled.length,0)
 }
})
function financed(){
 const o=splitLots(),p=o.scenario.plan,f=p.cashFlow
 const proof={verified:true,evidence:'private facility terms'}
 f.facility={...proof,borrower:context.bidder,eligible:true,hash:'6'.repeat(64),path:p.path,route:p.route,
  revision,quote:p.quote,terms:'USD simple bullet per draw ceiling',limitCents:10000,annualBps:1000,dayBasis:365,
  from:'2026-12-30',lastDraw:'2027-01-15',due:'2027-02-03'}
 for(const x of f.outcomes)x.draws=[]
 const win=f.outcomes[1]
 win.draws=[{...proof,id:'d1',on:'2026-12-31',cents:6000},{...proof,id:'d2',on:'2027-01-12',cents:4000}]
 // 34 and 22 days, rounded up independently to 56 and 25 cents.
 win.financeCents+=81
 return o
}
test('only available draws offset cash, repay in full and count interest without inflating proceeds',()=>{
 const o=financed(),[x]=cashReview(o).modeled,w=x.outcomes[1]
 assert.equal(w.netCents,19300-81)
 assert.equal(w.interestCents,81)
 assert.equal(w.drawnCents,10000)
 assert.equal(w.peakCents,5700)
 assert.equal(w.timeline.at(-1).principalCents,0)
 assert.equal(w.timeline.find(t=>t.on==='2027-02-03').outCents,10181)
 assert.equal(w.collectedCents,42100)
 assert.doesNotMatch(JSON.stringify(x),/facility terms|Bidder/)
 for(const change of [(f,w)=>w.draws[0].verified=false,(f,w)=>w.draws[1].id='d1',
  (f,w)=>w.financeCents--,f=>f.limitCents--,f=>f.eligible=false,f=>f.borrower='Factory',
  f=>f.lastDraw='2027-01-10',f=>f.from='2027-01-01',f=>f.due='2027-02-05',
  f=>f.terms='revolving',f=>f.quote='new',f=>f.path='partner',f=>f.hash=null]){
  const a=financed(),flow=a.scenario.plan.cashFlow
  change(flow.facility,flow.outcomes[1])
  assert.equal(cashReview(a).modeled.length,0)
 }
})

function separatelySourced(){
 const o=splitLots(),q=o.scenario.line.domestic
 q.separateQuotes=true
 for(const [i,lot] of q.lots.entries()){
  const {sku,destination,buyerPack,buyerUom,release}=lot.quote
  lot.source={lot:lot.id,order:lot.order,release,quote:lot.quote.evidence,supplier:'Supplier '+i,
   hash:createHash('sha256').update('original '+i).digest('hex'),eligible:true,verified:true,
   eligibility:'vendor reviewed',event,key,revision,lineId:'L1',bidder:context.bidder,
   sku,destination,buyerPack,buyerUom,route:'domestic',path:'direct',interchangeable:true,
   interchangeabilityEvidence:'reviewed spec and buyer permission'}
 }
 return o
}
test('separate quote originals pin allocation, party, SKU, route and interchangeability independently',()=>{
 const o=separatelySourced()
 assert.deepEqual(cashReview(o),cashReview(splitLots()))
 assert.doesNotMatch(JSON.stringify(cashReview(o)),/Supplier|permission|hash|original/)
 for(const change of [
  (s,q)=>delete s.hash,(s,q)=>s.hash=q.lots[0].source.hash,s=>s.hash=o.evidence.quoteHash,
  s=>s.lot='A',s=>s.release++,s=>s.order='2027-01-12',s=>s.quote='schedule A',
  s=>s.verified=false,s=>s.eligible=false,s=>s.supplier='',s=>s.eligibility='',
  s=>s.revision=key,s=>s.event=revision,s=>s.key='other',s=>s.lineId='L2',s=>s.sku='other',
  s=>s.destination='other',s=>s.buyerPack++,s=>s.buyerUom='case change',
  s=>s.route='import',s=>s.path='partner',s=>s.bidder='other',s=>s.partner='Factory',
  s=>s.interchangeable=false,s=>s.interchangeabilityEvidence='',(s,q)=>delete q.separateQuotes,
  (s,q)=>delete q.lots[0].source]){
  const alt=separatelySourced(),q=alt.scenario.line.domestic
  change(q.lots[1].source,q)
  assert.equal(cashReview(alt).modeled.length,0,String(change))
 }
 const reviewedOption=reviewed(o,horizon)
 o.scenario.line.domestic.lots[1].source.supplier='Other'
 assert.equal(compareOptions([reviewedOption],horizon).unranked[0].status,'renew review')
})

function amortizing(){
 const o=financed(),f=o.scenario.plan.cashFlow,w=f.outcomes[1]
 f.facility.terms='USD simple installments per draw period ceiling'
 const payment=(on,principalCents,interestCents)=>({on,principalCents,interestCents,
  verified:true,evidence:'private amortization table'})
 // 10 days on 6000 then 24 on 3000. Second draw has 22 days on 4000.
 w.draws[0].installments=[payment('2027-01-10',3000,17),payment('2027-02-03',3000,20)]
 w.draws[1].installments=[payment('2027-02-03',4000,25)]
 w.financeCents=262
 return o
}
test('installments reduce outstanding principal, require earlier cash and aggregate same-day repayments',()=>{
 const o=amortizing(),[x]=cashReview(o).modeled,w=x.outcomes[1]
 assert.equal(w.interestCents,62)
 assert.equal(w.netCents,19300-62)
 assert.equal(w.peakCents,8717)
 assert.equal(w.timeline.find(t=>t.on==='2027-01-10').principalCents,3000)
 assert.equal(w.timeline.find(t=>t.on==='2027-02-03').repaidCents,7000)
 assert.equal(w.timeline.at(-1).principalCents,0)
 assert.equal(w.collectedCents,42100)
 assert.doesNotMatch(JSON.stringify(x),/amortization|facility terms|Bidder/)
 const s=o.scenario
 s.plan.cashFlow.outcomes=[{...s.plan.cashFlow.outcomes[1],bps:10000}]
 s.plan.availableCents=8716
 const gap=rank([s]).unranked[0]
 assert.equal(gap.status,'cash shortfall')
 assert.equal(gap.outcomes[0].shortOn,'2027-01-10')
 assert.equal(gap.outcomes[0].shortfallCents,1)
})
test('reject ambiguous, altered, missing and excess installments, retain non-revolving limits',()=>{
 for(const change of [
  (a,b)=>a.on='2026-12-31',(a,b)=>a.on=b.on,(a,b)=>b.on='2027-02-04',
  a=>a.principalCents--,a=>a.principalCents++,a=>a.interestCents--,a=>a.evidence='',a=>a.verified=false,
  (a,b,w)=>w.financeCents++,(a,b,w)=>delete w.draws[1].installments,
  (a,b,w)=>w.draws[1].installments=[],(a,b,w)=>w.repayments=[],
  (a,b,w,f)=>f.limitCents=9999,(a,b,w,f)=>f.terms='USD simple bullet per draw ceiling',
  (a,b,w,f,o)=>f.hash=o.evidence.quoteHash]){
  const o=amortizing(),f=o.scenario.plan.cashFlow,w=f.outcomes[1]
  change(...w.draws[0].installments,w,f.facility,o)
  assert.equal(cashReview(o).modeled.length,0,String(change))
 }
 const o=amortizing(),opt=reviewed(o,horizon)
 o.scenario.plan.cashFlow.outcomes[1].draws[0].installments[0].on='2027-01-11'
 assert.equal(compareOptions([opt],horizon).unranked[0].status,'renew review')
})
function addLimits(o){
 const q=o.scenario.line.domestic
 q.supplierLimits=q.lots.map(({source:s},i)=>({
  supplier:s.supplier,event:s.event,key:s.key,revision:s.revision,sku:s.sku,destination:s.destination,
  path:s.path,route:s.route,bidder:s.bidder,lineId:s.lineId,verified:true,evidence:'private capacity',
  maxEach:i?1200:1220,from:'2027-01-01',through:'2027-01-14',quotes:[s.hash],
  hash:createHash('sha256').update('capacity '+i).digest('hex')
 }))
 return o
}
test('capacity is evidence bound, covers all lots and counts excess packs without pooling suppliers',()=>{
 const o=addLimits(separatelySourced())
 assert.deepEqual(cashReview(o),cashReview(splitLots()))
 for(const change of [
  (a,b)=>{a.maxEach--;b.maxEach++},(a,b)=>a.hash=b.hash,(a,b)=>a.supplier=b.supplier,
  a=>a.verified=false,a=>a.from='2027-01-02',(a,b)=>b.through='2027-01-13',
  a=>a.quotes=[],a=>a.hash=a.quotes[0],a=>a.path='partner',a=>a.sku='other',
  a=>a.revision='old',a=>a.evidence='',a=>a.maxEach=1220.1,a=>a.event=key,
  (a,b,q)=>q.supplierLimits.pop(),(a,b,q,o)=>a.hash=o.evidence.quoteHash]){
  const x=structuredClone(o),q=x.scenario.line.domestic
  change(...q.supplierLimits,q,x)
  assert.equal(cashReview(x).modeled.length,0,String(change))
 }
 const q=o.scenario.line.domestic
 q.lots[1].source.supplier=q.lots[0].source.supplier
 assert.equal(cashReview(o).modeled.length,0)
 const b=q.supplierLimits.pop(),[a]=q.supplierLimits
 a.quotes.push(...b.quotes)
 a.maxEach=2400
 assert.equal(cashReview(o).modeled.length,0)
 a.maxEach=2420
 assert.deepEqual(cashReview(o),cashReview(splitLots()))
 const approved=reviewed(o,horizon)
 a.maxEach++
 assert.equal(compareOptions([approved],horizon).unranked[0].status,'renew review')
})
function perishable(o=addLimits(separatelySourced())){
 const {line,plan}=o.scenario,f=plan.cashFlow
 f.inventory=line.domestic.lots.map(({source:s,stockOn},i)=>({
  lot:s.lot,supplier:s.supplier,event:s.event,key:s.key,revision:s.revision,sku:s.sku,destination:s.destination,
  buyerPack:s.buyerPack,buyerUom:s.buyerUom,path:s.path,route:s.route,bidder:s.bidder,lineId:s.lineId,
  verified:true,eligible:true,evidence:'shelf life review',each:i?1200:1220,quoteHash:s.hash,stockOn,
  from:stockOn,through:i?'2027-01-15':'2027-01-05',expires:i?'2027-02-05':'2027-01-12',
  hash:createHash('sha256').update('inventory '+i).digest('hex')
 }))
 for(const w of f.outcomes)for(const [i,r] of w.releases.entries())r.allocations=[{lot:i?'B':'A',units:r.units}]
 return o
}
test('release windows apply independently by purchased lot without credit for expired excess',()=>{
 const o=perishable(),[row]=cashReview(o).modeled
 assert.equal(row.expectedNetCents,5790)
 assert.deepEqual(row.outcomes.map(w=>[w.remainingEach,w.expiredEach,w.ineligibleEach]),[[0,0,0],[20,20,20],[20,20,20]])
 assert.doesNotMatch(JSON.stringify(row),/Supplier|shelf life|quoteHash/)
 const approved=reviewed(o,horizon)
 o.scenario.plan.cashFlow.inventory[0].expires=horizon.cashUntil
 assert.equal(compareOptions([approved],horizon).unranked[0].status,'renew review')
 assert.equal(cashReview(o).modeled[0].outcomes[1].expiredEach,0)
})
test('no accidental pooling, double use, stale evidence or missing lot allocations',()=>{
 for(const change of [
  (a,b,f)=>delete f.inventory,(a,b,f)=>f.inventory.pop(),(a,b)=>a.lot=b.lot,
  a=>a.each--,a=>a.verified=false,a=>a.eligible=false,a=>a.revision='old',
  a=>a.from='2027-01-06',a=>a.expires='2027-01-04',a=>a.through='2027-02-30',
  (a,b)=>b.through='2027-01-14',(a,b)=>a.hash=b.hash,a=>a.hash=a.quoteHash,
  (a,b,f,r,q)=>a.hash=q.supplierLimits[0].hash,(a,b)=>a.quoteHash=b.quoteHash,
  (a,b,f,r)=>delete r.allocations,(a,b,f,r)=>r.allocations[0].units--,
  (a,b,f,r)=>r.allocations=[{lot:'B',units:25},{lot:'B',units:25}],
  (a,b,f,r)=>{a.through=a.expires=b.expires;r.allocations=[{lot:'A',units:1},{lot:'B',units:49}]},
  (a,b,f)=>f.outcomes[2].releases[0].allocations[0].lot='B'
 ]){
  const o=perishable(),f=o.scenario.plan.cashFlow
  change(...f.inventory,f,f.outcomes[1].releases[1],o.scenario.line.domestic)
  assert.equal(cashReview(o).modeled.length,0,String(change))
 }
})

function removal(o=perishable()){
 const f=o.scenario.plan.cashFlow,w=f.inventory[0]
 f.disposal=[{lot:w.lot,inventoryHash:w.hash,expires:w.expires,on:'2027-01-13',
  validThrough:'2027-01-14',currency:'USD',basis:'all-in per lot',fixedCents:100,
  eachCents:3,minutes:8,verified:true,evidence:'pickup review',
  hash:createHash('sha256').update('pickup').digest('hex')}]
 return o
}
const disposalContext={...horizon,expiryTreatment:'priced removal'}
const priced=o=>compareOptions([reviewed(o,disposalContext)],disposalContext)
test('expiry removal prices only unused eaches, stops carry and charges pickup once per purchased lot',()=>{
 const [a]=cashReview(perishable()).modeled,[b]=priced(removal()).modeled
 assert.equal(b.expectedNetCents,a.expectedNetCents-80)
 assert.ok(b.conservativeCentsPerHour<a.conservativeCentsPerHour)
 assert.deepEqual(b.outcomes.map(w=>[w.remainingEach,w.expiredEach,w.disposedEach,w.disposalCents,w.disposalMinutes]),
  [[0,0,0,0,0],[0,0,20,160,8],[0,0,20,160,8]])
 for(const i of [1,2]){
  const w=b.outcomes[i],prev=a.outcomes[i]
  assert.equal(w.inventoryEachDays,prev.inventoryEachDays-22*20)
  assert.equal(w.minutes,prev.minutes+8)
  assert.equal(w.timeline.find(r=>r.on==='2027-01-13').outCents,160)
 }
 assert.doesNotMatch(JSON.stringify(b),/pickup review|inventoryHash/)
})
test('no mixing expiry treatments, omitted terms, stale evidence, unsupported fees or salvage',()=>{
 assert.equal(cashReview(removal()).modeled.length,0)
 assert.equal(priced(perishable()).modeled.length,0)
 for(const change of [
  d=>d.currency='EUR',d=>d.on=d.expires,d=>d.on='2027-01-15',d=>d.verified=false,
  d=>d.hash=d.inventoryHash,d=>d.inventoryHash='0'.repeat(64),d=>d.eachCents=-1,
  d=>d.eachCents=Number.MAX_SAFE_INTEGER,d=>d.minutes=1.5,d=>d.salvage=100,
  (d,f)=>f.disposal.push(d),(d,f)=>f.disposal.pop(),(d,f)=>f.inventory[1].expires='2027-01-30',
  (d,f)=>f.outcomes[1].disposalCents=0,(d,f,o)=>d.hash=o.evidence.quoteHash
 ]){
  const o=removal(),f=o.scenario.plan.cashFlow
  change(f.disposal[0],f,o)
  assert.equal(priced(o).modeled.length,0,String(change))
 }
})

import {reviewQuoteResponses,responseDigest,groupQuoteNeeds,requestDigest,quoteOverlap} from '../scripts/review-costs.mjs'
test('shared quote evidence requires independent grants, matched terms, issuer and private bytes for every line',t=>{
 const root=mkdtempSync(join(tmpdir(),'overlap-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const sha=s=>createHash('sha256').update(s).digest('hex')
 const entries=['one','two'].map(name=>{
  const folder=join(root,name)
  mkdirSync(folder)
  mkdirSync(join(folder,'quotes'))
  const write=(n,v)=>writeFileSync(join(folder,n),v)
  const event=sha(name),key=event.slice(0,24),page='https://example.org/'+name,h=sha('issuer')
  write(h+'.pdf','issuer')
  const manifest={event,key,code:name,page,status:'new',documents:[{file:h+'.pdf',size:6,fileName:'notice',sha256:h}]}
  for(const n of ['manifest','attempt'])write(n+'.json',JSON.stringify(manifest))
  const issuer={event,key,code:name,page,status:'open',inventoryChecked:true,listingHash:sha('listing'),
   references:[{id:'notice',sha256:h,kind:'notice',controlling:true,locator:page}]}
  write('issuer.json',JSON.stringify(issuer))
  const matrix=JSON.parse(execFileSync('python3',['-I','scripts/revisions.py',folder],{input:JSON.stringify(issuer)}))
  for(const v of ['quote','terms','spec'])write('quotes/'+sha(v),v)
  const c={...context,matrix}
  const o=JSON.parse(JSON.stringify(option()).replaceAll(revision,matrix.revision))
  Object.assign(o.evidence,{event,key,quoteHash:sha('quote'),reuse:{
   event,revision:matrix.revision,lineId:c.lineId,quoteHash:sha('quote'),approved:true,
   sku:c.sku,skuRevision:'rev A',bidder:c.bidder,route:'domestic',path:'direct',supplier:'Supplier',
   manufacturer:'Maker',pack:60,packUom:'carton',permission:'grant',use:'private comparison',
   through:'2027-01-02T00:00:00Z',specHash:sha('spec'),termsHash:sha('terms')}})
  return {folder,context:c,option:reviewed(o,c)}
 })
 const run=(rows=entries,at=context.reviewedAt)=>quoteOverlap(rows,at)
 const result=run()
 assert.equal(result.release,false)
 assert.deepEqual(result.shared,[[0,1].map(index=>({index,slackDays:0,packHeadroomCents:0}))])
 assert.doesNotMatch(JSON.stringify(result),/Maker|Supplier|quote A|grant|example|Depot|rev A/)
 assert.equal(run([entries[0],entries[0]]).shared.length,0)
 assert.equal(run(entries,context.deadline).shared.length,0)
 for(const edit of [g=>g.approved=false,g=>g.skuRevision='older',g=>g.event=entries[0].context.matrix.event,
   g=>g.through=context.deadline,g=>g.pack=12,g=>g.specHash=g.termsHash,
   (g,q)=>q.minimumPacks=2,(g,q)=>q.calendarDays--,(g,q)=>q.packCents--,
   (g,q)=>q.expires='2026-12-31',(g,q)=>q.exclusions=['tax']]){
  const copy=structuredClone(entries),x=copy[1],o=x.option
  edit(o.evidence.reuse,o.scenario.line.domestic)
  x.option=reviewed(o,x.context)
  assert.equal(run(copy).shared.length,0,String(edit))
 }
 // Before pricing, match only independently authorized unresolved
 // requests. A competitive reference is not required to ask for cost.
 const needs=entries.map(({context:c,option:o})=>{
  const {reference,referenceCents,...request}=c
  const {quoteHash,use,event,revision,...grant}=o.evidence.reuse
  return {...request,...grant,status:'quote needed',currency:'USD',eligibility:'private confirmation',
   partner:null,partnerSource:null}
 })
 const groups=(rows=needs,pins=rows.map(requestDigest),at=context.reviewedAt,folders=entries.map(e=>e.folder))=>
  groupQuoteNeeds(folders,rows,pins,at)
 const groupResult={reviewRequired:true,release:false,groups:[[0,1]],held:[]}
 assert.deepEqual(groups(),groupResult)
 const separate={...groupResult,groups:[[0],[1]]}
 const one={...groupResult,groups:[[0]],held:[1]}
 const change=patch=>[needs[0],{...needs[1],...patch}]
 for(const patch of [{skuRevision:'rev B'},{destination:'Depot B'},{pack:12},{buyerUom:'each'},
  {packUom:'bundle'},{buyerPack:12},{release:99},{order:'2027-01-02'},{supplier:'different'},
  {requiredBy:'2027-02-10'},{route:'import'},{path:'partner',partner:'factory',partnerSource:'notice'}])
  assert.deepEqual(groups(change(patch)),separate)
 for(const patch of [{through:context.deadline},{order:'2026-12-25'},{release:0},{requiredBy:'2027-02-29'},
  {approved:false},{eligibility:' '},{partner:'factory'},{path:'partner',partner:'factory',partnerSource:'missing'},
  {permission:null},{status:'priced'},{quoteHash:sha('quote')},{specHash:sha('terms')},{termsHash:sha('absent')},
  {matrix:{...needs[1].matrix,revision:sha('stale')}},{matrix:{...needs[1].matrix,blockers:['pending']}}])
  assert.deepEqual(groups(change(patch)),one)
 const allHeld={...groupResult,groups:[],held:[0,1]}
 assert.deepEqual(groups(needs,needs.map(requestDigest).reverse()),allHeld)
 assert.deepEqual(groups(change({lineId:'L2'}),needs.map(requestDigest)),one)
 assert.deepEqual(groups(needs,undefined,'2026-12-21T00:00:00Z'),allHeld)
 assert.deepEqual(groups(needs,undefined,context.deadline),allHeld)
 assert.deepEqual(groups([needs[0],needs[0]],undefined,undefined,[entries[0].folder,entries[0].folder]),allHeld)
 const partner=needs.map(x=>({...x,path:'partner',partner:'supplier',partnerSource:'notice'}))
 assert.deepEqual(groups(partner),groupResult)
 assert.throws(()=>groups([]))
 assert.throws(()=>groups(Array(33).fill(needs[0]),undefined,undefined,Array(33).fill(entries[0].folder)))
 const responses=entries.map(({context,option})=>({context,option}))
 const needPins=needs.map(requestDigest)
 const answers=responses.map((r,i)=>responseDigest(needPins[i],r))
 const check=(values=responses,keys=answers,requests=needs,confirmed=needPins)=>
  reviewQuoteResponses(entries.map(e=>e.folder),requests,confirmed,values,keys,context.reviewedAt)
 const overlap={reviewRequired:true,release:false,remaining:[],separate:[],shared:[[0,1]],held:[]}
 assert.deepEqual(check(),overlap)
 assert.deepEqual(check([null,null],[null,null]),{...overlap,shared:[],remaining:[[0,1]]})
 // A later supplier proof must not restore an invalid response or
 // poison an independent line that originally shared the same quote.
 for(const kind of ['quote','terms','issuer','response','pin','request','grant','deadline','pending']){
  const values=structuredClone(responses),requests=structuredClone(needs)
  const keys=answers.slice(),confirmed=needPins.slice()
  const pending=kind==='pending'
  if(pending){values[1]=null;keys[1]=null}
  const open=fs.openSync
  let fired=false
  const hook=t.mock.method(fs,'openSync',function(path,...args){
   if(!fired&&path===join(entries[1].folder,'quotes',sha(pending?'spec':'quote'))){
    fired=true
    if(kind==='response')values[0].option.evidence.reuse.approved=false
    else if(kind==='pin')keys[0]=null
    else if(kind==='request')confirmed[0]=null
    else if(kind==='grant')requests[0].approved=false
    else if(kind==='deadline')requests[0].deadline=context.reviewedAt
    else{
     const file=join(entries[0].folder,kind==='issuer'?'issuer.json':'quotes/'+sha(pending?'quote':kind))
     writeFileSync(file+'.new',readFileSync(file))
     fs.renameSync(file+'.new',file)
    }
   }
   return open.call(this,path,...args)
  })
  try{
   syncBuiltinESMExports()
   const out=check(values,keys,requests,confirmed)
   assert.ok(fired)
   assert.deepEqual(out,{...overlap,remaining:pending?[[1]]:[],separate:pending?[]:[1],shared:[],held:[0]},kind)
  }finally{hook.mock.restore();syncBuiltinESMExports()}
 }
 assert.deepEqual(check(),overlap)
 // A second event can outlive the first event's evidence. Exercise
 // both the initial sweep and the later reply comparison.
 for(const file of ['quotes/'+sha('spec'),'quotes/'+sha('terms'),'issuer.json','manifest.json',
  'attempt.json',sha('issuer')+'.pdf']){
  const target=join(entries[0].folder,file)
  const original=fs.openSync
  let fired=false
  const hook=t.mock.method(fs,'openSync',function(path,...args){
   if(!fired&&path===join(entries[1].folder,'quotes',file==='issuer.json'?sha('quote'):sha('terms'))){
    fired=true
    writeFileSync(target+'.new',readFileSync(target))
    fs.renameSync(target+'.new',target)
   }
   return original.call(this,path,...args)
  })
  try{
   syncBuiltinESMExports()
   const reply=file==='issuer.json'
   const pending=check([null,reply?responses[1]:null],[null,reply?answers[1]:null])
   assert.ok(fired)
   assert.deepEqual(pending,{...overlap,remaining:reply?[]:[[1]],separate:reply?[1]:[],shared:[],held:[0]},file)
  }finally{hook.mock.restore();syncBuiltinESMExports()}
  assert.deepEqual(groups(),groupResult)
 }
 for(const i of [0,1]){
  const partial=responses.with(i,null),keys=answers.with(i,null)
  assert.deepEqual(check(partial,keys),{...overlap,remaining:[[i]],shared:[],separate:[1-i]})
  assert.deepEqual(check(partial),{...overlap,shared:[],separate:[1-i],held:[i]})
  const invalid={...overlap,remaining:[[i]],shared:[],held:[1-i]}
  assert.deepEqual(check(partial,keys.with(1-i,answers[i])),invalid)
  for(const edit of [r=>r.option.evidence.reuse.approved=false,r=>r.option.evidence.reuse.supplier='different',
   r=>r.context.matrix.revision=sha('other'),r=>r.context.destination='Other depot',r=>delete r.option.evidence.reuse]){
   const values=structuredClone(partial)
   edit(values[1-i])
   assert.deepEqual(check(values,keys.with(1-i,responseDigest(needPins[1-i],values[1-i]))),invalid)
  }
 }
 assert.deepEqual(check(responses,answers,change({destination:'Depot B'})),{...overlap,shared:[],held:[1],separate:[0]})
 assert.deepEqual(check(responses,answers,change({supplier:'other'}),change({supplier:'other'}).map(requestDigest)),
  {...overlap,shared:[],held:[1],separate:[0]})
 assert.throws(()=>check([null]))
 // Three independently authorized lines. A lapsed grant holds only
 // its own line. Inconsistent readings of the same valid quote hold
 // every affected line, regardless of order.
 {
  const third=structuredClone(needs[0])
  third.lineId='L3'
  const reqs=[...needs,third]
  const folders=[...entries.map(e=>e.folder),entries[0].folder]
  const values=structuredClone([...responses,structuredClone(responses[0])])
  const last=values[2]
  last.context.lineId=last.option.evidence.lineId=last.option.evidence.reuse.lineId=third.lineId
  const evaluate=(requests,answers,order=[0,1,2],pins=null)=>{
   const pick=rows=>order.map(i=>rows[i])
   const lines=pick(requests),data=pick(answers)
   const keys=lines.map(requestDigest)
   for(const r of data)if(r)r.option=reviewed(r.option,r.context)
   const result=reviewQuoteResponses(pick(folders),lines,keys,data,
    pins||data.map((r,i)=>r?responseDigest(keys[i],r):null),context.reviewedAt,true)
   assert.doesNotMatch(JSON.stringify(result),/Supplier|Maker|Factory|Depot|lineId|example|L3/)
   assert.equal(result.release,false)
   return result
  }
  const all={...overlap,shared:[[0,1,2]],checks:[]}
  assert.deepEqual(evaluate(reqs,values),all)
  const decline=structuredClone(values)
  decline[1].option.evidence.reuse.approved=false
  for(const order of [[0,1,2],[1,2,0],[2,0,1]]){
   const index=order.indexOf(1)
   const valid=[0,1,2].filter(n=>n!==index)
   assert.deepEqual(evaluate(reqs,decline,order),{...all,shared:[valid],held:[index],
    checks:[{index,status:'refresh line and grant'}]})
   const partial=decline.with(2,null)
   assert.deepEqual(evaluate(reqs,partial,order),{...all,remaining:[[order.indexOf(2)]],
    shared:[],separate:[order.indexOf(0)],held:[index],checks:[{index,status:'refresh line and grant'}]})
  }
  const changed=structuredClone(values)
  changed[1].option.scenario.line.domestic.packCents--
  assert.deepEqual(evaluate(reqs,changed,[2,1,0]),{...all,shared:[],held:[0,1,2],
   checks:[0,1,2].map(index=>({index,status:'resolve quote conflict'}))})
  const pins=values.map((v,i)=>responseDigest(requestDigest(reqs[i]),v))
  assert.deepEqual(evaluate(reqs,values,[2,0,1],pins),{...all,shared:[],held:[0,1,2],
   checks:[0,1,2].map(index=>({index,status:'verify response binding'}))})
  const partnerNeeds=reqs.map(r=>({...r,path:'partner',partner:'Factory',partnerSource:'notice'}))
  const partnered=structuredClone(values)
  for(const {option:o} of partnered){
   o.scenario.plan.path=o.scenario.plan.paidRelease.path='partner'
   Object.assign(o.evidence,{path:'partner',partner:'Factory',partnerAllowed:true,partnerEligible:true,
    partnerEvidence:'partner confirmation',permissionSource:'notice'})
   Object.assign(o.evidence.reuse,{path:'partner',partner:'Factory'})
  }
  assert.deepEqual(evaluate(partnerNeeds,partnered),all)
  // A grant can lapse during an unrelated line's first issuer check
  // or quote read and be restored by the next descriptor check.
  // Exclude only that line before forming any conflicts.
  for(const [requests,replies] of [[reqs,values],[partnerNeeds,partnered]]){
   // Instrument both ends of the metadata sweep. A later line may
   // revoke an already checked answer, even during the last stat.
   for(const phase of ['initial','last','pending','conflict']){
    const copy=structuredClone(replies)
    if(phase==='pending')copy[1]=null
    if(phase==='conflict')copy[0].option.scenario.line.domestic.packCents--
    for(const r of copy)if(r)r.option=reviewed(r.option,r.context)
    const keys=requests.map(requestDigest)
    const answers=copy.map((r,i)=>r?responseDigest(keys[i],r):null)
    const inspect=()=>reviewQuoteResponses(folders,requests,keys,copy,answers,context.reviewedAt)
    const stat=fs.lstatSync
    let limit=0
    const counter=t.mock.method(fs,'lstatSync',function(...args){
     limit++
     return stat.apply(this,args)
    })
    try{syncBuiltinESMExports();inspect()}
    finally{counter.mock.restore();syncBuiltinESMExports()}
    const target=phase==='pending'?1:0
    const group=phase==='pending'||phase==='initial'?keys:answers
    const original=group[target]
    let n=0,fired=false
    const hook=t.mock.method(fs,'lstatSync',function(...args){
     const s=stat.apply(this,args)
     if(++n===(phase==='initial'?1:limit)){
      fired=true
      group[target]=sha('substitute pin')
     }else if(fired)group[target]=original
     return s
    })
    try{
     syncBuiltinESMExports()
     const out=inspect()
     assert.ok(fired,phase)
     assert.deepEqual(out,{...overlap,shared:[target===1?[0,2]:[1,2]],held:[target]},phase)
    }finally{hook.mock.restore();syncBuiltinESMExports()}
   }
   for(const mode of ['response','pending','conflict','request']){
    const copy=structuredClone(replies)
    if(mode==='pending')copy[1]=null
    if(mode==='conflict')copy[1].option.scenario.line.domestic.packCents--
    for(const r of copy)if(r)r.option=reviewed(r.option,r.context)
    const keys=requests.map(requestDigest)
    const answerPins=copy.map((r,i)=>r?responseDigest(keys[i],r):null)
    const pins=mode==='request'?keys:answerPins,saved=pins[1]
    const file=join(folders[0],mode==='response'||mode==='pending'?'issuer.json':'quotes/'+sha('quote'))
    const open=fs.openSync,stat=fs.fstatSync
    let seen=false,restored=false
    const hooks=[
     t.mock.method(fs,'openSync',function(path,...args){
      const fd=open.call(this,path,...args)
      if(!seen&&path===file){seen=true;pins[1]=saved===null?sha('late'):null}
      return fd
     }),
     t.mock.method(fs,'fstatSync',function(...args){
      if(seen&&!restored){restored=true;pins[1]=saved}
      return stat.apply(this,args)
     })
    ]
    try{
     syncBuiltinESMExports()
     const actual=reviewQuoteResponses(folders,requests,keys,copy,answerPins,context.reviewedAt)
     assert.ok(seen)
     assert.deepEqual(actual,{...overlap,shared:[[0,2]],held:[1]},mode)
    }finally{
     for(const hook of hooks)hook.mock.restore()
     syncBuiltinESMExports()
    }
   }
   // One inconsistent answer and one unanswered line. The last
   // pending metadata lookup may replace another folder's quote
   // after its own turn. The two valid replies still agree.
   for(const order of [[0,1,2,3],[3,2,0,1],[1,3,2,0]]){
    const pick=values=>order.map(i=>values[i])
    const lines=pick([...requests,{...requests[0],lineId:'L4'}])
    const dirs=pick([...folders,folders[0]])
    const copy=pick([...structuredClone(replies),null])
    const bad=order.indexOf(1),waiting=order.indexOf(3)
    const valid=order.flatMap((v,i)=>v===0||v===2?[i]:[])
    copy[bad].option.scenario.line.domestic.packCents--
    for(const r of copy)if(r)r.option=reviewed(r.option,r.context)
    const keys=lines.map(requestDigest)
    const answers=copy.map((r,i)=>r?responseDigest(keys[i],r):null)
    const inspect=()=>reviewQuoteResponses(dirs,lines,keys,copy,answers,context.reviewedAt,true)
    const terms=join(dirs[waiting],'quotes',sha('terms'))
    const path=join(dirs[bad],'quotes',sha('quote'))
    const stat=fs.lstatSync
    let count=0
    const counter=t.mock.method(fs,'lstatSync',function(file,...args){
     if(file===terms)count++
     return stat.call(this,file,...args)
    })
    try{
     syncBuiltinESMExports()
     const baseline=inspect()
     assert.deepEqual(baseline.held,[...valid,bad].sort((a,b)=>a-b))
     assert.deepEqual(baseline.remaining,[[waiting]])
    }finally{counter.mock.restore();syncBuiltinESMExports()}
    for(const revoke of [false,true]){
     let n=0,changed=false,restored=false
     const saved=keys[waiting]
     const hook=t.mock.method(fs,'lstatSync',function(file,...args){
      const result=stat.call(this,file,...args)
      if(file===terms&&++n===count){
       changed=true
       writeFileSync(path+'.new',readFileSync(path))
       fs.renameSync(path+'.new',path)
       if(revoke)keys[waiting]=null
      }else if(changed&&revoke){keys[waiting]=saved;restored=true}
      return result
     })
     try{
      syncBuiltinESMExports()
      const actual=inspect()
      assert.ok(changed)
      const held=(revoke?[bad,waiting]:[bad]).sort((a,b)=>a-b)
      assert.deepEqual(actual,{...overlap,remaining:revoke?[]:[[waiting]],shared:[valid],held,
       checks:held.map(index=>({index,status:index===waiting?'renew request review':'refresh line and grant'}))})
      if(revoke)assert.ok(restored)
     }finally{hook.mock.restore();syncBuiltinESMExports();keys[waiting]=saved}
    }
   }
   // Two lines use the same quote path. A conflicting sibling uses
   // another copy. Change it after its last check, while testing a
   // good quote, and optionally change just the pending terms.
   for(const order of [[1,0,3,2],[0,1,2,3]]){
    const pick=rows=>order.map(i=>rows[i])
    const waiting=order.indexOf(3),bad=order.indexOf(1)
    const valid=order.flatMap((v,i)=>v===0||v===2?[i]:[])
    const terms='pending terms',dir=join(folders[0],'quotes')
    const pendingPath=join(dir,sha(terms))
    writeFileSync(pendingPath,terms)
    const lines=pick([...requests,{...requests[0],lineId:'L4',termsHash:sha(terms)}])
    const dirs=pick([...folders,folders[0]])
    const copy=pick([...structuredClone(replies),null])
    copy[bad].option.scenario.line.domestic.packCents--
    for(const r of copy)if(r)r.option=reviewed(r.option,r.context)
    const keys=lines.map(requestDigest)
    const answers=copy.map((r,i)=>r?responseDigest(keys[i],r):null)
    const inspect=()=>reviewQuoteResponses(dirs,lines,keys,copy,answers,context.reviewedAt,true)
    const good=join(dir,sha('quote')),other=join(folders[1],'quotes',sha('quote'))
    const stat=fs.lstatSync
    let count=0
    const counter=t.mock.method(fs,'lstatSync',function(file,...args){
     if(file===good)count++
     return stat.call(this,file,...args)
    })
    try{
     syncBuiltinESMExports()
     assert.deepEqual(inspect().held,[...valid,bad].sort((a,b)=>a-b))
    }finally{counter.mock.restore();syncBuiltinESMExports()}
    // The last reply shares its quote with another line. A pending
    // terms check can change it in place, as can a recovery of the
    // other directory. Keep the unanswered terms independent.
    let pendingReads=0
    const measure=t.mock.method(fs,'lstatSync',function(file,...args){
     if(file===pendingPath)pendingReads++
     return stat.call(this,file,...args)
    })
    try{syncBuiltinESMExports();inspect()}
    finally{measure.mock.restore();syncBuiltinESMExports()}
    for(const duringRetry of [false,true]){
     let n=0,started=false,edited=false
     const mutate=()=>{
      edited=true
      writeFileSync(good,'QUOTE')
     }
     const hook=t.mock.method(fs,'lstatSync',function(file,...args){
      const result=stat.call(this,file,...args)
      if(file===pendingPath&&++n===pendingReads){
       started=true
       if(duringRetry){
        writeFileSync(other+'.new',readFileSync(other))
        fs.renameSync(other+'.new',other)
       }else mutate()
      }else if(started&&duringRetry&&!edited&&file===other)mutate()
      return result
     })
     try{
      syncBuiltinESMExports()
      const out=inspect()
      assert.ok(edited)
      const held=duringRetry?[...valid,bad].sort((a,b)=>a-b):valid
      assert.deepEqual(out,{...overlap,remaining:[[waiting]],shared:[],separate:duringRetry?[]:[bad],
       held,checks:held.map(index=>({index,status:'refresh line and grant'}))})
     }finally{
      hook.mock.restore()
      syncBuiltinESMExports()
      writeFileSync(good,'quote')
     }
    }
    // An atomic replacement in the second folder triggers a retry.
    // Rewriting earlier shared terms in place leaves the first parent
    // untouched. The pending request owns a separate terms file.
    for(const pending of [false,true]){
     const sharedTerms=join(dir,sha('terms'))
     let n=0,started=false,edited=false
     const hook=t.mock.method(fs,'lstatSync',function(file,...args){
      const result=stat.call(this,file,...args)
      if(file===pendingPath&&++n===pendingReads){
       started=true
       writeFileSync(other+'.new',readFileSync(other))
       fs.renameSync(other+'.new',other)
      }else if(started&&!edited&&file===other){
       edited=true
       writeFileSync(sharedTerms,'TERMS')
       if(pending)writeFileSync(pendingPath,terms.toUpperCase())
      }
      return result
     })
     try{
      syncBuiltinESMExports()
      const out=inspect()
      assert.ok(edited)
      const held=pending?[0,1,2,3]:[...valid,bad].sort((a,b)=>a-b)
      assert.deepEqual(out,{...overlap,remaining:pending?[]:[[waiting]],shared:[],separate:[],
       held,checks:held.map(index=>({index,status:index===waiting?'renew request review':'refresh line and grant'}))})
     }finally{
      hook.mock.restore()
      syncBuiltinESMExports()
      writeFileSync(sharedTerms,'terms')
      writeFileSync(pendingPath,terms)
     }
    }
    for(const mode of ['replace','pending','ambiguous','churn','rewrite quote','rewrite spec','rewrite terms']){
     let seen=0,fired=false,again=false
     const hook=t.mock.method(fs,'lstatSync',function(file,...args){
      const result=stat.call(this,file,...args)
      if(file===good&&++seen===count){
       fired=true
       if(mode.startsWith('rewrite ')){
        // Modify a previously checked sibling without any rename,
        // length change or parent directory notification.
        const name=mode.slice(8)
        const path=join(folders[1],'quotes',sha(name))
        writeFileSync(path,name.toUpperCase())
       }else{
        const path=mode==='ambiguous'?good:other
        writeFileSync(path+'.new',readFileSync(path))
        fs.renameSync(path+'.new',path)
       }
       if(mode==='pending')writeFileSync(pendingPath,'changed terms')
      }else if(fired&&mode==='churn'&&!again&&file===other){
       // This parent was quiet on the first pass. During recovery
       // the other parent changes, invalidating its shared scope.
       again=true
       writeFileSync(good+'.new',readFileSync(good))
       fs.renameSync(good+'.new',good)
      }
      return result
     })
     try{
      syncBuiltinESMExports()
      const actual=inspect()
      assert.ok(fired)
      if(mode==='churn'){
       assert.ok(again)
       assert.deepEqual(actual,{...overlap,shared:[],held:[0,1,2,3],
        checks:[0,1,2,3].map(index=>({index,status:index===waiting?'renew request review':'refresh line and grant'}))})
       continue
      }
      const pending=mode==='pending',both=mode==='ambiguous'
      const held=(both?valid:pending?[bad,waiting]:[bad]).sort((a,b)=>a-b)
      assert.deepEqual(actual,{...overlap,remaining:pending?[]:[[waiting]],shared:both?[]:[valid],
       separate:both?[bad]:[],held,checks:held.map(index=>({index,
        status:index===waiting?'renew request review':'refresh line and grant'}))},mode)
     }finally{
      hook.mock.restore()
      syncBuiltinESMExports()
      writeFileSync(pendingPath,terms)
      if(mode.startsWith('rewrite ')){
       const name=mode.slice(8)
       writeFileSync(join(folders[1],'quotes',sha(name)),name)
      }
     }
    }
   }
   assert.deepEqual(evaluate(requests,replies),all)
  }
  // A single proof cannot support contradictory parties. With its
  // own quote the partner remains separate from the two direct lines.
  const splitNeeds=reqs.with(1,partnerNeeds[1])
  const splitValues=values.with(1,structuredClone(partnered[1]))
  const otherProof=sha('independent partner proof')
  writeFileSync(join(folders[1],'quotes',otherProof),'independent partner proof')
  for(const order of [[0,1,2],[1,2,0],[2,0,1]]){
   const split=structuredClone(splitValues)
   assert.deepEqual(evaluate(splitNeeds,split,order),{...all,shared:[],held:[0,1,2],
    checks:[0,1,2].map(index=>({index,status:'resolve quote conflict'}))})
   split[1].option.evidence.quoteHash=split[1].option.evidence.reuse.quoteHash=otherProof
   const partner=order.indexOf(1)
   const direct=[0,1,2].filter(n=>n!==partner)
   assert.deepEqual(evaluate(splitNeeds,split,order),{...all,shared:[direct],separate:[partner]})
   split[0].option.scenario.line.domestic.packCents--
   assert.deepEqual(evaluate(splitNeeds,split,order),{...all,shared:[],separate:[partner],held:direct,
    checks:direct.map(index=>({index,status:'resolve quote conflict'}))})
  }
  // Even freshly pinned, a withdrawn counteroffer cannot make an
  // independent pair look conflicted, or erase their own conflict.
  const order=[2,0,1]
  for(const invalidate of [
   (grant,e,q)=>grant.revoked=true,(grant,e,q)=>e.withdrawn=true,
   (grant,e,q)=>q.status='withdrawn',(grant,e,q)=>q.expires='2026-12-31',
   grant=>grant.through='2026-12-31T23:59:59Z']){
   const copy=structuredClone(splitValues)
   const o=copy[1].option
   invalidate(o.evidence.reuse,o.evidence,o.scenario.line.domestic)
   const refresh={index:2,status:'refresh line and grant'}
   assert.deepEqual(evaluate(splitNeeds,copy,order),{...all,shared:[[0,1]],held:[2],checks:[refresh]},String(invalidate))
   const stale=order.map(i=>responseDigest(requestDigest(splitNeeds[i]),copy[i]))
   copy[0].option.scenario.line.domestic.packCents--
   assert.deepEqual(evaluate(splitNeeds,copy,order),{...all,shared:[],held:[0,1,2],
    checks:[0,1].map(index=>({index,status:'resolve quote conflict'})).concat(refresh)})
   // Reinstatement needs its own response review. A valid shared
   // original with incompatible parties still needs reconciliation.
   const restored=structuredClone(splitValues)
   assert.deepEqual(evaluate(splitNeeds,restored,order,stale),{...all,shared:[[0,1]],held:[2],
    checks:[{index:2,status:'verify response binding'}]})
   assert.deepEqual(evaluate(splitNeeds,restored,order),{...all,shared:[],held:[0,1,2],
    checks:[0,1,2].map(index=>({index,status:'resolve quote conflict'}))})
   const independent=restored[1].option.evidence
   independent.quoteHash=independent.reuse.quoteHash=otherProof
   assert.deepEqual(evaluate(splitNeeds,restored,order),{...all,shared:[[0,1]],separate:[2]})
  }
  partnered[0].option.evidence.partnerAllowed=false
  assert.deepEqual(evaluate(partnerNeeds,partnered),{...all,shared:[[1,2]],held:[0],
   checks:[{index:0,status:'refresh line and grant'}]})
  partnerNeeds[1].approved=false
  partnered[2]=null
  assert.deepEqual(evaluate(partnerNeeds,partnered),{...all,shared:[],remaining:[[2]],held:[0,1],
   checks:[{index:0,status:'refresh line and grant'},{index:1,status:'renew request review'}]})
 }
 const receipt=join(entries[1].folder,'attempt.json'),saved=readFileSync(receipt)
 writeFileSync(receipt,'{}')
 assert.deepEqual(groups(),one)
 writeFileSync(receipt,saved)
 assert.deepEqual(groups(),groupResult)
 writeFileSync(join(entries[1].folder,'quotes',sha('spec')),'changed')
 assert.deepEqual(groups(),one)
 assert.equal(run().shared.length,0)
})

function stored(o=removal()){
 const f=o.scenario.plan.cashFlow
 f.storage=f.inventory.map((w,i)=>({lot:w.lot,inventoryHash:w.hash,from:w.stockOn,until:f.until,
  payOn:f.until,validThrough:f.until,currency:'USD',basis:'overnight per lot ceiling, minimum on use',
  minimumCents:50,centsPerThousandEachDays:101,verified:true,evidence:'warehouse terms',
  hash:createHash('sha256').update('storage '+i).digest('hex')}))
 return o
}
const storageContext={...disposalContext,storageTreatment:'priced overnight per lot'}
const rent=(o,c=storageContext)=>compareOptions([reviewed(o,c)],c)
test('overnight stock reconciles by lot and event, stops at disposal and charges one minimum per used lot',()=>{
 const [a]=priced(removal()).modeled,[b]=rent(stored()).modeled
 // A: 20 * 8 days, minimum 50. B: 1200 * 1 day at 101 per thousand, rounded up.
 assert.deepEqual(b.outcomes.map(w=>[w.inventoryEachDays,w.storageCents]),[[0,0],[1360,172],[160,50]])
 assert.equal(b.expectedNetCents,a.expectedNetCents-74)
 assert.ok(b.conservativeCentsPerHour<a.conservativeCentsPerHour)
 for(const [i,w] of b.outcomes.entries()){
  assert.equal(w.netCents,a.outcomes[i].netCents-w.storageCents)
  assert.equal(w.timeline.at(-1).outCents,w.storageCents)
 }
 const held=rent(stored(perishable()),{...horizon,storageTreatment:storageContext.storageTreatment})
 assert.equal(held.modeled[0].outcomes[1].storageCents,61+122)
 const same=stored()
 same.scenario.plan.cashFlow.outcomes[1].releases[1].on='2027-01-14'
 assert.equal(rent(same).modeled[0].outcomes[1].storageCents,50)
 assert.doesNotMatch(JSON.stringify(b),/warehouse terms|inventoryHash|centsPerThousand/)
})
test('storage rejects mixed pricing bases, unauthenticated lots, stale terms, overrides and unsafe amounts',()=>{
 assert.equal(priced(stored()).modeled.length,0)
 assert.equal(rent(removal()).modeled.length,0)
 for(const change of [
  (a,b,f)=>f.storage.pop(),(a,b)=>b.lot=a.lot,(a,b)=>a.hash=b.hash,
  (a,b,f)=>a.hash=f.disposal[0].hash,a=>a.hash=a.inventoryHash,(a,b)=>a.inventoryHash=b.inventoryHash,
  a=>a.centsPerThousandEachDays=-1,a=>a.minimumCents=0.25,a=>a.validThrough='2027-01-31',
  a=>a.currency='CAD',a=>a.from='2027-01-04',a=>a.payOn='2027-01-31',a=>a.verified=false,
  (a,b)=>b.centsPerThousandEachDays=Number.MAX_SAFE_INTEGER,a=>a.monthly=true,
  (a,b,f)=>f.outcomes[0].storageCents=0,(a,b,f,o)=>a.hash=o.evidence.quoteHash]){
  const o=stored(),f=o.scenario.plan.cashFlow
  change(...f.storage,f,o)
  assert.equal(rent(o).modeled.length,0,String(change))
 }
 const o=stored(),approved=reviewed(o,storageContext)
 o.scenario.plan.cashFlow.storage[0].minimumCents++
 assert.equal(compareOptions([approved],storageContext).unranked[0].status,'renew review')
})
test('a warehouse minimum can exhaust cash even on a partial release and prevents ranking',()=>{
 const o=stored(),p=o.scenario.plan
 p.availableCents=13000
 assert.equal(rent(o).modeled.length,1)
 p.cashFlow.storage[0].minimumCents=5000
 assert.equal(rent(o).unranked[0].status,'cash shortfall')
})

function periodic(o=stored()){
 const f=o.scenario.plan.cashFlow,s=f.storage[0]
 delete s.payOn
 s.settlement={lot:s.lot,storageHash:s.hash,verified:true,evidence:'calendar review',
  hash:createHash('sha256').update('calendar A').digest('hex'),validThrough:f.until,
  basis:'reset minimum and ceiling per used period',
  periods:['2027-01-10','2027-01-13',f.until].map(endExclusive=>({endExclusive,payOn:endExclusive}))}
 return o
}
test('warehouse cutoffs debit before receipts, reset only on used periods and stop at pickup',()=>{
 const [base]=rent(stored()).modeled,[result]=rent(periodic()).modeled
 assert.deepEqual(result.outcomes.map(r=>r.storageCents),[0,222,100])
 const [,win,partial]=result.outcomes
 assert.equal(win.inventoryEachDays,1360)
 assert.equal(win.timeline.find(t=>t.on==='2027-01-10').outCents,250)
 assert.equal(win.timeline.find(t=>t.on==='2027-01-13').outCents,210)
 assert.equal(win.timeline.at(-1).outCents,122)
 assert.equal(partial.timeline.at(-1).outCents,0)
 assert.equal(win.peakCents,base.outcomes[1].peakCents+100)
 assert.equal(result.expectedNetCents,base.expectedNetCents-25)
 assert.doesNotMatch(JSON.stringify(result),/calendar review|storageHash|endExclusive/)
 const o=periodic()
 o.scenario.plan.availableCents=base.cashAtRiskCents
 assert.equal(rent(o).unranked[0].status,'cash shortfall')
})
test('warehouse invoices round fractional cents independently, allow deferred settlement and reconcile carry',()=>{
 const o=periodic(),s=o.scenario.plan.cashFlow.storage[0]
 s.minimumCents=0
 s.settlement.periods[0].payOn='2027-01-13'
 // 100 each-days at 101/1000 rounds to 11. The next 60 round to 7.
 const partial=rent(o).modeled[0].outcomes[2]
 assert.equal(partial.storageCents,18)
 assert.equal(partial.timeline.find(t=>t.on==='2027-01-13').outCents,178)
 assert.equal(partial.inventoryEachDays,160)
})
test('periodic schedules require independent current evidence and complete ordered boundaries',()=>{
 for(const change of [
  t=>t.verified=false,t=>t.lot='B',t=>t.basis='monthly',t=>t.hash=t.storageHash,
  (t,f)=>t.hash=f.storage[1].hash,(t,f)=>t.hash=f.inventory[0].hash,
  (t,f,o)=>t.hash=o.evidence.quoteHash,(t,f)=>t.storageHash=f.storage[1].hash,
  (t,f)=>f.storage[0].payOn=f.until,(t,f)=>f.outcomes[1].settlement={},
  t=>t.periods.pop(),t=>t.periods.reverse(),t=>t.periods[0].payOn='2027-01-09',
  t=>t.periods[0].payOn='2027-01-14',t=>t.periods[1].endExclusive='2027-01-10',
  t=>t.periods[0].endExclusive='2027-01-05',t=>t.periods[2].payOn='2027-02-05',
  t=>t.periods[0].minimumCents=0,t=>t.validThrough='2027-02-03',t=>t.periods[2].payOn='2027-02-30'
 ]){
  const o=periodic(),f=o.scenario.plan.cashFlow
  change(f.storage[0].settlement,f,o)
  assert.equal(rent(o).modeled.length,0,String(change))
 }
 const o=periodic(),approved=reviewed(o,storageContext)
 o.scenario.plan.cashFlow.storage[0].settlement.periods[0].payOn='2027-01-11'
 assert.equal(compareOptions([approved],storageContext).unranked[0].status,'renew review')
})

function handled(o=periodic()){
 const f=o.scenario.plan.cashFlow
 for(const l of o.scenario.line.domestic.lots)l.source.handlingExcluded=true
 f.handling=f.inventory.map((w,i)=>({lot:w.lot,inventoryHash:w.hash,quoteHash:w.quoteHash,
  currency:'USD',basis:'per lot on receipt and per lot per shipment, paid on movement',
  incrementalOnly:true,separateMinutes:true,validThrough:f.until,
  receiving:{fixedCents:50,eachCents:i?0:1,minutes:5,verified:true,evidence:'receiving desk'},
  shipping:{fixedCents:75,eachCents:i?1:0,minutes:10,verified:true,evidence:'dispatch rate'},
  verified:true,evidence:'separate warehouse work',hash:createHash('sha256').update('handling '+i).digest('hex')}))
 for(const outcome of f.outcomes)for(const r of outcome.releases)
  r.shipment={release:r.id,id:'move-'+r.id,on:r.on,units:r.units,verified:true,evidence:'separate shipment'}
 return o
}
const movingContext={...storageContext,handlingTreatment:'incremental per lot movement'}
const moveReview=o=>compareOptions([reviewed(o,movingContext)],movingContext)
test('receiving includes MOQ overhang, dispatch follows shipped units only, no charge for unbought stock',()=>{
 const [a]=rent(periodic()).modeled,[b]=moveReview(handled()).modeled
 assert.equal(a.handlingTreatment,'not separately estimated')
 assert.deepEqual(b.outcomes.map(r=>[r.receivingCents,r.shippingCents,r.handlingMinutes]),
  [[0,0,0],[1320,1350,30],[1270,75,15]])
 for(const [i,r] of b.outcomes.entries()){
  const prior=a.outcomes[i]
  assert.equal(r.netCents,prior.netCents-r.handlingCents)
  assert.equal(r.minutes,prior.minutes+r.handlingMinutes)
  assert.equal(r.inventoryEachDays,prior.inventoryEachDays)
  assert.equal(r.coversHalfMargin,false)
 }
 const [,win,partial]=b.outcomes
 assert.equal(win.collectionLessCostsCents,42100-21000-2670-160-222-100)
 assert.equal(partial.collectionLessCostsCents,-10000-1345-160-100-100)
 assert.equal(win.timeline.find(e=>e.on==='2027-01-05').outCents,1345)
 assert.equal(win.timeline.find(e=>e.on==='2027-01-14').outCents,50)
 assert.equal(win.peakCents,a.outcomes[1].peakCents+2670)
 assert.ok(b.conservativeCentsPerHour<a.conservativeCentsPerHour)
 assert.doesNotMatch(JSON.stringify(b),/dispatch rate|separate shipment|quoteHash|move-first|receiving desk/)
 const o=handled()
 o.scenario.plan.availableCents=win.peakCents-1
 assert.equal(moveReview(o).unranked[0].status,'cash shortfall')
})
test('two shipments from one lot accrue two fixed dispatch fees and just one receipt',()=>{
 const o=handled(),w=o.scenario.plan.cashFlow.outcomes[1]
 const a=w.releases[0],b=structuredClone(a)
 a.shipment.units=a.units=a.allocations[0].units=25
 b.shipment.units=b.units=b.allocations[0].units=25
 b.id=b.shipment.release='other'
 b.shipment.id='move-other'
 a.receipts=[{...a.receipts[0],cents:10525}]
 b.receipts=[{...b.receipts[1],cents:10525}]
 w.releases.push(b)
 const win=moveReview(o).modeled[0].outcomes[1]
 assert.deepEqual([win.receivingCents,win.shippingCents,win.handlingMinutes],[1320,1425,40])
 b.shipment.id='MOVE-FIRST'
 assert.equal(moveReview(o).modeled.length,0)
})
test('reject mixed or overlapping handling costs, unverified movements, missing terms and stale bytes',()=>{
 assert.equal(rent(handled()).modeled.length,0)
 assert.equal(moveReview(periodic()).modeled.length,0)
 for(const edit of [
  a=>a.verified=false,a=>a.incrementalOnly=false,a=>delete a.separateMinutes,a=>a.validThrough='2027-02-03',
  a=>a.receiving.minutes=-1,a=>a.shipping.verified=false,a=>a.shipping.fixedCents=0,a=>a.shipping.evidence='',
  a=>a.receiving.eachCents=Number.MAX_SAFE_INTEGER,a=>a.currency='CAD',a=>a.basis='per unit',
  (a,b)=>a.lot=b.lot,(a,b)=>a.hash=b.hash,(a,b)=>a.inventoryHash=b.inventoryHash,(a,b)=>a.quoteHash=b.quoteHash,
  (a,b,f)=>f.handling.pop(),(a,b,f)=>a.hash=f.storage[0].settlement.hash,(a,b,f)=>a.hash=f.disposal[0].hash,
  (a,b,f)=>f.outcomes[1].handlingCents=1,(a,b,f,r)=>r.handlingMinutes=0,(a,b,f,r)=>delete r.shipment,
  (a,b,f,r)=>r.shipment.on=f.until,(a,b,f,r)=>r.shipment.release='second',(a,b,f,r)=>r.shipment.units++,
  (a,b,f,r,o)=>a.hash=o.evidence.quoteHash,(a,b,f,r,o)=>o.scenario.line.domestic.lots[0].source.handlingExcluded=false,
  (a,b,f,r,o)=>o.scenario.line.domestic.lots[1].quote.handlingCents=1]){
  const o=handled(),f=o.scenario.plan.cashFlow
  edit(...f.handling,f,f.outcomes[1].releases[0],o)
  assert.equal(moveReview(o).modeled.length,0,String(edit))
 }
 const o=handled(),approved=reviewed(o,movingContext)
 o.scenario.plan.cashFlow.handling[0].shipping.fixedCents++
 assert.equal(compareOptions([approved],movingContext).unranked[0].status,'renew review')
})
test('receipt without a shipment incurs inbound labor and fees, no phantom revenue or outbound movement',()=>{
 const o=handled(),w=o.scenario.plan.cashFlow.outcomes[2]
 w.releases=[]
 const partial=moveReview(o).modeled[0].outcomes[2]
 assert.equal(partial.receivingCents,1270)
 assert.equal(partial.shippingCents,0)
 assert.equal(partial.handlingMinutes,5)
 assert.equal(partial.disposedEach,1220)
 assert.equal(partial.collectedCents,0)
 assert.equal(partial.coversHalfMargin,false)
})
test('a split shipment uses each participating lot tariff and the cash margin threshold is inclusive',()=>{
 const o=handled(),f=o.scenario.plan.cashFlow,w=f.outcomes[1]
 const [a,b]=w.releases
 // Both lots eligible on the same day. Two shipments, each from both lots.
 o.scenario.plan.availableCents=30000
 f.inventory[0].through=f.inventory[0].expires='2027-01-15'
 f.disposal[0].expires='2027-01-15'
 f.disposal[0].on='2027-01-16'
 f.disposal[0].validThrough=f.until
 a.shipment.on=a.on=b.on
 a.receipts=[{...a.receipts[1],cents:21050}]
 for(const r of w.releases)r.allocations=[{lot:'A',units:25},{lot:'B',units:25}]
 const win=moveReview(o).modeled[0].outcomes[1]
 assert.equal(win.shippingCents,1500)
 assert.equal(win.handlingMinutes,50)
 const cost=win.collectedCents-win.collectionLessCostsCents
 const delta=cost-21050
 const lot=o.scenario.line.domestic.lots[0]
 const reduction=Math.ceil(delta/20)
 lot.quote.packCents-=reduction
 w.payments[0].cents-=20*reduction
 f.outcomes[2].payments[0].cents=w.payments[0].cents
 f.handling[0].receiving.fixedCents+=20*reduction-delta
 const result=moveReview(o).modeled[0].outcomes[1]
 assert.equal(result.collectionLessCostsCents,21050)
 assert.equal(result.coversHalfMargin,true)
 f.handling[0].receiving.fixedCents++
 assert.equal(moveReview(o).modeled[0].outcomes[1].coversHalfMargin,false)
})
test('unpriced overnight carry or expired stock cannot clear the margin screen',()=>{
 for(const [o,c] of [[handled(removal()),disposalContext],[handled(stored(perishable())),{...horizon,storageTreatment:storageContext.storageTreatment}]]){
  const x=rent(o,{...c,handlingTreatment:movingContext.handlingTreatment})
  assert.equal(x.modeled[0].outcomes[1].coversHalfMargin,null)
 }
})

function prepaid(o,i,...keys){
 const l=o.scenario.line.domestic.lots[i],flow=o.scenario.plan.cashFlow,t=flow.handling[i]
 delete l.source.handlingExcluded
 const proof=l.quote.includedMovements={lot:l.id,quoteHash:l.source.hash,validThrough:flow.until,
  verified:true,evidence:'delivered terms appendix'}
 for(const key of ['receiving','shipping']){
  const included=keys.includes(key)
  proof[key]={scope:key==='receiving'?'entire purchased lot':'every shipment including partial releases',
   basis:included?'included in delivered price':'excluded',verified:true,evidence:'quote paragraph '+key}
  if(included)t[key]={included:true,minutes:t[key].minutes,evidence:'independent movement check',verified:true}
 }
 return o
}
const prepaidContext={...movingContext,handlingTreatment:'quote inclusions and incremental movements'}
const prepaidReview=o=>compareOptions([reviewed(o,prepaidContext)],prepaidContext)
test('inbound and outbound inclusions bind independently per lot without discounting labor or unused stock',()=>{
 const o=prepaid(prepaid(handled(),0,'receiving'),1,'shipping')
 const normal=moveReview(handled()).modeled[0],result=prepaidReview(o).modeled[0]
 assert.equal(result.handlingTreatment,prepaidContext.handlingTreatment)
 assert.deepEqual(result.outcomes.map(x=>[x.includedReceipts,x.includedDispatches,x.receivingCents,x.shippingCents,x.handlingMinutes]),
  [[0,0,0,0,0],[1,1,50,75,30],[1,0,0,75,15]])
 for(const [i,x] of result.outcomes.entries()){
  const prior=normal.outcomes[i],saving=[0,2545,1270][i]
  assert.equal(x.netCents,prior.netCents+saving)
  assert.equal(x.collectionLessCostsCents,prior.collectionLessCostsCents+saving)
  assert.equal(x.minutes,prior.minutes)
 }
 assert.equal(result.outcomes[1].peakCents,normal.outcomes[1].peakCents-2545)
 assert.doesNotMatch(JSON.stringify(result),/appendix|paragraph|quoteHash/)
 o.scenario.plan.availableCents=result.cashAtRiskCents-1
 assert.equal(prepaidReview(o).unranked[0].status,'cash shortfall')
})
test('prepaid receipt and dispatch retain the full invoice, all partial movements and exact margin gate',()=>{
 const o=prepaid(prepaid(handled(),0,'receiving','shipping'),1,'receiving','shipping')
 const f=o.scenario.plan.cashFlow,w=f.outcomes[1],a=w.releases[0],b=structuredClone(a)
 a.shipment.units=a.units=a.allocations[0].units=25
 b.shipment.units=b.units=b.allocations[0].units=25
 b.id=b.shipment.release='other'
 b.shipment.id='move-other'
 a.receipts=[{...a.receipts[0],cents:10525}]
 b.receipts=[{...b.receipts[1],cents:10525}]
 w.releases.push(b)
 const win=prepaidReview(o).modeled[0].outcomes[1]
 assert.deepEqual([win.includedReceipts,win.includedDispatches,win.handlingMinutes,win.handlingCents],[2,3,40,0])
 assert.equal(win.collectionLessCostsCents,42100-21000-160-222-100)
 assert.equal(win.coversHalfMargin,false)
 o.scenario.line.domestic.lots[0].quote.packCents-=22
 w.payments[0].cents-=440
 f.outcomes[2].payments[0].cents-=440
 assert.equal(prepaidReview(o).modeled[0].outcomes[1].coversHalfMargin,true)
 w.payments[0].cents--
 assert.equal(prepaidReview(o).modeled.length,0)
})
test('no implicit coverage, cross-lot reuse, conflicting tariffs, missing hours or stale review',()=>{
 const make=()=>prepaid(handled(),0,'shipping')
 assert.equal(moveReview(make()).modeled.length,0)
 assert.equal(prepaidReview(handled()).modeled.length,0)
 for(const edit of [
  p=>p.verified=false,p=>p.validThrough='2027-01-01',p=>p.shipping.evidence='',p=>p.shipping.scope='first dispatch',
  p=>p.receiving.basis='included in delivered price',p=>delete p.receiving,p=>p.shipping.basis='excluded',
  (p,t)=>t.shipping.fixedCents=0,(p,t)=>t.shipping.eachCents=1,(p,t)=>delete t.shipping.minutes,
  (p,t)=>t.receiving.included=true,(p,t)=>t.shipping.included=false,(p,t,l)=>l.source.handlingExcluded=true,
  (p,t,l)=>delete l.quote.includedMovements,(p,t,l,b)=>p.quoteHash=b.source.hash,(p,t,l,b)=>p.lot=b.id,
  (p,t,l,b)=>b.quote.includedMovements=p,(p,t,l,b,f)=>delete f.handling]){
  const o=make(),[l,b]=o.scenario.line.domestic.lots,f=o.scenario.plan.cashFlow
  edit(l.quote.includedMovements,f.handling[0],l,b,f)
  assert.equal(prepaidReview(o).modeled.length,0,String(edit))
 }
 const o=make(),prior=reviewed(o,prepaidContext)
 o.scenario.line.domestic.lots[0].quote.includedMovements.shipping.evidence+=' changed'
 assert.equal(compareOptions([prior],prepaidContext).unranked[0].status,'renew review')
})

const mixedContext={...movingContext,handlingTreatment:'individually reviewed movement terms'}
function distinctOffer(o,write=()=>{}){
 let text=JSON.stringify(o)
 const hash=s=>createHash('sha256').update(s).digest('hex')
 for(const name of ['allocation','original 0','capacity 0','inventory 0','pickup','storage 0','calendar A','handling 0']){
  const replacement=name+' alternative'
  write('quotes/'+hash(replacement),replacement)
  text=text.replaceAll(hash(name),hash(replacement))
 }
 const result=JSON.parse(text)
 result.evidence.quoteHash=hash('allocation alternative')
 return result
}
function mixedOption(o,c=mixedContext){
 o.evidence.handlingTreatment=o.scenario.plan.cashFlow.handling.some(t=>t.shipping.included||t.receiving.included)
  ?prepaidContext.handlingTreatment:movingContext.handlingTreatment
 return reviewed(o,c)
}
test('one explicit comparison keeps different coverage, labor, ranking, private proofs and approvals separate',()=>{
 const a=mixedOption(handled()),b=mixedOption(distinctOffer(prepaid(handled(),0,'shipping')))
 const run=()=>compareOptions([a,b],mixedContext)
 const result=run()
 assert.deepEqual(result.modeled.map(x=>x.index),[1,0])
 const [included,extra]=result.modeled
 assert.equal(included.handlingTreatment,prepaidContext.handlingTreatment)
 assert.equal(extra.handlingTreatment,movingContext.handlingTreatment)
 assert.equal(included.outcomes[1].minutes,extra.outcomes[1].minutes)
 assert.equal(included.outcomes[1].netCents-extra.outcomes[1].netCents,75)
 assert.doesNotMatch(JSON.stringify(result),/paragraph|Supplier|quoteHash|original|appendix/)
 b.evidence.handlingTreatment=movingContext.handlingTreatment
 assert.equal(run().unranked[0].status,'renew review')
 for(const value of [undefined,'',movingContext.handlingTreatment,mixedContext.handlingTreatment]){
  b.evidence.handlingTreatment=value
  assert.equal(compareOptions([reviewed(b,mixedContext)],mixedContext).modeled.length,0)
 }
})
test('conflicting interpretations of identical bytes hold every affected alternative in either order',()=>{
 for(const edit of [
  o=>prepaid(o,0,'receiving'),
  o=>o.scenario.plan.cashFlow.handling[0].shipping.minutes++,
  o=>o.scenario.plan.cashFlow.handling[0].shipping.fixedCents++,
  o=>o.scenario.line.domestic.lots[0].quote.packCents++,
  o=>o.scenario.plan.cashFlow.handling[0].hash=o.scenario.line.domestic.lots[0].source.hash
 ]){
  const a=mixedOption(handled()),o=handled()
  edit(o)
  const b=mixedOption(o),c=mixedOption(distinctOffer(handled()))
  for(const choices of [[a,b,c],[b,a,c]]){
   const r=compareOptions(choices,mixedContext)
   assert.deepEqual(r.modeled.map(x=>x.index),[2])
   assert.deepEqual(r.unranked,[0,1].map(index=>({index,status:'resolve movement evidence conflict'})))
  }
 }
})
test('identical reviewed terms permit different pursuit efforts without transferring approval',()=>{
 const a=handled(),b=structuredClone(a)
 b.scenario.plan.pursuitMinutes+=45
 const inputs=[a,b].map(o=>mixedOption(o))
 const result=compareOptions(inputs,mixedContext)
 assert.deepEqual(result.modeled.map(x=>x.index),[0,1])
 assert.ok(result.modeled[0].conservativeCentsPerHour>result.modeled[1].conservativeCentsPerHour)
 inputs[1].review=inputs[0].review
 assert.deepEqual(compareOptions(inputs,mixedContext).unranked,[{index:1,status:'renew review'}])
})

import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {poolDigest,concurrentCashLocal,reconcileCashLocal,reconcileExpensesLocal,reconcileOutsideLocal,outsideDriversLocal,outsideRecoveryLocal,recoveryContinuityLocal,recoveryCutoffLocal,recoveryMovementsLocal,recoveryAgingLocal,recoveryClearanceLocal} from '../scripts/review-costs.mjs'
function concurrentFixture(t){
 const root=mkdtempSync(join(tmpdir(),'concurrent-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const sha=s=>createHash('sha256').update(s).digest('hex')
 const at=context.reviewedAt,until='2027-02-28',price='4.2100'
 function fixture(n,quoteId=n,allocation=23000,width=1){
  const folder=join(root,String(n)),page='https://example.org/event/'+n
  mkdirSync(join(folder,'quotes'),{recursive:true})
  const write=(file,value)=>writeFileSync(join(folder,file),value)
  const original='issuer '+n,h=sha(original),event=sha('event '+n),key=sha(page).slice(0,24)
  const manifest={event,key,code:'E'+n,page,status:'new',documents:[{file:h+'.pdf',size:original.length,sha256:h}]}
  write(h+'.pdf',original)
  const issuer={event,key,code:manifest.code,page,status:'open',inventoryChecked:true,listingHash:sha('table '+n),
   references:[{id:'notice',sha256:h,kind:'notice',controlling:true,locator:page}]}
  for(let i=1;i<width;i++){
   const text='issuer attachment '+n+'/'+i,digest=sha(text)
   write(digest+'.txt',text)
   manifest.documents.push({file:digest+'.txt',size:text.length,sha256:digest})
   issuer.references.push({id:'attachment'+i,sha256:digest,kind:'attachment',controlling:true,locator:page+'/'+i})
  }
  for(const name of ['manifest','attempt'])write(name+'.json',JSON.stringify(manifest))
  write('issuer.json',JSON.stringify(issuer))
  const matrix=JSON.parse(execFileSync('python3',['-I','scripts/revisions.py',folder],{input:JSON.stringify(issuer)}))
  const prices=['2.2500',price]
  const c={...context,matrix,priceGrid:{verified:true,source:'notice',currency:'USD',evidence:'private schedule',
   decimals:4,extension:'half up',prices,settleThrough:until}}
  const o=JSON.parse(JSON.stringify(option()).replaceAll(revision,matrix.revision))
  const proof='private supplier '+quoteId,quoteHash=sha(proof)
  Object.assign(o.evidence,{event,key,quoteHash})
  write('quotes/'+quoteHash,proof)
  const points=prices.map((p,i)=>{
   const receiptCents=i?42100:22500,on=n===1?'2027-01-31':'2027-02-20'
   const common={verified:true,evidence:'private terms',price:p,source:'notice'}
   const buyerReceipts=[{...common,id:'A',on,cents:10000},{...common,id:'B',on,cents:receiptCents-10000}]
   const rows=buyerReceipts.map(({id,cents})=>({id,verified:true,evidence:'private history',on,
    scheduledCents:cents,...(i?{receivedOn:'2027-02-23'}:{collectedCents:0})}))
   return {price:p,verified:true,evidence:'private costs',additionalDeliveredCents:0,additionalMinutes:0,
    settlement:{...common,basis:'full USD installments, own cash',availableCents:allocation,
     pursuitOn:'2026-12-22',supplierOn:n===1?'2027-01-01':'2027-02-02',returnOn:'2027-01-31',
     receiptCents,buyerReceipts,[i?'collectionDelay':'collectionDownside']:{...common,until,rows}}}
  })
  if(n===7)for(const {settlement:s} of points){
   const common={on:s.supplierOn,verified:true,evidence:'private debit'}
   s.supplierDebits=[{...common,id:'A',cents:20000,allocations:{goods:20000}},
    {...common,id:'B',cents:1000,allocations:{freight:500,delivery:500}}]
   delete s.supplierOn
  }
  const terms=JSON.stringify({verified:true,event,revision:matrix.revision,lineId:'L1',at,route:'domestic',
   path:'direct',bidder:c.bidder,quoteHash,fixedAcrossPrices:false,prices,baseline:reviewDigest(c,o),
   points,evidence:'private stress'})
  o.evidence.stress={hash:sha(terms)}
  write('quotes/'+sha(terms),terms)
  return {folder,entry:{context:c,alternatives:[reviewed(o,c)]}}
 }
 const a=fixture(1),b=fixture(2)
 function request(list=[a,b],change={},first={}){
  const entries=list.map(x=>x.entry)
  const pool={bidder:context.bidder,currency:'USD',at,until,availableCents:24200,evidence:'private bank',
   basis:'unencumbered own cash, independent releases',selections:entries.map((e,i)=>({
    digest:e.alternatives[0].review.digest,price,collection:'scheduled',...(!i?first:{})})),...change}
  return {pool,entries,review:{at,verified:true,evidence:'private review',digest:poolDigest(pool)}}
 }
 const run=(list=[a,b],change={},first={})=>concurrentCashLocal(list.map(x=>x.folder),request(list,change,first),at)
 const held={status:'verify concurrent cash',release:false,reviewRequired:true}
 const folders=[a.folder,b.folder]
 // Opening cash precedes every listed obligation, including same-day holds.
 const bank=join(root,'balance')
 mkdirSync(bank)
 function proof(value){
  writeFileSync(join(bank,sha(value)),value)
  return sha(value)
 }
 const opening={verified:true,at,cents:25200,hash:proof('private opening')}
 const reserve={kind:'hold',verified:true,outsideSelections:true,id:'BANK-1',on:'2027-01-30',
  cents:1000,releaseOn:'2027-01-31',hash:proof('private hold')}
 const cost={...reserve,id:'PAY-2',kind:'expense',releaseOn:null,on:'2027-02-08',cents:2601,hash:proof('private expense')}
 function gross(obligations=[reserve,cost],change={},list=[a,b]){
  const x=request(list,{basis:'gross own cash before outside obligations',opening,obligations})
  delete x.pool.availableCents
  Object.assign(x.pool,change)
  x.review.digest=poolDigest(x.pool)
  return x
 }
 const stress=(x=gross())=>concurrentCashLocal(folders,x,at,bank)
 return {root,sha,at,until,price,fixture,a,b,request,run,folders,bank,proof,opening,reserve,cost,gross,stress,held}
}
test('mutable cash approvals stop on the first withdrawn property before cleanup can restore it',t=>{
 const {a,bank,opening,cost,gross,stress,held}=concurrentFixture(t)
 const combined=stress()
 assert.equal(combined.status,'shared cash shortfall')
 // The first collection of issuer, supplier and stress evidence also
 // belongs to the review. A later restoration cannot repair that read.
 for(const stage of ['issuer directory','manifest','issuer open','quote stamp','quote read','stress close','bank start',
  'failed open','failed descriptor','subtree open','subtree descriptor','getter descriptor','failed getter descriptor',
  'array getter descriptor','failed array getter descriptor']){
  const input=Object.freeze(structuredClone(gross()))
  const selected=input.entries[1].alternatives[0],review=selected.review
  const subtree=stage.startsWith('subtree')
  const accessor=stage.includes('getter')
  const [owner,property]=stage.includes('array')?[input.entries,'1']:[review,'verified']
  const original=Object.getOwnPropertyDescriptor(owner,property)
  let invoked=0
  const evidence=input.entries[0].alternatives[0].evidence
  const supplier=join(a.folder,'quotes',evidence.quoteHash)
  const terms=join(a.folder,'quotes',evidence.stress.hash)
  let fired=false,restored=false,late=0,closed=0
  const files=new Map(),hooks=[]
  const touch=()=>{
   if(accessor){
    if(!fired)Object.defineProperty(owner,property,{configurable:true,get(){invoked++;return original.value}})
    else{
     restored=true
     Object.defineProperty(owner,property,original)
    }
    fired=true
   }else if(subtree){
    if(fired)restored=true
    selected.review=fired?review:structuredClone(review)
    fired=true
   }else if(fired){restored=true;review.verified=true}
   else{fired=true;review.verified=false}
  }
  for(const method of ['lstatSync','openSync','fstatSync','readFileSync','closeSync']){
   const call=fs[method]
   hooks.push(t.mock.method(fs,method,function(arg,...args){
    const file=typeof arg==='number'?files.get(arg):arg
    if(fired&&method!=='closeSync'){
     if(method==='openSync'||method==='readFileSync')late++
     if(!restored)touch()
    }
    const initial=file===join(a.folder,'issuer.json')
    if(!fired&&initial&&(method==='openSync'&&stage==='failed open'||
       method==='fstatSync'&&stage.startsWith('failed ')&&stage.endsWith('descriptor'))){
     touch()
     throw Error('unavailable')
    }
    // A cleanup handler can restore the exact original even when a
    // failed descriptor read never supplied bytes.
    if(fired&&initial&&method==='closeSync'&&stage.endsWith('descriptor')){
     closed++
     touch()
    }
    const result=call.call(this,arg,...args)
    if(method==='openSync')files.set(result,file)
    if(method==='closeSync')files.delete(arg)
    if(!fired&&(
     method==='lstatSync'&&(stage==='issuer directory'&&file===a.folder||
      stage==='manifest'&&file===join(a.folder,'manifest.json')||
      stage==='quote stamp'&&file===supplier||stage==='bank start'&&file===bank)||
     method==='openSync'&&initial&&['issuer open','subtree open'].includes(stage)||
     method==='fstatSync'&&initial&&(stage==='subtree descriptor'||accessor)||
     method==='readFileSync'&&stage==='quote read'&&file===supplier||
     method==='closeSync'&&stage==='stress close'&&file===terms))touch()
    return result
   }))
  }
  try{
   syncBuiltinESMExports()
   const outcome=stress(input)
   assert.equal(invoked,0,stage)
   assert.deepEqual(outcome,held,stage)
   const cleanup=stage.endsWith('descriptor')
   assert.deepEqual([fired,restored,closed,late,files.size],[true,cleanup,Number(cleanup),0,0],stage)
  }finally{
   for(const hook of hooks)hook.mock.restore()
   syncBuiltinESMExports()
  }
 }
 // A later lookup within the same selection or proof sweep may restore
 // the reviewed flag. Stop on its first loss, before more bank bytes.
 for(const stage of ['issuer directory','issuer file','stress','quote directory','bank directory','opening']){
  const input=Object.freeze(structuredClone(gross()))
  const stat=fs.lstatSync,read=fs.readFileSync
  let armed=false,fired=false,restored=false,reads=0
  const target={
   'issuer directory':a.folder,'issuer file':join(a.folder,'issuer.json'),
   stress:join(a.folder,'quotes',a.entry.alternatives[0].evidence.stress.hash),
   'quote directory':join(a.folder,'quotes'),'bank directory':bank,opening:join(bank,opening.hash)
  }[stage]
  const hooks=[
   t.mock.method(fs,'lstatSync',function(path,options){
    const value=stat.call(this,path,options)
    if(path===join(bank,cost.hash)&&!options)armed=true
    if(armed&&options?.bigint){
     if(!fired&&path===target){
      fired=true
      input.review.verified=false
     }else if(fired){
      restored=true
      input.review.verified=true
     }
    }
    return value
   }),
   t.mock.method(fs,'readFileSync',function(...args){
    if(fired)reads++
    return read.apply(this,args)
   })
  ]
  try{
   syncBuiltinESMExports()
   const out=stress(input)
   assert.deepEqual([fired,restored,reads],[true,false,0],stage)
   assert.deepEqual(out,held)
  }finally{
   for(const hook of hooks)hook.mock.restore()
   syncBuiltinESMExports()
  }
 }
 assert.deepEqual(stress(),combined)
})
test('a frozen cash entry cannot conceal mutable approvals or a disappearing sibling below it',t=>{
 const {a,gross,stress,held}=concurrentFixture(t)
 const expected=stress()
 assert.equal(expected.status,'shared cash shortfall')
 for(const failure of [false,true]){
  const input=structuredClone(gross())
  const first=input.entries[0],second=input.entries[1]
  const approval=second.alternatives[0].review
  const lines=first.alternatives
  const original=lines[0]
  Object.freeze(input)
  Object.freeze(input.entries)
  Object.freeze(first)
  Object.freeze(second)
  Object.freeze(second.alternatives)
  Object.seal(approval)
  const target=join(a.folder,'issuer.json')
  const {openSync,closeSync,fstatSync}=fs
  let watched,changed=false,restored=false,late=0
  const hooks=[
   t.mock.method(fs,'openSync',function(path,...args){
    if(changed)late++
    const fd=openSync.call(this,path,...args)
    if(path===target)watched=fd
    return fd
   }),
   t.mock.method(fs,'fstatSync',function(fd,...args){
    const result=fstatSync.call(this,fd,...args)
    if(fd===watched&&!changed){
     changed=true
     delete lines[0]
     approval.verified=false
     if(failure)throw Error('private stamp')
    }
    return result
   }),
   t.mock.method(fs,'closeSync',function(fd){
    const result=closeSync.call(this,fd)
    if(fd===watched&&changed){
     lines[0]=original
     approval.verified=true
     restored=true
    }
    return result
   })
  ]
  try{
   syncBuiltinESMExports()
   assert.deepEqual(stress(input),held)
   assert.deepEqual([changed,restored,late],[true,true,0])
  }finally{
   for(const hook of hooks)hook.mock.restore()
   syncBuiltinESMExports()
  }
  assert.deepEqual(stress(input),expected)
 }
})
test('a final bank close cannot substitute the last original or restore a mutable selection on an issuer sweep',t=>{
 const {fixture,bank,gross,cost,held,at,a}=concurrentFixture(t)
 const wide=fixture(12,12,23000,12)
 const list=[wide,a],folders=list.map(x=>x.folder)
 const run=input=>concurrentCashLocal(folders,input,at,bank)
 const request=()=>structuredClone(gross(undefined,{},list))
 const last=join(wide.folder,wide.entry.context.matrix.rows.at(-1).sha256+'.txt')
 const bytes=readFileSync(last)
 const original=run(request())
 assert.equal(original.releases,2)
 assert.equal(original.release,false)
 for(const mode of ['replace','getter','failed stamp','close getter','close error',
  'terms','terms error','quote directory','quote directory error','quote','quote error']){
  const input=request(),approval=input.entries[1].alternatives[0].review
  // A sealed selection and a different mutable approval share the
  // same bank sweep. No later lookup may restore that approval.
  const evidence=input.entries[0].alternatives[0].evidence
  Object.freeze(evidence)
  Object.freeze(input.entries[0])
  const dir=join(wide.folder,'quotes')
  const watchedPath=mode.startsWith('terms')?join(dir,evidence.stress.hash):
   mode.startsWith('quote directory')?dir:mode.startsWith('quote')?join(dir,evidence.quoteHash):last
  const trigger=join(bank,cost.hash)
  let watched,armed=false,fired=false,late=0,called=0
  const hooks=[],open=fs.openSync,close=fs.closeSync,stat=fs.lstatSync
  function revoke(){
   fired=true
   Object.defineProperty(approval,'verified',{get(){called++;return true},configurable:true})
  }
  hooks.push(t.mock.method(fs,'openSync',function(path,...args){
   if(fired)late++
   const fd=open.call(this,path,...args)
   if(path===trigger)watched=fd
   return fd
  }))
  hooks.push(t.mock.method(fs,'closeSync',function(fd){
   const result=close.call(this,fd)
   if(fd===watched&&!armed){
    armed=true
    if(mode==='replace'){
     writeFileSync(last+'.new',bytes)
     fs.renameSync(last+'.new',last)
     fired=true
    }else if(mode.startsWith('close')){
     revoke()
     if(mode==='close error')throw Error('private failure')
    }
   }
   return result
  }))
  hooks.push(t.mock.method(fs,'lstatSync',function(path,...args){
   if(fired&&mode!=='replace'){
    late++
    Object.defineProperty(approval,'verified',{value:true,enumerable:true})
   }
   const value=stat.call(this,path,...args)
   if(armed&&!fired&&path===watchedPath){
    revoke()
    if(mode==='failed stamp'||mode.endsWith(' error'))throw Error('private failure')
   }
   return value
  }))
  try{
   syncBuiltinESMExports()
   assert.deepEqual(run(input),held,mode)
   assert.deepEqual([armed,fired,called,late],[true,true,0,0],mode)
  }finally{
   for(const hook of hooks)hook.mock.restore()
   syncBuiltinESMExports()
  }
 }
 assert.deepEqual(run(request()),original)
})
test('concurrent own cash uses dated debits before receipts, never borrowing another release surplus',async t=>{
 // These synchronous fault injections use explicit counters. Retaining every
 // filesystem call and stack in MockTracker exhausts the heap during replay.
 const active=new Map()
 function intercept(name,fn){
  assert.ok(!active.has(name))
  const original=fs[name]
  active.set(name,original)
  fs[name]=fn
  return ()=>{
   fs[name]=original
   active.delete(name)
  }
 }
 t.after(()=>{
  for(const [name,original] of active)fs[name]=original
  syncBuiltinESMExports()
  assert.equal(active.size,0)
 })
 const {root,sha,at,until,price,fixture,a,b,request,run,folders,bank,proof,opening,reserve,cost,gross,stress,held}=concurrentFixture(t)
 const result=run()
 assert.deepEqual(result,{status:'modeled',release:false,reviewRequired:true,releases:2,until,availableCents:24200,
  peakCents:24200,peakOn:'2027-01-31',shortOn:null,shortfallCents:0,lineHolds:[],endingTiedCents:0,
  exposureCentDays:3000*10+24000*30+1600*2+22600*18})
 assert.deepEqual(run([b,a]),result)
 const tight=run([a,b],{availableCents:24199})
 assert.equal(tight.shortfallCents,1)
 assert.equal(tight.shortOn,'2027-01-31')
 const late=run([a,b],{},{collection:'delay'})
 assert.equal(late.status,'shared cash shortfall')
 assert.equal(late.peakCents,45200)
 assert.equal(late.shortOn,'2027-02-02')
 const lost=run([a,b],{},{price:'2.2500',collection:'downside'})
 assert.equal(lost.endingTiedCents,22600)
 assert.equal(lost.peakCents,45200)
 assert.doesNotMatch(JSON.stringify(lost),/private|Bidder|event|quote|digest|probability/i)
 const small=run([a,fixture(3,3,22599)])
 assert.deepEqual(small.lineHolds,[1])
 assert.equal(small.status,'allocation shortfall')
 assert.deepEqual(run([a,a]),held)
 assert.deepEqual(run([a,fixture(4,1)]),held)
 for(const change of [{availableCents:1.5},{until:'2027-03-01'},{currency:'EUR'},{bidder:'Other'},
  {facility:1},{revenue:1},{options:1},{evidence:''}])assert.deepEqual(run([a,b],change),held)
 for(const pick of [{price:'4.21'},{collection:'downside'},{collection:'other'},{odds:1}])
  assert.deepEqual(run([a,b],{},pick),held)
 const data=request()
 // Exercise actual CLI initialization at a fixed fixture time.
 const cli=(args,value,clock=at)=>JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',
  "const Real=Date; globalThis.Date=class extends Real{constructor(...a){super(...(a.length?a:['"+clock+"']))}};"+
  "await import('./scripts/review-costs.mjs')",'scripts/review-costs.mjs',...args],{input:JSON.stringify(value)}))
 assert.deepEqual(cli(['--concurrent',...folders],data),result)
 assert.equal(cli([a.folder,'--sensitivity'],a.entry).conditional[0].points[1].settlement.peakCents,22600)
 assert.deepEqual(concurrentCashLocal(folders,data,context.deadline),held)
 data.pool.availableCents++
 assert.deepEqual(concurrentCashLocal(folders,data,at),held)
 const combined=stress()
 assert.deepEqual(combined,{status:'shared cash shortfall',release:false,reviewRequired:true,releases:2,
  until,openingCents:25200,obligations:2,endingOutsideCents:2601,endingTiedCents:2601,
  peakCents:25201,peakOn:'2027-02-08',shortOn:'2027-02-08',shortfallCents:1,lineHolds:[],
  exposureCentDays:result.exposureCentDays+1000+20*2601})
 assert.deepEqual(cli(['--reserved',bank,...folders],gross([cost,reserve])),combined)
 assert.deepEqual(stress(),combined)
 const only=stress(gross([reserve]))
 assert.equal(only.peakCents,25200)
 assert.equal(only.status,'modeled')
 assert.equal(only.endingTiedCents,0)
 assert.equal(stress(gross([{...reserve,releaseOn:'2027-03-01'}])).endingTiedCents,1000)
 const allocated=fixture(6,6,22599)
 assert.equal(concurrentCashLocal([a.folder,allocated.folder],gross([reserve],{},[a,allocated]),at,bank).status,'allocation shortfall')
 for(const row of [{outsideSelections:false},{on:'2026-12-19'},{on:'2027-02-29'},{releaseOn:'2027-01-29'},
  {releaseOn:null},{kind:'credit'},{verified:false},{cents:0},{cents:1.25},{income:1},
  {hash:opening.hash},{hash:proof('private supplier 1')},{hash:sha('missing')}])
  assert.deepEqual(stress(gross([{...reserve,...row}])),held)
 for(const req of [gross([]),gross([reserve,{...cost,id:reserve.id}]),gross([reserve,{...cost,hash:reserve.hash}]),
  gross([reserve],{availableCents:1}),gross([reserve],{opening:{...opening,at:'2026-12-19T12:00:00Z'}}),request()])
  assert.deepEqual(stress(req),held)
 const changed=gross()
 changed.pool.obligations=[{...reserve,cents:1001}]
 assert.deepEqual(stress(changed),held)
 assert.deepEqual(concurrentCashLocal(folders,gross(),at),held)
 // Historical only. One release collects above cost, another remains short.
 // Their surpluses cannot be netted against each other.
 const now='2027-03-01T13:00:00Z',original=gross()
 const payment=(id,installment,on,cents)=>({id,installment,on,cents,cleared:true,hash:proof('private payment '+id)})
 const payments=[[payment('P1','A','2027-01-31',8000),payment('P2','A','2027-02-02',2000),
  payment('P3','B','2027-01-31',32100)],[payment('P4','A','2027-02-21',1000)]]
 const statement={poolDigest:original.review.digest,at:now,through:until,currency:'USD',complete:true,
  hash:proof('private closed statement'),releases:original.pool.selections.map(({digest,price},i)=>({
   digest,price,event:original.entries[i].context.matrix.event,revision:original.entries[i].context.matrix.revision,
   complete:true,payments:payments[i]}))}
 const receipts=(s=statement)=>({original,statement:s,review:{verified:true,at:now,evidence:'private inspection',digest:poolDigest(s)}})
 const audit=(x=receipts())=>reconcileCashLocal(folders,x,bank,now)
 const denied={status:'verify receipt evidence',reviewRequired:true,release:false}
 const expected={status:'historical receipt comparison',reviewRequired:true,release:false,through:until,
  clearedCents:43100,uncollectedCents:41100,clearedLateCentDays:5000,modeledCostRecoveredCents:23600,aboveModeledCostCents:19500}
 assert.deepEqual(audit(),expected)
 // The first selected event can become invalid after its sensitivity
 // pass, even on the final bank receipt close. No partial totals survive.
 const first=a.entry.alternatives[0].evidence,laterEvidence=b.entry.alternatives[0].evidence
 const supplier=join(a.folder,'quotes',first.quoteHash)
 const terms=join(a.folder,'quotes',first.stress.hash)
 const originalPath=join(a.folder,sha('issuer 1')+'.pdf')
 function invalidate(check,trigger,target,rejected,withdraw=false){
  const saved=readFileSync(target),open=fs.openSync,close=fs.closeSync
  let fd,changed=false
  const opened=intercept('openSync',function(path,...args){
   const n=open.call(this,path,...args)
   if(path===trigger)fd=n
   return n
  })
  const closed=intercept('closeSync',function(n){
   const out=close.call(this,n)
   if(n===fd&&!changed){
    changed=true
    if(typeof withdraw==='function')withdraw()
    else if(withdraw)rmSync(target)
    else{
     writeFileSync(target+'.new',saved)
     fs.renameSync(target+'.new',target)
    }
   }
   return out
  })
  try{
   syncBuiltinESMExports()
   const actual=check()
   assert.equal(changed,true)
   assert.deepEqual(actual,rejected)
  }finally{
   opened();closed();syncBuiltinESMExports()
   writeFileSync(target,saved)
  }
 }
 invalidate(run,join(b.folder,'quotes',laterEvidence.quoteHash),supplier,held)
 invalidate(()=>run([a,b],{},{collection:'delay'}),join(b.folder,'quotes',laterEvidence.stress.hash),terms,held,true)
 invalidate(stress,join(bank,cost.hash),originalPath,held)
 const rescinded=structuredClone(gross())
 invalidate(()=>stress(rescinded),join(bank,cost.hash),supplier,held,()=>{
  rescinded.entries[0].alternatives[0].review.verified=false
 })
 const lastReceipt=join(bank,payments[1][0].hash)
 for(const target of [supplier,terms,join(a.folder,'issuer.json'),join(b.folder,'attempt.json')])
  invalidate(audit,lastReceipt,target,denied)
 assert.deepEqual(audit(),expected)
 assert.deepEqual(cli(['--receipts',bank,...folders],receipts(),now),expected)
 assert.deepEqual(reconcileCashLocal(folders,receipts(),bank,at),denied)
 assert.deepEqual(reconcileCashLocal(folders,receipts(),bank,'2027-03-02T00:00:01Z'),denied)
 const alter=(patch={},row={},top={})=>{
  const s=structuredClone(statement)
  Object.assign(s.releases[1].payments[0],patch)
  Object.assign(s.releases[1],row)
  return receipts(Object.assign(s,top))
 }
 assert.equal(audit(alter({},{payments:[]})).uncollectedCents,42100)
 for(const patch of [{id:'P1'},{installment:'X'},{on:'2027-02-19'},{on:'2027-03-01'},{cents:10001},
  {cents:0},{cents:1.5},{cleared:false},{hash:reserve.hash},{hash:payments[0][0].hash},
  {hash:statement.hash},{hash:sha('missing')},{revenue:1}])assert.deepEqual(audit(alter(patch)),denied)
 for(const patch of [{event:statement.releases[0].event},{revision:'other'},{price:'4.21'},{complete:false},
  {digest:statement.releases[0].digest}])assert.deepEqual(audit(alter({},patch)),denied)
 for(const patch of [{poolDigest:'other'},{through:'2027-02-27'},{currency:'CAD'},{complete:false},
  {hash:opening.hash},{releases:statement.releases.slice(1)}])assert.deepEqual(audit(alter({},{},patch)),denied)
 const stale=alter()
 stale.statement.releases[0].payments[0].cents--
 assert.deepEqual(audit(stale),denied)
 const rewritten=gross([{...reserve,cents:900},cost])
 assert.deepEqual(audit({...receipts(),original:rewritten}),denied)
 // Historical debits stay separate by release and by scheduled obligation.
 const debit=(id,on,cents)=>({id,on,cents,hash:proof('private expense '+id),cleared:true})
 const expense=(id,on,scheduledCents,...payments)=>({id,on,scheduledCents,payments})
 const closed=structuredClone(statement)
 closed.releases[0].expenses=[
  expense('supplier','2027-01-01',21000,debit('D1','2027-01-01',10000),debit('D2','2027-01-03',11040)),
  expense('pursuit','2026-12-22',1500,debit('D3','2026-12-21',1500)),
  expense('returns','2027-01-31',100)]
 closed.releases[1].expenses=[
  expense('returns','2027-01-31',100,debit('D4','2027-01-31',100)),
  expense('supplier','2027-02-02',21000,debit('D5','2027-02-02',20960)),
  expense('pursuit','2026-12-22',1500,debit('D6','2026-12-22',1600))]
 const compareExpenses=(input=receipts(closed))=>reconcileExpensesLocal(folders,input,bank,now)
 const expenseHold={reviewRequired:true,release:false,status:'verify expense and receipt evidence'}
 const change=(on,paidCents,receivedCents,closingTiedCents)=>({on,paidCents,receivedCents,closingTiedCents})
 const actualExposure={peakClosingCents:24140,peakOn:'2027-01-03',exposureCentDays:1341840,
  endingTiedCents:21660,recoveredCents:23540,excessCents:19560,releases:[
   {index:0,peakClosingCents:22540,peakOn:'2027-01-03',exposureCentDays:670620,
    endingTiedCents:0,recoveredCents:22540,excessCents:19560,changes:[
     change('2026-12-21',1500,0,1500),change('2027-01-01',10000,0,11500),
     change('2027-01-03',11040,0,22540),change('2027-01-31',0,40100,0),change('2027-02-02',0,2000,0)]},
   {index:1,peakClosingCents:22660,peakOn:'2027-02-02',exposureCentDays:671220,
    endingTiedCents:21660,recoveredCents:1000,excessCents:0,changes:[
     change('2026-12-22',1600,0,1600),change('2027-01-31',100,0,1700),
     change('2027-02-02',20960,0,22660),change('2027-02-21',0,1000,21660)]}
  ]}
 // Daily close counts the cutoff. No transfer of the first release's
 // excess even when it clears before a second release pays its supplier.
 const edge=structuredClone(closed)
 for(const r of edge.releases)for(const e of r.expenses)e.payments=[]
 edge.releases[1].expenses[0].payments=[debit('D20','2027-02-21',1000),debit('D21',until,42)]
 const end=compareExpenses(receipts(edge)).actualExposure
 assert.deepEqual(end.releases[1].changes,[change('2027-02-21',1000,1000,0),change(until,42,0,42)])
 assert.equal(end.peakOn,until)
 assert.equal(end.exposureCentDays,42)
 assert.equal(end.excessCents,42100)
 assert.equal(end.recoveredCents,1000)
 edge.releases[1].expenses[0].payments[0].on=until
 assert.equal(compareExpenses(receipts(edge)).actualExposure.exposureCentDays,42)
 edge.releases[1].expenses[0].payments=[]
 edge.releases[1].payments=[]
 const zero=compareExpenses(receipts(edge)).actualExposure
 assert.equal(zero.peakOn,null)
 assert.equal(zero.exposureCentDays,0)
 assert.deepEqual(zero.releases[1].changes,[])
 const overflow=structuredClone(closed)
 overflow.releases[0].expenses[0].payments[0].cents=200000000000000
 overflow.releases[0].expenses[0].payments[0].on='2026-12-21'
 assert.deepEqual(compareExpenses(receipts(overflow)),expenseHold)
 const both={...expected,actualExposure,status:'historical expense and receipt comparison',expenses:{
  scheduledCents:45200,clearedCents:45200,aboveScheduleCents:140,belowScheduleCents:140,
  earlyCentDays:1500,lateCentDays:22080}}
 assert.deepEqual(compareExpenses(),both)
 assert.deepEqual(cli(['--expenses',bank,...folders],receipts(closed),now),both)
 assert.deepEqual(audit(receipts(closed)),denied)
 assert.deepEqual(compareExpenses(receipts()),expenseHold)
 for(const change of [
  x=>x.pop(),x=>x.push(x[1]),x=>x[1].id='returns',x=>x[1].on='2027-02-03',
  x=>x[1].scheduledCents++,x=>x[1].extra=1,x=>x[1].payments=Array(97).fill({}),
  ...[{hash:reserve.hash},{hash:statement.hash},{hash:payments[0][0].hash},{hash:sha('missing')},
   {hash:closed.releases[0].expenses[0].payments[0].hash},{id:'D2'},{id:'P1'},{id:'BANK-1'},
   {cents:0},{cents:-1},{cents:1.2},{cents:Number.MAX_SAFE_INTEGER},{on:'2027-02-29'},
   {on:'2026-12-19'},{on:'2027-03-01'},{cleared:false},{income:1}]
   .map(p=>x=>Object.assign(x[1].payments[0],p))
 ]){
  const copy=structuredClone(closed)
  change(copy.releases[1].expenses)
  assert.deepEqual(compareExpenses(receipts(copy)),expenseHold)
 }
 const staleExpense=receipts(structuredClone(closed))
 staleExpense.statement.releases[0].expenses[0].payments[0].cents++
 assert.deepEqual(compareExpenses(staleExpense),expenseHold)
 // Same-day supplier payments cannot be combined or substituted by date.
 const split=fixture(7),splitPool=gross([reserve,cost],{},[a,split])
 const matched=structuredClone(closed),r=matched.releases[1]
 matched.poolDigest=splitPool.review.digest
 Object.assign(r,{digest:splitPool.pool.selections[1].digest,event:split.entry.context.matrix.event,
  revision:split.entry.context.matrix.revision})
 const splitAudit=()=>reconcileExpensesLocal([a.folder,split.folder],{...receipts(matched),original:splitPool},bank,now)
 assert.deepEqual(splitAudit(),expenseHold)
 r.expenses.splice(1,1,expense('supplier:B','2027-02-02',1000,debit('D7','2027-02-02',960)),
  expense('supplier:A','2027-02-02',20000,debit('D8','2027-02-02',20000)))
 assert.deepEqual(splitAudit(),both)
 r.expenses[1].id='supplier:A'
 assert.deepEqual(splitAudit(),expenseHold)
 const actual={at:now,statementDigest:poolDigest(closed),hash:proof('private outside statement'),complete:true,
  rows:[{id:reserve.id,kind:'hold',outsideSelections:true,originalHash:reserve.hash,hash:proof('hold history'),
   disposition:'returned',debit:debit('D9','2027-01-30',1000),return:debit('D10','2027-02-01',1000)},
  {id:cost.id,kind:'expense',outsideSelections:true,originalHash:cost.hash,hash:proof('cancelled expense'),
   disposition:'cancelled',debit:null,return:null},
  {id:'NEW',kind:'expense',outsideSelections:true,originalHash:null,hash:proof('new expense'),
   disposition:'paid',debit:debit('D11','2027-02-28',2600),return:null}]}
 const withOutside=(report=actual)=>({...receipts(closed),outside:{report,
  review:{verified:true,at:now,evidence:'private separate review',digest:poolDigest(report)}}})
 const outsideAudit=(req=withOutside())=>reconcileOutsideLocal(folders,req,bank,now)
 const combinedClosing={openingCents:25200,peakClosingCents:25140,peakOn:'2027-01-30',
  exposureCentDays:1346440,endingTiedCents:24260,shortOn:null,shortDays:0,shortfallCents:0,shortfallCentDays:0}
 // Scheduled receipts clear before the close. Jan 31 intraday funding
 // is higher than the close. Feb 8-19 are the only modeled short closes.
 const modeledClosing={openingCents:25200,peakClosingCents:25201,peakOn:'2027-02-08',
  exposureCentDays:combined.exposureCentDays+2601,endingTiedCents:2601,
  shortOn:'2027-02-08',shortDays:12,shortfallCents:1,shortfallCentDays:12}
 const none={firstOn:null,days:0,peakCents:0,peakOn:null,centDays:0}
 const below={firstOn:'2027-02-08',days:12,peakCents:1,peakOn:'2027-02-08',centDays:12}
 const gap=(firstOn,days,peakCents,centDays,peakOn=firstOn)=>({firstOn,days,peakCents,peakOn,centDays})
 const releases={above:gap('2026-12-21',68,22660,203640,'2027-02-20'),below:gap('2027-01-01',2,10900,21800)}
 const releaseRisk=gap('2027-02-08',13,61,781,'2027-02-20')
 // Replacing release payments alone would add 60 for twelve days
 // and 61 for one. Cancellation absorbs all of that extra shortage.
 const drivers=(above,less,interaction={above:none,below:releaseRisk})=>({
  exposure:{outside:{above,below:less},releases},
  shortfall:{outside:{above:none,below},releases:{above:releaseRisk,below:none},interaction}})
 const closingDrivers=drivers(gap('2027-01-31',1,1000,1000),gap('2027-02-08',21,2601,52021))
 // Release 1 already collected beyond cost before its final payment.
 // Only the second release has a lag that actually ties up more cash.
 const flat={above:none,below:none}
 const releaseDrivers={
  exposure:{expenses:{above:gap('2026-12-21',59,1500,7700),below:releases.below},
   uncollected:{above:gap('2027-02-20',9,21660,194940),below:none},
   clearanceLag:{above:gap('2027-02-20',1,1000,1000),below:none}},
  shortfall:{expenses:{above:gap('2027-02-08',12,60,720),below:none},uncollected:flat,clearanceLag:flat,
   interaction:{above:gap('2027-02-20',1,61,61),below:none}}}
 // Cleared amounts at their charge dates change the model by 100,
 // 140, 100 and 60 cents for 10, 30, 2 and 18 days. The split supplier
 // debit moves 11040 cents two days later, not its full invoice.
 const expenseDrivers={
  exposure:{clearedAmount:{above:gap('2026-12-22',60,140,6480,'2027-01-01'),below:none},
   paymentTiming:{above:gap('2026-12-21',1,1500,1500),below:gap('2027-01-01',2,11040,22080)}},
  shortfall:{clearedAmount:releaseDrivers.shortfall.expenses,paymentTiming:flat,interaction:flat}}
 const all={...both,expenseDrivers,releaseDrivers,closingDrivers,combinedClosing,modeledClosing,closingShortfallVariance:{above:none,below},status:'historical expenses, receipts and outside obligations',outside:{
  added:1,cancelled:1,changed:1,partialHolds:0,heldCentDays:2000,paidCents:2600,placedCents:1000,returnedCents:1000,
  heldCents:0,scheduledEndingCents:2601,observedEndingCents:2600}}
 assert.deepEqual(outsideAudit(),all)
 assert.deepEqual(cli(['--outside',bank,...folders],withOutside(),now),all)
 // Intraday spike on the 30th clears that day. Only the 12-day
 // shortage on the other scheduled obligation belongs in closing risk.
 const instantHold={...reserve,cents:2000,releaseOn:reserve.on,hash:proof('same date terms')}
 const spikePool=gross([instantHold,cost])
 assert.equal(stress(spikePool).peakCents,26000)
 const spikeStatement={...closed,poolDigest:spikePool.review.digest}
 const spikeReport=structuredClone(actual)
 spikeReport.statementDigest=poolDigest(spikeStatement)
 spikeReport.rows[0].originalHash=instantHold.hash
 const spike=outsideAudit({...withOutside(spikeReport),...receipts(spikeStatement),original:spikePool})
 assert.deepEqual(spike.modeledClosing,{...modeledClosing,exposureCentDays:modeledClosing.exposureCentDays-1000})
 assert.deepEqual(spike.closingShortfallVariance,all.closingShortfallVariance)
 assert.equal(spike.release,false)
 const outstanding=structuredClone(actual)
 outstanding.rows[0].return=null
 outstanding.rows[0].disposition='held'
 assert.deepEqual(outsideAudit(withOutside(outstanding)).outside,{...all.outside,returnedCents:0,heldCents:1000,heldCentDays:30000,
  observedEndingCents:3600})
 // Final-day expense crosses the opening amount by 60, despite
 // excess receipts in release zero. No unreviewed principal return.
 assert.deepEqual(outsideAudit(withOutside(outstanding)).combinedClosing,{...combinedClosing,
  peakClosingCents:25260,peakOn:until,exposureCentDays:1374440,endingTiedCents:25260,
  shortOn:until,shortDays:1,shortfallCents:60,shortfallCentDays:60})
 const overlap=structuredClone(actual)
 overlap.rows[2].debit.on='2027-01-29'
 // Jan 29-30, Feb 2-20. Jan 31 and Feb 1 stay below opening.
 assert.deepEqual(outsideAudit(withOutside(overlap)).combinedClosing,{...combinedClosing,
  peakClosingCents:27740,peakOn:'2027-01-30',exposureCentDays:1424440,
  shortOn:'2027-01-29',shortDays:21,shortfallCents:2540,shortfallCentDays:5220})
 assert.deepEqual(outsideAudit(withOutside(outstanding)).closingShortfallVariance,{
  above:{firstOn:until,days:1,peakCents:60,peakOn:until,centDays:60},below})
 const variance={above:{firstOn:'2027-01-29',days:21,peakCents:2540,peakOn:'2027-01-30',centDays:5208},below:none}
 assert.deepEqual(outsideAudit(withOutside(overlap)).closingShortfallVariance,variance)
 overlap.rows.reverse()
 assert.deepEqual(outsideAudit(withOutside(overlap)).closingShortfallVariance,variance)
 assert.equal(outsideAudit(withOutside(overlap)).combinedClosing.shortDays,21)
 // Across either direction, the independent effects plus one residual
 // must reconcile to the same-date variance, including the last close.
 const signed=x=>x.above.centDays-x.below.centDays
 const net=x=>Object.values(x).reduce((v,y)=>v+signed(y),0)
 for(const report of [actual,overlap,outstanding]){
  const v=outsideAudit(withOutside(report))
  assert.equal(net(v.closingDrivers.shortfall),signed(v.closingShortfallVariance))
  assert.equal(net(v.closingDrivers.exposure),v.combinedClosing.exposureCentDays-v.modeledClosing.exposureCentDays)
  assert.deepEqual(v.closingDrivers.exposure.releases,releases)
  for(const key of ['exposure','shortfall'])
   assert.equal(net(v.releaseDrivers[key]),signed(v.closingDrivers[key].releases))
  assert.deepEqual(v.releaseDrivers,releaseDrivers)
  assert.equal(v.release,false)
 }
 const expenseReplay=s=>{
  const report={...actual,statementDigest:poolDigest(s)}
  const v=outsideAudit({...withOutside(report),...receipts(s)})
  assert.equal(v.release,false)
  assert.equal(v.reviewRequired,true)
  for(const key of ['exposure','shortfall'])
   assert.equal(net(v.expenseDrivers[key]),signed(v.releaseDrivers[key].expenses))
  return v.expenseDrivers
 }
 const shifted=structuredClone(closed)
 shifted.releases[1].expenses[1].payments[0].on='2027-02-21'
 const shiftedResult=expenseReplay(shifted)
 assert.deepEqual(shiftedResult.exposure.clearedAmount,expenseDrivers.exposure.clearedAmount)
 // Original customer credit on the 20th fully absorbs this debit.
 // The timing change cancels the incremental shortfall as well.
 assert.deepEqual(shiftedResult.shortfall.paymentTiming,{above:none,below})
 assert.deepEqual(shiftedResult.shortfall.interaction,{above:none,below:gap('2027-02-08',12,60,720)})
 shifted.releases[0].expenses[0].payments.reverse()
 shifted.releases[1].expenses.reverse()
 assert.deepEqual(expenseReplay(shifted),shiftedResult)
 for(const r of shifted.releases)for(const e of r.expenses)for(const p of e.payments)p.on=e.on
 assert.deepEqual(expenseReplay(shifted).exposure.paymentTiming,flat)
 for(const r of shifted.releases)for(const e of r.expenses)e.payments=[]
 const emptySpend=expenseReplay(shifted)
 assert.deepEqual(emptySpend.exposure.paymentTiming,flat)
 assert.deepEqual(emptySpend.shortfall.paymentTiming,flat)
 assert.equal(emptySpend.exposure.clearedAmount.above.centDays,0)
 // Late installments on the same release restore only the cost still tied.
 // A larger balance may be outstanding on paper after full cost recovery.
 const replayPayments=(payments)=>{
  const s=structuredClone(closed)
  s.releases[1].payments=payments
  const report={...actual,statementDigest:poolDigest(s)}
  return outsideAudit({...withOutside(report),...receipts(s)})
 }
 const delayed=[payment('P5','A','2027-02-20',5000),payment('P6','B','2027-02-22',15000),
  payment('P7','B',until,5000)]
 const lateClose=replayPayments(delayed)
 assert.equal(lateClose.uncollectedCents,17100)
 assert.deepEqual(lateClose.releaseDrivers.exposure.uncollected,flat)
 assert.deepEqual(lateClose.releaseDrivers.exposure.clearanceLag,
  {above:gap('2027-02-20',8,17660,17660*2+2660*6),below:none})
 assert.deepEqual(replayPayments(delayed.slice().reverse()),lateClose)
 const onTime=replayPayments(delayed.map(p=>({...p,on:'2027-02-20'})))
 assert.deepEqual(onTime.releaseDrivers.exposure.clearanceLag,flat)
 const unpaid=replayPayments([])
 assert.deepEqual(unpaid.releaseDrivers.exposure.clearanceLag,flat)
 assert.deepEqual(unpaid.releaseDrivers.exposure.uncollected,
  {above:gap('2027-02-20',9,22660,22660*9),below:none})
 for(const result of [lateClose,onTime,unpaid]){
  assert.equal(result.release,false)
  assert.equal(result.reviewRequired,true)
  for(const key of ['exposure','shortfall'])
   assert.equal(net(result.releaseDrivers[key]),signed(result.closingDrivers[key].releases))
 }
 const outsideHold={reviewRequired:true,release:false,status:'verify outside evidence'}
 // The last independent bank proof can invalidate an already-read
 // statement without changing the underlying event selections.
 for(const revoke of [
  x=>x.review.verified=false,
  x=>x.statement.complete=false,
  x=>x.outside.review.verified=false,
  x=>x.outside.report.rows[0].disposition='held'
 ]){
  const input=structuredClone(withOutside())
  invalidate(()=>outsideAudit(input),join(bank,actual.rows[2].debit.hash),supplier,outsideHold,()=>revoke(input))
  assert.deepEqual(outsideAudit(),all)
 }
 const excessive=structuredClone(actual)
 excessive.rows[2].debit.cents=Number.MAX_SAFE_INTEGER-1000
 assert.deepEqual(outsideAudit(withOutside(excessive)),outsideHold)
 const partial=structuredClone(actual)
 const part=(id,on,cents)=>({...debit(id,on,cents),principalId:'D9',principalHash:partial.rows[0].debit.hash})
 partial.rows[0].disposition='partial'
 partial.rows[0].return=[part('RT1','2027-01-31',300),part('RT2','2027-02-01',200)]
 // 300 for one night, 200 for two, 500 for 30. All purchase and
 // receipt comparisons stay independent of the returned principal.
 // The outstanding hold plus late receipts crosses the threshold
 // on the final close. Neither change alone does so on that day.
 assert.deepEqual(outsideAudit(withOutside(outstanding)).closingDrivers.shortfall.interaction,
  {above:gap(until,1,60,60),below:releaseRisk})
 const half={...all,closingDrivers:drivers(gap('2027-01-31',9,700,4699),gap('2027-02-08',20,2101,42020)),combinedClosing:{...combinedClosing,exposureCentDays:1360140,endingTiedCents:24760},outside:{...all.outside,partialHolds:1,heldCentDays:15700,returnedCents:500,
  heldCents:500,observedEndingCents:3100}}
 assert.deepEqual(outsideAudit(withOutside(partial)),half)
 assert.deepEqual(cli(['--outside',bank,...folders],withOutside(partial),now),half)
 // Trace only the 500 still held at the original close. A subsequent
 // statement with no cleared return must carry the entire balance.
 {
  const base=withOutside(partial)
  const make=(prior,from,through,at,openingCents,closingCents,returns)=>{
   const report={priorDigest:poolDigest(prior),from,through,at,currency:'USD',complete:true,
    hash:proof('private follow-up '+through),rows:[{principalId:'D9',principalHash:partial.rows[0].debit.hash,
     openingCents,closingCents,returns}]}
   return {report,review:{at,verified:true,evidence:'private verification',digest:poolDigest(report)}}
  }
  const march=make(base,'2027-03-01','2027-03-31','2027-04-01T10:00:00Z',500,300,
   [part('RT4','2027-03-01',80),part('RT5','2027-03-31',120)])
  const april=make(march,'2027-04-01','2027-04-30','2027-05-01T10:00:00Z',300,300,[])
  const may=make(april,'2027-05-01','2027-05-31','2027-06-01T10:00:00Z',300,0,[part('RT6','2027-05-05',300)])
  const review=(windows,clock=windows.at(-1).report.at,source=base)=>
   outsideRecoveryLocal(folders,{base:source,windows},bank,clock)
  const hold={status:'verify recovery evidence',reviewRequired:true,release:false}
  const series=[march,april,may]
  const originalClose=structuredClone(base)
  const lastProof=join(bank,may.report.rows[0].returns[0].hash)
  for(const revoke of [
   x=>x.base.review.verified=false,
   x=>x.base.outside.review.verified=false,
   x=>x.windows[0].report.complete=false,
   x=>x.windows[1].review.evidence='',
   x=>x.windows[2].review.verified=false,
   x=>x.windows.pop()
  ]){
   const input=structuredClone({base,windows:series})
   invalidate(()=>outsideRecoveryLocal(folders,input,bank,may.report.at),lastProof,supplier,hold,()=>revoke(input))
  }
  // A later read could restore the old review before final validation.
  // Stop at the close that first witnessed a change, including during
  // replay of the original pool before the follow-up statements.
  for(const [trigger,select] of [
   [base.original.pool.opening.hash,x=>x.base.original.review],
   [base.statement.hash,x=>x.base.review],
   [base.outside.report.hash,x=>x.base.outside.review],
   [april.report.hash,x=>x.windows[0].review],
   [may.report.hash,x=>x.windows[1].review]
  ]){
   const input=structuredClone({base,windows:series}),grant=select(input)
   const open=fs.openSync,close=fs.closeSync
   let watched,revoked=false,extra=0
   const opened=intercept('openSync',function(path,...args){
    if(revoked){extra++;grant.verified=true}
    const fd=open.call(this,path,...args)
    if(path===join(bank,trigger))watched=fd
    return fd
   })
   const closed=intercept('closeSync',function(fd){
    const result=close.call(this,fd)
    if(fd===watched&&!revoked){revoked=true;grant.verified=false}
    return result
   })
   try{
    syncBuiltinESMExports()
    const result=outsideRecoveryLocal(folders,input,bank,may.report.at)
    assert.ok(revoked)
    assert.equal(extra,0)
    assert.deepEqual(result,hold)
   }finally{opened();closed();syncBuiltinESMExports()}
  }
  // A follow-up can replace the first statement with equal bytes.
  // A later proof must not open, even if the review still matches.
  for(const mode of ['same bytes','different bytes','removed','read restored on close','failed close']){
   const input=structuredClone({base,windows:series}),grant=input.windows[0].review
   const path=join(bank,march.report.hash),old=readFileSync(path)
   const open=fs.openSync,read=fs.readFileSync,close=fs.closeSync
   let watched,changed=false,extra=0
   const opened=intercept('openSync',function(file,...args){
    if(changed&&file!==path+'.new')extra++
    const fd=open.call(this,file,...args)
    if(file===join(bank,april.report.hash))watched=fd
    return fd
   })
   const reading=intercept('readFileSync',function(fd,...args){
    const bytes=read.call(this,fd,...args)
    if(fd===watched&&!changed&&mode==='read restored on close')grant.verified=false
    return bytes
   })
   const closed=intercept('closeSync',function(fd){
    const result=close.call(this,fd)
    if(fd!==watched||changed)return result
    changed=true
    if(mode==='read restored on close')grant.verified=true
    else if(mode==='failed close')throw Error('private close')
    else if(mode==='removed')rmSync(path)
    else{
     writeFileSync(path+'.new',mode==='same bytes'?old:'different')
     fs.renameSync(path+'.new',path)
    }
    return result
   })
   try{
    syncBuiltinESMExports()
    const result=outsideRecoveryLocal(folders,input,bank,may.report.at)
    assert.ok(changed,mode)
    assert.equal(extra,0,mode)
    assert.deepEqual(result,hold,mode)
   }finally{
    opened();reading();closed();syncBuiltinESMExports()
    writeFileSync(path,old)
   }
  }
  const revokedSeries=structuredClone({base,windows:series})
  const previousDigest=poolDigest({base,windows:series.slice(0,-1)})
  invalidate(()=>recoveryContinuityLocal(folders,revokedSeries,bank,previousDigest,may.report.at),lastProof,supplier,
   {...hold,status:'verify recovery continuity'},()=>{revokedSeries.windows[0].review.verified=false})
  // A byte-identical original swapped on the final proof close still
  // breaks the outer chain even if every prior digest matches.
  const chainInput=structuredClone({base,windows:series})
  invalidate(()=>recoveryContinuityLocal(folders,chainInput,bank,previousDigest,may.report.at),lastProof,originalPath,
   {...hold,status:'verify recovery continuity'})
  const outcome=review(series)
  assert.deepEqual(outcome,{status:'historical principal recovery',reviewRequired:true,release:false,
   cutoff:until,heldAtCutoffCents:500,recoveredAfterCutoffCents:500,heldCents:0,through:'2027-05-31',
   history:[{through:'2027-03-31',openingCents:500,recoveredCents:200,heldCents:300,openHolds:1},
    {through:'2027-04-30',openingCents:300,recoveredCents:0,heldCents:300,openHolds:1},
    {through:'2027-05-31',openingCents:300,recoveredCents:300,heldCents:0,openHolds:0}]})
  assert.deepEqual(base,originalClose)
  assert.deepEqual(outsideAudit(base),half)
  assert.deepEqual(cli(['--outside-recovery',bank,...folders],{base,windows:series},may.report.at),outcome)
  assert.equal(review([march,april]).heldCents,300)
  assert.deepEqual(review([march,may]),hold)
  assert.deepEqual(review([march],may.report.at),hold)
  assert.deepEqual(review(series,may.report.at,withOutside(actual)),hold)
  for(const change of [
   r=>r.from='2027-03-02',r=>r.through='2027-04-01',r=>r.priorDigest=closed.hash,
   r=>r.complete=false,r=>r.hash=closed.hash,r=>r.rows=[],r=>r.rows.push(r.rows[0]),
   (r,x)=>x.openingCents++,(r,x)=>x.closingCents--,(r,x)=>x.principalId='D11',
   (r,x,p)=>p.principalHash=reserve.hash,(r,x,p)=>p.cents=501,(r,x,p)=>p.id='RT1',
   (r,x,p)=>p.on=until,(r,x,p)=>p.cleared=false,(r,x,p)=>p.hash=partial.rows[0].return[0].hash
  ]){
   const copy=structuredClone(march),r=copy.report,x=r.rows[0]
   change(r,x,x.returns[0])
   copy.review.digest=poolDigest(r)
   assert.deepEqual(review([copy]),hold)
  }
  const replay=structuredClone(may)
  replay.report.rows[0].returns[0].hash=march.report.rows[0].returns[0].hash
  replay.review.digest=poolDigest(replay.report)
  assert.deepEqual(review([march,april,replay]),hold)
  const other=structuredClone(partial)
  const second=debit('D19','2027-02-28',500)
  other.rows.push({id:'BANK-9',kind:'hold',outsideSelections:true,originalHash:null,
   hash:proof('additional hold proof'),disposition:'held',debit:second,return:null})
  const pair=withOutside(other),window=structuredClone(march)
  window.report.priorDigest=poolDigest(pair)
  const comparePair=()=>{
   window.review.digest=poolDigest(window.report)
   return review([window],window.report.at,pair)
  }
  assert.deepEqual(comparePair(),hold)
  window.report.rows.unshift({principalId:second.id,principalHash:second.hash,openingCents:500,closingCents:500,returns:[]})
  assert.deepEqual(comparePair().history,[{through:'2027-03-31',openingCents:1000,recoveredCents:200,heldCents:800,openHolds:2}])
  // Offsetting the other hold can make the sum work without reconciling either debit.
  window.report.rows[0].closingCents=300
  window.report.rows[1].closingCents=500
  assert.deepEqual(comparePair(),hold)
  // A different allocation across March dates produces identical
  // balances and totals, even after re-signing every later statement.
  const continuity=(windows,prior,source=base)=>recoveryContinuityLocal(
   folders,{base:source,windows},bank,prior,windows.at(-1).report.at)
  const stop={reviewRequired:true,release:false,status:'verify recovery continuity'}
  // A fully cleared close needs a separately pinned base, no invented
  // March statement. Returns on placement and cutoff count 0 and 4 days.
  const settled=structuredClone(actual)
  for(const [id,on] of [['A','2027-02-24'],['B','2027-02-28']]){
   settled.rows.push({id:'EARLY-'+id,kind:'hold',outsideSelections:true,originalHash:null,
    hash:proof('closed hold '+id),disposition:'returned',debit:debit('FREEZE-'+id,'2027-02-24',375),
    return:debit('BACK-'+id,on,375)})
  }
  const cleared=withOutside(settled),basePin=poolDigest(cleared)
  const closeOnly=(source=cleared,key=basePin,at=now)=>
   recoveryContinuityLocal(folders,{base:source,windows:[]},bank,key,at)
  const terminal=closeOnly()
  assert.deepEqual(terminal,{reviewRequired:true,release:false,status:'historical principal recovery',
   cutoff:until,through:until,heldAtCutoffCents:0,recoveredAfterCutoffCents:0,heldCents:0,history:[],
   principalBalances:[],heldAfterCutoffCentDays:0,windowsVerified:0,
   continuityDigest:poolDigest({base:cleared,windows:[]}),
   lifetime:{throughCutoffCentDays:3500,heldCentDays:3500,principals:[2000,0,1500].map((heldCentDays,i)=>({
    position:i+1,openPosition:null,throughCutoffCentDays:heldCentDays,afterCutoffCentDays:0,heldCentDays}))}})
  assert.deepEqual(cli(['--outside-continuity',basePin,bank,...folders],{base:cleared,windows:[]},now),terminal)
  // Return-day totals are cash already recovered, never an extra
  // overnight balance. Pin the initial close even with no later windows.
  {
   const chain={base:cleared,windows:[]},pin=poolDigest(chain)
   const check=(x,prev,current)=>recoveryClearanceLocal(folders,x,bank,prev,current,now)
   const summary=check(chain,basePin,pin)
   assert.deepEqual(summary.positions.map(r=>[r.heldNights,r.clearedOn,r.confirmedThrough,r.confirmationLagDays]),[
    [2,'2027-02-01',until,27],[0,'2027-02-24',until,4],[4,until,until,0]])
   const aging=recoveryAgingLocal(folders,chain,bank,basePin,pin,['2027-02-01','2027-02-24',until],now)
   for(const [i,row] of summary.positions.entries()){
    assert.equal(aging.closes.reduce((sum,c)=>sum+c.principals[i].intervalCentDays,0),row.heldCentDays)
    assert.deepEqual(row.returnDays,[{on:row.clearedOn,returns:1,returnedCents:row.placedCents,
     heldNights:row.heldNights,closingCents:0}])
   }
   assert.equal(check(chain,'initial',pin).positions,undefined)
   const instant=structuredClone(settled)
   for(const r of instant.rows)if(r.kind==='hold'&&r.debit)r.return.on=r.debit.on
   const base=withOutside(instant),same={base,windows:[]}
   const zero=check(same,poolDigest(base),poolDigest(same))
   assert.equal(zero.heldCentDays,0)
   assert.ok(zero.positions.every(p=>p.heldNights===0&&p.sameDayReturnedCents===p.placedCents))
   assert.equal(check(same,poolDigest(base),pin).positions,undefined)
  }
  // Maximum chain. Two partial payouts on the same day, then a long
  // stretch without any returns through the last verified statement.
  {
   const windows=[]
   let prior=base,opening=500
   const check=()=>{
    const chain={base,windows},previous=poolDigest({base,windows:windows.slice(0,-1)})
    const pin=poolDigest(chain),asOf=windows.at(-1).report.at
    const result=recoveryClearanceLocal(folders,chain,bank,previous,pin,asOf)
    return {result,previous,chain,pin,asOf}
   }
   for(let n=1;n<=25;n++){
    const day=i=>'2027-03-'+String(i).padStart(2,'0')
    const events=n===1?[part('M1',day(n),50),part('M2',day(n),150)]:
     n===24?[part('M3',day(n),200)]:[]
    const closing=opening-events.reduce((n,r)=>n+r.cents,0)
    prior=make(prior,day(n),day(n),day(n+1)+'T10:00:00Z',opening,closing,events)
    opening=closing
    windows.push(prior)
    if(n!==24)continue
    const {result,chain,previous,pin,asOf}=check()
    const [p]=result.positions
    assert.deepEqual([p.heldNights,p.clearedOn,p.confirmedThrough,p.confirmationLagDays,p.closingCents],
     [54,null,null,null,100])
    assert.deepEqual(p.returnDays.slice(-2),[
     {on:day(1),returns:2,returnedCents:200,heldNights:30,closingCents:300},
     {on:day(24),returns:1,returnedCents:200,heldNights:53,closingCents:100}])
    assert.equal(p.heldCentDays,15700+23*300+100)
    const aging=recoveryAgingLocal(folders,chain,bank,previous,pin,
     [until,...windows.map(w=>w.report.through)],asOf)
    assert.equal(aging.closes.at(-1).oldestDays,p.heldNights)
    assert.equal(aging.intervals.reduce((n,c)=>n+c.intervalCentDays,0),p.heldCentDays)
    assert.equal(aging.intervals[1].returnedCents,p.returnDays.at(-2).returnedCents)
    assert.doesNotMatch(JSON.stringify(result),/M1|D9|principalId|hash|private|digest/i)
   }
   assert.deepEqual(check().result,{reviewRequired:true,release:false,status:'verify principal clearance'})
  }
  assert.deepEqual(review([],now,cleared),hold)
  assert.deepEqual(closeOnly(cleared,'initial'),stop)
  assert.deepEqual(closeOnly(cleared,basePin,march.report.at),stop)
  assert.deepEqual(closeOnly(base,poolDigest(base)),stop)
  assert.deepEqual(closeOnly(withOutside()),stop)
  // Fully settled installments still need each distinct proof, amount
  // and principal binding. A balanced closing sum cannot replace them.
  // A second debit of the identical amount clears later. Do not
  // lose the first gross placement, even on an omitted zero close.
  {
   const events=structuredClone(settled)
   const [a,b]=events.rows.slice(-2)
   a.return=[125,250].map((cents,i)=>({...debit('FAST-'+i,a.debit.on,cents),
    principalId:a.debit.id,principalHash:a.debit.hash}))
   b.debit.on='2027-02-26'
   const base=withOutside(events),chain={base,windows:[]}
   const prior=poolDigest(base),pin=poolDigest(chain)
   const age=days=>recoveryAgingLocal(folders,chain,bank,prior,pin,days,now)
   const dates=['2027-02-23','2027-02-24','2027-02-26',until]
   const full=age(dates)
   assert.equal(full.afterLastClose,null)
   assert.deepEqual(full.intervals.slice(1).map(r=>[r.openingCents,r.placedCents,r.returns,r.returnedCents,
    r.clearedPlacements,r.partialPlacements,r.carriedFromPlacementCents,r.closingCents,r.intervalCentDays]),
    [[0,375,2,375,1,0,0,0,0],[0,375,0,0,0,0,375,375,375],[375,0,1,375,0,0,0,0,375]])
   const first=age(dates.slice(0,1))
   assert.equal(first.closes.length,1)
   assert.deepEqual(first.intervals,full.intervals.slice(0,1))
   const {principals:detail,...remainder}=first.afterLastClose
   assert.deepEqual(detail.map(p=>[p.position,p.openingCents,p.placedCents,p.returns,p.returnedCents,
    p.sameDayReturns,p.sameDayReturnedCents,p.closingCents,p.openingAgeCentDays,p.intervalCentDays,
    p.returnedCentDays,p.closingAgeCentDays]),[
     [1,0,0,0,0,0,0,0,0,0,0,0],[2,0,375,2,375,2,375,0,0,0,0,0],
     [3,0,375,1,375,0,0,0,0,750,750,0]])
   assert.deepEqual(remainder,{from:'2027-02-24',through:until,openingCents:0,placements:2,
    placedCents:750,returns:3,returnedCents:750,sameDayReturns:2,sameDayReturnedCents:375,
    clearedPlacements:1,partialPlacements:0,carriedFromPlacementCents:375,closingCents:0,intervalCentDays:750,
    openingPositions:0,unchangedPrior:0,partialPrior:0,clearedPrior:0,priorReturnedCents:0,
    priorStillHeldCents:0,newStillHeldCents:0,returnedAfterPlacementCents:375,
    priorCentDays:0,newCentDays:750,priorReturns:0,returnsAfterPlacement:1,
    openingAgeCentDays:0,returnedCentDays:750,closingAgeCentDays:0})
   assert.deepEqual(age(dates.slice(0,-1)).afterLastClose,full.intervals.at(-1))
   assert.equal(first.release,false)
   assert.deepEqual(cli(['--outside-aging',prior,pin,dates[0],bank,...folders],chain,now),first)
   const path=join(bank,b.return.hash),saved=readFileSync(path)
   try{writeFileSync(path,'altered');assert.deepEqual(age([dates[0]]),{reviewRequired:true,release:false,status:'verify principal aging'})}
   finally{writeFileSync(path,saved)}
  }
  // Two older holds clear while two new ones are placed around a
  // skipped close. Identical gross debits and a zero terminal balance
  // cannot establish which principal was exposed on each night.
  {
   const events=structuredClone(settled)
   const [a,b]=events.rows.slice(-2)
   a.debit.on='2027-02-21'
   b.debit.on='2027-02-22'
   a.return.on='2027-02-25'
   b.return.on='2027-02-27'
   for(const [id,start,end] of [['C','24','27'],['D','26','28']]){
    const principal=debit('FROZEN-'+id,'2027-02-'+start,375)
    events.rows.push({...a,id:'ADDED-'+id,hash:proof('new hold '+id),debit:principal,
     return:[[end,275],[start,100]].map(([day,amount])=>({...debit('PAID-'+id+day,'2027-02-'+day,amount),
      principalId:principal.id,principalHash:principal.hash}))})
   }
   const age=days=>{
    const base=withOutside(events),chain={base,windows:[]}
    return recoveryAgingLocal(folders,chain,bank,poolDigest(base),poolDigest(chain),days,now)
   }
   const dates=['23','24','25','26','27','28'].map(d=>'2027-02-'+d)
   const sparse=age([dates[0]]),period=sparse.afterLastClose
   assert.equal(sparse.release,false)
   assert.deepEqual(period,age([dates[0],until]).intervals[1])
   assert.deepEqual([period.openingPositions,period.clearedPrior,period.placements,period.partialPlacements,
    period.priorReturns,period.sameDayReturns,period.returnsAfterPlacement,period.closingCents],[2,2,2,2,2,2,2,0])
   assert.deepEqual([period.priorCentDays,period.newCentDays,period.intervalCentDays],[1500,1375,2875])
   const daily=age(dates).intervals.slice(1)
   const retired=r=>[r.openingAgeCentDays,r.returnedCentDays,r.closingAgeCentDays]
   // Identical placements and a zero closing balance. Reconcile the
   // lifetime nights retired by each distinct set of installments.
   assert.deepEqual(period.principals.map(retired),[
    [0,0,0],[1125,1500,0],[750,1875,0],[0,825,0],[0,550,0]])
   for(const [i,p] of period.principals.entries()){
    const detail=daily.map(d=>d.principals[i])
    for(const key of ['placedCents','returns','returnedCents','sameDayReturnedCents','returnedCentDays','intervalCentDays'])
     assert.equal(detail.reduce((sum,q)=>sum+q[key],0),p[key])
    for(const [n,q] of detail.entries()){
     assert.equal(q.openingAgeCentDays,n?detail[n-1].closingAgeCentDays:p.openingAgeCentDays)
     assert.equal(q.openingAgeCentDays+q.intervalCentDays,q.returnedCentDays+q.closingAgeCentDays)
    }
   }
   assert.deepEqual(retired(period),[1875,4750,0])
   assert.deepEqual(daily.map(retired),[[1875,0,2900],[2900,1500,2050],[2050,0,2975],[2975,2700,550],[550,550,0]])
   const base=withOutside(events),audit={base,windows:[]}
   const proofDays=recoveryClearanceLocal(folders,audit,bank,poolDigest(base),poolDigest(audit),now).movementDays
   for(const r of daily)assert.equal(r.returnedCentDays,proofDays.find(d=>d.on===r.through).returnedCentDays)
   assert.equal(daily.reduce((n,r)=>n+r.returnedCentDays,0),period.returnedCentDays)
   assert.deepEqual(daily.map(r=>[r.priorCentDays,r.newCentDays]),[[750,275],[650,0],[650,275],[275,0],[0,0]])
   for(const key of ['intervalCentDays','placements','placedCents','returns','returnedCents','sameDayReturns'])
    assert.equal(daily.reduce((n,r)=>n+r[key],0),period[key])
   assert.doesNotMatch(JSON.stringify(period),/FROZEN|PAID|principalHash/)
  }
  const splitClose=structuredClone(settled)
  for(const [row,dates] of [[splitClose.rows[0],[[300,'2027-01-31'],[700,'2027-02-03']]],
    [splitClose.rows.at(-1),[[125,'2027-02-26'],[250,until]]]]){
   row.return=dates.map(([cents,on],i)=>({...debit('SPLIT-'+row.debit.id+'-'+i,on,cents),
    principalId:row.debit.id,principalHash:row.debit.hash}))
  }
  const installments=withOutside(splitClose),pinClose=poolDigest(installments)
  const splitResult=closeOnly(installments,pinClose)
  assert.deepEqual(splitResult,{...terminal,continuityDigest:poolDigest({base:installments,windows:[]}),
   lifetime:{throughCutoffCentDays:4350,heldCentDays:4350,principals:terminal.lifetime.principals.map((p,i)=>
    ({...p,throughCutoffCentDays:[3100,0,1250][i],heldCentDays:[3100,0,1250][i]}))}})
  assert.deepEqual(review([],now,installments),hold)
  const settledBoundary=recoveryCutoffLocal(folders,{base:installments,windows:[]},bank,
   pinClose,splitResult.continuityDigest,'2027-02-26',now)
  assert.deepEqual(settledBoundary.principals.map(p=>p.carriedCents),[0,0,250])
  assert.equal(settledBoundary.afterDayCentDays,250)
  assert.equal(settledBoundary.throughDayCentDays,4100)
  assert.equal(settledBoundary.endingCents,0)
  // A same-day placement is still two gross movements with no
  // overnight exposure. A previous debit clearing alongside it is
  // independent even when its proof amount happens to be identical.
  {
   const events=structuredClone(splitClose)
   events.rows.push({id:'PRIOR',kind:'hold',outsideSelections:true,originalHash:null,
    hash:proof('prior debit proof'),disposition:'returned',debit:debit('PRIOR-D','2027-02-22',375),
    return:debit('PRIOR-R','2027-02-24',375)})
   const current=withOutside(events),chain={base:current,windows:[]}
   const pin=poolDigest(current),digest=poolDigest(chain)
   const run=(day,previous=pin)=>recoveryMovementsLocal(folders,chain,bank,previous,digest,'2027-02-'+day,now)
   const before=run(23),same=run(24),after=run(25)
   assert.equal(before.laterPlacedCents,750)
   assert.equal(before.laterReturnedCents,1125)
   assert.equal(same.status,'historical principal movements')
   assert.deepEqual([same.openingCents,same.placements,same.placedCents,same.returns,same.returnedCents,
    same.sameDayReturns,same.sameDayReturnedCents,same.closingCents,same.endingCents],[375,2,750,2,750,1,375,375,0])
   assert.deepEqual(same.principals.map(r=>[r.sameDayReturnedCents,r.throughDayCentDays,r.afterDayCentDays]),
    [[0,3100,0],[375,0,0],[0,375,875],[0,750,0]])
   assert.equal(after.openingCents,same.closingCents)
   assert.equal(after.sameDayReturns,0)
   assert.equal(run(24,'initial').principals,undefined)
   assert.equal(same.release,false)
   assert.deepEqual(cli(['--outside-movements',pin,digest,'2027-02-24',bank,...folders],chain,now),same)
   const file=join(bank,events.rows.at(-1).return.hash)
   writeFileSync(file,'substitute')
   try{assert.equal(run(24).status,'verify principal movements')}
   finally{proof('private expense PRIOR-R')}
   assert.deepEqual(run(24),same)
  }
  for(const row of [splitClose.rows[0],splitClose.rows.at(-1)])for(const p of row.return){
   const path=join(bank,p.hash)
   writeFileSync(path,'changed proof')
   try{assert.deepEqual(closeOnly(installments,pinClose),stop)}
   finally{proof('private expense '+p.id)}
  }
  assert.deepEqual(closeOnly(installments,pinClose),splitResult)
  const wrong=structuredClone(splitClose)
  wrong.rows[0].return[0].principalHash=wrong.rows.at(-1).debit.hash
  const reassigned=withOutside(wrong)
  assert.deepEqual(closeOnly(reassigned,poolDigest(reassigned)),stop)
  const alteredClose=structuredClone(settled)
  alteredClose.rows.at(-1).return.cents--
  const rechecked=withOutside(alteredClose)
  assert.deepEqual(closeOnly(rechecked,poolDigest(rechecked)),stop)
  // Two independent debits start with identical balances. Settle the
  // second first, then attempt to transfer its evidence to the survivor.
  const firstPair=structuredClone(window)
  const [extra,main]=firstPair.report.rows
  Object.assign(extra,{closingCents:400,returns:[{...debit('RT10','2027-03-09',100),
   principalId:second.id,principalHash:second.hash}]})
  main.closingCents=300
  const sign=w=>{w.review.digest=poolDigest(w.report);return w}
  const firstPin=continuity([sign(firstPair)],'initial',pair)
  assert.deepEqual(firstPin.principalBalances,[
   {position:1,atCutoffCents:500,recoveredCents:200,heldCents:300,clearedThrough:null,heldCentDays:12900},
   {position:2,atCutoffCents:500,recoveredCents:100,heldCents:400,clearedThrough:null,heldCentDays:13200}])
  // Day 1 return contributes zero nights, day 31 contributes 30.
  // On the second hold 500 cents remain for 8 days, then 400 for 23.
  assert.equal(firstPin.heldAfterCutoffCentDays,26100)
  const openBoundary=recoveryCutoffLocal(folders,{base:pair,windows:[firstPair]},bank,
   'initial',firstPin.continuityDigest,'2027-03-01',firstPair.report.at)
  assert.equal(openBoundary.carriedCents,920)
  assert.equal(openBoundary.endingCents,700)
  assert.equal(openBoundary.throughDayCentDays,17120)
  assert.equal(openBoundary.afterDayCentDays,25180)
  // Two placements each return in installments on placement day.
  // The same 500-cent balances survive the frozen close. The follow-up
  // statement reverses row order and clears only part of each balance.
  {
   const concurrent=structuredClone(other),day='2027-01-30'
   const a=concurrent.rows[0],b=concurrent.rows.at(-1)
   for(const p of a.return)p.on=day
   Object.assign(b.debit,{on:day,cents:700})
   b.disposition='partial'
   b.return=[1,2].map(n=>({...debit('PAIR-'+n,day,100),principalId:b.debit.id,principalHash:b.debit.hash}))
   const inspect=(report,on)=>{
    const base=withOutside(report),next=structuredClone(firstPair)
    next.report.priorDigest=poolDigest(base)
    const input={base,windows:[sign(next)]}
    return recoveryMovementsLocal(folders,input,bank,'initial',poolDigest(input),on,next.report.at)
   }
   const placed=inspect(concurrent,day)
   assert.equal(placed.status,'historical principal movements')
   assert.deepEqual([placed.placements,placed.placedCents,placed.sameDayReturns,placed.sameDayReturnedCents,
    placed.partialPlacements,placed.clearedPlacements,placed.newStillHeldCents,placed.priorStillHeldCents,
    placed.laterReturnedCents,placed.endingCents],[2,1700,4,700,2,0,1000,0,300,700])
   assert.deepEqual(placed.principals.map(p=>[p.sameDayReturns,p.newStillHeldCents,p.endingCents]),[[2,500,300],[2,500,400]])
   const frozen=inspect(concurrent,until),follow=inspect(concurrent,'2027-03-01')
   assert.equal(frozen.priorStillHeldCents,1000)
   assert.equal(frozen.newStillHeldCents,0)
   assert.equal(frozen.throughDayCentDays,30000)
   assert.deepEqual([follow.priorReturns,follow.priorReturnedCents,follow.priorStillHeldCents,
    follow.newStillHeldCents,follow.partialPlacements,follow.endingCents],[1,80,920,0,0,700])
   assert.equal(follow.release,false)
   b.return.reverse()
   assert.deepEqual(inspect(concurrent,day),placed)
   b.return[0].hash=a.return[0].hash
   assert.equal(inspect(concurrent,day).principals,undefined)
  }
  // Equal deposits, two settlement days straddling leap day and
  // three installments on the first. Reversed statement order must
  // not transfer the last settlement or its lag to the other deposit.
  {
   const report=structuredClone(other)
   const x=report.rows[0],y=report.rows.at(-1)
   Object.assign(x,{disposition:'held',return:null})
   Object.assign(x.debit,{on:until,cents:500})
   const start=withOutside(report)
   const window=(previous,from,through,at,rows)=>{
    const report={priorDigest:poolDigest(previous),from,through,at,rows,complete:true,
     currency:'USD',hash:proof('private later window '+through)}
    return {report,review:{at,verified:true,evidence:'private verification',digest:poolDigest(report)}}
   }
   const entry=(p,...payments)=>({
    principalId:p.id,principalHash:p.hash,openingCents:500,
    closingCents:500-payments.reduce((s,[,,n])=>s+n,0),
    returns:payments.map(([id,on,n])=>({...debit(id,on,n),principalId:p.id,principalHash:p.hash}))
   })
   const leap='2028-02-29',next='2028-03-01',asOf='2028-03-06T10:00:00Z'
   const first=window(start,'2027-03-01','2028-02-28',leap+'T10:00:00Z',[entry(x.debit),entry(y.debit)])
   const last=window(first,leap,'2028-03-05',asOf,[
    entry(y.debit,['DAY-A',leap,250],['DAY-B',leap,250]),
    entry(x.debit,['DAY-C',next,300],['DAY-D',leap,200])])
   const chain={base:start,windows:[first,last]},prior=poolDigest({base:start,windows:[first]})
   const inspect=(prev=prior,key=poolDigest(chain))=>recoveryClearanceLocal(folders,chain,bank,prev,key,asOf)
   const key=poolDigest(chain),summary=inspect()
   const stop={reviewRequired:true,release:false,status:'verify principal clearance'}
   assert.equal(summary.status,'historical principal clearance')
   assert.deepEqual(summary.positions.map(r=>[r.heldNights,r.confirmationLagDays,r.heldCentDays]),
    [[367,4,183300],[366,5,183000]])
   assert.equal(summary.heldCentDays,366300)
   assert.deepEqual(summary.movementDays.map(d=>[d.on,d.placements,d.principalsReturning,d.returns,
    d.returnedCents,d.cleared,d.returnedCentDays,d.closingCents,d.nights]),[
    [until,2,0,0,0,0,0,1000,366],[leap,0,2,3,700,1,256200,300,1],[next,0,1,1,300,1,110100,0,5]])
   assert.doesNotMatch(JSON.stringify(summary),/DAY-|D19|D9|principalId|hash|private|digest/i)
   assert.deepEqual(inspect(key,prior),stop)
   last.report.rows.reverse()
   last.review.digest=poolDigest(last.report)
   assert.deepEqual(inspect(prior,key),stop)
   assert.deepEqual(inspect(),summary)
   // Replace a verified return just as the next proof is opened. Even
   // identical bytes at the same path cannot complete this replay.
   const changed=join(bank,last.report.rows[0].returns[0].hash)
   const trigger=join(bank,last.report.rows[1].returns[0].hash)
   const bytes=readFileSync(changed),original=fs.openSync
   let fired=false
   const opened=intercept('openSync',function(path,...args){
    if(!fired&&path===trigger){
     fired=true
     writeFileSync(changed+'.tmp',bytes)
     fs.renameSync(changed+'.tmp',changed)
    }
    return original.call(this,path,...args)
   })
   try{
    syncBuiltinESMExports()
    const result=inspect()
    assert.ok(fired)
    assert.deepEqual(result,stop)
   }finally{opened();syncBuiltinESMExports()}
   assert.deepEqual(inspect(),summary)
  }
  // A prior hold clears on the same day as a reversal and partial
  // clearance. A fourth debit remains open until the cutoff.
  {
   const mixed=structuredClone(settled)
   const [instant,split]=mixed.rows.slice(-2)
   const on='2027-02-01',next='2027-02-02'
   instant.debit.on=instant.return.on=split.debit.on=on
   split.return=[['PART-A',on,75],['PART-B',on,50],['PART-C',next,250]].map(([id,day,cents])=>({
    ...debit(id,day,cents),principalId:split.debit.id,principalHash:split.debit.hash}))
   mixed.rows.push({id:'CARRY',kind:'hold',outsideSelections:true,originalHash:null,
    hash:proof('independent carry'),disposition:'returned',debit:debit('CARRY-D','2027-01-31',400),
    return:debit('CARRY-R',until,400)})
   const inspect=()=>{
    const base=withOutside(mixed),chain={base,windows:[]}
    return recoveryClearanceLocal(folders,chain,bank,poolDigest(base),poolDigest(chain),now)
   }
   const result=inspect()
   assert.equal(result.status,'historical principal clearance')
   assert.deepEqual(result.movementDays.map(d=>[d.on,d.openingPositions,d.openingCents,d.priorReturnedCents,
    d.priorCleared,d.priorStillHeldCents,d.sameDayReturnedCents,d.clearedPlacements,d.partialPlacements,
    d.carriedFromPlacementCents,d.closingPositions,d.closingCents]),[
    ['2027-01-30',0,0,0,0,0,0,0,0,1000,1,1000],
    ['2027-01-31',1,1000,0,0,1000,0,0,0,400,2,1400],
    [on,2,1400,1000,1,400,500,1,1,250,2,650],
    [next,2,650,250,1,400,0,0,0,0,1,400],
    [until,1,400,400,1,0,0,0,0,0,0,0]])
   assert.equal(result.heldCentDays,13450)
   assert.equal(result.release,false)
   assert.doesNotMatch(JSON.stringify(result),/CARRY|PART-|private|digest|hash|principalId/)
   split.return.reverse()
   mixed.rows.reverse()
   assert.deepEqual(inspect().movementDays,result.movementDays)
   for(const hash of [mixed.rows[0].debit.hash,mixed.rows.at(-1).return.hash]){
    const path=join(bank,hash),saved=readFileSync(path)
    try{
     writeFileSync(path,'withdrawn')
     assert.deepEqual(inspect(),{reviewRequired:true,release:false,status:'verify principal clearance'})
    }finally{writeFileSync(path,saved)}
   }
   assert.deepEqual(inspect().movementDays,result.movementDays)
  }
  // Gross same-day flows must fit exactly even when the two closing
  // balances are zero. One additional cent cannot disappear in netting.
  {
   const events=structuredClone(settled)
   const [a,b]=events.rows.slice(-2)
   const max=Number.MAX_SAFE_INTEGER
   const evaluate=()=>{
    const base=withOutside(events),chain={base,windows:[]}
    return recoveryMovementsLocal(folders,chain,bank,poolDigest(base),poolDigest(chain),a.debit.on,now)
   }
   a.debit.cents=a.return.cents=Math.floor(max/2)
   b.debit.cents=b.return.cents=max-a.debit.cents-1000
   b.return.on=a.debit.on
   const clearance=()=>{
    const base=withOutside(events),chain={base,windows:[]}
    return recoveryClearanceLocal(folders,chain,bank,poolDigest(base),poolDigest(chain),now)
   }
   const limit=evaluate()
   assert.equal(clearance().movementDays.at(-1).returnedCents,max-1000)
   assert.deepEqual([limit.placedCents,limit.sameDayReturnedCents,limit.clearedPlacements,
    limit.newStillHeldCents,limit.closingCents],[max-1000,max-1000,2,0,0])
   const inspect=()=>{
    const base=withOutside(events),chain={base,windows:[]}
    return recoveryAgingLocal(folders,chain,bank,poolDigest(base),poolDigest(chain),['2027-01-29'],now)
   }
   const tail=inspect().afterLastClose
   assert.deepEqual([tail.placedCents,tail.returnedCents,tail.sameDayReturnedCents,tail.clearedPlacements,
    tail.carriedFromPlacementCents,tail.intervalCentDays],[max,max,max-1000,2,1000,2000])
   assert.deepEqual([tail.openingAgeCentDays,tail.returnedCentDays,tail.closingAgeCentDays],[0,2000,0])
   b.debit.cents++;b.return.cents++
   assert.deepEqual(inspect(),{reviewRequired:true,release:false,status:'verify principal aging'})
   assert.equal(evaluate().status,'verify principal movements')
   assert.equal(clearance().status,'verify principal clearance')
  }
  const secondPair=make(firstPair,'2027-04-01','2027-04-30',april.report.at,300,300,[])
  const clearing={...debit('RT11','2027-04-16',400),principalId:second.id,principalHash:second.hash}
  secondPair.report.rows.push({...extra,openingCents:400,closingCents:0,returns:[clearing]})
  const twoWindows=[firstPair,sign(secondPair)]
  const secondPin=continuity(twoWindows,firstPin.continuityDigest,pair)
  assert.equal(secondPin.heldCents,300)
  assert.equal(secondPin.principalBalances[1].clearedThrough,'2027-04-30')
  const last=make(secondPair,'2027-05-01','2027-05-31',may.report.at,300,0,may.report.rows[0].returns)
  const finish=w=>continuity([...twoWindows,sign(w)],secondPin.continuityDigest,pair)
  const final=finish(last)
  assert.equal(final.heldCents,0)
  assert.equal(final.recoveredAfterCutoffCents,1000)
  assert.deepEqual(final.principalBalances.map(x=>x.clearedThrough),['2027-05-31','2027-04-30'])
  assert.ok(!JSON.stringify(final).includes(second.hash))
  assert.deepEqual(final.history.map(x=>x.heldCentDays),[26100,15000,1200])
  assert.deepEqual(final.principalBalances.map(x=>x.heldCentDays),[23100,19200])
  assert.equal(final.heldAfterCutoffCentDays,42300)
  // One debit settled in pieces, the other placed on the boundary day.
  assert.deepEqual(final.lifetime,{throughCutoffCentDays:16200,heldCentDays:58500,principals:[
   {position:1,openPosition:1,throughCutoffCentDays:15700,afterCutoffCentDays:23100,heldCentDays:38800},
   {position:2,openPosition:2,throughCutoffCentDays:500,afterCutoffCentDays:19200,heldCentDays:19700}]})
  assert.equal(firstPin.lifetime.heldCentDays,42300)
  assert.equal(secondPin.heldAfterCutoffCentDays,41100)
  // The other principal has already cleared. A change to its earlier
  // proof while opening the surviving principal's next statement must
  // stop both reports before reading that statement or a later return.
  {
   const prefix=secondPin.continuityDigest
   const chain={base:pair,windows:[...twoWindows,last]}
   const digest=poolDigest(chain)
   const run=(input,cut)=>cut?
    recoveryCutoffLocal(folders,input,bank,prefix,digest,'2027-04-16',last.report.at):
    recoveryContinuityLocal(folders,input,bank,prefix,last.report.at)
   const boundary=run(chain,true)
   assert.equal(boundary.principals.length,2)
   const changed=join(bank,clearing.hash),saved=readFileSync(changed)
   const original=fs.openSync,read=fs.readFileSync,close=fs.closeSync
   for(const cut of [false,true])for(const mode of ['equal','different','both']){
    const input=structuredClone(chain)
    const replacement=changed+'.replacement'
    writeFileSync(replacement,mode==='equal'?saved:'other principal')
    let trigger,extra=0,reads=0,closed=0
    const opening=intercept('openSync',function(file,...args){
     if(trigger!==undefined)extra++
     const fd=original.call(this,file,...args)
     if(file===join(bank,last.report.hash)){
      trigger=fd
      fs.renameSync(replacement,changed)
      if(mode==='both')input.base.outside.review.verified=false
     }
     return fd
    })
    const reading=intercept('readFileSync',function(fd,...args){
     if(fd===trigger)reads++
     return read.call(this,fd,...args)
    })
    const closing=intercept('closeSync',function(fd){
     if(fd===trigger){
      closed++
      input.base.outside.review.verified=true
     }
     return close.call(this,fd)
    })
    try{
     syncBuiltinESMExports()
     const result=run(input,cut)
     assert.deepEqual(result,cut?{...stop,status:'verify principal cutoff'}:stop)
     assert.deepEqual({reads,extra,closed},{reads:0,extra:0,closed:1},mode)
    }finally{
     opening();reading();closing();syncBuiltinESMExports()
     writeFileSync(changed,saved)
     rmSync(replacement,{force:true})
    }
   }
   // Identity lookup and descriptor metadata are separate from opening
   // and reading. No later callback may undo an earlier withdrawal.
   for(const cut of [false,true])for(const stage of ['stamp','lookup','descriptor','withdraw','failed open']){
    const input=structuredClone(chain),target=join(bank,last.report.hash)
    const temp=changed+'.replacement'
    writeFileSync(temp,saved)
    let fd,fired=false,opens=0,reads=0,closed=0
    function change(){
     fired=true
     if(stage==='withdraw')input.base.outside.review.verified=false
     else fs.renameSync(temp,changed)
    }
    const stat=fs.lstatSync,meta=fs.fstatSync
    const hooks=[
     intercept('lstatSync',function(path,...args){
      const value=stat.call(this,path,...args)
      if(path===target&&!fired&&(stage==='stamp'&&args[0]?.bigint||
         (stage==='lookup'||stage==='withdraw')&&!args[0]))change()
      return value
     }),
     intercept('openSync',function(path,...args){
      if(path===target||fired)opens++
      if(path===target){
       if(stage==='failed open'){change();throw Error('unavailable')}
       input.base.outside.review.verified=true
       fd=original.call(this,path,...args)
       return fd
      }
      return original.call(this,path,...args)
     }),
     intercept('fstatSync',function(n,...args){
      const value=meta.call(this,n,...args)
      if(n===fd&&stage==='descriptor'&&!fired)change()
      return value
     }),
     intercept('readFileSync',function(n,...args){
      if(n===fd||fired)reads++
      return read.call(this,n,...args)
     }),
     intercept('closeSync',function(n){
      if(n===fd)closed++
      return close.call(this,n)
     })
    ]
    try{
     syncBuiltinESMExports()
     const result=run(input,cut)
     assert.equal(fired,true,stage)
     assert.deepEqual(result,cut?{...stop,status:'verify principal cutoff'}:stop)
     assert.deepEqual([opens,reads,closed],stage==='descriptor'?[1,0,1]:
      stage==='failed open'?[1,0,0]:[0,0,0],stage)
    }finally{
     for(const hook of hooks)hook()
     syncBuiltinESMExports()
     writeFileSync(changed,saved)
     rmSync(temp,{force:true})
    }
   }
   // Rechecking earlier evidence is itself an observation boundary.
   // Restore at the next open or when moving to the next selection.
   for(const cut of [false,true])for(const stage of ['earlier','last','issuer','quote']){
    const input=structuredClone(chain),target=join(bank,last.report.hash)
    const stat=fs.lstatSync
    let armed=false,fired=false,opens=0,reads=0,restored=false
    const withdraw=()=>{
     fired=true
     input.base.outside.review.verified=false
    }
    const restore=()=>{
     restored=true
     input.base.outside.review.verified=true
    }
    const hooks=[
     intercept('lstatSync',function(path,...args){
      const value=stat.call(this,path,...args)
      if(path===target&&!args[0])armed=true
      if(!armed||!args[0]?.bigint)return value
      if(!fired){
       if(stage==='earlier'&&path===changed||stage==='last'&&path===target||
          stage==='issuer'&&path.startsWith(folders[0]+'/')&&path.endsWith('.pdf')||
          stage==='quote'&&path.startsWith(join(folders[0],'quotes')+'/'))withdraw()
      }else if(path===folders[1])restore()
      return value
     }),
     intercept('openSync',function(path,...args){
      if(fired){opens++;restore()}
      return original.call(this,path,...args)
     }),
     intercept('readFileSync',function(fd,...args){
      if(fired)reads++
      return read.call(this,fd,...args)
     })
    ]
    try{
     syncBuiltinESMExports()
     const out=run(input,cut)
     assert.equal(fired,true,stage)
     assert.deepEqual([opens,reads,restored],[0,0,false],stage)
     assert.deepEqual(out,cut?{...stop,status:'verify principal cutoff'}:stop)
    }finally{
     for(const hook of hooks)hook()
     syncBuiltinESMExports()
    }
   }
   assert.deepEqual(run(chain,false),final)
   assert.deepEqual(run(chain,true),boundary)
  }
  // A partial same-day reversal followed by installments on three
  // statements. A corrected final posting changes exposure, not principal.
  {
   const edited=structuredClone(other)
   edited.rows[0].return[0].on=edited.rows[0].debit.on
   const initial=withOutside(edited)
   const [march,april,may]=structuredClone([...twoWindows,last])
   march.report.priorDigest=poolDigest(initial)
   april.report.priorDigest=poolDigest(sign(march))
   may.report.priorDigest=poolDigest(sign(april))
   const original={base:initial,windows:[march,april,sign(may)]}
   const prefix={base:initial,windows:[march,april]}
   const pin=poolDigest(prefix),digest=poolDigest(original)
   const inspect=(chain=original,prior=pin,key=digest)=>recoveryClearanceLocal(
    folders,chain,bank,prior,key,chain.windows.at(-1).report.at)
   const before=inspect(prefix,poolDigest({base:initial,windows:[march]}),pin)
   assert.equal(before.status,'historical principal clearance')
   assert.deepEqual(before.positions.map(p=>[p.lastReturnOn,p.clearedOn,p.confirmedThrough,p.closingCents]),
    [['2027-03-31',null,null,300],['2027-04-16','2027-04-16','2027-04-30',0]])
   const result=inspect()
   assert.equal(result.closingCents,0)
   assert.equal(result.release,false)
   assert.equal(result.reviewRequired,true)
   assert.deepEqual(result.positions.map(p=>[p.position,p.returns,p.sameDayReturnedCents,p.atCutoffCents,
    p.clearedOn,p.confirmedThrough,p.heldCentDays]),[
     [1,5,300,500,'2027-05-05','2027-05-31',38500],[2,2,0,500,'2027-04-16','2027-04-30',19700]])
   assert.equal(result.heldCentDays,58200)
   assert.deepEqual(cli(['--outside-clearance',pin,digest,bank,...folders],original,may.report.at),result)
   assert.doesNotMatch(JSON.stringify(result),/RT10|D19|principalId|hash|private|digest/i)
   const stop={reviewRequired:true,release:false,status:'verify principal clearance'}
   const revised=structuredClone(original)
   const correction=revised.windows.at(-1)
   correction.report.rows[0].returns[0].on='2027-05-07'
   assert.deepEqual(inspect(revised,pin,poolDigest(revised)),stop)
   sign(correction)
   assert.deepEqual(inspect(revised),stop)
   assert.deepEqual(inspect(revised,firstPin.continuityDigest,poolDigest(revised)),stop)
   const verified=inspect(revised,pin,poolDigest(revised))
   assert.equal(verified.positions[0].clearedOn,'2027-05-07')
   assert.equal(verified.heldCentDays,58800)
   assert.deepEqual(verified.positions[1],result.positions[1])
   const file=join(bank,clearing.hash),saved=readFileSync(file)
   try{writeFileSync(file,'changed return');assert.deepEqual(inspect(),stop)}
   finally{writeFileSync(file,saved)}
   assert.deepEqual(inspect(),result)
  }
  // A debit settled before the reporting interval and a same-day
  // reversal both close at zero. Only the latter moves gross cash.
  {
   const mixed=structuredClone(other)
   const [reversed,closedEarly]=structuredClone(settled.rows.slice(-2))
   reversed.debit.on=until
   reversed.return=[175,200].map((cents,n)=>({...debit('INSTANT-'+n,until,cents),
    principalId:reversed.debit.id,principalHash:reversed.debit.hash}))
   closedEarly.return.on='2027-02-25'
   mixed.rows.unshift(closedEarly)
   mixed.rows.push(reversed)
   const evaluate=(pinned,reverse=false)=>{
    const base=withOutside(mixed),one=structuredClone(firstPair)
    if(reverse)one.report.rows.reverse()
    one.report.priorDigest=poolDigest(base)
    const x={base,windows:[sign(one)]},digest=poolDigest(x)
    const result=recoveryAgingLocal(folders,x,bank,'initial',pinned??digest,
     ['2027-02-26','2027-03-09','2027-03-31'],one.report.at)
    return {result,digest}
   }
   const {result,digest}=evaluate()
   assert.equal(result.status,'historical principal aging')
   assert.equal(result.release,false)
   const middle=result.intervals[1]
   const summarize=p=>[p.placements,p.placedCents,p.returns,p.sameDayReturnedCents,p.clearedPlacements,
    p.partialPlacements,p.carriedFromPlacementCents,p.closingCents,p.intervalCentDays]
   assert.deepEqual(middle.cutoffPrincipals.map(p=>summarize(p.throughCutoff)),[
    [0,0,0,0,0,0,0,0,0],[0,0,0,0,0,0,0,500,1000],
    [1,500,0,0,0,0,500,500,500],[1,375,2,375,1,0,0,0,0]])
   assert.deepEqual(middle.cutoffPrincipals.map(p=>p.afterCutoff.closingCents),[0,420,400,0])
   assert.deepEqual(summarize(middle.cutoffSplit.throughCutoff),[2,875,2,375,1,0,500,1000,1500])
   reversed.return.reverse()
   assert.equal(evaluate(digest,true).result.intervals,undefined)
   assert.deepEqual(evaluate(undefined,true).result,result)
   reversed.return[1].hash=closedEarly.return.hash
   assert.equal(evaluate().result.intervals,undefined)
   assert.doesNotMatch(JSON.stringify(result),/INSTANT|principalHash|FREEZE|BANK-/)
  }
  // Keep the exact same bank movements and vary the reporting boundary.
  // Independently enumerate every overnight balance, including the first
  // and last days, prior to placement and during a zero-return window.
  {
   const chain={base:pair,windows:[...twoWindows,last]}
   const pin=final.continuityDigest,prior=secondPin.continuityDigest
   const inspect=(day,key=pin,prev=prior,value=chain)=>
    recoveryCutoffLocal(folders,value,bank,prev,key,day,last.report.at)
   const dates=[]
   for(let n=Date.parse('2027-01-29');n<=Date.parse('2027-05-31');n+=86400000)
    dates.push(new Date(n).toISOString().slice(0,10))
   const ledger=dates.map(d=>[
    d<'2027-01-30'?0:d<'2027-01-31'?1000:d<'2027-02-01'?700:d<'2027-03-01'?500:
     d<'2027-03-31'?420:d<'2027-05-05'?300:0,
    d<'2027-02-28'?0:d<'2027-03-09'?500:d<'2027-04-16'?400:0])
   for(const day of ['2027-01-29','2027-01-30','2027-01-31','2027-02-28','2027-03-01','2027-03-09',
    '2027-03-31','2027-04-01','2027-04-16','2027-05-05','2027-05-31']){
    const i=dates.indexOf(day)
    const principals=[0,1].map(k=>({position:k+1,carriedCents:ledger[i][k],
     throughDayCentDays:ledger.slice(0,i+1).reduce((n,r)=>n+r[k],0),
     afterDayCentDays:ledger.slice(i+1).reduce((n,r)=>n+r[k],0)}))
    const total=key=>principals[0][key]+principals[1][key]
    const result=inspect(day)
    assert.deepEqual(result,{reviewRequired:true,release:false,status:'historical principal cutoff',
     day,through:'2027-05-31',carriedCents:total('carriedCents'),endingCents:0,heldCentDays:58500,
     throughDayCentDays:total('throughDayCentDays'),afterDayCentDays:total('afterDayCentDays'),principals})
    if(day===until)assert.deepEqual(cli(['--outside-cutoff',prior,pin,day,bank,...folders],chain,last.report.at),result)
   }
   const cuts=['2027-01-29','2027-01-30','2027-01-31','2027-02-01','2027-02-27',until,'2027-03-01',
    '2027-03-09','2027-03-15','2027-03-31','2027-04-14','2027-04-16','2027-05-04','2027-05-05','2027-05-31']
   const age=(days=cuts,key=pin,prev=prior,x=chain)=>recoveryAgingLocal(folders,x,bank,prev,key,days,last.report.at)
   // The second debit is placed on the statement cutoff and recovered
   // in two later installments. The older debit clears independently.
   const before='2027-02-27',end='2027-05-31'
   const explicit=age([before,until,end]),implicit=age([before,end]),rest=age([before])
   const combined=implicit.intervals[1]
   assert.deepEqual(combined,rest.afterLastClose)
   assert.deepEqual(combined.cutoffSplit,{throughCutoff:explicit.intervals[1],afterCutoff:explicit.intervals[2]})
   assert.deepEqual([combined.openingCents,combined.placedCents,combined.returnedCents,combined.closingCents,
    combined.priorReturns,combined.returnsAfterPlacement,combined.newCentDays,combined.priorCentDays],
    [500,500,1000,0,3,2,19700,23600])
   const {throughCutoff:left,afterCutoff:right}=combined.cutoffSplit
   assert.deepEqual([left.closingCents,left.intervalCentDays,right.clearedPrior,right.intervalCentDays],[1000,1000,2,42300])
   assert.equal(implicit.intervals[0].intervalCentDays+left.intervalCentDays,final.lifetime.throughCutoffCentDays)
   assert.equal(right.intervalCentDays,final.heldAfterCutoffCentDays)
   assert.equal(right.returns,5)
   assert.equal(right.returnedCents,1000)
   assert.equal(implicit.release,false)
   assert.equal(implicit.afterLastClose,null)
   assert.equal(age([until]).afterLastClose.cutoffSplit,undefined)
   assert.deepEqual(age([end]).intervals[0].cutoffSplit.throughCutoff,age([until]).intervals[0])
   assert.doesNotMatch(JSON.stringify(combined),/principalHash|RT10|D19/)
   // Only the middle window crosses the omitted cutoff. The second
   // balance starts there. A partial refund hits the older debit on
   // the following day, then the new one on March 9.
   const middle=age(['2027-01-31',before,'2027-03-09','2027-03-31',end])
   const sides=p=>[p.openingCents,p.placedCents,p.returns,p.returnedCents,p.closingCents,p.intervalCentDays]
   const portions=r=>r.cutoffPrincipals.map(p=>[p.position,sides(p.throughCutoff),sides(p.afterCutoff)])
   assert.deepEqual(middle.intervals.map(r=>!!r.cutoffPrincipals),[false,false,true,false,false])
   assert.deepEqual(portions(middle.intervals[2]),[
    [1,[500,0,0,0,500,500],[500,0,1,80,420,3780]],
    [2,[0,500,0,0,500,500],[500,0,1,100,400,4400]]])
   assert.deepEqual(portions(combined),[
    [1,[500,0,0,0,500,500],[500,0,3,500,0,23100]],
    [2,[0,500,0,0,500,500],[500,0,2,500,0,19200]]])
   assert.equal(middle.release,false)
   const series=age()
   assert.equal(series.release,false)
   assert.equal(series.reviewRequired,true)
   assert.equal(series.status,'historical principal aging')
   assert.equal(series.closes.length,cuts.length)
   let start=0
   for(const [k,close] of series.closes.entries()){
    const i=dates.indexOf(cuts[k])
    const principals=ledger[i].map((heldCents,n)=>({position:n+1,heldCents,
     ageDays:heldCents?i-ledger.findIndex(x=>x[n]>0)+1:null,
     intervalCentDays:ledger.slice(start,i+1).reduce((sum,r)=>sum+r[n],0)}))
    assert.deepEqual(close,{day:dates[i],principals,openPositions:ledger[i].filter(Boolean).length,
     oldestDays:Math.max(...principals.map(p=>p.ageDays??0)),heldCents:ledger[i][0]+ledger[i][1],
     intervalCentDays:principals.reduce((sum,p)=>sum+p.intervalCentDays,0)})
    start=i+1
   }
   assert.equal(series.closes.reduce((n,c)=>n+c.intervalCentDays,0),58500)
   assert.deepEqual(cli(['--outside-aging',prior,pin,cuts.join(','),bank,...folders],chain,last.report.at),series)
   assert.doesNotMatch(JSON.stringify(series),/principalId|principalHash|BANK|private|[a-f0-9]{64}/)
   const heldAge={reviewRequired:true,release:false,status:'verify principal aging'}
   for(const days of [[],[until,until],cuts.slice().reverse(),['2027-02-29'],['2027-06-01'],['2026-12-19'],
    dates.slice(0,32),[until,null],until])assert.deepEqual(age(days),heldAge)
   for(const result of [age(cuts,prior),age(cuts,pin,'initial')])assert.deepEqual(result,heldAge)
   const denied={reviewRequired:true,release:false,status:'verify principal cutoff'}
   for(const result of [inspect(until,prior),inspect(until,pin,'initial'),inspect('2027-02-29'),
    inspect('2027-06-01'),inspect('2026-12-19'),inspect(until,'initial')])assert.deepEqual(result,denied)
   const changed=structuredClone(chain)
   changed.windows.at(-1).report.rows[0].returns[0].on='2027-05-04'
   sign(changed.windows.at(-1))
   assert.deepEqual(inspect(until,pin,prior,changed),denied)
   assert.deepEqual(age(cuts,pin,prior,changed),heldAge)
   const path=join(bank,clearing.hash),saved=readFileSync(path)
   try{writeFileSync(path,'changed return');assert.deepEqual(inspect(until),denied);assert.deepEqual(age(),heldAge)}
   finally{writeFileSync(path,saved)}
   assert.equal(inspect(until).heldCentDays,58500)
  }
  // Balance through Feb 28 = 365 closes since the frozen statement
  // plus 16,200 cent-days from the base. Two principals, same leap-day
  // returns, then a partial recovery in a separately reviewed period.
  {
   const leap='2028-02-29'
   const feb=make(pair,'2027-03-01',leap,'2028-03-01T10:00:00Z',500,300,
    [part('LEAP-A',leap,125),part('LEAP-B',leap,75)])
   feb.report.rows.unshift({principalId:second.id,principalHash:second.hash,openingCents:500,closingCents:0,
    returns:[{...debit('LEAP-C',leap,500),principalId:second.id,principalHash:second.hash}]})
   const pin=continuity([sign(feb)],'initial',pair).continuityDigest
   assert.ok(pin)
   const march=make(feb,'2028-03-01','2028-03-02','2028-03-03T10:00:00Z',300,200,[part('AFTER','2028-03-01',100)])
   const chain={base:pair,windows:[feb,march]},now=march.report.at
   const current=poolDigest(chain)
   const cut=(day,prior=pin,digest=current,x=chain)=>recoveryCutoffLocal(folders,x,bank,prior,digest,day,now)
   for(const [day,held,area] of [['2028-02-28',1000,381200],[leap,300,381500],
    ['2028-03-01',200,381700],['2028-03-02',200,381900]]){
    const row=cut(day)
    assert.equal(row.release,false)
    assert.equal(row.reviewRequired,true)
    assert.equal(row.carriedCents,held)
    assert.equal(row.endingCents,200)
    assert.equal(row.throughDayCentDays,area)
    assert.equal(row.afterDayCentDays,381900-area)
    assert.deepEqual(row.principals.map(r=>[r.carriedCents,r.throughDayCentDays,r.afterDayCentDays]),
     [[held===1000?500:held,area-183000,381900-area],[held===1000?500:0,183000,0]])
   }
   // Two partially refunded placements on one day, then three
   // installments in reverse principal order on the next leap day.
   // Blank intervals still accrue all overnight balances.
   {
    const both=structuredClone(other),placed='2027-01-30'
    const a=both.rows[0],b=both.rows.at(-1)
    for(const p of a.return)p.on=placed
    Object.assign(b.debit,{on:placed,cents:700})
    b.disposition='partial'
    b.return=[2,1].map(n=>({...debit('SPLIT-'+n,placed,100),principalId:b.debit.id,principalHash:b.debit.hash}))
    const base=withOutside(both),[one,two]=structuredClone([feb,march])
    one.report.priorDigest=poolDigest(base)
    two.report.priorDigest=poolDigest(sign(one))
    const prior=poolDigest({base,windows:[one]})
    const input={base,windows:[one,sign(two)]},digest=poolDigest(input)
    const cuts=['2027-01-29',placed,until,'2028-02-28',leap,'2028-03-02']
    const run=(days=cuts,x=input,prev=prior,key=digest)=>recoveryAgingLocal(folders,x,bank,prev,key,days,now)
    const verified=run()
    assert.equal(verified.status,'historical principal aging')
    assert.equal(verified.release,false)
    assert.deepEqual(verified.closes.map(r=>[r.heldCents,r.intervalCentDays,r.oldestDays]),[
     [0,0,0],[1000,1000,1],[1000,29000,30],[1000,365000,395],[300,300,396],[200,400,398]])
    assert.deepEqual(verified.closes[4].principals.map(p=>[p.ageDays,p.heldCents]),[[396,300],[null,0]])
    const gross=r=>[r.openingCents,r.placements,r.placedCents,r.returns,r.returnedCents,r.sameDayReturns,r.sameDayReturnedCents]
    assert.deepEqual(verified.intervals.map(gross),[
     [0,0,0,0,0,0,0],[0,2,1700,4,700,4,700],[1000,0,0,0,0,0,0],
     [1000,0,0,0,0,0,0],[1000,0,0,3,700,0,0],[300,0,0,1,100,0,0]])
    const merged=run([leap])
    assert.deepEqual(gross(merged.intervals[0]),[0,2,1700,7,1400,4,700])
    assert.equal(merged.closes[0].intervalCentDays,395300)
    // Leap-day installments settle 395 previous nights. The open
    // fraction earns another night, regardless of the statement split.
    const years=r=>[r.openingAgeCentDays,r.returnedCentDays,r.closingAgeCentDays]
    assert.deepEqual(years(verified.intervals[4]),[395000,276500,118800])
    assert.deepEqual(years(merged.intervals[0]),[0,276500,118800])
    assert.deepEqual(years(merged.afterLastClose),[118800,39600,79600])
    assert.deepEqual(years(merged.intervals[0].cutoffSplit.throughCutoff),[0,0,30000])
    assert.deepEqual(years(merged.intervals[0].cutoffSplit.afterCutoff),[30000,276500,118800])
    assert.deepEqual(verified.intervals[4].principals.map(years),[
     [197500,79000,118800],[197500,197500,0]])
    assert.deepEqual(merged.intervals[0].principals.map(years),[[0,79000,118800],[0,197500,0]])
    assert.deepEqual(merged.afterLastClose.principals.map(years),[[118800,39600,79600],[0,0,0]])
    assert.deepEqual(merged.intervals[0].cutoffPrincipals.map(p=>[years(p.throughCutoff),years(p.afterCutoff)]),[
     [[0,0,15000],[15000,79000,118800]],[[0,0,15000],[15000,197500,0]]])
    assert.deepEqual(merged.intervals[0].principals.map(p=>[p.position,p.returns,p.returnedCents,p.sameDayReturnedCents]),[
     [1,4,700,500],[2,3,700,200]])
    assert.equal(merged.intervals[0].partialPlacements,2)
    assert.deepEqual(merged.intervals[0].cutoffPrincipals.map(p=>[
     p.throughCutoff.placedCents,p.throughCutoff.sameDayReturns,p.throughCutoff.sameDayReturnedCents,
     p.throughCutoff.intervalCentDays,p.afterCutoff.returns,p.afterCutoff.returnedCents,
     p.afterCutoff.closingCents,p.afterCutoff.intervalCentDays]),[
      [1000,2,500,15000,2,200,300,182800],[700,2,200,15000,1,500,0,182500]])
    assert.doesNotMatch(JSON.stringify(merged),/SPLIT-|LEAP-|principalId|principalHash|private/)
    assert.equal(merged.intervals[0].carriedFromPlacementCents,1000)
    assert.deepEqual(merged.afterLastClose,verified.intervals.at(-1))
    // On the same day, reclassifying the two identical opening amounts
    // by their individual clearance is essential. Gross exposure can
    // agree even when one partial return has been counted twice.
    const split=r=>[r.openingPositions,r.unchangedPrior,r.partialPrior,r.clearedPrior,
     r.priorReturnedCents,r.priorStillHeldCents,r.newStillHeldCents,r.returnedAfterPlacementCents]
    assert.deepEqual(split(verified.intervals[1]),[0,0,0,0,0,0,1000,0])
    assert.deepEqual(split(verified.intervals[2]),[2,2,0,0,0,1000,0,0])
    assert.deepEqual(split(verified.intervals[4]),[2,0,1,1,700,300,0,0])
    assert.deepEqual(split(merged.intervals[0]),[0,0,0,0,0,0,300,700])
    assert.deepEqual(split(merged.afterLastClose),[1,0,1,0,100,200,0,0])
    const sparse=run([placed])
    assert.deepEqual(split(sparse.afterLastClose),[2,0,1,1,800,200,0,0])
    assert.equal(sparse.intervals[0].sameDayReturnedCents,700)
    assert.equal(sparse.afterLastClose.sameDayReturns,0)
    assert.equal(sparse.afterLastClose.returns,4)
    assert.equal(sparse.afterLastClose.intervalCentDays,394700)
    assert.deepEqual(run([placed,cuts.at(-1)]).intervals[1],sparse.afterLastClose)
    assert.deepEqual(split(run([cuts[0]]).afterLastClose),[0,0,0,0,0,0,200,800])
    for(const n of [1,4]){
     const daily=recoveryMovementsLocal(folders,input,bank,prior,digest,cuts[n],now)
     assert.deepEqual(gross(verified.intervals[n]),gross(daily))
     assert.deepEqual(split(verified.intervals[n]),split({...daily,returnedAfterPlacementCents:0}))
     assert.equal(verified.closes[n].heldCents,daily.closingCents)
    }
    assert.doesNotMatch(JSON.stringify(verified),/SPLIT-|LEAP-|principalId|principalHash|private/)
    const stop={reviewRequired:true,release:false,status:'verify principal aging'}
    for(const p of [a.return[0],one.report.rows[0].returns[0],two.report.rows[0].returns[0]]){
     const path=join(bank,p.hash),saved=readFileSync(path)
     try{writeFileSync(path,'substitution');assert.deepEqual(run([placed]),stop)}
     finally{writeFileSync(path,saved)}
    }
    const changed=structuredClone(input),[start,end]=changed.windows
    start.report.rows[1].returns[0].on='2028-02-28'
    end.report.priorDigest=poolDigest(sign(start))
    sign(end)
    assert.deepEqual(run(cuts,changed,prior,poolDigest(changed)),stop)
    assert.deepEqual(run(cuts,input,prior,pin),stop)
    assert.deepEqual(run(),verified)
   }
   // The window rows are reversed and one debit has two returns.
   // Group by opening principal, never by row or proof count.
   const movements=(day,x=chain)=>recoveryMovementsLocal(folders,x,bank,pin,poolDigest(x),day,now)
   const profile=r=>[r.openingPositions,r.unchangedPrior,r.partialPrior,r.clearedPrior,
    r.partialPriorReturnedCents,r.clearedPriorReturnedCents,r.priorStillHeldCents]
   const close=movements(leap)
   assert.deepEqual(profile(close),[2,0,1,1,200,500,300])
   assert.equal(close.release,false)
   assert.equal(close.priorReturns,3)
   assert.deepEqual(close.principals.map(profile),[[1,0,1,0,200,0,300],[1,0,0,1,0,500,0]])
   assert.deepEqual(profile(movements('2028-02-28')),[2,2,0,0,0,0,1000])
   assert.deepEqual(profile(movements('2028-03-01')),[1,0,1,0,100,0,200])
   assert.deepEqual(profile(movements('2028-03-02')),[1,1,0,0,0,0,200])
   assert.doesNotMatch(JSON.stringify(close),/LEAP-|principalId|principalHash|private/)
   for(const reopen of [false,true]){
    const copy=structuredClone(chain),w=copy.windows.at(-1)
    if(reopen)w.report.rows.push({...feb.report.rows[0],openingCents:500,closingCents:500,returns:[]})
    else w.report.rows=[]
    sign(w)
    assert.deepEqual(movements(leap,copy),{reviewRequired:true,release:false,status:'verify principal movements'})
   }
   const deny={reviewRequired:true,release:false,status:'verify principal cutoff'}
   for(const r of [cut('2028-02-30'),cut(leap,'initial'),cut(leap,pin,pin)])assert.deepEqual(r,deny)
   // Re-signing both windows and pinning the altered chain still
   // cannot replace the independently pinned first period.
   const changed=structuredClone(chain)
   const [start,end]=changed.windows
   start.report.rows[1].returns[0].on='2028-02-28'
   end.report.priorDigest=poolDigest(sign(start))
   sign(end)
   assert.deepEqual(cut(leap,pin,poolDigest(changed),changed),deny)
   const transfer=structuredClone(chain)
   const last=transfer.windows.at(-1)
   last.report.rows[0].returns[0].principalHash=second.hash
   sign(last)
   assert.deepEqual(cut(leap,pin,poolDigest(transfer),transfer),deny)
  }
  // Twenty-four consecutive reviews. Both placements clear in equal
  // installments, with seven unchanged periods and reversed row order.
  await t.test('24 consecutive reviews preserve each outstanding principal',()=>{
   const day=n=>'2027-03-'+String(n).padStart(2,'0')
   const windows=[]
   let prior='initial',left=500,area=0
   for(let n=1;n<=24;n++){
    const cents=n===24?100:n%3===0?0:25
    const w=make(windows.at(-1)||pair,day(n),day(n),day(n+1)+'T10:00:00Z',left,left-cents,
     cents?[part('SERIES-A-'+n,day(n),cents)]:[])
    w.report.rows.push({principalId:second.id,principalHash:second.hash,openingCents:left,closingCents:left-cents,
     returns:cents?[{...debit('SERIES-B-'+n,day(n),cents),principalId:second.id,principalHash:second.hash}]:[]})
    if(n%2===0)w.report.rows.reverse()
    windows.push(sign(w))
    left-=cents
    area+=left*2
    const row=continuity(windows,prior,pair)
    assert.equal(row.windowsVerified,n)
    assert.equal(row.heldAfterCutoffCentDays,area)
    assert.equal(row.history.at(-1).recoveredCents,cents*2)
    assert.equal(row.heldCents,left*2)
    assert.equal(row.release,false)
    if(n<24)prior=row.continuityDigest
   }
   const full=continuity(windows,prior,pair)
   assert.equal(full.history.filter(r=>!r.recoveredCents).length,7)
   assert.equal(full.heldCents,0)
   assert.equal(full.lifetime.heldCentDays,16200+area)
   assert.deepEqual(full.principalBalances.map(r=>[r.clearedThrough,r.heldCentDays]),[[day(24),area/2],[day(24),area/2]])
   for(const pin of [undefined,'initial',poolDigest(windows[22]),full.continuityDigest])
    assert.deepEqual(continuity(windows,pin,pair),stop)
   const last=windows.at(-1),clock=last.report.at
   const cut=(x,p,d)=>recoveryCutoffLocal(folders,x,bank,p,poolDigest(x),d,clock)
   const chain={base:pair,windows}
   assert.equal(cut(chain,prior,day(23)).carriedCents,200)
   assert.equal(cut(chain,prior,day(24)).carriedCents,0)
   const moved=structuredClone(windows),end=moved.at(-1)
   end.report.rows.reverse()
   const [x,y]=end.report.rows
   ;[x.returns,y.returns]=[y.returns,x.returns]
   sign(end)
   assert.deepEqual(continuity(moved,prior,pair),stop)
   // Keep principal open in period 24 so the 25th would otherwise
   // balance, with valid independent proofs and a correct prefix.
   const extended=structuredClone(windows)
   const pending=extended.at(-1)
   for(const r of pending.report.rows){r.returns=[];r.closingCents=r.openingCents}
   const pin=continuity(extended,prior,pair)
   assert.deepEqual(pin,stop)
   sign(pending)
   const carried=continuity(extended,prior,pair)
   assert.equal(carried.heldCents,200)
   const extra=structuredClone(last)
   Object.assign(extra.report,{from:day(25),through:day(25),priorDigest:poolDigest(pending),
    at:day(26)+'T10:00:00Z',hash:proof('private follow-up '+day(25))})
   extra.review.at=extra.report.at
   for(const r of extra.report.rows)r.returns[0].on=day(25)
   extended.push(sign(extra))
   assert.deepEqual(review(extended,extra.report.at,pair),hold)
   assert.deepEqual(continuity(extended,carried.continuityDigest,pair),stop)
  })
  // Bound the whole chain independently of the per-principal cap.
  // Two equal debit balances remain funded even for the rejected cases.
  await t.test('256 returns across principals enforce the whole-chain limit',()=>{
   const day=n=>'2027-03-'+String(n).padStart(2,'0')
   const windows=[]
   function next(n,countA,countB){
    const on=day(n),start=500-Math.min(n-1,3)*32-(n===5?31:0)
    const returns=(prefix,count)=>Array.from({length:count},(_,i)=>{
     const id='BOUND-'+prefix+'-'+n+'-'+i
     return prefix==='A'?part(id,on,1):
      {...debit(id,on,1),principalId:second.id,principalHash:second.hash}
    })
    const w=make(windows[n-2]||pair,on,on,day(n+1)+'T10:00:00Z',start,start-countA,returns('A',countA))
    w.report.rows.push({principalId:second.id,principalHash:second.hash,openingCents:start,
     closingCents:start-countB,returns:returns('B',countB)})
    if(n%2===0)w.report.rows.reverse()
    return sign(w)
   }
   const excessive=next(1,33,31)
   assert.deepEqual(continuity([excessive],'initial',pair),stop)
   assert.deepEqual(review([excessive],excessive.report.at,pair),hold)
   let pin='initial'
   for(let n=1;n<=4;n++){
    windows.push(next(n,n===4?31:32,n===4?31:32))
    const close=continuity(windows,pin,pair)
    assert.equal(close.windowsVerified,n)
    pin=close.continuityDigest
   }
   const check=w=>continuity([...windows,sign(w)],pin,pair)
   const valid=next(5,1,1),out=check(valid)
   assert.equal(out.recoveredAfterCutoffCents,256)
   assert.equal(out.heldCents,744)
   const area=468+436+404+373+372
   assert.deepEqual(out.principalBalances.map(p=>p.heldCentDays),[area,area])
   assert.equal(out.lifetime.heldCentDays,16200+2*area)
   assert.equal(out.release,false)
   const cutoff=(w,digest)=>recoveryCutoffLocal(folders,{base:pair,windows:[...windows,w]},
    bank,pin,digest,day(4),w.report.at)
   assert.equal(cutoff(valid,out.continuityDigest).carriedCents,746)
   const chain={base:pair,windows:[...windows,valid]}
   const movement=(date,x=chain)=>recoveryMovementsLocal(folders,x,bank,pin,poolDigest(x),date,valid.report.at)
   const balances=[500,468,436,404,373,372]
   for(const [n,balance] of balances.entries()){
    const date=n?day(n):until
    const r=movement(date),prev=n?balances[n-1]:0
    assert.equal(r.release,false)
    assert.equal(r.closingCents,balance*2)
    assert.equal(r.endingCents,744)
    assert.equal(r.laterReturnedCents,2*(balance-372))
    assert.equal(r.throughDayCentDays,16200+2*balances.slice(1,n+1).reduce((a,b)=>a+b,0))
    assert.equal(r.afterDayCentDays,out.lifetime.heldCentDays-r.throughDayCentDays)
    if(n){
     assert.equal(r.returns,2*(prev-balance))
     assert.ok(r.principals.every(p=>p.returnedCents===prev-balance&&p.openingCents===prev&&p.closingCents===balance))
    }
    if(n===4)assert.deepEqual(cli(['--outside-movements',pin,out.continuityDigest,date,bank,...folders],chain,valid.report.at),r)
   }
   assert.equal(movement(day(6)).status,'verify principal movements')
   const excess=next(5,1,2)
   assert.deepEqual(check(excess),stop)
   assert.deepEqual(review([...windows,excess],excess.report.at,pair),hold)
   assert.equal(cutoff(excess,poolDigest({base:pair,windows:[...windows,excess]})).carriedCents,undefined)
   const earlier=windows[0].report.rows[0].returns[0]
   for(const patch of [{id:earlier.id},{hash:earlier.hash},{hash:windows[1].report.hash}]){
    const duplicate=structuredClone(valid)
    Object.assign(duplicate.report.rows[1].returns[0],patch)
    assert.deepEqual(check(duplicate),stop)
    assert.equal(movement(day(1),{base:pair,windows:[...windows,duplicate]}).status,'verify principal movements')
   }
   assert.deepEqual(check(valid),out)
  })
  // An already settled installment debit cannot be rolled into either
  // surviving balance. Replay the same two open holds across all closes,
  // inserting a cleared debit between them in the original statement.
  {
   const three=structuredClone(other)
   three.rows.splice(-1,0,structuredClone(splitClose.rows.at(-1)))
   const source=withOutside(three)
   const [start,middle,end]=structuredClone([...twoWindows,last])
   start.report.priorDigest=poolDigest(source)
   const first=continuity([sign(start)],'initial',source)
   middle.report.priorDigest=poolDigest(start)
   const mid=continuity([start,sign(middle)],first.continuityDigest,source)
   end.report.priorDigest=poolDigest(middle)
   const windows=[start,middle,sign(end)]
   const closed=continuity(windows,mid.continuityDigest,source)
   for(const [actual,expected] of [[first,firstPin],[mid,secondPin],[closed,final]]){
    assert.deepEqual(actual.principalBalances,expected.principalBalances)
    assert.deepEqual(actual.history,expected.history)
    assert.equal(actual.heldCents,expected.heldCents)
    assert.deepEqual(actual.lifetime,{throughCutoffCentDays:17450,heldCentDays:expected.lifetime.heldCentDays+1250,
     principals:[expected.lifetime.principals[0],
      {position:2,openPosition:null,throughCutoffCentDays:1250,afterCutoffCentDays:0,heldCentDays:1250},
      {...expected.lifetime.principals[1],position:3}]})
    assert.equal(actual.release,false)
    assert.doesNotMatch(JSON.stringify(actual),/FREEZE-|SPLIT-|BANK-|private/)
   }
   assert.equal(closed.lifetime.heldCentDays,59750)
   assert.deepEqual(continuity(windows,secondPin.continuityDigest,source),stop)
   const resolved=three.rows.at(-2)
   for(const payment of resolved.return){
    const path=join(bank,payment.hash),original=readFileSync(path)
    writeFileSync(path,'modified installment')
    try{assert.deepEqual(continuity(windows,mid.continuityDigest,source),stop)}
    finally{writeFileSync(path,original)}
   }
   const claimed=structuredClone(end)
   claimed.report.rows.push({principalId:resolved.debit.id,principalHash:resolved.debit.hash,
    openingCents:0,closingCents:0,returns:[]})
   assert.deepEqual(continuity([start,middle,sign(claimed)],mid.continuityDigest,source),stop)
  }
  // Out-of-order rows and two simultaneous returns. Independently sum
  // each daily close and ensure no principal survives its cleared day.
  const split=structuredClone(firstPair)
  const [b,a]=split.report.rows
  a.returns=[part('RT21','2027-03-09',100),part('RT22','2027-03-01',100)]
  const daily=continuity([sign(split)],'initial',pair)
  const brute=Array.from({length:31},(_,i)=>[a,b].reduce((n,row)=>n+row.openingCents-
   row.returns.filter(p=>Number(p.on.slice(-2))<=i+1).reduce((x,p)=>x+p.cents,0),0))
  assert.equal(daily.heldAfterCutoffCentDays,brute.reduce((n,x)=>n+x,0))
  assert.deepEqual(daily.principalBalances.map(x=>x.heldCentDays),[10100,13200])
  const instant=make(base,'2027-03-01','2027-03-01','2027-03-02T10:00:00Z',500,0,
   [part('RT23','2027-03-01',250),part('RT24','2027-03-01',250)])
  assert.equal(continuity([instant],'initial').heldAfterCutoffCentDays,0)
  // Two closed holds precede the open debit. Same-day and cutoff-day
  // returns, both recorded before the first follow-up, remain visible.
  const mixed=structuredClone(partial)
  for(const [id,on] of [['A','2027-02-28'],['B','2027-02-24']]){
   mixed.rows.unshift({id:'HOLD-'+id,kind:'hold',outsideSelections:true,originalHash:null,
    hash:proof('early hold '+id),disposition:'returned',debit:debit('PLACE-'+id,'2027-02-24',375),
    return:debit('RETURN-'+id,on,375)})
  }
  const priorMixed=withOutside(mixed)
  const afterMixed=make(priorMixed,'2027-03-01','2027-03-01',instant.report.at,500,0,instant.report.rows[0].returns)
  const trace=continuity([afterMixed],'initial',priorMixed)
  assert.deepEqual(trace.lifetime,{throughCutoffCentDays:17200,heldCentDays:17200,principals:[
   {position:1,openPosition:null,throughCutoffCentDays:0,afterCutoffCentDays:0,heldCentDays:0},
   {position:2,openPosition:null,throughCutoffCentDays:1500,afterCutoffCentDays:0,heldCentDays:1500},
   {position:3,openPosition:1,throughCutoffCentDays:15700,afterCutoffCentDays:0,heldCentDays:15700}]})
  assert.doesNotMatch(JSON.stringify(trace),/PLACE-|RETURN-|HOLD-/)
  assert.equal(review([afterMixed],instant.report.at,priorMixed).lifetime,undefined)
  mixed.rows[1].return.cents--
  const badMixed=withOutside(mixed)
  afterMixed.report.priorDigest=poolDigest(badMixed)
  assert.deepEqual(continuity([sign(afterMixed)],'initial',badMixed),stop)
  for(const mutate of [
   rows=>rows.push({...extra,openingCents:0,closingCents:0,returns:[]}),
   rows=>Object.assign(rows[0],{principalId:second.id,principalHash:second.hash}),
   rows=>rows[0].returns[0].hash=clearing.hash,
   rows=>rows[0].returns[0].id=clearing.id,
   rows=>rows[0].returns[0].principalHash=second.hash,
   rows=>rows[0].returns[0].hash=second.hash,
   rows=>rows[0].returns[0].hash=extra.returns[0].hash
  ]){
   const altered=structuredClone(last)
   mutate(altered.report.rows)
   assert.deepEqual(finish(altered),stop)
  }
  const reordered=structuredClone(secondPair)
  reordered.report.rows.reverse()
  const swapped=make(sign(reordered),'2027-05-01','2027-05-31',may.report.at,300,0,may.report.rows[0].returns)
  assert.deepEqual(continuity([firstPair,reordered,swapped],secondPin.continuityDigest,pair),stop)
  const pin=continuity([march],'initial').continuityDigest
  assert.equal(pin,poolDigest({base,windows:[march]}))
  const next=continuity([march,april],pin)
  assert.equal(next.windowsVerified,2)
  assert.deepEqual(cli(['--outside-continuity',pin,bank,...folders],{base,windows:[march,april]},april.report.at),next)
  const full=continuity(series,next.continuityDigest)
  assert.deepEqual(full,{...outcome,windowsVerified:3,continuityDigest:poolDigest({base,windows:series}),
   heldAfterCutoffCentDays:23100,
   lifetime:{throughCutoffCentDays:15700,heldCentDays:38800,principals:[
    {position:1,openPosition:1,throughCutoffCentDays:15700,afterCutoffCentDays:23100,heldCentDays:38800}]},
   history:outcome.history.map((x,i)=>({...x,heldCentDays:[12900,9000,1200][i]})),
   principalBalances:[{position:1,atCutoffCents:500,recoveredCents:500,heldCents:0,
    clearedThrough:'2027-05-31',heldCentDays:23100}]})
  for(const old of ['initial',undefined,closed.hash,pin,full.continuityDigest])
   assert.deepEqual(continuity(series,old),stop)
  assert.deepEqual(continuity([march],pin),stop)
  const changed=structuredClone(march)
  changed.report.rows[0].returns=[part('RT7','2027-03-01',120),part('RT8','2027-03-31',80)]
  changed.report.hash=proof('corrected March statement')
  changed.review.digest=poolDigest(changed.report)
  assert.equal(continuity([changed],'initial').heldAfterCutoffCentDays,11700)
  const restated=make(changed,'2027-04-01','2027-04-30',april.report.at,300,300,[])
  assert.deepEqual(review([changed,restated]),review([march,april]))
  assert.deepEqual(continuity([changed,restated],pin),stop)
  const reversed=make(march,'2027-04-01','2027-04-30',april.report.at,300,380,
   [part('RT9','2027-04-03',-80)])
  assert.deepEqual(continuity([march,reversed],pin),stop)
  const flagged=structuredClone(april)
  flagged.report.rows[0].reversals=[{id:'RT4',cents:80}]
  flagged.review.digest=poolDigest(flagged.report)
  assert.deepEqual(continuity([march,flagged],pin),stop)
  const altered=structuredClone(april)
  altered.review.evidence='revised earlier review'
  const later=make(altered,'2027-05-01','2027-05-31',may.report.at,300,0,may.report.rows[0].returns)
  assert.deepEqual(continuity([march,altered,later],next.continuityDigest),stop)
  assert.deepEqual(base,originalClose)
  writeFileSync(join(bank,march.report.hash),'modified')
  assert.deepEqual(continuity(series,next.continuityDigest),stop)
  assert.deepEqual(review(series),hold)
 }
 const repaid=structuredClone(partial)
 repaid.rows[0].return.unshift(part('RT3','2027-02-28',500))
 repaid.rows[0].disposition='returned'
 assert.deepEqual(outsideAudit(withOutside(repaid)),{...all,
  closingDrivers:drivers(gap('2027-01-31',8,700,4200),gap('2027-02-08',21,2101,42021)),combinedClosing:{...combinedClosing,exposureCentDays:1359640},outside:{...all.outside,heldCentDays:15200}})
 // Compare amount on the original schedule, then actual timing.
 // Returned principal is never credited to a different obligation.
 const explain=report=>outsideDriversLocal(folders,withOutside(report),bank,now)
 const explained=explain(partial)
 const {outsideDrivers:breakdown,timingDrivers,returnDrivers,clearanceDrivers,...legacy}=explained
 assert.deepEqual(timingDrivers.exposure,{debitPlacement:flat,principalReturn:breakdown.exposure.matchedTiming})
 assert.deepEqual(timingDrivers.shortfall,{debitPlacement:flat,principalReturn:breakdown.shortfall.matchedTiming,interaction:flat})
 assert.deepEqual(returnDrivers.exposure,{
  clearedTiming:{above:gap('2027-01-31',1,200,200),below:none},
  outstanding:{above:gap('2027-01-31',29,500,14500),below:none},earlyBeyondHorizon:flat})
 assert.deepEqual(returnDrivers.shortfall.outstanding,timingDrivers.shortfall.principalReturn)
 assert.deepEqual(returnDrivers.shortfall.clearedTiming,flat)
 assert.deepEqual(returnDrivers.shortfall.interaction,flat)
 // A future planned return creates no shortfall for the unreturned
 // balance within this window. Only the early clearances affect closes.
 const nextHold={...reserve,releaseOn:'2027-03-01',hash:proof('next month hold')}
 const nextPool=gross([nextHold,cost])
 const nextStatement={...closed,poolDigest:nextPool.review.digest}
 const nextReport=structuredClone(partial)
 nextReport.statementDigest=poolDigest(nextStatement)
 nextReport.rows[0].originalHash=nextHold.hash
 const nextClose=outsideDriversLocal(folders,{...withOutside(nextReport),...receipts(nextStatement),original:nextPool},bank,now)
 assert.equal(nextClose.outside.heldCents,500)
 assert.deepEqual(nextClose.returnDrivers.exposure,{clearedTiming:flat,outstanding:flat,
  earlyBeyondHorizon:{above:none,below:gap('2027-01-31',29,500,14300,'2027-02-01')}})
 assert.deepEqual(nextClose.returnDrivers.shortfall.earlyBeyondHorizon,nextClose.timingDrivers.shortfall.principalReturn)
 // Neither half alone consumes the 1200 cents of headroom on Jan 30.
 const jointReport=structuredClone(spikeReport)
 jointReport.rows[0].debit.cents=2000
 jointReport.rows[0].disposition='partial'
 jointReport.rows[0].return=[part('RT1','2027-01-31',1000)]
 const jointClose=outsideDriversLocal(folders,{...withOutside(jointReport),...receipts(spikeStatement),original:spikePool},bank,now)
 assert.deepEqual(jointClose.returnDrivers.shortfall.interaction,
  {above:gap('2027-01-30',1,800,800),below:none})
 assert.deepEqual(clearanceDrivers.exposure,{accelerated:flat,delayed:returnDrivers.exposure.clearedTiming})
 assert.deepEqual(nextClose.clearanceDrivers.exposure,{accelerated:flat,delayed:flat})
 assert.deepEqual(legacy,half)
 assert.deepEqual(cli(['--outside-drivers',bank,...folders],withOutside(partial),now),explained)
 assert.deepEqual(breakdown.exposure,{
  matchedAmount:flat,matchedTiming:{above:gap('2027-01-31',29,700,14700),below:none},
  added:{above:gap(until,1,2600,2600),below:none},
  cancelled:{above:none,below:gap('2027-02-08',21,2601,54621)}})
 assert.deepEqual(breakdown.shortfall.cancelled,{above:none,below})
 assert.deepEqual(breakdown.shortfall.matchedTiming,{above:gap('2027-02-08',12,500,6000),below:none})
 assert.deepEqual(breakdown.shortfall.interaction,{above:none,below:gap('2027-02-08',12,500,6000)})
 const changedHold=structuredClone(partial)
 changedHold.rows[0].debit.cents=1200
 changedHold.rows[0].debit.on='2027-01-31'
 const holdVariance=explain(changedHold).outsideDrivers.exposure
 assert.deepEqual(holdVariance.matchedAmount,{above:gap('2027-01-30',1,200,200),below:none})
 assert.deepEqual(holdVariance.matchedTiming,{above:gap('2027-01-31',29,900,20500),below:gap('2027-01-30',1,1200,1200)})
 const paid=structuredClone(partial)
 Object.assign(paid.rows[1],{disposition:'paid',debit:debit('D12','2027-02-10',2000)})
 const netCentDays=p=>p.above.centDays-p.below.centDays
 // A debit after its planned release cannot create a phantom credit.
 // Only 300 returns on placement, leaving 700 outstanding until the
 // next 200 clears. The remaining 500 persists through the horizon.
 const delayedDebit=structuredClone(partial)
 delayedDebit.rows[0].debit.on='2027-02-09'
 delayedDebit.rows[0].return[0].on='2027-02-09'
 delayedDebit.rows[0].return[1].on='2027-02-10'
 const lateDebit=explain(delayedDebit)
 assert.deepEqual(lateDebit.timingDrivers.exposure,{
  debitPlacement:{above:none,below:gap('2027-01-30',1,1000,1000)},
  principalReturn:{above:gap('2027-02-09',20,700,10200),below:none}})
 assert.equal(lateDebit.outside.heldCents,500)
 assert.deepEqual(lateDebit.returnDrivers.exposure.outstanding,{above:gap('2027-02-09',20,500,10000),below:none})
 assert.deepEqual(lateDebit.returnDrivers.exposure.clearedTiming,{above:gap('2027-02-09',1,200,200),below:none})
 const earlyDebit=structuredClone(actual)
 earlyDebit.rows[0].debit.on='2027-01-28'
 earlyDebit.rows[0].return.on='2027-01-29'
 assert.deepEqual(explain(earlyDebit).timingDrivers.exposure,{
  debitPlacement:{above:gap('2027-01-28',2,1000,2000),below:none},
  principalReturn:{above:none,below:gap('2027-01-29',2,1000,2000)}})
 const paymentShift=explain(paid).timingDrivers
 assert.deepEqual(paymentShift.exposure.debitPlacement,{above:none,below:gap('2027-02-08',2,2000,4000)})
 assert.deepEqual(paymentShift.shortfall.interaction,{above:none,below:gap('2027-02-08',2,500,1000)})
 for(const report of [partial,repaid,changedHold,actual,paid,outstanding,overlap,earlyDebit,delayedDebit]){
  const result=explain(report)
  for(const k of ['exposure','shortfall']){
   const cleared=Object.values(result.clearanceDrivers[k]).reduce((sum,x)=>sum+netCentDays(x),0)
   assert.equal(cleared,netCentDays(result.returnDrivers[k].clearedTiming))
   const returned=Object.values(result.returnDrivers[k]).reduce((sum,x)=>sum+netCentDays(x),0)
   assert.equal(returned,netCentDays(result.timingDrivers[k].principalReturn))
   const timed=Object.values(result.timingDrivers[k]).reduce((sum,x)=>sum+netCentDays(x),0)
   assert.equal(timed,netCentDays(result.outsideDrivers[k].matchedTiming))
   const total=Object.values(result.outsideDrivers[k]).reduce((sum,x)=>sum+netCentDays(x),0)
   assert.equal(total,netCentDays(result.closingDrivers[k].outside))
  }
  const shuffled=structuredClone(report)
  shuffled.rows.reverse()
  for(const row of shuffled.rows)if(Array.isArray(row.return))row.return.reverse()
  assert.deepEqual(explain(shuffled),result)
  assert.equal(result.release,false)
  assert.doesNotMatch(JSON.stringify(result.outsideDrivers),/BANK-1|D12|private/i)
 }
 assert.deepEqual(explain(paid).outsideDrivers.exposure.matchedAmount,{above:none,below:gap('2027-02-08',21,601,12621)})
 // Identical balances on every close can conceal offsetting late and
 // early refunds. The original shortage is 500 cents on both dates.
 {
  const start='2027-02-08',end='2027-02-10'
  const late={...reserve,releaseOn:start,hash:proof('late schedule')}
  const early={...reserve,id:'BANK-2',releaseOn:end,hash:proof('early schedule')}
  const bill={...cost,cents:2100,hash:proof('scheduled bill')}
  const paired=gross([late,early,bill])
  const statement2={...closed,poolDigest:paired.review.digest}
  const changes=structuredClone(actual)
  changes.statementDigest=poolDigest(statement2)
  changes.rows[0].originalHash=late.hash
  changes.rows[0].return.on=end
  changes.rows[1].originalHash=bill.hash
  changes.rows[2]={...changes.rows[0],id:early.id,originalHash:early.hash,hash:proof('second hold'),
   debit:debit('D13',early.on,1000),return:debit('D14',start,1000)}
  const comparePair=()=>outsideDriversLocal(folders,{...withOutside(changes),...receipts(statement2),original:paired},bank,now)
  const pairedClose=comparePair()
  assert.deepEqual(pairedClose.returnDrivers.exposure.clearedTiming,flat)
  assert.deepEqual(pairedClose.returnDrivers.shortfall.clearedTiming,flat)
  const grossShift=gap(start,2,1000,2000),threshold=gap(start,2,500,1000)
  assert.deepEqual(pairedClose.clearanceDrivers,{
   exposure:{accelerated:{above:none,below:grossShift},delayed:{above:grossShift,below:none}},
   shortfall:{accelerated:{above:none,below:threshold},delayed:{above:grossShift,below:none},interaction:{above:none,below:threshold}}})
  assert.equal(pairedClose.release,false)
  assert.doesNotMatch(JSON.stringify(pairedClose.clearanceDrivers),/BANK|D13|D14|private/)
  changes.rows.reverse()
  assert.deepEqual(comparePair(),pairedClose)
  changes.rows[0].return.on='2027-02-09'
  const staggered=comparePair()
  assert.deepEqual(staggered.returnDrivers.exposure.clearedTiming,{above:gap(start,1,1000,1000),below:none})
  assert.deepEqual(staggered.clearanceDrivers.exposure.accelerated,{above:none,below:gap('2027-02-09',1,1000,1000)})
  changes.rows[0].return.cleared=false
  assert.deepEqual(comparePair(),outsideHold)
 }
 const sameDay=structuredClone(repaid)
 for(const p of sameDay.rows[0].return)p.on='2027-01-30'
 assert.equal(outsideAudit(withOutside(sameDay)).outside.heldCentDays,0)
 assert.deepEqual(outsideAudit(withOutside(sameDay)).combinedClosing,{...combinedClosing,
  peakClosingCents:24260,peakOn:until,exposureCentDays:1344440})
 for(const edit of [
  r=>r.disposition='returned',r=>r.disposition='held',r=>r.return=[],r=>r.return.push(r.return[0]),
  r=>r.return[1].principalId='D11',r=>r.return[0].principalHash=reserve.hash,
  r=>delete r.return[0].principalId,r=>r.return[0].hash=r.return[1].hash,
  r=>r.return[0].on='2027-01-29',r=>r.return[0].on='2027-03-01',r=>r.return[0].cleared=false,
  r=>r.return[0].cents=801,r=>r.return[0].id='P1',r=>r.return[0].cents=0,
  r=>r.debit.cents=Number.MAX_SAFE_INTEGER
 ]){
  const bad=structuredClone(partial)
  edit(bad.rows[0])
  assert.deepEqual(outsideAudit(withOutside(bad)),outsideHold)
  assert.deepEqual(explain(bad),outsideHold)
 }
 const second=structuredClone(partial)
 second.rows.push({...second.rows[0],id:'HOLD2',originalHash:null,hash:proof('another hold'),
  debit:debit('D12','2027-02-02',800),return:[part('RT4','2027-02-03',50)]})
 assert.deepEqual(outsideAudit(withOutside(second)),outsideHold)
 const other=second.rows.at(-1)
 Object.assign(other.return[0],{principalId:'D12',principalHash:other.debit.hash})
 assert.deepEqual(outsideAudit(withOutside(second)).outside,{...half.outside,added:2,partialHolds:2,
  placedCents:1800,returnedCents:550,heldCents:1250,observedEndingCents:3850,heldCentDays:36000})
 for(const mutate of [
  r=>r[0].return=null,r=>r[1].disposition='paid',r=>r[2].disposition='held',
  r=>r.shift(),r=>r.push(r[1]),r=>r[0].return.cents--,r=>r[0].return.on='2027-01-29',
  r=>r[0].return.id='D9',r=>r[0].return.hash=r[0].debit.hash,r=>r[1].originalHash=reserve.hash,
  r=>r[1].outsideSelections=false,r=>r[1].kind='hold',r=>r[2].id='P1',r=>r[2].debit.id='D3',
  r=>r[2].debit.hash=closed.releases[0].expenses[0].payments[0].hash,r=>r[2].debit.on='2027-03-01',
  r=>r[2].originalHash=cost.hash,r=>r[2].debit=null,r=>r[2].return=r[0].return,
  r=>r[2].hash=opening.hash,r=>r[2].hash=closed.hash,r=>r[2].debit.cleared=false
 ]){
  const copy=structuredClone(actual)
  mutate(copy.rows)
  assert.deepEqual(outsideAudit(withOutside(copy)),outsideHold)
 }
 const staleOutside=withOutside(structuredClone(actual))
 staleOutside.outside.report.rows[0].return=null
 assert.deepEqual(outsideAudit(staleOutside),outsideHold)
 assert.deepEqual(outsideDriversLocal(folders,staleOutside,bank,now),outsideHold)
 assert.deepEqual(outsideAudit(withOutside({...actual,statementDigest:poolDigest(statement)})),outsideHold)
 assert.deepEqual(outsideAudit(withOutside({...actual,complete:false})),outsideHold)
 writeFileSync(join(bank,actual.rows[1].hash),'modified')
 assert.deepEqual(outsideAudit(),outsideHold)
 writeFileSync(join(bank,closed.releases[0].expenses[0].payments[0].hash),'modified')
 assert.deepEqual(compareExpenses(),expenseHold)
 assert.deepEqual(audit(),expected)
 writeFileSync(join(bank,payments[1][0].hash),'modified')
 assert.deepEqual(audit(),denied)
 writeFileSync(join(bank,opening.hash),'changed')
 assert.deepEqual(stress(),held)
 writeFileSync(join(b.folder,'quotes',sha('private supplier 2')),'changed')
 assert.deepEqual(run(),held)
})

test('independent facilities with coincident maturities never reuse conflicting terms or issuer proof',()=>{
 const first=financed(),second=amortizing(),other=amortizing()
 other.scenario.plan.cashFlow.facility.hash='7'.repeat(64)
 const compare=(...options)=>compareOptions(options.map(o=>reviewed(o,horizon)),horizon)
 for(const candidates of [[first,second,other],[second,first,other]]){
  const result=compare(...candidates)
  assert.deepEqual(result.modeled.map(r=>r.index),[2])
  assert.deepEqual(result.unranked.map(r=>r.index),[0,1])
  assert.doesNotMatch(JSON.stringify(result),/amortization|Bidder|666666666|777777777/)
 }
 const terms=first.scenario.plan.cashFlow.facility
 const stale=reviewed(first,horizon)
 terms.hash='8'.repeat(64)
 assert.equal(compareOptions([stale],horizon).unranked[0].status,'renew review')
 assert.deepEqual(compare(first,second).modeled.map(x=>x.outcomes[1].interestCents).sort(),[62,81])
 terms.hash=horizon.matrix.rows[0].sha256
 assert.equal(compare(first).modeled.length,0)
 terms.hash='8'.repeat(64)
 const conflict=amortizing()
 conflict.evidence.quoteHash=terms.hash
 assert.equal(compare(first,conflict).modeled.length,0)
})
test('reconcile each draw period and independently check the daily cash timeline through a zero balance',()=>{
 const o=amortizing(),f=o.scenario.plan.cashFlow,w=f.outcomes[1]
 const [a,b]=w.draws
 a.installments.splice(1)
 a.installments[0].principalCents=6000
 w.financeCents=242
 const result=cashReview(o).modeled[0].outcomes[1]
 assert.equal(result.principalCentDays,6000*10+4000*22)
 assert.equal(result.interestCents,17+25)
 assert.equal(result.timeline.find(r=>r.on==='2027-01-10').principalCents,0)
 assert.equal(result.timeline.find(r=>r.on==='2027-01-12').principalCents,4000)
 assert.equal(result.timeline.find(r=>r.on==='2027-02-03').interestCents,25)
 assert.deepEqual(cashReview(amortizing()).modeled[0].outcomes[1].principalCentDays,6000*10+3000*24+4000*22)
 const pinned=reviewed(o,horizon)
 w.draws.reverse()
 assert.equal(compareOptions([pinned],horizon).unranked[0].status,'renew review')
 assert.deepEqual(cashReview(o).modeled[0].outcomes[1],result)
 for(const mutate of [
  (f,w,a,b)=>a.id='D2',(f,w,a,b)=>a.id=' d1 ',(f,w,a,b)=>a.installments[0].drawId='d2',
  (f,w,a,b)=>a.installments[0].refundCents=1,(f,w,a,b)=>a.interestCents=0,
  (f,w,a,b)=>f.facilities=[f.facility],(f,w)=>w.facility=f.facility,
  (f,w)=>w.draws[0].installments[0].interestCents--,(f,w)=>w.draws[1].installments[0].interestCents++
 ]){
  const x=amortizing(),flow=x.scenario.plan.cashFlow,win=flow.outcomes[1]
  mutate(flow,win,...win.draws)
  assert.equal(cashReview(x).modeled.length,0,String(mutate))
 }
})

test('same-day draw replacement cannot fund a morning payoff and day basis changes require exact interest',()=>{
 const o=amortizing(),f=o.scenario.plan.cashFlow,w=f.outcomes[1]
 const [first,next]=w.draws
 first.installments.splice(1)
 first.installments[0].principalCents=6000
 next.on='2027-01-10'
 next.installments[0].interestCents=27
 w.financeCents=244
 const out=cashReview(o).modeled[0].outcomes[1]
 assert.equal(out.principalCentDays,6000*10+4000*24)
 const today=out.timeline.find(r=>r.on==='2027-01-10')
 assert.deepEqual([today.drawCents,today.repaidCents,today.interestCents,today.principalCents],[4000,6000,17,4000])
 assert.equal(out.peakCents,11717)
 const bullet=financed(),flow=bullet.scenario.plan.cashFlow
 flow.facility.dayBasis=360
 assert.equal(cashReview(bullet).modeled.length,0)
 flow.outcomes[1].financeCents++
 const win=cashReview(bullet).modeled[0].outcomes[1]
 assert.equal(win.timeline.find(r=>r.on==='2027-02-03').interestCents,82)
 assert.equal(win.principalCentDays,6000*34+4000*22)
})

test('independent warehouse, disposal and stock originals bind alternatives even without separate handling',()=>{
 for(const edit of [
  f=>f.disposal[0].fixedCents++,
  f=>f.disposal[0].minutes++,
  f=>f.storage[0].minimumCents++,
  f=>f.storage[0].settlement.periods[0].payOn='2027-01-11',
  f=>f.inventory[0].through='2027-01-06',
  (f,q)=>q.supplierLimits[0].maxEach++,
  (f,q)=>q.lots[0].source.supplier+=' revised'
 ]){
  const first=periodic(),second=periodic(),other=distinctOffer(periodic())
  edit(second.scenario.plan.cashFlow,second.scenario.line.domestic)
  for(const options of [[first,second,other],[second,first,other]]){
   const result=compareOptions(options.map(o=>reviewed(o,storageContext)),storageContext)
   assert.deepEqual(result.modeled.map(r=>r.index),[2],String(edit))
   assert.deepEqual(result.unranked,[0,1].map(index=>({index,status:'resolve movement evidence conflict'})))
   assert.doesNotMatch(JSON.stringify(result),/Supplier|revised|warehouse terms|calendar review|quoteHash/)
  }
 }
 const earlier=periodic(),later=periodic()
 later.scenario.plan.pursuitMinutes+=15
 const old=reviewed(later,storageContext)
 const first=reviewed(earlier,storageContext)
 assert.equal(compareOptions([first,old],storageContext).modeled.length,2)
 later.scenario.plan.cashFlow.disposal[0].fixedCents++
 const stale=compareOptions([first,old],storageContext)
 assert.deepEqual(stale.modeled.map(r=>r.index),[0])
 assert.deepEqual(stale.unranked,[{index:1,status:'renew review'}])
 later.scenario.plan.cashFlow.disposal[0].hash='f'.repeat(64)
 assert.equal(compareOptions([first,reviewed(later,storageContext)],storageContext).modeled.length,2)
})

test('issuer bytes cannot support supplier or capacity terms even without a separate handling fee',()=>{
 for(const key of ['original 0','capacity 0']){
  const o=perishable(),hash=createHash('sha256').update(key).digest('hex')
  const altered=JSON.parse(JSON.stringify(o).replaceAll(hash,horizon.matrix.rows[0].sha256))
  assert.equal(cashReview(altered).modeled.length,0,key)
 }
})

test('credits or draw instructions embedded in an active purchase never enter cash rankings',()=>{
 const make=()=>handled()
 const targets=o=>{
  const {plan,line}=o.scenario,f=plan.cashFlow,q=line.domestic,l=q.lots[0],w=f.outcomes[1],r=w.releases[0]
  return [plan,f,w,w.finance[0],w.payments[0],r,r.receipts[0],r.shipment,r.allocations[0],
   f.inventory[0],f.storage[0],f.storage[0].settlement,f.storage[0].settlement.periods[0],
   f.disposal[0],f.handling[0],f.handling[0].receiving,f.handling[0].shipping,
   l,l.source,l.quote,l.quote.costs.freight,q.supplierLimits[0]]
 }
 const o=make()
 assert.equal(moveReview(o).modeled.length,1)
 for(const [i,row] of targets(o).entries()){
  for(const [name,value] of [['creditCents',125],['alternativeDraws',[{id:'extra',cents:125}]],
    ['creditMemo',{on:'2027-01-11',cents:125}],['refunds',[{on:'2027-01-12',cents:125}]]]){
   row[name]=value
   assert.equal(moveReview(o).modeled.length,0,i+' '+name)
   delete row[name]
  }
 }
 assert.equal(moveReview(o).modeled.length,1)
})

test('a single price cannot reuse allocation, supplier or capacity proof across independent routes',()=>{
 const lots=addLimits(separatelySourced()),q=lots.scenario.line.domestic
 const compare=(...options)=>compareOptions(options.map(o=>reviewed(o,horizon)),horizon)
 for(const hash of [lots.evidence.quoteHash,q.lots[0].source.hash,q.supplierLimits[0].hash]){
  const single=phased(),unrelated=phased()
  unrelated.evidence.quoteHash='8'.repeat(64)
  single.evidence.quoteHash=hash
  for(const rows of [[single,lots,unrelated],[lots,single,unrelated]]){
   const result=compare(...rows)
   assert.deepEqual(result.modeled.map(x=>x.index),[2])
   assert.deepEqual(result.unranked,[0,1].map(index=>({index,status:'resolve movement evidence conflict'})))
   assert.doesNotMatch(JSON.stringify(result),/Supplier|capacity|quoteHash/)
  }
  const pin=reviewed(single,horizon)
  single.evidence.quoteHash='9'.repeat(64)
  const stale=compareOptions([pin,reviewed(lots,horizon)],horizon)
  assert.deepEqual(stale.unranked,[{index:0,status:'renew review'}])
  assert.equal(compare(single,lots).modeled.length,2)
 }
})

test('supplier proof and storage calendar roles stay distinct across renewed warehouse alternatives',()=>{
 const a=periodic(),b=periodic()
 const storage=b.scenario.plan.cashFlow.storage[0],q=a.scenario.line.domestic
 const compare=()=>compareOptions([a,b].map(o=>reviewed(o,storageContext)),storageContext)
 assert.equal(compare().modeled.length,2)
 const original=storage.settlement.hash
 for(const hash of [q.supplierLimits[0].hash,q.lots[0].source.hash]){
  storage.settlement.hash=hash
  assert.equal(compare().modeled.length,0)
  storage.settlement.hash=original
  assert.equal(compare().modeled.length,2)
 }
})

test('unsupported routes or malformed late proofs cannot claim originals in another option',()=>{
 const valid=financed(),bad=phased()
 bad.evidence.quoteHash=valid.scenario.plan.cashFlow.facility.hash
 bad.scenario.line.other=bad.scenario.line.domestic
 bad.scenario.route=bad.scenario.plan.route=bad.evidence.route=bad.scenario.plan.cashFlow.route='other'
 const invalid=separatelySourced()
 invalid.evidence.quoteHash=bad.evidence.quoteHash
 invalid.scenario.line.domestic.lots.at(-1).source.hash='invalid'
 for(const x of [bad,invalid]){
  for(const options of [[valid,x],[x,valid]]){
   const good=options.indexOf(valid)
   const result=compareOptions(options.map(o=>reviewed(o,horizon)),horizon)
   assert.deepEqual(result.modeled.map(r=>r.index),[good])
   assert.deepEqual(result.unranked,[{index:1-good,status:x===bad?'verify route':'verify lot sources'}])
   assert.deepEqual(result.modeled[0].outcomes,cashReview(valid).modeled[0].outcomes)
  }
 }
})

test('a supplier, warehouse calendar and loan sharing one original require separate renewed reviews',()=>{
 const calendar=periodic(),supplier=distinctOffer(periodic()),loan=periodic()
 const original=supplier.scenario.line.domestic.lots[0].source.hash
 const schedule=calendar.scenario.plan.cashFlow.storage[0].settlement
 calendar.scenario.plan.cashFlow.storage[0].hash=schedule.storageHash='7'.repeat(64)
 schedule.hash=original
 const flow=loan.scenario.plan.cashFlow,finance=financed().scenario.plan.cashFlow
 flow.facility={...finance.facility,quote:flow.quote,hash:original}
 for(const [n,row] of flow.outcomes.entries())row.draws=finance.outcomes[n].draws
 flow.outcomes[1].financeCents+=81
 const options=[supplier,calendar,loan]
 const pin=o=>reviewed(o,storageContext)
 const compare=xs=>compareOptions(xs,storageContext)
 for(const o of options)assert.equal(compare([pin(o)]).modeled.length,1)
 for(const order of [options,[loan,supplier,calendar],[calendar,loan,supplier]]){
  for(let mask=0;mask<8;mask++){
   const choices=order.map(pin)
   for(const [n,p] of choices.entries())if(mask&(1<<n))p.review.verified=false
   const live=choices.flatMap((p,n)=>p.review.verified?[n]:[])
   const result=compare(choices)
   assert.deepEqual(result.modeled.map(r=>r.index),live.length===1?live:[])
   assert.equal(result.unranked.length+result.modeled.length,3)
   assert.deepEqual(result.unranked.filter(x=>x.status==='renew review').map(r=>r.index),
    [0,1,2].filter(n=>!live.includes(n)))
   assert.doesNotMatch(JSON.stringify(result),/calendar review|private facility terms|Supplier|quoteHash/)
  }
 }
 const old=options.map(pin)
 schedule.hash='8'.repeat(64)
 flow.facility.hash='9'.repeat(64)
 assert.deepEqual(compare(old).modeled.map(r=>r.index),[0])
 const valid=compare(options.map(pin))
 assert.equal(valid.modeled.length,3)
 for(const row of valid.modeled)assert.equal(row.outcomes[1].interestCents,row.index===2?81:0)
})
