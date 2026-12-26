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

test('one complete fixed lot requires exact daily shares and independently pinned evidence',async t=>{
 const {shareHistory,shareDigest,awardDigest}=await import('../scripts/history.mjs')
 const document=Buffer.from('synthetic signed allocation schedule')
 const terms={contract:'private contract',line:'private lot',incumbent:'private A',shareBps:4200}
 const from='2026-12-10',through='2027-01-31'
 const award={...shared,...terms,from,through,cents:200,kind:'executed award',hash:hash(document),current:true,
  amendmentsReviewed:true,allocation:'fixed share',lineEvidence:'line 4',incumbentEvidence:'signature',
  allocationEvidence:'p4 row 1'}
 const entry=(incumbent,shareBps,evidence,start=from,end=through)=>({
  incumbent,shareBps,evidence,from:start,through:end,allocation:'fixed share',verified:true})
 const schedule={...Object.fromEntries(['buyer','contract','line','sku','revision','destination','release','buyerUom',
  'buyerPack','hash'].map(k=>[k,award[k]])),from,through,verified:true,complete:true,evidence:'annex 4',
  rows:[entry(terms.incumbent,4200,award.allocationEvidence),
   entry('private B',5800,'p4 row 2',from,'2026-12-19'),
   entry('private C',3800,'p4 row 3','2026-12-20','2026-12-20'),
   entry('private B',2000,'p4 row 4','2026-12-20','2026-12-20'),
   entry('private B',5800,'p4 row 5','2026-12-21')]}
 const review={mapping,reference:{...reference,...terms,from:'2026-12-15',through},award,schedule}
 const pin=shareDigest(review)
 const run=(data=review,key=shareDigest(data),doc=document,comp=proof)=>shareHistory(body(),data,comp,doc,key)
 const expected={reviewRequired:true,release:false,status:'reviewed fixed shares',periods:3,
  award:{incumbentMatched:true,allocationBps:4200,validFrom:shared.asOf,validThrough:shared.asOf,
   activeShares:3,totalBps:10000,guaranteedEach:null}}
 const hold={reviewRequired:true,release:false,status:'verify award shares'}
 assert.deepEqual(run(),expected)
 const reversed=structuredClone(review)
 reversed.schedule.rows.reverse()
 assert.deepEqual(run(reversed),expected)
 assert.deepEqual(run(reversed,pin),hold)
 assert.deepEqual(run(review,awardDigest(review)),hold)
 assert.deepEqual(run(review,pin,proof),hold)
 assert.deepEqual(run(review,pin,document,document),hold)
 for(const edit of [s=>s.rows[1].through='2026-12-18',s=>s.rows[4].from='2026-12-20',
  s=>s.rows[4].shareBps++,s=>s.rows[1].shareBps--,s=>s.rows[0].shareBps+=.5,
  s=>s.rows[2].incumbent='PRIVATE  B',s=>s.rows[0].incumbent='private X',
  s=>s.rows[4].evidence='P4  ROW 1',s=>s.rows[0].evidence='replaced',
  s=>s.rows[1].allocation='variable',s=>s.rows[4].verified=false,s=>s.rows[3].guaranteedEach=50,
  s=>s.rows[3].through='2027-02-29',s=>s.line='other lot',s=>s.contract='other',
  s=>s.buyerPack=1,s=>s.complete=false,s=>s.rows.pop(),s=>s.hash=hash(proof),
  s=>s.rows.forEach(row=>{row.shareBps+=row===s.rows[0]?1:row===s.rows[3]?0:-1})]){
  const changed=structuredClone(review)
  edit(changed.schedule)
  assert.deepEqual(run(changed),hold,String(edit))
 }
 const root=mkdtempSync(join(tmpdir(),'split-award-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const paths=['order','reference','award'].map(x=>join(root,x))
 ;[body(),proof,document].forEach((b,i)=>writeFileSync(paths[i],b))
 const cli=()=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/history.mjs',import.meta.url)),
  '--shares',...paths,pin],{input:JSON.stringify(review)}))
 assert.deepEqual(cli(),expected)
 const fallback=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/history.mjs',import.meta.url)),
  ...paths,awardDigest(review)],{input:JSON.stringify(review)}))
 assert.deepEqual(fallback,hold)
 writeFileSync(paths[2],'revised document')
 assert.deepEqual(cli(),hold)
})
