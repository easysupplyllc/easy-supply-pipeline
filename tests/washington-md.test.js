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

test('legacy split receipts follow each detail across a lost component and two replacements',async()=>{
 const stamp=n=>new Date(Date.parse(at)+n*8*3600000).toISOString()
 const alternate=['46',pricing[1],'Plastic bags - alternate - PRICING ONLY']
 const original=[technical,pricing,alternate]
 let data=await run(grid(original))
 delete data.missing.buyerTimes
 const queue=async receipts=>(await plan(combine([{...b,...data}],Date.parse(data.checked)),
  {records:[]},[],[],data.checked,receipts)).jobs
 const seen={}
 const step=async(n,rows,expected)=>{
  if(n)data=await run(grid(rows),data,root,stamp(n))
  assert.equal(data.failure,undefined)
  const changes=await queue(seen)
  assert.deepEqual(changes.map(j=>[j.type,new URL(j.href).searchParams.get('bidID')]).sort(),expected.sort())
  for(const j of await queue({}))seen[j.key]='2027-01-04T00:00:00Z'
 }
 const screen=id=>['screen',id],lost=id=>['missing',id]
 await step(0,original,['12','45','46'].map(screen))
 await step(1,original.toReversed(),[])
 await step(2,[technical,pricing],[screen('12'),screen('45'),lost('46')])
 const replacement=[technical.with(0,'88'),pricing.with(0,'89')]
 await step(3,replacement,[screen('88'),screen('89'),lost('12'),lost('45')])
 await step(4,replacement.toReversed(),[])
 await step(5,original,[...['12','45','46'].map(screen),lost('88'),lost('89')])
})

test('reassigned Washington details cannot carry an earlier pass or release a held project during an outage',async()=>{
 const {prepare}=await import('../public/trades.js')
 const {register}=await import('../src/register.js')
 const {washingtonChecks}=await import('../public/markets.js')
 const day=n=>new Date(Date.parse(at)+n*8*3600000).toISOString()
 const rows=[technical,pricing]
 const first=await run(grid(rows))
 const [a,p]=first.items
 const project={id:'ES-900',revision:'r1',stage:'Preparing',agency:b.name,code:a.id,due:'2027-01-05T14:00',
  url:a.href,links:[{url:a.href},{url:p.href}]}
 const decision={id:project.id,revision:'r1',sequence:2,choice:'produce'}
 const replacement=rows.map(r=>r.with(1,r[1].replace('1234','5678')))
 const reassigned=await run(grid(replacement),first,root,day(1))
 const failed=await run(grid([technical]),reassigned,root,day(2))
 const repeated=await run(grid([pricing]),failed,root,day(3))
 const restored=await run(grid(rows),repeated,root,day(5))
 assert.equal(recordFor(a,[project]),project)
 const directory=register(reassigned.items,register(first.items,null,day(0)),day(1))
 for(const data of [reassigned,failed,repeated]){
  const instant=data.attempted
  const sources=combine([{...b,...data}],Date.parse(instant))
  assert.equal(sources[0].originVerified,!data.failure)
  for(const i of data.items)assert.equal(recordFor(i,[project]),undefined)
  for(const choice of ['produce','pass']){
   const work=await plan(sources,{records:[]},[{...decision,choice}],[project],instant)
   assert.equal(work.jobs.filter(j=>j.id==='PUR-5678'&&!j.project).length,2)
   const held=work.jobs.filter(j=>j.project===project.id&&j.type==='check source')
   assert.equal(held.length,choice==='pass'?0:1)
   assert.ok(!work.jobs.some(j=>j.type==='prepare'))
   if(held.length){
    const alerts=held[0].statusChecks.filter(x=>x.reason==='verify issuer reference')
    assert.deepEqual(alerts.map(x=>x.href).sort(),[a.href,p.href].sort())
    assert.ok(alerts.every(x=>!!x.retained===!!data.failure))
    const html=washingtonChecks(held[0])
    assert.match(html,/Verify Washington County components \(2\)/)
    assert.equal(html.split('href=').length,3)
    assert.match(html,/Confirm the solicitation number/)
    assert.equal(html.includes('Last saved copy'),!!data.failure)
    for(const patch of [{feed:'other'},{href:a.href+'#other'},{href:a.href.replace('washco-md','test')}]){
     assert.equal(washingtonChecks({...held[0],statusChecks:[{...alerts[0],...patch}]}),'')
    }
   }
   const cards=prepare({tracker:[{...project,choice}],blocks:[{...b,...directory,stale:!!data.failure}]},new Date(instant))
   const original=cards.find(c=>c.project===project.id)
   assert.equal(original.status,choice==='pass'?'Passed':'Tracked')
   if(choice==='produce')assert.equal(original.phase,'Verify date')
   assert.equal(cards.filter(c=>c.id==='PUR-5678'&&!c.project&&c.status==='Import match').length,2)
  }
 }
 const source=combine([{...b,...restored}],Date.parse(day(5)))
 assert.ok((await plan(source,{records:[]},[decision],[project],day(5))).jobs.some(j=>j.type==='prepare'))
 assert.equal(decision.choice,'produce')
})

test('only observed Washington components enter the directory and one reassigned sibling keeps the primary under review',async()=>{
 const {directoryProject}=await import('../src/directory.js')
 const {prepare}=await import('../public/trades.js')
 const {register}=await import('../src/register.js')
 const first=await run(grid([technical,pricing]))
 const [main,part]=first.items
 const unseen=part.href.replace('=45','=777')
 const routes=[main.href,part.href,part.href,unseen,'https://example.org/private']
 const project={id:'ES-901',name:'Plastic bags',revision:'r1',stage:'Preparing',agency:b.name,
  code:main.id,due:'2027-01-05T14:00',links:routes.map(url=>({name:'Private attachment',url}))}
 const known=new Set([main.href,part.href,routes.at(-1)])
 const projected=directoryProject(project,{choice:'produce'},new Set(),new Set(),known)
 assert.deepEqual(projected.components,[part.href])
 assert.doesNotMatch(JSON.stringify(projected),/777|example.org|Private/)
 assert.equal(directoryProject(project,null,new Set(),new Set(),new Set()).components,undefined)
 const show=(items,tracker=[projected])=>{
  const block={...b,...register(items,null,at),initial:false,stale:false}
  const cards=rows=>prepare({tracker,blocks:[{...block,rows}]},new Date(at))
  const result=cards(block.rows)
  assert.deepEqual(cards(block.rows.toReversed()).sort((a,b)=>a.url.localeCompare(b.url)),
   result.toSorted((a,b)=>a.url.localeCompare(b.url)))
  return result
 }
 const exact=show(first.items)
 assert.equal(exact.length,1)
 assert.equal(exact[0].url,main.href)
 assert.equal(exact[0].phase,'Open')
 const changed={...part,id:'PUR-5678'}
 const split=show([main,changed])
 assert.equal(split.length,2)
 assert.equal(split.find(r=>r.project).phase,'Verify date')
 assert.equal(split.find(r=>!r.project).url,part.href)
 const duplicate={...project,id:'ES-902'}
 assert.equal(recordFor(part,[project,duplicate]),undefined)
 const sources=combine([{...b,...first}],Date.parse(at))
 const q=await plan(sources,{records:[]},[],[project,duplicate],at)
 assert.equal(q.jobs.filter(j=>j.type==='check source'&&j.statusChecks.every(r=>r.reason==='verify tracker match')).length,2)
 const unsigned=await run(grid([pricing]),{...first,confirmedUrl:undefined},root,'2026-12-26T14:47:55.000Z')
 assert.equal(unsigned.savedGridAt,undefined)
 assert.ok(!JSON.stringify(sources).includes('savedGridAt'))
})

test('Washington off-filter components hold their exact links across expiration, outage and return',async()=>{
 const {prepare}=await import('../public/trades.js')
 const {register}=await import('../src/register.js')
 const {washingtonChecks}=await import('../public/markets.js')
 const first=await run(grid([technical,pricing]))
 const [main,part]=first.items
 const project={id:'ES-902',revision:'r2',stage:'Preparing',agency:b.name,code:main.id,due:'2027-01-26T14:00',
  url:main.href,links:[{url:part.href}]}
 const decision={id:project.id,revision:'r2',sequence:3,choice:'produce'}
 const fetchGrid=async(rows,prior,time,records=[project])=>{
  let raw
  const data=await refresh(b,prior,time,async url=>new Response(url===b.url?root:grid(rows).replaceAll('1/5/2027','1/26/2027')),items=>raw=items,records)
  return {data,raw}
 }
 const work=(data,choice='produce')=>plan(combine([{...b,...data}],Date.parse(data.attempted)),
  {records:[]},[{...decision,choice}],[project],data.attempted)
 const general=['12','PUR-1234','Plastic bags']
 const other=['99','PUR-8888','Bridge design']
 const cut='2027-01-06T06:47:55.000Z'
 for(const code of ['PUR-5678','PUR-1234']){
  const same=code===project.code
  const off=['45',code,same?'Bridge design':'Road grading']
  const rows=same?[off,other]:[general,off,other]
  const {data,raw}=await fetchGrid(rows,first,cut)
  assert.equal(data.failure,undefined)
  assert.equal(data.items.length,same?0:1)
  assert.ok(!data.missing.items.length)
  assert.equal(data.read,rows.length)
  const untracked=await fetchGrid(rows,first,cut,[])
  const linkedLate=(await work(untracked.data)).jobs.find(j=>j.project===project.id)
  assert.equal(linkedLate.type,'check source')
  assert.ok(linkedLate.statusChecks.some(r=>r.href===part.href&&
   r.reason===(same?'verify listing scope':'verify issuer reference')))
  assert.doesNotMatch(JSON.stringify(data.missing),/Bridge design|Road grading|ES-902/)
  const lost=await fetchGrid([pricing],data,'2027-01-06T14:47:55.000Z')
  assert.equal(lost.data.failure,'layout')
  for(const capture of [data,lost.data]){
   const q=await work(capture)
   const hold=q.jobs.find(j=>j.project===project.id)
   assert.equal(hold.type,'check source')
   const warning=hold.statusChecks.find(r=>r.href===part.href&&!r.missingSince)
   assert.equal(warning.reason,same?'verify listing scope':'verify issuer reference')
   assert.equal(!!warning.retained,!!capture.failure)
   assert.ok(!q.jobs.some(j=>j.type==='prepare'||j.href===part.href))
   assert.doesNotMatch(JSON.stringify(q),/Road grading|Bridge design|PUR-8888/)
   assert.match(washingtonChecks(hold),same?/outside the product filter/:/Confirm the solicitation number/)
   assert.ok(!(await work(capture,'pass')).jobs.some(j=>j.project===project.id))
   const block={...b,...register(raw,null,cut),initial:false,stale:!!capture.failure}
   const cards=prepare({tracker:[{...project,choice:'produce'}],blocks:[block]},new Date(capture.attempted))
   assert.equal(cards.find(r=>r.project===project.id).phase,'Verify date')
   assert.ok(!cards.some(r=>r.url===part.href&&r.status==='Import match'))
   const elapsed={...block,rows:block.rows.map(row=>row.with(3,'2027-01-05'))}
   const history=prepare({tracker:[{...project,choice:'produce'}],blocks:[elapsed]},new Date(capture.attempted))
   assert.equal(history.find(r=>r.project===project.id).phase,'Verify date')
   assert.ok(history.filter(r=>!r.project).every(r=>r.phase==='Expired'))
  }
  const removed=await fetchGrid([other],lost.data,'2027-01-06T22:47:55.000Z')
  const hold=(await work(removed.data)).jobs.find(j=>j.project===project.id)
  assert.equal(hold.type,'check source')
  assert.ok(hold.statusChecks.some(r=>r.href===part.href&&r.missingSince))
  const restored=await fetchGrid([pricing,technical],removed.data,'2027-01-07T06:47:55.000Z')
  assert.ok((await work(restored.data)).jobs.some(j=>j.type==='prepare'))
 }
})

test('a Washington reference returning on swapped component links still requires issuer review',async()=>{
 const {prepare}=await import('../public/trades.js')
 const {register}=await import('../src/register.js')
 const {washingtonChecks}=await import('../public/markets.js')
 const roles=[technical,pricing],first=await run(grid(roles))
 const project={id:'ES-903',name:'Plastic bags',revision:'r1',stage:'Preparing',agency:b.name,
  code:'PUR-1234',due:'2027-01-05T14:00',links:first.items.map(i=>({url:i.href}))}
 const time=n=>new Date(Date.parse(at)+n*8*3600000).toISOString()
 const capture=(parts,prior,n,owners=[project])=>refresh(b,prior,time(n),
  async url=>new Response(url===b.url?root:grid(parts)),undefined,owners)
 const work=(data,choice='produce')=>plan(combine([{...b,...data}],Date.parse(data.attempted)),
  {records:[]},[{id:project.id,revision:'r1',choice,sequence:1}],[project],data.attempted)
 const swapped=[pricing.with(0,'12'),technical.with(0,'45')]
 const other=roles.map(r=>r.with(1,'PUR-5678'))
 const lost=[['72','PUR-6666','Bridge design']]
 const off=roles.map(r=>r.with(2,r[2].replace('Plastic bags','Bridge design')))
 const phase=data=>{
  const block={...b,...register(data.items,null,data.checked),roleChanges:data.missing.roleChanges,
   initial:false,stale:!!data.failure}
  const cards=prepare({tracker:[{...project,choice:'produce',url:project.links[0].url}],blocks:[block]},new Date(data.attempted))
  return cards.find(r=>r.project===project.id).phase
 }
 for(const middle of [other,lost,off]){
  const gone=await capture(middle,first,1)
  const failed=await capture([pricing],gone,2)
  assert.equal(failed.failure,'layout')
  const back=await capture(swapped,failed,3)
  const repeated=await capture(swapped.toReversed(),back,4)
  const interrupted=await capture([technical],repeated,5)
  for(const data of [back,repeated,interrupted]){
   const q=await work(data)
   const hold=q.jobs.find(j=>j.project===project.id&&j.type==='check source')
   assert.ok(hold,'component swap released preparation')
   assert.ok(!q.jobs.some(j=>j.type==='prepare'))
   assert.deepEqual(hold.statusChecks.map(r=>r.href),project.links.map(l=>l.url))
   assert.ok(hold.statusChecks.every(r=>r.reason==='verify component role'&&!!r.retained===!!data.failure))
   assert.match(washingtonChecks(hold),/technical or pricing/i)
   assert.equal(phase(data),'Verify date')
   assert.ok(!(await work(data,'pass')).jobs.some(j=>j.project===project.id))
   assert.doesNotMatch(JSON.stringify(data.missing),/ES-903|revision|Bridge design/)
  }
  const normal=await capture(roles.toReversed(),interrupted,6)
  assert.equal(phase(normal),'Open')
  assert.ok((await work(normal)).jobs.some(j=>j.type==='prepare'))
  assert.equal(normal.missing.roleChanges,undefined)
 }
 const direct=await capture(swapped,first,1)
 assert.ok((await work(direct)).jobs.some(j=>j.type==='check source'))
 // An unverified starter cannot establish a role. Once links leave
 // active review the old assignment cannot pin a future decision.
 for(const prior of [{...first,confirmedUrl:undefined},await capture(other,first,1,[])]){
  const independent=await capture(swapped,prior,2)
  assert.ok((await work(independent)).jobs.some(j=>j.type==='prepare'))
 }
})

test('Washington remembers filtered roles without assigning other projects or exposing labels',async()=>{
 const first=await run(grid([technical,pricing]))
 const [main,peer]=first.items
 const project={id:'ES-904',stage:'Sourcing',code:main.id,links:[{url:main.href}],due:'2027-01-05T14:00'}
 const next=(parts,prior,n)=>refresh(b,prior,new Date(Date.parse(at)+n*8*3600000).toISOString(),
  async url=>new Response(url===b.url?root:grid(parts)),undefined,[project])
 const off=await next([technical,pricing].map(r=>r.with(2,r[2].replace('Plastic bags','Bridge design'))),b,1)
 assert.equal(off.items.length,0)
 assert.deepEqual(off.missing.rolePins,[['12',main.id,'TECHNICAL']])
 const moved=await next([pricing.with(0,'12'),technical.with(0,'45')],off,2)
 assert.deepEqual(moved.missing.roleChanges,['12'])
 const other={...project,id:'ES-905',links:[{url:peer.href}]}
 const data=combine([{...b,...moved}],Date.parse(moved.checked))
 const q=await plan(data,{records:[]},[],[project,other],moved.checked)
 assert.deepEqual(q.jobs.filter(j=>j.statusChecks).map(j=>j.project),[project.id])
 assert.doesNotMatch(JSON.stringify([data,q]),/rolePins|Bridge design/)
 const restored=await next([technical.with(2,'Plastic bags - TECHNICAL ONLY'),pricing],moved,3)
 assert.equal(restored.missing.roleChanges,undefined)
})

test('Washington pricing lots cannot exchange links under the same reference and technical response',async()=>{
 const roles=[technical,pricing.with(2,'Plastic bags - Lot A (PRICING ONLY)'),
  ['46',pricing[1],'Plastic bags - Lot B - PRICING ONLY']]
 const first=await run(grid(roles))
 assert.equal(first.items.length,3)
 const project={id:'ES-906',name:'Plastic bags',revision:'r1',stage:'Preparing',agency:b.name,
  code:'PUR-1234',due:'2027-01-05T14:00',links:first.items.map(i=>({url:i.href}))}
 const time=n=>new Date(Date.parse(at)+n*8*3600000).toISOString()
 const capture=(parts,prior,n,owners=[project])=>refresh(b,prior,time(n),
  async url=>new Response(url===b.url?root:grid(parts)),undefined,owners)
 const work=(data,choice='produce')=>plan(combine([{...b,...data}],Date.parse(data.attempted)),
  {records:[]},[{id:project.id,revision:'r1',choice,sequence:1}],[project],data.attempted)
 const swapped=[technical,roles[1].with(0,'46'),roles[2].with(0,'45')]
 const clean=await capture(roles,first,1)
 const legacy=structuredClone(clean)
 legacy.missing.rolePins=legacy.missing.rolePins.map(p=>p.slice(0,3))
 const filtered=roles.map(r=>r.with(2,r[2].replace('Plastic bags','Bridge design')))
 const gone=await capture(roles.map(r=>r.with(1,'PUR-9999')),await capture(filtered,b,1),2)
 for(const prior of [first,legacy,gone]){
  const moved=await capture(swapped,prior,3)
  const repeated=await capture(swapped.toReversed(),moved,4)
  const failed=await capture([technical],repeated,5)
  assert.equal(failed.failure,'layout')
  for(const data of [moved,repeated,failed]){
   const q=await work(data)
   assert.ok(!q.jobs.some(j=>j.type==='prepare'))
   const hold=q.jobs.find(j=>j.type==='check source'&&j.project===project.id)
   assert.deepEqual(hold.statusChecks.map(c=>c.href).sort(),project.links.slice(1).map(l=>l.url).sort())
   assert.ok(hold.statusChecks.every(c=>c.reason==='verify component role'&&!!c.retained===!!data.failure))
   assert.doesNotMatch(JSON.stringify(data.missing.rolePins),/Lot|Plastic|Bridge|ES-906/)
   assert.ok(!(await work(data,'pass')).jobs.some(j=>j.project===project.id))
  }
  const restored=await capture([technical,roles[1].with(2,'Plastic bags - Lot A - PRICING ONLY'),roles[2]],failed,6)
  assert.equal(restored.missing.roleChanges,undefined)
  assert.ok((await work(restored)).jobs.some(j=>j.type==='prepare'))
 }
 const plain=await capture([technical,pricing,roles[2]],clean,2)
 assert.deepEqual(plain.missing.roleChanges,['45'])
 const changed=await capture(roles,await capture([technical,pricing,roles[2]],b,1),2)
 assert.deepEqual(changed.missing.roleChanges,['45'])
 const unresolved=await capture(swapped,clean,2,[{...project,due:'2026-12-25'}])
 assert.deepEqual(unresolved.missing.roleChanges,['45','46'])
 const expired=await capture(swapped,clean,2,[{...project,due:'2026-12-25T13:00'}])
 assert.equal(expired.missing.rolePins,undefined)
 assert.equal(expired.missing.roleChanges,undefined)
})

test('Washington distinguishes an unsplit response and a qualified technical link across an outage',async()=>{
 const single=[['12','PUR-1234','Plastic bags']]
 const split=[technical,pricing]
 const qualified=[technical.with(2,'Plastic bags - East (TECHNICAL ONLY)'),pricing]
 const url='https://washco-md.ionwave.net/PublicDetail.aspx?bidID=12&SourceType=1'
 const owner={id:'ES-907',stage:'Preparing',revision:'r1',agency:b.name,code:'PUR-1234',
  due:'2027-01-05T14:00',links:[{url}]}
 const capture=(rows,old,n)=>refresh(b,old,new Date(Date.parse(at)+n*28800000).toISOString(),
  async u=>new Response(u===b.url?root:grid(rows)),undefined,[owner])
 const work=data=>plan(combine([{...b,...data}],Date.parse(data.attempted)),{records:[]},
  [{id:owner.id,choice:'produce',revision:'r1',sequence:1}],[owner],data.attempted)
 for(const [before,after] of [[single,split],[split,single],[split,qualified],[qualified,split],
  [qualified,[technical.with(2,'Plastic bags - West - TECHNICAL ONLY'),pricing]]]){
  const first=await run(grid(before))
  const away=await capture([['12','PUR-3456','Tote bags']],first,1)
  const moved=await capture(after,away,2)
  const failed=await capture([pricing],moved,3)
  assert.equal(failed.failure,'layout')
  for(const data of [moved,failed]){
   const q=await work(data)
   assert.deepEqual(data.missing.roleChanges,['12'])
   assert.ok(!q.jobs.some(j=>j.type==='prepare'))
   assert.ok(q.jobs.some(j=>j.statusChecks?.some(c=>c.href===url&&c.reason==='verify component role')))
   assert.doesNotMatch(JSON.stringify(data.missing.rolePins),/East|West|Plastic|ES-907/)
  }
  const back=await capture(before.toReversed(),failed,4)
  assert.equal(back.missing.roleChanges,undefined)
  assert.ok((await work(back)).jobs.some(j=>j.type==='prepare'))
 }
})

test('equivalent Washington pricing markers cannot disguise duplicate lots or nested roles',async()=>{
 const prior=await run(grid([technical,pricing]))
 for(const name of ['Plastic bags','Plastic bags - East']){
  const a=pricing.with(2,name+' (PRICING ONLY)')
  const duplicate=['46',pricing[1],name.toUpperCase().replace('PLASTIC BAGS','Plastic bags')+' - PRICING ONLY']
  for(const rows of [[technical,a,duplicate],[duplicate,a,technical]]){
   const rejected=await run(grid(rows),prior)
   assert.equal(rejected.washCheck,'duplicate component')
   assert.deepEqual(rejected.items,prior.items)
  }
 }
 const nested=await run(grid([technical,pricing.with(2,'Plastic bags - East (TECHNICAL ONLY) - PRICING ONLY')]),prior)
 assert.equal(nested.washCheck,'component marker')
})

test('three Washington price lots recover separately after a partial reassignment and change of owner',async()=>{
 const lots=['A','B','C'].map((s,i)=>[String(45+i),pricing[1],'Plastic bags - Lot '+s+' (PRICING ONLY)'])
 const first=await run(grid([technical,...lots]))
 const owners=first.items.slice(1).map((r,i)=>({id:'ES-91'+i,revision:'r1',stage:'Preparing',
  agency:b.name,code:r.id,due:'2027-01-05T14:00',links:[{url:r.href}]}))
 const time=n=>new Date(Date.parse(at)+n*8*3600000).toISOString()
 const capture=(old,n,rows,records)=>refresh(b,old,time(n),
  async u=>new Response(u===b.url?root:grid(rows)),undefined,records)
 const work=(data,records,pass)=>plan(combine([{...b,...data}],Date.parse(data.attempted)),{records:[]},
  records.map(({id,revision},i)=>({id,revision,choice:id===pass?'pass':'produce',sequence:i+1})),records,data.attempted)
 const legacy=await capture(first,1,[technical,...lots],owners)
 legacy.missing.rolePins=legacy.missing.rolePins.map(pin=>pin.slice(0,3))
 const [a,c,d]=lots
 const partial=[technical,c.with(0,'45'),['46','PUR-6789','Tote bags'],d]
 const before=await capture(legacy,2,partial,owners)
 assert.deepEqual(before.missing.roleChanges,['45'])
 const revised=[owners[0],{...owners[1],id:'ES-914',due:'2027-01-05'},{...owners[2],due:'2026-12-27T01:47:55'}]
 const failed=await capture(before,3,[technical],revised)
 assert.equal(failed.failure,'layout')
 const moved=await capture(failed,4,[technical,a,d.with(0,'46'),c.with(0,'47')],revised)
 assert.deepEqual(moved.missing.roleChanges,['46'])
 assert.deepEqual(moved.missing.rolePins.map(p=>p[0]),['45','46'])
 for(const records of [revised,revised.toReversed()]){
  const pending=await work(failed,records)
  assert.ok(pending.jobs.some(j=>j.project==='ES-914'&&j.statusChecks?.some(r=>r.retained&&r.reason==='verify issuer reference')))
  const q=await work(moved,records)
  assert.deepEqual(q.jobs.filter(j=>j.type==='prepare').map(j=>j.project),['ES-910'])
  assert.ok(q.jobs.some(j=>j.project==='ES-914'&&j.statusChecks?.some(r=>r.reason==='verify component role')))
  assert.ok(!q.jobs.some(j=>j.project==='ES-911'||j.project==='ES-912'&&j.statusChecks))
  assert.ok(!(await work(moved,records,'ES-914')).jobs.some(j=>j.project==='ES-914'))
  const restored=await capture(moved,5,[technical,...lots].reverse(),records)
  assert.equal(restored.missing.roleChanges,undefined)
  assert.ok((await work(restored,records)).jobs.some(j=>j.project==='ES-914'&&j.type==='check source'&&!j.statusChecks))
  assert.equal((await work(restored,[owners[0],owners[1]])).jobs.filter(j=>j.type==='prepare').length,2)
 }
})
