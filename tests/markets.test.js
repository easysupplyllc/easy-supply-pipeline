import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import worker,{ReviewLog} from '../src/worker.js'
import {makeIndex,feeds,extract,classify,eastern} from '../src/markets.js'
import {runFeed,publicFeed,federalBackup} from '../src/market-store.js'
import {inspectDoc,targets} from '../src/market-watch.js'
import {portfolio} from '../src/quote-model.js'
import {pricePlan} from '../public/targets.js'
import {estimate} from '../public/estimate.js'
import seed from '../src/market-start.json' with {type:'json'}
const at='2026-12-18T21:12:00.000Z'
const config=JSON.parse(readFileSync('wrangler.jsonc'))
const storage=()=>{const d=new Map();return {get:k=>d.get(k),put:(k,v)=>d.set(k,v),list:()=>new Map()}}
const env={...config.vars,REVIEW_LOG:{getByName(name){return {fetch:(url,opts)=>new ReviewLog({storage:storage()}).fetch(new Request(url,opts))}}}}
const call=(path,method='GET',e=env)=>worker.fetch(new Request('https://example.org'+path,{method}),e)
test('public market reads, no refresh path and no public writes',async()=>{
 const m=await (await call('/api/markets')).json()
 assert.equal(m.sources.length,14)
 assert.ok(m.groups.length>6)
 assert.ok(m.groups.some(g=>g.projects.includes('ES-021')))
 assert.deepEqual(m.pricing,[])
 for(const s of feeds){
  const res=await call('/api/markets/'+s.key)
  assert.equal(res.status,200)
  const parsed=await res.json()
  assert.equal(parsed.hash,seed[s.key].hash)
  assert.equal(parsed.items.length,seed[s.key].items.length)
  assert.ok(!/buyeremail|contact_name|vendor_address|extended_description|@|<script/i.test(JSON.stringify(parsed)))
 }
 for(const p of ['/api/markets','/api/markets/ny','/api/market-watch','/estimate']){
  assert.equal((await call(p,'POST')).status,405)
  assert.equal((await call(p,'GET',{})).status,403)
 }
 assert.equal((await call('/api/markets/unknown')).status,404)
 assert.equal((await call('/api/market-watch')).status,200)
 assert.doesNotMatch((await call('/api/decisions')).headers.get('Cache-Control'),/public/)
})
test('source failures retain the last good data, partial imports cannot clear leads',async()=>{
 const db=storage(),f=feeds.find(s=>s.key==='fed')
 const fetcher=async()=>Response.json({results:[{'Award ID':'ABCD','Start Date':'2026-12-15',Description:'Promotional items'}]})
 const prev={...seed.fed,matched:1,read:1}
 db.put('market',{current:prev})
 const next=await runFeed(db,f,at,fetcher)
 assert.notEqual(next.current.hash,prev.hash)
 const bad=await runFeed(db,f,'2026-12-18T22:12:00Z',async()=>new Response('login page'))
 assert.equal(bad.current.hash,next.current.hash)
 assert.equal(publicFeed(f,bad,at).status,'failed')
 const good=await runFeed(db,f,'2026-12-18T23:12:00Z',fetcher)
 assert.equal(good.failures,0)
 assert.equal(good.history.length,1)
 assert.equal(publicFeed(f,good,'2027-01-01T00:00:00Z').status,'stale')
 assert.throws(()=>extract(feeds[0],'[]'))
})
test('single and compliant counts remain separate. Qualification ambiguity stays out',()=>{
 const f={key:'mke2026',minimum:1}
 const raw=['Only Bidder','Only Complying Bidder','Low Complying Bidder','Only SBE Complying Bidder'].map((s,i)=>'<tr><td>Bid '+(51000+i)+'</td><td>Promotional items</td><td>Awarded to: <br>Company <em>'+s+'</em></td></tr>').join('')
 const result=extract(f,raw)
 assert.equal(result.awards,4);assert.equal(result.one,1);assert.equal(result.singleCompliant,1)
 assert.throws(()=>extract(f,raw+raw))
 assert.deepEqual(classify('TeeS, hardware & pole assembly'),[])
})
test('orders are distinct by event. Contract expirations remain separate from notices',()=>{
 const one={groups:['School supplies & kits'],kind:'Purchase',id:'1',posted:'2026-02-01',buyer:'A'}
 const two={...one,id:'2',posted:'2026-04-01'}
 const end={...one,kind:'Contract',id:'3',until:'2027-02-01'}
 const summary=items=>makeIndex([],[{key:'example',items}],at).groups.find(x=>x.name===one.groups[0])
 assert.equal(summary([one,one]).repeats,0)
 assert.equal(summary([one,one,two,end]).events,3)
 assert.equal(summary([one,two,end]).repeats,1)
 assert.equal(summary([one,two,end]).notices,0)
 assert.equal(summary([one,two,end]).ends,1)
})
test('selected public originals, no passed or arbitrary URLs. Sticky change across rechecks',async()=>{
 const p={id:'TEST',due:'2027-01-01',stage:'Active review',revision:'rev',links:[{name:'RFP',url:'https://www.apsu.edu/bid.pdf'},{name:'RFP',url:'https://other.example.com/bid.pdf'}]}
 const [doc]=targets([p],[],'2026-12-18')
 assert.equal(targets([p],[],'2026-12-18').length,1)
 assert.equal(targets([p],[{id:'TEST',choice:'pass',revision:'rev'}],'2026-12-18').length,0)
 const file=s=>async()=>new Response('%PDF-1.4'+s.repeat(80))
 const a=await inspectDoc(doc,null,at,file('x'))
 const b=await inspectDoc(doc,a,at,file('y'))
 const c=await inspectDoc(doc,b,at,file('y'))
 const d=await inspectDoc(doc,c,at,async()=>new Response('error'))
 assert.equal(a.changed,undefined);assert.equal(b.previous,a.hash);assert.equal(c.changed,at)
 assert.equal(d.failed,true);assert.equal(d.hash,c.hash);assert.equal(d.changed,at)
})
test('50% margin after 20% price reduction. Never round up ceilings or impute missing values',()=>{
 assert.deepEqual(pricePlan(100),{sale:80,cost:40})
 assert.deepEqual(pricePlan(49.77),{sale:39.81,cost:19.9})
 assert.equal(pricePlan(NaN),null)
 const input={verified:true,price:80,other:7,target:50,factory:33,qty:100,chance:25,expense:100,hours:3}
 assert.equal(estimate(input).hour,300)
 assert.deepEqual(estimate({...input,factory:NaN}),{ceiling:33,status:'Awaiting quote'})
 assert.equal(estimate({...input,price:39.81,other:7,factory:NaN}).ceiling,12.90)
 assert.equal(estimate({...input,chance:null}).hour,undefined)
 assert.equal(estimate({...input,verified:false}).margin,undefined)
 assert.equal(estimate({...input,factory:33.01}).status,'Below target')
})
test('quote re-use requires an exact spec, valid tier, verified revision, live dates and review evidence',()=>{
 const p={id:'ES-100',revision:'r1',stage:'Active review',due:'2027-01-01',review:{version:'r1',complete:true,viable:true}}
 const b={id:p.id,line:'L1',revision:'r1',verified:true,spec:'S',unit:'EA',reference:100,other:7,release:300,units:500,chance:20,hours:4,expense:100}
 const q={spec:'S',unit:'EA',factory:33,expires:'2026-12-30',moq:300,buyers:[b]}
 const run=(q,p2=p,hold=new Set())=>portfolio([q],[p2],'2026-12-18',hold)[0]
 assert.equal(run(q).hour,975)
 assert.equal(portfolio([q],[{...p,due:'2026-12-18T15:00'}],'2026-12-18',new Set(),'2026-12-18T15:30:00')[0].cost,undefined)
 assert.equal(run(q,{...p,review:null}).hour,undefined)
 assert.equal(run(q,{...p,revision:'r2'}).cost,undefined)
 assert.equal(run(q,p,new Set([p.id])).cost,undefined)
 assert.equal(run({...q,expires:'2026-12-17'}).cost,undefined)
 assert.equal(run({...q,moq:301}).cost,undefined)
 assert.equal(run({...q,unit:'CS'}).cost,undefined)
 assert.equal(run({...q,buyers:[b,b]}).hour,undefined)
 assert.equal(run(q,{...p,stage:'No bid'}),undefined)
})
test('hourly job bound and scheduled handler installed',()=>{
 assert.deepEqual(config.triggers.crons,['47 * * * *'])
 assert.equal(typeof worker.scheduled,'function')
})
test('SCBO separates supply titles and issuer dates from contacts, in Eastern time',()=>{
 const f=feeds.find(f=>f.key==='sc')
 const example='<html>'+('<option value="12-12-09-2026" selected>Example</option>').repeat(4)+
  '<div class="adata_itm dta10 dblu"><b>Ad Title:</b><div>UNIFORMS</div> Purchasing Agent/Entity: Example University '+
  '<div><b>Ad Publish Date:</b></div><div class="adata_itm dta15">December 9, 2026</div>'+
  ' Solicitation #: IFB-55 Direct Inquiries To: omit@invalid.example '+
  '<div><b>Bid/Submittal Due Date:</b></div><div class="adata_itm dta15">January 3, 2027 - 1:00pm</div>'+
  '<a href="/printad?a=213">Print Ad</a><footer></footer></html>'
 const result=extract(f,example)
 assert.deepEqual(extract(f,example.replace('UNIFORMS','Printed Egg Stock Cartons')).items[0].groups,['Packaging'])
 assert.equal(result.read,1)
 assert.equal(result.items[0].due,'2027-01-03')
 assert.equal(result.items[0].id,'IFB-55')
 assert.equal(result.items[0].close,'1:00 PM')
 assert.equal(result.items[0].href,'https://scbo.sc.gov/printad?a=213')
 assert.doesNotMatch(JSON.stringify(result),/omit|@/)
 assert.throws(()=>extract(f,example+example))
 assert.throws(()=>extract(f,'<b>Ad Title:</b>'))
 assert.equal(eastern('2027-01-02T02:00:00.000Z'),'2027-01-01T21:00:00')
 assert.equal(eastern('2027-06-02T02:00:00.000Z'),'2027-06-01T22:00:00')
})
test('one background recovery for a failed attempt, no looping or automatic redirect',async()=>{
 const db=storage()
 let count=0
 db.setAlarm=async n=>{count++;assert.ok(n>Date.now())}
 const doTest=new ReviewLog({storage:db},{})
 const req=new Request('https://market.internal/sc')
 await doTest.fetch(req);await doTest.fetch(req)
 assert.equal(count,1)
 const old=globalThis.fetch
 try{
  globalThis.fetch=async(u,options)=>{
   assert.equal(options.redirect,'manual')
   return new Response('redirect',{status:302})
  }
  await doTest.alarm()
  const latest=await (await doTest.fetch(req)).json()
  assert.equal(latest.status,'failed')
  assert.equal(latest.reason,'HTTP 302')
  assert.equal(count,1)
 }finally{globalThis.fetch=old}
})
test('federal backup stays separate, is limited to official award URLs and never supplants a fresher batch',()=>{
 const f=feeds.find(f=>f.key==='fed')
 assert.equal(federalBackup(f,null,at,seed.fed)?.items.length,100)
 assert.equal(federalBackup(f,{current:seed.fed},at,seed.fed),null)
 assert.equal(federalBackup(f,null,at,{...seed.fed,items:seed.fed.items.slice(1)}),null)
 const invalid=structuredClone(seed.fed)
 invalid.items[0].href='https://example.org/'
 assert.equal(federalBackup(f,null,at,invalid),null)
 assert.equal(publicFeed(f,{failure:true},at).status,'backup')
 assert.equal(publicFeed(f,{failure:true},'2027-01-01T00:00:00Z').status,'failed')
})

test('explicitly branded drinkware reaches screening without flagging machines or accessories',()=>{
 for(const name of ['Printed cups','Screen-printed stadium cups','CUSTOM PRINTED FROSTED FLEX CUPS',
  'Logo coffee mugs','Promotional ceramic mug','Branded travel mugs','Imprinted cups and tumblers'])
  assert.deepEqual(classify(name),['Promotional goods'],name)
 for(const name of ['World Cup','Cup printing','Custom cup sleeves','Printed cup holders','Ceramic mugs',
  'Printed cups rental','Custom mug press','Promotional cup dispenser','Printed travel mug lids','Drug test cups'])
  assert.deepEqual(classify(name),[],name)
 assert.deepEqual(classify('Disposable cups'),['Foodservice disposables'])
})

test('specific decorated shirts, bulk bags, paper and cooling towels enter the product screen',async()=>{
 const {supplyLead}=await import('../public/directory.js')
 for(const [group,names] of [
  ['Apparel & uniforms',['Promotional shirts','Screen-printed staff shirts','Embroidered golf shirts',
   'Logo shirts','Branded polos','Custom printed shirts']],
  ['Institutional bags',['Recruit bags','New recruit bag']],
  ['Foodservice disposables',['Cook chill cooking bags','Cook-chill bags']],
  ['Bulk supplies',['Term contract for sanitary paper supplies','Janitorial and sanitary paper products']],
  ['Institutional textiles',['Cooling towels','Cooling towel']],
  ['School supplies & kits',['Classroom and office supplies','Office & classroom supplies']]
 ])for(const label of names){
  assert.deepEqual(classify(label),[group],label)
  assert.equal(supplyLead({label,status:'Other trade'}),true,label)
  for(const status of ['Tracked','No bid','Passed','Screened out'])assert.equal(supplyLead({label,status}),false)
 }
 for(const label of ['Recruiting services','Golf course tees','Shirt embroidery','Branded conference',
  'Custom shirt printing equipment','Screen printed shirt presses','Promotional shirt design services',
  'Custom polo tournament','Cooling towel dispensers','Cooling tower','Cook-chill bag sealer',
  'Janitorial sanitary paper dispenser installation','Caps and pipe tees','Custom shirts rental services']){
  assert.deepEqual(classify(label),[],label)
 }
})

test('a decorated shirt solicitation moves through issuer screening, mirror suppression and exact deferral',async()=>{
 const {parseBoard}=await import('../src/boards.js')
 const {combine,slots}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const run=async(title,receipts={})=>{
  const raw=JSON.stringify({success:1,payload:{projects:[{ProjectID:910,ProjectVisibilityID:1,
   ReferenceID:'TEST-700',ProjectName:title,DateClose:'2027-01-22 17:00:00'}]}})
  const rows=parseBoard(board,raw)
  const sources=combine([{...board,...rows,attempted:at,checked:at}],Date.parse(at))
  if(rows.items.length)sources.push({key:'gc',status:'updated',items:[{...rows.items[0],
   buyer:'Illinois · verify issuer',href:'https://example.org/secondary'}]})
  return plan(sources,{records:[]},[],[],at,receipts)
 }
 const label='Promotional shirts'
 const result=await run(label)
 assert.deepEqual(result.jobs.map(j=>[j.type,j.feed]),[['screen',board.key]])
 const receipt={[result.jobs[0].key]:'2026-12-19T00:00:00Z'}
 assert.equal((await run(label,receipt)).deferred,1)
 assert.equal((await run('Embroidered shirts',receipt)).total,1)
 assert.equal((await run('Promotional shirt printing machine')).total,0)
})

test('specific empty packaging enters screening without counting equipment or NYC field labels',async()=>{
 const {supplyLead}=await import('../public/directory.js')
 for(const label of ['Printed Egg Stock Cartons','Printed egg cartons','F-style HDPE closed-head UN-rated plastic containers',
  '2.5 Gallon F Style HDPE Containers']){
  assert.deepEqual(classify(label),['Packaging'],label)
  assert.equal(supplyLead({status:'Other trade',label}),true)
 }
 for(const label of ['Plastic containers','Egg cartons','Egg stock','HDPE pipe','Empty container collection',
  'Printed Egg Carton Machine','Printed egg cartons recycling','F-Style HDPE Container Lids',
  'Collection of F-style HDPE containers','HDPE closed head containers for disposal']){
  assert.deepEqual(classify(label),[],label)
 }
 for(const label of ['PQL LABEL: GENERAL CONSTRUCTION LARGE PROJECTS','PQL Label: General construction medium projects']){
  assert.equal(supplyLead({status:'Other trade',label}),false)
  assert.equal(supplyLead({status:'Other trade',label:label+' and Printed labels'}),true)
  assert.equal(supplyLead({status:'Other trade',label:label+' and printed cartons'}),true)
 }
})

test('sign blanks and road sheeting enter bulk screening without site work or fabricated signs',async()=>{
 const {supplyLead}=await import('../public/directory.js')
 const {parseBoard}=await import('../src/boards.js')
 const {combine,slots}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 for(const label of ['Aluminum Sign Blanks','27-888 Road Sign Sheeting','ITB 2027-123 Traffic Sign Sheeting',
  'Supply and Delivery of Aluminum Sign Blanks','Road-Sign Sheeting (RFQ 23-333)']){
  assert.deepEqual(classify(label),['Bulk supplies'],label)
  assert.equal(supplyLead({status:'Other trade',label}),true)
  assert.equal(supplyLead({status:'Passed',label}),false)
 }
 for(const label of ['Sign blanks','Aluminum Signs','Sheeting','Install road sign sheeting',
  'Aluminum Sign Blanks and Posts','Aluminum Sign Blank Cutter','Street Signs','Road Sign Sheeting Removal',
  'Maintenance of Traffic Sign Sheeting','Construction 27-888 Road Sign Sheeting','Traffic Sign Sheeting Services',
  'Sale of used aluminum sign blanks','RFQ 123 Aluminum Sign Blanks (Cancelled)']){
  assert.deepEqual(classify(label),[],label)
  assert.equal(supplyLead({status:'Other trade',label}),false,label)
 }
 const board=slots.find(b=>b.key==='bfbroward')
 const run=async(title,receipts={})=>{
  const body=JSON.stringify({success:1,payload:{projects:[{ProjectID:911,ProjectVisibilityID:1,
   ReferenceID:'TEST-888',ProjectName:title,DateClose:'2027-01-22 17:00:00'}]}})
  const page={...board,...parseBoard(board,body),attempted:at,checked:at}
  return plan(combine([page],Date.parse(at)),{records:[]},[],[],at,receipts)
 }
 const label='Aluminum Sign Blanks'
 const result=await run(label)
 assert.deepEqual(result.jobs.map(j=>[j.type,j.feed]),[['screen',board.key]])
 const receipt={[result.jobs[0].key]:'2026-12-19T00:00:00Z'}
 assert.equal((await run(label,receipt)).deferred,1)
 assert.equal((await run('Road Sign Sheeting',receipt)).total,1)
 assert.equal((await run('Road Sign Sheeting Installation')).total,0)
})

test('dated school paper rounds and named post stock get independent screens, never an inferred order',async()=>{
 const {supplyLead}=await import('../public/directory.js')
 const {parseBoard}=await import('../src/boards.js')
 const {combine,slots}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const paper=['MID YEAR INSTRUCTIONAL AND PAPER - Similar 1','INSTRUCTIONAL AND PAPER Jan 18, 2027 - June 30, 2027']
 const stock=['Square Sign Posts','Annual Perforated Sign Posts']
 for(const label of [...paper,...stock]){
  assert.deepEqual(classify(label),[paper.includes(label)?'School supplies & kits':'Bulk supplies'])
  assert.equal(supplyLead({status:'Other trade',label}),true)
  assert.equal(supplyLead({status:'Passed',label}),false)
 }
 for(const title of ['Sign Posts','Sign Installation','Square Sign Posts and Labor','Sale of Square Sign Posts',
  'Square Sign Posts Removal','Annual Perforated Sign Posts Installation','Square Sign Post Driver',
  'Instructional and Paper Shredding','Instructional and Paper - Curriculum','Mid Year Instructional and Paper - Canceled',
  'Instructional and Paper Jan 3, 2027 - June 28, 2027 Printing','Instructional and Paper Machinery'])
  assert.deepEqual(classify(title),[],title)
 const board=slots.find(b=>b.key==='bfutah')
 const run=async(receipts={})=>{
  const body=JSON.stringify({success:1,payload:{projects:paper.map((ProjectName,i)=>({
   ProjectID:941+i,ProjectVisibilityID:1,ProjectName,ReferenceID:'TEST-SG - Similar '+(i+1),DateClose:'2027-01-22 17:00:00'}))}})
  const page={...board,...parseBoard(board,body),attempted:at,checked:at}
  return plan(combine([page],Date.parse(at)),{records:[]},[],[],at,receipts)
 }
 const {jobs}=await run()
 assert.deepEqual(jobs.map(j=>j.label).sort(),paper.toSorted())
 assert.ok(jobs.every(j=>j.type==='screen'&&j.feed===board.key&&j.key))
 const next=await run({[jobs[0].key]:'2026-12-19T00:00:00Z'})
 assert.deepEqual(next.jobs.map(j=>j.key),[jobs[1].key])
 assert.equal(next.deferred,1)
})

test('Iowa post stock screens use the agency close and retain the excluded installation in the directory',async()=>{
 const {plan}=await import('../src/work.js')
 const feed=feeds.find(f=>f.key==='ia')
 const aaData=['Square Sign Posts','Square Sign Posts Installation'].map((Solicitation,i)=>({
  ID:'11111111-1111-1111-1111-11111111111'+i,IsActive:true,Status:'Open',BidNumber:'TEST-'+i,
  AgencyName:'Example Agency',Solicitation,EffectiveDate:'/Date('+Date.parse('2026-12-18T12:00Z')+')/',
  ExpirationDate:'/Date('+Date.parse('2027-01-07T01:00Z')+')/'
 }))
 let listings
 const result=extract(feed,JSON.stringify({aaData,iTotalRecords:aaData.length,sEcho:1}),rows=>{listings=rows.map(r=>[r.id,r.directoryTitle])})
 assert.deepEqual(listings,aaData.map(r=>[r.BidNumber,r.Solicitation]))
 assert.equal(result.read,2)
 assert.equal(result.matched,1)
 const {jobs}=await plan([{...result,key:'ia',status:'updated'}],{records:[]},[],[],at)
 assert.deepEqual(jobs.map(j=>[j.id,j.due,j.type,j.href]),[
  ['TEST-0','2027-01-06','screen',feed.site+'Home/BidInfo?bidId='+aaData[0].ID]])
})

test('printed shopper bag rounds enter secondary screening without treating services or fees as goods',async()=>{
 const {parseBoard}=await import('../src/boards.js')
 const {combine,slots}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const board=slots.find(b=>b.format==='gc')
 const accepted=['Print Foldaway Shopper Bags','Imprinted fold-away shopping bag','Logo Foldable Shopper Bags',
  'Printed shopper bags','Custom-printed reusable shopping bags']
 const rejected=['Shopping bag fees','Shopper bag ban','Print foldaway shopper bags recycling',
  'Reusable shopping bag design','Shopping bag dispenser','Printed shopping bag making machine',
  'Equipment for printed shopping bags','Mystery shopper services','Printed shopper bags (installation)']
 for(const name of rejected)assert.deepEqual(classify(name),[],name)
 for(const name of accepted)assert.deepEqual(classify(name),['Bags & backpacks'],name)
 const run=async(receipts={})=>{
  const body=[...accepted,...rejected].map((title,i)=>
   '<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+(100+i)+'.htm">'+
   title+' (TEST-40'+i+')</a><strong>Oklahoma</strong>Posted:</span> 12/17/2026< Due:</span> 01/06/2027<').join('')
  let rows
  const result=parseBoard(board,body,false,r=>rows=r)
  assert.equal(rows.length,accepted.length+rejected.length)
  return plan(combine([{...board,...result,checked:at,attempted:at}],Date.parse(at)),{records:[]},[],[],at,receipts)
 }
 const {jobs}=await run()
 assert.equal(jobs.length,accepted.length)
 assert.ok(jobs.every(j=>j.type==='screen'&&!j.project&&j.feed==='gc'&&j.buyer==='Oklahoma · verify issuer'))
 const next=await run({[jobs[0].key]:'2026-12-19T00:00:00Z'})
 assert.equal(next.deferred,1)
 assert.deepEqual(next.jobs,jobs.slice(1))
})

test('industrial laundry tumblers are not drinkware, even on retained import cards',async()=>{
 const {supplyLead}=await import('../public/directory.js')
 for(const label of ['DRYING TUMBLER,LAUNDR, NSN 0000','Laundry tumblers','Tumbler, laundry','Drying tumblers']){
  assert.deepEqual(classify(label),[])
  assert.equal(supplyLead({label,status:'Import match'}),false)
 }
 for(const label of ['Travel tumblers','Printed tumbler','Tumblers, stainless steel']){
  assert.deepEqual(classify(label),['Promotional goods'])
  assert.equal(supplyLead({label,status:'Import match'}),true)
 }
})

test('school cooperative supply catalogs reach screening without treating catalog production as an order',async()=>{
 const {directoryRows,matchesStatus}=await import('../public/directory.js')
 const {parseBoard}=await import('../src/boards.js')
 const {combine,slots}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const board=slots.find(b=>b.key==='bfosconline')
 const title='Example Schools Council Supply Catalog'
 const other='Public Schools Cooperative Supply Catalogue'
 const excluded=['Supply Catalog','Schools Council IT Supply Catalog','Supply Catalog Management',
  title+' Printing',title+' Services',title+' Software','Sale of '+title,'Cancelled '+title,
  'Maintenance for '+title,'Construction '+title,'Schools Council Supply Catalog Design']
 for(const label of excluded)assert.deepEqual(classify(label),[],label)
 for(const label of [title,other])assert.deepEqual(classify(label),['School supplies & kits'])
 const run=async(label,receipts={})=>{
  const projects=[label,...excluded].map((ProjectName,i)=>({ProjectID:520+i,ProjectVisibilityID:1,
   ProjectName,ReferenceID:'TEST-COOP-'+i,DateClose:'2027-01-08 17:00:00'}))
  const page={...board,...parseBoard(board,JSON.stringify({success:1,payload:{projects}})),attempted:at,checked:at}
  assert.equal(page.read,projects.length)
  return plan(combine([page],Date.parse(at)),{records:[]},[],[],at,receipts)
 }
 const {jobs}=await run(title)
 assert.deepEqual(jobs.map(j=>[j.feed,j.type,j.label,j.due]),[[board.key,'screen',title,'2027-01-08']])
 const prior={[jobs[0].key]:'2026-12-19T00:00:00Z'}
 assert.equal((await run(title,prior)).deferred,1)
 assert.equal((await run(other,prior)).total,1)
 const {id,buyer,due,href}=jobs[0]
 const b={...board,stale:false,checked:at,rows:[[id,title,buyer,due,href,0]]}
 const [row]=directoryRows({blocks:[b],tracker:[]},new Date(at))
 assert.equal(row.status,'Other trade')
 assert.equal(matchesStatus(row,'Board leads'),true)
 assert.equal(matchesStatus(row,'Title matches only'),true)
 assert.equal(matchesStatus({...row,stale:true},'Board leads'),false)
})

test('a cooperative catalog rebid needs a fresh screen on the same detail, never a service match',async()=>{
 const {parseBoard}=await import('../src/boards.js')
 const {slots,combine}=await import('../src/network.js')
 const {directoryRows,matchesStatus}=await import('../public/directory.js')
 const {plan}=await import('../src/work.js')
 const board=slots.find(b=>b.key==='bfosconline')
 const base='Example Schools Council Supply Catalog'
 const run=async(label,receipts={},eligible=true)=>{
  const projects=[{ProjectID:540,ProjectVisibilityID:1,ReferenceID:'COOP-540',
   ProjectName:label,DateClose:'2027-01-08 17:00:00'}]
  const page={...board,...parseBoard(board,JSON.stringify({success:1,payload:{projects}})),attempted:at,checked:at}
  const [card]=directoryRows({blocks:[{...board,checked:at,stale:false,rows:[
   ['COOP-540',label,board.name,'2027-01-08','https://osconline.bonfirehub.com/opportunities/540',0]]}],tracker:[]},new Date(at))
  assert.equal(matchesStatus(card,'Board leads'),eligible,label)
  return plan(combine([page],Date.parse(at)),{records:[]},[],[],at,receipts)
 }
 const [first]=(await run(base)).jobs
 const defer=j=>({[j.key]:'2026-12-19T00:00:00Z'})
 for(const label of [base+' - Rebid',base+' (RE-BID)','Rebid: '+base,'Re-Bid – '+base,
  'Public Schools Cooperative Supply Catalogue — REBID']){
  assert.deepEqual(classify(label),['School supplies & kits'],label)
  const fresh=await run(label,defer(first))
  assert.equal(fresh.deferred,0)
  assert.equal(fresh.total,1)
  const [job]=fresh.jobs
  assert.equal(job.type,'screen')
  assert.equal(job.href,first.href)
  assert.equal(job.label,label)
  assert.notEqual(job.key,first.key)
  assert.equal((await run(label,defer(job))).deferred,1)
 }
 for(const label of ['Management '+base,base+' Printing - Rebid',base+' - Rebid Services',
  'Rebid: '+base+' Design','Rebid: Maintenance for '+base,'Rebid: Cancelled '+base,
  'Hosting '+base+' (REBID)','Rebid: Supply Catalog','Rebid: '+base+' (Rebid)']){
  assert.deepEqual(classify(label),[],label)
  assert.equal((await run(label,defer(first),false)).total,0,label)
 }
})

test('restroom paper is a product, not a dispenser or service',async()=>{
 const {matchesStatus}=await import('../public/directory.js')
 for(const label of ['2 PLY TOILET PAPER','two-ply toilet paper rolls','Bath Tissue','Supply and Delivery of Bathroom Tissue']){
  assert.deepEqual(classify(label),['Bulk supplies','Cleaning supplies'])
  const row={label,status:'Other trade'}
  assert.equal(matchesStatus(row,'Title matches only'),true)
  for(const status of ['Passed','Tracked','Screened out'])assert.equal(matchesStatus({...row,status},'Supply leads'),false)
 }
 for(const title of ['Toilet paper dispenser','Bathroom tissue holders','Toilet paper recycling','Toilet paper delivery services',
  'Surplus toilet paper','Toilet paper rolls and equipment','2 ply toilet paper (123456)','Toilet paper award'])
  assert.deepEqual(classify(title),[],title)
})
test('Indiana refresh invalidates old product filters once and emits one dated paper screen',async()=>{
 const {slots,refresh,combine}=await import('../src/network.js')
 const {register}=await import('../src/register.js')
 const {plan}=await import('../src/work.js')
 const board=slots.find(x=>x.key==='in')
 const at='2026-12-30T22:47:00.000Z',later='2026-12-31T06:47:00.000Z'
 const row='<thead><tr><th>Event Name</th><th>Agency</th><th>Event ID</th><th>Event Description</th><th>Response Due By</th><th>Contact</th></tr></thead>'+
  '<tr><td>2 PLY TOILET PAPER</td><td>Sample Agency</td><td>005150000000123</td><td>Documents</td><td>02/12/2027 2:00:00PM EST</td><td></td></tr>'
 const previous={read:1,items:[],checked:at,attempted:at,downloaded:at,etag:'"v1"'}
 let capture
 const result=await refresh(board,previous,later,async(url,opt)=>{
  assert.equal(url,board.url)
  assert.deepEqual(opt.headers,{})
  return new Response('<table id="events-table">'+row+'</table>',{headers:{etag:'"v1"'}})
 },rows=>capture=register(rows,null,later))
 assert.equal(result.items.length,1)
 assert.equal(capture.rows[0][5],1)
 const next=await refresh(board,result,'2026-12-31T14:47:00.000Z',async(url,opt)=>{
  assert.equal(opt.headers['If-None-Match'],'"v1"')
  return new Response(null,{status:304})
 })
 assert.equal(next.unchanged,true)
 let key
 for(const data of [result,next]){
  const {jobs}=await plan(combine([{...board,...data}],Date.parse(data.checked)),{records:[]},[],[],data.checked)
  assert.deepEqual(jobs.map(t=>[t.feed,t.type,t.due]),[['in','screen','2027-02-12']])
  if(key)assert.equal(jobs[0].key,key)
  key=jobs[0].key
 }
 const broken=await refresh(board,result,'2026-12-31T14:47:00.000Z',async()=>new Response('<html>unavailable</html>'))
 assert.equal(broken.failure,'layout')
 assert.deepEqual(broken.items,result.items)
})

test('manufacturing inputs cannot repeat a finished laundry supplies screen or suppress changes',async()=>{
 const {plan}=await import('../src/work.js')
 const {supplyLead}=await import('../public/directory.js')
 const label='Chemicals for Janitorial and Laundry Product Manufacturing'
 const goods='Laundry products and paper towels'
 assert.deepEqual(classify(label),[])
 assert.ok(classify(goods).length)
 assert.ok(!supplyLead({label,status:'Import match'}))
 assert.ok(supplyLead({label,status:'Import match',phase:'Verify date',texasReview:[{productTitle:goods}]}))
 const base={kind:'Solicitation',id:'304T-27-888.1',href:'https://www.txsmartbuy.gov/esbd/304T-27-888.1',
  label,buyer:'Texas agency 304',groups:['Cleaning supplies'],due:'2027-01-14'}
 const query=async row=>(await plan([{key:'tx',status:'updated',items:[row]}],{records:[]},[],[],at)).jobs
 assert.equal((await query(base)).length,0)
 assert.equal((await query({...base,missingSince:at}))[0].type,'missing')
 const copy=[base.due,base.href,[goods,base.groups],false]
 assert.equal((await query({...base,esbdCopies:[copy]}))[0].type,'screen')
 assert.equal((await query({...base,label:goods}))[0].type,'screen')
})
