import test from 'node:test'
import {createHash} from 'node:crypto'
import {mkdtempSync,rmSync,writeFileSync,symlinkSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {purchase,history} from '../scripts/history.mjs'
import {vaLink} from '../src/opportunities.js'
const row={'Order_#':'PO-1',Order_Line_Number:'1',Entity_Description:'Example buyer','NIGP_#':'03778',
 Item_Description:'Tote bags. Freight included. contact@example.org',Unit_of_Measure:'CS',Order_Status:'Ordered',
 Ordered_Date:'2026-12-15',Quantity_Ordered:'100',Unit_Price:'3.0100',Line_Total:'301.00'}
function body(patch={},result={}){
 return Buffer.from(JSON.stringify({success:true,result:{resource_id:new URL(vaLink({id:'PO-1',line:'1'})).searchParams.get('resource_id'),
  total:1,total_was_estimated:false,records:[{...row,...patch}],filters:{'Order_#':'PO-1',Order_Line_Number:'1'},...result}}))
}
const shared={buyer:'Example buyer',sku:'private SKU',revision:'r1',destination:'private depot',asOf:'2026-12-20',
 buyerPack:2,buyerUom:'pair',release:150,verified:true,currency:'USD',delivered:true}
const mapping={...shared,eachPerUnit:3,unit:'CS',quantity:100,hash:purchase(body()).hash,
 specEvidence:'private drawing',packEvidence:'private review',deliveryEvidence:'private terms'}
const proof=Buffer.from('Synthetic private comparable for delivery')
const hash=b=>createHash('sha256').update(b).digest('hex')
const reference={...shared,kind:'competitive',evidence:'separate quote',hash:hash(proof),cents:200}
test('normalize only exact quantities without assigning an incumbent, revenue, ceiling or win',()=>{
 const x=history(body(),{mapping,reference},proof)
 assert.equal(x.status,'compared')
 assert.equal(x.order.competitive,false)
 assert.equal(x.order.guaranteedEach,null)
 assert.equal(x.order.incumbent,null)
 assert.deepEqual(x.perBuyerUnit,{centsNumerator:602,denominator:3})
 assert.deepEqual(x.currentMinusHistory,{centsNumerator:-2,denominator:3})
 assert.equal(x.varianceBpsTowardZero,-33)
 assert.doesNotMatch(JSON.stringify(x),/private|contact|@/)
})
test('changed source, pack, destination, fee-only lines and unrelated current prices stay separate',()=>{
 for(const p of [{Quantity_Ordered:'1e2'},{Unit_Price:'3.01001'},{Line_Total:'301.001'},
  {Order_Status:'Canceled'},{Item_Description:'Shipping'},{Ordered_Date:'2026-02-30'}])
  assert.throws(()=>purchase(body(p)))
 for(const r of [{total:2},{total_was_estimated:true},{filters:{}},{resource_id:'other'},{records:[row,row]}])
  assert.throws(()=>purchase(body({},r)))
 for(const p of [{hash:'a'.repeat(64)},{deliveryEvidence:''},{eachPerUnit:4},{unit:'EA'},{release:50},
  {asOf:'2026-12-01'},{delivered:false},{verified:false}])
  assert.equal(history(body(),{mapping:{...mapping,...p},reference}).perBuyerUnit,undefined)
 for(const p of [{hash:mapping.hash},{kind:'ceiling'},{kind:'historical'},{kind:'nonexclusive'},{buyerPack:1},
  {revision:'new'},{destination:'other'},{buyer:'other'},{sku:'other'},{delivered:false}])
  assert.equal(history(body(),{mapping,reference:{...reference,...p}},proof).status,'verify competitive reference')
 const extra=body({Item_Description:'Tote bags. Freight additional'})
 assert.equal(history(extra,{mapping:{...mapping,hash:purchase(extra).hash},reference}).status,'verify delivered equivalence')
})
test('recheck a bounded independent source before exposing comparative prices',t=>{
 const dir=mkdtempSync(join(tmpdir(),'history-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const capture=join(dir,'order.json'),file=join(dir,'independent'),link=join(dir,'link')
 writeFileSync(capture,body())
 writeFileSync(file,proof)
 symlinkSync(file,link)
 const run=(args,r=reference)=>JSON.parse(execFileSync(process.execPath,[
  fileURLToPath(new URL('../scripts/history.mjs',import.meta.url)),capture,...args
 ],{input:JSON.stringify({mapping,reference:r})}))
 const held=x=>{
  assert.equal(x.status,'verify competitive reference')
  assert.equal(x.reviewRequired,true)
  assert.equal(x.order.incumbent,null)
  assert.equal(x.order.allocation,null)
  assert.equal(x.currentMinusHistory,undefined)
  assert.equal(x.varianceBpsTowardZero,undefined)
  assert.deepEqual(x.perBuyerUnit,{centsNumerator:602,denominator:3})
 }
 const ok=run([file])
 assert.equal(ok.status,'compared')
 assert.doesNotMatch(JSON.stringify(ok),/Synthetic private|independent|private depot/)
 held(run([],{...reference,evidence:file}))
 for(const path of [dir,link,join(dir,'missing'),capture])held(run([path]))
 held(run([capture],{...reference,hash:mapping.hash}))
 for(const changed of [proof.subarray(1),Buffer.from(proof).reverse(),Buffer.alloc(0),Buffer.alloc(12000001)]){
  writeFileSync(file,changed)
  held(run([file]))
  if(!changed.length||changed.length>12000000)held(run([file],{...reference,hash:hash(changed)}))
 }
 writeFileSync(file,proof)
 assert.deepEqual(run([file]),ok)
})

test('separate executed line, incumbent and fixed share never promote order quantity to a commitment',async t=>{
 const {awardDigest,awardHistory}=await import('../scripts/history.mjs')
 const document=Buffer.from('Synthetic separate executed buyer line and amendments')
 const terms={...shared,cents:200,from:'2026-12-15',through:'2027-02-01'}
 const award={...terms,kind:'executed award',hash:hash(document),current:true,amendmentsReviewed:true,
  contract:'private contract',line:'private award line',incumbent:'private supplier',allocation:'fixed share',
  shareBps:4200,lineEvidence:'line 4',incumbentEvidence:'execution page',allocationEvidence:'schedule A'}
 const review={mapping,reference:{...reference,from:'2026-12-20',through:'2027-01-31',
  contract:award.contract,line:award.line,incumbent:award.incumbent,shareBps:4200},award}
 const pin=awardDigest(review)
 const result=awardHistory(body(),review,proof,document,pin)
 assert.deepEqual(result.award,{incumbentMatched:true,allocationBps:4200,guaranteedEach:null,
  validFrom:'2026-12-20',validThrough:'2027-01-31'})
 assert.equal(result.order.incumbent,null)
 assert.equal(result.order.allocation,null)
 assert.equal(result.reviewRequired,true)
 assert.equal(result.release,false)
 assert.doesNotMatch(JSON.stringify(result),/private|execution page|schedule A|Synthetic/)
 function held(out){
  assert.equal(out.awardStatus,'verify award line')
  assert.equal(out.award,undefined)
  assert.equal(out.release,false)
  assert.equal(out.order.guaranteedEach,null)
 }
 for(const patch of [{line:''},{contract:''},{incumbent:''},{current:false},{amendmentsReviewed:false},
  {allocation:'estimated'},{shareBps:0},{shareBps:10001},{shareBps:1.5},{allocationEvidence:''},
  {incumbentEvidence:''},{lineEvidence:''},{kind:'purchase order'},{from:'2026-12-21'},{through:'2026-12-19'},
  {through:'2027-02-29'},{revision:'different'},{cents:199},{release:100},{destination:'elsewhere'},
  {buyerPack:3},{delivered:false},{hash:hash(proof)},{hash:mapping.hash}]){
  const changed={...review,award:{...award,...patch}}
  held(awardHistory(body(),changed,proof,patch.hash===mapping.hash?body():patch.hash?proof:document,awardDigest(changed)))
 }
 const stale={...review,reference:{...review.reference,through:'2026-12-19'}}
 const expired=awardHistory(body(),stale,proof,document,awardDigest(stale))
 held(expired)
 assert.equal(expired.currentMinusHistory,undefined)
 assert.equal(expired.varianceBpsTowardZero,undefined)
 for(const patch of [{line:'other'},{incumbent:'changed'},{shareBps:5000}])
 {
  const changed={...review,award:{...award,...patch}}
  held(awardHistory(body(),changed,proof,document,awardDigest(changed)))
  held(awardHistory(body(),{...changed,reference:{...review.reference,...patch}},proof,document,pin))
 }
 held(awardHistory(body(),review,proof,document))
 held(awardHistory(body(),review,Buffer.from('changed'),document,pin))
 const root=mkdtempSync(join(tmpdir(),'checked-line-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const paths=['order','reference','award'].map(x=>join(root,x))
 ;[body(),proof,document].forEach((b,i)=>writeFileSync(paths[i],b))
 const run=()=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/history.mjs',import.meta.url)),
  ...paths,pin],{input:JSON.stringify(review)}))
 assert.deepEqual(run(),result)
 writeFileSync(paths[2],Buffer.from(document).reverse())
 held(run())
})
