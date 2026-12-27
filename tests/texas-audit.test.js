import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,detailedCoverage} from '../src/network.js'
import {texasFrame,compareTexas,partialTexas} from '../scripts/texas-audit.mjs'

async function buildFixture(shift){
 const blocks=[]
 const boards=slots.filter(b=>b.format==='tx').map(b=>{
  const checked=new Date(Date.UTC(2026,11,20,shift+b.slot%8,47,53)).toISOString()
  const ids=({tx:['a','b','c'],tx2:shift?['b','a']:['a','b'],tx3:shift?['b']:['a'],
   tx4:shift?['fresh']:['c'],tx5:shift?['a']:['old'],tx6:shift?[]:['mobile'],
   tx40:shift?['mobile','b']:[]})[b.key]||[]
  const listingKeys=ids.map(id=>[id,'Agency'])
  blocks.push({key:b.key,state:'TX',checked,stale:false,initial:false,omitted:0,
   rows:[...listingKeys.map(([id,buyer])=>[id,'',buyer,'','',0,'']),['removed','','Agency','','',0,'2026-12-19']]})
  return {...b,pageLinks:{confirmed:Number(new URL(b.url).searchParams.get('page')||1)},checked,attempted:checked,read:ids.length,items:[],listingKeys,listed:shift?12:10}
 })
 return [await detailedCoverage(boards,Date.UTC(2026,11,20,shift+8)),{blocks:blocks.reverse()}]
}
const captures=await Promise.all([0,8,16].map(buildFixture))
const fixture=(shift=0)=>structuredClone(captures[shift/8])
test('Texas compares consecutive complete samples by code and agency, including moving identities and empty tail',()=>{
 const a=texasFrame(...fixture()),b=texasFrame(...fixture(8))
 assert.deepEqual(compareTexas(a,b),{persistent:[2],changed:[3],newFull:[5],cleared:[4],appeared:1,absent:1,
  relocated:1,changedMembership:3,tailDelta:{listed:2,eligible:2}})
 assert.throws(()=>compareTexas(a,a),/consecutive/)
 assert.throws(()=>compareTexas(b,a),/consecutive/)
 assert.throws(()=>compareTexas(a,texasFrame(...fixture(16))),/consecutive/)
 b.ticks[0]-=8
 assert.throws(()=>compareTexas(a,b),/gap/)
})
test('Texas rejects incomplete, stale, duplicate, misaligned and contradictory samples',()=>{
 const [coverage,dir]=fixture()
 const tx=coverage[0],block=dir.blocks.find(b=>b.key==='tx')
 for(const patch of [{refreshed:39},{uniqueRows:999},{pages:41},{observations:tx.observations.slice(1)},
  {sampleWindow:{...tx.sampleWindow,overlap:[]}}]){
  assert.throws(()=>texasFrame([{...tx,...patch}],dir))
 }
 for(const patch of [{checked:'2026-12-19T00:00:00.000Z'},{stale:true},{omitted:1},{initial:true},
  {rows:block.rows.slice(1)},{rows:[block.rows[0],block.rows[0],block.rows[2]]}]){
  assert.throws(()=>texasFrame(coverage,{blocks:dir.blocks.map(b=>b===block?{...b,...patch}:b)}))
 }
 assert.throws(()=>texasFrame(coverage,{blocks:[...dir.blocks,block]}))
})
test('legacy pages cannot establish comparable Texas frames even with identical directory counts',()=>{
 const [coverage,dir]=fixture()
 const tx=coverage[0],a=texasFrame(coverage,dir),b=texasFrame(...fixture(8))
 assert.equal(tx.sampleWindow.current.confirmedPages,40)
 assert.throws(()=>compareTexas({...a,confirmedPages:undefined},b),/Incomplete/)
 for(const confirmed of [false,undefined,1]){
  tx.observations[0].confirmed=confirmed
  assert.throws(()=>texasFrame(coverage,dir),/Mismatched/)
 }
 tx.observations[0].confirmed=true
 tx.sampleWindow.current.confirmedPages--
 assert.throws(()=>texasFrame(coverage,dir),/Unconfirmed/)
})

test('partial Texas audit isolates unavailable and unbound pages, counts overlaps without drift credit',()=>{
 const [coverage,dir]=fixture(),tx=coverage[0],w=tx.sampleWindow
 const page=n=>tx.observations.find(o=>o.page===n)
 const block=k=>dir.blocks.find(o=>o.key===k)
 assert.equal(partialTexas(coverage,dir).uniqueRows,5)
 // tx5 alone had old. tx6 retains mobile after a layout failure.
 page(5).confirmed=false
 Object.assign(page(6),{measured:false,identified:false,confirmed:false})
 page(6).health.condition='layout'
 block('tx6').stale=true
 tx.refreshed--
 tx.status='failed'
 w.measured--
 w.unavailable=[6]
 w.current={confirmedPages:38,identifiedPages:39,uniqueRows:4}
 w.verified={pages:w.verified.pages.filter(n=>n!==5&&n!==6),unbound:[5],uniqueRows:3}
 w.settled={pages:38,downloaded:38,revalidated:0,eligible:7,unique:3,repeated:4}
 const expected={comparable:false,unwitnessed:tx.observations.map(o=>o.page).filter(n=>n!==6).sort((a,b)=>a-b),
  settledSample:w.settled,verified:w.verified.pages,unbound:[5],unavailable:[6],
  unmeasured:[],rows:7,uniqueRows:3,repeated:4,onlyUnbound:1}
 assert.deepEqual(partialTexas(coverage,dir),expected)
 assert.throws(()=>texasFrame(coverage,dir),/Incomplete/)
 tx.observations.reverse()
 assert.deepEqual(partialTexas(coverage,dir),expected)
 for(const [target,key,value] of [[w.verified,'uniqueRows',4],[w,'unavailable',[]],[page(6),'confirmed',true],
  [page(5),'page',6],[page(5),'confirmed',true],[block('tx5'),'omitted',1],[block('tx'),'initial',true],
  [block('tx2').rows[1],0,'a'],[block('tx2').rows[1],2,'Other agency'],[page(3).health,'stale',true]]){
  const before=target[key]
  target[key]=value
  assert.throws(()=>partialTexas(coverage,dir))
  target[key]=before
 }
 const wrong=block('tx5'),off=new Date(Date.parse(wrong.checked)+3600000).toISOString()
 wrong.checked=page(5).health.lastSuccess=page(5).health.lastAttempt=off
 assert.throws(()=>partialTexas(coverage,dir),/Invalid page/)
})

test('Texas holds exclude only the affected page from both audits, retaining directory history',async()=>{
 const [coverage,dir]=fixture(),tx=coverage[0]
 const page=tx.observations.find(o=>o.page===5)
 // Reject an older producer that still claims a held observation.
 page.health.manualHold=true
 assert.throws(()=>partialTexas(coverage,dir),/Unavailable/)
 assert.throws(()=>texasFrame(coverage,dir),/Mismatched/)
 const boards=slots.filter(b=>b.format==='tx').map(b=>{
  const block=dir.blocks.find(d=>d.key===b.key)
  const listingKeys=block.rows.filter(row=>!row[6]).map(row=>[row[0],row[2]])
  const number=tx.observations.find(o=>o.key===b.key).page
  return {...b,checked:block.checked,attempted:block.checked,listingKeys,read:listingKeys.length,
   listed:10,pageLinks:{confirmed:number,highest:41},items:[],manualHold:number===5,
   priorSample:{confirmed:number,listingKeys,read:listingKeys.length,listed:10,
    checked:new Date(Date.parse(block.checked)-8*3600000).toISOString()}}
 })
 const run=()=>detailedCoverage(boards,Date.UTC(2026,11,20,8))
 const held=await run(),window=held[0].sampleWindow
 assert.equal(held[0].read,5)
 assert.deepEqual(window.unavailable,[5])
 assert.equal(window.current.uniqueRows,4)
 assert.equal(window.navigation.inspected,39)
 assert.equal(window.drift.comparable,false)
 const observation=held[0].observations.find(o=>o.page===5)
 assert.deepEqual([observation.confirmed,observation.identified,observation.measured,observation.navigation],
  [false,false,false,false])
 const partial=partialTexas(held,dir)
 assert.deepEqual(partial.unavailable,[5])
 assert.equal(partial.verified.length,39)
 assert.equal(partial.uniqueRows,4)
 assert.throws(()=>texasFrame(held,dir),/Incomplete/)
 const board=boards.find(b=>b.key==='tx5')
 board.manualHold=false
 const restored=await run()
 assert.equal(restored[0].sampleWindow.drift.comparable,true)
 assert.equal(partialTexas(restored,dir).uniqueRows,5)
 assert.deepEqual(texasFrame(restored,dir),texasFrame(...fixture()))
})

test('a comparable worker drift claim must agree with independent directory rotations',()=>{
 const a=texasFrame(...fixture()),b=texasFrame(...fixture(8))
 const claim={comparable:true,entered:1,left:1,moved:1,changedMembership:3,movedRepeated:0,repeatedBoth:2,becameRepeated:0,becameSingle:1,
  recurringPages:[1,2],tailIn:2,tailOut:0,tailListedDelta:2}
 const run=report=>compareTexas(a,b,report)
 const boards=slots.filter(b=>b.format==='tx').map(bd=>{
  const i=Number(new URL(bd.url).searchParams.get('page')||1)-1
  const sample=f=>({checked:new Date(f.ticks[i]*3600000+47*60000+53000).toISOString(),
   listingKeys:f.rows[i],read:f.rows[i].length,listed:f.listed})
  return {...bd,...sample(b),items:[],attempted:sample(b).checked,pageLinks:{confirmed:i+1},
   priorSample:{...sample(a),confirmed:i+1}}
 })
 const [source]=combine(boards.reverse(),Date.UTC(2026,11,20,16),true)
 assert.deepEqual(source.sampleWindow.drift,claim)
 assert.deepEqual(run(source.sampleWindow.drift),run())
 for(const flag of [null,1,'true',undefined])
  assert.throws(()=>run({...claim,comparable:flag}),/Invalid Texas drift flag/)
 assert.deepEqual(run({comparable:false,gaps:[4]}),run())
 for(const field of Object.keys(claim).filter(k=>k!=='comparable')){
  for(const value of [undefined,field==='recurringPages'?[1,2,3]:claim[field]+1])
   assert.throws(()=>run({...claim,[field]:value}),new RegExp('disagreement: '+field))
 }
 // Two repeated identities shift to different pages, sharing only
 // page one. Tail exits do not imply departure from the whole sample.
 const c={...b,ticks:b.ticks.map(t=>t+8),rows:b.rows.map(r=>r.slice())}
 c.rows[1]=[]
 c.rows[2]=[]
 c.rows[4]=[]
 c.rows[5]=[['a','Agency'],['b','Agency'],['mobile','Agency']]
 c.rows[39]=[]
 const shifted={...claim,becameSingle:0,entered:0,left:0,changedMembership:2,recurringPages:[],tailIn:0,tailOut:2,tailListedDelta:0}
 assert.deepEqual(compareTexas(b,c,shifted),compareTexas(b,c))
 assert.throws(()=>compareTexas(b,c,{...shifted,recurringPages:[1]}),/recurringPages/)
 assert.throws(()=>compareTexas(a,c,shifted),/consecutive/)
})

test('partial evidence catches equal-total substitutions, tail conflicts and malformed absence dates',()=>{
 const [coverage,dir]=fixture(),w=coverage[0].sampleWindow
 const run=()=>partialTexas(coverage,dir)
 const row=(key,i=0)=>dir.blocks.find(b=>b.key===key).rows[i]
 // Exchange one repeated identity for a unique one across two pages.
 // All page sizes, distinct totals and even global frequencies survive.
 row('tx3')[0]='old'
 row('tx5')[0]='a'
 assert.throws(run,/overlap/)
 row('tx3')[0]='a'
 row('tx5')[0]='old'
 assert.equal(run().uniqueRows,5)
 for(const patch of [{eligible:1},{listed:0},{listed:2.5}]){
  const saved=w.tail
  w.tail={...saved,...patch}
  assert.throws(run,/tail/)
  w.tail=saved
 }
 const retained=row('tx40')
 for(const date of ['2026-02-29','2026-04-31','2026-13-01','2026-00-00']){
  retained[6]=date
  assert.throws(run,/retention/)
  assert.throws(()=>texasFrame(coverage,dir),/retention/)
 }
 retained[6]='2024-02-29'
 assert.equal(run().rows,9)
 assert.equal(texasFrame(coverage,dir).rows[39].length,0)
})

test('partial overlap counts unbound identities but excludes unavailable ones and their tail',()=>{
 const [coverage,dir]=fixture(8),tx=coverage[0],w=tx.sampleWindow
 const page=n=>tx.observations.find(o=>o.page===n)
 page(1).confirmed=false
 w.current.confirmedPages--
 w.verified.pages.shift()
 w.verified.unbound=[1]
 w.verified.uniqueRows=4
 w.settled={pages:39,downloaded:39,revalidated:0,eligible:7,unique:4,repeated:3}
 const run=()=>partialTexas(coverage,dir)
 assert.equal(run().onlyUnbound,1)
 // The tail contains mobile and b. The unavailable tail cannot
 // establish either a repeat of b or a listing-size measurement.
 Object.assign(page(40),{identified:false,confirmed:false,measured:false})
 page(40).health.manualHold=true
 w.unavailable=[40]
 w.measured--
 w.current.confirmedPages--
 w.current.identifiedPages--
 w.current.uniqueRows--
 w.verified.pages.pop()
 w.verified.uniqueRows--
 w.overlap.pop()
 assert.throws(run,/tail/)
 w.tail=null
 w.settled={pages:38,downloaded:38,revalidated:0,eligible:5,unique:3,repeated:2}
 assert.equal(run().repeated,2)
 w.overlap.shift()
 assert.throws(run,/overlap/)
})

test('Texas navigation beyond the sample needs current, distinct page witnesses in both audits',()=>{
 const [coverage,dir]=fixture(),tx=coverage[0]
 const page=n=>tx.observations.find(o=>o.page===n)
 const link=(n,linked)=>({page:n,linked,checked:page(n).health.lastSuccess})
 for(const n of [1,7,40])page(n).navigation=true
 const nav={inspected:3,withLinks:2,highestLinked:52,beyondSample:[link(1,41),link(40,52)]}
 tx.observations.reverse()
 for(const audit of [partialTexas,texasFrame]){
  const run=()=>audit(coverage,dir)
  tx.sampleWindow.navigation=nav
  run()
  for(const patch of [{inspected:2},{withLinks:1},{withLinks:4},{highestLinked:53},
   {beyondSample:[]},{beyondSample:[link(7,40),link(40,52)]},
   {beyondSample:[link(1,41),link(1,52)]},{beyondSample:[link(2,41),link(40,52)]},
   {beyondSample:[{...link(1,41),checked:'2026-12-01T12:47:00.000Z'},link(40,52)]}]){
   tx.sampleWindow.navigation={...nav,...patch}
   assert.throws(run,/navigation/)
  }
  tx.sampleWindow.navigation={inspected:3,withLinks:1,highestLinked:40,beyondSample:[]}
  run()
  tx.sampleWindow.navigation={inspected:3,withLinks:0,highestLinked:null,beyondSample:[]}
  run()
 }
})

import {jurisdictionReport} from '../src/jurisdictions.js'
const portal=rows=>jurisdictionReport(rows,'TX').states[0].portal
test('the state sample cannot claim a complete refresh from the group counter alone',()=>{
 const [coverage]=fixture()
 const [tx]=coverage
 const mutate=fn=>{const row=structuredClone(tx);fn(row,row.observations.find(o=>o.page===1));return row}
 const held=mutate((r,o)=>{o.health.manualHold=true})
 assert.equal(portal([held]).status,'check')
 for(const row of [
  mutate((r,o)=>{o.health.retryAt=o.health.nextCheck}),
  mutate((r,o)=>{o.health.failures=1}),
  mutate((r,o)=>{o.health.lastSuccess=tx.health.lastAttempt}),
  mutate((r,o)=>{o.health.stale=true}),
  mutate((r,o)=>{o.health.host='example.org'}),
  mutate((r,o)=>{o.retrieval='unknown'}),
  mutate((r,o)=>{o.identified=false}),
  mutate((r,o)=>{delete o.identitySha256}),
  mutate((r,o)=>{o.identitySha256="bad"}),
  mutate((r,o)=>{o.measured=false}),
  mutate((r,o)=>{o.confirmed=false}),
  mutate((r,o)=>{o.page=3}),
  mutate((r,o)=>{o.key='tx2'}),
  mutate((r,o)=>{o.read++}),
  mutate(r=>{r.observations.pop()}),
  mutate(r=>{r.sampleWindow.verified.pages[1]=1}),
  mutate(r=>{r.sampleWindow.verified.uniqueRows++}),
  mutate(r=>{r.sampleWindow.verified.unbound=[1]}),
  mutate(r=>{r.sampleWindow.unavailable=[2]}),
  mutate(r=>{r.sampleWindow.overlap.pop()}),
  mutate(r=>{r.url='https://example.org/'}),
  mutate(r=>{r.limited=false}),
  mutate(r=>{delete r.sampleWindow})
 ]){
  const report=portal([row])
  assert.equal(report.status,'check')
  assert.equal(report.feeds[0].sample,undefined)
 }
 for(const rows of [[held,tx],[tx,held],[tx,tx]])assert.equal(portal(rows).status,'check')
 assert.equal(portal([tx]).status,'current')
})
test('one scheduled Texas rotation counts downloads, revalidations and unique listings, never retained volume',()=>{
 const [coverage]=fixture()
 const [tx]=coverage
 const expected={pages:40,downloaded:40,revalidated:0,eligible:9,unique:5,repeated:4}
 const sample=()=>portal(coverage).feeds[0].sample
 assert.deepEqual(sample(),expected)
 tx.observations.reverse()
 const page=tx.observations.find(o=>o.page===1)
 page.retrieval='revalidated'
 assert.equal(sample(),undefined)
 Object.assign(tx.sampleWindow.settled,{downloaded:39,revalidated:1})
 assert.equal(sample(),undefined)
 page.registerSha256='a'.repeat(64)
 assert.deepEqual(sample(),{...expected,downloaded:39,revalidated:1})
 const h=page.health,checked=h.lastSuccess
 // An older successful page can still be inside the health grace period.
 // A different slot or a mixed rotation cannot establish a complete sample.
 for(const offset of [-8,-1,1,8]){
  h.lastAttempt=h.lastSuccess=new Date(Date.parse(checked)+offset*3600000).toISOString()
  assert.equal(portal(coverage).status,'check')
  assert.equal(sample(),undefined)
 }
 h.lastAttempt=h.lastSuccess=checked
 page.retrieval='downloaded'
 Object.assign(tx.sampleWindow.settled,{downloaded:40,revalidated:0})
 assert.deepEqual(sample(),expected)
 const next=fixture(8)[0]
 assert.equal(portal(next).status,'current')
 assert.equal(portal(next).feeds[0].sample.unique,5)
})
