import test from 'node:test'
import assert from 'node:assert/strict'
import {stateReach,stateDiscovery} from '../scripts/state-reach.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'

const at='2026-12-30T21:00:00.000Z'
const url='https://example.org/events/'
const bid=['RFQ 100','Paper Cups','Public Schools','2027-01-11',url,1,'','','']
const task={feed:'ia',id:bid[0],buyer:bid[2],due:bid[3],href:url,type:'screen'}
function sample(){
 const source={key:'ia',checked:at,read:1,status:'updated',health:{condition:'current'}}
 const report=jurisdictionReport([source])
 const block={key:'ia',state:'IA',name:'State',initial:false,stale:false,checked:at,omitted:0,rows:[bid.slice()]}
 return [report,{version:7,blocks:[block],tracker:[]},{version:7,day:'2026-12-30',total:1,jobs:[{...task}]},at]
}
test('reconcile issuer routes with tasks, without credit for stale pages, mirrors or removed listings',()=>{
 const args=sample(),[,d,w]=args
 const b=d.blocks[0]
 b.rows.push(bid.slice(),bid.with(3,'2026-12-29'),bid.with(6,'2026-12-30'),bid.with(2,'State').with(5,0))
 d.blocks.push({...b,key:'gc1',rows:[bid.with(0,'other')]})
 const audit=()=>stateReach(...args)
 assert.equal(Object.keys(audit().states).length,50)
 assert.equal(audit().distinctStateBuyerLabels,1)
 assert.equal(audit().states.IA.repeated,1)
 assert.deepEqual(audit().totals,{current:1,withRows:1,notices:2,fit:1,oneTask:1,multiple:0,tracked:0,codeOnly:0,unresolved:0})
 for(const patch of [{href:url+'other'},{buyer:'County'},{due:null},{id:'other'},{feed:'gc'}]){
  w.jobs=[{...task,...patch}]
  assert.equal(audit().totals.unresolved,1)
 }
 d.tracker.push({code:bid[0],url:url+'other'})
 assert.equal(audit().totals.codeOnly,1)
 d.tracker[0].url=url
 assert.equal(audit().totals.tracked,1)
 w.jobs=[task,task]
 w.total=2
 assert.equal(audit().totals.multiple,1)
 assert.equal(audit().totals.oneTask,0)
})
test('do not merge dates across feeds or promote code overlap or empty observations',()=>{
 const args=sample(),[,d,w]=args
 const source={checked:at,read:1,status:'updated',health:{condition:'current'}}
 args[0]=jurisdictionReport(['ia','jgDASIowa'].map(key=>({...source,key})))
 d.blocks.push({...d.blocks[0],key:'jgDASIowa',rows:[bid.with(3,'2027-01-12')]})
 w.jobs[0].due='2027-01-12'
 const audit=()=>stateReach(...args)
 assert.equal(audit().totals.unresolved,1)
 w.jobs[0].feed='jgDASIowa'
 assert.equal(audit().totals.oneTask,1)
 for(const b of d.blocks)b.rows=[bid.with(6,'2026-12-29')]
 assert.equal(audit().totals.withRows,0)
 assert.equal(audit().totals.current,1)
})
test('stop on version skew, stale blocks, incomplete samples, unverified dates or contradictory source health',()=>{
 for(const edit of [
  ([,d])=>d.version++,([,,w])=>w.total++,([,,w])=>w.day='2026-12-31',
  ([j])=>j.totals.currentStatePortals++,([j])=>j.states.find(s=>s.state==='IA').portal.feeds[0].conditions=['restricted'],
  ([,d])=>d.blocks.push(d.blocks[0]),([,d])=>d.blocks.pop(),([,d])=>d.blocks[0].rows[0][3]='2027-02-29',
  ...[{stale:true},{initial:true},{state:'IL'},{historyGap:'2026-12-29'},{omitted:1},{checked:'2026-12-30T20:00:00.000Z'}]
   .map(patch=>([,d])=>Object.assign(d.blocks[0],patch)),
  a=>a[3]='2026-12-31T01:00:00.000Z',a=>a[3]='2026-12-30T20:00:00.000Z'
 ]){
  const args=sample()
  edit(args)
  assert.throws(()=>stateReach(...args))
 }
})
test('local and national rows cannot stand in for a state page or create their own current portal',()=>{
 const args=sample(),[,d]=args
 for(const key of ['gc','ums','occmi','uky','iddop','syndication'])d.blocks.push({...d.blocks[0],key})
 const r=stateReach(...args)
 assert.equal(r.totals.current,1)
 assert.equal(r.totals.notices,1)
 assert.equal(r.states.ID.status,'check')
 assert.equal(r.states.ME.status,'gap')
 d.blocks.shift()
 assert.throws(()=>stateReach(...args))
})

test('only dated new screens count as screens, even when other tasks share the exact route',()=>{
 const args=sample(),[,d,w]=args
 const audit=()=>stateReach(...args).screening
 for(const [patch,kind] of [
  [{},'screen'],[{type:'verify date'},'verifyDate'],[{type:'recheck',project:'ES-123'},'recheck'],
  [{type:'missing'},'otherTask'],[{type:'recheck'},'otherTask'],[{project:'ES-123'},'otherTask']
 ]){
  w.jobs=[{...task,...patch}]
  const {states,totals}=audit()
  assert.deepEqual(Object.keys(states),['IA'])
  assert.deepEqual(states.IA,totals)
  assert.equal(totals[kind],1)
  assert.equal(Object.values(totals).reduce((a,b)=>a+b),1)
 }
 d.blocks[0].rows[0][3]=''
 w.jobs=[{...task,due:null}]
 assert.equal(audit().totals.otherTask,1)
 w.jobs[0].type='verify date'
 assert.equal(audit().totals.verifyDate,1)
})
test('repeated pages do not inflate screening and duplicate tracker codes do not settle an unmatched route',()=>{
 const args=sample(),[,d,w]=args
 const audit=()=>stateReach(...args).screening.totals
 d.blocks[0].rows.push(bid.slice())
 assert.equal(audit().screen,1)
 assert.equal(audit().conflictingDates,0)
 d.blocks[0].rows.push(bid.with(3,'2027-01-12'))
 assert.equal(audit().conflictingDates,1)
 w.jobs.push({...task,due:'2027-01-12'})
 w.total=2
 assert.equal(audit().multiple,1)
 assert.equal(audit().screen,0)
 w.jobs=[]
 w.total=0
 assert.equal(audit().noTask,1)
 d.tracker.push({id:'ES-001',code:bid[0],url:url+'a'},{id:'ES-002',code:bid[0],url:url+'b'})
 assert.equal(audit().codeOnly,1)
 assert.equal(audit().multipleProjects,1)
 d.tracker[0].url=url
 assert.equal(audit().sameLink,1)
 assert.equal(audit().screen,0)
 assert.equal(audit().multipleProjects,1)
 assert.doesNotMatch(JSON.stringify(audit()),/ES-00|example.org|Public Schools/)
})

test('directory discovery never reads tracker or assumes work coverage',()=>{
 const [j,d,w]=sample()
 const full=stateReach(j,d,w,at)
 Object.defineProperty(d,'tracker',{get(){throw Error('unexpected tracker access')}})
 const discovery=stateDiscovery(j,d,at)
 assert.equal(discovery.distinctStateBuyerLabels,full.distinctStateBuyerLabels)
 assert.equal(discovery.states.IA.oldest,at)
 assert.equal(discovery.states.IA.fit,full.states.IA.fit)
 assert.ok(!('screening' in discovery)&&!('oneTask' in discovery.states.IA))
 assert.deepEqual(discovery.totals,{current:1,withRows:1,notices:1,fit:1,repeated:0,undatedFit:0,conflictingFitDates:0})
 assert.throws(()=>stateReach(j,d,null,at))
 for(const patch of [{stale:true},{initial:true},{omitted:1},{state:'OH'}])
  assert.throws(()=>stateDiscovery(j,{version:d.version,blocks:[{...d.blocks[0],...patch}]},at))
 assert.throws(()=>stateDiscovery(j,d,'2026-12-31T01:00:00.000Z'))
})
test('public discovery counts one route per issuer, retaining ambiguity and removed-row exclusions',()=>{
 const [j,d]=sample()
 const b=d.blocks[0]
 b.rows.push(bid.slice(),bid.with(3,''),bid.with(2,'Other').with(3,''),bid.with(3,'2027-02-01').with(6,'2026-12-30'))
 const forward=stateDiscovery(j,d,at)
 assert.deepEqual(forward.totals,{current:1,withRows:1,notices:2,fit:2,repeated:2,undatedFit:2,conflictingFitDates:1})
 b.rows.reverse()
 assert.deepEqual(stateDiscovery(j,d,at),forward)
})

test('an off-filter state copy can dispute a fit date but cannot supply a screen',()=>{
 const [j,d,w]=sample()
 const rows=d.blocks[0].rows
 const peer=bid.with(5,0).with(3,'2027-01-12')
 rows.push(peer,peer.with(6,'2026-12-30').with(3,''),peer.with(2,'Other').with(3,''))
 w.jobs[0].due=peer[3]
 const audit=()=>stateReach(j,d,w,at).screening.totals
 for(let i=0;i<2;i++){
  rows.reverse()
  const {totals}=stateDiscovery(j,d,at)
  assert.equal(totals.fit,1)
  assert.equal(totals.undatedFit,0)
  assert.equal(totals.conflictingFitDates,1)
  assert.equal(audit().conflictingDates,1)
  assert.equal(audit().noTask,1)
  assert.equal(audit().screen,0)
 }
 peer[6]='2026-12-30'
 assert.equal(audit().conflictingDates,0)
 w.jobs[0].due=bid[3]
 assert.equal(audit().screen,1)
})

test('Texas and Iowa stay visible for their last local hour in both winter and summer',async()=>{
 const {inventory}=await import('../scripts/statewide.mjs')
 const pages=inventory().get('TX').pages
 assert.equal(pages.length,40)
 for(const [day,stamp] of [['2027-01-10','2027-01-11T05:00:00.000Z'],['2027-06-10','2027-06-11T04:00:00.000Z']]){
  const [j,d,w]=sample()
  const tx=j.states.find(x=>x.state==='TX').portal
  tx.status='current'
  Object.assign(tx.feeds[0],{status:'current',conditions:['current'],read:1,empty:false,checked:stamp})
  const de=j.states.find(x=>x.state==='DE').portal
  de.status='current'
  Object.assign(de.feeds[0],{status:'current',conditions:['current'],read:1,empty:false,checked:stamp})
  j.totals.currentStatePortals+=2
  j.states.find(x=>x.state==='IA').portal.feeds.find(x=>x.key==='ia').checked=stamp
  const b=d.blocks[0]
  b.checked=stamp
  b.rows=[bid.with(3,day)]
  d.blocks.push({...b,key:'de',state:'DE'})
  for(const [i,p] of pages.entries())d.blocks.push({...b,key:p.key,state:'TX',rows:i?[]:[bid.with(3,day)]})
  w.day=stamp.slice(0,10)
  w.jobs=[{...task,feed:'tx',due:day}]
  for(const minutes of [0,59,60]){
   const t=new Date(Date.parse(stamp)+minutes*60000).toISOString()
   const expected=minutes===60?0:1
   const publicView=stateDiscovery(j,d,t)
   assert.equal(publicView.states.DE.notices,0)
   assert.equal(publicView.states.IA.notices,expected)
   assert.equal(publicView.states.TX.fit,expected)
   assert.equal(stateReach(j,d,w,t).screening.totals.screen,expected)
  }
 }
})

test('same department label in different states counts twice, unnamed issuer routes count once per event',()=>{
 const [_,d,w]=sample()
 const report=jurisdictionReport(['ia','in'].map(key=>({key,checked:at,read:3,status:'updated',health:{condition:'current'}})))
 const ia=d.blocks[0]
 const fallback=bid.with(2,'State')
 ia.rows.push(bid.slice(),fallback,fallback.slice(),bid.with(2,'Iowa · verify issuer').with(5,0),
  bid.with(2,'Old Buyer').with(6,'2026-12-30'))
 d.blocks.push({...ia,key:'in',name:'Indiana',state:'IN',rows:[bid.with(0,'RFQ 200'),bid.with(0,'RFQ 201').with(5,0).with(2,'Library')]})
 for(let i=0;i<2;i++){
  const x=stateReach(report,d,w,at),y=stateDiscovery(report,d,at)
  assert.equal(x.distinctStateBuyerLabels,2)
  assert.deepEqual(x.buyerCoverage,{stateLabels:3,fitStateLabels:2,unattributed:2,unattributedFit:1})
  assert.deepEqual(y.buyerCoverage,x.buyerCoverage)
  assert.equal(x.states.IA.unattributedFit,1)
  assert.equal(x.states.IN.buyerLabels,2)
  assert.equal(x.states.IN.fitBuyerLabels,1)
  assert.equal(x.totals.oneTask,1)
  assert.equal(x.totals.withRows,2)
  assert.doesNotMatch(JSON.stringify(x),/Public Schools|Library|Old Buyer/)
  d.blocks.reverse()
  ia.rows.reverse()
 }
})

test('literal screen evidence rejects shared keys, disputed dates and changed titles without double-counting pages',()=>{
 const [j,d,w]=sample(),job=w.jobs[0],rows=d.blocks[0].rows
 const proof=kind=>{
  const a=stateReach(j,d,w,at)
  assert.equal(a.screening.totals.screen,1)
  assert.deepEqual(a.screens.states.IA,a.screens.totals)
  assert.equal(a.screens.totals[kind],1)
  assert.equal(Object.values(a.screens.totals).reduce((sum,n)=>sum+n,0),1)
  assert.doesNotMatch(JSON.stringify(a.screens),/a{24}|Paper Cups|Public Schools|RFQ 100/)
 }
 assert.equal(stateDiscovery(j,d,at).screens,undefined)
 rows.push(bid.slice())
 proof('missingKey')
 job.key='a'.repeat(24)
 proof('titleMismatch')
 job.label=bid[1]
 proof('exact')
 w.jobs.push({...job,feed:'gc'})
 w.total++
 proof('sharedKey')
 w.jobs[1].key='b'.repeat(24)
 proof('exact')
 for(const row of [bid.with(1,'Different goods'),bid.with(3,'2027-01-12')]){
  rows.push(row.with(5,0))
  proof('disputed')
  rows.reverse()
  proof('disputed')
  rows.shift()
 }
 job.type='verify date'
 assert.deepEqual(stateReach(j,d,w,at).screens.states,{})
})

test('future state supply counts one normalized label per state, without borrowing portal or screen credit',()=>{
 const [j,d,w]=sample()
 const x=d.blocks[0]
 x.rows.push(bid.slice(),bid.with(2,'  PUBLIC  Schools '),bid.with(0,'B').with(5,0),bid.with(2,' STATE '),
  bid.with(0,'C').with(2,'Office · Verify issuer').with(5,0),bid.with(0,'D').with(1,'Withdrawn'),
  bid.with(0,'E').with(7,'2027-01-02'),bid.with(0,'F').with(3,'2026-12-30'),bid.with(0,'G').with(3,''),
  bid.with(0,'H').with(6,'2026-12-30'),bid.with(0,'I').with(1,'Awarded'))
 const a=stateReach(j,d,w,at)
 assert.equal(a.totals.current,1)
 assert.deepEqual(a.future.totals,{states:1,fitStates:1,notices:4,fit:2,unattributed:2,conflicts:0,buyerLabels:1,fitBuyerLabels:1})
 assert.equal(a.future.states.ID.notices,0)
 x.rows.reverse()
 assert.deepEqual(stateDiscovery(j,d,at).future,a.future)
})
test('off-filter, elapsed, mismatched and undated copies disqualify a future route in either order',()=>{
 for(const other of [bid.with(5,0),bid.with(3,'2026-12-29'),bid.with(3,''),bid.with(1,'New name'),bid.with(7,'2026-12-29'),bid.with(8,'10:00 AM')]){
  const [j,d,w]=sample()
  d.blocks[0].rows.push(other,bid.slice())
  const result=stateReach(j,d,w,at)
  assert.equal(result.future.totals.conflicts,1)
  assert.equal(result.future.totals.states,0)
  assert.equal(result.totals.current,1)
  d.blocks[0].rows.reverse()
  assert.deepEqual(stateDiscovery(j,d,at).future,result.future)
 }
})
