import test from 'node:test'
import assert from 'node:assert/strict'
import {directoryProject} from '../src/directory.js'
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
