import test from 'node:test'
import assert from 'node:assert/strict'
import {slots} from '../src/network.js'
import {localReach} from '../scripts/local-reach.mjs'

const at='2027-01-02T05:30:00.000Z',checked='2027-01-01T21:47:54.012Z'
function sample(key='miamibeach'){
 const b=slots.find(b=>b.key===key)
 const health={host:new URL(b.url).hostname,condition:'current',stale:false,lastSuccess:checked,
  lastAttempt:checked,manualHold:false,retryAt:null,failures:0}
 const c={key,url:b.site||b.url,status:'updated',read:1,pages:1,refreshed:1,checked,health}
 const x={key,name:b.name,state:b.state,checked,initial:false,stale:false,omitted:0,
  rows:[['ABC-1','Sample uniforms','Town of Example','2027-01-05',new URL('/event/1',b.url).href,1,'','','']]}
 return [c,x]
}
function run(...pairs){
 return localReach(pairs.map(([c])=>c),{version:1,blocks:pairs.map(([,x])=>x)},at)
}
test('local buyer labels exclude official state pages, forecasts, the national and regional indexes and page monitors',()=>{
 const a=run(...['deadlineFL','syndication','gc16','iddop','moplan1','njdpp','page16031','miamibeach'].map(k=>sample(k)))
 assert.equal(Object.keys(a.states).length,50)
 assert.equal(Object.values(a.states).reduce((n,s)=>n+s.boards,0),1)
 assert.equal(a.states.FL.fitLabels,1)
 assert.equal(a.states.ID.buyerLabels,0)
 assert.doesNotMatch(JSON.stringify(a),/ABC-1|Town of Example|uniforms|https:/)
})
test('only independently paired, complete current rows count',()=>{
 for(const change of [
  (c,x)=>x.initial=true,(c,x)=>x.stale=true,(c,x)=>x.omitted=1,(c,x)=>x.historyGap='2026-12-01',
  (c,x)=>x.name='Different board',(c,x)=>x.state='ID',(c,x)=>x.checked=at,
  c=>c.read=3,c=>c.refreshed=0,c=>c.status='failed',c=>c.originVerified=false,c=>c.url+='?unknown',
  c=>c.health.host='example.org',c=>c.health.lastSuccess=at,c=>c.health.lastAttempt=at,
  c=>c.health.failures=1,c=>c.health.retryAt=at,c=>c.health.manualHold=true,
  (c,x)=>c.checked=x.checked=c.health.lastSuccess=c.health.lastAttempt='2026-12-31T04:00:00.000Z'
 ]){
  const pair=sample()
  change(...pair)
  assert.equal(run(pair).states.FL.boards,0,String(change))
 }
 const a=sample(),b=sample()
 assert.throws(()=>run(a,b))
 for(const [pos,value] of [[4,'https://external.invalid/'],[4,'https://test@events.miamibeachfl.gov/'],[5,2],[3,'2027-02-29'],[9,'ID']]){
  const p=sample()
  p[1].rows[0][pos]=value
  assert.throws(()=>run(p))
 }
})
test('collapse matching routes and normalized labels, isolate conflicts in either order and separate calendar boundaries',()=>{
 const [c,x]=sample()
 const row=x.rows[0]
 for(const [id,buyer,due,fit,gone] of [
  ['ABC-1','Town  of EXAMPLE','2027-01-05',1,''],
  ['ABC-2','Town of Example','2027-01-04',0,''],
  ['ABC-3','Town B','2027-01-04',1,''],['ABC-3','Town B','2027-01-01',1,''],
  ['ABC-4','Town C','2027-01-04',1,'2027-01-01'],['ABC-5','Town D','',1,''],
  ['ABC-6','Town E','2027-01-02',1,''],['ABC-7','Town F','2027-01-01',1,'']
 ])x.rows.push([id,row[1],buyer,due,row[4],fit,gone,'',''])
 c.read=x.rows.length-1
 const a=run([c,x]).states.FL
 assert.deepEqual([a.buyerLabels,a.fitLabels,a.fit,a.notices,a.conflicts,a.undated,a.dueToday],[1,1,1,2,1,1,1])
 x.rows.reverse()
 assert.deepEqual(run([c,x]).states.FL,a)
 const west=sample('sandpoint')
 west[1].rows[0][3]='2027-01-02'
 assert.equal(run(west).states.ID.notices,1)
})
function reconcile(change=()=>{}){
 const [c,x]=sample()
 const [id,label,buyer,due,href]=x.rows[0]
 const d={version:1,blocks:[x],tracker:[]}
 const j={key:'a'.repeat(24),feed:x.key,id,label,buyer,due,href,type:'screen'}
 const w={version:1,day:'2027-01-02',jobs:[j]}
 change({c,x,d,w,j})
 w.total??=w.jobs.length
 return localReach([c],d,at,w)
}
test('future local matches require unique, exact same-release screens with no state or index substitution',()=>{
 assert.equal(run(sample()).screening,undefined)
 const a=reconcile(({x,c})=>{
  x.rows.push([...x.rows[0]])
  x.rows[1][2]='Town  OF Example'
  c.read=2
 })
 assert.equal(a.states.FL.fit,1)
 assert.equal(a.screening.totals.screen,1)
 assert.deepEqual(a.screening.states.FL,a.screening.totals)
 assert.doesNotMatch(JSON.stringify(a),/a{24}|Town of Example|ABC-1|uniforms|https:/)
 for(const [kind,change] of [
  ['verifyDate',({j})=>j.type='verify date'],
  ['recheck',({j})=>Object.assign(j,{type:'recheck',project:'ES-999'})],
  ['otherTask',({j})=>j.type='missing'],
  ['multiple',({w,j})=>w.jobs.push({...j,key:'b'.repeat(24)})],
  ['sharedKey',({w,j})=>w.jobs.push({...j,feed:'deadlineFL'})],
  ['mismatch',({j})=>j.label='Different'],
  ['mismatch',({j})=>j.due='2027-01-04'],
  ['mismatch',({j})=>delete j.key],
  ['mismatch',({j})=>j.key='not-a-key'],
  ['unresolved',({j})=>j.buyer='Another city'],
  ['unresolved',({j})=>j.href+='/other'],
  ['unresolved',({j})=>j.feed='deadlineFL'],
  ['unresolved',({j})=>j.feed='njdpp']
 ]){
  const {totals}=reconcile(change).screening
  assert.equal(totals[kind],1,kind)
  assert.equal(Object.values(totals).reduce((a,b)=>a+b,0),1)
 }
})
test('project overlap without a job is not a receipt, and conflicted or stale local routes get no credit',()=>{
 for(const [kind,code,link] of [['sameLinkAndCode',true,true],['linkOnly',false,true],['codeOnly',true,false]]){
  const a=reconcile(({d,w,j})=>{
   w.jobs=[]
   d.tracker.push({code:code?j.id:'other',url:link?j.href:'other'})
  })
  assert.equal(a.screening.totals[kind],1)
  assert.equal(a.screening.totals.screen,0)
 }
 for(const change of [
  ({c})=>c.health.failures=1,({x})=>x.initial=true,
  ({x})=>x.rows[0][3]='2027-01-02',
  ({x,c})=>{x.rows.push([...x.rows[0]]);x.rows[1][3]='2027-01-04';c.read++}
 ])assert.deepEqual(reconcile(change).screening.states,{})
 for(const change of [({w})=>w.total=0,({w})=>w.day='2027-01-01',({w})=>w.version=2,({d})=>delete d.tracker])
  assert.throws(()=>reconcile(change))
})
test('conflicting clocks on one route never earn a local match, including a missing time',()=>{
 for(const time of ['','11:00 AM'])for(const reverse of [false,true]){
  const a=reconcile(({x,c})=>{
   x.rows.push([...x.rows[0]])
   x.rows[0][8]='10:00 AM'
   x.rows[1][8]=time
   if(reverse)x.rows.reverse()
   c.read++
  })
  assert.equal(a.states.FL.conflicts,1)
  assert.equal(a.states.FL.fit,0)
  assert.deepEqual(a.screening.states,{})
 }
})
test('decorated titles require the exact issuer, board, subject, code and date and stay separate from literal matches',()=>{
 for(const [feed,id,prefix] of [['okdot','27-TE-1111','Amendment'],['topekametro','TO-27-11','Updates']]){
  const board=slots.find(b=>b.key===feed)
  const audit=change=>{
   const [c,x]=sample(feed)
   const j={key:'f'.repeat(24),id,feed,type:'screen',buyer:board.name,label:'Safety Vests',due:'2027-01-05',href:board.site||board.url}
   const row=[j.id,prefix+' · '+j.label,j.buyer,j.due,j.href,1,'','','']
   change(row,j)
   x.rows=[row]
   return localReach([c],{version:1,blocks:[x],tracker:[]},at,{version:1,day:'2027-01-02',jobs:[j],total:1}).screening.totals
  }
  const ok=audit(()=>{})
  assert.equal(ok.flaggedScreen,1)
  assert.equal(ok.screen,0)
  for(const change of [(r,j)=>j.due='2027-01-04',(r,j)=>j.label+='s',(r,j)=>r[0]=j.id='XYZ',
    (r,j)=>r[2]=j.buyer='Different buyer',(r,j)=>r[4]=j.href+='/other',r=>r[1]='Updates · '+r[1],
    (r,j)=>j.project='ES-800',(r,j)=>j.type='recheck']){
   assert.equal(audit(change).mismatch,1)
  }
 }
})
