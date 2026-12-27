import test from 'node:test'
import assert from 'node:assert/strict'
import {montgomeryUrl} from '../public/notice-key.js'
import {prepare} from '../public/trades.js'
import {feeds,extract} from '../src/markets.js'
import {register} from '../src/register.js'
import {noticeChanges,review} from '../src/review.js'
import {retain} from '../src/backlog.js'
import {plan} from '../src/work.js'

const id='3456789',label='Printed school tote bags',href=montgomeryUrl+'&number='+id
const at='2026-12-26T14:00:00.000Z',buyer='School Department'
const raw={description:label,number:id,department:buyer,issuancedate:'2026-12-12',status:'Active'}
const rows=['2027-01-12','2027-01-14'].map(closingdate=>({...raw,closingdate}))
const {items}=extract(feeds.find(f=>f.key==='mdopen'),JSON.stringify(rows))
const [a,b]=items
const source=(items,missing)=>({key:'mdopen',items,missing,status:'updated',read:items.length})
const pass={id:'ES-900',stage:'No bid',code:id,agency:buyer,url:href,links:[{url:href}],due:a.due}
const index={...a,state:'MD',buyer:'Maryland · verify issuer',label:label+' ('+id+')',
 href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/77.htm'}
const run=(s,gc=[],receipts={},now=at,records=[])=>plan([s,{key:'gc',items:gc,status:'updated'}],{records:[]},[],records,now,receipts)
const defer=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
test('county dates survive partial and complete disappearance without treating a normal correction as a withdrawal',()=>{
 assert.equal(items.length,2)
 assert.deepEqual(noticeChanges(items,[b,a]),{added:[],revised:[],removed:[]})
 assert.deepEqual(noticeChanges(items,[b]).revised,[id])
 const one=source([b]),empty=source([])
 const lost=retain(null,source(items),one,at)
 assert.deepEqual(lost.items.map(i=>i.due),[a.due])
 const gone=retain(lost,one,empty,at)
 assert.deepEqual(gone.items.map(i=>i.due).sort(),[a.due,b.due])
 assert.deepEqual(retain(gone,empty,one,at),lost)
 assert.equal(retain(gone,empty,source(items),at).items.length,0)
 assert.equal(retain(null,source([a]),one,at).items.length,0)
 const first=register(items,null,at),partial=register([b],first,at),removed=register([],partial,at)
 for(const prior of [first,partial,removed,register([a],removed,at)]){
  assert.equal(prior.rows.length,2)
  const view=prepare({tracker:[pass],blocks:[{...prior,key:'mdopen',state:'MD'}]},new Date(at))
  const unlinked=view.filter(r=>!r.project)
  assert.equal(unlinked.length,2)
  assert.ok(unlinked.every(r=>r.phase===(r.removed?'Removed':'Verify date')))
 }
 assert.equal(register([b],register([a],null,at),at).rows.length,1)
 const summary=review([source(items)],[pass],at,at.slice(0,10),'2027-02-01',[])
 assert.equal(summary.known.length,0)
 assert.deepEqual(summary.queue.map(j=>j.due),[a.due,b.due])
})
test('concurrent official dates force independent verification with and without an exact matching index',async()=>{
 const alone=await run(source([a]))
 const both=await run(source(items),[],defer(alone),at,[pass])
 assert.equal(both.total,2)
 assert.ok(both.jobs.every(j=>j.type==='verify date'&&!j.project&&j.due===null&&j.deadlineChecks.length===2))
 const all=await run(source(items),[index],defer(both),at,[pass])
 assert.equal(all.total,3)
 assert.equal(new Set(all.jobs.map(j=>j.key)).size,3)
 for(const j of all.jobs){
  assert.equal(j.type,'verify date')
  assert.equal(j.due,null)
  assert.deepEqual(j.deadlineChecks.map(c=>c.due),[a.due,b.due,index.due])
 }
 assert.equal((await run(source([b,a]),[index],defer(all))).total,0)
 assert.equal((await run({...source(items),status:'failed'},[index],defer(all))).total,3)
 const lost=retain(null,source(items),source([b]),at)
 const partial=await run(source([b],lost),[index],defer(all))
 assert.deepEqual(partial.jobs.map(j=>j.type).sort(),['missing','verify date','verify date'])
 const later=await run(source([b],lost),[],defer(partial),'2027-01-13T05:00:00Z')
 assert.equal(later.total,1)
 assert.ok(later.jobs[0].deadlineChecks[0].elapsed)
 assert.equal(later.jobs[0].due,null)
 assert.equal((await run(source(items),[],{},'2027-01-15T05:00:00Z')).total,0)
 const other={...a,label:label+' lot 2'}
 const separate=await run(source([...items,other]))
 assert.equal(separate.jobs.filter(j=>j.type==='screen'&&j.label===other.label).length,1)
})
test('a conflicting official posting blocks a linked preparation choice and discloses each issue date',async()=>{
 const {deadlineSources}=await import('../public/markets.js')
 const project={...pass,stage:'Preparing',revision:5,due:'2027-01-12T12:00'}
 const copy={...a,posted:'2026-12-19'}
 const out=await plan([source([a,copy])],{records:[]},[{id:project.id,revision:5,choice:'produce'}],[project],at)
 assert.deepEqual(out.jobs.map(j=>j.type),['check source','verify date','verify date'])
 assert.ok(out.issues.includes(project.id+' verify county listings'))
 const html=deadlineSources(out.jobs[1])
 assert.match(html,/Posted Dec 12, 2026/)
 assert.match(html,/Posted Dec 19, 2026/)
 assert.equal(out.jobs[1].deadlineChecks.length,2)
 const links=Array.from({length:12},(_,n)=>({...index,href:index.href.replace('77.htm',100+n+'.htm')}))
 const many=await run(source(items),links)
 assert.equal(many.total,14)
 assert.equal(many.jobs.filter(j=>j.deadlineChecks.length===14).length,1)
 assert.equal(many.jobs.filter(j=>j.deadlineGroup?.observations===14&&j.deadlineChecks.length===2).length,13)
 assert.equal((await run(source([b,a]),links.reverse(),defer(many))).total,0)
})

test('a recycled county URL keeps closed disputes in history without passing or disputing the next purchase',async()=>{
 const now='2027-01-16T05:00:00Z',next={...a,posted:'2027-01-15',due:'2027-01-29'}
 const old=source(items),survivor=source([b])
 const loss=retain(null,old,survivor,at)
 const fresh=source([next,next],retain(loss,survivor,source([next,next]),now))
 assert.deepEqual(fresh.missing.items.map(i=>i.due).sort(),[a.due,b.due])
 const prior=await run(old,[index])
 const out=await run(fresh,[index],defer(prior),now,[pass])
 assert.deepEqual(out.jobs.map(j=>[j.type,j.project,j.due,j.deadlineChecks]),[['screen',undefined,next.due,undefined]])
 assert.deepEqual((await run(source([next]),[],{},now,[pass])).jobs,out.jobs)
 const summary=review([fresh],[pass],now,now.slice(0,10),'2027-02-01',[])
 assert.equal(summary.known.length,0)
 assert.deepEqual(summary.queue.map(j=>[j.due,j.verifyDate]),[[next.due,undefined]])
 const history=register([next,next],register([b],register(items,null,at),at),now)
 assert.equal(history.rows.length,3)
 const view=prepare({tracker:[pass],blocks:[{...history,key:'mdopen',state:'MD'}]},new Date(now))
 const live=view.filter(r=>!r.removed&&!r.project)
 assert.deepEqual(live.map(r=>[r.due,r.phase,r.status]),[[next.due,'Open','Import match']])
 assert.equal(view.filter(r=>r.removed).length,2)
 // A single older row also survives an unrelated replacement, but a
 // date correction made in the original window stays one revision.
 assert.deepEqual(retain(null,survivor,source([next]),now).items.map(i=>i.due),[b.due])
 assert.equal(register([next],register([b],null,at),now).rows.length,2)
 const corrected={...next,due:'2027-01-30'}
 const revised=retain(fresh.missing,fresh,source([corrected]),now)
 assert.deepEqual(revised.items.map(i=>i.due).sort(),[a.due,b.due])
 const directory=register([corrected],history,now)
 assert.deepEqual(directory.rows.map(r=>r[3]).sort(),[a.due,b.due,corrected.due])
 const overlap={...next,posted:b.due}
 const crossed=await run(source([overlap],fresh.missing),[],{},now,[pass])
 assert.equal(crossed.total,1)
 assert.deepEqual(crossed.jobs[0].deadlineChecks.map(c=>c.due),[b.due,next.due])
 assert.equal(crossed.jobs[0].due,null)
})

test('a returning Maryland link with a new addendum renews only its purchase, even after partial withdrawal',async()=>{
 const now='2027-01-16T12:00:00Z',next={...a,posted:'2027-01-15',due:'2027-01-29'}
 const lost=retain(null,source(items),source([next]),now)
 const s=source([next,{...next}],lost)
 const extra=n=>({...index,posted:next.posted,due:'2027-01-30',label:label+' ('+id+' Addendum '+n+')'})
 const first=await run(s,[extra(1)],{},now,[pass])
 const again=await run(s,[index,extra(2),extra(2)],defer(first),now,[pass])
 for(const [n,out] of [[1,first],[2,again]]){
  assert.equal(out.total,2)
  for(const j of out.jobs){
   assert.equal(j.project,undefined)
   assert.equal(j.type,'verify date')
   assert.deepEqual(j.deadlineChecks.map(c=>[c.due,c.addendum]),[[next.due,undefined],['2027-01-30',n]])
  }
 }
 assert.equal((await run(s,[extra(2)],defer(again),now,[pass])).total,0)
 // An index notice open during the old window is still evidence.
 const overlap=await run(s,[{...extra(2),posted:b.due}],defer(again),now,[pass])
 assert.equal(overlap.total,2)
 assert.ok(overlap.jobs.every(j=>!j.due&&j.deadlineChecks.some(c=>c.elapsed&&c.due===b.due)))
})

test('an exact index overlap on a withdrawn lot cannot authorize a new subject at the shared query',async()=>{
 const now='2027-01-16T12:00:00Z'
 const next={...a,label:'Printed tote bags for libraries',posted:'2027-01-15',due:'2027-01-29'}
 const mirror={...index,posted:'2027-01-13',due:'2027-01-21'}
 const loss=retain(null,source(items),source([b]),at)
 const mixed=source([next],retain(loss,source([b]),source([next]),now))
 const old={...pass,due:mirror.due}
 const project={...old,stage:'Preparing',revision:5,due:mirror.due+'T12:00'}
 const choices=[{id:project.id,revision:5,choice:'produce'}]
 const prev=await run(source(items),[mirror])
 const block=register([next],register([b],null,at),now)
 const gc=register([mirror],null,now)
 const indexPass={...old,url:mirror.href,links:[{url:mirror.href}]}
 const view=prepare({tracker:[indexPass],blocks:[{...block,key:'mdopen',state:'MD'},
  {...gc,key:'gc',state:'MD',platform:'GovernmentContracts.us'}]},new Date(now))
 assert.ok(view.some(r=>r.platform==='GovernmentContracts.us'&&!r.project&&r.label===mirror.label))
 for(const posted of [next.posted,undefined,'2026-12-12','2027-01-32','2027-02-01']){
  const row={...next,posted},s=source([row],mixed.missing)
  const result=await run(s,[mirror],defer(prev),now,[old,pass])
  assert.deepEqual(result.jobs.map(j=>[j.type,j.due,j.project,j.deadlineChecks?.map(c=>c.due)]),[
   ['screen',next.due,undefined,undefined],['verify date',null,undefined,[b.due,mirror.due]]])
  const summary=review([s],[old],now,now.slice(0,10),'2027-02-01',[])
  assert.deepEqual(summary.known,[])
  assert.deepEqual(summary.queue.map(j=>[j.label,j.due,j.verifyDate]),[[next.label,next.due,undefined]])
  // A single withdrawn subject has no concurrent official dates.
  // It still makes the URL ambiguous for a prior production choice.
  const single=source([row],retain(null,source([b]),source([row]),now))
  const active=await plan([single],{records:[]},choices,[project],now)
  assert.deepEqual(active.jobs.map(j=>j.type),['check source','screen'])
  assert.ok(active.issues.includes(project.id+' verify county listings'))
  const unrelated={...project,id:'ES-901',url:href+'0',links:[]}
  const other=await plan([single],{records:[]},[{...choices[0],id:unrelated.id}],[unrelated],now)
  assert.ok(other.jobs.some(j=>j.type==='prepare'))
 }
})

test('multiple tracker links for a county query cannot pass a row by array order',async()=>{
 const one={...pass,id:'ES-901',due:b.due}
 for(const records of [[pass,one],[one,pass]]){
  const out=await run(source([a]),[],{},at,records)
  assert.deepEqual(out.jobs.map(j=>[j.type,j.project]),[['screen',undefined]])
  assert.equal(review([source([a])],records,at,at.slice(0,10),'2027-02-01',[]).known.length,0)
 }
 assert.equal((await run(source([a]),[],{},at,[pass])).total,0)
})

test('index alone cannot inherit a county query pass after the issuer entry ages out',async()=>{
 const now='2027-01-15T14:00:00Z',due='2027-01-29'
 const prior={...pass,agency:'Montgomery County, MD',due}
 const newSubject={...index,label:'Printed totes for a separate program ('+id+')',due}
 for(const posted of ['2027-01-15',null,'2027-02-30','2026-12-12']){
  const row={...newSubject,posted}
  const data={tracker:[prior],blocks:[{...register([row],null,now),key:'gc',state:'MD',platform:'GovernmentContracts.us'}]}
  for(const sources of [[],[source([])],[{...source([]),status:'failed'}]]){
   const out=await plan([...sources,{key:'gc',status:'updated',items:[row]}],{records:[]},[],[prior],now)
   assert.deepEqual(out.jobs.map(j=>[j.type,j.project,j.href]),[['screen',undefined,row.href]])
  }
  const view=prepare(data,new Date(now))
  assert.deepEqual(view.filter(r=>!r.project).map(r=>r.label),[row.label])
  assert.equal(view.find(r=>r.project===prior.id).url,href)
 }
 // Keep an explicit decision at its own detail and a matching issuer
 // listing. Only the uncorroborated transfer by number must disappear.
 const explicit={...prior,links:[...prior.links,{url:index.href}]}
 assert.equal((await run(source([]),[newSubject],{},now,[explicit])).total,0)
 const official={...a,due,posted:'2027-01-14'}
 assert.equal((await run(source([official]),[],{},now,[prior])).total,0)
 const other={...prior,agency:'Other Agency, MD',links:[],url:'https://example.org/bids'}
 for(const records of [[other],[other,prior],[prior,other]]){
  const out=await run(source([]),[newSubject],{},now,records)
  assert.deepEqual(out.jobs.map(j=>[j.type,j.project]),[['screen',undefined]])
 }
})

test('an expired duplicate cannot consume the live reissue or hide a later addendum on the same closing day',async()=>{
 const now='2027-01-16T12:00:00Z'
 const fresh={...a,posted:'2027-01-15',due:'2027-01-29'}
 const removed={...b,label:'Printed tote bags Lot 2',due:fresh.due}
 const original=source([a,b,removed])
 const old=register(original.items,null,at)
 const gc=n=>({...index,posted:b.due,due:'2027-01-30',label:label+' ('+id+' Addendum '+n+')'})
 const view=(block,copy)=>prepare({tracker:[pass],blocks:[{...block,key:'mdopen',state:'MD'},
  {...register([copy],null,now),key:'gc',platform:'GovernmentContracts.us',state:'MD'}]},new Date(now))
 const work=(s,copy,done={})=>run(s,[copy],done,now,[pass])
 for(const rows of [[a,b,fresh],[fresh,b,a],[b,fresh,a]]){
  const s=source(rows,retain(null,original,source(rows),now))
  const summary=review([s],[pass],now,now.slice(0,10),'2027-02-01',[])
  assert.deepEqual(summary.queue.map(j=>[j.due,j.verifyDate]),[[fresh.due,undefined]])
  assert.equal(summary.past,2)
  const early=await work(s,gc(1)),changed=await work(s,gc(2),defer(early))
  assert.deepEqual(changed.jobs.map(j=>j.type),['verify date','verify date'])
  assert.ok(changed.jobs.every(j=>!j.project&&!j.due))
  for(const j of changed.jobs)assert.deepEqual(j.deadlineChecks.map(c=>[c.due,c.addendum]),[
   [b.due,undefined],[fresh.due,undefined],[gc(2).due,2]])
  const remaining=await work(s,gc(2),defer(changed))
  assert.deepEqual(remaining.jobs.map(j=>[j.label,j.type]),[[removed.label,'missing']])
  const other={...gc(2),state:'VA',buyer:'Virginia · verify issuer'}
  const separate=await run(s,[gc(2),other],defer(early),now,[pass])
  assert.deepEqual(separate.jobs.filter(j=>j.buyer!==other.buyer),changed.jobs)
  assert.deepEqual(separate.jobs.filter(j=>j.buyer===other.buyer).map(j=>[j.type,j.project,j.deadlineChecks]),
   [['screen',undefined,undefined]])
  const corrected={...fresh,due:'2027-01-28'}
  const next=source([corrected],retain(s.missing,s,source([corrected]),now))
  const after=await work(next,gc(2),defer(early))
  assert.deepEqual(after.jobs.map(j=>j.type),['verify date','verify date'])
  assert.ok(after.jobs.every(j=>j.deadlineChecks.map(c=>c.due).join()===[b.due,corrected.due,gc(2).due].join()))
  const incremental=register([corrected],register(rows,old,now),now)
  const rebuilt=register([corrected],old,now)
  const snapshot=block=>view(block,gc(2)).filter(r=>!r.project).map(r=>[r.label,r.due,r.phase,r.removed]).sort()
  assert.deepEqual(snapshot(incremental),snapshot(rebuilt))
  assert.equal(view(incremental,gc(2)).find(r=>r.url===href&&r.due===corrected.due).phase,'Verify date')
 }
})

test('an out-of-state index copy cannot inherit a department pass by number, day or recycled detail',async()=>{
 const item={...index,state:'VA',buyer:'Virginia · verify issuer'}
 const block={...register([item],null,at),key:'gc',platform:'GovernmentContracts.us'}
 const detail={url:index.href},county={url:href}
 for(const p of [pass,{...pass,links:[county,detail]},{...pass,url:index.href,links:[detail,county]}]){
  const data=await run(source([]),[item],{},at,[p])
  assert.deepEqual(data.jobs.map(j=>[j.type,j.project]),[['screen',undefined]])
  const rows=prepare({tracker:[p],blocks:[block]},new Date(at))
  assert.deepEqual(rows.filter(r=>r.platform===block.platform).map(r=>[r.status,r.project]),[['Import match',undefined]])
 }
 const actual={...pass,agency:'School Department, VA',url:index.href,links:[detail]}
 assert.equal((await run(source([]),[item],{},at,[actual])).total,0)
 assert.equal(prepare({tracker:[actual],blocks:[block]},new Date(at))[0].project,actual.id)
})

test('same-day addendum evidence survives coincident dates across county departments and outages',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const twin={...a,buyer:'Library Department'}
 const pages=slots.filter(p=>p.format==='gc').slice(0,2)
 const check=async (older,fail,done={},order=false)=>{
  const versions=['2026-12-19',older].map((posted,n)=>({...pages[n],checked:at,attempted:at,
   ...(n&&fail?{failure:'timeout'}:{}),read:1,items:[{...index,posted,label:label+' ('+id+' Addendum 1)'}]}))
  const s={...source(order?[twin,a]:[a,twin]),status:'failed'}
  return plan([s,...combine(order?versions.reverse():versions,Date.parse(at))],{records:[]},[],[pass],at,done)
 }
 const initial=await check('2026-12-18',false)
 assert.equal(initial.total,3)
 assert.equal((await check('2026-12-18',false,defer(initial),true)).total,0)
 const outage=await check('2026-12-18',true,defer(initial))
 const changed=await check('2026-12-17',true,defer(outage),true)
 const restored=await check('2026-12-17',false,defer(changed))
 for(const out of [outage,changed,restored]){
  assert.equal(out.total,3)
  assert.ok(out.jobs.every(j=>!j.project&&j.type==='verify date'&&!j.due))
  const checks=out.jobs[0].deadlineChecks
  assert.deepEqual(checks.slice(0,2).map(c=>c.buyer).sort(),[twin.buyer,buyer])
  assert.equal(checks[2].addendum,1)
  assert.equal(checks[2].indexEvidence.variants,2)
  assert.equal(!!checks[2].indexEvidence.unavailable,out!==restored)
 }
})
test('a removed county department cannot transfer a pass to a surviving buyer after history ages out',async()=>{
 const now='2027-01-27T16:00:00Z',due='2027-02-10'
 const prior={...a,due:'2026-12-27'}
 const survivor={...a,due,buyer:'Library Department'}
 const old=source([prior,survivor]),current=source([survivor])
 const removed=retain(null,old,current,at)
 const expired=retain(removed,current,current,now)
 assert.equal(expired.items.length,0)
 const record={...pass,due}
 const work=await run(source([survivor],expired),[],{},now,[record])
 assert.deepEqual(work.jobs.map(j=>[j.buyer,j.project]),[[survivor.buyer,undefined]])
 const directory=register([survivor],register(old.items,null,at),now)
 const view=prepare({tracker:[record],blocks:[{...directory,key:'mdopen',state:'MD'}]},new Date(now))
 assert.deepEqual(view.filter(j=>!j.project).map(j=>j.buyer),[survivor.buyer])
 assert.equal((await run(current,[],{},now,[{...record,agency:survivor.buyer}])).total,0)
})

test('a single surviving county query cannot keep preparation active after a buyer or date correction',async()=>{
 const project={...pass,stage:'Preparing',revision:5,due:a.due+'T16:00'}
 const alias={...project,agency:'Montgomery County, MD'}
 const link={...project,url:index.href,links:[{url:index.href},{url:href}]}
 const renamed={...a,buyer:'School Purchasing Office'}
 const work=(p,row,done={},choice='produce')=>plan([source([row])],{records:[]},
  [{id:p.id,revision:5,choice,sequence:7}],[p],at,done)
 for(const [p,row] of [[project,renamed],[link,renamed],[project,b],[alias,b],[alias,{...renamed,due:b.due}]]){
  const result=await work(p,row)
  assert.ok(result.issues.includes(p.id+' verify county listings'))
  assert.equal(result.jobs[0].type,'check source')
  assert.equal(result.jobs[0].sequence,7)
  assert.equal(result.jobs.some(j=>j.type==='prepare'),false)
  const deferred=await work(p,row,defer(result))
  assert.deepEqual(deferred.jobs.map(j=>j.type),['check source'])
  assert.equal((await work(p,row,{},'pass')).jobs.some(j=>j.project),false)
 }
 for(const [p,row] of [[project,a],[alias,a],[alias,renamed],[link,a],[project,{...b,href:href+'1'}],
  [{...project,url:index.href,links:[{url:index.href}]},renamed]]){
  const out=await work(p,row)
  assert.ok(out.jobs.some(j=>j.type==='prepare'))
 }
})

test('a changed Maryland mirror cannot borrow an earlier department pass or bypass another linked project review',async()=>{
 const current={...a,buyer:'Library Department'}
 const retired={...pass,url:index.href,links:[{url:index.href},{url:href}]}
 const alias=index.href.replace('77.htm','88.htm')
 const project={...pass,id:'ES-901',agency:current.buyer,stage:'Preparing',revision:7,
  due:a.due+'T16:00',links:[{url:href},{url:alias}]}
 const passChoice={id:retired.id,revision:5,choice:'pass',sequence:8}
 const liveChoice={id:project.id,revision:7,choice:'produce',sequence:9}
 const changed={...index,due:b.due}
 const work=(records,copies,done={},issuer=current)=>plan([source([issuer]),{key:'gc',items:copies,status:'updated'}],
  {records:[]},[passChoice,liveChoice],records,at,done)
 const view=(tracker,copies)=>prepare({tracker,blocks:[
  {...register([current],null,at),key:'mdopen',state:'MD'},
  {...register(copies,null,at),key:'gc',state:'MD',platform:'GovernmentContracts.us'}]},new Date(at))
 const previous=await work([project,retired],[index])
 assert.ok(previous.jobs.some(j=>j.type==='prepare'))
 for(const records of [[project,retired],[retired,project]]){
  const result=await work(records,[changed],defer(previous))
  assert.deepEqual(result.jobs.filter(j=>j.project).map(j=>[j.project,j.type,j.sequence]),[[project.id,'check source',9]])
  assert.ok(result.issues.includes(project.id+' verify county listings'))
  const checks=result.jobs.filter(j=>!j.project)
  assert.equal(checks.length,2)
  assert.ok(checks.every(j=>j.type==='verify date'&&!j.due))
  assert.deepEqual(checks[0].deadlineChecks.map(c=>[c.href,c.due]),[[href,a.due],[index.href,b.due]])
  const deferred=await work(records,[changed],defer(result))
  assert.deepEqual(deferred.jobs.map(j=>j.type),['check source'])
  const revised=await work(records,[{...changed,due:'2027-01-15'}],defer(result))
  assert.equal(revised.jobs.filter(j=>j.type==='verify date').length,2)
  const cards=view(records,[changed])
  assert.deepEqual(cards.filter(r=>!r.project).map(r=>[r.url,r.phase]).sort(),[[href,'Verify date'],[index.href,'Verify date']].sort())
  assert.equal(cards.find(r=>r.project===retired.id).status,'No bid')
  for(const peer of [index,{...changed,label:'Printed tote bags Lot 3 ('+id+')'},
   {...changed,buyer:'Virginia · verify issuer',state:'VA'},{...changed,posted:'2027-01-15'},
   {...changed,posted:'2026-12-01',due:'2026-12-11'}]){
   const out=await work(records,[peer])
   assert.ok(out.jobs.some(j=>j.type==='prepare'))
  }
  const extra={...changed,href:alias,label:label+' ('+id+' Addendum 2)'}
  const paired=await work(records,[changed,extra])
  assert.equal(paired.jobs.filter(j=>j.type==='verify date').length,3)
  assert.deepEqual((await work(records,[extra,changed],defer(paired))).jobs.map(j=>j.type),['check source'])
 }
})

test('a later index date cannot clear an overlapping issuer hold at midnight or during an outage',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const pages=slots.filter(p=>p.format==='gc')
 const now='2027-01-13T05:00:00.000Z'
 const project={...pass,stage:'Preparing',revision:5,due:b.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choices=[{id:project.id,revision:5,choice:'produce',sequence:17}]
 const mirror={...index,due:b.due,posted:a.due}
 const later={...mirror,posted:'2027-01-13'}
 const lost=retain(null,source([a]),source([]),now)
 const current=source([],lost)
 const capture=(row,n,failure)=>({...pages[n],checked:now,attempted:now,read:1,items:[row],failure})
 const check=(boards,receipts={},md=current)=>plan([md,...combine(boards,Date.parse(now))],
  {records:[]},choices,[project],now,receipts)
 const early=capture(mirror,0),late=capture(later,1)
 const missing={...early,items:[],read:0,missing:retain(null,early,source([]),now)}
 const distinct=await check([late])
 assert.deepEqual(distinct.jobs.map(j=>j.type),['prepare'])
 const active=await check([early])
 const paired=await check([late,early],defer(active))
 const failed=await check([late,{...early,failure:'timeout'}],defer(paired))
 const absent=await check([missing],defer(failed))
 for(const out of [active,paired,failed,absent]){
  const [hold,review]=out.jobs
  assert.deepEqual([hold.type,hold.project,hold.sequence],['check source',project.id,17])
  assert.equal(out.total,2)
  assert.deepEqual([review.type,review.project,review.due],[out===absent?'missing':'verify date',undefined,null])
  assert.deepEqual(review.deadlineChecks.map(c=>[c.href,c.due]),[[href,a.due],[index.href,b.due]])
  assert.equal(review.deadlineChecks[0].elapsed,true)
  assert.equal(review.deadlineChecks[0].missingSince,now)
  assert.equal(!!review.indexEvidence.unavailable,out===failed)
 }
 assert.deepEqual((await check([early,late,early],defer(paired))).jobs.map(j=>j.type),['check source'])
 const view=prepare({tracker:[project],blocks:[
  {...register([],register([a],null,at),now),key:'mdopen',state:'MD'},
  {...register([later,mirror],null,now),key:'gc',state:'MD',platform:'GovernmentContracts.us'}]},new Date(now))
 assert.equal(view.filter(j=>!j.project&&j.phase==='Verify date').length,2)
})

test('corrected and retained aliases rebind all checks, with independent department and receipt controls',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const pages=slots.filter(p=>p.format==='gc')
 const alias={...index,href:index.href.replace('77.htm','99.htm'),due:b.due}
 const project={...pass,stage:'Preparing',revision:5,due:a.due+'T16:00'}
 const choice={id:project.id,revision:5,choice:'produce',sequence:15}
 const origin={...pages[0],checked:at,attempted:at,read:1,items:[index]}
 const revision=(due,rev)=>({...pages[1],checked:at,attempted:at,read:1,items:[{...alias,due,rev}]})
 const check=(boards,receipts={},row=a)=>plan([source([row]),...combine(boards,Date.parse(at))],
  {records:[]},[choice],[project],at,receipts)
 const second=revision(b.due,'edition two'),third=revision(b.due,'edition three')
 const first=await check([origin,second])
 const updated=await check([third,origin],defer(first))
 const down=await check([origin,{...third,failure:'timeout'}],defer(updated))
 const missing={...third,read:0,items:[],missing:retain(null,third,source([]),at)}
 const removed=await check([missing,origin],defer(down))
 const recovered=await check([origin,third],defer(removed))
 for(const out of [first,updated,down,removed,recovered]){
  assert.equal(out.total,4)
  assert.equal(out.jobs[0].type,'check source')
  assert.ok(out.jobs.slice(1).every(j=>!j.project&&j.due===null&&j.deadlineChecks.length===3))
 }
 assert.equal(removed.jobs.filter(j=>j.type==='missing').length,1)
 assert.deepEqual((await check([third,origin],defer(recovered))).jobs.map(j=>j.type),['check source'])
 const fixed=revision(a.due,'edition four')
 assert.ok((await check([origin,fixed],defer(updated))).jobs.some(j=>j.type==='prepare'))
 assert.equal((await check([origin,fixed],defer(updated),{...a,buyer:'Other department'})).jobs[0].type,'check source')
})

test('an index-only preparation cannot choose among parallel issuer postings with the same closing day',async()=>{
 const project={...pass,stage:'Preparing',revision:6,due:a.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choice={id:project.id,revision:6,choice:'produce',sequence:21}
 const work=(md,copies,receipts={},p=project)=>plan([md,{key:'gc',items:copies,status:'updated'}],
  {records:[]},[choice],[p],at,receipts)
 const alias={...index,href:index.href.replace('77.htm','89.htm')}
 const twin={...a,buyer:'Library Department'}
 const revised={...a,posted:'2026-12-19'}
 const original=source([a,revised,twin])
 const initial=await work(original,[index,alias])
 assert.deepEqual(initial.jobs.filter(j=>j.project).map(j=>[j.type,j.sequence]),[['check source',21]])
 assert.equal(initial.jobs.filter(j=>j.type==='verify date'&&j.due===null).length,5)
 assert.ok(initial.jobs.slice(1).every(j=>j.note.includes('Multiple county listings')))
 const reverse=await work(source([twin,revised,a]),[alias,index],defer(initial))
 assert.deepEqual(reverse.jobs.map(j=>j.type),['check source'])
 const lost=retain(null,original,source([a]),at)
 const partial=await work(source([a],lost),[index,alias],defer(initial))
 assert.deepEqual(partial.jobs.map(j=>j.type).sort(),['check source','missing','missing','verify date','verify date','verify date'])
 const restored=await work(original,[index,alias],defer(partial))
 assert.deepEqual(restored.jobs,initial.jobs)
 const separate={...index,label:'Printed library bags ('+id+')'}
 for(const [md,copies] of [[source([a,a]),[index]],[original,[alias]],[original,[separate]],
    [original,[{...index,state:'VA',buyer:'Virginia · verify issuer'}]]]){
  assert.ok((await work(md,copies)).jobs.some(j=>j.type==='prepare'))
 }
})

test('matching corrections on both feeds cannot silently change an index-only project deadline',async()=>{
 const project={...pass,stage:'Preparing',revision:7,due:a.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choice={id:project.id,revision:7,choice:'produce',sequence:22}
 const work=(row,copy,p=project,done={},now=at)=>plan([source([row]),{key:'gc',status:'updated',items:[copy]}],
  {records:[]},[choice],[p],now,done)
 const revision={...index,due:b.due}
 const first=await work(a,index)
 assert.ok(first.jobs.some(j=>j.type==='prepare'))
 const changed=await work(b,revision,project,defer(first))
 assert.deepEqual(changed.jobs.filter(j=>j.project).map(j=>j.type),['check source'])
 assert.ok(changed.issues.includes(project.id+' verify county listings'))
 assert.equal(changed.total,3)
 assert.ok(changed.jobs.slice(1).every(j=>!j.due&&j.note.includes('linked project')))
 const cards=prepare({tracker:[project],blocks:[
  {...register([b],null,at),key:'mdopen',state:'MD'},
  {...register([revision],null,at),key:'gc',platform:'GovernmentContracts.us',state:'MD'}]},new Date(at))
 assert.deepEqual(cards.filter(r=>!r.project).map(r=>r.phase),['Verify date','Verify date'])
 const sameDay={...revision,posted:a.due}
 const check=await work({...b,posted:a.due},sameDay,project,defer(changed),'2027-01-12T14:00:00Z')
 assert.deepEqual(check.jobs.filter(j=>j.project).map(j=>j.type),['check source'])
 const fixed={...project,due:b.due+'T16:00'}
 assert.ok((await work(b,revision,fixed)).jobs.some(j=>j.type==='prepare'))
 const other={...revision,href:index.href.replace('77.htm','89.htm')}
 assert.ok((await work(b,other)).jobs.some(j=>j.type==='prepare'))
})

test('missing date evidence on the exact Maryland alias cannot validate an index-only preparation',async()=>{
 const project={...pass,stage:'Preparing',revision:8,due:a.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choice={id:project.id,revision:8,choice:'produce',sequence:23}
 const work=(row,copies,done={},now=at)=>plan([source([row]),{key:'gc',status:'updated',items:copies}],
  {records:[]},[choice],[project],now,done)
 const before=await work(a,[index])
 assert.ok(before.jobs.some(j=>j.type==='prepare'))
 const alias={...index,href:index.href.replace('77.htm','89.htm')}
 for(const [issuer,copy] of [[{...a,due:null},index],[{...a,posted:null},index],
  [a,{...index,due:null}],[a,{...index,posted:null}],[b,{...index,posted:null}]]){
  const held=await work(issuer,[copy],defer(before))
  assert.deepEqual(held.jobs.filter(j=>j.project).map(j=>[j.type,j.sequence]),[['check source',23]])
  assert.deepEqual(held.jobs.slice(1).map(j=>[j.type,j.due]),[['verify date',null],['verify date',null]])
  assert.ok(held.jobs.slice(1).every(j=>j.note.includes('incomplete')))
  assert.deepEqual((await work(issuer,[copy],defer(held))).jobs.map(j=>j.type),['check source'])
  const view=prepare({tracker:[project],blocks:[
   {...register([issuer],null,at),key:'mdopen',state:'MD'},
   {...register([copy],null,at),key:'gc',state:'MD',platform:'GovernmentContracts.us'}]},new Date(at))
  assert.deepEqual(view.filter(r=>!r.project).map(r=>r.phase),['Verify date','Verify date'])
  assert.ok((await work(a,[index],defer(held))).jobs.some(j=>j.type==='prepare'))
 }
 const unknown={...index,posted:null}
 const mixed=await work(a,[alias,unknown])
 assert.equal(mixed.jobs.filter(j=>j.type==='verify date').length,3)
 assert.deepEqual((await work(a,[unknown,alias],defer(mixed))).jobs.map(j=>j.type),['check source'])
 for(const other of [{...unknown,href:alias.href},{...unknown,label:'Library totes ('+id+')'},
  {...unknown,id:'7654321'},{...unknown,state:'VA',buyer:'Virginia · verify issuer'}]){
  assert.ok((await work(a,[other])).jobs.some(j=>j.type==='prepare'))
 }
})

test('retained Maryland dates cannot certify an undated alias or hold an unrelated later department',async()=>{
 const day='2027-01-13',now=day+'T14:00:00.000Z'
 const project={...pass,stage:'Preparing',revision:9,due:b.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choice={id:project.id,revision:9,choice:'produce',sequence:24}
 const work=(issuer,copies,done={},when=now)=>plan([issuer,{key:'gc',status:'updated',items:copies}],
  {records:[]},[choice],[project],when,done)
 const vanished=source([],retain(null,source([a]),source([]),now))
 const copy={...index,due:b.due,posted:null}
 const unknown=await work(vanished,[copy])
 assert.deepEqual(unknown.jobs.map(j=>j.type),['check source','verify date'])
 assert.equal(unknown.jobs[1].deadlineChecks.length,1)
 assert.match(unknown.jobs[1].note,/incomplete/)
 const renewed={...copy,posted:a.due}
 const disputed=await work(vanished,[renewed],defer(unknown))
 assert.deepEqual(disputed.jobs.map(j=>j.type),['check source','verify date'])
 assert.deepEqual(disputed.jobs[1].deadlineChecks.map(c=>c.due),[a.due,b.due])
 const separate={...copy,posted:day}
 assert.ok((await work(vanished,[separate])).jobs.some(j=>j.type==='prepare'))
 const different={...a,buyer:'Library Department',posted:day,due:'2027-01-28'}
 const old={...index,posted:null}
 assert.ok((await work(source([different]),[old])).jobs.some(j=>j.type==='prepare'))
 const gap=source([],retain(null,source([b]),source([]),now))
 const back=source([b],retain(gap.missing,gap,source([b]),now))
 const first=await work(source([b]),[copy])
 assert.deepEqual((await work(back,[copy])).jobs,first.jobs)
 assert.deepEqual((await work(back,[copy],defer(first))).jobs.map(j=>j.type),['check source'])
})

test('an expired undated issuer remains a review reason only while its exact linked alias may overlap',async()=>{
 const now='2027-01-13T14:00:00.000Z'
 const project={...pass,stage:'Preparing',revision:3,due:b.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choice={id:project.id,revision:3,choice:'produce',sequence:25}
 const check=(posted,issuer=a)=>plan([source([{...issuer,posted:null}]),
  {key:'gc',status:'updated',items:[{...index,posted,due:b.due}]}],{records:[]},[choice],[project],now)
 const out=await check(a.due)
 assert.deepEqual(out.jobs.map(j=>j.type),['check source','verify date'])
 assert.equal(out.jobs[1].deadlineChecks.length,1)
 assert.match(out.jobs[1].note,/incomplete/)
 const revised=await check('2026-12-30',{...a,due:'2027-01-10'})
 const original=await check('2026-12-30')
 assert.notEqual(revised.jobs[1].key,original.jobs[1].key)
 assert.ok((await check('2027-01-13')).jobs.some(j=>j.type==='prepare'))
 assert.ok((await check('2026-12-01',{...a,due:'2026-12-12'})).jobs.some(j=>j.type==='prepare'))
})

test('collapsed Maryland copies cannot lend their posting day to an undated linked observation',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const pages=slots.filter(p=>p.format==='gc')
 const project={...pass,stage:'Preparing',revision:9,due:a.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choice={id:project.id,revision:9,choice:'produce',sequence:26}
 const unknown={...index,posted:null},older={...index,posted:'2026-12-10'}
 const alias={...unknown,href:unknown.href.replace('77.htm','78.htm')}
 const check=(copies,done={},p=project,issuer=a)=>{
  const boards=copies.map((i,n)=>({...pages[n],checked:at,attempted:at,read:1,items:[i]}))
  return plan([source([issuer]),...combine(boards,Date.parse(at))],{records:[]},[choice],[p],at,done)
 }
 const first=await check([index,older])
 assert.ok(first.jobs.some(j=>j.type==='prepare'))
 const mixed=await check([index,older,unknown],defer(first))
 assert.deepEqual(mixed.jobs.map(j=>j.type),['check source','verify date','verify date'])
 assert.equal(mixed.jobs[0].sequence,26)
 assert.ok(mixed.jobs.slice(1).every(j=>j.note.includes('incomplete')&&!j.due&&!j.project))
 assert.equal(mixed.jobs.find(j=>j.feed==='gc').indexEvidence.variants,3)
 const view=prepare({tracker:[project],blocks:[
  {...register([a],null,at),key:'mdopen',state:'MD'},
  {...register([unknown,index,older],null,at),key:'gc',state:'MD',platform:'GovernmentContracts.us'}]},new Date(at))
 assert.deepEqual(view.filter(r=>!r.project).map(r=>r.phase),Array(4).fill('Verify date'))
 const done=defer(mixed)
 assert.deepEqual((await check([unknown,index,unknown,older],done)).jobs.map(j=>j.type),['check source'])
 for(const copies of [[index,unknown],[unknown],[index,unknown,{...older,posted:'2026-12-11'}]]){
  const changed=await check(copies,done)
  assert.deepEqual(changed.jobs.map(j=>j.type),['check source','verify date','verify date'])
  assert.ok(changed.jobs.slice(1).every(j=>!done[j.key]))
 }
 for(const copies of [[index,older],[index,alias],[alias,older],[index,{...unknown,label:'Another lot ('+id+')'}]]){
  assert.ok((await check(copies,done)).jobs.some(j=>j.type==='prepare'))
 }
 // Do not drop a correctly dated conflict on a second project just
 // because another observation of the same exact URL has no date.
 const issuer={...project,url:a.href,links:[{url:a.href}]}
 assert.ok((await check([unknown,index],{},issuer)).jobs.some(j=>j.type==='prepare'))
 assert.equal((await check([index,unknown],{},issuer,b)).jobs[0].type,'check source')
})

test('losing either sibling of a mixed index result keeps the linked source hold across pages',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const [p,q]=slots.filter(p=>p.format==='gc')
 const project={...pass,stage:'Preparing',revision:10,due:a.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choice={id:project.id,revision:10,choice:'produce',sequence:27}
 const dated={...p,read:1,checked:at,attempted:at,items:[index]}
 const undated={...q,read:1,checked:at,attempted:at,items:[{...index,posted:null}]}
 const lost=board=>({...board,items:[],read:0,missing:retain(null,board,source([]),at)})
 const check=(boards,receipts={})=>plan([source([a]),...combine(boards,Date.parse(at))],
  {records:[]},[choice],[project],at,receipts)
 const done=defer(await check([dated,undated]))
 for(const pair of [[dated,lost(undated)],[lost(dated),undated]]){
  const out=await check(pair,done)
  assert.deepEqual(out.jobs.map(j=>j.type),['check source','verify date','verify date'])
  assert.ok(out.jobs.slice(1).every(j=>j.note.includes('incomplete')))
  const view=prepare({tracker:[project],blocks:[{...register([a],null,at),key:'mdopen',state:'MD'},
   ...pair.map(board=>({...register(board.items,register(board.missing?.items||[],null,at),at),
    key:board.key,state:'MD',platform:'GovernmentContracts.us'}))]},new Date(at))
  assert.equal(view.filter(r=>!r.project&&r.phase==='Verify date').length,2)
  assert.deepEqual((await check(pair.reverse(),defer(out))).jobs.map(j=>j.type),['check source'])
  assert.deepEqual((await check([dated,undated],defer(out))).jobs.map(j=>j.type),['check source','verify date','verify date'])
 }
 assert.ok((await check([dated,{...undated,items:[index]}])).jobs.some(j=>j.type==='prepare'))
})

test('a reused alias requires current exact buyer evidence through an outage and an undated amendment',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const pages=slots.filter(p=>p.format==='gc')
 const project={...pass,stage:'Preparing',revision:11,due:a.due+'T16:00',url:index.href,links:[{url:index.href}]}
 const choice={id:project.id,revision:11,choice:'produce',sequence:33}
 const lot={...index,due:'',label:'School bags Lot 2 ('+id+')'}
 const addendum={...index,due:null,label:label+' ('+id+' Addendum 2)',posted:'2026-12-24'}
 const check=(issuer,copies,done={},now=at)=>{
  const boards=copies.map((i,n)=>({...pages[n],checked:now,attempted:now,read:1,items:[i]}))
  return plan([issuer,...combine(boards,Date.parse(now))],{records:[]},[choice],[project],now,done)
 }
 const ready=await check(source([a]),[index,lot])
 assert.equal(ready.jobs[0].type,'prepare')
 const down={...source([a]),status:'failed'}
 for(const issuer of [down,source([{...a,buyer:'Other Department'}]),source([]),source([{...a,posted:'2026-02-30'}])]){
  const held=await check(issuer,[lot,index],defer(ready))
  assert.deepEqual(held.jobs.filter(j=>j.project).map(j=>[j.type,j.sequence]),[['check source',33]])
 }
 const revised=await check(down,[lot,addendum,index],defer(ready))
 assert.equal(revised.jobs[0].type,'check source')
 assert.equal(revised.jobs.filter(j=>j.reusedIndex).length,3)
 assert.ok(revised.jobs.slice(1).every(j=>(j.label===lot.label?j.deadlineChecks.length===1:j.note.includes('incomplete'))&&!j.due))
 const back=await check(source([a]),[index,lot,addendum],defer(revised))
 assert.equal(back.jobs[0].type,'check source')
 assert.equal(back.jobs.filter(j=>j.deadlineChecks?.length===3).length,3)
 assert.deepEqual((await check(source([a]),[lot,addendum,index],defer({...back,jobs:[...back.jobs,...revised.jobs]}))).jobs.map(j=>j.type),['check source'])
 const later=await check(source([a]),[lot,addendum,index],{},'2027-01-13T14:00:00.000Z')
 assert.equal(later.total,2)
 assert.ok(later.jobs.every(j=>!j.project&&j.type==='verify date'&&!j.due&&j.reusedIndex))
 assert.equal((await check(source([a]),[lot,index],defer(back))).jobs[0].type,'prepare')
})

test('a delayed UPDATED search hit cannot erase a linked Maryland date conflict during outage or recovery',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const pages=slots.filter(p=>p.format==='gc')
 const sibling={...a,id:'4567890',href:montgomeryUrl+'&number=4567890',label:'Library bags'}
 const projects=[a,sibling].map((row,i)=>({...pass,id:'ES-90'+i,stage:'Preparing',revision:12,
  code:row.id,due:row.due+'T16:00',url:row.href,links:[{url:row.href}]}))
 const choices=projects.map((p,i)=>({id:p.id,revision:p.revision,choice:'produce',sequence:34+i}))
 const mirror={...index,due:b.due,posted:'2026-12-14'}
 const update={...mirror,posted:'2026-12-20',label:label+' - UPDATED ('+id+')',
  href:index.href.replace('77.htm','99.htm')}
 const lot={...mirror,due:null,label:'Printed school tote bags Lot 2 ('+id+')'}
 const check=(copies,done={},failure=false,issuer=source([a,sibling]))=>{
  const boards=copies.map((i,n)=>({...pages[n],checked:at,attempted:at,read:1,items:[i],
   ...(i===update&&failure?{failure:'timeout'}:{})}))
  return plan([issuer,...combine(boards,Date.parse(at))],{records:[]},choices,projects,at,done)
 }
 const held=out=>assert.deepEqual(out.jobs.filter(j=>j.project).map(j=>[j.type,j.project,j.sequence]),
  [['check source','ES-900',34],['prepare','ES-901',35]])
 const original=await check([mirror])
 held(original)
 const failed=await check([mirror,update],{},true)
 held(failed)
 const restored=await check([update,mirror])
 held(restored)
 for(const out of [failed,restored,await check([mirror,lot,update],{},true),
  await check([update,lot,mirror],{},false,{...source([a,sibling]),status:'failed'})]){
  held(out)
  const checks=out.jobs.filter(j=>j.deadlineChecks?.some(c=>c.feed==='mdopen'))
  assert.equal(checks.length,2)
  assert.ok(checks.every(j=>!j.project&&!j.due&&j.type==='verify date'))
  assert.deepEqual(checks[0].deadlineChecks.map(c=>c.due),[a.due,b.due])
 }
 const same={...update,href:mirror.href}
 const reused=await check([same,mirror])
 held(reused)
 assert.equal(reused.jobs.filter(j=>j.reusedIndex).length,2)
 const renewal=await check([mirror,same,lot],defer(reused))
 held(renewal)
 assert.equal(renewal.jobs.filter(j=>j.reusedIndex).length,3)
 const repeat=await check([mirror,update,mirror],defer(restored))
 held(repeat)
 assert.equal(repeat.total,2)
 const fixed=await check([{...mirror,due:a.due},{...update,due:a.due}])
 assert.deepEqual(fixed.jobs.filter(j=>j.project).map(j=>j.type),['prepare','prepare'])
})

test('a surviving later posting cannot erase a missing overlapping day on the same Maryland link',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const pages=slots.filter(p=>p.format==='gc')
 const now='2027-01-13T05:00:00.000Z'
 const other={...b,id:'4567890',href:montgomeryUrl+'&number=4567890',label:'Library bags'}
 const projects=[index,other].map((r,n)=>({...pass,id:'ES-90'+n,stage:'Preparing',revision:13,
  code:r.id,due:b.due+'T16:00',url:r.href,links:[{url:r.href}]}))
 const choices=projects.map((p,n)=>({id:p.id,revision:13,choice:'produce',sequence:36+n}))
 const county=source([other],retain(null,source([a,other]),source([other]),now))
 const check=(boards,done={},issuer=county)=>plan([issuer,...combine(boards,Date.parse(now))],
  {records:[]},choices,projects,now,done)
 const board=(item,n)=>({...pages[n],checked:now,attempted:now,items:[item],read:1})
 const absent=p=>({...p,items:[],read:0,missing:retain(null,p,source([]),now)})
 const tasks=o=>o.jobs.filter(j=>j.project).map(j=>[j.type,j.project,j.sequence])
 for(const name of [index.label,label+' ('+id+' Addendum 2)']){
  const first=board({...index,label:name,due:b.due,posted:a.due},0)
  const last=board({...first.items[0],posted:'2027-01-13'},1)
  const both=await check([first,last])
  const held=[['check source','ES-900',36],['prepare','ES-901',37]]
  assert.deepEqual(tasks(both),held)
  const gone=absent(first)
  const lost=await check([gone,last],defer(both))
  assert.deepEqual(tasks(lost),held)
  assert.equal(lost.total,3)
  const j=lost.jobs.find(j=>!j.project)
  assert.equal(j.type,'verify date')
  assert.equal(j.indexEvidence.variants,2)
  assert.deepEqual(j.deadlineChecks.map(d=>d.due),[a.due,b.due])
  const unavailable=await check([last,{...gone,failure:'timeout'}],defer(lost))
  assert.deepEqual(tasks(unavailable),held)
  assert.ok(unavailable.jobs.find(j=>!j.project).indexEvidence.unavailable)
  const recovered=await check([gone,last],defer(unavailable))
  assert.deepEqual(tasks(recovered),held)
  assert.equal(recovered.total,3)
  const [flipped]=combine([absent(last),first],Date.parse(now))
  assert.equal(flipped.items[0].posted,a.due)
  assert.equal(flipped.items[0].missingSince,undefined)
  assert.deepEqual(flipped.items[0].indexPostings,[a.due,'2027-01-13'])
  const [duplicate]=combine([gone,first],Date.parse(now))
  assert.deepEqual(duplicate.items,first.items)
  assert.equal(duplicate.missing.items.length,0)
  const update=board({...last.items[0],label:name.replace(' (',' - UPDATED (')},2)
  const withUpdate=await check([last,gone,update],defer(lost))
  assert.deepEqual(tasks(withUpdate),held)
  const cards=prepare({tracker:projects,blocks:[
   {...register([],register([a],null,at),now),key:'mdopen',state:'MD'},
   {...register([],register(first.items,null,at),now),key:first.key,state:'MD',platform:'GovernmentContracts.us'},
   {...register(last.items,null,now),key:last.key,state:'MD',platform:'GovernmentContracts.us'}
  ]},new Date(now))
  assert.ok(cards.some(c=>c.url===index.href&&!c.project&&c.phase==='Verify date'&&c.posted==='2027-01-13'))
  assert.equal((await check([last,gone],defer(lost))).total,2)
  assert.deepEqual(tasks(await check([last,gone],{}, {...county,status:'failed'})),held)
  assert.deepEqual(tasks(await check([last])),[['prepare','ES-900',36],['prepare','ES-901',37]])
 }
})

test('coexisting posting days survive partial cleanup, split lots, page moves and a returning supplement',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const pages=slots.filter(p=>p.format==='gc')
 const now='2027-01-13T05:00:00.000Z'
 const copy={...index,label:label+' ('+id+' Addendum 2)',posted:a.due,due:b.due}
 const newer={...copy,posted:'2027-01-13'}
 const lot={...newer,label:label+' Lot 2 ('+id+')',href:copy.href.replace('77.htm','78.htm')}
 const sibling={...lot,id:'4567890',href:lot.href.replace('78.htm','79.htm'),label:'Library bags (4567890)'}
 const project={...pass,stage:'Preparing',revision:14,due:b.due+'T16:00',url:copy.href,links:[{url:copy.href}]}
 const choice={id:project.id,revision:14,choice:'produce',sequence:38}
 const issuer=source([],retain(null,source([a]),source([]),now))
 const page=(items,n,prev)=>({...pages[n],checked:now,attempted:now,items,read:items.length,
  missing:prev&&retain(prev.missing,prev,{items},now)})
 const check=(boards,done={})=>plan([issuer,...combine(boards,Date.parse(now))],{records:[]},[choice],[project],now,done)
 const initial=page([copy,lot,newer,sibling],0)
 const before=await check([initial])
 const visible=page([sibling,newer],0,initial)
 const moved=page([lot],1)
 const after=await check([visible,moved],defer(before))
 const tasks=out=>out.jobs.filter(j=>j.project).map(j=>[j.type,j.sequence])
 assert.deepEqual(tasks(before),[['check source',38]])
 assert.deepEqual(tasks(after),tasks(before))
 assert.deepEqual(after.jobs.filter(j=>!j.project).map(j=>[j.type,j.indexEvidence?.variants]),[['verify date',2]])
 assert.deepEqual(visible.missing.items.map(i=>i.posted).sort(),[a.due,newer.posted])
 const again=page([newer,sibling],0,visible)
 assert.deepEqual(again.missing,visible.missing)
 const absent=page([sibling],0,again)
 const gone=await check([moved,absent],defer(before))
 assert.deepEqual(tasks(gone),tasks(before))
 const changed={...newer,due:'2027-01-16'}
 for(const boards of [[page([changed,sibling],0,absent),moved],
  [moved,page([changed],2),absent]]){
  const back=await check(boards,defer(before))
  assert.deepEqual(tasks(back),tasks(before))
  assert.ok(back.jobs.every(j=>j.project||j.label===changed.label&&!j.due))
  assert.ok(back.jobs.some(j=>j.deadlineChecks?.some(d=>d.due===changed.due)))
 }
 const dir=register(visible.items,register(initial.items,null,now),now)
 const cards=prepare({tracker:[project],blocks:[
  {...register([],register([a],null,at),now),key:'mdopen',state:'MD'},
  {...dir,key:pages[0].key,state:'MD',platform:'GovernmentContracts.us'},
  {...register(moved.items,null,now),key:pages[1].key,state:'MD',platform:'GovernmentContracts.us'}
 ]},new Date(now))
 assert.ok(cards.some(c=>c.url===copy.href&&!c.project&&c.phase==='Verify date'&&c.posted===newer.posted))
 // A solitary in-place edit and duplicate copies remain one revision.
 assert.deepEqual(retain(null,source([copy,copy]),source([changed]),now).items,[])
 assert.equal(register([changed],register([copy,copy],null,now),now).rows.length,1)
})

test('a later index-only repost outlives two withdrawn departments without inheriting either date',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const pages=slots.filter(p=>p.format==='gc')
 const before='2027-01-15T04:59:59.999Z',now='2027-01-15T05:00:00.000Z'
 const old=[a,{...b,buyer:'Library Department'}]
 const county=source([],retain(null,source(old),source([]),before))
 const updates=old.map(({due},i)=>({...index,due,posted:'2027-01-10',
  label:label+' ('+id+' Addendum '+(i+1)+')',href:index.href.replace('77.htm',(81+i)+'.htm')}))
 const later={...index,due:'2027-01-31',posted:'2027-01-15'}
 const board=(row,i,gone=false)=>({...pages[i],checked:before,attempted:before,
  read:gone?0:1,items:gone?[]:[row],...(gone?{missing:retain(null,source([row]),source([]),before)}:{})})
 const lost=updates.map((r,i)=>board(r,i,true))
 const batch=(rows,when=now,done={},md=county)=>plan([md,...combine(rows,Date.parse(when))],
  {records:[]},[],[],when,done)
 const view=(item,when)=>prepare({tracker:[],blocks:[
  {...register([],register(old,null,at),before),key:'mdopen',state:'MD'},
  ...updates.map((r,i)=>({...register([],register([r],null,before),before),key:pages[i].key,platform:'GovernmentContracts.us'})),
  {...register([item],null,when),key:pages[2].key,platform:'GovernmentContracts.us'}
 ]},new Date(when)).find(r=>r.url===item.href)
 const current=board(later,2)
 const expected=await batch([current],now,{},source([]))
 const clean=await batch([...lost,current])
 assert.deepEqual(clean.jobs,expected.jobs)
 assert.deepEqual(clean.jobs.map(j=>[j.type,j.due]),[['screen',later.due]])
 assert.equal(view(later,now).phase,'Open')
 assert.equal((await batch([current,...lost.toReversed()],now,defer(clean))).total,0)
 const stale={...lost[0],failure:'layout'}
 assert.equal((await batch([stale,current,lost[1]],now,defer(clean))).total,0)
 for(const posted of [a.due,b.due]){
  const item={...later,posted},seen=board(item,2)
  const held=await batch([stale,lost[1],seen],now,defer(clean))
  assert.equal(held.total,1)
  assert.equal(held.jobs[0].type,'verify date')
  assert.deepEqual(held.jobs[0].deadlineChecks.map(r=>r.due),[...old.filter(r=>r.due>=posted).map(r=>r.due),later.due])
  assert.equal(view(item,now).phase,'Verify date')
  assert.equal((await batch([seen,lost[1],stale],now,defer(held))).total,0)
  const transition=await batch([seen,lost[1],stale],before)
  assert.ok(transition.jobs.some(j=>j.type==='missing'&&j.buyer==='Library Department'))
  assert.ok(held.jobs.every(j=>!j.project&&!j.due))
 }
 const unknown=await batch([...lost,board({...later,posted:null},2)])
 assert.equal(unknown.jobs[0].type,'verify date')
 const newer={...a,buyer:'New Department',posted:later.posted,due:later.due}
 const fresh=await batch([current,...lost],now,{},source([newer],county.missing))
 assert.ok(fresh.jobs.every(j=>j.type==='screen'&&j.due===later.due))
 assert.ok(fresh.jobs.some(j=>j.buyer===newer.buyer))
})

test('stale departments lose overlap independently at the Eastern retention boundary',async()=>{
 const old=[a,{...b,buyer:'Library Department'}]
 const snapshot=source([],retain(null,source(old),source([]),at))
 const mirror={...index,posted:a.due,due:'2027-02-23'}
 const blocks=[{...register([],register(old,null,at),at),key:'mdopen',state:'MD'},
  {...register([mirror],null,'2027-01-12T17:00:00Z'),platform:'GovernmentContracts.us'}]
 for(const [when,count] of [['2027-02-12T04:59:59.999Z',2],['2027-02-12T05:00:00.000Z',1],
  ['2027-02-14T04:59:59.999Z',1],['2027-02-14T05:00:00.000Z',0]]){
  const result=await run(snapshot,[mirror],{},when)
  assert.equal(result.jobs.length,1)
  const [j]=result.jobs
  assert.equal(j.type,count?'verify date':'screen')
  assert.equal(j.deadlineChecks?.filter(d=>d.elapsed).length??0,count)
  const card=prepare({tracker:[],blocks},new Date(when)).find(r=>r.url===mirror.href)
  assert.equal(card.phase,count?'Verify date':'Open')
 }
})

test('a missing close cannot backdate a later Maryland supplement into a closed department',async()=>{
 const {countyHistory}=await import('../public/notice-key.js')
 const now='2027-01-16T05:00:00.000Z',day=now.slice(0,10)
 const prior=[a,{...b,buyer:'Library Department'}]
 const county={...a,buyer:'New Department',posted:'2027-01-15',due:'2027-01-31'}
 const lost=retain(null,source(prior),source([]),now)
 const mirror={...index,posted:county.posted,due:county.due}
 const extra={...mirror,label:label+' ('+id+' Addendum 3)',href:index.href.replace('77.htm','83.htm'),
  due:null,missingSince:now}
 const previous=[...prior,county]
 const historical=(r)=>[...countyHistory(previous,day,[mirror,r])].map(i=>i.due)
 assert.deepEqual(historical(extra),[a.due,b.due])
 assert.deepEqual(historical({...extra,posted:b.due}),[a.due])
 for(const posted of [null,'2027-01-17','invalid',a.due])
  assert.deepEqual(historical({...extra,posted}),[])
 const batch=(issuer,r,receipts={})=>plan([issuer,{key:'gc',items:[mirror],missing:{items:[r]},status:'updated'}],
  {records:[]},[],[],now,receipts)
 const solo=await batch(source([county]),extra)
 const current=await batch(source([county],lost),extra)
 assert.deepEqual(current.jobs,solo.jobs)
 assert.equal((await batch(source([county],lost),extra,defer(solo))).total,0)
 const touch={...county,posted:b.due}
 const overlap=await batch(source([touch],lost),extra,defer(current))
 assert.equal(overlap.total,3)
 for(const j of overlap.jobs){
  assert.equal(j.due,null)
  assert.deepEqual(j.deadlineChecks.filter(r=>r.elapsed).map(r=>r.due),[b.due])
  assert.ok(j.deadlineChecks.some(r=>r.addendum===3&&r.missingSince===now&&!r.due))
 }
})

test('only the overlapping department and exact stale supplement enter a repost review',async()=>{
 const {combine,slots}=await import('../src/network.js')
 const {deadlineSources}=await import('../public/markets.js')
 const now='2027-01-16T05:00:00.000Z'
 const pages=slots.filter(p=>p.format==='gc')
 const old=[a,{...b,buyer:'Library Department'}]
 const current={...a,buyer:'New Department',posted:b.due,due:'2027-01-31'}
 const md=source([current],retain(null,source(old),source([]),now))
 const mirror={...index,posted:'2027-01-15',due:current.due}
 const add={...mirror,label:label+' ('+id+' Addendum 2)',due:'2027-01-28'}
 const lot={...mirror,label:'Unrelated school bags ('+id+')',due:'2027-01-30'}
 const independent={...lot,href:lot.href.replace('77.htm','92.htm')}
 const owner=(i,n)=>({...pass,id:'ES-'+n,url:i.href,links:[{url:i.href}],stage:'Preparing',
  revision:1,due:i.due+'T14:00',name:i.label})
 const records=[owner(mirror,901),owner(independent,902)]
 const decisions=records.map((p,i)=>({id:p.id,choice:'produce',revision:1,sequence:i+1}))
 const page=(i,n)=>({...pages[n],read:1,items:[i],checked:now,attempted:now})
 const absent=(i,n)=>({...page(i,n),read:0,items:[],missing:{items:[{...i,missingSince:now}]}})
 const check=(boards,done={})=>plan([md,...combine(boards,Date.parse(now))],{records:[]},decisions,records,now,done)
 const others=[page(mirror,0),page(lot,1),page(independent,2)]
 for(const due of [add.due,null]){
  const lost=absent({...add,due},3)
  const first=await check([...others,lost])
  const down={...lost,failure:'layout'}
  const changed=await check([down,...others],defer(first))
  const jobs=changed.jobs.filter(j=>!j.project&&j.label.startsWith(label))
  assert.equal(jobs.length,3)
  assert.deepEqual(changed.jobs.filter(j=>j.project).map(j=>[j.type,j.project]),
   [['check source','ES-901'],['prepare','ES-902']])
  for(const job of jobs){
   assert.equal(job.due,null)
   assert.deepEqual(job.deadlineChecks.filter(d=>d.elapsed).map(d=>d.due),[b.due])
   assert.equal(job.deadlineChecks.length,4)
   assert.ok(job.deadlineChecks.find(d=>d.addendum===2).indexEvidence.unavailable)
   const html=deadlineSources(job)
   assert.match(html,/Addendum 2.*No longer listed.*Last saved copy/)
   assert.equal(html.match(/Last saved copy/g).length,1)
   assert.match(job.note,/Index evidence unavailable/)
  }
  assert.equal((await check([...others.toReversed(),down],defer(changed))).jobs.filter(j=>j.key).length,0)
  const back=await check([lost,...others],defer(changed))
  assert.ok(back.jobs.some(j=>j.deadlineChecks?.length===4))
  assert.ok(back.jobs.every(j=>!deadlineSources(j).includes('Last saved copy')))
 }
})

test('a retained observation outside a short county comparison still warns every reviewer',async()=>{
 const {disputedCountyDates}=await import('../src/index-versions.js')
 const {deadlineSources}=await import('../public/markets.js')
 const jobs=Array.from({length:11},(_,n)=>({job:{
  type:'screen',key:'sample-'+n,feed:n?'gc':'mdopen',href:n?index.href:href,
  label:n?label+' ('+id+' Addendum '+n+')':label,due:n?a.due:b.due,
  indexEvidence:n===8?{unavailable:true}:undefined
 }}))
 await disputedCountyDates(new Map([[label,jobs]]),async v=>JSON.stringify(v),false)
 assert.ok(jobs.every(({job})=>job.note.includes('Index evidence unavailable.')))
 const full=jobs.filter(({job})=>job.deadlineChecks.length===11)
 assert.equal(full.length,1)
 assert.equal(deadlineSources(full[0].job).match(/Last saved copy/g).length,1)
 assert.equal(jobs.filter(({job})=>job.deadlineGroup&&!deadlineSources(job).includes('Last saved copy')).length,9)
})

test('a withdrawn alias without a close carries its own posting bound into the county directory',async()=>{
 const now='2027-01-16T05:00:00.000Z'
 const old=[a,{...b,buyer:'Library Department'}]
 const newer={...a,buyer:'New Department',posted:'2027-01-15',due:'2027-01-31'}
 const moved={...index,href:index.href.replace('77.htm','91.htm'),posted:newer.posted,due:newer.due}
 const county=source([newer],retain(null,source(old),source([newer]),now))
 const other={...moved,href:index.href,label:'Other school bags ('+id+')'}
 const live={...pass,stage:'Preparing',revision:9,due:'2027-01-30T16:00',url:index.href,links:[{url:index.href}]}
 const make=(lost,tracker)=>prepare({tracker,blocks:[
  {...register([newer],register(old,null,at),now),key:'mdopen',state:'MD'},
  {...register([moved,other],register([lost],null,at),now),key:'gc',state:'MD',platform:'GovernmentContracts.us'}
 ]},new Date(now))
 for(const posted of ['2027-01-09',null,b.due,newer.posted]){
  const lost={...index,due:null,posted,missingSince:now}
  for(const tracker of [[],[live]]){
   const work=await plan([county,{key:'gc',items:[moved,other],missing:{items:[lost]},status:'updated'}],
    {records:[]},[],tracker,now)
   const review=posted!==newer.posted||tracker.length>0
   const card=make(lost,tracker)
   assert.equal(work.jobs.find(j=>j.buyer===newer.buyer).type,review?'verify date':'screen')
   assert.equal(card.find(c=>c.buyer===newer.buyer).phase,review?'Verify date':'Open')
   assert.equal(card.filter(c=>c.removed&&c.phase==='Removed').length,3)
   if(tracker.length){
    assert.equal(work.jobs[0].type,'check source')
    assert.equal(card.find(c=>c.project===live.id).phase,'Verify date')
    assert.ok(card.every(c=>!c.project||c.source==='Easy Supply'))
   }
  }
  const expired=make(lost,[{...live,due:a.due}]).find(c=>c.project===live.id)
  assert.equal(expired.phase,'Expired')
  const canceled=make(lost,[{...live,stage:'Canceled'}]).find(c=>c.project===live.id)
  assert.equal(canceled.phase,'Removed')
 }
})

test('an independent live detail cannot clear an unresolved county alias on the same project',async()=>{
 const sibling={...index,due:'2027-01-13',href:index.href.replace('77.htm','302.htm'),label:'Separate school supplies ('+id+')'}
 const live={...pass,agency:'Other, MD',stage:'Preparing',name:sibling.label,revision:1,due:sibling.due+'T15:00',
  url:sibling.href,links:[{url:sibling.href},{url:index.href}]}
 const decision={id:live.id,choice:'produce',revision:1,sequence:1}
 const check=async(posted,now=at)=>{
  const previous={...index,posted,due:b.due}
  const missing={...previous,missingSince:at}
  const gc={key:'gc',items:[sibling],missing:{items:[missing]},status:'updated'}
  const queue=await plan([source([a]),gc],{records:[]},[decision],[live],now)
  const blocks=[
   {...register([a],null,now),key:'mdopen',state:'MD'},
   {...register([sibling],register([previous],null,at),now),key:'gc',state:'MD',platform:'GovernmentContracts.us'}
  ]
  for(const order of [blocks,blocks.toReversed()]){
   const cards=prepare({tracker:[live],blocks:order},new Date(now))
   const tracked=cards.filter(c=>c.project===live.id)
   assert.equal(tracked.length,1)
   assert.equal(tracked[0].url,sibling.href)
   assert.equal(tracked[0].phase,now===at?'Verify date':'Expired',String(posted))
   assert.ok(cards.every(c=>!c.removed||c.phase==='Removed'))
  }
  return queue.jobs.filter(j=>j.project===live.id).map(j=>j.type)
 }
 for(const date of [null,'invalid','2026-11-31',a.posted]){
  assert.deepEqual(await check(date),['check source'],String(date))
  assert.deepEqual(await check(date,'2027-01-15T05:00:00.000Z'),[])
 }
})

test('future and inverted posting windows cannot clear an exact alias or create a new deadline',async()=>{
 const live={...pass,stage:'Preparing',revision:5,url:index.href,links:[{url:index.href}],due:a.due+'T16:00'}
 const choice={id:live.id,choice:'produce',revision:5,sequence:19}
 for(const posted of ['2026-12-27','2027-01-13']){
  for(const [issuer,copy] of [[a,{...index,posted}],[{...a,posted},index]]){
   const work=done=>plan([source([issuer]),{key:'gc',status:'updated',items:[copy]}],{records:[]},[choice],[live],at,done)
   const first=await work()
   assert.deepEqual(first.jobs.filter(j=>j.project).map(j=>j.type),['check source'])
   assert.equal(first.jobs.filter(j=>j.type==='verify date'&&!j.due&&j.note.includes('incomplete')).length,2)
   assert.deepEqual((await work(defer(first))).jobs.map(j=>j.type),['check source'])
   const blocks=[{...register([issuer],null,at),key:'mdopen',state:'MD'},
    {...register([copy],null,at),key:'gc',state:'MD',platform:'GovernmentContracts.us'}]
   for(const order of [blocks,blocks.toReversed()]){
    const cards=prepare({tracker:[live],blocks:order},new Date(at))
    assert.equal(cards.find(c=>c.project===live.id).phase,'Verify date')
   }
  }
 }
})

test('an incomplete index link on a past pass does not suspend a separate confirmed issuer link',async()=>{
 const live={...pass,id:'ES-901',stage:'Preparing',revision:1,due:a.due+'T16:00'}
 const former={...pass,url:index.href,links:[{url:index.href}]}
 const choice={id:live.id,choice:'produce',revision:1,sequence:20}
 const work=(copy,records)=>plan([source([a]),{key:'gc',status:'updated',items:[copy]}],{records:[]},[choice],records,at)
 for(const records of [[former,live],[live,former]]){
  for(const posted of [null,'2026-12-30']){
   const out=await work({...index,posted},records)
   assert.deepEqual(out.jobs.filter(j=>j.project).map(j=>[j.project,j.type]),[[live.id,'prepare']])
  }
  const conflict=await work({...index,due:b.due},records)
  assert.deepEqual(conflict.jobs.filter(j=>j.project).map(j=>j.type),['check source'])
 }
})
