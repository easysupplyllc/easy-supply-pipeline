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
 for(const x of audit)assert.deepEqual(x,{state:x.state,areas:x.areas,changed:[],sharedChanged:false,scopeChanged:false,portalChanged:false,qualityChanged:false,totalsChanged:false})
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

test('national replay reports changed state evidence even when coverage totals and every status match',()=>{
 const inputs=[...markets.sources,row]
 const snapshot=()=>JSON.parse(JSON.stringify(jurisdictionReport(inputs)))
 const run=g=>replayCoverage([row],markets,g)
 const current=snapshot()
 assert.deepEqual(run(current).portalChanged,[])
 assert.deepEqual(run(current).qualityChanged,[])
 assert.equal(run(current).qualityTotalsChanged,false)
 const tx=current.states.find(s=>s.state==='TX')
 tx.portal.feeds[0].sample={pages:40,eligible:456,unique:321,repeated:135,downloaded:40,revalidated:0}
 current.states.find(s=>s.state==='VA').quality.restricted++
 current.quality.direct.restricted++
 const result=run(current)
 assert.deepEqual(result.delta,[])
 assert.deepEqual(result.portalChanged,['TX'])
 assert.deepEqual(result.qualityChanged,['VA'])
 assert.equal(result.qualityTotalsChanged,true)
 assert.doesNotMatch(JSON.stringify(result),/456|https?:/)
})

test('national replay finds changed and retired county guidance even without detail or volume changes',()=>{
 const observed=combine(['city294','city111','city13'].map(key=>({
  ...slots.find(b=>b.key===key),read:0,items:[],checked,attempted:checked
 })),Date.parse(checked))
 const run=xs=>replayCoverage(xs,markets,jurisdictionReport([...markets.sources,...xs]))
 assert.deepEqual(run(observed).scopeChanged,[])
 const [a,b,c]=observed
 const changed=run([{...a,officeScope:'old'},b,{...c,scopeSource:undefined,officeScope:undefined,limited:false}])
 const retired=run([{...a,scopeSource:'https://example.org/old',officeScope:'retired',limited:true},b,c])
 assert.deepEqual(retired.scopeChanged,[a.key])
 assert.deepEqual(retired.qualityChanged,[])
 assert.deepEqual(changed.scopeChanged.sort(),[a.key,c.key].sort())
 assert.deepEqual(changed.delta,[])
 assert.deepEqual(changed.qualityChanged,['VA'])
 assert.equal(changed.qualityTotalsChanged,true)
 assert.doesNotMatch(JSON.stringify(changed),/https?:|retired/)
})

test('changed state guidance is visible in replay without increasing portal counts',()=>{
 const before=structuredClone(prev)
 delete before.states.find(r=>r.state==='ND').portal.guidance
 before.states.find(r=>r.state==='SD').portal.guidance.system='unknown'
 const result=replayCoverage([row],markets,before)
 assert.deepEqual(result.portalChanged,['ND','SD'])
 assert.deepEqual(result.delta,[])
 assert.deepEqual(result.before,result.replay)
 assert.doesNotMatch(JSON.stringify(result),/https?:/)
})

test('shared authority totals and scope must agree separately in every state capture',()=>{
 const inputs=[...markets.sources,row]
 const all=prev.states.map(({state})=>jurisdictionReport(inputs,state))
 const run=(...details)=>replayCoverage([row],markets,prev,...details)
 const clean=run(...all.toReversed())
 assert.equal(clean.detail.reduce((n,d)=>n+d.areas,0),3144)
 assert.deepEqual(clean.detailCoverage,{reports:51,areas:3144,unexamined:[]})
 assert.equal(clean.scopeTextChanged,false)
 assert.ok(clean.detail.every(d=>!d.sharedChanged&&!d.scopeChanged))
 const local=state=>structuredClone(all.find(d=>d.states[0].state===state))
 const ny=local('NY'),pa=local('PA'),ky=local('KY'),dc=local('DC')
 ny.shared.current--
 ny.shared.check++
 pa.shared.current++
 pa.shared.check--
 delete ky.shared
 dc.scope='unverified'
 const result=run(ny,pa,ky,dc)
 assert.equal(result.sharedTotalsChanged,false)
 assert.deepEqual(result.sharedChanged,[])
 assert.deepEqual(result.detail.filter(x=>x.sharedChanged).map(x=>x.state),['NY','PA','KY'])
 assert.deepEqual(result.detail.filter(x=>x.scopeChanged).map(x=>x.state),['DC'])
 assert.equal(result.detailCoverage.unexamined.length,47)
 assert.ok(result.detailCoverage.unexamined.includes('TX'))
 assert.equal(result.detailCoverage.areas,62+67+120+1)
 assert.ok(result.detail.every(d=>!d.changed.length&&!d.totalsChanged))
 const national=replayCoverage([row],markets,{...prev,scope:'unverified'})
 assert.equal(national.scopeTextChanged,true)
 assert.equal(national.detailCoverage.reports,0)
 assert.equal(national.detailCoverage.unexamined.length,51)
 assert.doesNotMatch(JSON.stringify([national,result]),/https?:|unverified/)
})

import {detailSample,detailWindow} from '../scripts/detail-window.mjs'

test('bounded detail replay rotates unexamined states and rejects mismatches before advancing',()=>{
 const boards=combine(slots,Date.parse(checked))
 const inputs=[...markets.sources,...boards]
 const report=jurisdictionReport(inputs)
 const detail=st=>jurisdictionReport(inputs,st)
 const stamp=n=>new Date(Date.parse(checked)+n*3600000).toISOString()
 const run=(n,w,...ds)=>detailWindow(stamp(n),w,boards,markets,report,...ds)
 const priority=['TX','NH','MD','NY','TX']
 let w
 for(let i=0;i<8;i++){
  const selected=detailSample(w,priority)
  assert.equal(new Set(selected).size,12)
  for(const state of ['KY','PA','NY','TX','NH','MD'])assert.ok(selected.includes(state))
  const prior=structuredClone(w)
  const result=run(i,w,...selected.map(detail))
  assert.deepEqual(w,prior)
  assert.equal(result.detailCoverage.reports,12)
  assert.equal(result.detailCoverage.unexamined.length,39)
  w=result.window
  assert.equal(Object.keys(w.checked).length,Math.min(51,12+i*6))
 }
 assert.equal(Object.keys(w.checked).length,51)
 const next=detailSample(w,priority)
 assert.deepEqual(next.slice(6),['AZ','CA','CO','CT','DC','DE'])
 const exact=detail('NY')
 const snapshot=structuredClone(w)
 for(const edit of [d=>d.shared.areas++,d=>delete d.scope,d=>d.quality.direct.stale++,
  d=>d.states[0].counties[0].status='altered',d=>d.totals.direct++]){
  const bad=structuredClone(exact)
  edit(bad)
  assert.throws(()=>run(8,w,detail('PA'),bad),/Verify jurisdiction/)
 }
 assert.throws(()=>run(7,w,exact))
 assert.throws(()=>run(8,w))
 assert.throws(()=>run(8,w,exact,exact))
 assert.throws(()=>detailWindow(stamp(8),w,boards.slice(1),markets,report,exact))
 assert.throws(()=>detailSample(w,['unknown']))
 for(const bad of [{...w,vintage:2025},{...w,checked:{NY:stamp(9)}},{...w,checked:{XX:w.at}}])
  assert.throws(()=>detailSample(bad))
 assert.deepEqual(w,snapshot)
 const partial=run(8,w,exact)
 assert.equal(partial.window.checked.NY,stamp(8))
 assert.equal(partial.window.checked.PA,w.checked.PA)
 assert.equal(partial.detailCoverage.unexamined.length,50)
 assert.doesNotMatch(JSON.stringify(partial),/https:|Buyer|county/i)
})

test('national replay detects missing government evidence even without local detail or a count change',()=>{
 const boards=combine(slots,Date.parse(checked)),inputs=[...boards,...markets.sources]
 const report=jurisdictionReport(inputs),ma=jurisdictionReport(inputs,'MA')
 const before=structuredClone(report)
 delete before.states.find(r=>r.state==='MA').noCountyGovernment
 before.states.find(r=>r.state==='RI').noCountyGovernment.areas[0].code='25005'
 const result=replayCoverage(boards,markets,before)
 assert.deepEqual(result.structureChanged,['MA','RI'])
 assert.deepEqual(result.delta,[])
 assert.deepEqual(result.before,result.replay)
 assert.doesNotMatch(JSON.stringify(result),/https?:/)
 const detail=jurisdictionReport(inputs,'KY')
 assert.throws(()=>detailWindow(checked,undefined,boards,markets,before,detail),/Verify jurisdiction/)
 assert.deepEqual(replayCoverage(boards,markets,report,ma).structureChanged,[])
 delete ma.states[0].counties.find(x=>x.code==='25003').countyGovernment
 assert.deepEqual(replayCoverage(boards,markets,report,ma).detail[0].changed,['25003'])
 assert.throws(()=>detailWindow(checked,undefined,boards,markets,report,ma),/Verify jurisdiction/)
})

test('unverified planning council substitutions stop replay even when all nine areas remain gaps',()=>{
 const boards=combine(slots,Date.parse(checked)),inputs=[...boards,...markets.sources]
 const report=jurisdictionReport(inputs),ct=jurisdictionReport(inputs,'CT')
 assert.deepEqual(replayCoverage(boards,markets,report,ct).structureChanged,[])
 for(const copy of [report,ct]){
  const groups=copy.states.find(r=>r.state==='CT').planningCouncils.areas
  groups[0].council=groups[1].council
 }
 const audit=replayCoverage(boards,markets,report,ct)
 assert.deepEqual(audit.structureChanged,['CT'])
 assert.deepEqual(audit.before,audit.replay)
 assert.deepEqual(audit.detail[0].changed,[])
 assert.throws(()=>detailWindow(checked,undefined,boards,markets,report,ct),/Verify jurisdiction/)
})
