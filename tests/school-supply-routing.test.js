import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {plan} from '../src/work.js'
import {classify} from '../src/markets.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'
import {supplyLead} from '../public/directory.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {stateReach} from '../scripts/state-reach.mjs'

const at='2026-12-31T16:00:00.000Z'
const board=key=>slots.find(b=>b.key===key)
const facilities='Facility Solutions - MRO, Janitorial & Foodservice Supplies and Services'
const nutrition='Non-Food Products For School Nutrition Program'
const code='EQ-12-34567-8901'
const bonfire=(name=facilities,close='2027-01-15 17:00:00',id='12345')=>JSON.stringify({success:1,payload:{projects:[
 {ProjectID:id,ProjectName:name,ReferenceID:code,ProjectVisibilityID:'1',DateClose:close}
]}})
const index=(title,place='Idaho',ref=code)=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/123456789.htm">'+
 title+' ('+ref+')</a><strong>'+place+'</strong>Posted:</span> 12/22/2026< Due:</span> 01/15/2027<'
async function read(key,body,now=at,prior){
 const b={...board(key),items:[]}
 let dir,calls=0
 const data=await refresh(b,prior,now,async(url,options)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(options.redirect,'manual')
  assert.equal(options.method||'GET','GET')
  assert.equal(new Headers(options.headers).has('if-none-match'),false)
  return new Response(body,{headers:{etag:'"base"'}})
 },rows=>dir=register(rows,null,now),[])
 assert.equal(calls,1)
 assert.equal(data.failure,undefined)
 return {page:{...b,...data},block:{...dir,key,state:b.state,name:b.name,platform:b.format==='gc'?'GovernmentContracts.us':'Bonfire',initial:false,stale:false}}
}
const queue=(pages,now=at,receipts={},records=[])=>plan(combine(pages.map(p=>p.page),Date.parse(now)),{records:[]},[],records,now,receipts)
test('mixed school supplies require a complete product title, never standalone services',()=>{
 for(const label of [facilities,facilities+' ('+code+')',nutrition,nutrition+' (EX-IFB-SN-2027-04)']){
  assert.ok(classify(label).length,label)
  assert.equal(supplyLead({status:'Other trade',label}),true)
  assert.equal(supplyLead({status:'Passed',label}),false)
  for(const wrong of ['Cancelled '+label,label+' Consulting',label+' Disposal',label+' (Rental)'])
   assert.deepEqual(classify(wrong),[],wrong)
 }
 for(const other of [nutrition.slice(4),'Non-Food Products',facilities.replace('Supplies and ',''),'School Nutrition Program Services','Janitorial & Foodservice Services'])
  assert.deepEqual(classify(other),[])
})
test('West Ada and its two identical secondary results yield one issuer screen and independent reference holds',async()=>{
 const issuer=await read('bfwestada',bonfire())
 const searches=await Promise.all(['gc10','gc26'].map(key=>read(key,index(facilities))))
 assert.equal(issuer.block.rows[0][5],1)
 const pages=[issuer,...searches]
 for(const order of [pages,pages.toReversed()]){
  const work=await queue(order)
  assert.deepEqual(work.jobs.map(j=>[j.feed,j.type,j.id]),[['bfwestada','screen',code]])
  const [job]=work.jobs
  assert.match(job.note,/separate/i)
  const cards=prepare({blocks:order.map(x=>x.block),tracker:[],decisions:[]},new Date(at))
  assert.deepEqual(cards.map(c=>c.url),[job.href])
  const receipts={[job.key]:'2027-01-02T00:00:00Z'}
  assert.equal((await queue(order,at,receipts)).total,0)
  const moved=await read('bfwestada',bonfire(facilities,'2027-01-15 18:00:00'))
  assert.equal((await queue([moved,...searches],at,receipts)).total,1)
  const record={id:'ES-999',stage:'Research hold',agency:'Example',links:[],code:code+' Add. 1',url:job.href,due:job.due+'T12:00'}
  const jobs=(await queue(order,at,{},[record])).jobs
  assert.equal(jobs.filter(j=>j.type==='screen'&&!j.project).length,1)
  assert.equal(jobs.find(j=>j.project===record.id).statusChecks[0].reason,'verify issuer reference')
 }
 assert.equal((await queue(searches)).total,1)
 assert.equal((await queue([issuer,await read('gc10',index(facilities,'Texas'))])).total,2)
})
test('school nutrition index leads stay secondary and old validators cannot skip the new filter',async()=>{
 for(const key of ['bfwestada','gc10','gc26','gc299']){
  const primary=key==='bfwestada'
  const title=key==='gc299'?nutrition:facilities
  const body=primary?bonfire():key==='gc299'?index(title,'Tennessee','EX-IFB-SN-2027-04'):index(title)
  const prior={items:[],read:0,etag:'"base"',checked:at,attempted:at,downloaded:at}
  const later='2026-12-31T18:00:00.000Z'
  const p=await read(key,body,later,prior)
  const [j]=(await queue([p],later)).jobs
  assert.ok(j,key)
  assert.equal(j.feed,primary?key:'gc')
  if(!primary)assert.match(j.note,/Index lead only/)
  const cached=await refresh(board(key),p.page,'2026-12-31T19:00:00.000Z',async(url,options)=>{
   assert.equal(new Headers(options.headers).get('if-none-match'),'"base"')
   return new Response(null,{status:304})
  },undefined,[])
  assert.equal(cached.unchanged,true)
  assert.deepEqual(cached.items,p.page.items)
 }
})
test('Bonfire local closing day survives Eastern midnight, without extending a closed screen',async()=>{
 for(const [key,date,hour] of [['bfutah','2027-01-16',6],['bfutah','2027-06-16',5],['bfwestada','2027-01-16',6],['bfmetra','2027-01-16',5],['bflawa','2027-01-16',7]]){
  const stamp='0'+hour+':30:00'
  const before=date+'T0'+hour+':29:00.000Z',end=date+'T'+stamp+'.000Z'
  const p=await read(key,bonfire('Custom Tote Bags',date+' '+stamp),before)
  for(const [now,n] of [[before,1],[end,0]]){
   const work=await queue([p],now)
   assert.equal(work.jobs.length,n,key+' '+now)
   const dir={blocks:[p.block],tracker:[],decisions:[],version:work.version}
   const cards=prepare(dir,new Date(now))
   assert.equal(cards[0].phase,n?'Due today':'Expired')
   const report=jurisdictionReport(combine([p.page],Date.parse(now)))
   const reach=stateReach(report,dir,work,now)
   assert.equal(reach.totals.fit,key==='bfutah'?n:0)
   assert.equal(reach.screening.totals.screen,key==='bfutah'?n:0)
  }
 }
})
test('paper towel descriptions screen once across two searches and exclude dispensers',async()=>{
 const center='Boardwalk BWK6400 6400 Center-Pull Hand Towels'
 const shop='TOWEL - PAPER BLUE, WINDSHIELD #540, 12 PK/CS'
 for(const label of [center,center+' (QQ 123456)',shop,shop+' (RQ123456)','Center pull hand towels']){
  assert.deepEqual(classify(label),['Bulk supplies','Cleaning supplies'])
  for(const wrong of [label+' Dispenser',label+' Installation','Sale of '+label,label+' (UNKNOWN)'])
   assert.deepEqual(classify(wrong),[])
 }
 const va=index(center,'Virginia','QQ 123456'),ca=index(shop,'California','RQ123456')
 const pages=[await read('gc23',va+ca),await read('gc249',ca)]
 const a=await queue(pages),b=await queue(pages.toReversed())
 assert.deepEqual(a.jobs.map(j=>[j.id,j.feed,j.type]).sort(),[['QQ 123456','gc','screen'],['RQ123456','gc','screen']])
 assert.deepEqual(a.jobs.map(j=>j.key).sort(),b.jobs.map(j=>j.key).sort())
 assert.equal((await queue(pages,at,{[a.jobs[0].key]:'2027-01-01T00:00:00Z'})).total,1)
})
test('elapsed Bonfire display clocks cannot clear a tracked hold or dismiss a status alert',async()=>{
 const now='2027-01-15T19:00:00.000Z'
 const p=await read('bfwestada',bonfire(),now)
 const record={id:'ES-998',stage:'Preparing',code:'OTHER',url:p.block.rows[0][4],links:[],due:'2027-01-16T14:00'}
 const work=await queue([p],now,{},[record])
 assert.deepEqual(work.jobs.map(j=>[j.type,j.project]),[['check source',record.id]])
 const notice=await read('bfwestada',bonfire('Cancelled Tote Bags'),now)
 assert.deepEqual((await queue([notice],now)).jobs.map(j=>j.type),['verify date'])
 const unknown={...p,page:{...p.page,items:p.page.items.map(i=>({...i,close:'unconfirmed'}))}}
 assert.equal((await queue([unknown],now)).total,1)
})
test('Utah and Ohio retain independent screening receipts but only corroborated clocks reach current screens',async()=>{
 const body=bonfire('Custom Tote Bags')
 const ut=await read('bfutah',body),oh=await read('bfosconline',body)
 const now='2026-12-31T18:00:00.000Z'
 const [first]=(await queue([ut])).jobs
 assert.match(first.note,/10:00 AM.*verify.*time zone/i)
 const changed=await read('bfutah',bonfire('Custom Tote Bags','2027-01-15 18:00:00'),now,{...ut.page,etag:undefined})
 const receipt={[first.key]:'2027-01-03T00:00:00Z'}
 const [moved]=(await queue([changed],now,receipt)).jobs
 assert.match(moved.note,/11:00 AM/)
 assert.notEqual(first.key,moved.key)
 const held={page:{...ut.page,failure:'host cooldown',retryAt:'2027-01-01T02:00:00.000Z'}}
 for(const rows of [[held,oh],[oh,held]]){
  const {jobs}=await queue(rows,now)
  assert.equal(jobs.length,2)
  const stale=jobs.find(j=>j.feed==='bfutah')
  assert.equal(stale.key,first.key)
  assert.match(stale.note,/not current.*issuer/i)
  assert.doesNotMatch(stale.note,/10:00/)
  assert.match(jobs.find(j=>j.feed==='bfosconline').note,/12:00 PM/)
  assert.deepEqual((await queue(rows,now,receipt)).jobs.map(j=>j.feed),['bfosconline'])
 }
 const restored=await read('bfutah',body,now,{...ut.page,etag:undefined})
 const [back]=(await queue([restored],now)).jobs
 assert.equal(back.key,first.key)
 assert.match(back.note,/10:00 AM/)
 assert.equal((await queue([restored],now,receipt)).total,0)
})
test('a Bonfire clock cannot cross tenants, health gaps, malformed revisions or unverified date changes',async()=>{
 const p=await read('bfutah',bonfire())
 const [source]=combine([p.page],Date.parse(at)),[item]=source.items
 const note=async(s,i)=>(await plan([{...s,items:[i]}],{records:[]},[],[],at,{})).jobs[0]?.note
 for(const patch of [{stale:true},{condition:'initial'},{manualHold:true},{failures:1},{retryAt:at},
  {host:'other.bonfirehub.com'},{lastSuccess:null},{lastAttempt:'2026-12-31T15:10:00.000Z'}]){
  const n=await note({...source,health:{...source.health,...patch}},item)
  assert.match(n,/not current/i)
  assert.match(n,/separately/)
  assert.doesNotMatch(n,/10:00/)
 }
 for(const patch of [{url:'https://osconline.bonfirehub.com/portal'},{name:'Other'},{refreshed:0},{originVerified:false}])
  assert.match(await note({...source,...patch},item),/not current/i)
 for(const patch of [{close:'3:00 AM'},{due:'2027-01-16'},{buyer:'Other'},{rev:'2027-02-30 17:00:00'},
  {href:'https://osconline.bonfirehub.com/opportunities/12345'},{href:item.href+'?hint=1'}]){
  const n=await note(source,{...item,...patch})
  assert.doesNotMatch(n||'',/10:00 AM|3:00 AM/)
 }
})
