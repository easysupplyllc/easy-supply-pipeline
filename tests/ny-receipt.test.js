import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reporter,reporterCopies,reporterTime} from '../public/ny-reporter.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'
import {slots,refresh,combine} from '../src/network.js'
import {plan} from '../src/work.js'

const b=slots.find(b=>b.key==='nyscr'),gc=slots.find(b=>b.key==='gc220')
const at='2026-12-31T19:45:00.000Z'
const title='Printed Canvas Tote Bags for Outreach Programs'
const note='All Bids are due on or before February 10, 2027, by 2pm'
const field=(k,v)=>'<div>'+k+':</div><div class="px-2">'+v+'</div>'
const warning='<div>Note:</div><div class="px-2 py-2 flex-fill"><div class="small alert alert-warning py-1 px-2 mb-0">'+note+'</div></div>'
const page='<title>NYS Contracting Opportunities</title><span>All Open Opportunities:</span>1 <a href="/Ads/GenerateSearchPdf?'+
 reporter.split('?')[1].replaceAll('&','&amp;')+'">Download PDF</a>'+
 '<div class="opp-list-item d-flex" data-ad-id="2000001"><h6 class="number">01</h6>'+
 '<div title="Full Title: '+title+'">'+title+'</div>'+warning+field('CR#','2000001')+
 field('Agency','Town of Example')+field('Issue date','12/23/2026')+field('Due date','2/10/2027')+field('Ad type','General')+
 '<a href="/Account/Login">Log in or sign up to view this opportunity</a></div>'
const copy='<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/9876543210.htm">'+
 title+' ('+note+')</a><strong>New York</strong><span>Posted:</span> 12/23/2026<span>Due:</span> 02/10/2027</div>'
async function read(board,body){
 let dir
 const prior={items:[],etag:'"unchanged"',checked:'2026-12-31T13:47:00.000Z',downloaded:'2026-12-31T13:47:00.000Z'}
 const result=await refresh(board,board===b?prior:{items:[]},at,async(url,options)=>{
  assert.equal(options.redirect,'manual')
  assert.equal(url,board.url)
  assert.deepEqual(options.headers,{})
  return new Response(body)
 },rows=>dir=register(rows,null,at))
 assert.equal(result.read,1)
 const block={key:board.key,name:board.name,state:board.state,initial:false,stale:false,...dir,
  ...(board===gc?{platform:'GovernmentContracts.us'}:{})}
 return {block,source:combine([{...board,...result}],Date.parse(at))[0]}
}
const cards=(blocks,time=at)=>prepare({blocks,tracker:[],decisions:[]},new Date(time))
const jobs=async(sources,receipts={})=>(await plan(sources,{records:[]},[],[],at,receipts)).jobs

test('NY receipt text used as an index reference resolves once at the issuer, with no assumed zone',async()=>{
 const ad=await read(b,page),secondary=await read(gc,copy)
 for(const pair of [[ad,secondary],[secondary,ad]]){
  const tasks=await jobs(pair.map(x=>x.source))
  assert.equal(tasks.length,1)
  assert.equal(tasks[0].feed,'nyscr')
  assert.equal(tasks[0].packetAccess,'login')
  assert.equal(tasks[0].mirror,secondary.block.rows[0][4])
  assert.ok(tasks[0].note.includes('2pm'))
  const list=cards(pair.map(x=>x.block),'2027-02-10T23:00:00.000Z')
  assert.equal(list.length,1)
  assert.equal(list[0].url,reporter)
  assert.equal(list[0].phase,'Due today')
  assert.equal(list[0].responseTime,'2pm (verify zone)')
 }
 const [task]=await jobs([ad.source])
 const changed=await read(b,page.replace('2pm','3pm'))
 const again=await jobs([changed.source,secondary.source],{[task.key]:'2027-01-04T00:00:00Z'})
 assert.equal(again.length,2)
 assert.ok(again.every(t=>t.key!==task.key))
 assert.equal(cards([changed.block,secondary.block]).length,2)
 assert.equal(cards([{...ad.block,stale:true},secondary.block]).length,2)
 assert.equal(cards([{...ad.block,initial:true},secondary.block]).length,2)
 assert.ok((await jobs([{...ad.source,status:'failed'},secondary.source])).some(t=>t.feed==='gc'))
})
test('NY unverified prose stays out of both registers and cannot hide the other lead',async()=>{
 const index=await read(gc,copy)
 for(const value of [warning+warning,'',warning.replace('February 10','February 11'),
  warning.replace('2pm','15pm'),warning.replace('2pm','2pm contact example@invalid.org')]){
  const ad=await read(b,page.replace(warning,value))
  assert.equal(ad.block.rows[0][8],'')
  assert.doesNotMatch(JSON.stringify(ad),/example@invalid/)
  assert.equal((await jobs([index.source,ad.source])).length,2)
 }
 assert.equal(reporterTime(note.replace('10','29'),'2027-02-29'),undefined)
})
test('NY shared wording is insufficient with ambiguous, removed or tracked rows',async()=>{
 const ad={...(await read(b,page)).source.items[0],row:1,fit:1}
 const secondary={...(await read(gc,copy)).source.items[0],row:2,fit:1}
 const match=(ads,index,tracked=()=>false)=>reporterCopies(ads,index,tracked).size
 assert.equal(match([ad],[secondary]),1)
 assert.equal(match([ad,{...ad,id:'2000002'}],[secondary]),0)
 assert.equal(match([ad],[secondary,{...secondary,href:secondary.href.replace('9876','8888')}]),0)
 assert.equal(match([ad],[secondary],i=>i===secondary),0)
 for(const patch of [{missingSince:at},{posted:'2026-12-22'},{held:true},{state:'PA'},{fit:0},{href:'https://example.org/'}]){
  assert.equal(match([{...ad,...patch}],[secondary]),0)
  assert.equal(match([ad],[{...secondary,...patch}]),0)
 }
})

test('a tracked NY search page leaves every other CR number and its exact issuer mirror independent',async()=>{
 const {block}=await read(b,page),secondary=await read(gc,copy)
 const other=['2000002','Other order','Another agency','2027-01-14',reporter,1,'','2026-12-19','','NY']
 const record={id:'ES-980',stage:'Research hold',name:'Other order',agency:'Another agency',code:'2000002',due:other[3],url:reporter,parked:true}
 for(const flipped of [false,true]){
  const rows=flipped?[other,...block.rows]:[...block.rows,other]
  const blocks=[{...block,rows},secondary.block]
  const show=p=>prepare({blocks:flipped?blocks.toReversed():blocks,tracker:[p],decisions:[]},new Date(at))
  const list=show(record)
  assert.equal(list.length,2)
  assert.equal(list.find(r=>r.project===record.id).id,other[0])
  const item=list.find(r=>!r.project)
  assert.equal(item.url,reporter)
  assert.equal(item.id,'2000001')
  assert.equal(item.responseTime,'2pm (verify zone)')
  for(const change of [{due:'2027-01-20'},{name:'Unrelated'}]){
   const revised=show({...record,...change,choice:'pass'})
   assert.equal(revised.length,3)
   const separate=revised.find(r=>!r.project&&r.id===other[0])
   assert.equal(separate.due,other[3])
   assert.equal(separate.phase,'Verify date')
   assert.equal(separate.status,'Import match')
   assert.equal(revised.find(r=>r.project).status,'Passed')
  }
 }
})
test('shared New Jersey county portal links do not transfer the first decision to sibling notices',()=>{
 for(const [key,url] of [['county34013','https://essexcountynjprocure.org/'],['county34031','https://www.passaicbids.com/']]){
  const tracker=[{id:'ES-981',code:'TEST-01',name:'Other order',agency:'Test County, NJ',stage:'Screened out',due:'2027-01-12',url}]
  const rows=['TEST-01','TEST-02','TEST-03'].map(id=>[id,'Other order','Test County, NJ',tracker[0].due,url,0,'','2026-12-12',''])
  const list=prepare({blocks:[{key,name:'Test County, NJ',state:'NJ',stale:true,initial:false,checked:at,rows}],tracker,decisions:[]},new Date(at))
  assert.equal(list.length,3)
  assert.deepEqual(list.filter(r=>r.project).map(r=>r.id),['TEST-01'])
  assert.ok(list.filter(r=>!r.project).every(r=>r.stale&&r.status==='Other trade'))
 }
})

test('an older tracked NY deadline cannot expose the exact index copy as a second open lead',async()=>{
 const ad=await read(b,page),secondary=await read(gc,copy)
 const original={id:'ES-989',name:title,agency:'Town of Example',code:'2000001',stage:'Research hold',
  due:'2027-01-14',url:reporter,parked:true,choice:'pass'}
 const show=(blocks,tracker=[original])=>prepare({blocks,tracker,decisions:[]},new Date(at))
 const blocks=[ad.block,secondary.block]
 const expected=show([ad.block])
 assert.equal(expected.length,2)
 assert.ok(expected.every(r=>r.phase==='Verify date'))
 assert.equal(expected.find(r=>r.project).status,'Passed')
 assert.equal(expected.find(r=>!r.project).due,'2027-02-10')
 for(const pair of [blocks,blocks.toReversed()])assert.deepEqual(show(pair),expected)
 const tasks=await jobs([ad.source,secondary.source])
 assert.equal(tasks.length,1)
 assert.equal(tasks[0].mirror,secondary.block.rows[0][4])
 const hasCopy=rows=>rows.some(r=>r.url===tasks[0].mirror&&!r.project)
 // Unknown, contested and separately tracked routes retain their evidence.
 for(const patch of [{name:'Other project'},{due:null},{url:'https://example.gov/'}])
  assert.ok(hasCopy(show(blocks,[{...original,...patch}])))
 for(const patch of [{initial:true},{stale:true},{historyGap:true},{omitted:1}]){
  for(const i of [0,1])assert.ok(hasCopy(show(blocks.with(i,{...blocks[i],...patch}))))
 }
 assert.ok(hasCopy(show(blocks,[original,{...original,id:'ES-990'}])))
 assert.ok(hasCopy(show([{...ad.block,rows:[...ad.block.rows,[...ad.block.rows[0]].with(1,'Other bid')]},secondary.block])))
 const extra={...original,id:'ES-991',code:note,url:tasks[0].mirror,due:'2027-02-10'}
 assert.ok(show(blocks,[original,extra]).some(r=>r.project===extra.id))
})
