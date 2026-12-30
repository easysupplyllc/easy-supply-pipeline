import test from 'node:test'
import assert from 'node:assert/strict'
import {plan} from '../src/work.js'
import {retain} from '../src/backlog.js'
import {noticeChanges,recordFor} from '../src/review.js'
import {parseBoard} from '../src/boards.js'
import {combine} from '../src/network.js'
import {bonfireChecks} from '../public/markets.js'
import {prepare} from '../public/trades.js'

const now='2026-12-20T10:00:00Z'
const source={name:'First County, VA',state:'VA',format:'civic',url:'https://first.example.org/bids.aspx',key:'countyX',slot:0,attempted:now,checked:now}
const listing=(id,day)=>'<div class="bidTitle"><a href="bids.aspx?bidID='+id+'">Uniforms lot '+id+'</a><strong>Bid No.</strong> ABC-123</span></div><div class="bidStatus">Status: Closes: Open 1/'+day+'/2027 11:00 AM</div>'
const page=parseBoard(source,listing(1,4)+listing(2,5)+listing(1,4))
const [a,b]=page.items
const ref={id:'ES-999',agency:source.name,code:'ABC-123',due:'2027-01-04T11:00',stage:'No bid',links:[{url:a.href}]}
const build=(s,receipts={},records=[])=>plan([s],{records:[]},[],records,now,receipts)

test('same buyer and code preserve separate detail pages through disappearance, deferral and no-bid',async()=>{
 assert.equal(page.items.length,2)
 const [s]=combine([{...source,...page}],Date.parse(now))
 assert.equal(s.items.length,2)
 const q=await build(s)
 assert.equal(q.total,2)
 const deferred=await build(s,{[q.jobs[0].key]:'2026-12-24T10:00Z'})
 assert.deepEqual(deferred.jobs.map(j=>j.key),[q.jobs[1].key])
 const separate=await build(s,{},[ref])
 assert.deepEqual(separate.jobs.map(j=>j.href),[b.href])
 const next={items:[{...b,due:'2027-01-06'}]}
 assert.deepEqual(noticeChanges(page.items,next.items),{added:[],revised:['ABC-123'],removed:['ABC-123'],postings:[['ABC-123','2']]})
 const missing=retain(null,page,next,now)
 assert.deepEqual(missing.items.map(i=>i.href),[a.href])
 const changed=await build({...s,...next,missing})
 assert.equal(changed.total,2)
 assert.equal(changed.jobs.filter(j=>j.type==='missing').length,1)
 assert.equal(recordFor(next.items[0],[ref]),undefined)
 assert.equal(recordFor({...a,due:'2027-01-12'},[ref]),ref)
})
test('conflicting buyers with the same number and date never inherit a pass',async()=>{
 const project={...ref,agency:'First County',code:'ABC-123456',choice:'pass',url:a.href}
 const item={...a,id:project.code,buyer:'Second County',href:'https://other.example.org/event'}
 assert.equal(recordFor(item,[project]),undefined)
 const s={...source,items:[item,{...item,buyer:'Other County'}],read:2,status:'updated'}
 const [combined]=combine([s],Date.parse(now))
 assert.equal((await build(combined,{},[project])).total,2)
 const blocks=[{name:'Portal',rows:s.items.map(i=>[i.id,i.label,i.buyer,i.due,i.href,1,'','',''])}]
 const rows=prepare({blocks,tracker:[project]},new Date(now))
 assert.equal(rows.length,3)
 assert.equal(rows.filter(r=>r.status==='Passed').length,1)
})
test('a later close on one lot only invalidates that screening receipt',async()=>{
 const [s]=combine([{...source,...page}],Date.parse(now))
 const prior=await build(s)
 const items=[a,{...b,close:'1:20 PM'}]
 const changes=[{at:now,...noticeChanges(s.items,items)}]
 const next=await build({...s,items,changes})
 const key=(q,url)=>q.jobs.find(j=>j.href===url).key
 assert.equal(key(prior,a.href),key(next,a.href))
 assert.notEqual(key(prior,b.href),key(next,b.href))
 const legacy=await build({...s,items,changes:[{at:now,added:[],revised:[a.id]}]})
 assert.notEqual(key(prior,a.href),key(legacy,a.href))
})
test('verified aliases keep their buyer, date and code boundaries',()=>{
 const p={agency:'Region 7 ESC',code:'MAIN2729',due:'2027-01-21T13:00'}
 const i={buyer:'Texas agency E0920',id:p.code,due:'2027-01-21'}
 assert.equal(recordFor(i,[p]),p)
 assert.equal(recordFor({...i,buyer:'Texas agency E0921'},[p]),undefined)
 assert.equal(recordFor({...i,due:'2027-01-22'},[p]),undefined)
 const other={id:'RFP27-10',buyer:'Texas agency C0200',due:'2027-01-05'}
 assert.equal(recordFor(other,[{agency:'Arkansas University',code:'RFP 27-10',due:'2027-01-20'}]),undefined)
})

test('Bonfire repeated reference keeps project boundaries through removal, return and revision',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const project={ProjectID:'123',ProjectName:'Promotional items',ReferenceID:'ABC-123',ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'}
 const other={...project,ProjectID:'124'}
 const load=(prior,at,...projects)=>refresh(board,prior||{read:0,items:[]},at,async()=>new Response(JSON.stringify({success:1,payload:{projects}})))
 const current=await load(null,now,project,other)
 const sourceAt=row=>combine([{...board,...row}],Date.parse(row.checked))[0]
 const [one,two]=current.items
 assert.equal(current.read,2)
 assert.equal(sourceAt(current).items.length,2)
 const first=await build(sourceAt(current))
 const tracked={...ref,agency:'Metra',links:[{url:one.href}],stage:'Preparing'}
 assert.equal(recordFor(two,[tracked]),undefined)
 const decision={choice:'produce',id:tracked.id,revision:tracked.revision,sequence:2}
 const withVote=row=>plan([sourceAt(row)],{records:[]},[decision],[tracked],now,{})
 const gone=await load(current,'2026-12-20T18:00:00Z',other)
 const q=await withVote(gone)
 assert.equal(q.jobs[0].type,'check source')
 assert.equal(q.jobs[0].statusChecks[0].href,one.href)
 const key=(v,row)=>v.jobs.find(j=>j.href===row.href).key
 assert.equal(key(q,two),key(first,two))
 const returned=await load(gone,'2026-12-21T02:00:00Z',other,{...project,ProjectName:'Reopened Promotional items'})
 const check=await withVote(returned)
 assert.equal(check.jobs[0].statusChecks[0].reason,'verify issuer status')
 assert.ok(!check.jobs.some(j=>j.type==='prepare'))
 assert.equal(returned.missing.items.length,0)
 assert.equal(key(check,two),key(first,two))
 const revised=await load(returned,'2026-12-21T10:00:00Z',project,{...other,DateClose:'2027-01-04 18:00:00'})
 const after=await build(sourceAt(revised))
 assert.notEqual(key(after,two),key(first,two))
 assert.notEqual(key(after,one),key(first,one))
 for(const conflict of [{...project,ProjectID:123,ProjectVisibilityID:2},{...project,ReferenceID:'ALT'}, {...project,ProjectID:['999']}]){
  const failed=await load(current,now,project,conflict)
  assert.equal(failed.failure,'layout')
  assert.deepEqual(failed.items,current.items)
 }
})

test('a Bonfire project route cannot carry a decision to a changed reference or a duplicate tracker match',async()=>{
 const {slots}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const url=new URL('/opportunities/123',board.url).href
 const passed={...ref,agency:'Metra',url,links:[{url}],choice:'pass'}
 const old={...a,href:url,buyer:'Metra',state:'IL'}
 const source={key:board.key,status:'updated',platform:'Bonfire'}
 const view=(rows,tracker)=>prepare({tracker,blocks:[{...source,rows:rows.map(i=>
  [i.id,i.label,i.buyer,i.due,i.href,1,'',''])}]},new Date(now)).filter(r=>r.platform)
 assert.equal(recordFor(old,[passed]),passed)
 assert.equal(view([old],[passed])[0].status,'Passed')
 for(const [row,tracker] of [
  [{...old,id:'ABC123'},[passed]],
  [{...old,id:'RFP-999'},[passed]],
  [old,[passed,{...passed,id:'ES-998'}]],
  [{...old,href:url+'4'},[passed]]
 ]){
  assert.equal(recordFor(row,tracker),undefined)
  const q=await build({...source,items:[row]}, {},tracker)
  assert.equal(q.total,1)
  assert.equal(q.jobs[0].project,undefined)
  const [card]=view([row],tracker)
  assert.equal(card.project,undefined)
  assert.notEqual(card.status,'Passed')
 }
})

test('exact Bonfire primary and linked routes keep reopening and prior disappearance holds through an outage',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const original={ProjectID:'123',ProjectName:'Promotional items',ReferenceID:'ABC-123',ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'}
 const fetchAt=(p,time,projects)=>refresh(board,p||{read:0,items:[]},time,async()=>projects?
  Response.json({success:1,payload:{projects}}):new Response(null,{status:503}))
 const first=await fetchAt(null,now,[original])
 const href=first.items[0].href
 const gone=await fetchAt(first,'2026-12-20T18:00:00Z',[])
 const down=await fetchAt(gone,'2026-12-21T02:00:00Z',null)
 const returned=await fetchAt(down,'2026-12-21T10:00:00Z',[{...original,ProjectName:'Re-opened Promotional items'}])
 const vote={id:ref.id,revision:'A',sequence:7,choice:'produce'}
 for(const row of [gone,down,returned]){
  for(const links of [[],[{url:href}]]){
   const tracked={...ref,stage:'Preparing',url:links.length?undefined:href,links,revision:'A'}
   const q=await plan(combine([{...board,...row}],Date.parse(row.attempted)),{records:[]},[vote],[tracked],row.attempted)
   const job=q.jobs.find(j=>j.project===tracked.id)
   assert.equal(job.type,'check source')
   assert.equal(job.statusChecks[0].href,href)
   assert.equal(!!job.statusChecks[0].retained,row===down)
   assert.equal(job.sequence,7)
   assert.equal(job.clockChecks,undefined)
  }
 }
 assert.equal(vote.choice,'produce')
})

test('Bonfire detail reassignment holds the original after the missing reference ages out',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const base={ProjectID:'123',ProjectName:'Promotional items',ReferenceID:'ABC-123',ProjectVisibilityID:1,
  DateClose:'2026-12-21 17:00:00'}
 const changed={...base,ReferenceID:'ABC123',DateClose:'2027-01-04 17:00:00'}
 const sibling={...changed,ProjectID:'124',ReferenceID:base.ReferenceID}
 const load=(prior,time,projects)=>refresh(board,prior||{read:0,items:[]},time,async()=>projects?
  Response.json({success:1,payload:{projects}}):new Response(null,{status:503}))
 const original=await load(null,now,[base,sibling])
 const moved=await load(original,'2026-12-20T18:00:00Z',[changed,sibling])
 const expired=await load(moved,'2026-12-22T06:00:00Z',[sibling,changed])
 assert.equal(moved.missing.items.length,1)
 assert.equal(expired.missing.items.length,0)
 const down=await load(expired,'2026-12-22T10:00:00Z',null)
 const restored=await load(down,'2026-12-22T18:00:00Z',[sibling,{...changed,ReferenceID:base.ReferenceID}])
 const href=original.items[0].href
 const vote={id:ref.id,revision:'A',sequence:8,choice:'produce'}
 for(const link of [{url:href,links:[]},{links:[{url:href}]}]){
  const tracked={...ref,...link,stage:'Preparing',revision:'A'}
  const check=(row,choice=vote)=>plan(combine([{...board,...row}],Date.parse(row.attempted)),
   {records:[]},[choice],[tracked],row.attempted)
  for(const row of [expired,down,moved]){
   const q=await check(row)
   const job=q.jobs.find(j=>j.project===ref.id)
   assert.equal(job.type,'check source')
   assert.equal(job.sequence,8)
   assert.ok(job.statusChecks.some(s=>s.href===href&&s.reason==='verify issuer reference'&&!!s.retained===(row===down)))
   assert.ok(!q.jobs.some(j=>j.type==='prepare'||j.href===href&&j.id===changed.ReferenceID&&j.project))
   assert.ok(!(await check(row,{...vote,choice:'pass'})).jobs.some(j=>j.project===ref.id))
  }
  const reassigned=await load(original,'2026-12-22T06:00:00Z',[{...changed,ReferenceID:'RFP-998'},sibling])
  const mismatch=await check(reassigned)
  assert.equal(mismatch.jobs.find(j=>j.project===ref.id).statusChecks[0].reason,'verify issuer reference')
  assert.ok(mismatch.jobs.some(j=>j.id==='RFP-998'&&!j.project))
  const back=await check(restored)
  assert.equal(back.jobs.find(j=>j.project===ref.id).type,'prepare')
  assert.ok(!back.jobs.some(j=>j.statusChecks))
 }
})

test('a clean primary cannot clear another tenant’s reassignment or reorder concurrent status holds',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const boards=['bfmetra','bfutah','bfharfordmd'].map(key=>slots.find(b=>b.key===key))
 const at='2026-12-22T18:00:00Z'
 const original={ProjectID:'123',ProjectName:'Promotional items',ReferenceID:ref.code,
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'}
 const load=async(b,p,projects,time=at)=>({...b,...await refresh(b,p||{read:0,items:[]},time,async()=>
  projects?Response.json({success:1,payload:{projects}}):new Response(null,{status:503}))})
 const [primary,alias,unlinked]=await Promise.all(boards.map(b=>load(b,null,[original],now)))
 const [a,b]=[primary,alias].map(s=>s.items[0].href)
 const tracked={...ref,url:a,links:[{url:b}],stage:'Preparing',revision:'A'}
 const vote={id:ref.id,revision:'A',sequence:9,choice:'produce'}
 const check=async(rows,choice=vote)=>{
  const result=await plan(combine(rows,Date.parse(at)),{records:[]},[choice],[tracked],at)
  return result.jobs.find(j=>j.project===ref.id)
 }
 const changed={...original,ReferenceID:'ABC-456'}
 const flagged=await load(boards[0],primary,[{...original,ProjectName:'Re-opened Promotional items'}])
 const clean=await load(boards[0],primary,[original])
 const unrelated=await load(boards[2],unlinked,[changed])
 const conflict=await load(boards[1],alias,[changed],'2026-12-22T10:00:00Z')
 const down=await load(boards[1],conflict,null)
 const back=await load(boards[1],conflict,[original])
 for(const side of [conflict,down]){
  const both=[flagged,side,unrelated]
  const held=await check(both)
  assert.equal(held.sequence,9)
  assert.equal(held.type,'check source')
  assert.deepEqual(held,await check(both.toReversed()))
  assert.deepEqual([...new Set(held.statusChecks.map(r=>r.href))].sort(),[a,b].sort())
  assert.ok(held.statusChecks.some(r=>r.href===b&&r.reason==='verify issuer reference'&&!!r.retained===(side===down)))
  assert.equal((await check([clean,side])).type,'check source')
  assert.equal(await check(both,{...vote,choice:'pass'}),undefined)
 }
 const restored=await check([flagged,back,unrelated])
 assert.deepEqual(restored.statusChecks.map(r=>r.href),[a])
 assert.equal((await check([back,clean,unrelated])).type,'prepare')
 assert.equal(vote.choice,'produce')
})

test('an exact Bonfire return cannot resolve two tracker matches or claim a third tenant',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const [home,other]=['bfmetra','bfutah'].map(key=>slots.find(b=>b.key===key))
 const at='2026-12-23T12:00:00Z'
 const load=async(board,prior,time,code,project='123')=>({...board,...await refresh(board,prior||{read:0,items:[]},time,
  async()=>code?Response.json({success:1,payload:{projects:[{ProjectID:project,ReferenceID:code,
   ProjectName:'Promotional items',ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'}]}}):new Response(null,{status:503}))})
 const first=await load(home,null,now,ref.code)
 const reassigned=await load(home,first,'2026-12-21T10:00:00Z','ABC-456')
 const down=await load(home,reassigned,'2026-12-22T10:00:00Z')
 const returned=await load(home,down,'2026-12-22T18:00:00Z',ref.code)
 const stale=await load(home,returned,at)
 const separate=await load(other,null,now,ref.code,'987')
 const url=first.items[0].href
 const record={...ref,stage:'Preparing',revision:'A',url,links:[{url},{url}]}
 const prior={...ref,id:'ES-998',agency:'Other office',links:[{url}],choice:'pass'}
 const vote={id:ref.id,revision:'A',sequence:12,choice:'produce'}
 const run=(s,records,choice=vote)=>plan(combine([s,{...separate,checked:s.attempted,attempted:s.attempted}],Date.parse(s.attempted)),{records:[]},[choice],records,s.attempted)
 for(const source of [reassigned,down,returned,stale]){
  const exact=source===returned||source===stale
  const only=await run(source,[record])
  assert.equal(only.jobs.find(j=>j.project===ref.id).type,exact?'prepare':'check source')
  for(const records of [[record,prior],[prior,record]]){
   const result=await run(source,records)
   const job=result.jobs.find(j=>j.project===ref.id)
   assert.equal(job.type,'check source')
   assert.equal(job.sequence,12)
   assert.ok(job.statusChecks.some(c=>c.href===url&&c.reason===(exact?'verify tracker match':'verify issuer reference')&&
    !!c.retained===(source===down||source===stale)))
   assert.equal(job.statusChecks.filter(c=>c.reason==='verify tracker match').length,exact?1:0)
   assert.ok(result.jobs.some(j=>j.href===separate.items[0].href&&!j.project))
   assert.ok(!(await run(source,records,{...vote,choice:'pass'})).jobs.some(j=>j.project===ref.id))
  }
 }
})

test('an exact Bonfire return cannot clear a competing owner or lend its current reference during outage',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const read=async(prior,n,code)=>{
  const time=new Date(Date.parse(now)+n*8*3600000).toISOString()
  const projects=[{ProjectID:'4321',ReferenceID:code,ProjectName:'Promotional items',ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'}]
  return {...board,...await refresh(board,prior||{read:0,items:[]},time,async()=>code?
   Response.json({success:1,payload:{projects}}):new Response(null,{status:503}))}
 }
 const first=await read(null,0,ref.code)
 const second=await read(first,1,'ABC-456')
 const back=await read(second,2,ref.code)
 const down=await read(back,3)
 const restored=await read(down,4,ref.code)
 const url=first.items[0].href
 const original={...ref,stage:'Preparing',revision:'one',url,links:[{url}]}
 const duplicate={...original,id:'ES-997',stage:'No bid'}
 const changed={...original,id:'ES-998',code:'ABC-456'}
 const votes=[original,changed].map(({id,revision},i)=>({id,revision,sequence:11+i,choice:'produce'}))
 const run=(s,records)=>plan(combine([s],Date.parse(s.attempted)),{records:[]},votes,records,s.attempted)
 for(const s of [back,down,restored]){
  const owners=[original,changed,duplicate]
  const result=await run(s,owners)
  for(const [record,reason] of [[original,'verify tracker match'],[changed,'verify issuer reference']]){
   const job=result.jobs.find(j=>j.project===record.id)
   assert.equal(job.type,'check source')
   assert.ok(job.statusChecks.some(c=>c.reason===reason&&!c.missingSince&&!!c.retained===(s===down)))
   assert.equal(job.possibleExtension,undefined)
   if(record===changed)assert.ok(job.statusChecks.some(c=>c.missingSince&&c.reason==='absent from listing'))
  }
  assert.equal(result.digest,(await run(s,owners.toReversed())).digest)
  assert.equal(result.jobs.some(j=>j.type==='prepare'||j.project===duplicate.id),false)
  const single=await run(s,[original,changed])
  assert.equal(single.jobs.find(j=>j.project===original.id).type,'prepare')
  assert.equal(single.jobs.find(j=>j.project===changed.id).type,'check source')
 }
})

test('loss of both reassigned Bonfire details cannot restore the old decision after its rows expire',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const boards=['bfmetra','bfutah'].map(key=>slots.find(b=>b.key===key))
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const load=async(index,prior,n,code,visibility=1)=>{
  const board=boards[index]
  const item={ProjectID:'82',ProjectName:'Promotional items',ReferenceID:code,ProjectVisibilityID:visibility,
   DateClose:n===0?'2026-12-21 17:00:00':'2027-01-04 17:00:00'}
  const sibling={...item,ProjectID:'83',ReferenceID:ref.code,ProjectVisibilityID:1}
  return {...board,...await refresh(board,prior||{read:0,items:[]},at(n),async()=>code?
   Response.json({success:1,payload:{projects:[item,sibling]}}):new Response(null,{status:503}))}
 }
 const start=await Promise.all(boards.map((_,i)=>load(i,null,0,ref.code)))
 const [a,b]=start.map(s=>s.items.find(r=>r.href.endsWith('/82')).href)
 const record={...ref,stage:'Preparing',revision:'B',url:a,links:[{url:a},{url:b},{url:b}]}
 const vote={id:ref.id,revision:'B',sequence:17,choice:'produce'}
 const check=async(rows,choice=vote)=>{
  const time=rows.map(r=>r.attempted).sort().at(-1)
  const q=await plan(combine(rows,Date.parse(time)),{records:[]},[choice],[record],time)
  assert.ok(!q.jobs.some(j=>j.possibleExtension||j.project&&j.href?.endsWith('/83')))
  return q.jobs.find(j=>j.project===record.id)
 }
 const changed=await Promise.all(start.map((s,i)=>load(i,s,6,i?'ABC-789':'ABC-456')))
 assert.ok(changed.every(s=>!s.missing.items.length))
 const down=await load(1,changed[1],7)
 const lost=await Promise.all(changed.map((s,i)=>load(i,i?down:s,8,i?'ABC-789':'ABC-456',2)))
 const retained=await load(1,lost[1],9)
 const returned=await Promise.all(lost.map((s,i)=>load(i,s,10,ref.code)))
 for(const pair of [[changed[0],down],lost,[lost[0],retained],[returned[0],retained]]){
  const held=await check(pair)
  assert.equal(held.type,'check source')
  assert.equal(held.sequence,17)
  assert.deepEqual(held,await check(pair.toReversed()))
  const routes=pair[0]===returned[0]?[b]:[a,b]
  assert.deepEqual(held.statusChecks.map(c=>c.href).sort(),routes.toSorted())
  const display=bonfireChecks(held)
  assert.equal(display.match(/Confirm the solicitation number/g).length,routes.length)
  assert.equal(display.match(/Last saved copy/g)?.length||0,pair===lost?0:1)
  assert.equal(display.match(/A different solicitation was first reported missing on/g)?.length||0,pair[1]===down?0:routes.length)
  assert.doesNotMatch(display,/No longer listed|First observed missing/)
  for(const c of held.statusChecks){
   assert.ok(display.includes('href="'+c.href+'"'))
   assert.equal(!!c.retained,c.href===b&&[down,retained].includes(pair[1]))
   assert.equal(c.reason,'verify issuer reference')
   assert.equal(c.missingSince,pair[1]===down?null:at(8))
  }
  assert.equal(await check(pair,{...vote,choice:'pass'}),undefined)
 }
 assert.equal((await check(returned)).type,'prepare')
 // Older aliases must not duplicate or displace an exact disappearance.
 const removed=await Promise.all(returned.map((s,i)=>load(i,s,11,ref.code,2)))
 const absent=await check(removed)
 assert.equal(absent.type,'check source')
 assert.deepEqual(absent.statusChecks.map(c=>c.href).sort(),[a,b].sort())
 assert.ok(absent.statusChecks.every(c=>c.reason==='absent from listing'&&c.missingSince===at(11)))
 const third=await load(0,lost[0],10,'ABC-999')
 const gone=await load(0,third,11,'ABC-999',2)
 assert.equal(gone.missing.items.filter(r=>r.href===a).length,2)
 const again=await check([gone,returned[1]])
 assert.equal(again.statusChecks.length,1)
 assert.equal(again.statusChecks[0].missingSince,at(11))
 assert.equal(again.statusChecks[0].reason,'verify issuer reference')
})

test('Bonfire evidence displays only exact project links and known verification reasons',()=>{
 const href='https://buyer.bonfirehub.com/opportunities/42'
 const row={href,reason:'verify tracker match'}
 const job={type:'check source',statusChecks:[row,{...row,reason:'__proto__'},
  {...row,href:href+'#other'},{...row,href:'javascript:alert(1)'},{...row,href:href+'"><img>'},null]}
 const out=bonfireChecks(job)
 assert.equal(out.match(/<li>/g).length,1)
 assert.match(out,/buyer · 42.*duplicate project records/)
 assert.doesNotMatch(out,/javascript:|<img|#other|__proto__/)
 assert.equal(bonfireChecks({...job,type:'prepare'}),'')
 assert.equal(bonfireChecks({type:'check source'}),'')
})

test('a closed Bonfire listing cannot clear an absent route on a still active tracker',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const row=(n,code=ref.code,close='2026-12-21')=>({ProjectID:String(n),ReferenceID:code,
  ProjectName:n===92?'Uniform shirts':'Promotional items',ProjectVisibilityID:1,DateClose:close+' 17:00:00'})
 const load=(prior,at,projects)=>refresh(board,prior||{items:[],read:0},at,async()=>projects?
  Response.json({success:1,payload:{projects}}):new Response(null,{status:503}))
 const one=row(91),sibling=row(92,ref.code,'2027-01-20'),other=row(93),alias=row(94)
 const changed=row(94,'NEW-456','2027-01-10')
 const initial=await load(null,now,[one,sibling,other,alias])
 const route=n=>initial.items.find(i=>i.href.endsWith('/'+n)).href
 const p={...ref,stage:'Preparing',revision:'C',url:route(91),links:[93,94].map(n=>({url:route(n)}))}
 const decision={id:p.id,revision:'C',sequence:23,choice:'produce'}
 async function inspect(snapshot,when=snapshot.attempted,vote=decision){
  const q=await plan(combine([{...board,...snapshot}],Date.parse(when)),{records:[]},[vote],[p],when)
  assert.ok(!q.jobs.some(j=>j.possibleExtension||j.href===route(92)&&j.project))
  return q.jobs.find(j=>j.project===p.id)
 }
 const gone=await load(initial,'2026-12-22T04:59:59.999Z',[sibling,changed])
 const midnight=await load(gone,'2026-12-22T05:00:00.000Z',[changed,sibling])
 const down=await load(midnight,'2026-12-22T14:00:00.000Z',null)
 const partial=await load(down,'2026-12-22T22:00:00.000Z',[sibling,row(91,ref.code,'2027-01-04'),changed])
 const two=await load(partial,'2026-12-23T06:00:00.000Z',[sibling,row(91,ref.code,'2027-01-04'),row(94,ref.code,'2027-01-04')])
 const both=await load(two,'2026-12-23T14:00:00.000Z',[sibling,...[91,93,94].map(n=>row(n,ref.code,'2027-01-04'))])
 for(const [snap,expected] of [[midnight,[91,93,94]],[down,[91,93,94]],[partial,[93,94]],[two,[93]]]){
  const held=await inspect(snap)
  assert.equal(held.type,'check source')
  assert.deepEqual(held.statusChecks.map(r=>r.href).sort(),expected.map(route))
  for(const r of held.statusChecks){
   assert.equal(!!r.retained,snap===down)
   assert.equal(r.reason,r.href===route(94)?'verify issuer reference':'absent from listing')
   if(r.href!==route(94))assert.equal(r.missingSince,gone.attempted)
  }
 }
 assert.equal((await inspect(two,'2027-01-04T15:59:59Z')).type,'check source')
 assert.equal(await inspect(two,'2027-01-04T16:00:00Z'),undefined)
 assert.equal(await inspect(two,two.attempted,{...decision,choice:'pass'}),undefined)
 assert.equal((await inspect(both)).type,'prepare')
})

test('absent Bonfire evidence yields to active work and expires on the Eastern history boundary',()=>{
 const href='https://metra.bonfirehub.com/opportunities/97'
 const old={...a,href,due:'2026-12-21',label:'Promotional shirts'}
 const sibling={...old,href:href+'1',due:'2027-01-31'}
 const current={items:[sibling]},prior={items:[sibling,old]}
 const before='2027-01-21T04:59:59.999Z',after='2027-01-21T05:00:00Z'
 const archive=retain(null,prior,current,before)
 assert.equal(archive.items.length,1)
 assert.equal(archive.items[0].href,href)
 assert.equal(retain(archive,current,current,after).items.length,0)
 const changed={...sibling,href,id:'NEW'}
 assert.equal(retain(archive,current,{items:[changed,sibling]},before).items.length,0)
 for(const suffix of ['?project=98','#other','/','other']){
  assert.equal(retain(null,{items:[{...old,href:href+suffix}]},current,before).items.length,0)
 }
 const long={...old,label:'a'.repeat(95990)}
 const result=retain(null,{items:[long,sibling]},{items:[]},before)
 assert.equal(result.overflow,1)
 assert.deepEqual(result.items.map(r=>r.href),[sibling.href])
})

test('Bonfire absence times report the observed Eastern day without assigning a new cutoff',()=>{
 const view=missingSince=>bonfireChecks({type:'check source',statusChecks:[{
  href:'https://buyer.bonfirehub.com/opportunities/81',reason:'absent from listing',missingSince,retained:true}]})
 assert.match(view('2027-01-01T04:59:59.999Z'),/First observed missing Dec 31, 2026.*11:59.*PM ET.*Last saved copy/)
 assert.match(view('2027-01-01T05:00:00Z'),/First observed missing Jan 1, 2027.*12:00.*AM ET/)
 assert.match(view('2027-07-01T04:00:00Z'),/First observed missing Jul 1, 2027.*12:00.*AM ET/)
 for(const value of ['2027-02-29T05:00:00Z','2027-01-04','<img>','2027-01-01T00:00:00']){
  assert.match(view(value),/No longer listed/)
  assert.doesNotMatch(view(value),/First observed|Invalid Date|<img>/)
 }
})

test('a validated Bonfire absence survives listing history only through the linked tracker cutoff',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const href=n=>'https://metra.bonfirehub.com/opportunities/'+n
 const row=(n,id=ref.code,due='2026-12-21')=>({ProjectID:String(n),ReferenceID:id,
  ProjectName:'Promotional items',ProjectVisibilityID:1,DateClose:due+' 17:00:00'})
 const p={...ref,stage:'Preparing',revision:'B',due:'2027-02-03T11:00',url:href(91),links:[{url:href(92)}]}
 const vote={id:p.id,revision:'B',choice:'produce',sequence:5}
 const load=async(prev,at,rows,records=[p])=>{
  const response=async(url,{headers})=>{
   if(rows===304)assert.equal(headers['If-None-Match'],'"test"')
   return typeof rows==='number'?new Response(null,{status:rows}):
    Response.json({success:1,payload:{projects:rows}},{headers:{etag:'"test"'}})
  }
  return refresh(board,prev||{items:[],read:0},at,response,undefined,records)
 }
 const inspect=async(snapshot,choice=vote,at=snapshot.attempted)=>{
  const boards=combine([{...board,...snapshot}],Date.parse(at))
  const q=await plan(boards,{records:[]},[choice],[p],at)
  assert.ok(!q.jobs.some(j=>j.possibleExtension||j.type==='missing'))
  return q.jobs.find(j=>j.project===p.id)
 }
 const sibling=row(98,'NEW-100','2027-02-07')
 const initial=await load(null,now,[row(91),row(92,'OTHER'),row(93),sibling])
 const lost=await load(initial,'2026-12-21T15:00:00Z',[sibling])
 const edge=await load(lost,'2027-01-21T04:59:00Z',[sibling])
 const beyond=await load(edge,'2027-01-21T05:01:00Z',304)
 assert.equal(beyond.missing.items.length,0)
 assert.equal(beyond.unchanged,true)
 const held=await inspect(beyond)
 assert.equal(held.type,'check source')
 assert.deepEqual(held.statusChecks.map(r=>[r.href,r.reason,r.missingSince]),[
  [href(91),'absent from listing',lost.checked],[href(92),'verify issuer reference',lost.checked]])
 assert.equal(await inspect(beyond,{...vote,choice:'pass'}),undefined)
 assert.equal(await inspect(beyond,vote,'2027-02-03T16:00:00Z'),undefined)
 const down=await load(beyond,'2027-01-21T13:00:00Z',503)
 assert.ok((await inspect(down)).statusChecks.every(r=>r.retained))
 const one=await load(down,'2027-01-21T21:00:00Z',[sibling,row(92,ref.code,'2027-02-03')])
 assert.deepEqual((await inspect(one)).statusChecks.map(r=>r.href),[href(91)])
 const confirmed=await load(one,'2027-01-22T05:00:00Z',304)
 assert.deepEqual((await inspect(confirmed)).statusChecks,(await inspect(one)).statusChecks)
 const both=await load(confirmed,'2027-01-22T13:00:00Z',[sibling,...[91,92].map(n=>row(n,ref.code,'2027-02-03'))])
 assert.equal((await inspect(both)).type,'prepare')
 assert.equal(both.missing.statusOnly,undefined)
 for(const records of [[],[{...p,parked:true}],[{...p,due:null}],[{...p,stage:'No bid'}]]){
  const fresh=await load(edge,beyond.checked,304,records)
  assert.equal(fresh.missing.statusOnly,undefined)
 }
 const end=await load(beyond,'2027-02-03T16:00:00Z',[sibling])
 assert.equal(end.missing.statusOnly,undefined)
 assert.doesNotMatch(JSON.stringify(beyond.missing),/ES-999|Promotional|2027-02-03|opportunities\/93/)
})

test('Bonfire overflow keeps only exact linked details and never grows a conditional snapshot past capacity',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const b=slots.find(x=>x.key==='bfmetra')
 const href='https://metra.bonfirehub.com/opportunities/201'
 const p={...ref,stage:'Sourcing',url:href,due:'2027-02-01T16:00'}
 const at='2027-01-25T19:00:00.000Z',checked='2027-01-25T11:00:00.000Z'
 const row={...a,href,id:p.code,due:'2026-12-21',missingSince:now,label:'x'.repeat(95990)}
 const old={items:[],read:0,missing:{items:[row]},checked,attempted:checked,downloaded:checked,etag:'"1"'}
 const load=prior=>refresh(b,prior,at,async()=>new Response(null,{status:304}),undefined,[p])
 const out=await load(old)
 assert.equal(out.unchanged,true)
 assert.deepEqual(out.missing,{items:[],overflow:0,statusOnly:[[href,p.code,now]]})
 assert.ok(JSON.stringify(out).length<1000)
 const prior={...old,missing:out.missing,changes:[{at:checked,added:[],revised:[]}]}
 prior.changes[0].added.push('x'.repeat(114994-Buffer.byteLength(JSON.stringify(prior))))
 assert.equal(Buffer.byteLength(JSON.stringify(prior)),114996)
 const crowded=await load(prior)
 assert.equal(crowded.failure,'capacity')
 assert.equal(crowded.checked,checked)
 assert.deepEqual(crowded.missing,out.missing)
 const withdrawn=await load({...old,missing:{items:[],overflow:0,
  statusOnly:[[href,p.code,now],[href+'2','OTHER',now]]}})
 assert.deepEqual(withdrawn.missing,out.missing)
})

test('an older Bonfire absence cannot replace a newer reference after its archive row expires',async()=>{
 const {refresh,slots}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const href='https://metra.bonfirehub.com/opportunities/209'
 const p={...ref,stage:'Preparing',url:href,links:[{url:href}],due:'2027-02-01T12:00',revision:'A'}
 const vote={id:p.id,revision:'A',choice:'produce',sequence:1}
 const at='2027-01-25T12:00:00.000Z',next='2027-01-25T20:00:00.000Z'
 const checked='2027-01-25T04:00:00.000Z'
 const latest='2026-12-22T14:00:00.000Z'
 const older={...a,href,id:'FIRST',due:'2027-01-29',missingSince:now}
 const recent={...older,id:'SECOND',due:'2026-12-21',missingSince:latest}
 const load=(prev,when,status=304,tracker=[p])=>refresh(board,prev,when,
  async()=>new Response(null,{status}),undefined,tracker)
 const inspect=async(snapshot,record=p)=>{
  const at=snapshot.attempted
  const q=await plan(combine([{...board,...snapshot}],Date.parse(at)),{records:[]},[vote],[record],at)
  assert.ok(!q.jobs.some(j=>j.possibleExtension))
  return q.jobs.find(j=>j.project===p.id)
 }
 for(const items of [[older,recent],[recent,older]]){
  const prior={read:0,items:[],checked,attempted:checked,downloaded:checked,etag:'"a"',missing:{items}}
  const compact=await load(prior,at)
  assert.deepEqual(compact.missing.items,[older])
  assert.deepEqual(compact.missing.statusOnly,[[href,recent.id,latest]])
  const confirmed=await load(compact,next)
  const failed=await load(compact,next,503)
  for(const s of [compact,confirmed,failed]){
   const j=await inspect(s)
   assert.equal(j.type,'check source')
   assert.equal(j.statusChecks.length,1)
   assert.equal(j.statusChecks[0].reason,'verify issuer reference')
   assert.equal(j.statusChecks[0].missingSince,latest)
   assert.equal(!!j.statusChecks[0].retained,s===failed)
   const corrected=await inspect(s,{...p,code:recent.id})
   assert.equal(corrected.statusChecks.length,1)
   assert.equal(corrected.statusChecks[0].reason,'absent from listing')
  }
  const dropped=await load(compact,next,304,[{...p,url:href+'2',links:[]}])
  assert.equal(dropped.missing.statusOnly,undefined)
 }
})

test('two reassigned Bonfire absences preserve an earlier exact loss under pressure and a later tracker revision',async()=>{
 const {refresh,slots}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const href='https://metra.bonfirehub.com/opportunities/214'
 const sibling=href+'1'
 const p={...ref,stage:'Preparing',revision:3,url:href,links:[{url:href},{url:sibling}],due:'2027-02-02T11:00'}
 const earlier={...a,href,id:p.code,due:'2027-01-31',missingSince:now}
 const middle={...earlier,id:'SECOND',missingSince:'2026-12-21T14:00:00Z'}
 const latest={...earlier,id:'THIRD',missingSince:'2026-12-22T14:00:00Z'}
 const checked='2027-01-25T04:00:00.000Z'
 const time=n=>new Date(Date.parse(checked)+n*7*3600000).toISOString()
 const load=(prior,n,records=[p])=>refresh(board,prior,time(n),async()=>new Response(null,{status:304}),undefined,records)
 const inspect=async(s,project=p)=>{
  const vote={id:p.id,revision:project.revision,choice:'produce',sequence:12}
  return (await plan(combine([{...board,...s}],Date.parse(s.attempted)),{records:[]},[vote],[project],s.attempted))
    .jobs.filter(j=>j.project===p.id)
 }
 for(const items of [[earlier,middle,latest],[latest,middle,earlier]]){
  const prior={read:1,items:[{...a,href:sibling,id:p.code,due:'2027-02-02'}],
   checked,attempted:checked,downloaded:checked,etag:'"test"',missing:{items:items.map(r=>({...r,label:'x'.repeat(33500)}))}}
  const first=await load(prior,1)
  assert.equal(first.unchanged,true)
  assert.equal(first.missing.overflow,1)
  assert.deepEqual(first.missing.statusOnly,[[href,p.code,now]])
  for(const s of [first,await load(first,2)]){
   const jobs=await inspect(s)
   assert.deepEqual(jobs.map(j=>j.type),['check source'])
   assert.deepEqual(jobs[0].statusChecks.map(c=>[c.href,c.reason,c.missingSince]),[[href,'absent from listing',now]])
   const changed=(await inspect(s,{...p,revision:4,code:latest.id}))[0]
   assert.equal(changed.revision,4)
   assert.deepEqual(changed.statusChecks.map(c=>[c.href,c.reason,c.missingSince]),[
    [href,'absent from listing',latest.missingSince],[sibling,'verify issuer reference',null]])
  }
  const unlinked={...p,url:sibling,links:[]}
  const dropped=await load(first,2,[unlinked])
  assert.equal(dropped.missing.statusOnly,undefined)
  assert.deepEqual((await inspect(dropped,unlinked)).map(j=>j.type),['prepare'])
 }
})

test('Bonfire references compare instants once per route after revision and partial return',async()=>{
 const {slots}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const [left,right]=[216,217].map(n=>'https://metra.bonfirehub.com/opportunities/'+n)
 const later=now.replace('Z','.900Z'),same=now.replace('Z','.000Z')
 const at='2026-12-20T11:00:00.000Z'
 const original={...a,href:left,id:ref.code,due:'2026-12-19',missingSince:now}
 const losses=[original,{...original,href:right}]
 const compact=[[left,'OTHER',later],[right,ref.code,same],[right,ref.code,later]]
 const {keepBonfireStatus}=await import('../src/backlog.js')
 const old={items:[],missing:{items:[original],statusOnly:[[left,ref.code,same]]}}
 const p={...ref,url:left,links:[],stage:'Preparing'}
 const kept=keepBonfireStatus({items:[original]},old,{items:[]},at,[p])
 assert.equal(kept.statusOnly,undefined)
 async function inspect(reverse,code,restored=[],down=false){
  const p={...ref,stage:'Preparing',url:left,links:[{url:left},{url:right}],code,revision:code===ref.code?3:4}
  const vote={id:p.id,revision:p.revision,choice:'produce',sequence:17}
  const items=restored.map(href=>({...a,id:code,href,due:'2027-01-04'}))
  const s={...board,items,read:items.length,checked:at,attempted:at,...(down?{failure:'layout'}:{}),
   missing:{items:reverse?losses.toReversed():losses,statusOnly:reverse?compact.toReversed():compact,overflow:0}}
  const output=await plan(combine([s],Date.parse(at)),{records:[]},[vote],[p],at)
  const jobs=output.jobs.filter(j=>j.project===p.id)
  assert.equal(jobs.length,1)
  assert.equal(jobs[0].revision,p.revision)
  return jobs[0]
 }
 for(const reverse of [true,false]){
  const revised=await inspect(reverse,'REVISED')
  assert.deepEqual(revised.statusChecks.map(r=>[r.href,r.reason,r.missingSince]),[
   [left,'verify issuer reference',later],[right,'verify issuer reference',later]])
  const exact=await inspect(reverse,ref.code)
  assert.deepEqual(exact.statusChecks.map(r=>[r.href,r.reason,r.missingSince]),[
   [left,'absent from listing',now],[right,'absent from listing',later]])
  const partial=await inspect(reverse,ref.code,[left],true)
  assert.deepEqual(partial.statusChecks.map(r=>[r.href,r.missingSince,r.retained]),[[right,later,true]])
  assert.equal((await inspect(reverse,ref.code,[left,right])).type,'prepare')
 }
})

test('Bonfire compaction preserves every latest tied code across reassignment without multiplying fallback holds',async()=>{
 const {refresh,slots}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra'),href='https://metra.bonfirehub.com/opportunities/218'
 const p={...ref,stage:'Preparing',revision:3,url:href,links:[],due:'2027-02-02T11:00'}
 const same=now.replace('Z','.000Z')
 const checked='2027-01-25T04:00:00.000Z',at=n=>new Date(Date.parse(checked)+n*7*3600000).toISOString()
 const get=(prior,n)=>refresh(board,prior,at(n),async()=>new Response(null,{status:304}),undefined,[p])
 const prior={read:0,items:[],checked,attempted:checked,downloaded:checked,etag:'"test"'}
 const lost=[[href,'B',now],[href,'A',same],[href,'B',same],[href,'OLD','2026-12-20T09:59:59Z']]
 for(const statusOnly of [lost,lost.toReversed()]){
  const first=await get({...prior,missing:{items:[],statusOnly}},1)
  for(const s of [first,await get(first,2)]){
   assert.deepEqual(s.missing.statusOnly,[[href,'A',same],[href,'B',same]])
   for(const code of ['A','B','OLD','REVISED'])for(const down of [true,false]){
    const project={...p,revision:4,code}
    const vote={id:p.id,revision:4,choice:'produce',sequence:11}
    const [source]=combine([{...board,...s,...(down?{failure:'layout'}:{})}],Date.parse(s.checked))
    const q=await plan([source],{records:[]},[vote],[project],s.checked)
    const jobs=q.jobs.filter(j=>j.project===p.id)
    assert.equal(jobs.length,1)
    assert.equal(jobs[0].type,'check source')
    assert.deepEqual(jobs[0].statusChecks,[{feed:board.key,href,
     reason:['A','B'].includes(code)?'absent from listing':'verify issuer reference',
     ...(down?{retained:true}:{}),missingSince:same}])
   }
  }
 }
})

test('Bonfire partial return preserves the other exact loss across compact and full backlog boundaries',async()=>{
 const {refresh,slots}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const href='https://metra.bonfirehub.com/opportunities/219'
 const projects=['ABC-123','ABC-456'].map((code,i)=>({...ref,id:'ES-'+(997+i),code,url:href,
  stage:'Preparing',revision:4,links:[{url:href}],due:'2027-02-02T11:00'}))
 const votes=projects.map(({id,revision},i)=>({id,revision,choice:'produce',sequence:i+1}))
 const checked='2027-01-25T04:00:00.000Z',at=n=>new Date(Date.parse(checked)+n*7*3600000).toISOString()
 const entry=(code,n=219)=>({ProjectID:String(n),ReferenceID:code,ProjectVisibilityID:1,
  ProjectName:'Promotional items',DateClose:'2027-02-03 18:00:00'})
 const load=(prior,n,items,records=projects)=>refresh(board,prior,at(n),async()=>typeof items==='number'?
  new Response(null,{status:items}):Response.json({success:1,payload:{projects:items}},{headers:{etag:'"one"'}}),
  undefined,records)
 const inspect=async(s,records=projects)=>{
  const q=await plan(combine([{...board,...s}],Date.parse(s.attempted)),{records:[]},votes,records,s.attempted)
  return projects.map(p=>q.jobs.filter(j=>j.project===p.id&&['check source','prepare'].includes(j.type)).map(j=>[j.type,j.statusChecks?.map(
   c=>[c.reason,c.missingSince,!!c.retained])]))
 }
 for(const swap of [false,true]){
  const [one,two]=swap?projects.toReversed():projects
  const rows=[]
  for(const p of [one,two]){
   const old=await load({items:[],read:0},0,[entry(p.code)])
   rows.push({...old.items[0],missingSince:now,label:'x'.repeat(48000)})
  }
  const prior={checked,attempted:checked,downloaded:checked,etag:'"prior"',items:[],read:0,
   missing:{items:rows,statusOnly:[[href,'OTHER',now]]}}
  const tied=await load(prior,1,304)
  assert.equal(tied.missing.overflow,1)
  assert.deepEqual(tied.missing.items.map(r=>r.id),[one.code])
  assert.deepEqual(tied.missing.statusOnly,[[href,two.code,now],[href,'OTHER',now]])
  const first=await load(tied,2,[entry(projects[0].code)])
  const repeated=await load(first,3,304)
  const outage=await load(repeated,4,503)
  for(const s of [first,repeated,outage]){
   const held=s===outage
   const [restored,missing]=await inspect(s)
   assert.deepEqual(missing,[['check source',[
    ['absent from listing',now,held],['verify issuer reference',null,held]]]])
   if(!held)assert.deepEqual(restored,[['prepare',undefined]])
  }
  const gone=await load(repeated,4,[entry('UNRELATED',220)])
  assert.deepEqual(await inspect(gone),[at(4),now].map(since=>
   [['check source',[['absent from listing',since,false]]]]))
  const records=[projects[0],{...projects[1],url:href+'9',links:[]}]
  const unlinked=await load(gone,5,304,records)
  assert.ok(!unlinked.missing.statusOnly?.some(([,id])=>id===projects[1].code))
  assert.deepEqual((await inspect(unlinked,records))[1],[['prepare',undefined]])
 }
})

test('a returning Bonfire status notice keeps its ownership warning beside a second reassigned route',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const boards=['bfmetra','bfutah'].map(key=>slots.find(b=>b.key===key))
 const routes=boards.map(b=>new URL('/opportunities/932',b.url).href)
 const active={...ref,stage:'Preparing',revision:5,due:'2027-03-01T12:00',url:routes[0],
  links:routes.concat(routes).map(url=>({url}))}
 const duplicate={...active,id:'ES-998',stage:'No bid',links:[]}
 const vote={id:active.id,revision:5,choice:'produce',sequence:19}
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const step=async(i,prior,n,code,label='Promotional items')=>{
  const b=boards[i]
  const response=async()=>typeof code==='number'?new Response(null,{status:code}):
   Response.json({success:1,payload:{projects:[{ProjectID:'932',ReferenceID:code,ProjectVisibilityID:1,
    ProjectName:label,DateClose:n===0?'2026-12-21 17:00:00':'2027-02-24 17:00:00'}]}},{headers:{etag:'"listing"'}})
  return {...b,...await refresh(b,prior||{items:[],read:0},at(n),response,undefined,[active,duplicate])}
 }
 const pair=async(prior,n,codes,label)=>Promise.all(boards.map((_,i)=>step(i,prior?.[i],n,codes[i],i?undefined:label)))
 const original=await pair(null,0,[ref.code,ref.code])
 const replaced=await pair(original,100,['FIRST','SECOND'])
 const swapped=await pair(replaced,101,['SECOND','FIRST'])
 const restored=await pair(swapped,102,[ref.code,'THIRD'],'Postponed promotional items')
 const repeated=await pair(restored,103,[304,304])
 const failed=await pair(repeated,104,[503,503])
 const check=async(rows,owners,decision=vote)=>{
  const time=rows[0].attempted
  const result=await plan(combine(rows,Date.parse(time)),{records:[]},[decision],owners,time)
  assert.ok(!result.jobs.some(j=>j.type==='prepare'||j.possibleExtension||j.project===duplicate.id))
  // A changed closing day has its own keyed listing review. It
  // must not create a second decision hold or duplicate that review.
  const keyed=result.jobs.filter(j=>j.project===active.id&&j.key)
  assert.equal(new Set(keyed.map(j=>j.key)).size,keyed.length)
  const jobs=result.jobs.filter(j=>j.project===active.id&&j.type==='check source')
  assert.equal(jobs.length,1)
  return jobs[0]
 }
 for(const rows of [restored,repeated,failed]){
  const job=await check(rows,[active,duplicate])
  assert.deepEqual(job,await check(rows.toReversed(),[duplicate,active]))
  const status=job.statusChecks.filter(c=>c.href===routes[0])
  assert.equal(status.length,1)
  assert.equal(status[0].reason,'verify issuer status')
  assert.equal(status[0].ambiguousOwner,true)
  assert.deepEqual(job.statusChecks.filter(c=>c.href===routes[1]).map(c=>[c.reason,c.missingSince]).sort(),
   [['absent from listing',at(100)],['verify issuer reference',null]])
  assert.ok(job.statusChecks.every(c=>!!c.retained===(rows===failed)))
  const html=bonfireChecks(job)
  assert.equal(html.split('href=').length,3)
  assert.match(html,/Verify Bonfire postings \(2\)/)
  assert.match(html,/Confirm the solicitation number/)
  for(const label of ['Review the issuer’s status notice','Check for duplicate project records','Check the original posting'])
   assert.equal(html.split(label).length,2)
  const revised=await check(rows,[{...active,revision:6}])
  assert.equal(revised.sequence,0)
  assert.equal(revised.revision,6)
  assert.doesNotMatch(bonfireChecks(revised),/duplicate project records/)
  assert.match(bonfireChecks(revised),/issuer’s status notice/)
 }
})

test('a compact Bonfire absence keeps duplicate ownership on its exact code through reassignment',async()=>{
 const href='https://metra.bonfirehub.com/opportunities/933'
 const project={...ref,url:href,links:[{url:href},{url:href}],stage:'Preparing',revision:6}
 const prior={...project,id:'ES-998',stage:'No bid',links:[]}
 const vote={id:project.id,choice:'produce',sequence:12,revision:5}
 const loss=[href,ref.code,'2026-12-19T10:00:00Z']
 const other=[href,'OTHER',now]
 const check=async(statusOnly,owners,stale=false,items=[])=>{
  const s={key:'bfmetra',format:'bonfire',status:'updated',read:items.length,items,checked:now,
   health:{lastSuccess:now,lastAttempt:now,condition:items.length?'current':'empty',stale},missing:{items:[],statusOnly}}
  const result=await plan([s],{records:[]},[vote],owners,now)
  const holds=result.jobs.filter(j=>j.type==='check source')
  assert.equal(holds.length,1)
  const [job]=holds
  assert.equal(job.sequence,0)
  assert.equal(job.revision,6)
  assert.equal(job.statusChecks.length,1)
  return job
 }
 for(const stale of [true,false]){
  const job=await check([other,loss,loss],[project,prior],stale)
  assert.deepEqual(job,await check([loss,other],[prior,project],stale))
  const [row]=job.statusChecks
  assert.equal(row.reason,'absent from listing')
  assert.equal(row.missingSince,loss[2])
  assert.equal(row.ambiguousOwner,true)
  assert.equal(!!row.retained,stale)
  const html=bonfireChecks(job)
  assert.match(html,/Check the original posting.*Check for duplicate project records.*First observed missing/)
  assert.equal(html.split('href=').length,2)
  const reassigned=await check([other],[project,prior],stale)
  assert.equal(reassigned.statusChecks[0].reason,'verify issuer reference')
  assert.doesNotMatch(bonfireChecks(reassigned),/duplicate project records/)
  const listing={id:project.code,href,kind:'Solicitation',label:'Promotional items',
   buyer:project.agency,due:'2027-01-04',groups:['Promotional products']}
  const restored=await check([loss,other],[project,prior],stale,[listing])
  assert.equal(restored.statusChecks[0].reason,'verify tracker match')
  assert.doesNotMatch(bonfireChecks(restored),/First observed missing/)
  const postponed=await check([loss],[project,prior],stale,[{...listing,label:'Postponed promotional items'}])
  assert.equal(postponed.statusChecks[0].reason,'verify issuer status')
  assert.equal(postponed.statusChecks[0].ambiguousOwner,true)
  const unique=await check([loss],[project,{...prior,url:href+'1'}],stale)
  assert.doesNotMatch(bonfireChecks(unique),/duplicate project records/)
 }
})

test('one Bonfire detail can need a reference check and a separate missing notice',()=>{
 const href='https://metra.bonfirehub.com/opportunities/932'
 const other='https://utah.bonfirehub.com/opportunities/932'
 const loss={href,reason:'absent from listing',ambiguousOwner:true,
  retained:true,missingSince:'2027-01-01T04:59:59Z'}
 const replacement={href,reason:'verify issuer reference'}
 const sibling={href:other,reason:'verify issuer status'}
 const render=statusChecks=>bonfireChecks({type:'check source',statusChecks})
 const rows=[replacement,loss,sibling,loss,{...replacement,reason:'internal'},{...loss,href:href+'#other'}]
 const prev=JSON.stringify(rows)
 const html=render(rows)
 assert.equal(JSON.stringify(rows),prev)
 assert.equal(html,render([sibling,loss,replacement]))
 assert.match(html,/Verify Bonfire postings \(2\)/)
 assert.equal(html.split('href=').length,3)
 const [metra,utah]=html.split('<li>').slice(1)
 assert.match(metra,/metra · 932/)
 assert.equal(metra.split('Check the original posting').length,2)
 const lines=metra.split('<br>')
 assert.equal(lines.length,2)
 const original=lines.find(s=>s.includes('Check the original posting'))
 assert.match(original,/duplicate project records.*First observed missing Dec 31, 2026.*Last saved copy/)
 const current=lines.find(s=>s.includes('Confirm the solicitation number'))
 assert.ok(current)
 assert.doesNotMatch(current,/First observed|Last saved|duplicate project/)
 assert.match(utah,/utah · 932.*issuer’s status notice/)
 assert.doesNotMatch(utah,/First observed|Last saved|duplicate project|original posting/)
 assert.doesNotMatch(html,/internal|#other/)
 const unique=render([{...loss,ambiguousOwner:false},replacement])
 assert.match(unique,/Verify Bonfire postings \(1\)/)
 assert.doesNotMatch(unique,/duplicate project records/)
 assert.match(unique,/First observed missing/)
 const returned=render([replacement])
 assert.doesNotMatch(returned,/original posting|missing|Last saved|<br>/)
 assert.match(returned,/Confirm the solicitation number/)
})

test('one failed Bonfire detail separates the posted status from a prior owner across two saved decisions',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const load=async(prior,n,code,title='Promotional items')=>({...board,...await refresh(board,prior||{read:0,items:[]},at(n),
  async()=>typeof code==='number'?new Response(null,{status:code}):Response.json({success:1,payload:{projects:[
   {ProjectID:'934',ReferenceID:code,ProjectName:title,ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'}
  ]}},{headers:{etag:'"sample"'}}))})
 const original=await load(null,0,ref.code)
 const href=original.items[0].href
 const old={...ref,url:href,stage:'Preparing',revision:3,links:[{url:href},{url:href}]}
 const current={...old,id:'ES-998',code:'NEW-934',revision:5}
 const duplicate={...current,id:'ES-997',stage:'No bid'}
 const records=[old,current,duplicate]
 const votes=[old,current].map(({id,revision},i)=>({id,revision,choice:'produce',sequence:31+i}))
 const replaced=await load(original,1,current.code,'Postponed promotional items')
 const same=await load(replaced,2,304)
 const failed=await load(same,3,503)
 const run=(s,receipts={},owners=records,choices=votes)=>plan(combine([s],Date.parse(s.attempted)),
  {records:[]},choices,owners,s.attempted,receipts)
 const holds=r=>r.jobs.filter(j=>j.type==='check source')
 const listings=r=>r.jobs.filter(j=>j.key)
 const initial=await run(replaced)
 const missing=listings(initial).find(j=>j.type==='missing')
 const alert=listings(initial).find(j=>j.type==='verify date')
 assert.equal(missing.project,old.id)
 assert.equal(alert.project,undefined)
 assert.notEqual(missing.key,alert.key)
 for(const row of [replaced,same,failed]){
  const result=await run(row)
  assert.equal(result.digest,(await run(row,{},records.toReversed(),votes.toReversed())).digest)
  assert.ok(!result.jobs.some(j=>j.type==='prepare'||j.project===duplicate.id))
  assert.equal(holds(result).length,2)
  const a=holds(result).find(j=>j.project===old.id)
  const b=holds(result).find(j=>j.project===current.id)
  assert.deepEqual([a.sequence,b.sequence],[31,32])
  assert.deepEqual(a.statusChecks.map(c=>c.reason).sort(),['absent from listing','verify issuer reference'])
  assert.equal(b.statusChecks.length,1)
  assert.equal(b.statusChecks[0].reason,'verify issuer status')
  assert.equal(b.statusChecks[0].ambiguousOwner,true)
  assert.doesNotMatch(bonfireChecks(a),/duplicate project records|issuer’s status notice/)
  assert.doesNotMatch(bonfireChecks(b),/First observed missing|Confirm the solicitation number/)
  for(const job of [a,b]){
   assert.ok(job.statusChecks.every(c=>c.href===href&&!!c.retained===(row===failed)))
   assert.equal(bonfireChecks(job).split('href=').length,2)
  }
  for(const [hide,keep] of [[missing,alert],[alert,missing]]){
   const partial=await run(row,{[hide.key]:'2027-01-02T00:00:00Z'})
   assert.deepEqual(holds(partial),holds(result))
   assert.deepEqual(listings(partial).map(j=>j.key),[keep.key])
  }
 }
 const clean=await load(failed,4,current.code)
 const resumed=await run(clean,{},[old,current])
 assert.equal(holds(resumed).length,1)
 assert.equal(holds(resumed)[0].project,old.id)
 assert.equal(resumed.jobs.find(j=>j.type==='prepare').project,current.id)
})

test('an off-filter Bonfire cancellation survives an outage and reassignment without transferring a decision',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const b=slots.find(x=>x.key==='bfmetra')
 const href='https://metra.bonfirehub.com/opportunities/937'
 const a={...ref,url:href,links:[{url:href}],stage:'Preparing',revision:8}
 const other={...a,id:'ES-998',code:'NEXT-937',revision:4}
 const owners=[a,other]
 const votes=owners.map(({id,revision},i)=>({id,revision,choice:'produce',sequence:41+i}))
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const item=(p,title='Cancelled')=>({ProjectID:'937',ProjectName:title,ReferenceID:p.code,
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const load=async(prior,n,body,records=owners)=>({...b,...await refresh(b,prior||{read:0,items:[]},at(n),
  async()=>typeof body==='number'?new Response(null,{status:body}):
   Response.json({success:1,payload:{projects:body}},{headers:{etag:'"sample"'}}),undefined,records)})
 const run=(s,records=owners,choices=votes)=>plan(combine([s],Date.parse(s.attempted)),
  {records:[]},choices,records,s.attempted)
 const open=await load(null,0,[item(a,'Promotional items')])
 assert.equal(open.items[0].href,href)
 const alert=await load(open,1,[item(a),{...item(other),ProjectID:'999'}])
 const confirmed=await load(alert,2,304)
 const failed=await load(confirmed,3,503)
 const swapped=await load(failed,4,[item(other,'Withdrawn')])
 const conflict=await load(swapped,5,[item(other),item(other,'Promotional items')])
 assert.equal(conflict.failure,'layout')
 for(const s of [alert,confirmed,failed,swapped,conflict]){
  const current=s===swapped||s===conflict?other:a
  const jobs=(await run(s)).jobs
  assert.deepEqual(s.items,[])
  assert.equal(jobs.length,2)
  for(const [i,p] of owners.entries()){
   const j=jobs.find(x=>x.project===p.id)
   assert.equal(j.type,'check source')
   assert.equal(j.sequence,41+i)
   const reasons=j.statusChecks.map(r=>r.reason).sort()
   assert.deepEqual(reasons,current===p?['verify issuer status']:p===a?
    ['absent from listing','verify issuer reference']:['verify issuer reference'])
   assert.ok(j.statusChecks.every(r=>r.href===href&&!!r.retained===!!s.failure))
  }
  assert.deepEqual((await run(s,owners.toReversed(),votes.toReversed())).jobs,jobs)
  assert.doesNotMatch(JSON.stringify(s.missing),/ES-99|produce|Cancelled|Withdrawn|opportunities\/999/)
 }
 const clean=await load(conflict,6,[item(other,'Promotional items')])
 const jobs=(await run(clean)).jobs
 assert.deepEqual(jobs.filter(j=>j.type==='prepare').map(j=>j.project),[other.id])
 assert.ok(jobs.find(j=>j.project===a.id).statusChecks.every(r=>r.reason!=='verify issuer status'))
 const revised=await run(clean,[a,{...other,revision:5}])
 assert.ok(!revised.jobs.some(j=>j.type==='prepare'))
})

test('Bonfire status headlines stay out of open directory listings on their own route',()=>{
 const href='https://metra.bonfirehub.com/opportunities/937'
 const p={...ref,stage:'Preparing',url:href,choice:'produce'}
 for(const label of ['Cancelled','Re-opened promotional items','Withdrawn']){
  const rows=[[p.code,label,p.agency,'2027-01-04',href,0,'',''],
   [p.code,'Promotional items',p.agency,'2027-01-04',href+'1',1,'','']]
  for(const tracker of [[],[p]]){
   const result=prepare({tracker,blocks:[{key:'bfmetra',state:'IL',name:'Metra',rows}]},new Date(now))
   assert.equal(result.find(r=>r.url===href).phase,'Verify date')
   assert.equal(result.find(r=>r.url===href+'1').phase,'Open')
   assert.equal(result.find(r=>r.url===href+'1').project,undefined)
   const history=prepare({tracker:[],blocks:[{key:'bfmetra',state:'IL',name:'Metra',rows}]},new Date('2027-01-06T17:00Z'))
   assert.ok(history.every(r=>r.phase==='Expired'))
  }
 }
})

test('a linked Bonfire notice outside screening is present until its own first absence, even under pressure',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const b=slots.find(x=>x.key==='bfmetra')
 const href='https://metra.bonfirehub.com/opportunities/932'
 const a={...ref,url:href,links:[{url:href},{url:href}],stage:'Preparing',revision:9}
 const other={...a,id:'ES-998',code:'NEXT-932',revision:5}
 const idle={...a,id:'ES-997',code:'OLD-932',url:href+'0',links:[],parked:true}
 const owners=[a,other,idle]
 const votes=[a,other].map(({id,revision},i)=>({id,revision,choice:'produce',sequence:51+i}))
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const entry=(p,title='Bridge inspection',n='932')=>({ProjectID:n,ProjectName:title,ReferenceID:p.code,
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const load=async(prior,n,body,records=owners)=>({...b,...await refresh(b,prior||{read:0,items:[]},at(n),
  async()=>typeof body==='number'?new Response(null,{status:body}):
   Response.json({success:1,payload:{projects:body}},{headers:{etag:'"body"'}}),undefined,records)})
 const run=async(s,records=owners,choices=votes)=>(await plan(combine([s],Date.parse(s.attempted)),
  {records:[]},choices,records,s.attempted)).jobs
 const open=await load(null,0,[entry(a,'Promotional items')])
 const alert=await load(open,1,[entry(a,'Cancelled')])
 const present=await load(alert,2,[entry(a),entry(idle,'Cancelled','9320'),entry(other,'Withdrawn','123')])
 const confirmed=await load(present,3,304)
 const outage=await load(confirmed,4,503)
 for(const s of [present,confirmed,outage]){
  assert.equal(s.failure,s===outage?'HTTP 503':undefined)
  assert.deepEqual(s.items,[])
  assert.deepEqual(s.missing.items,[])
  assert.doesNotMatch(JSON.stringify(s.missing),/OLD-932|opportunities\/123|Bridge|ES-99/)
  const jobs=await run(s)
  assert.equal(jobs.length,2)
  const exact=jobs.find(j=>j.project===a.id)
  assert.deepEqual(exact.statusChecks.map(c=>[c.reason,c.missingSince,!!c.retained]),
   [['verify listing scope',null,s===outage]])
  assert.match(bonfireChecks(exact),/outside the product filter/)
  assert.doesNotMatch(bonfireChecks(exact),/No longer listed|status notice/)
  assert.deepEqual(jobs.find(j=>j.project===other.id).statusChecks.map(c=>c.reason),['verify issuer reference'])
  assert.deepEqual(jobs,await run(s,owners.toReversed(),votes.toReversed()))
 }
 const switched=await load(outage,5,[entry(other,'Cancelled')])
 const gone=await load(switched,6,[])
 const repeated=await load(gone,7,304)
 for(const s of [gone,repeated]){
  assert.deepEqual(s.missing.statusOnly,[[href,a.code,at(5)],[href,other.code,at(6)]])
  for(const job of await run(s))assert.deepEqual(job.statusChecks.map(c=>c.missingSince),[at(job.project===a.id?5:6)])
 }
 const moved={...a,revision:10,url:href+'8',links:[]}
 const revised=await load(repeated,8,304,[moved,other])
 assert.deepEqual(revised.missing.statusOnly,[[href,other.code,at(6)]])
 assert.ok(!(await run(revised,[moved,other])).some(j=>j.project===a.id&&j.statusChecks))
 const old={...open.items[0],label:'x'.repeat(97000),missingSince:now}
 const crowded=await load({...open,items:[],missing:{items:[old]}},1,[entry(a)])
 assert.equal(crowded.missing.overflow,0)
 assert.deepEqual(crowded.missing.items,[])
 assert.deepEqual((await run(crowded)).find(j=>j.project===a.id).statusChecks.map(c=>c.reason),['verify listing scope'])
})

test('Bonfire conditional checks cannot skip a newly linked or relinked public notice',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(x=>x.key==='bfmetra')
 const href='https://metra.bonfirehub.com/opportunities/802'
 const p={...ref,stage:'Preparing',revision:9,url:href,links:[{url:href}]}
 const off={...p,parked:true}
 const foreign={...p,url:href.replace('metra','utah'),links:[]}
 const at=n=>new Date(Date.parse(now)+n*3*3600000).toISOString()
 for(const [title,reason] of [['Cancelled','verify issuer status'],['Bridge replacement','verify listing scope']]){
  const entry=(id,name)=>({ProjectID:id,ReferenceID:id==='802'?p.code:'OTHER',ProjectVisibilityID:1,
   ProjectName:name,DateClose:'2027-01-04 17:00:00'})
  const projects=[entry('802',title),entry('803','Withdrawn')]
  const load=async(prior,n,records,conditional)=>{
   const calls=[]
   const result=await refresh(board,prior,at(n),async(url,{headers})=>{
    calls.push([url,headers['If-None-Match']])
    return headers['If-None-Match']?new Response(null,{status:304}):
     Response.json({success:1,payload:{projects}},{headers:{etag:'"same"'}})
   },undefined,records)
   assert.deepEqual(calls,[[board.url,conditional?'"same"':undefined]])
   assert.equal(result.failure,undefined)
   assert.doesNotMatch(JSON.stringify(result.missing),/OTHER|803|Bridge|ES-999/)
   return {...board,...result}
  }
  const first=await load(null,0,[off],false)
  const idle=await load(first,1,[off,foreign],true)
  assert.doesNotMatch(JSON.stringify(idle.missing),/802/)
  const active=await load(idle,2,[p],false)
  const same=await load(active,3,[p,foreign],true)
  const dropped=await load(same,4,[off],true)
  assert.doesNotMatch(JSON.stringify(dropped.missing),/802/)
  const returned=await load(dropped,5,[p],false)
  for(const s of [active,same,returned]){
   const q=await plan(combine([s],Date.parse(s.checked)),{records:[]},
    [{id:p.id,revision:p.revision,choice:'produce',sequence:4}],[p],s.checked)
   assert.deepEqual(q.jobs.find(j=>j.project===p.id).statusChecks.map(c=>[c.reason,c.missingSince]),[[reason,null]])
   assert.deepEqual(s.items,[])
  }
 }
})

test('a relink during a partial Bonfire outage cannot claim absence or clear an independent exact loss',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(s=>s.key==='bfmetra')
 const base='https://metra.bonfirehub.com/opportunities/'
 const a=base+'750',b=base+'751'
 const prior={...ref,stage:'Preparing',revision:1,url:a,links:[]}
 const p={...prior,revision:2,links:[{url:b},{url:b},{url:b+'?other'},{url:b.replace('metra','utah')}]}
 const entry=(id,title,code=p.code)=>({ProjectID:id,ProjectName:title,ReferenceID:code,
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const unrelated=entry(752,'Road engineering','UNRELATED')
 const hidden=entry(751,'Withdrawn')
 const at=n=>new Date(Date.parse(now)+n*3*3600000).toISOString()
 const load=async(old,n,response,record)=>{
  let calls=0
  const result=await refresh(board,old,at(n),async(url,{headers})=>{
   calls++
   assert.equal(url,board.url)
   if(n===2)assert.equal(headers['If-None-Match'],undefined)
   return response instanceof Response?response:
    Response.json({success:1,payload:{projects:response}},{headers:{etag:'"v"'}})
  },undefined,[record])
  assert.equal(calls,1)
  assert.doesNotMatch(JSON.stringify(result.missing),/UNRELATED|Road engineering|ES-999/)
  return {...board,...result}
 }
 const job=async(s,person=p,choice='produce')=>{
  const q=await plan(combine([s],Date.parse(s.attempted)),{records:[]},
   [{id:person.id,revision:person.revision,choice,sequence:42}],[person],s.attempted)
  return q.jobs.find(j=>j.project===person.id)
 }
 const start=await load(null,0,[entry(750,'Cancelled'),hidden,unrelated],prior)
 const lost=await load(start,1,[hidden,unrelated],prior)
 assert.deepEqual(lost.missing.statusOnly,[[a,p.code,at(1)]])
 const compact=j=>j.statusChecks.map(c=>[c.href,c.reason,c.missingSince,!!c.retained]).sort()
 for(const response of [new Response(null,{status:503}),new Response(null,{status:304}),
  Response.json({success:1,payload:{projects:[hidden,hidden]}})]){
  const failed=await load(lost,2,response,p)
  assert.ok(failed.failure)
  assert.deepEqual(failed.missing,lost.missing)
  const held=await job(failed)
  assert.deepEqual(compact(held),[[a,'absent from listing',at(1),true],[b,'verify listing visibility',null,true]])
  assert.equal(held.sequence,42)
  assert.equal(held.type,'check source')
  assert.equal(bonfireChecks(held).split('First observed missing').length,2)
  assert.match(bonfireChecks(held),/saved results do not establish visibility/i)
  assert.deepEqual(held,await job(failed,{...p,links:p.links.toReversed()}))
  assert.equal(await job(failed,p,'pass'),undefined)
  assert.deepEqual(compact(await job(failed,prior)),[[a,'absent from listing',at(1),true]])
  const only=await job(failed,{...p,url:b,links:[]})
  assert.deepEqual(compact(only),[[b,'verify listing visibility',null,true]])
  assert.doesNotMatch(bonfireChecks(only),/No longer listed|First observed missing|issuer’s status notice/)
  const changed=await load(failed,3,[entry(751,'Cancelled','DIFFERENT'),unrelated],p)
  assert.deepEqual(compact(await job(changed)),[[a,'absent from listing',at(1),false],[b,'verify issuer reference',null,false]])
  const recovered=await load(changed,4,[entry(750,'Promotional items'),hidden,unrelated],p)
  assert.deepEqual(compact(await job(recovered)),[[b,'verify issuer status',null,false]])
 }
})

test('a second Bonfire outage retains exact losses, status and competing owners at capacity',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const url='https://metra.bonfirehub.com/opportunities/780'
 const first={...ref,stage:'Preparing',revision:1,url,links:[]}
 const later={...first,id:'ES-998',code:'NEW-780'}
 const duplicate={...later,id:'ES-997',links:[{url}]}
 const records=[first,later,duplicate]
 const choices=records.map(({id,revision},i)=>({id,revision,sequence:i+1,choice:i===2?'pass':'produce'}))
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const entry=(p,name)=>({ProjectID:780,ProjectName:name,ReferenceID:p.code,
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const headers=[]
 const load=(prev,n,body)=>refresh(board,prev,at(n),async(u,options)=>{
  assert.equal(u,board.url)
  headers.push(options.headers)
  return typeof body==='number'?new Response(null,{status:body}):
   Response.json({success:1,payload:{projects:body}},{headers:{etag:'"v"'}})
 },undefined,records)
 const inspect=async(s,retained)=>{
  const check=async list=>(await plan(combine([{...board,...s}],Date.parse(s.attempted)),
   {records:[]},choices,list,s.attempted)).jobs
  const jobs=await check(records)
  assert.deepEqual(jobs,await check(records.toReversed()))
  assert.equal(jobs.length,2)
  assert.ok(jobs.every(j=>j.type==='check source'&&j.project!==duplicate.id))
  const reasons=p=>jobs.find(j=>j.project===p.id).statusChecks.map(c=>
   [c.reason,c.missingSince,!!c.retained,!!c.ambiguousOwner])
  assert.deepEqual(reasons(first),[['absent from listing',at(2),retained,false],['verify issuer reference',null,retained,false]])
  assert.deepEqual(reasons(later),[['verify issuer status',null,retained,true]])
 }
 const seen=await load({items:[],read:0},0,[entry(first,'Bridge inspection')])
 const failed=await load(seen,1,503)
 const restored=await load(failed,2,[entry(later,'Withdrawn')])
 assert.deepEqual(restored.missing.statusOnly,[[url,first.code,at(2)]])
 await inspect(restored,false)
 const tight={...restored,changes:[{at:at(2),added:[],revised:[]}]}
 tight.changes[0].added.push('x'.repeat(114994-Buffer.byteLength(JSON.stringify(tight))))
 const saved=structuredClone(tight)
 const crowded=await load(tight,3,304)
 assert.equal(crowded.failure,'capacity')
 assert.deepEqual(tight,saved)
 const down=await load(crowded,4,503)
 for(const s of [crowded,down]){
  assert.deepEqual(s.missing,restored.missing)
  assert.equal(s.checked,at(2))
  await inspect(s,true)
 }
 const back=await load(down,5,[entry(first,'Road construction')])
 assert.equal(back.failure,undefined)
 assert.deepEqual(back.missing.statusOnly,[[url,later.code,at(5)]])
 assert.deepEqual(back.missing.outsideScreen,[[url,first.code]])
 assert.deepEqual(headers,[{},{'If-None-Match':'"v"'},{},{'If-None-Match':'"v"'},{},{}])
 // The new reference is unrelated to either decision. Its later
 // disappearance is only fallback evidence, never a newer date for
 // the exact losses. Keep both while the source is unavailable.
 const unknown={...first,code:'THIRD-780'}
 const overflow=await load(back,6,[entry(unknown,'Road construction')])
 assert.equal(overflow.failure,'capacity')
 assert.deepEqual(overflow.missing,back.missing)
 assert.equal(overflow.checked,at(5))
 // Repeat without the synthetic change-history padding. Only an
 // accepted full snapshot can record this additional loss.
 const outside=await load({...back,changes:[]},6,[entry(unknown,'Road construction')])
 const unrelated={...entry(unknown,'Bridge inspection'),ProjectID:781}
 const absent=await load(outside,7,[unrelated])
 const outage=await load(absent,8,503)
 const replacement=await load(outage,9,[entry({...first,code:'FOURTH-780'},'Bridge repairs')])
 const again=await load(replacement,10,[unrelated])
 const losses=[[url,first.code,at(6)],[url,later.code,at(5)]]
 for(const [result,fallback] of [[absent,[url,unknown.code,at(7)]],[outage,[url,unknown.code,at(7)]],
   [replacement,null],[again,[url,'FOURTH-780',at(10)]]]){
  assert.deepEqual(result.missing.statusOnly,[...losses,...(fallback?[fallback]:[])].sort())
  for(const list of [records,records.toReversed()]){
   const {jobs}=await plan(combine([{...board,...result}],Date.parse(result.attempted)),
    {records:[]},choices,list,result.attempted)
   assert.equal(jobs.length,2)
   for(const [i,p] of [first,later].entries()){
    const j=jobs.find(job=>job.project===p.id)
    assert.equal(j.type,'check source')
    const reasons=j.statusChecks.map(c=>[c.reason,c.missingSince,!!c.ambiguousOwner,!!c.retained])
    const expected=[['absent from listing',losses[i][2],i===1,result===outage]]
    if(!fallback)expected.push(['verify issuer reference',null,false,false])
    assert.deepEqual(reasons,expected)
   }
  }
 }
 assert.deepEqual(headers.slice(6),[{'If-None-Match':'"v"'},{'If-None-Match':'"v"'},{'If-None-Match':'"v"'},{},{},{'If-None-Match':'"v"'}])
})

test('a full Bonfire recovery can discard the optional validator without losing revision history or status',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(x=>x.key==='bfmetra')
 const url='https://metra.bonfirehub.com/opportunities/780'
 const first={...ref,code:'OLD-780',stage:'Preparing',revision:1,url,links:[]}
 const later={...first,id:'ES-998',code:'NEW-780'}
 const records=[first,later]
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const entry=(i,title,code='SUPPLY-'+i)=>({ProjectID:i,ProjectName:title,ReferenceID:code,
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const fits=(n,start=0)=>Array.from({length:n},(_,i)=>entry(i+start+1000,
  'Printed drawstring bags and embroidered uniforms for field operations lot '+(i+start)))
 const requests=[]
 const load=(prev,n,projects,etag)=>refresh(board,prev,at(n),async(u,options)=>{
  assert.equal(u,board.url)
  requests.push(options.headers)
  return Response.json({success:1,payload:{projects}},{headers:etag?{etag}:{}})
 },undefined,records)
 const prior=await load({items:[],read:0},0,[entry(780,'Road repairs',first.code),...fits(120)])
 const next=await load(prior,1,[entry(780,'Cancelled',later.code),...fits(120,50)])
 const body=[entry(780,'Withdrawn',later.code),...fits(209,80)]
 for(const row of body.slice(1,3))row.ProjectName+=' with separate packaging by delivery location'
 const tag='"'+('0123456789abcdef'.repeat(10))+'"'
 const full=await load(next,2,[...body,...fits(1,289)],tag)
 assert.equal(full.failure,'capacity')
 assert.deepEqual(full.missing,next.missing)
 assert.equal(full.checked,at(1))
 const saved=structuredClone(full)
 const expected=await load(full,3,body)
 const bytes=x=>Buffer.byteLength(JSON.stringify(x))
 assert.ok(bytes(expected)<=115000&&bytes({...expected,etag:tag,downloaded:at(3)})>115000)
 const back=await load(full,3,body,tag)
 assert.deepEqual(full,saved)
 assert.equal(back.failure,undefined)
 assert.deepEqual(back,expected)
 assert.deepEqual([back.checked,back.items.length,back.missing.items.length,back.changes.length],[at(3),209,80,3])
 assert.deepEqual(back.missing.statusOnly,[[url,first.code,at(1)]])
 assert.deepEqual(back.missing.statusNotices,[[url,later.code]])
 const small=await load(back,4,body.slice(0,21),'"small"')
 assert.equal(small.etag,'"small"')
 assert.equal(small.downloaded,at(4))
 assert.deepEqual(requests,Array(6).fill({}))
})

test('a Bonfire validator belongs to one committed board and directory through recovery and reassignment',async t=>{
 const {boardObject,slots}=await import('../src/network.js')
 const b=slots.find(s=>s.key==='bfmetra')
 const k='board:'+b.key,d='dir:'+b.key
 const request=()=>boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
 const at=n=>new Date(Date.parse(now)+8*n*3600000).toISOString()
 let stamp,reply,fail=false
 const calls=[],writes=[]
 const db=new Map([[k,{read:0,items:[]}],[d,{rows:[]}]])
 const store={
  get:key=>structuredClone(Array.isArray(key)?new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?
   {attempted:stamp}:db.get(x)])):db.get(key)),
  put:batch=>{
   assert.deepEqual(Object.keys(batch).sort(),[k,d])
   assert.equal(batch[k].checked,batch[d].checked)
   writes.push(structuredClone(batch))
   if(fail)throw Error('interrupted')
   for(const [key,value] of Object.entries(batch))db.set(key,structuredClone(value))
  }
 }
 t.mock.method(Date,'now',()=>Date.parse(stamp))
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,b.url)
  calls.push(options.headers['If-None-Match'])
  return reply()
 })
 const fits=(n,start=0)=>Array.from({length:n},(_,i)=>({ProjectID:i+start+1000,
  ProjectName:'Printed drawstring bags and embroidered uniforms for field operations lot '+(i+start),
  ReferenceID:'SUPPLY-'+(i+start+1000),ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'}))
 const run=async(n,projects,tag='"v1"')=>{
  stamp=at(n)
  reply=()=>projects?Response.json({success:1,payload:{projects}},{headers:{etag:tag}}):new Response(null,{status:304})
  const count=calls.length
  if(fail)await assert.rejects(request(),/Board batch incomplete/)
  else assert.equal((await request()).status,204)
  assert.equal(calls.length,count+1)
  assert.equal(writes.length,calls.length)
  return db.get(k)
 }
 const initial=await run(0,fits(120))
 const next=await run(1,fits(120,50))
 assert.equal(next.missing.items.length,50)
 const snapshot=structuredClone(db)
 const big=fits(209,80)
 for(const row of big.slice(0,3))row.ProjectName+=' with separate packaging by delivery location'
 const large='"'+'x'.repeat(160)+'"'
 fail=true
 await run(2,big,large)
 assert.deepEqual(db,snapshot)
 fail=false
 const recovered=await run(3,big,large)
 assert.equal(recovered.failure,undefined)
 assert.equal(recovered.items.length,209)
 assert.equal(recovered.missing.items.length,80)
 assert.equal(recovered.changes.length,3)
 assert.equal(recovered.etag,undefined)
 assert.equal(recovered.bonfirePairSha256,undefined)
 assert.deepEqual(writes[2][k].changes.slice(1),recovered.changes.slice(1))
 assert.equal(db.get(d).rows.filter(r=>!r[6]).length,209)
 const compact=await run(4,big.slice(0,21),'"v2"')
 assert.match(compact.bonfirePairSha256,/^[a-f0-9]{64}$/)
 const reused=await run(5,null)
 assert.equal(reused.unchanged,true)
 assert.notEqual(reused.bonfirePairSha256,compact.bonfirePairSha256)
 assert.deepEqual(reused.changes,compact.changes)
 const current=structuredClone(db)
 const changed=structuredClone(big.slice(0,21))
 changed[0].ReferenceID='NEW-1080'
 for(const damage of [()=>delete db.get(k).bonfirePairSha256,
  ()=>db.get(d).rows[0][1]='Unrelated title',()=>db.get(d).omitted++,
  ()=>db.get(k).changes.pop(),()=>db.get(k).missing.items.pop(),()=>db.get(k).items[0].label='Replaced']){
  for(const [key,value] of current)db.set(key,structuredClone(value))
  damage()
  const result=await run(6,changed,'"v3"')
  assert.equal(calls.at(-1),undefined)
  assert.equal(result.items[0].id,'NEW-1080')
  assert.equal(db.get(d).rows.find(r=>!r[6]&&r[4]===result.items[0].href)[0],'NEW-1080')
  assert.match(result.bonfirePairSha256,/^[a-f0-9]{64}$/)
 }
 assert.deepEqual(calls.slice(0,6),[undefined,initial.etag,next.etag,next.etag,undefined,'"v2"'])
 assert.doesNotMatch(JSON.stringify(combine([{...b,...db.get(k)}],Date.parse(stamp),true)),/bonfirePairSha256/)
 // Model a valid old seal on a clipped title. The unchanged
 // response bytes now need the new parser, only once.
 const long={...fits(1)[0],ProjectName:'Printed uniforms '+'x'.repeat(150)}
 db.set(k,{read:0,items:[]})
 db.set(d,{rows:[]})
 const legacy=await run(7,[long])
 const directory=db.get(d)
 assert.equal(directory.rows.find(r=>!r[6])[1].length,145)
 const {createHash}=await import('node:crypto')
 legacy.bonfirePairSha256=createHash('sha256').update(JSON.stringify([
  'bonfire-pair-v1',b.fips,b.name,b.state,legacy.confirmedUrl,b.key,b.url,
  legacy.checked,legacy.downloaded,legacy.etag,legacy.read,legacy.items,legacy.missing,legacy.changes,
  directory.checked,directory.rows,directory.omitted,directory.mdPaths])).digest('hex')
 const full=await run(8,[{...long,ProjectName:long.ProjectName+' Withdrawn'}])
 assert.equal(calls.at(-1),undefined)
 assert.match(db.get(d).rows.find(r=>!r[6])[1],/Withdrawn/)
 assert.equal((await run(9,null)).unchanged,true)
 assert.equal(calls.at(-1),full.etag)
})

test('a Bonfire status losing its last owner leaves no visibility claim on a later relink',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const url='https://metra.bonfirehub.com/opportunities/780'
 const owner={...ref,stage:'Preparing',revision:1,url,links:[]}
 const successor={...owner,id:'ES-998',code:'NEW-780'}
 const other={...owner,id:'ES-996',code:'SECOND',url:url.slice(0,-1)+'1'}
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const entry=(p,id)=>({ProjectID:id,ReferenceID:p.code,ProjectName:'Withdrawn',
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const rows=[entry(owner,780),entry(other,781)]
 const requests=[]
 const run=(prev,n,records,body)=>refresh(board,prev,at(n),async(u,options)=>{
  assert.equal(u,board.url)
  requests.push(options.headers['If-None-Match'])
  return typeof body==='number'?new Response(null,{status:body}):
   Response.json({success:1,payload:{projects:body}},{headers:{etag:'"v"'}})
 },undefined,records)
 const all=[owner,successor,other]
 const first=await run({read:0,items:[]},0,all,rows)
 const second=await run(first,1,all,[entry(successor,780),rows[1]])
 assert.deepEqual(second.missing.statusOnly,[[url,owner.code,at(1)]])
 const tight={...second,changes:[{at:at(1),added:[],revised:[]}]}
 tight.changes[0].added.push('x'.repeat(114994-Buffer.byteLength(JSON.stringify(tight))))
 const saved=structuredClone(tight)
 const dropped=await run(tight,2,[other],304)
 assert.deepEqual(tight,saved)
 assert.equal(dropped.unchanged,true)
 assert.deepEqual(dropped.missing.statusNotices,[[other.url,other.code]])
 assert.equal(dropped.missing.statusOnly,undefined)
 assert.ok(Buffer.byteLength(JSON.stringify(dropped))<=115000)
 const failed=await run(dropped,3,all,503)
 assert.deepEqual(failed.missing,dropped.missing)
 assert.equal(failed.checked,at(2))
 const back=await run(failed,4,all.toReversed(),rows)
 assert.equal(back.failure,undefined)
 assert.deepEqual(back.missing.statusNotices,[[url,owner.code],[other.url,other.code]])
 assert.equal(back.missing.statusOnly,undefined)
 assert.deepEqual(requests,[undefined,'"v"','"v"',undefined,undefined])
})

for(const shared of [false,true])test(shared?
 'a second code keeps a Bonfire route through expiry, an off-filter replacement and interrupted writes':
 'losing the last Bonfire link cannot retire a committed alert until both writes land',async t=>{
 const {snapshot}=await import('../src/pipeline.js')
 const {boardObject,slots}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra'),k='board:'+board.key,d='dir:'+board.key
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const url=n=>'https://metra.bonfirehub.com/opportunities/'+n
 const owner=(n,code,id)=>({...ref,id,code,stage:'Preparing',revision:1,url:url(n),links:[]})
 const a=owner(781,'FIRST','ES-999'),b=owner(782,'SECOND','ES-998')
 const next=owner(783,a.code,a.id)
 next.due='2026-12-22T10:00'
 let etag='"v"'
 const records=[a,b],db=new Map([[k,{read:0,items:[]}],[d,{rows:[]}]])
 t.mock.property(snapshot,'records',records)
 let stamp,body,interrupt
 const reads=[],writes=[],requests=[]
 const store={
  get:key=>{
   if(Array.isArray(key))return structuredClone(new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?
    {attempted:stamp}:db.get(x)])))
   reads.push(key)
   return structuredClone(db.get(key))
  },
  put:batch=>{
   assert.deepEqual(Object.keys(batch).sort(),[k,d])
   assert.equal(batch[k].checked,batch[d].checked)
   writes.push(structuredClone(batch))
   if(interrupt)throw Error('interrupted')
   for(const key of [k,d])db.set(key,structuredClone(batch[key]))
  }
 }
 t.mock.method(Date,'now',()=>Date.parse(stamp))
 t.mock.method(globalThis,'fetch',async(u,{headers})=>{
  assert.equal(u,board.url)
  requests.push(headers['If-None-Match'])
  if(body===503)return new Response(null,{status:503})
  return body?Response.json({success:1,payload:{projects:body}},{headers:{etag}}):new Response(null,{status:304})
 })
 const entry=(ProjectID,ReferenceID)=>({ProjectID,ReferenceID,ProjectName:'Withdrawn',
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const run=async(n,projects,conditional,failed=false)=>{
  stamp=at(n)
  body=projects
  interrupt=failed
  const prior=structuredClone(db)
  const request=boardObject(new Request('https://boards.internal/'+board.shard,{method:'POST'}),store)
  if(failed){
   await assert.rejects(request,e=>e.errors?.length===1&&e.errors[0].message==='interrupted')
   assert.deepEqual(db,prior)
  }else assert.equal((await request).status,204)
  assert.deepEqual(reads.splice(0),[d])
  assert.deepEqual(requests.splice(0),[conditional?prior.get(k).etag:undefined])
  assert.equal(writes.length,n+1)
  return writes[n][k].missing
 }
 const first=entry(781,a.code),reassigned=entry(782,'NEW'),relocated=entry(783,next.code)
 await run(0,[first,entry(782,b.code)],false)
 const changed=await run(1,[first,reassigned],true)
 const original=[[b.url,b.code,at(1)]]
 assert.deepEqual(changed.statusOnly,original)
 records.shift()
 const staged=await run(2,null,true,true)
 assert.deepEqual(staged.statusNotices,[[b.url,'NEW']])
 assert.deepEqual(db.get(k).missing,changed)
 const removed=await run(3,null,true)
 assert.deepEqual(removed.statusNotices,staged.statusNotices)
 assert.deepEqual(removed.statusOnly,original)
 records.push(next)
 if(shared)records.push(owner(783,'OTHER','ES-997'))
 const back=await run(4,[first,reassigned,relocated],false)
 assert.deepEqual(back.statusNotices,[[b.url,'NEW'],[next.url,next.code]])
 assert.deepEqual(back.statusOnly,original)
 assert.deepEqual(await run(5,null,true),back)
 assert.deepEqual(db.get(d).rows.filter(r=>!r[6]).map(r=>r[4]).sort(),[a.url,b.url,next.url])
 // The new ETag has not been committed at the time the owner
 // expires. The other project's absence began on the first change.
 etag='"v2"'
 const latest=[reassigned,entry(783,'OTHER')]
 const interrupted=await run(6,latest,true,true)
 assert.deepEqual(interrupted.statusNotices,[[b.url,'NEW'],[next.url,'OTHER']])
 assert.deepEqual(interrupted.statusOnly,[...original,[next.url,next.code,at(6)]])
 assert.equal(writes[6][k].etag,etag)
 assert.equal(db.get(k).etag,'"v"')
 assert.deepEqual(db.get(k).missing,back)
 if(shared){
  // The second owner was added before the interrupted capture. Only
  // that code survives the expiry, and the new body is not a notice.
  etag='"v3"'
  const out=[reassigned,{...entry(783,'OTHER'),ProjectName:'Bridge inspection'}]
  const proposed=await run(7,out,false,true)
  assert.deepEqual(proposed.statusNotices,[[b.url,'NEW']])
  assert.deepEqual(proposed.outsideScreen,[[next.url,'OTHER']])
  assert.deepEqual(proposed.statusOnly,original)
  assert.equal(db.get(k).etag,'"v"')
  assert.deepEqual(db.get(k).missing,back)
  assert.deepEqual(await run(8,out,false),proposed)
  assert.equal(db.get(k).etag,etag)
  assert.deepEqual(await run(9,null,true),proposed)
  assert.deepEqual(db.get(d).rows.filter(r=>!r[6]).map(r=>r[4]).sort(),[b.url,next.url])
  etag='"v4"'
  const lost=await run(10,[reassigned],true)
  assert.equal(lost.outsideScreen,undefined)
  assert.deepEqual(lost.statusOnly,[...original,[next.url,'OTHER',at(10)]])
  assert.deepEqual(await run(11,null,true),lost)
  etag='"v5"'
  assert.deepEqual(await run(12,out,true),proposed)
  // A failed paired write must not consume either the validator or
  // a missing sibling while a single reference is coming back.
  etag='"v6"'
  const both=await run(13,[reassigned],true)
  assert.deepEqual(both.statusOnly,[...original,[next.url,'OTHER',at(13)]])
  assert.deepEqual(await run(14,null,true),both)
  etag='"v7"'
  const partial=[entry(782,b.code)]
  const candidate=await run(15,partial,true,true)
  assert.equal(db.get(k).etag,'"v6"')
  assert.deepEqual(db.get(k).missing,both)
  assert.deepEqual(candidate.statusOnly,[[next.url,'OTHER',at(13)]])
  assert.deepEqual(await run(16,partial,false),candidate)
  assert.equal(db.get(k).etag,etag)
  assert.deepEqual(await run(17,null,true),candidate)
  assert.deepEqual(db.get(d).rows.filter(r=>!r[6]).map(r=>[r[0],r[4]]),[[b.code,b.url]])
  // The other owner expires between an interrupted return and the
  // next dispatch. Two outages must preserve the committed absences.
  records.find(r=>r.code==='OTHER').due='2026-12-26T23:00'
  etag='"v8"'
  const absent=await run(18,[reassigned],true)
  assert.deepEqual(absent.statusOnly,[[b.url,b.code,at(18)],[next.url,'OTHER',at(13)]])
  assert.deepEqual(await run(19,null,true),absent)
  etag='"v9"'
  const pending=await run(20,partial,true,true)
  assert.deepEqual(pending.statusOnly,[[next.url,'OTHER',at(13)]])
  assert.equal(db.get(k).etag,'"v8"')
  for(const n of [21,22]){
   assert.deepEqual(await run(n,503,false),absent)
   assert.equal(db.get(k).failure,'HTTP 503')
   assert.equal(db.get(k).checked,at(19))
   assert.equal(db.get(k).etag,undefined)
  }
  const recovered=await run(23,partial,false)
  assert.deepEqual(recovered.statusNotices,[[b.url,b.code]])
  assert.equal(recovered.statusOnly,undefined)
  assert.equal(db.get(k).etag,etag)
  assert.deepEqual(await run(24,null,true),recovered)
  return
 }
 const after=await run(7,latest,false)
 assert.deepEqual(after.statusNotices,[[b.url,'NEW']])
 assert.deepEqual(after.statusOnly,original)
 assert.equal(db.get(k).etag,etag)
 assert.deepEqual(await run(8,null,true),after)
 assert.deepEqual(db.get(d).rows.filter(r=>!r[6]).map(r=>r[4]).sort(),[b.url,next.url])
})

test('a third Bonfire code linked during an outage never inherits another code’s disappearance or vote',async()=>{
 const {refresh,slots}=await import('../src/network.js')
 const board=slots.find(x=>x.key==='bfmetra')
 const url='https://metra.bonfirehub.com/opportunities/977'
 const owners=['OLD','OTHER','NEW'].map((code,i)=>({...ref,id:'ES-'+(999-i),code,revision:i+1,
  url,links:[{url}],stage:'Preparing'}))
 const votes=owners.slice(0,2).map(({id,revision},i)=>({id,revision,choice:'produce',sequence:23+i}))
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const entry=ReferenceID=>({ProjectID:977,ReferenceID,ProjectName:'Bridge inspection',ProjectVisibilityID:1,
  DateClose:'2027-01-04 17:00:00'})
 const capture=async(prior,n,body,validator)=>{
  const requests=[]
  const result=await refresh(board,prior||{items:[],read:0},at(n),async(u,{headers})=>{
   requests.push([u,headers['If-None-Match']])
   return typeof body==='number'?new Response(null,{status:body}):
    Response.json({success:1,payload:{projects:body}},{headers:{etag:'"v'+n+'"'}})
  },undefined,n<2?owners.slice(0,2):owners)
  assert.deepEqual(requests,[[board.url,validator]])
  assert.equal(result.failure,body===503?'HTTP 503':undefined)
  return {...board,...result}
 }
 const verify=async(s,expected)=>{
  const run=async records=>(await plan(combine([s],Date.parse(s.attempted)),{records:[]},votes,records,s.attempted)).jobs
  const jobs=await run(owners)
  assert.deepEqual(jobs,await run(owners.toReversed()))
  assert.equal(jobs.length,3)
  for(const [i,p] of owners.entries()){
   const job=jobs.find(j=>j.project===p.id)
   assert.deepEqual([job.type,job.sequence,job.revision],['check source',votes[i]?.sequence??0,p.revision])
   const checks=job.statusChecks
   assert.ok(checks.every(c=>!!c.retained===!!s.failure))
   assert.deepEqual(checks.filter(c=>c.reason==='absent from listing').map(c=>c.missingSince),expected[i])
  }
  return bonfireChecks(jobs.find(j=>j.project===owners[2].id))
 }
 const first=await capture(null,0,[entry('OLD')])
 const changed=await capture(first,1,[entry('OTHER')],'"v0"')
 const failed=await capture(changed,2,503,'"v1"')
 assert.deepEqual(failed.missing,changed.missing)
 assert.match(await verify(failed,[[at(1)],[],[]]),/Confirm the solicitation number.*Last saved copy/)
 const absent=await capture(failed,3,[])
 const retry=await capture(absent,4,304,'"v3"')
 const down=await capture(retry,5,503,'"v3"')
 for(const s of [absent,retry,down]){
  const view=await verify(s,[[at(1)],[at(3)],[]])
  assert.match(view,/A different solicitation was first reported missing on Dec 21, 2026.*5:00.*AM ET/)
  assert.doesNotMatch(view,/No longer listed|Check the original posting|First observed missing/)
  assert.equal(view.includes('Last saved copy'),s===down)
 }
 const own=await capture(down,6,[entry('NEW')])
 assert.match(await verify(own,[[at(1)],[at(3)],[]]),/outside the product filter/)
 const gone=await capture(own,7,[],'"v6"')
 const view=await verify(gone,[[at(1)],[at(3)],[at(7)]])
 assert.match(view,/First observed missing Dec 22, 2026.*1:00.*PM ET/)
 assert.doesNotMatch(view,/different solicitation/)
 const malformed=bonfireChecks({type:'check source',statusChecks:[
  {href:url,reason:'verify issuer reference',missingSince:'<img src=x>'}]})
 assert.match(malformed,/A different solicitation is missing from this link/)
 assert.doesNotMatch(malformed,/No longer listed|<img|Invalid Date|reported missing on/)
})

test('a newly linked Bonfire pair keeps exact loss and other-number evidence on separate tenants',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const boards=['bfmetra','bfwestada'].map(key=>slots.find(b=>b.key===key))
 const urls=boards.map(b=>new URL('/opportunities/979',b.url).href)
 const owners=['ORIGINAL','REVISED','THIRD'].map((code,i)=>({...ref,id:'ES-'+(990-i),code,
  revision:i+1,stage:'Preparing',url:urls[0],links:urls.map(url=>({url}))}))
 const votes=owners.slice(0,2).map(({id,revision},i)=>({id,revision,sequence:31+i,choice:'produce'}))
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const load=async(i,prior,n,code)=>{
  const b=boards[i],calls=[]
  const capture=await refresh(b,prior||{read:0,items:[]},at(n),async u=>{
   calls.push(u)
   if(code===503)return new Response(null,{status:503})
   const projects=code?[{ProjectID:979,ProjectVisibilityID:1,ReferenceID:code,
    ProjectName:'Bridge inspection',DateClose:'2027-01-04 17:00:00'}]:[]
   return Response.json({success:1,payload:{projects}})
  },undefined,n?owners:owners.slice(0,2))
  assert.deepEqual(calls,[b.url])
  assert.equal(capture.failure,code===503?'HTTP 503':undefined)
  return {...b,...capture}
 }
 const check=async(a,b,expected)=>{
  const time=[a.attempted,b.attempted].sort().at(-1)
  const run=async sources=>(await plan(combine(sources,Date.parse(time)),{records:[]},votes,owners,time)).jobs
  const jobs=await run([a,b])
  assert.deepEqual(jobs,await run([b,a]))
  const job=jobs.find(j=>j.project===owners[2].id)
  assert.deepEqual([job.type,job.sequence,job.revision],['check source',0,3])
  assert.deepEqual(job.statusChecks.map(c=>[c.feed,c.href,c.reason,c.missingSince,!!c.retained]),
   expected.map(([i,reason,n,old])=>[boards[i].key,urls[i],reason,n===null?null:at(n),!!old]))
  const html=bonfireChecks(job)
  assert.equal(html.match(/<li>/g).length,2)
  for(const [i,,,old] of expected){
   const line=html.split('<li>').find(s=>s.includes(urls[i])).split('</li>')[0]
   assert.equal(line.includes('Last saved copy'),!!old)
   assert.doesNotMatch(line,/Check the current listing.*Last saved copy/)
  }
  return html
 }
 const old=await load(0,null,0,'ORIGINAL'),other=await load(1,null,0,'REVISED')
 const present=await load(0,old,1,'THIRD'),absent=await load(1,other,1,null)
 const down=await load(0,present,2,503),still=await load(1,absent,2,null)
 const scope='verify listing scope',loss='absent from listing',fallback='verify issuer reference'
 const held=await check(down,still,[[0,scope,null,true],[1,fallback,1]])
 assert.match(held,/outside the product filter/)
 assert.doesNotMatch(held,/First observed missing/)
 const gone=await load(0,down,3,null),outage=await load(1,still,3,503)
 const both=await check(gone,outage,[[0,loss,3],[1,fallback,1,true]])
 assert.match(both,/First observed missing Dec 21, 2026.*5:00.*AM ET/)
 assert.match(both,/A different solicitation was first reported missing on Dec 20, 2026.*1:00.*PM ET/)
 const back=await load(1,outage,4,'THIRD'),retained=await load(0,gone,4,503)
 const returned=await check(retained,back,[[0,loss,3,true],[1,scope,null]])
 assert.match(returned,/First observed missing Dec 21, 2026/)
 assert.doesNotMatch(returned,/different solicitation/)
 const exact=await load(0,retained,5,'THIRD'),lost=await load(1,back,5,null)
 await check(exact,lost,[[0,scope,null],[1,loss,5]])
})

test('a revised owner drops one Bonfire tenant before an identical reference returns to both',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const boards=['bfmetra','bfwestada'].map(key=>slots.find(b=>b.key===key))
 const routes=boards.map(b=>new URL('/opportunities/980',b.url).href)
 const initial=routes.map((url,i)=>({...ref,id:'ES-'+(995-i),code:'RETURN',revision:1,
  stage:'Preparing',url,links:routes.map(url=>({url}))}))
 const votes=initial.map(({id,revision},i)=>({id,revision,sequence:51+i,choice:'produce'}))
 const split=initial.map((p,i)=>({...p,revision:2,links:[{url:routes[i]}]}))
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const state=[]
 async function capture(n,owners,codes){
  for(const [i,code] of codes.entries()){
   const b=boards[i],calls=[]
   const result=await refresh(b,state[i]||{read:0,items:[]},at(n),async u=>{
    calls.push(u)
    if(code===503)return new Response(null,{status:503})
    const projects=code?[{ProjectID:980,ProjectVisibilityID:1,ReferenceID:code,
     ProjectName:'Bridge inspection',DateClose:'2027-01-04 17:00:00'}]:[]
    return Response.json({success:1,payload:{projects}})
   },undefined,owners)
   assert.deepEqual(calls,[b.url])
   assert.equal(result.failure,code===503?'HTTP 503':undefined)
   state[i]={...b,...result}
  }
  const run=async(rows,records)=>(await plan(combine(rows,Date.parse(at(n))),{records:[]},votes,records,at(n))).jobs
  const jobs=await run(state,owners)
  assert.deepEqual(jobs,await run(state.toReversed(),owners.toReversed()))
  assert.equal(jobs.length,2)
  for(const [i,p] of owners.entries()){
   const job=jobs.find(j=>j.project===p.id)
   assert.deepEqual([job.type,job.sequence,job.revision],['check source',owners===initial?51+i:0,p.revision])
   const html=bonfireChecks(job)
   if(owners===initial){
    assert.equal(job.statusChecks.length,2)
    assert.ok(job.statusChecks.every(r=>r.ambiguousOwner))
    assert.match(html,/duplicate project records/)
    continue
   }
   const [r]=job.statusChecks
   assert.deepEqual(job.statusChecks.map(x=>x.href),[routes[i]])
   assert.equal(r.ambiguousOwner,undefined)
   assert.equal(!!r.retained,codes[i]===503)
   assert.equal(r.missingSince,n===2&&i===1?at(1):null)
   assert.equal(r.reason,r.missingSince?'absent from listing':'verify listing scope')
   assert.equal(html.includes(routes[1-i]),false)
   assert.equal(html.includes('Last saved copy'),codes[i]===503)
   assert.doesNotMatch(html,/duplicate project records/)
  }
 }
 await capture(0,initial,['RETURN','RETURN'])
 await capture(1,initial,[null,null])
 await capture(2,split,['RETURN',503])
 await capture(3,split,[503,'RETURN'])
 await capture(4,split,['RETURN','RETURN'])
})

test('tied Bonfire screens stay ordered through a code replacement, compact loss and independent pass',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const boards=['bfmetra','bfwestada'].map(k=>slots.find(b=>b.key===k))
 const routes=boards.map(b=>new URL('/opportunities/980',b.url).href)
 const initial=routes.map((url,i)=>({id:'ES-'+(995-i),code:'RETURN',revision:1,agency:'Synthetic',
  stage:'Preparing',due:'2027-03-02T12:00',url,links:routes.map(url=>({url}))}))
 const votes=initial.map(({id,revision},i)=>({id,revision,sequence:51+i,choice:'produce'}))
 const split=initial.map((p,i)=>({...p,revision:2,links:[{url:routes[i]}]}))
 const rejoin=[{...initial[0],revision:3},split[1]]
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const state=[]
 async function capture(n,owners,codes){
  for(const [i,code] of codes.entries()){
   const b=boards[i],calls=[]
   const result=await refresh(b,state[i]||{read:0,items:[]},at(n),async u=>{
    calls.push(u)
    if(code===503)return new Response(null,{status:503})
    const projects=code?[{ProjectID:980,ProjectVisibilityID:1,ReferenceID:code,
     ProjectName:i===1?'Canceled - uniforms':'School uniforms',DateClose:n<2?'2027-01-04 17:00:00':'2027-03-02 17:00:00'}]:[]
    return Response.json({success:1,payload:{projects}})
   },undefined,owners)
   assert.deepEqual(calls,[b.url])
   assert.equal(result.failure,code===503?'HTTP 503':undefined)
   state[i]={...b,...result}
  }
  const run=(rows,records)=>plan(combine(rows,Date.parse(at(n))),{records:[]},votes,records,at(n))
  const result=await run(state,owners)
  const reversed=await run(state.toReversed(),owners.toReversed())
  assert.deepEqual(result.jobs,reversed.jobs)
  assert.equal(result.digest,reversed.digest)
  return result.jobs
 }
 const checks=jobs=>jobs.find(r=>r.type==='check source'&&r.project===initial[0].id)
 const first=await capture(0,initial,['RETURN','RETURN'])
 assert.equal(checks(first).sequence,51)
 const tied=first.filter(r=>!r.project)
 assert.deepEqual(tied.map(r=>[r.feed,r.type]),[['bfmetra','screen'],['bfwestada','verify date']])
 assert.notEqual(tied[0].key,tied[1].key)
 await capture(1,split,[null,'RETURN'])
 // The exact absence has aged out of the 30-day register. Keep the
 // compact observation through a later replacement and a sibling outage.
 const aged=await capture(145,split,[null,503])
 assert.deepEqual(state[0].missing.items,[])
 assert.equal(checks(aged).statusChecks[0].missingSince,at(1))
 const joined=checks(await capture(146,rejoin,['NEXT','RETURN']))
 assert.deepEqual([joined.revision,joined.sequence],[3,0])
 assert.deepEqual(joined.statusChecks.map(r=>[r.href,r.reason,r.missingSince]),[
  [routes[0],'absent from listing',at(1)],[routes[0],'verify issuer reference',null],
  [routes[1],'verify issuer status',null]])
 const lost=checks(await capture(147,rejoin,[null,503]))
 assert.equal(lost.statusChecks[0].missingSince,at(1))
 assert.equal(lost.statusChecks[1].ambiguousOwner,true)
 const fixed=[{...rejoin[0],revision:4,code:'NEXT'},rejoin[1]]
 const changed=checks(await capture(148,fixed,[null,'RETURN']))
 assert.deepEqual([changed.revision,changed.sequence,changed.statusChecks[0].missingSince],[4,0,at(147)])
 votes.push({id:fixed[1].id,revision:2,choice:'pass',sequence:53})
 const down=await capture(149,fixed,[503,503])
 assert.ok(!down.some(r=>r.project===fixed[1].id))
 assert.ok(checks(down).statusChecks.every(r=>r.retained))
 assert.equal(checks(down).statusChecks[0].missingSince,at(147))
 const returned=checks(await capture(150,fixed,['NEXT','RETURN']))
 assert.equal(returned.sequence,0)
 assert.deepEqual(returned.statusChecks.map(r=>[r.href,r.reason]),[[routes[1],'verify issuer reference']])
})

test('the eight-job preview keeps the same Bonfire details at a tied cutoff and honors exact deferral',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const projects=Array.from({length:10},(_,i)=>({ProjectID:810+i,ProjectVisibilityID:1,
  ReferenceID:'SHARED',ProjectName:'School uniforms',DateClose:'2027-01-04 17:00:00'}))
 const run=async(rows,receipts={})=>{
  const data=await refresh(board,{read:0,items:[]},now,async()=>Response.json({success:1,payload:{projects:rows}}),undefined,[])
  return plan(combine([{...board,...data}],Date.parse(now)),{records:[]},[],[],now,receipts)
 }
 const before=await run(projects)
 assert.equal(before.total,10)
 assert.equal(new Set(before.jobs.map(j=>j.key)).size,10)
 const deferred={[before.jobs[7].key]:'2026-12-21T10:00:00Z'}
 const expected=before.jobs.filter((_,i)=>i!==7)
 for(const rows of [projects.toReversed(),projects.slice(5).concat(projects.slice(0,5))]){
  const result=await run(rows)
  assert.deepEqual(result.jobs.slice(0,8),before.jobs.slice(0,8))
  assert.equal(result.digest,before.digest)
  const after=await run(rows,deferred)
  assert.equal(after.deferred,1)
  assert.deepEqual(after.jobs,expected)
 }
})

test('Bonfire sibling churn cannot reset an exact deferral or recycle it after a return',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const time=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const entry=(n,title)=>({ProjectID:n,ProjectVisibilityID:1,ReferenceID:'SHARED',
  ProjectName:title,DateClose:'2027-01-04 17:00:00'})
 const original=entry(810,'Printed school uniforms')
 const twin=n=>entry(811,'Printed school uniforms lot '+n)
 let prev={read:0,items:[]}
 async function step(n,row=original){
  const projects=[twin(n),...row?[row]:[]]
  prev=await refresh(board,prev,time(n),async()=>Response.json({success:1,payload:{projects}}),undefined,[])
  assert.equal(prev.failure,undefined)
  assert.equal(prev.changes.length,Math.min(n+1,4))
  return prev
 }
 const view=async(data,receipts={},at=data.checked,owners=[])=>plan(combine([{...board,...data}],Date.parse(at)),
  {records:[]},[],owners,at,receipts)
 const target=j=>j.href.endsWith('/810')
 const first=await step(0)
 const job=(await view(first)).jobs.find(target),hold={[job.key]:time(6)}
 const tracked={...ref,stage:'Preparing',code:job.id,url:job.href,links:[{url:job.href}],due:job.due+'T11:00'}
 for(let n=1;n<=5;n++){
  const data=await step(n)
  const result=await view(data,hold)
  assert.equal(result.deferred,1,'sibling '+n)
  assert.equal(result.jobs.length,1)
  assert.ok(!target(result.jobs[0]))
  assert.equal((await view(data)).jobs.find(target).key,job.key)
  if(n===4){
   assert.equal((await view(data,{},time(n),[tracked])).jobs.some(j=>j.href===job.href),false)
   const down=await refresh(board,data,time(n+.5),async()=>new Response('',{status:503}),undefined,[])
   assert.equal((await view(down,hold,time(n+.5))).deferred,1)
  }
 }
 assert.equal((await view(prev,hold,time(6))).deferred,0)
 const old={[job.key]:time(19)}
 assert.equal((await view(await step(6,null),old)).jobs.find(target).type,'missing')
 const back=(await view(await step(7),old)).jobs.find(target)
 assert.notEqual(back.key,job.key)
 const renewed={...old,[back.key]:time(19)}
 for(let n=8;n<=12;n++){
  const data=await step(n)
  assert.equal((await view(data,old)).deferred,0)
  assert.equal((await view(data,renewed)).deferred,1)
 }
 await step(13,entry(810,'Printed winter uniforms'))
 for(let n=14;n<=18;n++)assert.equal((await view(await step(n),renewed)).deferred,0)
})

test('a Bonfire change past the public alert limit cannot reuse an earlier receipt after revision or 304',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='bfmetra')
 const time=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const list=n=>Array.from({length:54},(_,i)=>({ProjectID:850+i,ProjectVisibilityID:1,
  ReferenceID:'SHARED',ProjectName:'Printed uniforms lot '+i+(n&&i!==53?' revised':''),
  DateClose:'2027-01-04 17:00:00'}))
 const fetch=async(prev,n,projects)=>refresh(board,prev,time(n),async()=>Response.json(
  {success:1,payload:{projects}},{headers:{etag:'"sample"'}}),undefined,[])
 const keys=async(data,receipts={})=>{
  assert.equal(data.failure,undefined)
  const views=[data.items,data.items.toReversed()]
  const jobs=await Promise.all(views.map(items=>plan(combine([{...board,...data,items}],Date.parse(data.checked)),
   {records:[]},[],[],data.checked,receipts)))
  assert.deepEqual(jobs[0],jobs[1])
  return new Map(jobs[0].jobs.map(j=>[j.href.split('/').at(-1),j.key]))
 }
 const first=await fetch({items:[],read:0},0,list(0).toReversed())
 const initial=await keys(first)
 assert.equal(first.changes[0].added.length,50)
 assert.equal(initial.size,54)
 const receipts=Object.fromEntries([...initial.values()].map(k=>[k,time(10)]))
 const next=await fetch(first,1,list(1))
 assert.equal(next.changes[0].revised.length,50)
 const back=await fetch(next,2,list(0))
 const changed=await keys(back,receipts)
 assert.equal(changed.size,53)
 assert.equal(changed.has('903'),false)
 const requests=[]
 const valid=await refresh(board,back,time(3),async(u,opts)=>{
  requests.push(opts.headers)
  return new Response(null,{status:304})
 },undefined,[])
 assert.deepEqual(requests,[{'If-None-Match':'"sample"'}])
 assert.equal(valid.unchanged,true)
 assert.deepEqual(await keys(valid,receipts),changed)
 const reordered=await fetch(valid,4,list(0).toReversed())
 assert.deepEqual(await keys(reordered,receipts),changed)
 const lost=await fetch(reordered,5,[])
 const returned=await fetch(lost,6,list(0))
 const prior=Object.fromEntries([...changed.values()].map(k=>[k,time(10)]))
 assert.equal((await keys(returned,{...receipts,...prior})).size,54)
})

test('Bonfire late status corrections hold only the exact posting through reuse and a same-name rebid',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const b=slots.find(x=>x.key==='bfmetra')
 const href='https://metra.bonfirehub.com/opportunities/937'
 const owner={...ref,url:href,links:[{url:href}],stage:'Preparing',revision:8}
 const votes=[{id:owner.id,revision:8,choice:'produce',sequence:41}]
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const project=(ProjectName,ProjectID=937,ReferenceID=ref.code)=>({ProjectID,ProjectName,ReferenceID,
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const goods='Promotional items '+'x'.repeat(134)+' '
 const other=project(goods,938,'OTHER')
 let prev={items:[],read:0}
 const receipts={}
 const step=async(n,projects)=>{
  const rows=[]
  prev=await refresh(b,prev,at(n),async()=>projects?Response.json({success:1,payload:{projects}},
   {headers:{etag:'"sample"'}}):new Response(null,{status:304}),r=>rows.push(...r),[owner])
  assert.equal(prev.failure,undefined)
  assert.equal(!!prev.unchanged,!projects)
  const sources=combine([{...b,...prev}],Date.parse(at(n)))
  const tracked=await plan(sources,{records:[]},votes,[owner],at(n))
  const fresh=await plan(sources,{records:[]},[],[],at(n),receipts)
  for(const job of fresh.jobs)receipts[job.key]=at(24)
  return {rows,jobs:fresh.jobs,check:tracked.jobs.find(j=>j.project===owner.id)}
 }
 const initial=await step(0,[project(goods),other])
 assert.equal(initial.jobs.length,2)
 for(const [n,title] of [[1,'Postponed — Rescinded'],[2,'Postponed — Re-opened'],[3,'Postponed — Rescinded']]){
  const {rows,jobs,check}=await step(n,[other,project(goods+title)])
  assert.deepEqual(jobs.map(j=>[j.href,j.type]),[[href,'verify date']])
  assert.equal(check.type,'check source')
  assert.equal(check.statusChecks[0].reason,'verify issuer status')
  const label=rows.find(r=>r.href===href).label
  assert.ok(label.length<=145&&label.includes(title.split(' ').at(-1)))
 }
 const confirmed=await step(4,null)
 assert.equal(confirmed.jobs.length,0)
 assert.equal(confirmed.check.type,'check source')
 const off=await step(5,[project('Road work '+'x'.repeat(150)+' Withdrawn'),other])
 assert.equal(off.check.statusChecks[0].reason,'verify issuer status')
 assert.deepEqual(prev.missing.statusNotices,[[href,ref.code]])
 assert.equal(prev.items.length,1)
 const rebid=await step(6,[project(goods,937,'NEW'),other])
 assert.equal(rebid.check.type,'check source')
 assert.ok(rebid.check.statusChecks.some(c=>c.reason==='verify issuer reference'))
 assert.deepEqual(rebid.jobs.filter(j=>j.type==='screen').map(j=>j.href),[href])
 const prefix=goods.slice(0,135)+' Withdrawn'
 const safe=await step(7,[project(prefix+'XYZ materials'),project(goods+'secret@example.org Withdrawn',938,'OTHER')])
 assert.doesNotMatch(JSON.stringify(safe.rows),/\bWithdrawn\b|secret@example/)
})

test('an unresolved Bonfire cutoff cannot give the first owner’s absence to the returning owner',async()=>{
 const {refresh,slots}=await import('../src/network.js')
 const board=slots.find(x=>x.key==='bfmetra')
 const url='https://metra.bonfirehub.com/opportunities/782'
 const first={...ref,code:'FIRST',stage:'Preparing',revision:'1',url,links:[],due:'2027-04-01T11:00'}
 const second={...first,code:'SECOND',id:'ES-998'}
 const entry=(ProjectID,ReferenceID)=>({ProjectID,ReferenceID,ProjectName:'Withdrawn',
  ProjectVisibilityID:1,DateClose:'2027-01-04 17:00:00'})
 const other=entry(780,'OTHER')
 const at=n=>new Date(Date.parse(now)+n*8*3600000).toISOString()
 const get=(prior,n,row,owners)=>refresh(board,prior,at(n),async()=>typeof row==='number'?
  new Response(null,{status:row}):Response.json({success:1,payload:{projects:[row]}},{headers:{etag:'"v"'}}),
  undefined,owners)
 const both=[first,second],old=await get({items:[],read:0},0,entry(782,first.code),both)
 const gone=await get(old,1,other,both)
 for(const due of ['2027-03-14T02:30','2027-11-07T01:30','2027-04-01T11:00-05:00']){
  const owners=[second,{...first,due}]
  const failed=await get(gone,2,503,owners)
  const back=await get(failed,3,entry(782,second.code),owners)
  assert.deepEqual(back.missing.statusOnly,[[url,first.code,at(1)]])
  assert.deepEqual(back.missing.statusNotices,[[url,second.code]])
  const unchanged=await get(back,4,304,owners)
  assert.equal(unchanged.unchanged,true)
  assert.deepEqual(unchanged.missing,back.missing)
  const absent=await get(unchanged,5,other,both)
  const sources=combine([{...board,...absent}],Date.parse(at(5)))
  const votes=both.map(p=>({id:p.id,revision:'1',choice:'produce',sequence:1}))
  const q=await plan(sources,{records:[]},votes,both,at(5))
  for(const p of both){
   const job=q.jobs.find(j=>j.project===p.id)
   assert.equal(job.type,'check source')
   assert.deepEqual(job.statusChecks.map(r=>[r.reason,r.missingSince]),[
    ['absent from listing',at(p===first?1:5)]])
  }
 }
})

test('Bonfire separates two unresolved owners through a bad validator, late warning and cutoff correction',async()=>{
 const {slots,refresh}=await import('../src/network.js')
 const boards=['bfmetra','bfwestada'].map(key=>slots.find(b=>b.key===key))
 const urls=boards.map(b=>new URL('/opportunities/981',b.url).href)
 const owners=['PRIOR','NEXT'].map((code,i)=>({...ref,code,id:'ES-'+(980+i),revision:3,stage:'Preparing',
  due:i?'2027-11-07T01:30':'2027-03-14T02:30',url:urls[0],links:urls.map(url=>({url}))}))
 const votes=owners.map(({id,revision},i)=>({id,revision,sequence:20+i,choice:'produce'}))
 const at=n=>new Date(Date.parse(now)+n*28800000).toISOString()
 const corrected=[{...owners[0],due:'2026-12-21T13:00'},owners[1]]
 const title='Bridge inspection '+'x'.repeat(145)
 const capture=async(i,prior,n,code,warning=false)=>{
  const b=boards[i]
  const data=await refresh(b,prior||{items:[],read:0},at(n),async(u,{headers})=>{
   assert.equal(u,b.url)
   if(code===304){
    assert.equal(headers['If-None-Match'],'"before"')
    return new Response(null,{status:304,headers:{etag:n===2?'"different"':'"before"'}})
   }
   if(code===503)return new Response(null,{status:503})
   const projects=code?[{ProjectID:981,ProjectVisibilityID:1,ReferenceID:code,
    ProjectName:title+(warning?' Withdrawn':''),DateClose:'2027-01-04 17:00:00'}]:[]
   return Response.json({success:1,payload:{projects}},{headers:{etag:'"before"'}})
  },undefined,n>=4?corrected:owners)
  return {...b,...data}
 }
 let pair=await Promise.all([0,1].map(i=>capture(i,null,0,'PRIOR',true)))
 for(const [n,steps] of [[1,[[null],[null]]],[2,[[304],[503]]],[3,[['NEXT'],[503]]],
  [4,[[304],['NEXT',true]]],[5,[[304],[304]]]]){
  pair=await Promise.all(steps.map((step,i)=>capture(i,pair[i],n,...step)))
  if(n===2)assert.deepEqual(pair.map(r=>r.failure),['layout','HTTP 503'])
  if(n===5)assert.ok(pair.every(r=>r.unchanged))
  const view=pages=>plan(combine(pages,Date.parse(at(n))),{records:[]},votes,n>=4?corrected:owners,at(n))
  const q=await view(pair)
  assert.deepEqual(q.jobs,(await view(pair.toReversed())).jobs)
  assert.ok(!q.jobs.some(j=>j.type==='prepare'))
  if(n<=3){
   const prior=q.jobs.find(j=>j.project===owners[0].id)
   assert.deepEqual(prior.statusChecks.filter(c=>c.missingSince).map(c=>c.missingSince),[at(1),at(1)])
  }else{
   assert.ok(!q.jobs.some(j=>j.project===owners[0].id))
   const next=q.jobs.find(j=>j.project===owners[1].id)
   assert.deepEqual(next.statusChecks.map(r=>[r.href,r.reason,r.missingSince]),
    [[urls[0],'verify listing scope',null],[urls[1],'verify issuer status',null]])
   assert.doesNotMatch(JSON.stringify(q),/Bridge inspection|PRIOR/)
  }
 }
})
