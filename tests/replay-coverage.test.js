import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine} from '../src/network.js'
import {feeds} from '../src/markets.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {replayCoverage} from '../scripts/replay-coverage.mjs'
const checked='2026-12-20T11:47:51.000Z'
const markets={sources:feeds.map(({key})=>({key,status:'updated',checked,read:3}))}
const board=slots.find(b=>b.key==='iwlexingtoncounty')
const [row]=combine([{...board,attempted:checked,checked,confirmedUrl:board.url}],Date.parse(checked))
const prev=jurisdictionReport([...markets.sources,row])
test('offline projection compares individual reporting areas, never grants current credit to new or moved seeds',()=>{
 const run=rows=>replayCoverage(rows,markets,prev)
 assert.deepEqual(run([row]).delta,[])
 for(const patch of [{referral:'changed'},{url:'https://example.org'},{pages:2}]){
  const result=run([{...row,...patch}])
  assert.deepEqual(result.moved,[row.key])
  assert.equal(result.replay.currentDirect,prev.totals.currentDirect-1)
 }
 const absent=run([])
 assert.ok(absent.missing.includes(row.key))
 assert.equal(absent.replay.currentDirect,prev.totals.currentDirect-1)
 assert.deepEqual(absent.delta.map(x=>x.state),['SC'])
 assert.equal(run([{...row,refreshed:0}]).replay.currentDirect,absent.replay.currentDirect)
 assert.deepEqual(run([{...row,key:'extra'}]).extra,['extra'])
})
test('partial geographies and duplicate source captures cannot pass replay',()=>{
 for(const [boards,core,geo] of [
  [[row,row],markets,prev],[[row],{sources:[]},prev],[[row],markets,{...prev,states:prev.states.slice(1)}],
  [[row],markets,{...prev,totals:{...prev.totals,currentDirect:3111}}],
  [[{...row,refreshed:2}],markets,prev]
 ])assert.throws(()=>replayCoverage(boards,core,geo))
})
test('exact state replay identifies a county feed swap hidden by unchanged aggregate totals',()=>{
 const d=jurisdictionReport([...markets.sources,row],'SC')
 const run=(...args)=>replayCoverage([row],markets,prev,...args)
 const dc=jurisdictionReport([...markets.sources,row],'DC')
 const audit=run(d,dc).detail
 assert.equal(audit.length,2)
 for(const x of audit)assert.deepEqual(x,{state:x.state,areas:x.areas,changed:[],portalChanged:false,qualityChanged:false,totalsChanged:false})
 const copy=structuredClone(d),list=copy.states[0].counties
 const [a,b]=list.filter(r=>r.feeds)
 const key=a.feeds[0].key
 a.feeds[0].key=b.feeds[0].key
 b.feeds[0].key=key
 const diff=run(copy)
 assert.deepEqual(diff.delta,[])
 assert.deepEqual(diff.detail[0].changed,[a.code,b.code])
 const quality=structuredClone(d)
 quality.quality.direct.stale++
 assert.equal(run(quality).detail[0].qualityChanged,true)
 const totals=structuredClone(d)
 totals.totals.direct++
 assert.equal(run(totals).detail[0].totalsChanged,true)
 const wrong=structuredClone(d)
 wrong.states[0].counties.pop()
 for(const args of [[d,d],[wrong],[prev],[{...d,vintage:2000}],[{...d,states:[{...d.states[0],areas:1}]}]])
  assert.throws(()=>run(...args))
 assert.throws(()=>replayCoverage([row],markets,{...prev,totals:{...prev.totals,statePortals:0}}))
})
