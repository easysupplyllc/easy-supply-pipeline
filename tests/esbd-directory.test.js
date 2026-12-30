import test from 'node:test'
import assert from 'node:assert/strict'
import {register} from '../src/register.js'
import {directoryProject} from '../src/directory.js'
import {supplyLead,texasSummary,texasReviewHTML,noticeSearch,noticeCSV} from '../public/directory.js'
import {prepare} from '../public/trades.js'
import {esbdHold} from '../public/esbd-dates.js'

const now=new Date('2026-12-27T17:50:00Z')
const id='TEST123',buyer='Texas agency 001',due='2027-01-09'
const href='https://www.txsmartbuy.gov/esbd/'+id
const project={id:'ES-X',code:id,name:'Bags',agency:buyer,stage:'Preparing',
 choice:'produce',url:href,due:due+'T14:00'}
function page(key,patch={}){
 const r={id,buyer,due,href,clock:'10:00',fit:1,removed:'',...patch}
 return {key,state:'TX',name:'Texas',checked:'2026-12-27T16:00:00Z',stale:!!r.stale,
  rows:[[r.id,'Bags',r.buyer,r.due,r.href,r.fit,r.removed,'2026-12-08',r.clock]]}
}
const cards=(blocks,tracker=[project])=>prepare({blocks,tracker},now)
const tracked=rows=>rows.find(r=>r.project===project.id)

test('an unlinked Texas tracker card cannot stay open through an off-filter time conflict',()=>{
 const a=page('tx'),b=page('tx2',{fit:0,clock:'00:00',stale:true,href:href+'-alt'})
 const c=page('tx3',{clock:'',fit:0})
 for(const blocks of [[a,b],[b,c,a],[c,a,b],[{...a,stale:true},b]]){
  const rows=cards(blocks)
  assert.equal(tracked(rows).phase,'Verify date')
  assert.equal(tracked(rows).due,due)
  assert.equal(tracked(rows).status,'Tracked')
  assert.equal(rows.filter(r=>r.project).length,1)
  for(const r of rows.filter(r=>!r.project)){
   assert.deepEqual(r.reportedTimes,['00:00','10:00'])
   assert.equal(r.stale,true)
   assert.equal(r.phase,'Verify date')
  }
 }
 for(const next of [c,page('tx2',{fit:0}),page('tx2',{clock:'00:00',removed:'2026-12-27'})]){
  assert.equal(tracked(cards([a,next])).phase,'Open')
 }
})

test('Texas date mismatches follow the exact buyer or a reassigned detail, never the code alone',()=>{
 const a=page('tx'),moved=page('tx2',{due:'2027-01-10',href:href+'-new',fit:0})
 const other=page('tx3',{buyer:'Texas agency 002',href:href+'-new',due:'2027-01-10'})
 for(const blocks of [[a,moved],[moved,a],[moved],[a,page('tx4',{buyer:'Texas agency 002'})]]){
  assert.equal(tracked(cards(blocks)).phase,'Verify date')
 }
 assert.equal(tracked(cards([a,other])).phase,'Open')
 assert.equal(tracked(cards([other])).phase,'Open')
 const unrelated=cards([a,other,moved]).find(r=>r.buyer==='Texas agency 002')
 assert.equal(unrelated.project,undefined)
 assert.equal(unrelated.phase,'Open')
 const unknown=page('tx4',{due:'',clock:''})
 assert.equal(tracked(cards([a,unknown])).phase,'Verify date')
 assert.equal(tracked(cards([a,{...moved,key:'county48061'}])).phase,'Open')
})

test('a Texas conflict preserves passes, canceled and elapsed decisions and other tracker cards',()=>{
 const blocks=[page('tx'),page('tx2',{clock:'11:00'})]
 const passed={...project,choice:'pass'}
 const closed={...project,id:'ES-Y',due:'2026-12-26T12:00'}
 const canceled={...project,id:'ES-Z',stage:'Canceled'}
 const active={...project,id:'ES-W',url:href+'-other'}
 const rows=cards(blocks,[passed,closed,canceled,active])
 assert.equal(tracked(rows).status,'Passed')
 assert.equal(tracked(rows).phase,'Open')
 assert.equal(rows.find(r=>r.project===closed.id).phase,'Expired')
 assert.equal(rows.find(r=>r.project===canceled.id).phase,'Removed')
 assert.equal(rows.find(r=>r.project===active.id).phase,'Verify date')
 assert.equal(cards(blocks,[]).length,1)
})

test('the reviewed Texas agency alias needs an exact day even on a quiet route',()=>{
 const alias={...project,code:'MAIN2729',agency:'Region 7 ESC',url:href+'-separate'}
 const pair={id:alias.code,buyer:'Texas agency E0920'}
 const first=page('tx',pair)
 const second=page('tx2',{...pair,due:'2027-01-10',fit:0})
 assert.equal(tracked(cards([first,second],[alias])).phase,'Verify date')
 assert.equal(tracked(cards([second],[alias])).phase,'Open')
 assert.equal(tracked(cards([first],[alias])).phase,'Open')
 // The work queue can also see secondary project links.
 assert.equal(esbdHold({...pair,href,due:'2027-01-10'},alias),false)
 assert.equal(esbdHold({...pair,href,due:'2027-01-10'},{...alias,links:[{url:href}]}),true)
 assert.equal(esbdHold({...pair,href,due:'2027-01-10',esbdDates:[due,'2027-01-10']},alias),true)
})

test('only separately listed Texas aliases can hold a project via its secondary links',()=>{
 const url='https://example.org/public',other='https://example.org/attachment'
 const input={...project,links:[{url},{url:other},{url:href,name:'internal'},{url:href},{url:href+'-unseen'}]}
 const shown=new Set([other,href])
 const current=directoryProject(input,{choice:'produce'},shown)
 assert.deepEqual(current.links,[{url:href}])
 assert.equal(current.url,url)
 assert.doesNotMatch(JSON.stringify(current),/attachment|internal|unseen/)
 const replacement=page('tx',{id:'OTHER',buyer:'Texas agency 002'})
 assert.equal(tracked(cards([replacement],[current])).phase,'Verify date')
 assert.equal(tracked(cards([{...replacement,rows:[]}],[current])).phase,'Open')
 const parked=directoryProject({...input,parked:true},null,shown)
 assert.equal(parked.links,undefined)
 assert.equal(tracked(cards([page('tx'),page('tx2',{clock:'15:15'})],[parked])).phase,'Open')
 assert.equal(directoryProject(input,{choice:'pass'},shown).links,undefined)
 assert.equal(directoryProject(input,null,new Set()).links,undefined)
 assert.equal(input.links.length,5)
})

test('a sole changed Texas date cannot replace the decision or hide it in history',()=>{
 for(const day of ['2027-01-11','2026-12-26','']){
  const change=page('tx2',{due:day,fit:0,stale:true,clock:'00:00'})
  const rows=cards([change])
  const decision=tracked(rows)
  assert.equal(decision.due,due)
  assert.equal(decision.phase,'Verify date')
  assert.equal(decision.status,'Tracked')
  assert.equal(rows.filter(r=>r.project).length,1)
  const listing=rows.find(r=>!r.project)
  assert.equal(listing.due,day)
  assert.equal(listing.phase,day==='2026-12-26'?'Expired':'Verify date')
  assert.equal(listing.status,'Other trade')
  assert.equal(texasSummary(listing),listing.phase==='Expired'?'':texasSummary(decision))
  assert.match(texasSummary(decision),/p\. 2.*00:00.*verify zone.*Outside filter.*Stale/)
 }
 const elapsed={...project,due:'2026-12-26T11:00'}
 const rows=cards([page('tx')],[elapsed])
 assert.equal(tracked(rows).phase,'Expired')
 assert.equal(tracked(rows).due,'2026-12-26')
 assert.equal(rows.find(r=>!r.project).phase,'Verify date')
 assert.equal(texasSummary(tracked(rows)),'')
 const exact=cards([page('tx')])
 assert.equal(exact.length,1)
 assert.equal(tracked(exact).phase,'Open')
 assert.equal(texasSummary(tracked(exact)),'')
})

test('a retained removal cannot swallow a live Texas hold on a reassigned route',()=>{
 const removed=page('tx',{removed:'2026-12-27',clock:'18:35'})
 const other=page('tx3',{buyer:'Texas agency 002',fit:0,clock:'11:00'})
 for(const blocks of [[removed,other],[other,removed]]){
  const rows=cards(blocks)
  const decision=tracked(rows)
  assert.equal(decision.phase,'Verify date')
  assert.equal(decision.due,due)
  assert.equal(rows.filter(r=>r.project).length,1)
  assert.equal(rows.find(r=>r.removed)?.phase,'Removed')
  assert.equal(rows.find(r=>r.buyer==='Texas agency 002').phase,'Open')
  assert.match(texasSummary(decision),/p\. 3.*Texas agency 002.*11:00/)
  assert.doesNotMatch(texasSummary(decision),/18:35/)
 }
 const clean=cards([removed,page('tx2')])
 assert.equal(tracked(clean).phase,'Open')
 assert.equal(texasSummary(tracked(clean)),'')
})

test('directory evidence keeps each day, time, screen and missing route on its own Texas page',()=>{
 const a=page('tx'),b=page('tx2',{due:'2027-01-11',clock:'00:00',fit:0,href:'',stale:true})
 const c=page('tx10',{due:'2027-01-11',clock:'18:81',href:href+'-alt'})
 const retired=page('tx4',{clock:'12:34',removed:'2026-12-27'})
 const summaries=[]
 for(const blocks of [[a,b,c,retired],[retired,c,b,a],[b,a,c,retired]]){
  const rows=cards(blocks)
  const summary=texasSummary(tracked(rows))
  summaries.push(summary)
  assert.match(summary,/p\. 1 .*2027-01-09 10:00 \(verify zone\)/)
  assert.match(summary,/p\. 2 .*2027-01-11 00:00 \(verify zone\).*Outside filter.*Stale.*No detail link/)
  assert.match(summary,/p\. 10 .*2027-01-11/)
  assert.doesNotMatch(summary,/18:81|12:34|https:|2027-01-11 10:00|2027-01-09 00:00/)
  assert.equal(summary.indexOf('p. 2 ')<summary.indexOf('p. 10 '),true)
  for(const row of rows.filter(r=>!r.project&&!r.removed)){
   assert.equal(texasSummary(row),summary)
   assert.equal(row.reportedTimes,undefined)
  }
 }
 assert.equal(new Set(summaries).size,1)
 const returned=cards([a,page('tx2',{fit:1,clock:'10:00'})])
 assert.equal(tracked(returned).phase,'Open')
 assert.equal(texasSummary(tracked(returned)),'')
})

test('a same-day listing without a verified zone cannot revive an elapsed project during a route hold',()=>{
 const today='2026-12-27'
 const ended={...project,due:today+'T11:00'}
 const current=page('tx',{due:today,clock:'19:00'})
 const other=page('tx2',{buyer:'Texas agency 002',fit:0,clock:'10:00'})
 const rows=cards([current,other],[ended])
 assert.equal(tracked(rows).phase,'Expired')
 assert.equal(rows.find(r=>!r.project&&r.buyer===buyer).phase,'Verify date')
 assert.equal(rows.find(r=>r.buyer!==buyer).phase,'Open')
})

test('an absent day cannot clear a dated Texas decision, even without a competing page',()=>{
 for(const day of ['',null,undefined]){
  assert.equal(esbdHold({id,buyer,due:day,href:''},project),true)
  assert.equal(esbdHold({id,buyer:'Another agency',due:day,href:''},project),false)
  assert.equal(esbdHold({id,buyer,due:day,href:''},{...project,due:null}),false)
 }
 assert.equal(esbdHold({id,buyer,due,href},project),false)
})

test('a new register removes only its own stale time and leaves other copies independently reviewable',()=>{
 const at='2026-12-27T15:00:00Z',later='2026-12-27T17:00:00Z'
 const raw={id,buyer,href,due,label:'Test bags',kind:'Solicitation',groups:['Bags'],close:'10:00'}
 const initial=register([raw],null,at)
 const held=register([{...raw,groups:[],close:'00:00'}],null,at)
 const third=register([{...raw,href:href+'-alt',close:'11:00'}],null,at)
 const blocks=(next,last=third)=>[
  {key:'tx',state:'TX',...initial},{key:'tx2',state:'TX',...next},
  {key:'tx3',state:'TX',...last}]
 const first=cards(blocks({...held,stale:true}))
 const evidence=texasSummary(tracked(first))
 assert.match(evidence,/00:00 \(verify zone\) · Outside filter · Stale/)
 const changed=register([{...raw,close:''}],held,later)
 const second=cards(blocks(changed))
 assert.equal(tracked(second).phase,'Verify date')
 assert.doesNotMatch(texasSummary(tracked(second)),/00:00|Outside filter|Stale/)
 assert.match(texasSummary(tracked(second)),/11:00/)
 assert.equal(texasSummary(tracked(first)),evidence)
 const retired=register([],third,later)
 const current=cards(blocks(changed,retired))
 assert.equal(tracked(current).phase,'Open')
 assert.equal(texasSummary(tracked(current)),'')
 assert.equal(current.filter(r=>r.project).length,1)
})

test('a local board cannot move a held Texas decision to its own day or removal history',()=>{
 const url='https://example.org/board'
 const current=directoryProject({...project,links:[{url},{url:href}]},{choice:'produce'},new Set([href]))
 const a=page('tx'),b=page('tx2',{fit:0,stale:true,clock:'00:00',href:''})
 for(const patch of [{removed:'2026-12-27'},{due:'2026-12-26'},{due:''},{due:'2027-02-04'}]){
  const local=page('local',{...patch,href:url})
  for(const blocks of [[local,a,b],[b,a,local]]){
   const rows=cards(blocks,[current]),decision=tracked(rows)
   assert.equal(rows.filter(r=>r.project).length,1)
   assert.equal(decision.phase,'Verify date')
   assert.equal(decision.due,due)
   assert.match(texasSummary(decision),/p\. 2.*00:00.*Outside filter.*Stale.*No detail link/)
   const source=rows.find(r=>!r.project&&r.url===url)
   assert.equal(source.phase,patch.removed?'Removed':patch.due==='2026-12-26'?'Expired':'Verify date')
   assert.equal(source.due,patch.due??due)
   assert.equal(texasSummary(source),'')
  }
 }
 const matching=page('local',{href:url})
 const paired=tracked(cards([matching,a,b],[current]))
 assert.equal(paired.phase,'Verify date')
 assert.equal(paired.source,matching.name)
 assert.equal(paired.url,url)
 assert.match(texasSummary(paired),/Outside filter/)
 assert.equal(tracked(cards([matching,a],[current])).phase,'Open')
})

test('a local close and an Eastern decision can elapse independently during a Texas hold',()=>{
 const today='2026-12-27',url='https://example.org/board'
 const a=page('tx',{due:today}),b=page('tx2',{due:today,fit:0,clock:'00:00',stale:true})
 for(const [time,clock,decision,listing] of [
  ['11:00','4:00 PM','Expired','Verify date'],
  ['14:00','9:00 AM','Verify date','Expired']
 ]){
  const local=page('local',{due:today,clock,href:url})
  const rows=cards([a,b,local],[{...project,due:today+'T'+time,url}])
  assert.equal(tracked(rows).phase,decision)
  assert.equal(rows.find(r=>r.url===url&&!r.project).phase,listing)
  assert.equal(rows.filter(r=>r.project).length,1)
 }
})

test('a newer mirror of the exact route cannot suppress a disputed Texas listing',()=>{
 const a=page('tx'),b=page('tx2',{fit:0,clock:'00:00',stale:true})
 const mirror={...page('mirror'),name:'Mirror',checked:'2026-12-27T17:00:00Z'}
 for(const blocks of [[a,b,mirror],[mirror,b,a]]){
  for(const tracker of [[],[project]]){
   const rows=cards(blocks,tracker)
   const listing=rows.filter(r=>!r.project)
   assert.equal(listing.length,1)
   assert.equal(listing[0].phase,'Verify date')
   assert.deepEqual(listing[0].reportedTimes,['00:00','10:00'])
   assert.match(texasSummary(listing[0]),/Outside filter.*Stale/)
   if(tracker.length)assert.equal(tracked(rows).phase,'Verify date')
  }
  const clear=cards(blocks.filter(r=>r!==b),[])
  assert.equal(clear.length,1)
  assert.equal(clear[0].source,'Mirror')
  assert.equal(clear[0].phase,'Open')
 }
})

test('held cards can be found by the observed Texas number or buyer without changing ownership',()=>{
 const reassigned=page('tx3',{id:'OTHER992',buyer:'Texas agency 002',fit:0,clock:'00:00',stale:true})
 const source=page('tx',{href:href+'-new'})
 for(const blocks of [[reassigned],[source,reassigned],[reassigned,source]]){
  const decision=tracked(cards(blocks))
  assert.equal(decision.phase,'Verify date')
  assert.equal(decision.id,id)
  assert.equal(decision.buyer,buyer)
  assert.match(decision.search,/other992/)
  assert.match(decision.search,/texas agency 002/)
  assert.doesNotMatch(decision.search,/https:|00:00/)
 }
 for(const p of [project,{...project,choice:'pass'},{...project,parked:true}]){
  const blocks=p===project?[source]:[reassigned]
  assert.doesNotMatch(tracked(cards(blocks,[p])).search,/other992|texas agency 002/)
 }
})

test('a clean Texas listing cannot extend the Eastern cutoff when a dispute clears',()=>{
 const today='2026-12-27'
 const ended={...project,due:today+'T12:50'}
 const current=page('tx',{due:today,clock:'23:59'})
 const peer=page('tx2',{due:today,clock:'00:00',stale:true,fit:0})
 const clear=page('tx2',{due:today,clock:'23:59',fit:0})
 const mirror={...page('local',{due:today,clock:'4:00 PM'}),checked:'2026-12-27T17:20:00Z'}
 for(const blocks of [[current],[peer,current],[current,clear],[mirror,clear,current],[current,clear,mirror]]){
  const before=prepare({blocks,tracker:[ended]},new Date(now.getTime()-1))
  assert.equal(tracked(before).phase,blocks.includes(peer)?'Verify date':'Due today')
  for(const at of [now,new Date('2026-12-28T05:30:00Z')]){
   const rows=prepare({blocks,tracker:[ended]},at)
   assert.equal(tracked(rows).phase,'Expired')
   assert.equal(tracked(rows).due,today)
   assert.equal(rows.filter(r=>r.project).length,1)
   const listing=rows.find(r=>!r.project)
   assert.equal(listing.phase,'Verify date')
   assert.match(texasSummary(listing),/23:59/)
   assert.equal(texasSummary(listing).includes('00:00'),blocks.includes(peer))
  }
 }
 const after=prepare({blocks:[current],tracker:[ended]},new Date('2026-12-28T06:00:00Z'))
 assert.equal(after.length,1)
 assert.ok(after.every(r=>r.phase==='Expired'))
})

test('Texas removal history cannot consume an active decision after a route hold disappears',()=>{
 const removed=page('tx',{removed:'2026-12-27',due:'2026-12-26'})
 const quiet=page('tx2',{buyer:'Texas agency 002',fit:0,href:href+'-other'})
 const mirror=page('local',{due:'2026-12-26'})
 for(const blocks of [[removed],[quiet,removed],[removed,mirror],[mirror,removed,quiet]]){
  const rows=cards(blocks)
  assert.equal(tracked(rows).phase,'Open')
  assert.equal(tracked(rows).due,due)
  assert.equal(tracked(rows).status,'Tracked')
  assert.equal(texasSummary(tracked(rows)),'')
  assert.ok(rows.some(r=>!r.project&&['Expired','Removed'].includes(r.phase)))
 }
 for(const blocks of [[removed,page('tx2')],[page('tx2'),removed]]){
  const rows=cards(blocks)
  assert.equal(rows.length,1)
  assert.equal(tracked(rows).phase,'Open')
 }
 for(const p of [{...project,choice:'pass'},{...project,parked:true},{...project,stage:'Canceled'}]){
  assert.equal(tracked(cards([removed],[p])).phase,'Removed')
 }
})

test('a retired Texas alias cannot move the project to a local mirror after its day changes',()=>{
 const url='https://example.org/regional'
 const input={...project,code:'MAIN2729',agency:'Region 7 ESC',links:[{url},{url:href}]}
 const pair={id:input.code,buyer:'Texas agency E0920'}
 const revised=page('tx3',{...pair,due:'2027-01-11',clock:'00:00',fit:0})
 const retired=page('tx3',{...pair,due:'2027-01-11',removed:'2026-12-27'})
 const noLinks=directoryProject(input,{choice:'produce'},new Set())
 const linked=directoryProject(input,{choice:'produce'},new Set([href]))
 assert.equal(noLinks.links,undefined)
 for(const patch of [{due:'2026-12-26'},{due:'2027-02-01'},{removed:'2026-12-27'}]){
  const mirror=page('local',{id:input.code,buyer:input.agency,href:url,...patch})
  for(const blocks of [[retired,mirror],[mirror,retired],[mirror],[mirror,revised]]){
   const rows=cards(blocks,[noLinks])
   const decision=tracked(rows)
   assert.equal(decision.due,due)
   assert.equal(decision.phase,'Open')
   assert.equal(decision.source,'Easy Supply')
   assert.equal(texasSummary(decision),'')
   assert.equal(rows.filter(r=>r.project).length,1)
   assert.ok(rows.some(r=>r.url===url&&!r.project))
  }
  const active=tracked(cards([mirror,revised],[linked]))
  assert.equal(active.phase,'Verify date')
  assert.match(texasSummary(active),/p\. 3.*2027-01-11 00:00/)
  assert.equal(tracked(cards([mirror,retired],[{...noLinks,choice:'pass'}])).status,'Passed')
 }
 const exact=page('tx',pair)
 const conflict=page('tx2',{...pair,clock:'11:00',stale:true,fit:0})
 for(const blocks of [[exact,retired,conflict],[retired,conflict,exact]]){
  const decision=tracked(cards(blocks,[linked]))
  assert.equal(decision.phase,'Verify date')
  assert.match(texasSummary(decision),/10:00.*11:00/)
  assert.doesNotMatch(texasSummary(decision),/2027-01-11/)
 }
 const restored=cards([retired,exact],[linked])
 assert.equal(restored.length,1)
 assert.equal(tracked(restored).phase,'Open')
})

test('mirrors cannot transfer a Texas detail to another buyer or code when the state page leaves',()=>{
 const retired=page('tx',{removed:'2026-12-27'})
 for(const patch of [{buyer:'Texas agency 002'},{id:'NEW1234'},{buyer:'Texas agency 002',id:'NEW1234'}]){
  const mirror=page('local',patch)
  for(const blocks of [[retired,mirror],[mirror,retired],[mirror]]){
   for(const p of [project,{...project,choice:'pass'},{...project,parked:true}]){
    const rows=cards(blocks,[p])
    const listing=rows.find(r=>!r.removed&&r.source==='Texas')
    assert.equal(listing.project,undefined)
    assert.equal(listing.status,'Import match')
    assert.equal(listing.phase,'Open')
    assert.equal(tracked(rows).status,p.choice==='pass'?'Passed':'Tracked')
    assert.equal(texasSummary(tracked(rows)),'')
   }
  }
 }
 const exact=page('local')
 const clean=cards([exact])
 assert.equal(clean.length,1)
 assert.equal(tracked(clean).source,'Texas')
 const earlier=page('local',{due:'2026-12-26'})
 assert.equal(tracked(cards([earlier])).phase,'Open')
 assert.equal(tracked(cards([earlier],[{...project,choice:'pass'}])).status,'Passed')
})

test('a Texas alias mirror needs the reviewed day and buyer even on the original detail',()=>{
 const alias={...project,code:'MAIN2729',agency:'Region 7 ESC'}
 const pair={id:alias.code,buyer:'Texas agency E0920'}
 for(const patch of [{due:'2027-01-12'},{buyer:'Texas agency E0921'},{due:''}]){
  const mirror=page('local',{...pair,...patch})
  for(const p of [alias,{...alias,choice:'pass'}]){
   const rows=cards([mirror],[p])
   assert.equal(rows.length,2)
   assert.equal(tracked(rows).due,due)
   assert.equal(tracked(rows).phase,'Open')
   assert.equal(rows.find(r=>!r.project).phase,patch.due===''?'Verify date':'Open')
  }
 }
 const exact=cards([page('local',pair)],[alias])
 assert.equal(exact.length,1)
 assert.equal(tracked(exact).source,'Texas')
})

test('a live reassignment cannot erase a retained pass on the former alias day',()=>{
 const alias={...project,code:'MAIN2729',agency:'Region 7 ESC',choice:'pass'}
 const pair={id:alias.code,buyer:'Texas agency E0920'}
 const prior=page('tx3',{...pair,removed:'2026-12-27'})
 const changed=page('tx4',{...pair,due:'2027-01-12'})
 for(const blocks of [[changed,prior],[prior,changed]]){
  const rows=cards(blocks,[alias])
  assert.equal(tracked(rows).status,'Passed')
  assert.equal(tracked(rows).phase,'Removed')
  assert.equal(rows.find(r=>!r.project).phase,'Open')
  assert.equal(rows.find(r=>!r.project).due,'2027-01-12')
 }
})

test('an unrelated local decision keeps its normal match when only the solicitation code overlaps',()=>{
 const url='https://example.org/municipal'
 const local={...project,agency:'Local Board',url}
 const mirror=page('local',{href:url,buyer:local.agency,due:'2027-01-10'})
 const quiet=page('tx',{buyer:'Texas agency 002',removed:'2026-12-27'})
 const rows=cards([quiet,mirror],[local])
 assert.equal(rows.length,2)
 assert.equal(tracked(rows).due,'2027-01-10')
 assert.equal(tracked(rows).phase,'Open')
 assert.equal(texasSummary(tracked(rows)),'')
})

test('a regional board mirroring a numbered Texas agency cannot carry a different agency pass',()=>{
 const alias={...project,code:'MAIN2729',agency:'Region 7 ESC',url:'https://example.org/esc'}
 const pair={id:alias.code,buyer:'Texas agency E0920'}
 const local=page('local',{...pair,href:alias.url,buyer:'Texas agency E0921'})
 const old=page('tx3',{...pair,removed:'2026-12-27',due:'2027-02-01'})
 const a=page('tx',pair),b=page('tx2',{...pair,clock:'15:30',fit:0})
 for(const p of [alias,{...alias,choice:'pass'}]){
  for(const blocks of [[local],[old,local],[local,a,b],[b,a,old,local],[a,local]]){
   const rows=cards(blocks,[p]),decision=tracked(rows)
   assert.equal(rows.filter(r=>r.project).length,1)
   assert.notEqual(decision.buyer,'Texas agency E0921')
   assert.equal(decision.status,p.choice==='pass'?'Passed':'Tracked')
   assert.equal(decision.phase,blocks.includes(b)&&p===alias?'Verify date':'Open')
   assert.equal(rows.find(r=>r.buyer==='Texas agency E0921').status,'Import match')
  }
 }
})

test('a reused local board link cannot carry a Texas decision when no numbered buyer is shown',()=>{
 const url='https://example.org/regional/notice'
 for(const input of [
  {...project,code:'MAIN2729',agency:'Region 7 ESC'},
  project
 ]){
  const alias=input===project?buyer:'Texas agency E0920'
  const exact={id:input.code,buyer:alias}
  const retired=page('tx3',{...exact,removed:'2026-12-27'})
  const a=page('tx',exact),b=page('tx2',{...exact,fit:0,clock:'00:00'})
  for(const choice of ['pass','produce']){
   const p=directoryProject({...input,links:[{url},{url:href}]},{choice},new Set())
   assert.equal(p.links,undefined)
   for(const patch of [{buyer:'Another district'},{id:'NEW1234'},{id:input.code.toLowerCase()},{buyer:''}]){
    const local={...page('local',{href:url,id:input.code,buyer:input.agency,...patch}),
     name:'Local',checked:'2026-12-27T17:00:00Z'}
    for(const blocks of [[local],[retired,local],[a,local],[local,b,a],[a,b,local]]){
     const rows=cards(blocks,[p])
     const listing=rows.find(r=>r.source==='Local')
     assert.equal(listing.project,undefined)
     assert.equal(listing.status,'Import match')
     assert.equal(listing.phase,'Open')
     assert.equal(texasSummary(listing),'')
     assert.equal(rows.filter(r=>r.project).length,1)
     const decision=tracked(rows)
     assert.equal(decision.status,choice==='pass'?'Passed':'Tracked')
     assert.equal(decision.phase,choice==='pass'&&blocks.includes(retired)?'Removed':
      choice==='produce'&&blocks.includes(b)?'Verify date':'Open')
     if(decision.phase==='Verify date')assert.match(texasSummary(decision),/p\. 2.*00:00/)
    }
   }
   const original=page('local',{id:input.code,buyer:input.agency,href:url})
   const restored=cards([original],[p])
   assert.equal(restored.length,1)
   assert.equal(tracked(restored).url,url)
  }
 }
})

test('a numbered buyer keeps the Eastern cutoff when the last secondary state link ages out',()=>{
 const url='https://example.org/local'
 const today='2026-12-27'
 const input={...project,links:[{url},{url:href}],due:today+'T12:50'}
 const local=page('local',{href:url,due:today,clock:'4:00 PM'})
 for(const shown of [new Set(),new Set([href])]){
  const p=directoryProject(input,{choice:'produce'},shown)
  const before=prepare({blocks:[local],tracker:[p]},new Date(now.getTime()-1))
  assert.equal(before.length,1)
  assert.equal(tracked(before).phase,'Due today')
  const after=cards([local],[p])
  assert.equal(tracked(after).phase,'Expired')
  assert.equal(after.find(r=>!r.project).phase,'Verify date')
  const removed=cards([page('local',{href:url,removed:today})],[p])
  assert.equal(tracked(removed).phase,'Expired')
  assert.equal(removed.find(r=>!r.project).phase,'Removed')
 }
})

test('the Texas project guard does not claim unrelated local decisions on the same board',()=>{
 const url='https://example.org/local'
 const p={...project,agency:'Regional Schools',url}
 const local=page('local',{buyer:p.agency,href:url,due:'2027-01-12'})
 const rows=cards([local],[p])
 assert.equal(rows.length,1)
 assert.equal(tracked(rows).due,'2027-01-12')
})

test('a second page cannot hide a current Texas import match on the same detail and day',()=>{
 const recent='2026-12-27T17:30:00Z'
 const fit={...page('tx'),name:'Fit'}
 const quiet={...page('tx2',{fit:0}),name:'Outside',checked:recent}
 const change={...page('tx3',{fit:0,clock:'00:00'}),name:'Changed',checked:recent}
 const retired=page('tx4',{removed:'2026-12-27',clock:'02:00'})
 for(const peer of [quiet,change,{...change,stale:true},{...change,checked:fit.checked}]){
  for(const blocks of [[peer,fit,retired],[retired,fit,peer]]){
   const rows=cards(blocks,[])
   assert.equal(rows.length,1)
   const [r]=rows
   assert.equal(r.status,'Import match')
   assert.equal(r.source,'Fit')
   assert.equal(r.checked,fit.checked)
   if(peer===quiet){
    assert.equal(r.phase,'Open')
    assert.equal(texasSummary(r),'')
   }else{
    assert.equal(r.phase,'Verify date')
    assert.deepEqual(r.reportedTimes,['00:00','10:00'])
    assert.equal(r.stale,!!peer.stale)
    assert.match(texasSummary(r),/p\. 1.*10:00.*p\. 3.*00:00.*Outside filter/)
    assert.doesNotMatch(texasSummary(r),/02:00/)
   }
  }
 }
 const removed=cards([retired,quiet],[])
 assert.equal(removed.length,1)
 assert.equal(removed[0].status,'Other trade')
 const fresh={...fit,checked:'2026-12-27T17:40:00Z'}
 for(const patch of [{stale:true},{initial:true}]){
  const old={...fresh,...patch}
  const rows=cards([old,change],[])
  assert.equal(rows[0].phase,'Verify date')
  assert.equal(rows[0].status,'Other trade')
  assert.equal(rows[0].source,'Changed')
  assert.match(texasSummary(rows[0]),/10:00.*Stale.*00:00.*Outside filter/)
  assert.equal(cards([change,fresh],[])[0].status,'Import match')
 }
})

test('Texas screen priority does not cross a detail link, day, agency or tracker decision',()=>{
 const fit=page('tx')
 for(const patch of [{href:href+'-alt'},{buyer:'Texas agency 002'},{id:'OTHER01'}]){
  const peer=page('tx2',{fit:0,...patch})
  const rows=cards([fit,peer],[])
  assert.equal(rows.length,2)
  assert.equal(rows.filter(r=>r.status==='Import match').length,1)
  assert.equal(rows.filter(r=>r.status==='Other trade').length,1)
 }
 const changed={...page('tx2',{fit:0,due:'2027-02-03'}),checked:'2026-12-27T17:00:00Z'}
 const [conflict]=cards([fit,changed],[])
 assert.equal(conflict.phase,'Verify date')
 assert.equal(conflict.status,'Other trade')
 assert.deepEqual(conflict.reportedDates,[due,'2027-02-03'])
 const quiet=page('tx2',{fit:0})
 for(const choice of ['pass','produce']){
  const rows=cards([quiet,fit],[{...project,choice}])
  assert.equal(rows.length,1)
  assert.equal(tracked(rows).status,choice==='pass'?'Passed':'Tracked')
 }
})

test('an additional state link cannot break the independent Bonfire project identity',()=>{
 const url='https://example.bonfirehub.com/opportunities/721'
 const p=directoryProject({...project,agency:'Central District',links:[{url},{url:href}]},
  {choice:'produce'},new Set([href]))
 const local=page('local',{buyer:'Central District · Bonfire',href:url})
 const rows=cards([local],[p])
 assert.equal(rows.length,1)
 assert.equal(tracked(rows).url,url)
 assert.equal(tracked(rows).source,'Texas')
 const different=page('local',{buyer:'Central District · Bonfire',href:url,id:'OTHER01'})
 assert.equal(cards([different],[p]).length,2)
})

test('an off-filter Texas change order stays visible for verification beside a fitted copy',()=>{
 const fit=page('tx')
 const notice={...page('tx2',{fit:0}),checked:'2026-12-27T17:00:00Z'}
 notice.rows[0][1]='Change Order Notice for bags'
 for(const blocks of [[fit,notice],[notice,fit]]){
  const rows=cards(blocks,[])
  assert.equal(rows.length,1)
  assert.equal(rows[0].phase,'Verify date')
  assert.equal(rows[0].label,notice.rows[0][1])
  assert.equal(rows[0].status,'Other trade')
 }
})

function changePage(patch={}){
 const order={...page('tx2',{fit:0,...patch}),name:'State notice'}
 order.rows[0][1]='Change Order Notice for bags'
 return order
}

test('a current Texas change notice survives a newer project match or identical local mirror',()=>{
 const notice=changePage()
 const newer='2026-12-27T17:30:00Z'
 const fit={...page('tx'),checked:newer}
 const mirror={...fit,key:'local',name:'Local'}
 for(const blocks of [[fit,notice],[notice,fit],[mirror,notice,fit],[notice,mirror],[mirror,notice]]){
  for(const tracker of [[],[project]]){
   const rows=cards(blocks,tracker)
   assert.equal(rows.length,1)
   const [r]=rows
   assert.equal(r.phase,'Verify date')
   assert.equal(r.label,notice.rows[0][1])
   assert.equal(r.source,notice.name)
   assert.equal(r.checked,notice.checked)
   assert.equal(r.project,tracker[0]?.id)
   assert.equal(r.status,tracker.length?'Tracked':'Other trade')
   assert.match(texasSummary(r),/p\. 2 .*10:00 .*Change order notice.*Outside filter/)
   assert.doesNotMatch(texasSummary(r),/p\. 1 /)
  }
 }
 for(const inactive of [{choice:'pass'},{parked:true},{stage:'Canceled'}]){
  const r=tracked(cards([notice,fit],[{...project,...inactive}]))
  assert.equal(r.phase,inactive.stage?'Removed':'Open')
  assert.equal(r.status,inactive.choice?'Passed':'Tracked')
  assert.equal(texasSummary(r),'')
 }
})

test('Texas change notice priority clears on removal, initial data, failure and Eastern expiry',()=>{
 const fit=page('tx')
 for(const patch of [{initial:true},{stale:true},{rows:changePage({removed:'2026-12-27'}).rows}]){
  const old={...changePage(),checked:'2026-12-27T17:10:00Z',...patch}
  for(const blocks of [[old,fit],[fit,old]]){
   const r=tracked(cards(blocks))
   assert.equal(r.phase,'Open')
   assert.equal(r.source,fit.name)
   assert.equal(texasSummary(r),'')
  }
 }
 const today='2026-12-27'
 const blocks=[page('tx',{due:today}),changePage({due:today})]
 const tracker=[{...project,due:today+'T12:50'}]
 const before=prepare({blocks,tracker},new Date(now.getTime()-1))
 assert.equal(tracked(before).phase,'Verify date')
 const after=cards(blocks,tracker)
 assert.equal(tracked(after).phase,'Expired')
 assert.equal(texasSummary(tracked(after)),'')
 assert.equal(after.find(r=>!r.project).phase,'Verify date')
})

test('a Texas notice stays on its own page through alias loss, a clock dispute and reinstatement',()=>{
 const url='https://example.org/regional'
 const input={...project,code:'MAIN2729',agency:'Region 7 ESC',links:[{url},{url:href}]}
 const pair={id:input.code,buyer:'Texas agency E0920'}
 const active=directoryProject(input,{choice:'produce'},new Set([href]))
 const gone=directoryProject(input,{choice:'produce'},new Set())
 const notice=changePage(pair)
 const mirror={...page('local',{id:input.code,buyer:input.agency,href:url}),checked:'2026-12-27T17:20:00Z'}
 const retired=changePage({...pair,removed:'2026-12-27'})
 const stale=page('tx',{...pair,clock:'00:00',stale:true})
 const other=page('tx3',{id:'NEXT111',buyer:'Texas agency 002',clock:'14:00'})
 for(const blocks of [[notice,mirror],[mirror,notice],[retired,mirror,notice],[notice,other,mirror],[other,mirror,notice]]){
  const r=tracked(cards(blocks,[active]))
  assert.equal(r.phase,'Verify date')
  assert.equal(r.source,notice.name)
  assert.match(texasSummary(r),/p\. 2 .*10:00 .*Change order notice/)
  assert.equal(texasSummary(r).includes('NEXT111'),blocks.includes(other))
 }
 for(const blocks of [[notice,stale,mirror],[mirror,stale,notice]]){
  const rows=cards(blocks,[active])
  for(const r of rows){
   assert.equal(r.phase,'Verify date')
   const [first,second]=texasSummary(r).split(' / ')
   assert.match(first,/p\. 1 .*00:00 .*Stale/)
   assert.doesNotMatch(first,/Change order/)
   assert.match(second,/p\. 2 .*10:00 .*Change order notice.*Outside filter/)
   assert.doesNotMatch(second,/Stale/)
  }
 }
 const changed=changePage({...pair,due:'2027-01-12',href:href+'-new'})
 for(const blocks of [[mirror,retired],[mirror],[mirror,changed]]){
  const r=tracked(cards(blocks,[gone]))
  assert.equal(r.phase,'Open')
  assert.equal(r.due,due)
  assert.equal(texasSummary(r),'')
 }
})

test('Texas change evidence stays with the reported route and day across a partial return',()=>{
 const notice=changePage()
 const other=page('tx3',{href:href+'-alternate'})
 const renewed={...changePage(),key:'tx4'}
 const stale={...notice,stale:true}
 const fit={...page('tx'),checked:'2026-12-27T17:15:00Z'}
 for(const blocks of [[fit,notice,other,renewed],[renewed,other,notice,fit]]){
  const rows=cards(blocks,[])
  assert.equal(rows.length,2)
  const order=rows.find(r=>r.url===href)
  assert.deepEqual(order.texasReview.map(r=>r.page).sort(),[2,4])
  assert.equal(order.phase,'Verify date')
  const separate=rows.find(r=>r.url!==href)
  assert.equal(separate.phase,'Open')
  assert.equal(texasSummary(separate),'')
 }
 const single=cards([fit,stale,renewed],[])[0]
 assert.deepEqual(single.texasReview.map(r=>r.page),[4])
 const shift=changePage({due:'2027-01-11',clock:'13:15'})
 const rows=cards([fit,shift])
 for(const r of rows){
  assert.equal(r.phase,'Verify date')
  assert.match(texasSummary(r),/p\. 1 .*2027-01-09 10:00.*p\. 2 .*2027-01-11 13:15 .*Change order notice/)
  assert.equal(r.texasReview.length,2)
 }
 assert.equal(tracked(rows).due,due)
 assert.deepEqual(rows.find(r=>!r.project).reportedDates,[due,'2027-01-11'])
 const restored=cards([fit,changePage({removed:'2026-12-27'})])
 assert.equal(restored.length,1)
 assert.equal(restored[0].phase,'Open')
 assert.equal(texasSummary(restored[0]),'')
})

test('one Texas decision keeps every current change route and the evidence from each page',()=>{
 const alt=href+'-alt'
 const first=changePage()
 const second={...changePage({href:alt,clock:'',fit:1}),key:'tx3'}
 const again={...changePage({href:alt}),key:'tx4'}
 const mirror={...page('local'),name:'Local',checked:'2026-12-27T17:30:00Z'}
 const moved=page('tx5',{buyer:'Texas agency 009',id:'OTHER12',clock:'00:00'})
 for(const blocks of [[first,second,again,mirror],[mirror,again,second,first],[second,mirror,first,again]]){
  for(const extra of [[],[moved]]){
   const rows=cards([...blocks,...extra])
   const r=tracked(rows)
   assert.equal(rows.filter(x=>x.project).length,1)
   assert.equal(r.phase,'Verify date')
   assert.equal(r.due,due)
   assert.equal(r.url,href)
   assert.equal(r.texasReview.length,3+extra.length)
   const lines=texasSummary(r).split(' / ')
   assert.match(lines[0],/p\. 2 .*10:00 .*Change order notice.*Outside filter.*TEST123$/)
   assert.match(lines[1],/p\. 3 .*Change order notice.*TEST123-alt$/)
   assert.doesNotMatch(lines[1],/10:00|Outside filter/)
   assert.match(lines[2],/p\. 4 .*10:00 .*Outside filter.*TEST123-alt$/)
   if(extra.length)assert.match(lines[3],/p\. 5 .*OTHER12.*00:00/)
   assert.equal(texasReviewHTML(r).split('href="'+alt+'"').length,2)
  }
 }
 const [a,b]=cards([first,second,again],[])
 assert.equal(a.texasReview.length,1)
 assert.equal(b.texasReview.length,2)
 assert.doesNotMatch(texasSummary(a),/TEST123-alt/)
 const recent={...second,checked:mirror.checked}
 assert.equal(tracked(cards([first,recent])).url,alt)
 for(const patch of [{stale:true},{initial:true},{rows:changePage({href:alt,removed:'2026-12-27'}).rows}]){
  const r=tracked(cards([first,{...recent,...patch},mirror]))
  assert.equal(r.url,href)
  assert.doesNotMatch(texasSummary(r),/TEST123-alt/)
 }
})

test('Texas change links follow only current reviewed owners through disputes and expiry',()=>{
 const local='https://example.org/regional'
 const input={...project,code:'MAIN2729',agency:'Region 7 ESC',links:[{url:local},{url:href}]}
 const p=directoryProject(input,{choice:'produce'},new Set([href]))
 const pair={id:p.code,buyer:'Texas agency E0920'}
 const a=changePage(pair),alt=href+'-alias'
 const b={...changePage({...pair,href:alt}),key:'tx3'}
 const revised={...changePage({...pair,href:alt,due:'2027-01-10'}),key:'tx3'}
 const mirror=page('local',{id:p.code,buyer:p.agency,href:local})
 for(const peer of [b,revised,{...changePage({...pair,href:alt,clock:'12:45'}),key:'tx3'},b]){
  const r=tracked(cards([mirror,peer,a],[p]))
  assert.equal(r.phase,'Verify date')
  assert.equal(r.due,due)
  assert.equal(r.texasReview.length,2)
  assert.match(texasSummary(r),/p\. 2 .*TEST123 .*p\. 3 .*TEST123-alias/)
 }
 const lone=tracked(cards([mirror,revised],[p]))
 assert.equal(lone.phase,'Open')
 assert.equal(texasSummary(lone),'')
 const wrong={...changePage({...pair,href:alt,buyer:'Texas agency E0921'}),key:'tx3'}
 assert.doesNotMatch(texasSummary(tracked(cards([a,wrong],[p]))),/TEST123-alias/)
 for(const patch of [{choice:'pass'},{parked:true},{stage:'Canceled'}])
  assert.equal(texasSummary(tracked(cards([a,b],[{...p,...patch}]))),'')
 const ended=prepare({blocks:[a,b],tracker:[p]},new Date('2027-01-09T19:00:00Z'))
 assert.equal(tracked(ended).phase,'Expired')
 assert.equal(texasSummary(tracked(ended)),'')
 assert.equal(ended.filter(r=>!r.project&&r.phase==='Verify date').length,2)
})

test('directory change links reject foreign origins, navigation and markup in review evidence',()=>{
 const notice=changePage()
 for(const bad of ['https://www.txsmartbuy.gov.other.test/esbd/x',href+'?page=2',href+'/extra',
  href+'#nav',href+'"onclick="bad',href+'\\evil','https://www.txsmartbuy.gov/esbd/..','javascript:bad']){
  const peer={...changePage({href:bad}),key:'tx3'}
  const r=tracked(cards([notice,peer]))
  assert.equal(r.texasReview.length,2)
  assert.ok(!texasSummary(r).includes(bad))
  assert.doesNotMatch(texasReviewHTML(r).replace('href="'+href+'"',''),/href=|onclick|javascript:/)
 }
 const r=tracked(cards([notice]))
 assert.match(texasReviewHTML({...r,texasReview:[{...r.texasReview[0],buyer:'<img>'}]}),/&lt;img&gt;/)
})

test('a secondary change link remains searchable with the reviewed regional buyer',()=>{
 const input={...project,code:'MAIN2729',agency:'Region 7 ESC'}
 const pair={id:input.code,buyer:'Texas agency E0920'}
 const first=changePage({id:input.code,buyer:input.agency})
 const alt=href+'%20(Revision-2)'
 const peer={...changePage({...pair,href:alt}),key:'tx8'}
 const current=tracked(cards([peer,first],[input]))
 assert.equal(current.url,href)
 assert.match(current.search,/texas agency e0920/)
 assert.match(texasReviewHTML(current),/href="https:\/\/www\.txsmartbuy\.gov\/esbd\/TEST123%20\(Revision-2\)"/)
 const other={...input,id:'ES-Y',agency:pair.buyer,url:alt}
 const split=cards([peer,first],[input,other])
 assert.equal(tracked(split).texasReview.length,1)
 assert.doesNotMatch(texasSummary(tracked(split)),/Revision-2/)
 assert.ok(split.some(r=>!r.project&&r.url===alt))
})

function productPage(key,label,patch={}){
 const fit=page(key,patch)
 fit.rows[0][1]=label
 return fit
}

test('a generic change order keeps the exact product searchable without becoming an import match',()=>{
 const notice=changePage()
 notice.rows[0][1]='Change Order Notice 17'
 const fit=productPage('tx','Embroidered uniforms <blue>',{clock:''})
 const peer=productPage('tx4','Printed lanyards')
 const repeat={...notice,key:'tx5'}
 const summaries=new Set()
 for(const blocks of [[notice,fit,peer,repeat],[repeat,peer,fit,notice]])for(const tracker of [[],[project]]){
  const [r]=cards(blocks,tracker)
  assert.equal(r.label,notice.rows[0][1])
  assert.equal(r.phase,'Verify date')
  assert.equal(r.status,tracker.length?'Tracked':'Other trade')
  assert.match(r.search,/uniforms/)
  assert.match(r.search,/lanyards/)
  assert.deepEqual(r.tags,['Apparel & textiles','Promotional & print'])
  assert.equal(r.texasReview.length,2)
  const summary=texasSummary(r)
  summaries.add(summary)
  assert.equal(summary.split('uniforms').length,2)
  assert.match(summary,/p\. 1 .*2027-01-09 · Time unavailable · Import match · Embroidered uniforms <blue>/)
  assert.match(summary,/p\. 4 .*2027-01-09 10:00 .*Import match · Printed lanyards/)
  assert.match(texasReviewHTML(r),/uniforms &lt;blue&gt;/)
  assert.doesNotMatch(texasReviewHTML(r),/<blue>/)
 }
 assert.equal(summaries.size,1)
})

test('product context is local to a current change route and clears independently on a failed refresh',()=>{
 const notice=changePage(),fit=productPage('tx','Thermal gloves')
 const updated=productPage('tx','Thermal gloves',{clock:'14:00'})
 for(const tracker of [[],[project]]){
  const select=blocks=>cards(blocks,tracker).find(r=>r.label===notice.rows[0][1])
  for(const other of [{...fit,initial:true},{...fit,stale:true},{...fit,key:'local'},
    ...[{id:'NEW101'},{buyer:'Texas agency 002'},{href:href+'-other'},{fit:0},
     {removed:'2026-12-27'},{due:'2027-01-10'}].map(p=>productPage('tx','Thermal gloves',p)),updated]){
   const r=select([notice,other])
   assert.ok(r)
   assert.ok(!r.tags.includes('Apparel & textiles'))
   assert.doesNotMatch(texasSummary(r),/Import match · Thermal gloves/)
  }
  for(const blocks of [[notice,fit],[fit,notice]]){
   const r=select(blocks)
   assert.match(texasSummary(r),/Import match · Thermal gloves/)
   assert.ok(r.tags.includes('Apparel & textiles'))
  }
  for(const url of ['',href+'?page=3','https://example.org/esbd/TEST123']){
   const blank=cards([changePage({href:url}),productPage('tx','Thermal gloves',{href:url})],tracker)
   assert.doesNotMatch(texasSummary(blank[0]),/Thermal gloves/)
  }
 }
})

test('separate change titles and their supporting products stay on their own links after a partial return',()=>{
 const a=changePage(),alt=href+'-other'
 const b={...changePage({href:alt}),key:'tx3'}
 b.rows[0][1]='Change Order Notice for winter gear'
 const fit=productPage('tx4','Fleece blankets',{href:alt})
 const other=productPage('tx','Disposable trays')
 for(const blocks of [[a,b,fit,other],[fit,other,b,a]]){
  const r=tracked(cards(blocks))
  assert.match(r.search,/winter gear/)
  assert.match(r.search,/fleece blankets/)
  const html=texasReviewHTML(r)
  assert.match(html,/p\. 2 .*Disposable trays.*Title link.*p\. 3 .*winter gear.*Fleece blankets.*href="[^"]+-other"/)
  const restored=tracked(cards([a,other,{...b,stale:true},fit]))
  assert.doesNotMatch(restored.search,/winter gear|fleece blankets/)
  assert.match(restored.search,/disposable trays/)
  for(const patch of [{choice:'pass'},{parked:true},{stage:'Canceled'}])
   assert.equal(texasSummary(tracked(cards(blocks,[{...project,...patch}]))),'')
 }
})

test('an exact product follows a detached change order through clock repair and withdrawal, never a competing buyer',()=>{
 const notice=changePage()
 notice.rows[0][1]='Change Order Notice 23'
 const fit=productPage('tx','Embroidered uniforms',{clock:'10:00'})
 const dispute=productPage('tx','Embroidered uniforms',{clock:'09:30'})
 const withdrawn=productPage('tx','Embroidered uniforms',{removed:'2026-12-27'})
 const peer=productPage('tx3','Thermal gloves',{buyer:'Texas agency 002',clock:'09:30'})
 const second={...project,id:'ES-Y',agency:peer.rows[0][2],name:'Gloves'}
 const shifted={...project,due:'2027-01-10T14:00'}
 for(const product of [dispute,{...dispute,stale:true},fit,withdrawn,{...fit,stale:true},fit]){
  const conflict=product.rows[0][8]==='09:30'
  const live=product===fit
  for(const blocks of [[notice,product,peer],[peer,product,notice]]){
   const rows=cards(blocks,[shifted,second])
   const order=rows.find(r=>!r.project&&r.buyer===buyer)
   assert.equal(order.phase,'Verify date')
   assert.equal(order.status,'Other trade')
   assert.equal(order.label,notice.rows[0][1])
   assert.equal(order.search.includes('uniforms'),live)
   assert.equal(order.tags.includes('Apparel & textiles'),live)
   assert.equal(texasSummary(order).includes('Import match · Embroidered uniforms'),live)
   assert.equal(texasReviewHTML(order).includes('Embroidered uniforms'),live)
   assert.deepEqual(order.reportedTimes,conflict?['09:30','10:00']:undefined)
   assert.doesNotMatch(order.search,/gloves/)
   for(const p of [shifted,second]){
    const r=rows.find(x=>x.project===p.id)
    assert.equal(r.phase,'Verify date')
    assert.equal(r.due,p.due.slice(0,10))
    assert.doesNotMatch(r.search+' '+texasSummary(r),/uniforms/)
   }
  }
 }
})

test('a separate Texas listing indexes only its own change and product even with two live routes',()=>{
 const alt=href+'-2'
 const a=changePage(),b={...changePage({href:alt}),key:'tx3'}
 b.rows[0][1]='Change Order Notice for paper supplies'
 const x=productPage('tx','Winter uniforms')
 const y=productPage('tx4','Printed lanyards',{href:alt})
 const shifted={...project,due:'2027-01-10T14:00'}
 for(const blocks of [[a,b,x,y],[y,x,b,a]]){
  for(const tracker of [[shifted],[project]]){
   const rows=prepare({blocks,tracker},new Date('2027-01-09T19:00:00Z'))
   const left=rows.find(r=>!r.project&&r.url===href)
   const right=rows.find(r=>!r.project&&r.url===alt)
   for(const r of [left,right]){
    assert.equal(r.phase,'Verify date')
    assert.equal(r.status,'Other trade')
    assert.equal(r.texasReview.length,4)
   }
   assert.match(left.search,/winter uniforms/)
   assert.doesNotMatch(left.search,/paper supplies|lanyards/)
   assert.match(right.search,/printed lanyards/)
   assert.doesNotMatch(right.search,/uniforms|for bags/)
   assert.doesNotMatch(texasSummary(left),/lanyards/)
   assert.doesNotMatch(texasSummary(right),/uniforms/)
   assert.doesNotMatch(texasSummary(tracked(rows)),/lanyards|uniforms/)
   assert.equal(tracked(rows).phase,tracker[0]===project?'Expired':'Verify date')
  }
 }
})

test('Texas verification evidence and searchable aliases are stable when shards stream in reverse',()=>{
 const a={...page('tx5'),order:135}
 const b={...page('tx34',{due:'2027-01-10'}),order:305,checked:'2026-12-27T17:00:00Z'}
 const reassigned={...page('tx4',{id:'OTHER01',buyer:'Texas agency 009'}),order:300}
 const next={...page('tx8',{id:'OTHER02',buyer:'Texas agency 010'}),order:302}
 const input=[a,b,reassigned,next],original=structuredClone(input)
 const all=cards(input)
 assert.deepEqual(cards(input.toReversed()),all)
 assert.deepEqual(tracked(all).texasReview.map(r=>r.page),[4,5,8,34])
 assert.deepEqual(all.find(r=>!r.project&&r.buyer===buyer).texasReview.map(r=>r.page),[5,34])
 assert.deepEqual(input,original)
})

test('a disputed Texas detail keeps current amendment subjects on their own clocks through outage and return',()=>{
 const first=changePage(),second={...changePage({clock:'11:30'}),key:'tx5'}
 first.rows[0][1]='Change Order Notice 01'
 second.rows[0][1]='Change Order Notice 02 for uniforms <blue>'
 const product=productPage('tx','Medical gloves')
 const alternate={...changePage({href:href+'-alt'}),key:'tx4'}
 alternate.rows[0][1]='Change Order Notice for pens'
 const peer=productPage('tx6','Printed lanyards',{buyer:'Texas agency 099'})
 const alias={...project,id:'ES-Z',agency:peer.rows[0][2]}
 for(const patch of [{},{stale:true},{initial:true},{},{rows:changePage({removed:'2026-12-27'}).rows},{}]){
  const blocks=[first,{...second,...patch},alternate,peer,product].map((b,order)=>({...b,order}))
  const snapshot=structuredClone(blocks)
  const rows=cards(blocks,[project,alias])
  assert.deepEqual(cards(blocks.toReversed(),[alias,project]).sort(byKey),[...rows].sort(byKey))
  assert.deepEqual(blocks,snapshot)
  function byKey(a,b){return (a.project||a.url).localeCompare(b.project||b.url)}
  const order=rows.find(r=>!r.project&&r.buyer===buyer&&r.url===href)
  if(patch.rows){
   assert.equal(order,undefined)
   assert.match(tracked(rows).search,/medical gloves/)
   assert.doesNotMatch(tracked(rows).search,/uniforms/)
   continue
  }
  assert.equal(order.phase,'Verify date')
  assert.equal(order.status,'Other trade')
  assert.deepEqual(order.reportedTimes,['10:00','11:30'])
  const live=!patch.stale&&!patch.initial
  assert.equal(order.search.includes('uniforms'),live)
  assert.equal(order.tags.includes('Apparel & textiles'),live)
  assert.equal(texasSummary(order).includes(second.rows[0][1]),live)
  if(live)assert.match(texasReviewHTML(order),/p\. 5 .*11:30 .*uniforms &lt;blue&gt;/)
  assert.doesNotMatch(order.search,/gloves|pens|lanyards/)
  for(const r of rows.filter(r=>r!==order)){
   assert.doesNotMatch(r.search+' '+texasSummary(r),/uniforms|Medical gloves/i)
   if(r.project)assert.equal(r.phase,'Verify date')
  }
 }
})

test('a Texas change notice cannot inherit a legacy positive product screen',()=>{
 const notice=changePage({fit:1})
 for(const blocks of [[notice],[notice,page('tx',{clock:'09:00'})]]){
  const [r]=cards(blocks,[])
  assert.equal(r.phase,'Verify date')
  assert.equal(r.status,'Other trade')
  assert.equal(tracked(cards(blocks)).status,'Tracked')
 }
})

test('Texas amendment titles follow the detail through a clock then day dispute and a reassigned mirror',()=>{
 const a=changePage()
 a.rows[0][1]='Change Order Notice for bedding'
 const later='2027-01-11'
 const next={...changePage({clock:'11:15'}),key:'tx5'}
 next.rows[0][1]='Change Order Notice for printed decals <red>'
 const product={...productPage('tx','Coffee filters'),checked:'2026-12-27T17:30:00Z'}
 const alt={...changePage({href:href+'-alt'}),key:'tx7'}
 alt.rows[0][1]='Change Order Notice for boots'
 const other={id:'NEXT998',buyer:'Texas agency 009'}
 const mirror={...productPage('local','Local furniture',other),name:'Local'}
 const owner={...project,code:other.id,agency:other.buyer,id:'ES-Y'}
 const tracker=[project,owner]
 for(const shifted of [false,true]){
  const second=structuredClone(next)
  if(shifted)second.rows[0][3]=later
  for(const patch of [{},{stale:true},{initial:true},{}]){
   const blocks=[product,mirror,a,{...second,...patch},alt].map((b,order)=>({...b,order}))
   const rows=cards(blocks,tracker)
   assert.deepEqual(rows,cards(blocks.toReversed(),tracker))
   const r=rows.find(r=>!r.project&&r.url===href)
   assert.equal(r.phase,'Verify date')
   assert.equal(r.status,'Other trade')
   assert.equal(r.due,null)
   assert.deepEqual(r.reportedDates,shifted?[due,later]:[due])
   assert.deepEqual(r.reportedTimes,shifted?undefined:['10:00','11:15'])
   assert.match(r.search,/bedding/)
   const fresh=!patch.stale&&!patch.initial
   assert.equal(r.search.includes('decals'),fresh)
   assert.equal(r.tags.includes('Promotional & print'),fresh)
   assert.doesNotMatch(r.search+' '+texasSummary(r),/coffee|boots|furniture/i)
   if(fresh)assert.match(texasReviewHTML(r),/p\. 5 [^/]*11:15 [^/]*decals &lt;red&gt;/)
   for(const x of rows.filter(x=>x!==r)){
    assert.doesNotMatch(x.search+' '+texasSummary(x),/decals|bedding/i)
    if(x.project)assert.equal(x.phase,'Verify date')
   }
   assert.match(rows.find(x=>x.project===owner.id).search,/local furniture/)
   assert.doesNotMatch(tracked(rows).search,/next998|furniture/)
   const expired=prepare({blocks,tracker},new Date('2027-01-10T20:00:00Z'))
   assert.equal(tracked(expired).phase,'Expired')
   const historical=expired.find(x=>!x.project&&x.url===href)
   assert.equal(historical.phase,shifted?'Verify date':'Expired')
   assert.doesNotMatch(historical.search,/bedding/)
   if(shifted&&fresh)assert.match(historical.search,/decals/)
  }
 }
})

test('an undated Texas amendment remains searchable on its own disputed link without displacing a dated notice',()=>{
 const alt=href+'-alt'
 const amendment=(key,label,patch={})=>{
  const b={...changePage(patch),key}
  b.rows[0][1]='Change Order Notice for '+label
  return b
 }
 const elapsed=amendment('tx2','bedding')
 const active=amendment('tx3','uniforms',{due:'2027-01-12'})
 const unknown=amendment('tx4','printed decals <red>',{due:'',clock:'',fit:1})
 const other=amendment('tx5','boots',{href:alt,due:'',clock:'12:15'})
 const product={...productPage('tx','Coffee filters'),checked:'2026-12-27T17:30:00Z'}
 const mirror={...productPage('tx6','Local furniture',{href:alt}),checked:product.checked}
 const at=new Date('2027-01-10T18:00:00Z')
 for(const patch of [{},{stale:true},{initial:true},{}]){
  const blocks=[elapsed,{...active,...patch},other,unknown,product,mirror].map((b,order)=>({...b,order}))
  const before=structuredClone(blocks)
  const rows=prepare({blocks,tracker:[project]},at)
  assert.deepEqual(rows,prepare({blocks:blocks.toReversed(),tracker:[project]},at))
  assert.deepEqual(blocks,before)
  assert.equal(rows.length,3)
  assert.equal(tracked(rows).phase,'Expired')
  assert.doesNotMatch(tracked(rows).search,/decals|boots|uniforms/)
  const a=rows.find(r=>!r.project&&r.url===href),b=rows.find(r=>r.url===alt)
  for(const row of [a,b]){
   assert.equal(row.phase,'Verify date')
   assert.equal(row.status,'Other trade')
   assert.equal(row.due,null)
   assert.deepEqual(row.reportedDates,['',due,'2027-01-12'])
   assert.equal(row.texasReview.length,6)
   assert.doesNotMatch(row.search,/bedding|coffee|furniture/)
  }
  const live=!patch.stale&&!patch.initial
  assert.equal(a.label,live?active.rows[0][1]:unknown.rows[0][1])
  assert.equal(a.search.includes('uniforms'),live)
  assert.match(a.search,/decals/)
  assert.doesNotMatch(a.search,/boots/)
  assert.match(b.search,/boots/)
  assert.doesNotMatch(b.search,/decals|uniforms/)
  assert.match(texasSummary(b),/p\. 5 [^/]*Unknown day 12:15/)
  if(live)assert.match(texasReviewHTML(a),/p\. 4 [^/]*Unknown day · Change order notice · [^/]*decals &lt;red&gt;/)
 }
})

test('an unknown day does not grant a new Texas route, transfer a title or survive a removal',()=>{
 const product=productPage('tx','Pens')
 const changed=changePage({due:''})
 changed.rows[0][1]='Change Order Notice for uniforms'
 for(const patch of [{initial:true},{stale:true},{removed:'2026-12-27'},{href:href+'?redirect=1'},{due:'bad'}]){
  const old=structuredClone(changed)
  Object.assign(old,{initial:patch.initial,stale:patch.stale})
  for(const [k,i] of [['due',3],['href',4],['removed',6]])if(patch[k])old.rows[0][i]=patch[k]
  const rows=cards([product,old])
  const r=rows.find(x=>x.url===href&&!x.project)||tracked(rows)
  assert.doesNotMatch(r.search+' '+texasSummary(r),/uniforms/i)
  assert.doesNotMatch(texasReviewHTML(r),/redirect=1/)
  assert.equal(tracked(rows).phase,patch.removed?'Open':'Verify date')
 }
})

test('undated amendments survive the removal of the last dated copies only for their buyer and route',()=>{
 const at=new Date('2027-01-11T18:00:00Z')
 const second={...project,id:'ES-Y',agency:'Texas agency 009',due:'2027-01-16T15:00'}
 const tracker=[project,second]
 function notice(key,subject,patch){
  const row={...changePage({due:'',clock:'',...patch}),key}
  row.rows[0][1]='Change Order Notice for '+subject
  return row
 }
 const first=notice('tx2','printed decals <red>',{clock:'09:00',fit:1})
 const next=notice('tx3','uniforms',{due:null})
 const other=notice('tx4','boots',{buyer:second.agency})
 const moved=notice('tx5','glassware',{href:href+'-new'})
 const mirror={...page('tx6',{due:'',clock:''}),checked:'2027-01-11T17:30:00Z'}
 const stale=notice('tx7','badges',{stale:true})
 for(const removed of ['', '2027-01-11'])for(const clock of ['','10:00']){
  const historical=notice('tx','bedding',{due,removed})
  const later=notice('tx8','jackets',{due:'2027-01-15',removed})
  const b=structuredClone(next)
  b.rows[0][8]=clock
  const blocks=[historical,later,first,b,mirror,other,moved,stale].map((v,order)=>({...v,order}))
  const rows=prepare({blocks,tracker},at)
  assert.deepEqual(rows,prepare({blocks:blocks.toReversed(),tracker},at))
  assert.equal(tracked(rows).phase,'Expired')
  assert.equal(rows.find(x=>x.project===second.id).phase,'Verify date')
  for(const row of rows.filter(r=>r.project))assert.doesNotMatch(row.search+' '+texasSummary(row),/decals|uniforms|boots|glassware/)
  const live=rows.filter(r=>!r.project)
  assert.equal(live.length,3)
  for(const row of live){
   assert.equal(row.phase,'Verify date')
   assert.equal(row.status,'Other trade')
   assert.doesNotMatch(row.search+' '+texasSummary(row),/bedding|badges|Import match/i)
   if(row.buyer===second.agency){
    assert.match(evidence(row),/boots/)
    assert.doesNotMatch(evidence(row),/decals|uniforms|glassware/)
   }else if(row.url!==href){
    assert.match(evidence(row),/glassware/)
    assert.doesNotMatch(evidence(row),/decals|uniforms|boots/)
   }else{
    assert.match(row.search,/decals/)
    assert.match(row.search,/uniforms/)
    assert.doesNotMatch(evidence(row),/glassware|boots/)
    assert.equal(row.search.includes('jackets'),!removed)
    assert.match(texasSummary(row),/Unknown day 09:00/)
    assert.doesNotMatch(texasReviewHTML(row),/<red>/)
   }
  }
 }
 function evidence(r){return r.search+' '+texasSummary(r)}
})

test('missing Texas dates never collapse distinct linked amendments into an undated decision',()=>{
 const alt=href+'-alternate'
 const other={...project,id:'ES-Y',agency:'Texas agency 002',choice:'pass'}
 for(const date of ['',undefined,null]){
  const pending={...project,due:date,links:[{url:alt}]}
  const tracker=[pending,other]
  const a=changePage({due:date,clock:'',fit:1})
  const b={...changePage({due:null,clock:'',href:alt}),key:'tx3'}
  a.rows[0][1]='Change Order Notice for decals'
  b.rows[0][1]='Change Order Notice for boots'
  const mirror={...page('tx4',{due:'',clock:''}),checked:'2026-12-27T17:40:00Z'}
  const dated={...changePage({href:alt}),key:'tx5'}
  dated.rows[0][1]='Change Order Notice for uniforms'
  for(const phase of ['missing','disputed','retired','one left']){
   const blocks=structuredClone([a,b,mirror])
   if(phase!=='missing')blocks.push(structuredClone(dated))
   if(['retired','one left'].includes(phase))blocks[3].rows[0][6]='2026-12-27'
   if(phase==='one left')blocks[1].rows[0][6]='2026-12-27'
   const input=structuredClone({blocks,tracker})
   const rows=cards(blocks,tracker)
   assert.deepEqual({blocks,tracker},input)
   const sorted=rs=>rs.sort((a,b)=>(a.project||a.url).localeCompare(b.project||b.url))
   assert.deepEqual(sorted(rows),sorted(cards(blocks.toReversed(),tracker.toReversed())))
   const p=tracked(rows)
   assert.deepEqual([p.label,p.url,p.status,p.phase],[pending.name,href,'Tracked','Verify date'])
   assert.equal(rows.find(r=>r.project===other.id).status,'Passed')
   assert.doesNotMatch(p.search+' '+texasSummary(p),/decals|boots|uniforms|Import match/)
   const live=rows.filter(r=>!r.project&&!r.removed)
   assert.equal(live.length,phase==='one left'?1:2)
   for(const r of live){
    assert.equal(r.phase,'Verify date')
    assert.equal(r.status,'Other trade')
    assert.doesNotMatch(r.search+' '+texasSummary(r),/bags|Import match/)
    if(r.url===href){
     assert.match(r.search,/decals/)
     assert.doesNotMatch(r.search,/boots|uniforms/)
    }else{
     assert.equal(r.url,alt)
     assert.match(r.search,/boots/)
     assert.doesNotMatch(r.search,/decals/)
     assert.equal(r.search.includes('uniforms'),phase==='disputed')
    }
   }
  }
 }
})

test('a pass or cancellation never owns an undated reissue on a shared Texas detail',()=>{
 const old={...project,id:'ES-Y',agency:'Texas agency 002',due:'2026-12-26T12:00'}
 const a=changePage({due:'',clock:'',fit:1})
 const b={...changePage({buyer:old.agency,due:null,clock:''}),key:'tx3'}
 a.rows[0][1]='Change Order Notice for decals'
 b.rows[0][1]='Change Order Notice for fleece'
 const mirror={...page('local',{due:''}),checked:'2026-12-27T17:40:00Z'}
 for(const patch of [{choice:'pass'},{stage:'Canceled'},{parked:true},{}]){
  for(const missing of [true,false])for(const removed of [true,false]){
   const tracker=[{...project,...patch,due:missing?null:project.due},old]
   const blocks=structuredClone([a,b,mirror]).map((r,order)=>({...r,order}))
   if(removed)for(const i of [0,2])blocks[i].rows[0][6]='2026-12-27'
   const original=structuredClone({tracker,blocks})
   const sort=rs=>rs.sort((a,b)=>(a.project||a.buyer).localeCompare(b.project||b.buyer))
   const rows=sort(cards(blocks,tracker))
   assert.deepEqual(rows,sort(cards(blocks.toReversed(),tracker.toReversed())))
   assert.deepEqual({tracker,blocks},original)
   const p=tracked(rows)
   assert.equal(p.status,patch.choice?'Passed':'Tracked')
   assert.equal(p.phase,patch.stage?'Removed':missing||!patch.choice&&!patch.parked?'Verify date':'Open')
   assert.equal(rows.find(r=>r.project===old.id).phase,'Expired')
   for(const decision of rows.filter(r=>r.project))
    assert.doesNotMatch(decision.search+' '+texasSummary(decision),/decals|fleece/)
   const live=rows.filter(r=>!r.project&&!r.removed)
   assert.equal(live.length,removed?1:2)
   for(const row of live){
    assert.deepEqual([row.phase,row.status],['Verify date','Other trade'])
    assert.match(row.search,row.buyer===buyer?/decals/:/fleece/)
    assert.doesNotMatch(row.search,row.buyer===buyer?/fleece/:/decals/)
   }
  }
 }
})

test('a new Texas close on a formerly passed or canceled route needs independent review',()=>{
 for(const patch of [{choice:'pass'},{stage:'Canceled'},{parked:true}]){
  const original={...project,...patch}
  const reissue=changePage({due:'2027-01-15',fit:1})
  reissue.rows[0][1]='Change Order Notice for lanyards'
  const history=page('tx',{removed:'2026-12-27'})
  for(const blocks of [[reissue],[history,reissue],[reissue,history]]){
   const rows=cards(blocks,[original])
   assert.equal(rows.length,2)
   const p=tracked(rows),listing=rows.find(r=>!r.project)
   assert.equal(p.status,patch.choice?'Passed':'Tracked')
   assert.equal(p.phase,patch.stage||blocks.includes(history)?'Removed':'Open')
   assert.equal(p.due,due)
   assert.doesNotMatch(p.search,/lanyards/)
   assert.deepEqual([listing.status,listing.phase,listing.due],['Other trade','Verify date','2027-01-15'])
   assert.match(listing.search,/lanyards/)
  }
 }
})

test('a newer Texas removal for another day cannot replace the reviewed history beside a reissue',()=>{
 const old=page('tx',{removed:'2026-12-26'})
 old.rows[0][1]='Reviewed uniforms'
 const wrong={...page('tx4',{removed:'2026-12-27',due:'2027-01-07'}),checked:'2026-12-27T17:00:00Z'}
 wrong.rows[0][1]='Unrelated jackets'
 const day='2027-01-15'
 const mirror={...page('local',{due:day}),checked:'2026-12-27T17:40:00Z'}
 mirror.rows[0][1]='Local patches'
 const change=changePage({due:day})
 change.rows[0][1]='Change Order Notice for lanyards'
 for(const patch of [{choice:'pass'},{stage:'Canceled'},{parked:true}]){
  const tracker=[{...project,...patch}]
  for(const blocks of [[old,wrong,change,mirror],[mirror,change,wrong,old],[old,wrong],[wrong,old]]){
   const rows=cards(blocks,tracker),p=tracked(rows)
   assert.deepEqual([p.due,p.label,p.phase,p.removed],[due,'Reviewed uniforms','Removed','2026-12-26'])
   assert.equal(p.status,patch.choice?'Passed':'Tracked')
   assert.doesNotMatch(p.search+' '+texasSummary(p),/jackets|patches|lanyards/)
   if(blocks.includes(change)){
    const live=rows.filter(r=>!r.project&&!r.removed)
    assert.equal(live.length,1)
    assert.deepEqual([live[0].label,live[0].due,live[0].phase,live[0].status],
     [change.rows[0][1],day,'Verify date','Other trade'])
    assert.doesNotMatch(live[0].search+' '+texasSummary(live[0]),/jackets|uniforms|patches/)
   }
  }
  // A live copy on the reviewed day still outranks either removal.
  const current=page('tx5')
  for(const blocks of [[current,old,wrong],[wrong,old,current]]){
   const p=tracked(cards(blocks,tracker))
   assert.equal(p.label,'Bags')
   assert.equal(p.phase,patch.stage?'Removed':'Open')
  }
 }
})

test('a live Texas day dispute cannot erase inactive history or assign a mirror to a decision',()=>{
 const history=productPage('tx','Reviewed uniforms',{removed:'2026-12-26',href:href+'-old'})
 const wrong=productPage('tx4','Unrelated jackets',{removed:'2026-12-27',due:'2027-01-07',href:href+'-other'})
 const a=changePage({due})
 a.rows[0][1]='Change Order Notice for lanyards'
 const b=productPage('tx3','Current decals',{due:'2027-01-15'})
 const mirror={...productPage('local','Local patches',{}),checked:'2026-12-27T17:40:00Z'}
 for(const patch of [{choice:'pass'},{parked:true},{stage:'Canceled'}]){
  const tracker=[{...project,...patch}]
  for(const old of [history,productPage('tx','Reviewed uniforms',{removed:'2026-12-26'}),null]){
   for(const local of [[],[mirror]]){
    const blocks=[a,b,wrong,...local,...(old?[old]:[])]
    for(const input of [blocks,blocks.toReversed()]){
     const rows=cards(input,tracker),p=tracked(rows)
     assert.deepEqual([p.due,p.label,p.phase,p.status],[due,old?'Reviewed uniforms':project.name,
      old||patch.stage?'Removed':'Open',patch.choice?'Passed':'Tracked'])
     assert.doesNotMatch(p.search+' '+texasSummary(p),/lanyards|decals|jackets|patches/)
     assert.equal(rows.filter(r=>r.project).length,1)
     const live=rows.filter(r=>!r.project&&!r.removed)
     assert.equal(live.length,1)
     assert.deepEqual([live[0].due,live[0].phase,live[0].reportedDates],[null,'Verify date',[due,'2027-01-15']])
     assert.match(live[0].search,/lanyards/)
     assert.doesNotMatch(live[0].search,/uniforms|jackets|patches/)
    }
   }
  }
  assert.equal(tracked(cards([history,mirror,a],tracker)).phase,patch.stage?'Removed':'Open')
 }
})

test('a regional mirror cannot take a decision while its numbered reissue is unresolved',()=>{
 const regional={...project,code:'MAIN2729',agency:'Region 7 ESC',url:'https://example.org/esc'}
 const pair={id:regional.code,buyer:'Texas agency E0920'}
 const peer={...pair,buyer:'Texas agency E0921'}
 const old=productPage('tx','Reviewed uniforms',{...pair,removed:'2026-12-26',href:href+'-old'})
 const mirror={...productPage('local','Local patches',{id:regional.code,buyer:regional.agency,href:regional.url}),
  checked:'2026-12-27T17:40:00Z'}
 const current=productPage('tx2','Current decals',pair)
 const next=productPage('tx3','Change Order Notice for bags',{...pair,due:'2027-01-15'})
 const other=productPage('tx4','Other towels',peer)
 const later=productPage('tx5','Other bottles',{...peer,due:'2027-01-19'})
 for(const patch of [{choice:'pass'},{stage:'Canceled'},{parked:true}]){
  const tracker=[{...regional,...patch},{...project,id:'ES-Y',agency:peer.buyer,code:peer.id,choice:'pass'}]
  for(const second of [[other,later],[other],[]]){
   for(const first of [[current,next],[next],[current],[]]){
    const blocks=[old,mirror,...first,...second].map((r,order)=>({...r,order}))
    const original=structuredClone({blocks,tracker})
    const sort=rows=>rows.sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
    const rows=sort(cards(blocks,tracker))
    assert.deepEqual(rows,sort(cards(blocks.toReversed(),tracker.toReversed())))
    assert.deepEqual({blocks,tracker},original)
    const p=tracked(rows)
    assert.equal(p.status,patch.choice?'Passed':'Tracked')
    assert.equal(p.due,due)
    const detached=first.includes(next)
    if(detached){
     assert.deepEqual([p.label,p.phase,p.removed],['Reviewed uniforms','Removed','2026-12-26'])
     assert.doesNotMatch(p.search+' '+texasSummary(p),/decals|towels|bottles|patches|notice/)
     const local=rows.find(r=>r.url===regional.url)
     assert.deepEqual([local.project,local.phase,texasSummary(local)],[undefined,'Verify date',''])
     const live=rows.find(r=>r.buyer===pair.buyer&&!r.removed)
     assert.deepEqual([live.project,live.phase,live.status],[undefined,'Verify date','Other trade'])
     assert.doesNotMatch(live.search,/patches|uniforms|towels|bottles/)
    }else{
     assert.equal(p.phase,patch.stage?'Removed':'Open')
     assert.ok(!p.removed)
    }
    assert.equal(rows.filter(r=>r.project).length,2)
    if(second.length===2)assert.deepEqual(rows.find(r=>!r.project&&r.buyer===peer.buyer).reportedDates,[due,'2027-01-19'])
   }
  }
 }
})

test('a stale regional alias cannot displace numbered history during a staggered reissue',()=>{
 const regional={...project,code:'MAIN2729',agency:'Region 7 ESC',url:'https://example.org/region'}
 const pair={id:regional.code,buyer:'Texas agency E0920'}
 const local={id:regional.code,buyer:regional.agency,href:regional.url}
 const mirror=(patch)=>({...productPage('local','Local patches',{...local,...patch}),checked:'2026-12-27T17:40:00Z'})
 const old=productPage('tx','Reviewed uniforms',{...pair,removed:'2026-12-26'})
 const later=productPage('tx3','Later bottles',{...pair,due:'2027-01-19'})
 const restored=productPage('tx4','Restored totes',pair)
 for(const change of [{choice:'pass'},{parked:true},{stage:'Canceled'}]){
  const tracker=[{...regional,...change}]
  for(const copy of [mirror({removed:'2026-12-27'}),mirror({stale:true}),{...mirror({}),initial:true}]){
   for(const state of [[],[later],[later,restored],[restored]]){
    const blocks=[old,copy,...state]
    for(const input of [blocks,blocks.toReversed()]){
     const rows=cards(input,tracker),p=tracked(rows)
     const back=state.includes(restored)&&!state.includes(later)
     assert.deepEqual([p.label,p.due,p.removed,p.status],[back?'Restored totes':'Reviewed uniforms',
      due,back?'':'2026-12-26',change.choice?'Passed':'Tracked'])
     assert.doesNotMatch(p.search+' '+texasSummary(p),/patches|bottles/)
     assert.equal(rows.filter(r=>r.project).length,1)
     if(!copy.rows[0][6]){
      const held=rows.find(r=>r.url===local.href)
      assert.deepEqual([held.project,held.phase],[undefined,'Verify date'])
     }
    }
   }
  }
  // A current mirror alone may still link on the reviewed day.
  assert.equal(tracked(cards([old,mirror({})],tracker)).label,'Local patches')
 }
})

test('a blank state detail retains its reviewed history without duplicating stale local aliases',()=>{
 const regional={...project,code:'MAIN2729',agency:'Region 7 ESC',url:'https://example.org/esc'}
 const pair={id:regional.code,buyer:'Texas agency E0920',href:''}
 const old=productPage('tx','Reviewed uniforms',{...pair,removed:'2026-12-26'})
 const blank=productPage('tx2','Undated bottles',{...pair,due:''})
 const local={id:regional.code,buyer:regional.agency,href:regional.url}
 const current=productPage('local','Current patches',local)
 const changed=productPage('local2','New decals',{...local,id:'MAIN2730'})
 const prior={...productPage('local3','Old pens',local),checked:'2026-12-27T17:40:00Z'}
 const withdrawn={...productPage('local4','Removed caps',{...local,removed:'2026-12-27'}),checked:prior.checked}
 for(const patch of [{choice:'pass'},{parked:true},{stage:'Canceled'}]){
  const tracker=[{...regional,...patch}]
  for(const copy of [{...prior,stale:true},{...prior,initial:true}]){
   for(const extras of [[],[blank],[current],[current,blank]]){
    const blocks=[old,copy,changed,withdrawn,...extras]
    const original=structuredClone({blocks,tracker})
    for(const input of [blocks,blocks.toReversed()]){
     const rows=cards(input,tracker),p=tracked(rows)
     const linked=extras.includes(current)&&!extras.includes(blank)
     assert.deepEqual([p.label,p.due,p.status],[linked?'Current patches':'Reviewed uniforms',due,
      patch.choice?'Passed':'Tracked'])
     assert.doesNotMatch(p.search,/decals|pens|caps|bottles/)
     assert.equal(rows.filter(r=>r.project).length,1)
     const fresh=rows.find(r=>r.id==='MAIN2730')
     assert.deepEqual([fresh.project,fresh.label,fresh.phase],[undefined,'New decals','Open'])
     const others=rows.filter(r=>!r.project&&r.url===local.href&&r.id===local.id)
     assert.deepEqual(others.map(r=>[r.label,r.phase]),linked?[]:
      [[extras.includes(current)?'Current patches':'Old pens','Verify date']])
    }
    assert.deepEqual({blocks,tracker},original)
   }
  }
 }
})

test('simultaneous numbered history prefers the exact detail independently of order and stale regional dates',()=>{
 const regional={...project,code:'MAIN2729',agency:'Region 7 ESC',url:'https://example.org/region'}
 const pair={id:regional.code,buyer:'Texas agency E0920',removed:'2026-12-26'}
 const detail=productPage('tx','Linked uniforms',{...pair,href:href+'-reviewed'})
 const blank=productPage('tx2','Unlinked pens',{...pair,href:''})
 const local={id:regional.code,buyer:regional.agency,href:regional.url}
 const stale={...productPage('local','Expired copy',{...local,due:'2027-01-18'}),stale:true,checked:'2026-12-27T17:40:00Z'}
 const withdrawn=productPage('local2','Local decals',{...local,removed:'2026-12-27'})
 const restored=productPage('tx3','New shirts',{...pair,removed:'',href:''})
 for(const patch of [{choice:'pass'},{stage:'Canceled'},{parked:true}]){
  const tracker=[{...regional,...patch}]
  for(const live of [false,true]){
   const blocks=[blank,detail,withdrawn,stale,...(live?[restored]:[])]
   for(const input of [blocks,blocks.toReversed(),[detail,blank,...blocks.slice(2)]]){
    const rows=cards(input,tracker),p=tracked(rows)
    assert.deepEqual([p.label,p.url,p.due,p.removed],[live?'New shirts':'Linked uniforms',
     live?'':href+'-reviewed',due,live?'':pair.removed])
    assert.equal(p.status,patch.choice?'Passed':'Tracked')
    assert.equal(p.phase,live&&!patch.stage?'Open':'Removed')
    assert.doesNotMatch(p.search,/pens|decals|expired copy/)
    assert.equal(rows.length,2)
    const copy=rows.find(r=>!r.project)
    assert.deepEqual([copy.url,copy.due,copy.phase],[regional.url,'2027-01-18','Verify date'])
   }
  }
 }
})

test('same-time Texas details keep one whole issuer row through withdrawals and live return',()=>{
 const regional={...project,code:'MAIN2729',agency:'Region 7 ESC',url:'https://example.org/region'}
 const pair={id:regional.code,buyer:'Texas agency E0920'}
 const a=productPage('tx','Uniforms',{...pair,href:href+'-A'})
 const b=productPage('tx2','Gloves',{...pair,href:href+'-B'})
 const blank=productPage('tx3','Pens',{...pair,href:''})
 const bad=productPage('tx4','Decals',{...pair,href:href+'?page=3'})
 const local=productPage('local','Local bags',{id:regional.code,buyer:regional.agency,href:regional.url})
 const removed=(row,day='2026-12-26')=>{
  const copy=structuredClone(row)
  copy.rows[0][6]=day
  return copy
 }
 const later=row=>({...row,checked:'2026-12-27T17:10:00Z'})
 for(const patch of [{choice:'pass'},{parked:true},{stage:'Canceled'},{}]){
  const tracker=[{...regional,...patch}]
  for(const [blocks,expected] of [
   [[bad,blank,local,b,a],a],
   [[a,removed(b),bad,blank,local],a],
   [[removed(b),later(removed(a)),bad,blank,local],blank],
   [[removed(a),later(removed(b)),blank,bad],blank],
   [[removed(a),later(removed(b)),later(bad),later(blank),later(a)],later(a)],
   [[a,b,blank,later(b)],later(b)]
  ]){
   const original=structuredClone(blocks)
   for(let i=0;i<blocks.length;i++){
    const rotated=blocks.slice(i).concat(blocks.slice(0,i))
    for(const input of [rotated,rotated.toReversed()]){
     const rows=cards(input,tracker),p=tracked(rows)
     assert.equal(rows.filter(r=>r.project).length,1)
     assert.deepEqual([p.url,p.label,p.checked,p.due,p.removed],
      [expected.rows[0][4],expected.rows[0][1],expected.checked,due,''])
     assert.equal(p.status,patch.choice?'Passed':'Tracked')
     assert.equal(p.phase,patch.stage?'Removed':'Open')
    }
   }
   assert.deepEqual(original,blocks)
  }
 }
})

test('a malformed Texas detail can warn of reassignment but never supplies a directory link',()=>{
 for(const url of [href+'?page=2',href+'#top',href+'/docs','https://www.txsmartbuy.gov/esbd/']){
  const bad=productPage('tx','Old caps',{href:url})
  const prior=productPage('tx2','Old bags',{href:url,removed:'2026-12-26'})
  for(const input of [[bad],[prior]]){
   const [row]=cards(input,[])
   assert.equal(row.url,'')
   assert.equal(row.label,input[0].rows[0][1])
  }
  const rows=cards([bad],[{...project,code:'DIFFERENT',url}])
  const owner=tracked(rows)
  assert.equal(owner.phase,'Verify date')
  assert.equal(owner.url,'')
  assert.match(texasSummary(owner),/No detail link/)
  assert.equal(rows.find(r=>!r.project).project,undefined)
 }
})

test('simultaneous reissued amendments keep missing clocks local and prefer a timed current detail',()=>{
 const day='2027-01-15',alt=href+'-B'
 const first=productPage('tx','Change Order Notice for bags',{due:day,clock:''})
 const second=productPage('tx2','Change Order Notice for boots',{due:day,href:alt,clock:'00:00'})
 const bad=productPage('tx3','Change Order Notice for decals',{due:day,href:href+'?redirect=1',clock:'00:00'})
 const copy=productPage('tx4','Old hats',{due:day,clock:'00:00'})
 const mirror=productPage('local','Other buyer',{id:'OTHER12',buyer:'Texas agency 099',due:day})
 const current={...project,due:day+'T14:00'}
 for(const patch of [{initial:true},{stale:true}]){
  const blocks=[first,second,bad,{...copy,...patch},mirror]
  const original=structuredClone(blocks)
  for(const input of [blocks,blocks.toReversed(),[second,mirror,first,blocks[3],bad]]){
   const rows=cards(input,[current]),r=tracked(rows)
   assert.deepEqual([r.label,r.url,r.phase,r.due],[second.rows[0][1],alt,'Verify date',day])
   assert.doesNotMatch(r.search,/old hats|other buyer/)
   assert.equal(rows.find(x=>x.label==='Other buyer').project,undefined)
   for(const text of [texasSummary(r),texasReviewHTML(r)]){
    assert.match(text,/p\. 1 [^/]*Time unavailable/)
    assert.doesNotMatch(text.split(' / ')[0],/00:00/)
    assert.match(text,/p\. 2 [^/]*00:00/)
    assert.doesNotMatch(text,/redirect=1/)
   }
   const detached=cards(input)
   assert.equal(tracked(detached).due,due)
   assert.equal(tracked(detached).phase,'Verify date')
   const listing=detached.find(x=>!x.project&&x.url===href&&x.id===id)
   assert.equal(listing.label,first.rows[0][1])
   assert.match(texasSummary(listing),/Time unavailable/)
   assert.doesNotMatch(listing.search,/boots|decals|old hats/)
  }
  assert.deepEqual(blocks,original)
 }
})

test('a reclassified Texas page cannot borrow the clock of an amendment with the same words',()=>{
 const a=changePage({clock:'00:00'}),alt=href+'-B'
 const original=productPage('tx','Change Order Notice for uniforms',{clock:'00:00'})
 const next=productPage('tx','Bags',{clock:''})
 const other=productPage('tx3','Change Order Notice for pens',{href:alt,clock:'00:00'})
 const lost=productPage('tx4','Change Order Notice for boots',{href:'',clock:''})
 const shifted=productPage('tx3',other.rows[0][1],{href:alt,due:'2027-01-10',clock:'00:00'})
 const initial=tracked(cards([a,original,other]))
 assert.match(initial.search,/uniforms/)
 for(const product of [next,productPage('tx','Bags',{clock:'24:00'})]){
  const blocks=[a,product,other,lost]
  const before=structuredClone(blocks)
  for(const input of [blocks,blocks.toReversed()]){
   const r=tracked(cards(input))
   assert.equal(r.phase,'Verify date')
   assert.equal(r.url,href)
   assert.doesNotMatch(r.search,/uniforms/)
   for(const text of [texasSummary(r),texasReviewHTML(r)]){
    assert.match(text,/p\. 2 [^/]*00:00 .*p\. 1 · 2027-01-09 · Time unavailable · Import match · Bags/)
    assert.match(text,/p\. 4 [^/]*Time unavailable [^/]*No detail link/)
    assert.equal(text.match(/Time unavailable/g)?.length,2)
   }
   const detached=cards(input,[{...project,due:'2027-01-11T14:00'}])
   const left=detached.find(x=>!x.project&&x.url===href)
   assert.match(texasSummary(left),/p\. 1 [^/]*Time unavailable · Import match · Bags/)
   assert.doesNotMatch(left.search,/pens|boots|uniforms/)
   const rows=cards(input.map(b=>b===other?shifted:b))
   assert.equal(tracked(rows).phase,'Verify date')
   for(const row of rows){
    assert.equal(row.phase,'Verify date')
    assert.doesNotMatch(texasSummary(row),/Import match/)
    assert.match(texasSummary(row),/p\. 1 [^/]*Time unavailable/)
    if(row.url!==alt)assert.doesNotMatch(row.search,/pens/)
   }
  }
  assert.deepEqual(blocks,before)
 }
 const same=tracked(cards([a,productPage('tx','Bags',{clock:'00:00'})]))
 assert.doesNotMatch(texasSummary(same),/Import match|Time unavailable/)
})

test('a midnight product stays visible while repeated amendment clocks return independently',()=>{
 const product=productPage('tx','Bags',{clock:'00:00'})
 const another=productPage('tx4','Change Order Notice for bags',{clock:'00:00',href:href+'-new'})
 const lost=productPage('tx5','Change Order Notice for bags',{clock:'',href:''})
 for(const [first,second] of [['',''],['00:00',''],['','00:00'],['00:00','00:00']]){
  const orders=[changePage({clock:first}),{...changePage({clock:second}),key:'tx3'}]
  const blocks=[product,...orders,another,lost]
  const original=structuredClone(blocks)
  for(const input of [blocks,blocks.toReversed()])for(const tracker of [[project],[{...project,due:'2027-01-13'}],[]]){
   const list=cards(input,tracker),active=tracker[0]===project
   const r=active?tracked(list):list.find(x=>!x.project&&x.url===href)
   assert.equal(r.phase,'Verify date')
   assert.equal(r.status,active?'Tracked':'Other trade')
   for(const text of [texasReviewHTML(r),texasSummary(r)]){
    assert.equal((text.match(/Import match · Bags/g)||[]).length,first&&second?0:1)
    if(!first||!second)assert.match(text,/p\. 1 [^/]*00:00 \(verify zone\) · Import match · Bags/)
    for(const [index,clock] of [first,second].entries()){
     const line=text.split(' / ').find(x=>x.startsWith('ESBD p. '+(index+2)+' ')).split(' · ESBD p.')[0]
     assert.equal(line.includes('Time unavailable'),!clock)
     assert.equal(line.includes('00:00'),!!clock)
    }
   }
   for(const other of list.filter(x=>x!==r))assert.doesNotMatch(texasSummary(other),/Import match/)
  }
  assert.deepEqual(blocks,original)
 }
})

test('one matching amendment cannot suppress a product page beside a competing subject on the same route',()=>{
 const fit=productPage('tx','Bags'),repeat=productPage('tx4','Bags')
 const bags=changePage(),boots=productPage('tx3','Change Order Notice for boots',{fit:0})
 const peer=productPage('tx3',boots.rows[0][1],{buyer:'Texas agency 002',fit:0})
 const earlier=productPage('tx3',boots.rows[0][1],{due:'2026-12-26',fit:0})
 for(const other of [boots,peer,earlier,{...boots,stale:true},boots]){
  const blocks=[fit,bags,other,repeat],original=structuredClone(blocks)
  for(const tracker of [[],[project],[{...project,due:'2027-01-15'}]]){
   for(const input of [blocks,blocks.toReversed()]){
    const rows=cards(input,tracker)
    const row=rows.find(x=>x.buyer===buyer&&x.label===bags.rows[0][1])
    assert.equal(row.phase,'Verify date')
    assert.equal(row.status,tracker[0]===project&&other!==earlier?'Tracked':'Other trade')
    assert.equal(row.search.includes('boots'),other===boots)
    for(const summary of [texasSummary(row),texasReviewHTML(row)]){
     assert.equal(summary.match(/Import match · Bags/g)?.length||0,other===boots?2:0)
     if(other===boots)for(const page of [1,4])
      assert.match(summary,new RegExp('p[.] '+page+' [^/]*10:00 [^/]*Import match · Bags'))
    }
    for(const x of rows.filter(x=>x!==row))assert.doesNotMatch(texasSummary(x),/Import match/)
   }
  }
  assert.deepEqual(blocks,original)
 }
})

test('identical Texas subjects keep their own links when the last clock disappears and its page retires',()=>{
 const title='Change Order Notice for paper bags',alt=href+'-alt'
 const peer=productPage('tx3',title,{fit:0,href:alt,due:'',clock:''})
 const blank={due:'',clock:''}
 for(const patch of [{},blank,{...blank,removed:'2026-12-27'},blank,{}]){
  const first=productPage('tx2',title,{fit:0,...patch})
  const blocks=[first,peer].map((b,order)=>({...b,order}))
  const saved=structuredClone(blocks)
  for(const tracker of [[],[project]]){
   const list=cards(blocks,tracker)
   assert.deepEqual(list,cards(blocks.toReversed(),tracker))
   const live=list.filter(r=>!r.project&&r.phase==='Verify date')
   assert.deepEqual(live.map(r=>r.url).sort(),patch.removed?[alt]:[href,alt])
   for(const r of live){
    assert.equal(r.status,'Other trade')
    assert.match(r.search,/paper bags/)
    assert.ok(!r.due)
   }
   if(tracker.length){
    assert.equal(tracked(list).due,due)
    assert.doesNotMatch(tracked(list).search,/paper bags/)
   }
   // Search follows the exact visible links, including alternate
   // amendments on a tracked card. A removal remains in History.
   for(const url of [href,alt]){
    const hits=list.filter(noticeSearch(' '+url+' '))
    assert.deepEqual(hits,list.filter(x=>x.url===url||texasSummary(x).split(' / ').some(v=>v.endsWith(' · '+url))))
   }
   assert.deepEqual(list.filter(noticeSearch('Paper BAGS')),list.filter(x=>!x.project))
   for(const r of list.filter(x=>x.phase==='Verify date')){
    const local=!tracker.length&&patch.due===''
    for(const [html,view] of [texasSummary(r),texasReviewHTML(r)].entries()){
     const second=!patch.removed&&(!local||r.url===href)
     const third=!local||r.url===alt
     assert.equal(view.includes('ESBD p. 2 '),second)
     assert.equal(view.includes('ESBD p. 3 '),third)
     assert.equal(view.includes(alt),third&&(!html||r.url!==alt))
     if(html&&r.url===alt)assert.match(view,/ESBD p[.] 3 .*Title link/)
     assert.equal(view.includes('10:00'),second&&patch.clock!=='')
     assert.equal((view.match(/Time unavailable/g)||[]).length,
      Number(third)+Number(second&&patch.clock===''))
    }
   }
  }
  assert.deepEqual(blocks,saved)
 }
})

test('SmartBuy search never folds case, truncates a long reference or promotes hidden routes',()=>{
 const long=href+'-A'.repeat(60)+'%20Lot'
 const row={url:href,search:'painting and repair',texasReview:[{href:long,changeOrder:true},{href:href+'-hidden'}]}
 for(const query of [href,long,'Painters repair',''])assert.equal(noticeSearch(query)(row),true)
 for(const query of [long.toLowerCase(),long.slice(0,100),long+'?file=1',long+'#section',href+'-hidden',
  href+'x'.repeat(2100),href+'-other','paper bags'])assert.equal(noticeSearch(query)(row),false)
})

test('a split Texas day keeps each live unlinked subject on its page, separate from reassigned links',()=>{
 const alt=href+'-New%20Lot',later='2027-01-12',other='Texas agency 002'
 const changes=[
  productPage('tx','Change Order Notice for pens',{fit:0}),
  productPage('tx2','Change Order Notice for blankets',{href:alt,due:later,fit:0}),
  productPage('tx3','Change Order Notice for hats <navy>',{href:'',fit:0}),
  productPage('tx4','Change Order Notice for tumblers',{href:'',due:later,clock:'00:00',fit:1}),
  productPage('tx5','Change Order Notice for gloves',{href:'',stale:true}),
  productPage('tx6','Other agency uniforms',{buyer:other}),
  productPage('tx7','Change Order Notice for boots',{href:href+'?nav',fit:0})
 ]
 const blocks=changes.map((b,order)=>({...b,order})),saved=structuredClone(blocks)
 for(const tracker of [[project],[{...project,choice:'pass'}],[]]){
  for(const at of [now,new Date('2027-01-10T16:00:00Z')]){
   const rows=prepare({blocks,tracker},at)
   assert.deepEqual(rows,prepare({blocks:blocks.toReversed(),tracker},at))
   const blank=rows.find(r=>r.label.includes('tumblers')||r.label.includes('hats'))
   assert.equal(blank.phase,'Verify date')
   assert.equal(blank.status,'Other trade')
   assert.equal(blank.url,'')
   assert.deepEqual(blank.reportedDates,[due,later])
   const live=at===now
   for(const text of [texasSummary(blank),texasReviewHTML(blank)]){
    assert.equal(/p\. 3 [^/]*No detail link · Change Order Notice for hats/.test(text),live)
    assert.match(text,/p\. 4 [^/]*00:00 [^/]*No detail link · Change Order Notice for tumblers/)
    assert.doesNotMatch(text,/gloves|pens|blankets|boots|nav\?/)
   }
   if(live)assert.match(texasReviewHTML(blank),/hats &lt;navy&gt;/)
   assert.equal(noticeSearch('hats')(blank),live)
   assert.ok(noticeSearch('tumblers')(blank))
   for(const row of rows.filter(x=>x!==blank))
    assert.doesNotMatch(row.search+' '+texasSummary(row),/hats|tumblers/i)
   for(const url of [href,alt]){
    const visible=rows.filter(x=>x.url===url||texasReviewHTML(x).includes('href="'+url+'"'))
    assert.deepEqual(rows.filter(noticeSearch(url)),visible)
    assert.deepEqual(rows.filter(noticeSearch('TuMbLeRs '+url)),[blank])
    assert.deepEqual(rows.filter(noticeSearch(url+' hats')),live?[blank]:[])
   }
   assert.deepEqual(rows.filter(noticeSearch(alt+' '+href+' tumblers')),[blank])
   assert.deepEqual(rows.filter(noticeSearch('uniforms '+href)),rows.filter(x=>x.buyer===other))
   for(const q of [alt.toLowerCase(),href+'?nav',href+'#anchor','http://www.txsmartbuy.gov/esbd/TEST123'])
    assert.deepEqual(rows.filter(noticeSearch('tumblers '+q)),[])
  }
 }
 assert.deepEqual(blocks,saved)
})

test('unlinked amendments keep both subjects after the dated pages leave a mixed day and clock dispute',()=>{
 const alt=href+'-Blue',later='2027-01-12'
 const order=(n,s,patch)=>productPage('tx'+n,'Change Order Notice for '+s,{fit:0,...patch})
 const dated=[order(2,'paper',{clock:'10:00'}),order(3,'boxes',{href:alt,clock:'00:00'}),
  order(4,'mugs',{href:alt,clock:'14:00',due:later}),order(5,'cartons',{clock:'',stale:true})]
 const without=(n,s,clock)=>order(n,s,{href:'',due:'',clock})
 const blank=[without(6,'towels <white>',''),without(7,'decals','00:00')]
 const removed=b=>{
  const copy=structuredClone(b)
  copy.rows[0][6]='2026-12-27'
  return copy
 }
 for(const clock of ['10:00','00:00','']){
  const next=[...blank,without(8,'pens',clock)]
  for(const count of [4,2,0]){
   const blocks=[...dated.map((b,i)=>i<count?b:removed(b)),...next].map((b,order)=>({...b,order}))
   const original=structuredClone(blocks)
   for(const tracker of [[{...project,links:[{url:alt}]}],[{...project,choice:'pass'}],[]]){
    const rows=cards(blocks,tracker)
    assert.deepEqual(rows,cards(blocks.toReversed(),tracker))
    const row=rows.find(r=>!r.url&&!r.project)
    assert.deepEqual([row.status,row.phase,row.due||null],['Other trade','Verify date',null])
    assert.deepEqual(rows.filter(noticeSearch('pens towels decals')),[row])
    assert.match(texasReviewHTML(row),/towels &lt;white&gt;/)
    for(const view of [texasReviewHTML(row),texasSummary(row)]){
     assert.match(view,/p\. 6 [^/]*Unknown day [^/]*Time unavailable [^/]*No detail link · Change Order Notice for towels/)
     assert.match(view,/p\. 7 [^/]*Unknown day 00:00 [^/]*No detail link · Change Order Notice for decals/)
     assert.equal(view.includes('Outside filter'),true)
     assert.doesNotMatch(view,/paper|boxes|mugs|cartons|Import match/)
    }
    for(const other of rows.filter(x=>x!==row))
     assert.doesNotMatch(other.search+' '+texasSummary(other),/towels|decals|pens/i)
    if(tracker.length)assert.equal(tracked(rows).status,tracker[0].choice==='pass'?'Passed':'Tracked')
    assert.deepEqual(rows.filter(noticeSearch(alt+' '+href+' decals')),count?[row]:[])
   }
   assert.deepEqual(blocks,original)
  }
 }
 // Two surviving links agree again. Preserve both exact page subjects
 // on the decision and retire the unlinked subjects from its review.
 const resolved=[...dated.slice(0,2),...blank.map(removed)]
 resolved[1]=order(3,'boxes',{href:alt,clock:'10:00'})
 const rows=cards(resolved),p=tracked(rows)
 assert.deepEqual(rows.filter(noticeSearch(alt+' '+href+' paper boxes')),[p])
 assert.doesNotMatch(p.search+' '+texasSummary(p),/decals|towels/)
 assert.equal(p.phase,'Verify date')
})

test('an unlinked undated notice cannot keep an elapsed Texas detail in the current queue',()=>{
 const amendment=(n,title,patch={})=>productPage('tx'+n,'Change Order Notice for '+title,
  {fit:0,due:'',clock:'',href:'',...patch})
 const returned=amendment(5,'shirts',{href,due})
 const elapsed=new Date('2027-01-10T06:00:00Z')
 const before=new Date(+elapsed-1)
 for(const retired of [false,true])for(const initial of [false,true]){
  const removal=retired?{removed:'2026-12-27'}:{}
  const blank=[amendment(2,'pens',removal),amendment(3,'decals',{...removal,clock:'00:00'}),
   {...amendment(4,'cartons'),stale:!initial,initial}]
  const blocks=[...blank,returned].map((b,order)=>({...b,order}))
  const saved=structuredClone(blocks)
  for(const tracker of [[project],[{...project,choice:'pass'}],[]]){
   for(const at of [before,elapsed]){
    const rows=prepare({blocks,tracker},at)
    assert.deepEqual(rows,prepare({blocks:blocks.toReversed(),tracker},at))
    const unlinked=rows.find(r=>!r.url&&!r.project)
    assert.equal(unlinked.phase,'Verify date')
    assert.equal(unlinked.stale,true)
    assert.deepEqual(unlinked.reportedDates,['',due])
    assert.equal(noticeSearch('pens decals')(unlinked),!retired)
    assert.doesNotMatch(unlinked.search+' '+texasSummary(unlinked),/shirts/)
    const linked=rows.find(r=>r.url===href&&!r.project)
    assert.equal(linked.phase,at===elapsed?'Expired':'Verify date')
    assert.equal(linked.due,at===elapsed?due:null)
    assert.equal(linked.status,'Other trade')
    assert.doesNotMatch(linked.search+' '+texasSummary(linked),/cartons|decals|pens/)
    if(at===elapsed)assert.equal(texasSummary(linked),'')
    else assert.match(texasSummary(linked),/Time unavailable.*shirts/)
    if(tracker.length){
     const p=tracked(rows)
     assert.equal(p.phase,'Expired')
     assert.equal(p.status,tracker[0].choice==='pass'?'Passed':'Tracked')
     assert.doesNotMatch(p.search,/shirts|pens|decals|cartons/)
    }
   }
   // An undated screen on the very same detail still needs review.
   const extra=amendment(6,'aprons',{href})
   const rows=prepare({blocks:[...blocks,extra],tracker},elapsed)
   const live=rows.find(r=>r.url===href&&!r.project)
   assert.equal(live.phase,'Verify date')
   assert.match(live.search,/aprons/)
   assert.doesNotMatch(live.search,/shirts|decals|pens|cartons/)
  }
  assert.deepEqual(blocks,saved)
 }
})

test('an expired Texas subject cannot replace the undated warning when its detail changes hands',()=>{
 const cutoff=new Date('2027-01-10T06:00:00Z')
 const earlier=new Date(+cutoff-1)
 const agency='Texas agency 209'
 const prior=productPage('tx','Change Order Notice for sweaters',{clock:'',fit:0})
 const held=productPage('tx2','Change Order Notice for cushions',{due:'',clock:'',fit:0})
 const separate=productPage('tx3','Change Order Notice for ribbons',{due:'',href:'',clock:'00:00',fit:0})
 const next=productPage('tx4','Leather cases',{buyer:agency,due:'2027-01-16'})
 for(const patch of [{stale:true},{initial:true}])for(const reused of [false,true]){
  const old={...held,...patch,checked:'2026-12-26T10:00:00Z'}
  const blocks=[prior,old,separate,...(reused?[next]:[])].map((b,order)=>({...b,order}))
  const saved=structuredClone(blocks)
  for(const tracker of [[project],[{...project,choice:'pass'}],[]]){
   for(const at of [earlier,cutoff]){
    const rows=prepare({blocks,tracker},at)
    assert.deepEqual(rows,prepare({blocks:blocks.toReversed(),tracker},at))
    const current=rows.filter(r=>r.phase==='Verify date')
    const route=current.find(r=>r.url===href)
    assert.equal(current.length,2)
    assert.equal(route.stale,true)
    assert.equal(route.status,'Other trade')
    assert.deepEqual(route.reportedDates,['',due])
    assert.deepEqual(current.filter(noticeSearch('sweaters')),at===earlier?[route]:[])
    assert.deepEqual(current.filter(noticeSearch('cushions '+href)),at===cutoff?[route]:[])
    const blank=current.find(r=>!r.url)
    assert.deepEqual(rows.filter(noticeSearch('ribbons')),[blank])
    for(const view of [texasSummary(route),texasReviewHTML(route)]){
     assert.match(view,/p\. 2 [^/]*Unknown day [^/]*Time unavailable [^/]*Stale/)
     assert.doesNotMatch(view,/ribbons|Leather cases|209/)
     if(at===cutoff)assert.doesNotMatch(view,/sweaters/)
    }
    if(tracker.length){
     const p=tracked(rows)
     assert.equal(p.phase,'Expired')
     assert.equal(p.status,tracker[0].choice==='pass'?'Passed':'Tracked')
     assert.equal(p.due,due)
     assert.equal(texasSummary(p),'')
    }
    const open=rows.filter(r=>r.phase==='Open')
    assert.equal(open.length,Number(reused))
    if(reused){
     assert.equal(open[0].buyer,agency)
     assert.equal(open[0].status,'Import match')
     assert.deepEqual(rows.filter(noticeSearch('Leather cases '+href)),open)
     assert.equal(texasSummary(open[0]),'')
    }
   }
   const gone=structuredClone(blocks)
   gone[1].rows[0][6]='2027-01-10'
   const after=prepare({blocks:gone,tracker},cutoff)
   assert.deepEqual(after.filter(noticeSearch('sweaters')).map(r=>r.phase),['Expired'])
   assert.deepEqual(after.filter(noticeSearch('cushions')),[])
  }
  assert.deepEqual(blocks,saved)
 }
})

test('a later date on another page cannot elect an elapsed title over the surviving Texas screen',()=>{
 const cutoff=new Date('2027-01-10T06:00:00Z')
 const newer={...productPage('tx','Imported blankets'),checked:'2027-01-09T18:00:00Z'}
 const moved=productPage('tx3','Change Order Notice for tools',{due:'2027-01-19',href:href+'-B',fit:0})
 for(const route of [href,''])for(const day of ['','2027-01-17']){
  const elapsed=structuredClone(newer)
  elapsed.rows[0][4]=route
  const survivor=productPage('tx2','Change Order Notice for aprons',{fit:0,href:route,due:day,stale:true})
  for(const blocks of [[elapsed,survivor,moved],[moved,survivor,elapsed]]){
   const rows=prepare({blocks,tracker:[project]},cutoff)
   const warning=rows.find(r=>!r.project&&r.url===route)
   assert.equal(warning.phase,'Verify date')
   assert.equal(warning.status,'Other trade')
   assert.equal(warning.stale,true)
   assert.deepEqual(rows.filter(noticeSearch('aprons')),[warning])
   assert.deepEqual(rows.filter(noticeSearch('blankets')),[])
   assert.doesNotMatch(texasSummary(warning),/tools|blankets/)
   assert.equal(tracked(rows).phase,'Expired')
  }
 }
})

test('Supply leads follows a second live Texas amendment through withdrawal, return and Central midnight',()=>{
 const cutoff=new Date('2027-01-10T06:00:00Z'),earlier=new Date(+cutoff-1)
 const first=productPage('tx','Change Order Notice 100',{fit:0,due:'2027-01-10'})
 first.checked='2027-01-09T20:00:00Z'
 const dated=productPage('tx2','Change Order Notice for lanyards',{fit:0})
 const mirror=productPage('local','Other services',{fit:0})
 mirror.checked='2027-01-09T23:10:00Z'
 const unrelated=productPage('tx3','Change Order Notice for mugs',{buyer:'Texas agency 999',fit:0,due:'2027-01-12'})
 for(const tracker of [[],[project],[{...project,choice:'pass'}]]){
  for(const visible of [true,false,true]){
   const second=structuredClone(dated)
   if(!visible)second.rows[0][6]='2027-01-09'
   for(const at of [earlier,cutoff]){
    const blocks=[mirror,first,second,unrelated].map((b,order)=>({...b,order}))
    const rows=prepare({blocks,tracker},at)
    assert.deepEqual(rows,prepare({blocks:blocks.toReversed(),tracker},at))
    const listing=rows.filter(r=>!r.project&&r.buyer===buyer&&r.texasReview)
    assert.equal(listing.length,1)
    const [row]=listing
    const local=rows.filter(noticeSearch('Other services'))
    if(!visible){
     assert.equal(local.length,1)
     assert.equal(local[0].phase,at===earlier?'Verify date':'Expired')
     assert.equal(local[0].project,undefined)
    }
    const shown=visible&&at===earlier
    assert.equal(row.phase,'Verify date')
    assert.equal(row.status,'Other trade')
    assert.equal(row.label,first.rows[0][1])
    assert.equal(supplyLead(row),shown)
    const hits=rows.filter(noticeSearch('lanyards '+href))
    assert.deepEqual(hits.filter(r=>r.phase==='Verify date'),shown?[row]:[])
    const history=hits.filter(r=>r.phase==='Removed')
    assert.equal(history.length,Number(!visible&&tracker[0]?.choice==='pass'))
    for(const text of [texasReviewHTML(row),texasSummary(row)]){
     assert.equal(text.includes('lanyards'),shown)
     assert.doesNotMatch(text,/mugs|Other services/)
    }
    assert.equal(rows.filter(supplyLead).length,shown?2:1)
    if(tracker.length){
     const p=tracked(rows)
     assert.equal(p.status,tracker[0].choice==='pass'?'Passed':'Tracked')
     assert.equal(supplyLead(p),false)
    }
   }
  }
 }
})

test('Supply leads uses scoped product titles without promotion from stale, conflicting or excluded evidence',()=>{
 const notice=productPage('tx','Change Order Notice 88',{fit:0})
 for(const [patch,title,match] of [
  [{},'Drawstring bags',true],[{},'Laundry services for bags',false],
  [{stale:true},'Bulk gloves',false],[{initial:true},'Decals',false],
  [{fit:0},'Drinkware',false],[{clock:'12:00'},'Lanyards',false],
  [{due:'2027-01-13'},'Bottles',false],[{removed:'2026-12-27'},'Cutlery',false],
  [{href:href+'-B'},'Kits and bags',false],[{buyer:'Texas agency 002'},'Notebooks',false]
 ]){
  const blocks=[notice,{...productPage('tx2',title,patch),initial:!!patch.initial}]
  const r=cards(blocks,[]).find(r=>r.label===notice.rows[0][1])
  assert.equal(r.status,'Other trade')
  assert.equal(supplyLead(r),match,title)
  assert.equal(supplyLead(tracked(cards(blocks))),false)
 }
})

test('same-clock Texas withdrawals keep the fresh subject on the exact reviewed route, even after a pass',()=>{
 const later='2026-12-27T17:30:00Z',removed='2026-12-27'
 const old=productPage('tx','Printed decals')
 const fresh=productPage('tx2','Bulk gloves')
 const revised=productPage('tx2','Disposable cutlery')
 const gone=b=>{
  const x=structuredClone(b)
  x.rows[0][6]=removed
  return x
 }
 for(const patch of [{stale:true},{initial:true}]){
  const unavailable={...old,...patch,checked:later}
  for(const owner of [null,project,{...project,choice:'pass'},{...project,parked:true},{...project,stage:'Canceled'}]){
   const tracker=owner?[owner]:[]
   for(const [a,b,winner,withdrawn] of [
    [old,gone(fresh),old,false],[unavailable,fresh,fresh,false],
    [gone(old),gone(fresh),null,true],[unavailable,revised,revised,false],
    [gone(old),revised,revised,false],[unavailable,gone(revised),unavailable,false]
   ]){
    const blocks=[a,b].map((x,order)=>({...x,order}))
    const rows=cards(blocks,tracker)
    assert.deepEqual(rows,cards(blocks.toReversed(),tracker))
    const row=owner?tracked(rows):rows[0]
    if(withdrawn){
     assert.ok(rows.some(r=>r.phase==='Removed'))
     assert.ok(rows.filter(r=>r.phase==='Open').every(r=>r.project))
     continue
    }
    assert.equal(row.label,winner.rows[0][1])
    assert.equal(row.checked,winner.checked)
    assert.equal(row.phase,owner?.stage==='Canceled'?'Removed':'Open')
    assert.equal(row.status,!owner?'Import match':owner.choice==='pass'?'Passed':'Tracked')
    assert.equal(supplyLead(row),!owner)
    for(const title of ['decals','gloves','cutlery'])
     assert.equal(noticeSearch(href+' '+title)(row),row.label.includes(title))
    assert.equal(texasSummary(row),'')
   }
  }
 }
})

test('later page checks cannot roll an exact Texas History card back to an earlier withdrawal',()=>{
 const older=productPage('tx','Printed decals',{removed:'2026-12-24'})
 older.checked='2026-12-27T17:00:00Z'
 const latest=productPage('tx2','Bulk gloves',{removed:'2026-12-26'})
 const retired=productPage('tx3','Old cartons',{removed:'2026-12-25'})
 const live=productPage('tx4','New cutlery')
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const back of [false,true]){
   const blocks=[older,latest,retired,...back?[live]:[]]
   for(let i=0;i<blocks.length;i++){
    const rotated=blocks.slice(i).concat(blocks.slice(0,i))
    for(const input of [rotated,rotated.toReversed()]){
     const rows=cards(input,tracker)
     const [row]=rows.filter(noticeSearch(href+' '+(back?'cutlery':'gloves')))
     assert.ok(row)
     assert.equal(row.label,back?'New cutlery':'Bulk gloves')
     assert.equal(row.removed,back?'':'2026-12-26')
     assert.equal(row.checked,latest.checked)
     assert.equal(rows.filter(noticeSearch(href+' decals')).length,0)
     if(!back)assert.equal(row.phase,'Removed')
     if(tracker.length)assert.equal(tracked(rows).status,tracker[0].choice==='pass'?'Passed':'Tracked')
    }
   }
  }
 }
})

test('a reviewed local withdrawal beats another Texas lot until its own issuer history is available',()=>{
 const url='https://example.org/office'
 const a=productPage('local','Local gloves',{href:url,removed:'2026-12-25'})
 const b=productPage('local2','Local bottles',{href:url,removed:'2026-12-26'})
 const wrong=productPage('tx2','Later decals',{href:href+'-new',due:'2027-01-16',removed:'2026-12-27'})
 const exact=productPage('tx3','Reviewed bags',{href:href+'-old',removed:'2026-12-24'})
 const back=productPage('tx4','Undated lanyards',{href:href+'-return',due:'',removed:''})
 for(const patch of [{choice:'pass'},{stage:'Canceled'},{parked:true}]){
  const tracker=[{...project,url,...patch}]
  for(const issuer of [false,true])for(const live of [false,true]){
   const all=[a,wrong,b,...issuer?[exact]:[],...live?[back]:[]]
   const saved=structuredClone({all,tracker})
   for(let i=0;i<all.length;i++){
    const list=all.slice(i).concat(all.slice(0,i))
    for(const blocks of [list,list.toReversed()]){
     const rows=cards(blocks,tracker),p=tracked(rows)
     assert.deepEqual([p.label,p.due,p.url,p.removed,p.phase,p.status],
      [issuer?'Reviewed bags':'Local bottles',due,issuer?href+'-old':url,
       issuer?'2026-12-24':'2026-12-26','Removed',patch.choice?'Passed':'Tracked'])
     assert.equal(rows.filter(noticeSearch(href+'-new')).length,0)
     assert.equal(rows.filter(noticeSearch(href+'-old bags')).length,Number(issuer))
     assert.doesNotMatch(p.search+' '+texasSummary(p),/gloves|decals|lanyards/)
     const hits=rows.filter(noticeSearch(href+'-return lanyards'))
     assert.equal(hits.length,Number(live))
     if(live){
      assert.equal(hits[0].project,undefined)
      assert.equal(hits[0].phase,'Verify date')
      assert.equal(supplyLead(hits[0]),true)
     }
    }
   }
   assert.deepEqual({all,tracker},saved)
  }
 }
})

test('tied Texas local removals with different deadlines and routes have one stable winner',()=>{
 const a=productPage('local','First gloves',{href:'https://example.org/a',due:'2027-01-11',removed:'2026-12-26'})
 const b=productPage('local2','Second pens',{href:'https://example.org/b',due:'2027-01-17',removed:'2026-12-26'})
 const tracker=[{...project,choice:'pass'}]
 const first=tracked(cards([a,b],tracker)),second=tracked(cards([b,a],tracker))
 assert.equal(first.phase,'Removed')
 assert.deepEqual(first,second)
 assert.ok([a,b].some(({rows:[r]})=>first.label===r[1]&&first.url===r[4]&&first.due===r[3]))
})

test('return to the old Texas route keeps the live subject through a stale day warning and its removal',()=>{
 const prior=productPage('tx','Reviewed uniforms',{removed:'2026-12-23'})
 const next=productPage('tx2','Printed lanyards',{due:'2027-01-16'})
 const later='2026-12-27T17:30:00Z'
 for(const patch of [{stale:true},{initial:true}]){
  const warning={...productPage('tx3','Old furniture',{fit:0}),checked:later,...patch}
  const gone=structuredClone(warning)
  gone.rows[0][6]='2026-12-27'
  for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,parked:true}],[{...project,stage:'Canceled'}]]){
   for(const last of [warning,gone,null]){
    const all=[prior,next,...last?[last]:[]]
    for(const blocks of [all,all.toReversed()]){
     const rows=cards(blocks,tracker)
     const live=rows.filter(r=>!r.project&&!r.removed)
     assert.equal(live.length,1)
     const [r]=live
     assert.deepEqual([r.label,r.checked,r.status,supplyLead(r)],['Printed lanyards',next.checked,'Import match',true])
     assert.deepEqual(rows.filter(noticeSearch(href+' lanyards')),live)
     assert.doesNotMatch(noticeCSV(live),/furniture|uniforms|Passed/)
     if(last===warning){
      assert.equal(r.phase,'Verify date')
      assert.equal(r.stale,true)
      assert.deepEqual(r.reportedDates,[due,'2027-01-16'])
      assert.deepEqual(r.texasReview.map(x=>[x.page,x.stale]),[[2,false],[3,true]])
     }else{
      assert.equal(r.due,'2027-01-16')
      assert.equal(r.reportedDates,undefined)
      assert.equal(r.stale,false)
     }
     if(tracker.length){
      const p=tracked(rows)
      assert.equal(p.due,due)
      assert.doesNotMatch(p.search,/lanyards/)
     }
    }
   }
  }
 }
})

test('a stale product cannot turn a current off-filter Texas reissue into a supply lead',()=>{
 const current=productPage('tx','Roof repair',{fit:0,due:'2027-01-11'})
 const stale={...productPage('tx2','Promotional bags',{stale:true}),checked:'2026-12-27T17:45:00Z'}
 const other=productPage('tx3','Printed labels',{href:href+'-other',due:'2027-01-12'})
 const elapsed=productPage('tx4','Expired gloves',{due:'2026-12-21'})
 for(const blocks of [[current,stale,other,elapsed],[elapsed,other,stale,current]]){
  const rows=cards(blocks,[])
  const active=rows.find(r=>r.url===href)
  assert.deepEqual([active.label,active.phase,active.stale],['Roof repair','Verify date',true])
  assert.deepEqual(active.reportedDates,['2026-12-21',due,'2027-01-11','2027-01-12'])
  assert.deepEqual(rows.filter(supplyLead).map(r=>r.label),['Printed labels'])
  assert.equal(active.texasReview.length,4)
  assert.doesNotMatch(noticeCSV([active]),/gloves|bags|labels/)
 }
})

test('a stale Texas mirror cannot replace a current product or resurrect a lead on the same issuer detail',()=>{
 const product=productPage('tx','Printed labels')
 const outside=productPage('tx2','Roof repair',{fit:0})
 for(const source of [product,outside]){
  const local=structuredClone(source===product?outside:product)
  local.key='local'
  local.checked='2026-12-27T17:45:00Z'
  for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
   const expected=cards([source],tracker)
   for(const patch of [{stale:true},{initial:true}]){
    const mirror={...local,...patch}
    for(const blocks of [[source,mirror],[mirror,source]]){
     const rows=cards(blocks,tracker)
     assert.deepEqual(rows,expected)
     assert.equal(rows.filter(supplyLead).length,!tracker.length&&source===product?1:0)
     assert.equal(rows.filter(noticeSearch(href+' '+local.rows[0][1])).length,0)
    }
   }
  }
 }
})

test('stale local copies stay out of Texas clock disputes through midnight, withdrawal and return',()=>{
 const first=productPage('tx','Change Order Notice for gloves',{clock:'00:00',fit:0})
 const second=productPage('tx2','Change Order Notice for decals',{clock:'13:00',fit:0})
 const unknown=productPage('tx3','Change Order Notice for socks',{due:'',clock:'',fit:0})
 const lost=structuredClone(unknown)
 lost.rows[0][6]='2027-01-09'
 const mirror={...productPage('local','Printed lanyards',{stale:true}),checked:'2027-01-09T23:00:00Z'}
 const cutoff=new Date('2027-01-10T06:00:00Z')
 for(const tracker of [[],[project],[{...project,choice:'pass'}]]){
  for(const extra of [unknown,lost,unknown])for(const at of [new Date(+cutoff-1),cutoff]){
   const blocks=[first,second,extra].map((b,order)=>({...b,order}))
   const expected=prepare({blocks,tracker},at)
   const all=[...blocks,{...mirror,order:3}]
   for(const input of [all,all.toReversed()]){
    const rows=prepare({blocks:input,tracker},at)
    assert.deepEqual(rows,expected)
    assert.doesNotMatch(noticeCSV(rows),/lanyards/)
    const r=rows.find(x=>!x.project&&x.url===href)
    assert.equal(r.phase,at===cutoff&&extra===lost?'Expired':'Verify date')
    if(at!==cutoff)assert.match(texasSummary(r),/00:00.*gloves.*13:00.*decals/)
    else if(extra===unknown)assert.match(r.label,/socks/)
   }
  }
 }
})

test('mirror suppression needs a current, exact, dated SmartBuy screen',()=>{
 const local={...productPage('local','Local labels',{stale:true}),checked:'2026-12-27T17:45:00Z'}
 const only=cards([local],[])
 for(const patch of [{stale:true},{initial:true},{removed:'2026-12-27'},{href:href+'a'},
   {href:href.toLowerCase()},{buyer:'Texas agency 002'},{id:'TEST124'}]){
  const screen={...productPage('tx','Other services',{fit:0,...patch}),initial:patch.initial}
  // An observed absence on this exact route keeps the entire local
  // copy visible but no longer lets that stale day appear open.
  const expected=patch.removed?[{...only[0],phase:'Verify date'}]:only
  assert.deepEqual(cards([local,screen],[]).filter(noticeSearch('Local labels')),expected)
 }
 for(const patch of [{due:'2027-01-11'},{due:''},{href:''},{href:href+'?next=1'}]){
  const screen=productPage('tx','Other services',{fit:0,...patch})
  const copy=productPage('local','Local labels',{stale:true,...(patch.due?{}:patch)})
  copy.checked=local.checked
  assert.equal(cards([screen,copy],[]).filter(noticeSearch('Local labels')).length,1)
 }
})

test('a stale local detail cannot hide a dated absence or a different Texas return',()=>{
 const old=productPage('tx','State labels')
 const missing=productPage('tx','State labels',{removed:'2026-12-26'})
 const later=productPage('tx2','New lanyards',{due:'2027-01-15'})
 const other=productPage('tx3','Other pencils',{buyer:'Texas agency 002',due:'2027-01-17'})
 const second={...project,id:'ES-Y',agency:other.rows[0][2],due:'2027-01-17T15:00'}
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[second],[project,second]]){
  for(const flags of [{initial:true,stale:true},{stale:true}]){
   const copy={...productPage('local','Local furniture',{fit:0}),...flags,checked:'2026-12-27T17:45:00Z'}
   for(const state of [[missing],[missing,other],[later],[missing,later,other],[old,later,other],[old]]){
    const expected=cards(state,tracker)
    for(const blocks of [[copy,...state],[...state,copy].toReversed(),[...state,copy]]){
     const records=cards(blocks,tracker)
     const local=records.filter(noticeSearch('Local furniture'))
     assert.equal(local.length,state.includes(old)?0:1)
     if(local.length){
      const [r]=local
      assert.deepEqual([r.phase,r.project,r.due,r.stale],['Verify date',undefined,due,true])
      assert.doesNotMatch(noticeCSV(local),/Passed|Tracked|pencils|lanyards|State labels/)
     }
     const rest=records.filter(r=>!local.includes(r)).sort((a,b)=>a.label.localeCompare(b.label))
     assert.deepEqual(rest,expected.toSorted((a,b)=>a.label.localeCompare(b.label)))
     assert.equal(rest.filter(r=>r.project).length,tracker.length)
    }
   }
   const restored={...productPage('local2','County bottles'),checked:old.checked}
   const cleared=cards([missing,restored],tracker)
   for(const blocks of [[copy,missing,restored],[missing,restored,copy]]){
    assert.deepEqual(cards(blocks,tracker),cleared)
   }
   const midnight=new Date('2027-01-10T06:00:00Z')
   const elapsed=prepare({blocks:[missing,copy,later],tracker},midnight)
   assert.equal(elapsed.find(r=>r.label==='Local furniture').phase,'Expired')
   assert.equal(elapsed.find(r=>r.label==='New lanyards').due,'2027-01-15')
   // A seed is not a fresh screen. No timing, day or hold inference
   // on an unrelated route or when only that seed remains.
   const seed={...old,initial:true,stale:true}
   assert.equal(cards([seed,copy],[]).filter(noticeSearch('Local furniture')).length,1)
   for(const patch of [{buyer:'Texas agency 002'},{id:'TEST124'},{href:href.toLowerCase()}]){
    const alternate=productPage('tx','Other labels',{removed:'2026-12-26',...patch})
    assert.deepEqual(cards([alternate,copy],[]).filter(noticeSearch('Local furniture')),cards([copy],[]))
   }
  }
 }
})

test('a fresh county copy on an earlier day cannot bury an ESBD reissue or inherit its decision',()=>{
 const local={...productPage('local','County bottles'),checked:'2026-12-27T17:45:00Z'}
 const stale={...productPage('old','Old furniture',{stale:true}),checked:'2026-12-27T17:48:00Z'}
 const missing=productPage('tx','Missing labels',{removed:'2026-12-26'})
 const later=productPage('tx2','Reissued lanyards',{due:'2027-01-15'})
 const next={...project,id:'ES-Y',choice:'pass',due:'2027-01-15T15:00'}
 const sort=rows=>rows.toSorted((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[next],[project,next],[next,project]]){
  for(const state of [[missing,later],[later],[missing]]){
   const expected=sort(cards(state,tracker))
   const all=[...state,local,stale]
   for(const input of [all,all.toReversed(),[local,...state]]){
    const rows=cards(input,tracker)
    const [copy]=rows.filter(noticeSearch(href+' bottles'))
    assert.ok(copy)
    assert.deepEqual([copy.project,copy.phase,copy.due,copy.stale],[undefined,'Verify date',due,false])
    assert.deepEqual(sort(rows.filter(r=>r!==copy)),expected)
    assert.doesNotMatch(noticeCSV([copy]),/lanyards|labels|furniture|Passed|Tracked/)
    assert.equal(rows.filter(r=>r.project).length,tracker.length)
   }
  }
  const rows=prepare({blocks:[later,local,missing],tracker},new Date('2027-01-10T06:00:00Z'))
  assert.equal(rows.find(r=>r.label==='County bottles').phase,'Expired')
  assert.equal(rows.find(r=>r.label==='Reissued lanyards').due,'2027-01-15')
 }
 const returned=productPage('tx3','Restored labels')
 assert.deepEqual(cards([missing,returned,local],[]),cards([returned,local],[]))
 for(const flags of [{initial:true},{stale:true}])
  assert.equal(cards([{...later,...flags},local],[]).find(r=>r.label==='County bottles').phase,'Open')
})

test('a newer local screen cannot flip a current SmartBuy fit on the exact reissued day',()=>{
 const day='2027-01-15'
 const old=productPage('tx','Missing labels',{removed:'2026-12-26'})
 const local=productPage('local','County bottles')
 const next={...project,id:'ES-Y',choice:'pass',due:day+'T15:00'}
 const sorted=rows=>rows.toSorted((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
 for(const fit of [0,1]){
  const current=productPage('tx2',fit?'Printed lanyards':'Roof repair',{due:day,fit})
  const twin={...productPage('local2',fit?'Building repairs':'Printed decals',{due:day,fit:1-fit}),
   checked:'2026-12-27T17:48:00Z'}
  const duplicate=productPage('tx3','Roof installation',{due:day,fit:0})
  for(const tracker of [[],[project],[next],[project,next],[next,project],[{...next,choice:'produce'}]]){
   for(const base of [[current],[old,current,local],[old,current,duplicate,local]]){
    const expected=sorted(cards(base,tracker))
    for(const blocks of [[twin,...base],[...base,twin].toReversed(),[...base,twin]]){
     const rows=sorted(cards(blocks,tracker))
     assert.deepEqual(rows,expected)
     assert.equal(noticeCSV(rows),noticeCSV(expected))
     assert.equal(rows.filter(noticeSearch(twin.rows[0][1])).length,0)
     assert.equal(rows.filter(r=>r.project).length,tracker.length)
     if(!tracker.length)assert.equal(rows.filter(r=>r.due===day&&supplyLead(r)).length,fit)
    }
   }
  }
  // Authority requires the current literal detail, buyer, code and day.
  for(const patch of [{stale:true},{initial:true},{removed:'2026-12-27'},
    {id:'TEST124'},{buyer:'Texas agency 002'},{href:href+'-2'},{due:'2027-01-16'}]){
   const screen={...productPage('tx2','Another title',{due:day,fit,...patch}),initial:patch.initial}
   const rows=cards([screen,twin],[])
   assert.equal(rows.filter(noticeSearch(twin.rows[0][1])).length,1)
  }
  const same={...twin,rows:structuredClone(current.rows),name:'Equivalent mirror'}
  assert.equal(cards([same,current],[])[0].source,same.name)
 }
})

test('secondary product keywords cannot change Supply leads when both live screens are outside the filter',()=>{
 for(const [stateTitle,localTitle] of [['Roof repair','Printed decals'],['Promotional bottles','Roof repair']]){
  const current=productPage('tx',stateTitle,{fit:0})
  const twin={...productPage('local',localTitle,{fit:0}),checked:'2026-12-27T17:48:00Z'}
  const same={...productPage('local2',stateTitle,{fit:0}),checked:'2026-12-27T17:30:00Z'}
  for(const tracker of [[],[project],[{...project,choice:'pass'}]]){
   for(const input of [[current],[same,current]]){
    const expected=cards(input,tracker)
    for(const blocks of [[...input,twin],[twin,...input.toReversed()]]){
     const rows=cards(blocks,tracker)
     assert.deepEqual(rows.filter(supplyLead),expected.filter(supplyLead))
     assert.equal(noticeCSV(rows),noticeCSV(expected))
    }
   }
  }
 }
})

test('an earlier local clock cannot retire a current same-day SmartBuy product after the second clock leaves',()=>{
 const day='2026-12-27'
 const prior='2026-12-26'
 const title='Printed lanyards'
 const current=productPage('tx',title,{due:day,clock:'09:00'})
 const peer=productPage('tx2',title,{due:day,clock:'13:00'})
 const gone=productPage('tx2',title,{due:day,clock:'13:00',removed:day})
 const old=productPage('tx3','Old bags',{due:prior,removed:prior})
 const local={...productPage('local',title,{due:day,clock:'11:00 AM'}),
  name:'County mirror',checked:'2026-12-27T17:48:00Z'}
 const past={...project,due:prior+'T10:00',choice:'pass'}
 const active={...project,due:day+'T13:00'}
 const sort=rows=>rows.toSorted((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
 for(const tracker of [[],[past],[{...past,stage:'Canceled',choice:null}],[active],[{...active,choice:'pass'}]]){
  for(const others of [[peer],[gone],[],[old,gone],[old,peer],[old]]){
   for(const at of [now,new Date('2026-12-27T18:00:00Z'),new Date('2026-12-28T05:59:59Z')]){
    const view=blocks=>sort(prepare({blocks,tracker},at))
    const expected=view([current,...others])
    for(const blocks of [[current,...others,local],[local,...others.toReversed(),current]]){
     const actual=view(blocks)
     assert.deepEqual(actual,expected)
     assert.equal(noticeCSV(actual),noticeCSV(expected))
    }
   }
  }
 }
 const closing=new Date('2026-12-27T17:00:00Z')
 const view=(blocks,at=closing)=>prepare({blocks,tracker:[]},at)
 assert.equal(view([current,local],new Date(+closing-1))[0].source,local.name)
 assert.equal(view([current,local])[0].phase,'Due today')
 assert.equal(view([current,local],new Date('2026-12-28T06:00:00Z'))[0].phase,'Expired')
 for(const issuer of [null,{...current,stale:true},{...current,initial:true},gone]){
  assert.equal(view([local,...issuer?[issuer]:[]])[0].phase,'Expired')
 }
})

test('a second county clock on a differently spelled SmartBuy link cannot take the reviewed decision',()=>{
 const day='2026-12-27',title='Printed lanyards'
 const live=productPage('tx',title,{due:day,clock:'09:00'})
 const left=productPage('tx',title,{due:day,removed:day})
 const moved=productPage('tx2','New agency',{due:day,buyer:'Texas agency 002'})
 const local=productPage('county1',title,{due:day,clock:'11:00 AM'})
 const sort=rows=>rows.toSorted((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
 for(const url of [href.toLowerCase(),href+'-B',href+'?view=1']){
  const other={...productPage('county2','County pencils',{due:day,href:url,clock:'01:00 PM'}),
   checked:'2026-12-27T17:48:00Z',name:'Second county'}
  for(const patch of [{},{choice:'pass'},{stage:'Canceled',choice:null}]){
   const tracker=[{...project,due:day+'T14:00',...patch}]
   for(const prior of [[live],[live,moved],[left,moved],[moved],[]]){
    const base=[...prior,local]
    for(const at of [now,new Date('2026-12-27T19:00:00Z'),new Date('2026-12-28T06:00:00Z')]){
     const view=blocks=>sort(prepare({blocks,tracker},at))
     const expected=view(base)
     for(const blocks of [[...base,other],[other,...base.toReversed()]]){
      const actual=view(blocks),separate=actual.find(r=>r.source===other.name)
      assert.equal(separate?.status,'Import match')
      assert.equal(separate.project,undefined)
      assert.equal(separate.phase,at===now?'Verify date':'Expired')
      assert.equal(separate.url,url.includes('?')?'':url)
      assert.deepEqual(actual.filter(r=>r!==separate),expected)
      assert.equal(noticeCSV(actual.filter(r=>r!==separate)),noticeCSV(expected))
     }
    }
   }
  }
 }
 // Another explicitly reviewed link, or a current issuer observation
 // of that exact route and day, can still corroborate the decision.
 const alt=href+'-B'
 const mirror={...productPage('county2',title,{href:alt}),name:'Second county',checked:'2026-12-27T17:48:00Z'}
 for(const rows of [cards([mirror],[{...project,links:[{url:alt}]}]),
    cards([mirror,productPage('tx',title,{href:alt})])]){
  assert.equal(rows.length,1)
  assert.equal(tracked(rows).source,mirror.name)
 }
})
