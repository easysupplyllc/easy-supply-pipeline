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

test('separate executed schedules require explicit precedence, distinct pins, and a valid allocation on both sides of each change',async t=>{
 const {replacementHistory,replacementDigest}=await import('../scripts/history.mjs')
 const docs=['award','replacement','next'].map(k=>Buffer.from('synthetic original '+k))
 const through='2027-01-31',terms={contract:'private contract',line:'private lot'}
 const versions=['2026-12-10','2026-12-20','2026-12-21'].map((from,i)=>{
  const rows=[4200+i*100,5800-i*100].map((shareBps,n)=>({
   incumbent:'private '+n,shareBps,allocation:'fixed share',from,through,verified:true,evidence:'p4 row '+n}))
  const schedule={...terms,...Object.fromEntries(['buyer','sku','revision','destination','release','buyerUom','buyerPack']
   .map(k=>[k,shared[k]])),hash:hash(docs[i]),from,through,rows,verified:true,complete:true,evidence:'p4 table'}
  return {schedule,kind:i?'executed full replacement':'executed award',replaces:i?hash(docs[i-1]):null,
   verified:true,effective:from,executedOn:['2026-12-09','2026-12-16','2026-12-17'][i],precedenceEvidence:'p2 provision'}
 })
 function sample(asOf,i){
  const s=versions[i].schedule,first=s.rows[0]
  const choice={...terms,incumbent:first.incumbent,shareBps:first.shareBps,asOf}
  const award={...shared,...choice,from:s.from,through,cents:200,kind:'executed award',hash:s.hash,current:true,
   amendmentsReviewed:true,allocation:'fixed share',lineEvidence:'line 4',incumbentEvidence:'signature',
   allocationEvidence:first.evidence}
  return structuredClone({mapping:{...mapping,asOf},reference:{...reference,...choice,from:'2026-12-15',through},
   award,replacements:versions})
 }
 const review=sample('2026-12-20',1)
 const pins=r=>r.replacements.map((_,i)=>replacementDigest(r,i+1))
 const run=(r=review,files=docs,keys=pins(r))=>replacementHistory(body(),r,proof,files,keys)
 const expected={reviewRequired:true,release:false,status:'reviewed award replacements',documents:3,activeDocument:2,periods:1,
  award:{incumbentMatched:true,allocationBps:4300,validFrom:'2026-12-20',validThrough:'2026-12-20',
   activeShares:2,totalBps:10000,guaranteedEach:null}}
 const hold={reviewRequired:true,release:false,status:'verify award replacements'}
 assert.deepEqual(run(),expected)
 assert.deepEqual(run(sample('2026-12-19',0)),{...expected,activeDocument:1,
  award:{...expected.award,allocationBps:4200,validFrom:'2026-12-15',validThrough:'2026-12-19'}})
 assert.deepEqual(run(sample('2026-12-21',2)),{...expected,activeDocument:3,
  award:{...expected.award,allocationBps:4400,validFrom:'2026-12-21',validThrough:through}})
 for(const i of [0,2])assert.deepEqual(run(sample('2026-12-20',i)),hold)
 for(const edit of [v=>v[0].replaces=hash(docs[2]),v=>v[2].replaces=hash(docs[0]),v=>v[1].kind='partial',
  v=>v[1].precedenceEvidence='',v=>v[0].verified=false,v=>v[1].effective=v[0].effective,
  v=>v[2].executedOn='2026-12-21',v=>v[2].executedOn='2026-12-15',v=>v[2].schedule.through='2027-02-01',
  v=>v[2].schedule.rows[1].from='2026-12-22',v=>v[0].schedule.rows[1].shareBps++,
  v=>v[0].schedule.buyerPack=4,v=>v[2].schedule.line='other',v=>v[0].schedule.rows[0].guaranteedEach=10,
  v=>v[2].schedule.complete=false,v=>v[0].schedule.rows[0].incumbent='PRIVATE 1']){
  const r=structuredClone(review)
  edit(r.replacements)
  assert.deepEqual(run(r),hold,String(edit))
 }
 // Comparison through the last inclusive day before a price, share
 // period or full replacement changes. A tie must report both limits.
 const window=(r,keys=pins(r))=>replacementHistory(body(),r,proof,docs,keys,true)
 for(const [asOf,i,expires,end,limits] of [
  ['2026-12-17',0,'2026-12-18','2026-12-18',['comparable expires']],
  ['2026-12-18',0,'2026-12-18','2026-12-18',['comparable expires']],
  ['2026-12-19',0,'2026-12-19','2026-12-19',['comparable expires','schedule replaced']],
  ['2026-12-19',0,'2026-12-20','2026-12-19',['schedule replaced']],
  ['2026-12-20',1,'2026-12-20','2026-12-20',['comparable expires','schedule replaced']],
  ['2026-12-21',2,'2026-12-21','2026-12-21',['comparable expires']],
  ['2026-12-22',2,through,through,['comparable expires','term ends']],
  ['2026-12-22',2,'2027-02-01',through,['term ends']]]){
  const r=sample(asOf,i)
  r.reference.through=expires
  const result=window(r)
  assert.deepEqual(result.window,{through:end,limits})
  assert.equal(result.award.validThrough,end)
  assert.equal(result.award.guaranteedEach,null)
  assert.equal(result.release,false)
  assert.doesNotMatch(JSON.stringify(result),/private|cents|revenue/)
  assert.deepEqual(run(r),Object.fromEntries(Object.entries(result).filter(([k])=>k!=='window')))
 }
 for(const [asOf,i,expiration] of [['2026-12-19',0,'2026-12-18'],['2026-12-21',2,'2026-12-20']]){
  const r=sample(asOf,i)
  r.reference.through=expiration
  assert.deepEqual(window(r),hold)
  const stale=pins(r)
  r.reference.through=asOf
  assert.deepEqual(window(r,stale),hold)
 }
 const shortened=structuredClone(review)
 shortened.replacements.pop()
 assert.deepEqual(run(shortened,docs.slice(0,2),pins(review).slice(0,2)),hold)
 const duplicate=structuredClone(review)
 duplicate.replacements[2].schedule.hash=hash(docs[0])
 assert.deepEqual(run(duplicate,[docs[0],docs[1],docs[0]]),hold)
 const root=mkdtempSync(join(tmpdir(),'award-replacements-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const files=[body(),proof,...docs].map((data,i)=>{
  const path=join(root,String(i))
  writeFileSync(path,data)
  return path
 })
 const args=[...files.slice(0,2),...pins(review).flatMap((p,i)=>[files[i+2],p])]
 const cli=argv=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/history.mjs',import.meta.url)),
  ...argv],{input:JSON.stringify(review)}))
 const {replacementFiles}=await import('../scripts/history.mjs')
 const fs=(await import('node:fs')).default
 const {syncBuiltinESMExports}=await import('node:module')
 const inspect=()=>replacementFiles(files[0],files[1],review,args.slice(2),false)
 assert.deepEqual(inspect(),expected)
 for(const target of files.slice(0,-1)){
  const saved=fs.readFileSync(target),open=fs.openSync
  let fired=false
  const hook=t.mock.method(fs,'openSync',function(path,...a){
   if(!fired&&path===files.at(-1)){
    fired=true
    writeFileSync(target+'.next',saved)
    fs.renameSync(target+'.next',target)
   }
   return open.call(this,path,...a)
  })
  try{
   syncBuiltinESMExports()
   assert.deepEqual(inspect(),hold)
   assert.ok(fired)
  }finally{hook.mock.restore();syncBuiltinESMExports()}
  assert.deepEqual(inspect(),expected)
 }
 // Withdrawal of the independent review is observable even if another
 // document read would restore it. A whole, re-pinned replacement
 // arriving mid-read also needs a fresh comparison.
 for(const mode of ['lapse','prior','successor','pin','repinned']){
  const input=structuredClone(review),selection=args.slice(2)
  const open=fs.openSync,seen=[]
  const hook=t.mock.method(fs,'openSync',function(path,...a){
   seen.push(path)
   if(path===files[2]){
    if(mode==='lapse')input.reference.through='2026-12-19'
    if(mode==='prior')input.replacements[0].verified=false
    if(mode==='successor')input.replacements.at(-1).schedule.complete=false
    if(mode==='pin')selection[1]=null
    if(mode==='repinned'){
     input.replacements.at(-1).precedenceEvidence='another executed instrument'
     pins(input).forEach((key,i)=>selection[2*i+1]=key)
    }
   }else if(path===files[3]&&mode!=='repinned'){
    Object.assign(input,structuredClone(review))
    selection.splice(0,selection.length,...args.slice(2))
   }
   return open.call(this,path,...a)
  })
  try{
   syncBuiltinESMExports()
   const result=replacementFiles(files[0],files[1],input,selection,'transition')
   assert.deepEqual(result,hold,mode)
   assert.deepEqual(seen,files.slice(0,3),mode)
  }finally{hook.mock.restore();syncBuiltinESMExports()}
  assert.deepEqual(inspect(),expected)
 }
 // Even an independently complete replacement cannot outlive a
 // conflicting term end, allocation date or price during its own read.
 for(const stage of ['inventory','open','stat','read','last stat','close','final inventory']){
  const input=structuredClone(review),selection=args.slice(2)
  let handle,stamps=0,stats=0,lost=false,restored=false,late=0,closed=0
  function visit(step){
   if(lost){
    if(step==='read')late++
    Object.assign(input,structuredClone(review))
    restored=true
   }else if(step===stage){
    lost=true
    input.reference.through='2026-12-19'
    input.replacements[1].schedule.through='2026-12-20'
    input.replacements[2].schedule.rows[1].from='2026-12-22'
   }
  }
  const hooks=['lstatSync','openSync','fstatSync','readSync','closeSync'].map(name=>{
   const original=fs[name]
   return t.mock.method(fs,name,function(path,...rest){
    const result=original.call(this,path,...rest)
    if(name==='lstatSync'&&path===files.at(-1))visit(++stamps===1?'inventory':'final inventory')
    if(name==='openSync'&&path===files.at(-1)){handle=result;visit('open')}
    if(path===handle){
     if(name==='fstatSync')visit(++stats===1?'stat':'last stat')
     if(name==='readSync')visit('read')
     if(name==='closeSync'){closed++;visit('close')}
    }
    return result
   })
  })
  try{
   syncBuiltinESMExports()
   assert.deepEqual(replacementFiles(files[0],files[1],input,selection,'transition'),hold,stage)
   assert.equal(lost,true)
   assert.equal(late,0)
   assert.equal(closed,stage==='inventory'?0:1)
   if(stage==='close'||stage==='inventory')assert.equal(restored,false)
  }finally{
   for(const hook of hooks)hook.mock.restore()
   syncBuiltinESMExports()
  }
 }
 assert.deepEqual(inspect(),expected)
 assert.deepEqual(cli(['--replacements',...args]),expected)
 assert.deepEqual(cli(['--replacement-window',...args]),{...expected,
  window:{through:'2026-12-20',limits:['schedule replaced']}})
 assert.deepEqual(cli(['--replacement-window',...args.slice(0,-1)]),hold)
 assert.deepEqual(cli(['--replacement-transition',...args]).window.transition,
  {effective:'2026-12-21',reviewRequired:true,incumbent:'changed share',otherSuppliers:'changed shares'})
 assert.deepEqual(cli(['--replacement-transition',...args.slice(0,-1)]),hold)
 assert.deepEqual(cli(args),hold)
 assert.deepEqual(cli(['--replacements',...args.slice(0,-1)]),hold)
 for(let i=0;i<3;i++){
  const keys=pins(review)
  keys[i]=keys[(i+1)%3]
  assert.deepEqual(run(review,docs,keys),hold)
  writeFileSync(files[i+2],'other document')
  assert.deepEqual(cli(['--replacements',...args]),hold)
  writeFileSync(files[i+2],docs[i])
 }
})

test('fixed shares close on the calendar day before a full leap-day replacement, including superseded schedules',async()=>{
 const {replacementHistory,replacementDigest}=await import('../scripts/history.mjs')
 const docs=[Buffer.from('base'),Buffer.from('substitute')]
 const through='2028-03-31',scope={contract:'contract',line:'sample',buyer:shared.buyer,sku:shared.sku,
  revision:shared.revision,destination:shared.destination,buyerUom:shared.buyerUom,buyerPack:shared.buyerPack,release:shared.release}
 function entry(idx,from,firstEnd,secondStart){
  const rows=[[from,firstEnd],[secondStart,through]].flatMap(([start,end],i)=>{
   const share=4000+100*i+1000*idx
   return [share,10000-share].map((shareBps,n)=>({incumbent:'party '+n,shareBps,allocation:'fixed share',
    from:start,through:end,verified:true,evidence:'table '+i+' row '+n}))
  })
  return {kind:idx?'executed full replacement':'executed award',verified:true,replaces:idx?hash(docs[0]):null,
   executedOn:idx?'2028-02-27':'2027-12-10',effective:from,precedenceEvidence:'entire schedule',
   schedule:{...scope,hash:hash(docs[idx]),from,through,verified:true,complete:true,evidence:'p4',rows}}
 }
 const versions=[entry(0,'2028-01-01','2028-02-29','2028-03-01'),entry(1,'2028-02-29','2028-03-01','2028-03-02')]
 function select(asOf,i,j){
  const s=versions[i].schedule,row=s.rows[j]
  const choice={...scope,asOf,incumbent:row.incumbent,shareBps:row.shareBps}
  return structuredClone({mapping:{...mapping,asOf},reference:{...reference,...choice,from:'2028-01-01',through},
   award:{...shared,...choice,from:row.from,through:row.through,kind:'executed award',allocation:'fixed share',hash:s.hash,
    current:true,amendmentsReviewed:true,lineEvidence:'line',incumbentEvidence:'signature',allocationEvidence:row.evidence,cents:200},
   replacements:versions})
 }
 const pins=r=>r.replacements.map((_,i)=>replacementDigest(r,i+1))
 const run=(r,p=pins(r))=>replacementHistory(body(),r,proof,docs,p)
 for(const [day,i,j,end] of [['2028-02-28',0,0,'2028-02-28'],['2028-02-29',1,0,'2028-03-01'],
  ['2028-03-01',1,0,'2028-03-01'],['2028-03-02',1,2,through]]){
  const out=run(select(day,i,j))
  assert.equal(out.activeDocument,i+1)
  assert.equal(out.periods,2)
  assert.equal(out.award.validThrough,end)
  assert.equal(out.award.guaranteedEach,null)
  assert.equal(out.release,false)
 }
 // A verified 100% row is a dated allocation, never evidence of
 // exclusivity. Each lot also has a separate, fully split period.
 {
  const trace=(r,p=pins(r))=>replacementHistory(body(),r,proof,docs,p,'transition')
  const hold={reviewRequired:true,release:false,status:'verify award replacements'}
  const solo=(day,i)=>{
   const r=select(day,i,0)
   for(const [pos,{schedule:s}] of r.replacements.entries()){
    const [first,,...later]=s.rows
    // The predecessor's superseded rows still cover its entire term.
    const end=pos?'2028-02-29':'2028-02-28'
    const after=pos?'2028-03-01':'2028-02-29'
    s.rows=[{...first,through:end,shareBps:10000},...later.map(x=>({...x,from:after}))]
   }
   const row=r.replacements[i].schedule.rows[0]
   r.award.through=row.through
   r.award.shareBps=r.reference.shareBps=10000
   return r
  }
  const prior=solo('2028-02-28',0),leap=solo('2028-02-29',1)
  prior.reference.through=prior.mapping.asOf
  const before=trace(prior),after=trace(leap)
  for(const [result,i,day] of [[before,0,'2028-02-28'],[after,1,'2028-02-29']]){
   assert.equal(result.activeDocument,i+1)
   assert.equal(result.award.activeShares,1)
   assert.equal(result.award.allocationBps,10000)
   assert.equal(result.award.guaranteedEach,null)
   assert.equal(result.award.validThrough,day)
   assert.equal(result.release,false)
   assert.doesNotMatch(JSON.stringify(result),/exclusiv|party|cents|revenue|sales|table [0-9]/i)
  }
  assert.deepEqual(before.window,{through:'2028-02-28',limits:['comparable expires','share period ends','schedule replaced'],
   transition:{effective:'2028-02-29',reviewRequired:true,incumbent:'same share',otherSuppliers:'none listed'}})
  assert.deepEqual(after.window,{through:'2028-02-29',limits:['share period ends']})
  assert.equal(after.award.validFrom,'2028-02-29')
  assert.deepEqual(trace(leap,pins(prior)),hold)
  const changed=structuredClone(prior)
  changed.replacements[1].schedule.rows[0].incumbent='different party'
  assert.equal(trace(changed).window.transition.incumbent,'no exact match')
  const split=select('2028-03-01',1,2)
  split.replacements=leap.replacements
  split.award.from='2028-03-01'
  assert.equal(trace(split).award.activeShares,2)
  // Two successive single-party periods. The written split starts
  // on replacement day, so neither period actually shares this lot.
  const separate=(day,index)=>{
   const r=solo(day,0),s=r.replacements[0].schedule
   const [first,...rest]=s.rows
   s.rows=[{...first,through:'2028-02-27'},{...first,from:'2028-02-28',
    incumbent:'next party',evidence:'second interval'},...rest]
   const chosen=s.rows[index]
   r.reference.incumbent=chosen.incumbent
   Object.assign(r.award,{from:chosen.from,through:chosen.through,
    incumbent:chosen.incumbent,allocationEvidence:chosen.evidence})
   return r
  }
  const early=separate('2028-02-27',0),late=separate('2028-02-28',1)
  for(const [r,start,end] of [[early,'2028-01-01','2028-02-27'],[late,'2028-02-28','2028-02-28']]){
   const result=trace(r)
   assert.equal(result.periods,3)
   assert.deepEqual(result.allocationTerm,{from:'2028-01-01',through:'2028-02-28',periods:2,splitPeriods:0})
   assert.deepEqual([result.award.validFrom,result.award.validThrough],[start,end])
   assert.equal(result.award.guaranteedEach,null)
   assert.equal(result.release,false)
   assert.doesNotMatch(JSON.stringify(result),/party|second interval|exclusive|price|cents|sales/i)
  }
  assert.equal(trace(early).window.transition,undefined)
  assert.equal(trace(late).window.transition.incumbent,'no exact match')
  assert.deepEqual(trace(early,pins(late)),hold)
  assert.deepEqual(trace({...late,award:early.award}),hold)
  const mismatch=structuredClone(late)
  mismatch.award.allocationEvidence=early.award.allocationEvidence
  assert.deepEqual(trace(mismatch),hold)
  assert.deepEqual(trace(leap).allocationTerm,{from:'2028-02-29',through,periods:2,splitPeriods:1})
  for(const edit of [
   r=>r.replacements[0].schedule.rows[0].through='2028-02-29',
   r=>r.replacements[1].schedule.rows[1].from='2028-03-02',
   r=>r.replacements[1].schedule.rows[0].shareBps--,
   r=>r.replacements[1].schedule.rows[0].allocation='exclusive',
   r=>r.replacements[1].schedule.rows[0].verified=false,
   r=>r.replacements[1].schedule.through='2028-04-01',
   r=>r.award.through='2028-03-01',r=>r.reference.shareBps--,
   r=>{const s=r.replacements[1].schedule;s.rows=[s.rows[0],{...s.rows[1],shareBps:10000}]}
  ]){
   const damaged=structuredClone(leap)
   edit(damaged)
   assert.deepEqual(trace(damaged),hold)
  }
 }
 // A second full replacement takes effect the day after leap day.
 // The one-day middle schedule cannot license the following price,
 // even if the selected party appears in all three instruments.
 {
  docs.push(Buffer.from('second substitute'))
  const final=entry(2,'2028-03-01','2028-03-05','2028-03-06')
  final.replaces=hash(docs[1])
  versions.push(final)
  const chain=r=>replacementHistory(body(),r,proof,docs,pins(r),'transition')
  const denied={reviewRequired:true,release:false,status:'verify award replacements'}
  let previous
  for(const [i,day,end] of [[0,'2028-02-28','2028-02-28'],[1,'2028-02-29','2028-02-29'],[2,'2028-03-01','2028-03-05']]){
   const current=select(day,i,0)
   const trace=chain(current)
   assert.equal(trace.activeDocument,i+1)
   assert.equal(trace.window.through,end)
   assert.equal(trace.award.guaranteedEach,null)
   assert.equal(trace.release,false)
   assert.doesNotMatch(JSON.stringify(trace),/party|cents|revenue|table [0-9]/)
   if(i<2){
    assert.equal(trace.window.transition.effective,versions[i+1].effective)
    assert.equal(trace.window.transition.incumbent,'changed share')
   }else assert.equal(trace.window.transition,undefined)
   if(previous){
    assert.deepEqual(run(current,pins(previous)),denied)
    assert.deepEqual(chain(select(day,i-1,0)),denied)
    assert.deepEqual(chain({...current,reference:previous.reference}),denied)
   }
   for(const edit of [
    r=>delete r.award.cents,r=>delete r.reference.cents,r=>r.replacements[2].replaces=hash(docs[0]),
    r=>r.replacements[1].schedule.rows[0].shareBps++,r=>r.replacements[2].schedule.rows[1].incumbent='party 0']){
    const damaged=structuredClone(current)
    edit(damaged)
    assert.deepEqual(chain(damaged),denied)
   }
   previous=current
  }
  versions.pop()
  docs.pop()
 }
 const leap=select('2028-02-29',1,0)
 leap.reference.through='2028-03-01'
 assert.deepEqual(replacementHistory(body(),leap,proof,docs,pins(leap),true).window,
  {through:'2028-03-01',limits:['comparable expires','share period ends']})
 const denied={reviewRequired:true,release:false,status:'verify award replacements'}
 // Price and share end the day before a leap-day replacement.
 // The executed replacement controls, not the superseded second period.
 const tied=select('2028-02-28',0,0)
 const [base,next]=tied.replacements.map(r=>r.schedule.rows)
 tied.reference.through=tied.award.through=base[0].through=base[1].through='2028-02-28'
 base[2].from=base[3].from='2028-02-29'
 next[0].shareBps=4000
 next[1].shareBps=6000
 next[1].incumbent='private replacement'
 const transition=(r,p=pins(r))=>replacementHistory(body(),r,proof,docs,p,'transition')
 const outcome=transition(tied)
 assert.deepEqual(outcome.window,{through:'2028-02-28',limits:['comparable expires','share period ends','schedule replaced'],
  transition:{effective:'2028-02-29',reviewRequired:true,incumbent:'same share',otherSuppliers:'different names'}})
 assert.equal(outcome.release,false)
 assert.equal(outcome.award.guaranteedEach,null)
 assert.doesNotMatch(JSON.stringify(outcome),/private|party|cents|revenue/)
 // A split between other awardees can change while the selected award,
 // term and its price are unchanged. No comparable for those other
 // suppliers is assumed. Reordering alone cannot imply a reallocation.
 {
  const copy=structuredClone(tied)
  const [prior,following]=copy.replacements.map(r=>r.schedule.rows)
  for(const rows of [prior,following]){
   rows[1].incumbent='party 1'
   rows[1].shareBps=2000
   rows.push({...rows[1],incumbent:'party 2',shareBps:2500,evidence:'additional row B'},
    {...rows[1],incumbent:'party 3',shareBps:1500,evidence:'additional row C'})
  }
  const report=otherSuppliers=>({effective:'2028-02-29',reviewRequired:true,incumbent:'same share',otherSuppliers})
  assert.deepEqual(transition(copy).window.transition,{...report('same shares'),changedCoAwardees:0})
  following[1].shareBps+=100
  following[4].shareBps-=100
  const changed=transition(copy)
  assert.deepEqual(changed.window.transition,{...report('changed shares'),changedCoAwardees:2})
  assert.doesNotMatch(JSON.stringify(changed),/party|private|row B|row C|cents|revenue/)
  assert.equal(changed.release,false)
  assert.equal(changed.award.guaranteedEach,null)
  const original=pins(copy)
  prior.reverse()
  following.reverse()
  assert.deepEqual(transition(copy,original),denied)
  assert.deepEqual(transition(copy),changed)
  const other=following.find(r=>r.incumbent==='party 3')
  other.incumbent='a new co-awardee'
  assert.deepEqual(transition(copy).window.transition,report('different names'))
  other.from='2028-03-01'
  assert.deepEqual(transition(copy),denied)
  other.from='2028-02-29'
  delete copy.reference.cents
  assert.deepEqual(transition(copy),denied)
 }
 const stale=pins(tied)
 next.reverse()
 assert.deepEqual(transition(tied,stale),denied)
 assert.deepEqual(transition(tied),outcome)
 next[3].incumbent='new supplier'
 assert.equal(transition(tied).window.transition.incumbent,'no exact match')
 for(const key of ['reference','award']){
  const copy=structuredClone(tied)
  delete copy[key].cents
  assert.deepEqual(transition(copy),denied)
 }
 const early=select('2028-02-27',0,0)
 early.reference.through='2028-02-27'
 assert.deepEqual(transition(early).window,{through:'2028-02-27',limits:['comparable expires']})
 assert.deepEqual(run(select('2028-02-29',0,0)),denied)
 const review=select('2028-03-02',1,2)
 for(const edit of [v=>v[0].schedule.rows[1].through='2028-02-28',v=>v[0].schedule.rows[2].from='2028-02-29',
  v=>v[1].schedule.rows[0].from='2028-03-01',v=>v[1].schedule.rows.pop(),
  v=>v[1].kind='partial substitution',v=>v[1].schedule.through='2028-04-30',
  v=>v[1].schedule.rows[1].through='2028-02-30',v=>v[1].schedule.rows[0].incumbent='party 1']){
  const r=structuredClone(review)
  edit(r.replacements)
  assert.deepEqual(run(r),denied)
 }
 assert.deepEqual(run(review,pins(select('2028-02-29',1,0))),denied)
})

test('successive year-end replacements cannot inherit a voided or missing instrument or comparable',async()=>{
 const {replacementHistory,replacementDigest}=await import('../scripts/history.mjs')
 const docs=['prior','last','first','later'].map(x=>Buffer.from('private executed '+x))
 const scope={contract:'contract',line:'lot',buyer:shared.buyer,sku:shared.sku,revision:shared.revision,
  destination:shared.destination,buyerUom:shared.buyerUom,buyerPack:shared.buyerPack,release:shared.release}
 const through='2027-01-31'
 const versions=['2026-12-15','2026-12-31','2027-01-01','2027-01-02'].map((from,i)=>{
  const rows=[4000,6000].map((shareBps,n)=>({incumbent:'party '+n,shareBps,allocation:'fixed share',
   from,through,verified:true,evidence:'p'+i+' row '+n}))
  return {kind:i?'executed full replacement':'executed award',verified:true,replaces:i?hash(docs[i-1]):null,
   executedOn:i?'2026-12-29':'2026-12-12',effective:from,precedenceEvidence:'entire schedule',
   schedule:{...scope,hash:hash(docs[i]),from,through,verified:true,complete:true,evidence:'p4',rows}}
 })
 function review(asOf,i){
  const s=versions[i].schedule,first=s.rows[0]
  const choice={...scope,incumbent:first.incumbent,shareBps:first.shareBps,asOf,from:s.from,through,cents:200+i}
  return structuredClone({mapping:{...mapping,asOf},reference:{...reference,...choice},
   award:{...shared,...choice,kind:'executed award',allocation:'fixed share',hash:s.hash,
    current:true,amendmentsReviewed:true,lineEvidence:'line',incumbentEvidence:'signature',
    allocationEvidence:first.evidence},replacements:versions})
 }
 const pins=r=>r.replacements.map((_,i)=>replacementDigest(r,i+1))
 const run=(r,files=docs,keys=pins(r))=>replacementHistory(body(),r,proof,files,keys,'transition')
 const hold={reviewRequired:true,release:false,status:'verify award replacements'}
 for(const [n,asOf] of ['2026-12-30','2026-12-31','2027-01-01','2027-01-02'].entries()){
  const input=review(asOf,n),out=run(input)
  assert.equal(out.activeDocument,n+1)
  assert.equal(out.award.validFrom,versions[n].effective)
  assert.equal(out.window.through,n===3?through:asOf)
  assert.equal(out.window.transition?.effective,versions[n+1]?.effective)
  assert.equal(out.award.guaranteedEach,null)
  assert.equal(out.release,false)
  for(const edit of [
   r=>r.replacements[2].kind='executed partial rescission',
   r=>r.replacements[1].effective=r.replacements[2].effective,
   r=>r.replacements[1].schedule.rows[1].rescinded=true,
   r=>r.replacements[2].replaces=[hash(docs[0]),hash(docs[1])],
   r=>r.reference.through='2026-12-29',r=>r.reference.from='2027-01-03',
   r=>r.award.voided=true,r=>r.reference.status='void',r=>r.mapping.revoked=true,
   r=>r.replacements[1].kind='void',r=>r.replacements[2].schedule.voided=true,
   r=>delete r.replacements[1].precedenceEvidence,r=>delete r.award.lineEvidence,
   r=>r.replacements[2].replaces=hash(docs[0]),r=>delete r.reference.evidence]){
   const damaged=structuredClone(input)
   edit(damaged)
   assert.deepEqual(run(damaged),hold,String(edit))
  }
  // Across New Year the two signed schedules can appear to add
  // up to 100% if the replacement inherits its missing share.
  // Both must reconcile independently, even outside the active day.
  for(const i of [1,2]){
   const partial=structuredClone(input)
   const before=partial.replacements[i-1].schedule
   const next=partial.replacements[i].schedule
   before.rows[0].through=i===1?'2026-12-30':'2026-12-31'
   next.rows[1].from=i===1?'2027-01-01':'2027-01-02'
   assert.deepEqual(run(partial),hold)
   // Closing either gap alone is insufficient, including when the
   // first grant is valid through the last day it could be used.
   for(const j of [i-1,i]){
    const one=structuredClone(partial)
    one.replacements[j]=structuredClone(versions[j])
    assert.deepEqual(run(one),hold)
   }
   // A corrected unit with the same total each count cannot
   // repair a different instrument or use the old ordered pins.
   const wrong=structuredClone(input)
   Object.assign(wrong.replacements[i].schedule,{buyerUom:'each',buyerPack:1,release:300})
   assert.deepEqual(run(wrong),hold)
   assert.deepEqual(run(input,docs,pins(wrong)),hold)
   assert.deepEqual(run(input,docs,pins(partial)),hold)
   const overlap=structuredClone(input)
   const rows=overlap.replacements[i].schedule.rows
   rows.push({...rows[0],through:next.from,evidence:'temporary partial grant'})
   assert.deepEqual(run(overlap),hold)
   assert.deepEqual(run(input),out)
  }
  for(let i=0;i<versions.length;i++){
   assert.deepEqual(run(input,docs.with(i,Buffer.alloc(0))),hold)
   assert.deepEqual(run(input,docs,pins(input).with(i,undefined)),hold)
   if(i!==n)assert.deepEqual(run(review(asOf,i)),hold)
  }
 }
})

test('eight full instruments keep a crossing split separate from a shorter comparable',async()=>{
 const {replacementHistory,replacementDigest}=await import('../scripts/history.mjs')
 const docs=Array.from({length:8},(_,i)=>Buffer.from('private signed schedule '+i))
 const date=n=>new Date(Date.UTC(2026,11,15+n)).toISOString().slice(0,10)
 const scope={contract:'contract',line:'lot',buyer:shared.buyer,sku:shared.sku,revision:shared.revision,
  destination:shared.destination,buyerUom:shared.buyerUom,buyerPack:shared.buyerPack,release:shared.release}
 const through=date(120)
 const versions=docs.map((doc,i)=>{
  const from=date(i*7)
  const rows=Array.from({length:64},(_,j)=>({
   incumbent:'party '+j%2,shareBps:j%2?6000:4000,allocation:'fixed share',
   from:date(i*7+Math.floor(j/2)*2),through:j>=62?through:date(i*7+Math.floor(j/2)*2+1),
   verified:true,evidence:'private terms '+i+'/'+j}))
  // Keep the fourth split in force past the following instrument's start.
  return {kind:i?'executed full replacement':'executed award',verified:true,
   replaces:i?hash(docs[i-1]):null,executedOn:date(0),effective:from,precedenceEvidence:'signed',
   schedule:{...scope,hash:hash(doc),from,through,verified:true,complete:true,evidence:'p4',rows}}
 })
 const run=(r,files=docs,pins=r.replacements.map((_,i)=>replacementDigest(r,i+1)))=>
  replacementHistory(body(),r,proof,files,pins,'transition')
 const hold={reviewRequired:true,release:false,status:'verify award replacements'}
 for(const [i,{schedule:s}] of versions.entries()){
  const selected=s.rows[2],asOf=selected.from
  const choice={...scope,incumbent:selected.incumbent,shareBps:selected.shareBps,asOf,from:asOf,cents:200+i}
  const input={mapping:{...mapping,asOf},reference:{...reference,...choice,through:asOf},
   award:{...shared,...choice,kind:'executed award',allocation:'fixed share',hash:s.hash,through:selected.through,
    current:true,amendmentsReviewed:true,lineEvidence:'line',incumbentEvidence:'signature',
    allocationEvidence:selected.evidence},replacements:versions}
  const out=run(input)
  assert.equal(out.activeDocument,i+1)
  assert.deepEqual(out.window,{through:asOf,limits:['comparable expires']})
  const periods=i===7?32:4
  assert.deepEqual(out.allocationTerm,{from:s.from,through:i===7?through:date(i*7+6),periods,splitPeriods:periods})
  assert.equal(out.award.guaranteedEach,null)
  assert.equal(out.release,false)
  assert.doesNotMatch(JSON.stringify(out),/party |private |exclusive|cents/i)
  const expired=structuredClone(input)
  expired.mapping.asOf=expired.reference.asOf=expired.award.asOf=selected.through
  assert.deepEqual(run(expired),hold)
  // The comparable covers this exact day only. A fresh set of
  // pins cannot complete a partial replacement, convert units or
  // borrow an expired term from any other document in the chain.
  const sibling=(i+3)%versions.length
  for(const edit of [
   e=>e.kind='executed partial amendment',
   e=>e.schedule.complete=false,
   e=>e.schedule.rows.splice(1,1),
   e=>e.schedule.buyerPack++,
   e=>e.schedule.buyerUom='different unit',
   e=>e.schedule.through=date(119)
  ]){
   const changed=structuredClone(input)
   edit(changed.replacements[sibling])
   assert.deepEqual(run(changed),hold,String(edit))
   changed.reference.through=selected.through
   assert.deepEqual(run(changed),hold,String(edit))
  }
  const independent=structuredClone(input)
  independent.reference.through=selected.through
  assert.deepEqual(run(independent).window,{through:selected.through,limits:['comparable expires','share period ends']})
  independent.reference.from=selected.through
  assert.deepEqual(run(independent),hold)
  assert.deepEqual(run(input),out)
  const corrupt=structuredClone(input)
  corrupt.replacements[(i+1)%8].schedule.rows.at(-1).shareBps--
  assert.deepEqual(run(corrupt),hold)
  assert.deepEqual(run(input,docs.with(i,Buffer.from('other'))),hold)
 }
})
