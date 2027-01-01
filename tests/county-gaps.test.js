import test from 'node:test'
import assert from 'node:assert/strict'
import {countyGaps} from '../scripts/county-gaps.mjs'
const at='2026-12-20T19:38:00.000Z'
const ad=['EX-1','Plastic Bags','Greenville County','2026-12-31','https://scbo.sc.gov/printad?a=111',0,'','2026-12-11','']
const block={key:'sc11',state:'SC',initial:false,stale:false,omitted:0,checked:at,rows:[ad]}
const change=(i,v)=>ad.map((x,j)=>i===j?v:x)
const run=(...blocks)=>countyGaps({blocks},at)
test('one lead per exact office, no extra credit for repeated ads or configured counties',()=>{
 const b=run(block,{...block,key:'sc'},{...block,key:'gc0'})
 assert.equal(b.candidates.length,1)
 assert.deepEqual(b.candidates[0],{fips:'45045',agency:ad[2],fit:1,notices:[{url:ad[4],due:ad[3],fit:true}]})
 assert.equal(b.reviewRequired,true)
 assert.ok(!JSON.stringify(b).includes(ad[1]))
 for(const row of [change(2,'Greenville County School District'),change(2,'York County'),change(2,'Lexington County'),
  change(2,'County of Greenville'),change(3,'2026-12-20'),change(3,'2027-02-29'),change(6,'2026-12-19'),
  change(1,'Cancelled Plastic Bags'),change(7,'2026-12-21'),change(4,ad[4]+'&extra=1'),[...ad,'NC']])
  assert.equal(run({...block,rows:[row]}).candidates.length,0)
 assert.equal(run({...block,key:'gc7'}).candidates.length,0)
})
test('hold conflicting dates and buyer changes in both orders, reject stale and partial samples',()=>{
 for(const row of [change(3,'2026-12-17'),change(2,'Other'),change(1,'Updated Bags')]){
  for(const rows of [[ad,row,ad],[row,ad]]){
   const result=run({...block,rows})
   assert.deepEqual(result.conflicts,['111'])
   assert.deepEqual(result.candidates,[])
  }
 }
 for(const patch of [{initial:true},{stale:true},{omitted:1},{state:'NC'},{checked:'2026-12-21T00:00:00.000Z'},
  {checked:'2026-12-20T07:00:00.000Z'},{key:'sc',checked:'2026-12-20T16:30:00.000Z'}])
  assert.equal(run({...block,...patch}).excluded.length,1)
 assert.throws(()=>run(block,block))
 assert.throws(()=>countyGaps({blocks:[]},'now'))
})

test('a retained ad cannot corroborate a reassigned SCBO number or revive a notice across a history gap',()=>{
 for(const gone of [change(6,'2026-12-19'),change(6,'2026-12-19').map((v,i)=>i===2?'Other':v)]){
  for(const rows of [[ad,gone],[gone,ad]]){
   assert.deepEqual(run({...block,rows}).conflicts,['111'])
   assert.deepEqual(run({...block,rows}).candidates,[])
  }
 }
 assert.deepEqual(run({...block,historyGap:1}).excluded,['sc11'])
})

test('compare only consecutive scheduled observations on the same SCBO page, once per exact notice',async()=>{
 const {countyWindow}=await import('../scripts/county-gaps.mjs')
 const {slots,dueAt}=await import('../src/network.js')
 const stamp=h=>new Date(Date.parse('2026-12-20T16:47:54.000Z')+h*3600000).toISOString()
 function sample(h){
  const blocks=['sc',...slots.filter(b=>b.format==='scmore').map(b=>b.key)].map(key=>{
   let n=h
   const board=slots.find(b=>b.key===key)
   if(key!=='sc')while(!dueAt(board,Math.floor(Date.parse(stamp(n))/3600000)))n--
   return {...block,key,name:'South Carolina',checked:stamp(n),rows:key==='sc'||key==='sc3'?[ad]:[]}
  })
  return {blocks}
 }
 const run=(h,prior,d=sample(h))=>countyWindow(d,stamp(h),prior)
 const first=run(0)
 assert.deepEqual(first.paired,[])
 assert.equal(first.issuerVerified,false)
 assert.doesNotMatch(JSON.stringify(first),/Plastic|Bags|EX-1|Greenville|https:/)
 assert.deepEqual(run(0,first.window).paired,[])
 assert.deepEqual(run(1,first.window).paired,[{fips:'45045',ad:'111',fit:true}])
 const refreshed=run(8,run(7).window)
 assert.deepEqual(refreshed.paired,[{fips:'45045',ad:'111',fit:true}])
 assert.deepEqual(refreshed.refreshed,['sc','sc13','sc3'])
 assert.deepEqual(run(8,first.window).paired,[])
 const changed=sample(8)
 for(const b of changed.blocks)if(b.rows.length)b.rows=[change(1,'Plastic Bags revised')]
 assert.deepEqual(run(8,run(7).window,changed).paired,[])
 const timed=sample(8)
 for(const b of timed.blocks)if(b.rows.length)b.rows=[change(8,'2:00 PM')]
 assert.deepEqual(run(8,run(7).window,timed).paired,[])
 for(const b of timed.blocks)if(b.rows.length)b.rows=[change(8,'2:99 PM')]
 assert.throws(()=>run(8,run(7).window,timed))
 const moved=sample(8)
 moved.blocks.find(b=>b.key==='sc').rows=[]
 moved.blocks.find(b=>b.key==='sc3').rows=[]
 moved.blocks.find(b=>b.key==='sc13').rows=[ad]
 assert.deepEqual(run(8,run(7).window,moved).paired,[])
 for(const mutate of [d=>d.blocks.pop(),d=>d.blocks[0].omitted=1,d=>d.blocks[0].historyGap=1,
  d=>d.blocks[0].rows.push(change(2,'Other')),d=>d.blocks[0].checked=stamp(0),
  d=>d.blocks[0].checked=stamp(1).replace('47:54','44:54'),d=>d.blocks[1].rows=[],
  d=>d.blocks[1].checked=stamp(0).replace('47:54','47:55'),d=>d.blocks[0].rows.push(['bad'])]){
  const d=sample(1)
  mutate(d)
  assert.throws(()=>run(1,first.window,d))
 }
 assert.throws(()=>run(1,{...first.window,sha256:'a'.repeat(64)}))
 assert.throws(()=>run(-1,first.window))
})

test('adjacent SCBO lead movements separate reassignment, overlap and re-entry from independent confirmation',async()=>{
 const {countyWindow}=await import('../scripts/county-gaps.mjs')
 const {slots,dueAt}=await import('../src/network.js')
 const stamp=h=>new Date(Date.parse('2026-12-20T16:47:54.000Z')+h*3600000).toISOString()
 function capture(h,list,prior){
  const blocks=['sc',...slots.filter(b=>b.format==='scmore').map(b=>b.key)].map(key=>{
   let n=h
   const board=slots.find(b=>b.key===key)
   if(key!=='sc')while(!dueAt(board,Math.floor(Date.parse(stamp(n))/3600000)))n--
   return {...block,key,name:'South Carolina',checked:stamp(n),rows:list[key]||[]}
  })
  return countyWindow({blocks:blocks.reverse()},stamp(h),prior)
 }
 const first=capture(7,{sc:[ad],sc3:[ad]})
 assert.equal(first.candidateChanges,null)
 for(const [rows,reason,matched] of [
  [{sc13:[ad]},'moved',false],
  [{sc13:[change(2,'Richland County')]},'buyer',false],
  [{sc:[change(3,'2027-01-11')]},'edited',false],
  [{sc:[ad],sc13:[ad]},'membership',true],
  [{},'left',false]
 ]){
  const next=capture(8,rows,first.window)
  assert.equal(next.candidateChanges.length,1)
  const [event]=next.candidateChanges
  assert.equal(event.reason,reason)
  assert.deepEqual(event.before,['sc','sc3'])
  assert.equal(event.to,reason==='buyer'?'45079':reason==='left'?null:'45045')
  assert.equal(next.paired.length,Number(matched))
  assert.equal(next.issuerVerified,false)
  assert.doesNotMatch(JSON.stringify(next),/Greenville|Richland|Plastic|https:/)
 }
 assert.throws(()=>capture(8,{sc:[ad],sc3:[change(5,1)]},first.window))
 const empty=capture(8,{},first.window)
 const back=capture(9,{sc:[ad]},empty.window)
 assert.equal(back.candidateChanges[0].reason,'entered')
 assert.deepEqual(back.paired,[])
 assert.equal(capture(10,{sc:[ad]},back.window).paired.length,1)
 const gap=capture(10,{sc:[ad]},empty.window)
 assert.equal(gap.candidateChanges,null)
 assert.deepEqual(gap.paired,[])
})

test('Eastern due-day rollover separates still listed SCBO ads from departures and never implies withdrawal',async()=>{
 const {countyWindow}=await import('../scripts/county-gaps.mjs')
 const {slots,dueAt}=await import('../src/network.js')
 const due=change(3,'2026-12-21')
 const stamp=h=>new Date(Date.parse('2026-12-21T04:47:54.000Z')+h*3600000).toISOString()
 function sample(h,rows=[due],overlap=true){
  return {blocks:['sc',...slots.filter(b=>b.format==='scmore').map(b=>b.key)].map(key=>{
   let n=h
   const board=slots.find(b=>b.key===key)
   if(key!=='sc')while(!dueAt(board,Math.floor(Date.parse(stamp(n))/3600000)))n--
   return {...block,key,name:'South Carolina',checked:stamp(n),rows:key==='sc'?rows:overlap&&key==='sc3'?[due]:[]}
  })}
 }
 const first=countyWindow(sample(0),stamp(0))
 const expected=[{ad:'111',fips:'45045',keys:['sc','sc3']}]
 const midnight=countyWindow(sample(0),'2026-12-21T05:00:00.000Z',first.window)
 assert.equal(midnight.candidateChanges,null)
 assert.deepEqual(midnight.dueDay,expected)
 assert.deepEqual(midnight.refreshed,[])
 for(const rows of [[due],[]]){
  const next=countyWindow(sample(1,rows),stamp(1),first.window)
  assert.deepEqual(next.dueDay,rows.length?expected:[{...expected[0],keys:['sc3']}])
  assert.deepEqual(next.candidateChanges.map(x=>x.reason),['due day'])
  assert.deepEqual(next.paired,[])
  assert.equal(next.issuerVerified,false)
  assert.doesNotMatch(JSON.stringify(next),/Greenville|Plastic|withdraw|https:/)
  assert.deepEqual(countyWindow(sample(1,rows),stamp(1),midnight.window).dueDay,[])
 }
 const single=countyWindow(sample(0,[due],false),stamp(0))
 for(const rows of [[],[due.with(6,'2026-12-21')],[due.with(1,'Changed')]]){
  const next=countyWindow(sample(1,rows,false),stamp(1),single.window)
  assert.deepEqual(next.dueDay,[])
  assert.equal(next.candidateChanges[0].reason,'left')
 }
 const extended=countyWindow(sample(1,[ad],false),stamp(1),single.window)
 assert.deepEqual(extended.dueDay,[])
 assert.equal(extended.candidateChanges[0].reason,'edited')
 assert.deepEqual(countyWindow(sample(2),stamp(2),first.window).dueDay,[])
})
