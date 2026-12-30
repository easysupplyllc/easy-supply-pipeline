import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {recordFor} from '../src/review.js'

const b=slots.find(x=>x.key==='iwwashcomd')
const path='SourcingEvents.aspx?e=example~1'
const root='<title>Washington County, MD - Login</title><a href="'+path+'" aria-label="Current Bids">'
const technical=['12','PUR-1234 Addendum 1','Plastic bags (TECHNICAL ONLY)']
const pricing=['45','PUR-1234','Plastic bags (PRICING ONLY)']
const grid=parts=>'<title>Washington County, MD</title><form method="post" action="./'+path+'" id="aspnetForm" enctype="multipart/form-data">'+
 '<span id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'+
 '<div class="rgWrap rgInfoPart">&nbsp;<strong>'+parts.length+'</strong> items in <strong>1</strong> pages</div>'+
 parts.map(([,code,title],n)=>'<tr id="ctl00_mainContent_rgBidList_ctl00__'+n+'">'+
 ['',code,title,'RFP','Purchasing','12/18/2026','1/5/2027 02:00:00 PM (ET)']
 .map(v=>'<td width="25%">'+v+'</td>').join('')+'</tr>').join('')+
 '"_clientKeyValues":'+JSON.stringify(Object.fromEntries(parts.map(([BidID],i)=>[i,{BidID}])))+',"_controlToFocus":"","_currentPageIndex":0,</form>'
const at='2026-12-26T06:47:55.000Z'
const run=(html,prior=b,landing=root,time=at)=>refresh(b,prior,time,async(url,opt)=>{
 assert.equal(opt.redirect,'manual')
 assert.ok([b.url,new URL(path,b.url).href].includes(url))
 return new Response(url===b.url?landing:html)
})
test('Washington MD official public referral verifies two requests and preserves component identity',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('24043'),[b.key])
 for(const patch of [{fips:'24045'},{state:'WA'},{name:'Other'},{limited:false},{referral:b.url},{url:b.referral}])
  assert.equal(countyCode({...b,...patch}),undefined)
 const seed=boardSeed[b.key]
 assert.equal(seed.rows.length,8)
 assert.equal(new Set(seed.rows.map(r=>r[4])).size,8)
 assert.equal(new Set(seed.rows.map(r=>r[0])).size,2)
 assert.equal(combine([b],Date.parse(at))[0].originVerified,false)
 const first=await run(grid([technical,pricing]))
 assert.equal(first.confirmedUrl,b.url)
 assert.doesNotMatch(JSON.stringify(first),/example~1/)
 assert.equal(first.items.length,2)
 const [a,p]=first.items
 assert.equal(a.id,p.id)
 assert.notEqual(a.href,p.href)
 const tracked={id:'ES-900',code:a.id,agency:b.name,links:[{url:a.href}]}
 assert.equal(recordFor(a,[tracked]),tracked)
 assert.equal(recordFor(p,[tracked]),undefined)
 const work=(data,receipts={})=>plan(combine([{...b,...data}],Date.parse(at)),{records:[]},[],[],at,receipts)
 const initial=await work(first)
 assert.equal(initial.total,2)
 assert.ok(initial.jobs.every(j=>j.note.includes('components')))
 const receipt={[initial.jobs[0].key]:'2026-12-27T12:00:00Z'}
 const reordered=await run(grid([pricing,technical]),first)
 assert.equal((await work(reordered,receipt)).total,1)
 const revised=await run(grid([pricing,technical]).replace('Addendum 1','Addendum 2'),first,root,'2026-12-26T14:47:55.000Z')
 assert.equal((await work(revised,receipt)).total,2)
 assert.equal(revised.changes[0].revised.length,2)
})
test('Washington MD holds orphaned, conflicting or unverified components and rejects navigation changes',async()=>{
 const good=grid([technical,pricing]),prior=await run(good)
 for(const html of [grid([pricing]),grid([technical]),grid([technical,pricing,pricing]),
  good.replace('Plastic bags','Paper towels'),good.replace('TECHNICAL','PRICING'),
  good.replace('Purchasing','Other'),good.replace('ET','CT'),good.replace('1/5/2027','1/6/2027'),
  good.replace('12/18','12/17'),good.replace('Current Bid','Awarded Bid'),good.replace(path,path+'x'),
  good.replace('1</strong> pages','2</strong> pages'),good.replace('Addendum 1','Addendum X')]){
  const next=await run(html,prior)
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,prior.items)
 }
 for(const landing of [root+root,root.replace('Washington','Another')])
  assert.equal((await run(good,prior,landing)).failure,'layout')
 const single=await run(grid([['20','PUR-1241','Paper towels']]),prior)
 assert.equal(single.read,1)
 assert.equal(single.missing.items.length,2)
 assert.equal((await run(good,single)).missing.items.length,1)
})

test('Washington MD cannot silently skip an extra component without a width marker',async()=>{
 const good=grid([technical,pricing]),prior=await run(good)
 const extra='<tr id="ctl00_mainContent_rgBidList_ctl00__2"><td>private</td></tr>'
 const failed=await run(good.replace('</form>',extra+'</form>'),prior)
 assert.equal(failed.failure,'layout')
 assert.deepEqual(failed.items,prior.items)
})

test('Washington MD attributes only the failing second response and clears the category on recovery',async()=>{
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const good=grid([technical,pricing]),saved=await run(good)
 const tick='2026-12-26T14:47:00.000Z',when='2026-12-26T14:47:56.000Z'
 const report=(x,details=true)=>combine([{...b,...x}],Date.parse(x.attempted),details)[0]
 const before=report(saved)
 assert.equal(report(await run(good,saved,root+root,when)).washCheck,undefined)
 for(const [reason,html] of [
  ['form target',good.replace(path,path+'x')],
  ['pagination',good.replace('1</strong> pages','2</strong> pages')],
  ['heading',good.replace('Current Bid','Closed Bid')],
  ['row count',good.replace('__1','_other')],
  ['detail keys',good.replace('"45"','"12"')],
  ['reference',good.replace('Addendum 1','Addendum private')],
  ['office or date',good.replace('ET','CT')],
  ['title',good.replace('Plastic','withdrawn')],
  ['component posting day',good.replace('12/18','12/17')],
  ['component close day',good.replace('1/5/2027','1/6/2027')],
  ['component close time',good.replace('02:00:00','02:00:01')],
  ['component close time',good.replace('PM','AM')],
  ['component method',good.replaceAll('RFP','IFB')],
  ['component topic',good.replace('Plastic','Paper')],
  ['component marker',good.replace('TECHNICAL','technical')],
  ['duplicate component',grid([technical,pricing,['46',pricing[1],pricing[2]]])],
  ['component count',grid([pricing])],
  ['component count',good.replace('(TECHNICAL ONLY)','- Lot B (PRICING ONLY)')]
 ]){
  let calls=0,writes=0
  const get=(old,body,time)=>refresh(b,old,time,async url=>{
   calls++
   return new Response(url===b.url?root:body,{headers:{'content-type':'text/html'}})
  },()=>writes++)
  const failed=await get(saved,html,when),row=report(failed)
  assert.deepEqual([failed.failure,failed.checked,calls,writes],['layout',at,2,0],reason)
  assert.deepEqual(failed.items,saved.items)
  assert.equal(row.washCheck,reason)
  assert.equal(row.ionCheck,undefined)
  assert.equal(report(failed,false).washCheck,undefined)
  assert.equal(report({...failed,washCheck:'private'}).washCheck,'unclassified')
  const audit=patch=>auditTick(tick,[before],[{...row,...patch}])
  assert.equal(audit({}).failed[0].washCheck,reason)
  assert.doesNotMatch(JSON.stringify([{...row,items:undefined,changes:undefined,missing:undefined},audit({})]),/example~|private|withdrawn|Plastic bags|PUR-/)
  const f=row.failuresByPage[0]
  for(const patch of [{washCheck:'private'},{ionCheck:'reference'},{washCheck:'reference digits'},
   {failuresByPage:[{...f,lastAttempt:at}]},{failuresByPage:[{...f,diagnostic:{...f.diagnostic,page:1}}]}])
   assert.throws(()=>audit(patch),/Unpaired/)
  const back=await get(failed,good,'2026-12-26T22:47:57.000Z')
  assert.deepEqual([back.read,report(back).washCheck,calls,writes],[2,undefined,4,1])
 }
})

test('Washington components allow only equivalent padding while preserving literal closing evidence',async()=>{
 const rows=[technical,pricing,['46',pricing[1],'Plastic bags - alternate - PRICING ONLY']]
 const good=grid(rows).replaceAll('12/18/2026','12/8/2026')
 const prior=await run(good)
 assert.equal(prior.items.length,3)
 for(const [from,to] of [['12/8/2026','12/08/2026'],['1/5/2027','01/05/2027'],
  ['1/5/2027 02:00:00','01/5/2027 2:00:00']]){
  const next=await run(good.replace(from,to),prior,root,'2026-12-26T14:47:55.000Z')
  assert.equal(next.failure,undefined)
  assert.deepEqual(next.items.map(i=>[i.href,i.due,i.posted]),prior.items.map(i=>[i.href,i.due,i.posted]))
  assert.ok(next.items[0].rev.includes(from.startsWith('12/')?'1/5/2027':to))
  assert.equal(next.items[1].rev,prior.items[1].rev)
 }
 const conflict=await run(good.replace('02:00:00','2:00:01'),prior,root,'2026-12-26T14:47:55.000Z')
 assert.equal(conflict.washCheck,'component close time')
 for(const [from,to] of [['12/8/2026','12/8/26'],['1/5/2027','2/29/2027'],['02:00:00','2:00:60'],
  ['12/8/2026','Updated 12/8/2026'],['02:00:00','002:00:00'],['PM (ET)','PM (CT)']]){
  const bad=await run(good.replaceAll(from,to),prior,root,'2026-12-26T14:47:55.000Z')
  assert.equal(bad.failure,'layout',to)
  assert.deepEqual(bad.items,prior.items)
 }
 const {paused}=await import('../src/feed-health.js')
 assert.ok(paused(conflict,Date.parse('2026-12-26T14:48:55.000Z')))
 assert.equal(paused(conflict,Date.parse('2026-12-26T22:47:55.000Z')),false)
 assert.deepEqual(conflict.items,prior.items)
 const restored=await run(good.replace('1/5/2027','01/05/2027'),conflict,root,'2026-12-26T22:47:55.000Z')
 assert.equal(restored.failure,undefined)
 assert.equal(restored.washCheck,undefined)
})

test('Washington split components survive the 50-change cap, reordering, loss and independent return',async()=>{
 const batch=n=>Array.from({length:51},(_,j)=>[String(100+j),'PUR-'+(3000+j)+' Addendum '+(n+1),'Paper towels'])
 const stamp=n=>new Date(Date.parse(at)+n*8*3600000).toISOString()
 let prior=b
 const seen={}
 const pair=[technical,pricing]
 for(let n=0;n<9;n++){
  const parts=n===6||n===7?[]:pair
  const rows=[...batch(n),...parts]
  if(n%2)rows.reverse()
  const data=await run(grid(rows),prior,root,stamp(n))
  assert.equal(data.checked,stamp(n))
  assert.ok(Buffer.byteLength(JSON.stringify(data))<=115000)
  if(n===0)assert.equal(data.changes[0].added.length,50)
  const sources=combine([{...b,...structuredClone(data)}],Date.parse(stamp(n)))
  const jobs=async receipts=>(await plan(sources,{records:[]},[],[],stamp(n),receipts)).jobs
  const all=await jobs({})
  const fresh=await jobs(seen)
  const split=fresh.filter(j=>j.id==='PUR-1234')
  assert.equal(split.length,[0,6,8].includes(n)?2:0,'at '+n)
  assert.equal(fresh.length-split.length,51)
  if(n===6)assert.ok(split.every(j=>j.type==='missing'))
  for(const j of all)seen[j.key]='2027-01-04T00:00:00Z'
  prior=data
 }
})

test('Washington keeps a linked correction past the 50th revision in the same review window as the first',async()=>{
 const list=n=>Array.from({length:52},(_,i)=>[String(101+i),'PUR-'+(3000+i)+' Addendum '+n,'Paper towels'])
 const initial=await run(grid(list(1)))
 const instant='2026-12-26T14:47:55.000Z'
 const data=await run(grid(list(2)),initial,root,instant)
 assert.equal(data.changes[0].revised.length,50)
 const tracked=[0,51].map(i=>({id:'ES-'+(900+i),revision:'r1',stage:'Preparing',agency:b.name,
  code:list(1)[i][1].split(' ')[0],due:'2027-01-05T14:00',links:[{url:initial.items[i].href}]}))
 const work=async source=>(await plan(combine([{...b,...source}],Date.parse(source.checked)),{records:[]},[],tracked,source.checked)).jobs
 assert.deepEqual((await work(data)).filter(j=>j.type==='recheck').map(j=>j.id),tracked.map(p=>p.code))
 let prior=data
 for(let i=0;i<4;i++){
  const rows=list(2)
  rows[1][1]='PUR-3001 Addendum '+(3+i)
  prior=await run(grid(rows),prior,root,new Date(Date.parse(instant)+(i+1)*8*3600000).toISOString())
 }
 assert.equal((await work(prior)).filter(j=>j.type==='recheck').length,0)
})
