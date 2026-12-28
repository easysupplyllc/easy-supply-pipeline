import test from 'node:test'
import assert from 'node:assert/strict'
import {jurisdictionReport,countyFeeds} from '../src/jurisdictions.js'
import {cityRecord} from '../src/city-record.js'
import {combine,slots} from '../src/network.js'
import {feeds} from '../src/markets.js'
import {publicFeed} from '../src/market-store.js'
import {replayCoverage} from '../scripts/replay-coverage.mjs'

const checked='2026-12-27T01:47:54.123Z',at='2026-12-27T02:47:54.456Z'
const [wide]=combine([{...slots.find(b=>b.key==='nywide'),checked,attempted:checked,read:21}],Date.parse(at))
const goods=publicFeed(feeds.find(f=>f.key==='ny'),{current:{read:1000,checked:at},attempted:at},at)
const codes=['36005','36047','36061','36081','36085']
const ny=inputs=>jurisdictionReport(inputs,'NY').states[0]
const office=inputs=>ny(inputs).sharedAuthorities[0]
test('one city notice program maps five county areas without inflating direct or state counts',()=>{
 const sources=[wide,goods],r=jurisdictionReport(sources),n=ny(sources)
 assert.deepEqual(r.shared,{authorities:3,areas:7,current:5,partial:0,check:2})
 assert.deepEqual(r.totals,jurisdictionReport([]).totals)
 assert.equal(r.totals.currentDirect,0)
 assert.equal(r.totals.currentStatePortals,0)
 assert.deepEqual(n.counties.filter(c=>c.sharedAuthority).map(c=>c.code),codes)
 assert.ok(n.counties.filter(c=>c.sharedAuthority).every(c=>c.sharedAuthority==='nyc'&&c.status==='gap'&&!countyFeeds.has(c.code)))
 assert.equal(office(sources).evidence.dataset,goods.href)
 assert.deepEqual(office(sources).feeds.map(f=>[f.key,f.checked,f.read]),[['ny',at,1000],['nywide',checked,21]])
 assert.equal(jurisdictionReport(sources,'NJ').shared.areas,0)
 assert.deepEqual(cityRecord(sources,n.counties.slice(5)),[])
 assert.deepEqual(cityRecord(sources,n.counties.map(c=>c.code==='36061'?{...c,name:'New York'}:c)),[])
})
test('each sample needs its own exact origin, actual successful observation and bounded size',()=>{
 for(const [r,other] of [[wide,goods],[goods,wide]]){
  const changes=r===goods?[{href:goods.href+'?'},{kind:'Awards'},{attempted:checked},{read:949},{read:1001}]:
    [{refreshed:0},{url:goods.href+'?'},{pages:2},{read:501}]
  changes.push({status:'initial'},{status:'failed'},{read:0},{read:1.5},{name:'NY'},{health:null},
   {originVerified:false},{referral:'https://example.org/'},{checked:'invalid'})
  for(const change of [{condition:'restricted'},{stale:true},{host:'example.org'},{manualHold:true},
   {retryAt:at},{failures:1},{lastSuccess:null},{lastAttempt:null}])changes.push({health:{...r.health,...change}})
  for(const patch of changes){
   const bad={...r,...patch}
   assert.equal(office([bad,other]).status,'partial')
   assert.equal(office([bad]).status,'check')
  }
  assert.equal(office([r,r,other]).status,'partial')
  assert.equal(office([other]).status,'partial')
 }
 const recovered=office([goods,wide])
 assert.equal(recovered.status,'current')
 assert.equal(office([]).status,'check')
})
test('offline comparison reports lost or reassigned channels independent of unchanged direct counts',()=>{
 const sources=feeds.map(f=>f.key==='ny'?goods:{key:f.key,status:'offline'})
 const inputs=[wide,...sources],base=jurisdictionReport(inputs),detail=jurisdictionReport(inputs,'NY')
 const run=(boards,geo=base,d=detail)=>replayCoverage(boards,{sources},geo,d)
 assert.deepEqual(run([wide]).sharedChanged,[])
 const lost=run([])
 assert.deepEqual(lost.delta,[])
 assert.deepEqual(lost.sharedChanged,['NY'])
 assert.equal(lost.sharedTotalsChanged,true)
 assert.equal(lost.shared.partial,5)
 assert.deepEqual(run([{...wide,url:'https://example.org/'}]).moved,['nywide'])
 const tampered=structuredClone(base)
 tampered.states.find(s=>s.state==='NY').sharedAuthorities[0].feeds[0].checked=checked
 const match=structuredClone(detail)
 match.states[0].sharedAuthorities[0].feeds[0].checked=checked
 assert.deepEqual(run([wide],tampered,match).sharedChanged,['NY'])
 assert.equal(run([wide],tampered,match).sharedTotalsChanged,false)
 const wrong=structuredClone(detail)
 wrong.states[0].counties.find(c=>c.code==='36047').sharedAuthority='other'
 assert.deepEqual(run([wide],base,wrong).detail[0].changed,['36047'])
})
test('Philadelphia retains the city-county link through access holds without credit for old notices or the school district',()=>{
 const b=slots.find(x=>x.key==='phl')
 const sample=(overrides={})=>combine([{...b,checked,attempted:checked,read:25,...overrides}],Date.parse(at))[0]
 const pa=rows=>jurisdictionReport(rows,'PA')
 const record=rows=>pa(rows).states[0].sharedAuthorities[0]
 const healthy=sample(),failed=sample({failure:'HTTP 403',failures:3,retryAt:'2027-01-04T00:00:00.000Z'})
 const held=record([failed])
 assert.equal(held.feeds[0].condition,'restricted')
 assert.equal(held.feeds[0].read,undefined)
 assert.equal(held.status,'check')
 assert.deepEqual(held.areas,[{code:'42101'}])
 assert.deepEqual(pa([failed]).totals,pa([healthy]).totals)
 assert.equal(pa([healthy]).totals.currentDirect,0)
 assert.equal(pa([healthy]).totals.currentStatePortals,0)
 assert.equal(pa([healthy]).shared.current,1)
 assert.deepEqual(pa([healthy]).states[0].counties.filter(c=>c.sharedAuthority),
  [{name:'Philadelphia County',code:'42101',status:'gap',sharedAuthority:'philadelphia'}])
 for(const change of [{url:healthy.url+'#'},{name:'School district'},{refreshed:0},{read:26},
   {key:'pa'},{limited:false},{health:{...healthy.health,stale:true}}])
  assert.equal(record([{...healthy,...change}]).status,'check')
 assert.equal(record([healthy,failed]).status,'check')
 assert.equal(record([sample({attempted:null})]).status,'check')
 assert.equal(record([healthy]).status,'current')
})

test('a failed shared feed retains its own outage and next eligible slot without borrowing sibling freshness',()=>{
 const board=slots.find(b=>b.key==='nywide')
 const retryAt='2026-12-27T03:17:54.456Z'
 const [lost]=combine([{...board,checked,attempted:at,read:197,failure:'unavailable',failures:1,retryAt,
  diagnostic:{stage:'request',transport:'timeout',duration:'15s+',extra:'private'}}],Date.parse(at))
 const view=patch=>office([goods,{...lost,health:{...lost.health,...patch}}])
 const failed=view({})
 assert.equal(failed.status,'partial')
 assert.equal(failed.feeds[0].status,'current')
 const channel=failed.feeds[1]
 assert.equal(channel.condition,'transient')
 assert.deepEqual(channel.outage,{retainedAt:checked,lastAttempt:at,nextCheck:lost.health.nextCheck})
 assert.equal(channel.checked,undefined)
 assert.equal(channel.read,undefined)
 assert.doesNotMatch(JSON.stringify(channel),/private|197|timeout/)
 for(const patch of [{lastSuccess:retryAt},{lastAttempt:'bad'},{lastSuccess:at},
                     {lastSuccess:null},{lastAttempt:null},{failures:0}])
  assert.equal(view(patch).feeds[1].outage,undefined)
 for(const patch of [{manualHold:true},{manualHold:null},{nextCheck:at},{nextCheck:'bad'},
                     {retryAt:'bad'},{retryAt:'2027-01-01T00:00:00.000Z'}])
  assert.deepEqual(view(patch).feeds[1].outage,{retainedAt:checked,lastAttempt:at})
 for(const condition of ['capacity','rate_limit','http','unknown text'])
  assert.equal(view({condition}).feeds[1].condition,condition==='unknown text'?'check':condition)
 assert.equal(office([wide,goods]).feeds[1].outage,undefined)
 assert.equal(office([lost,lost,goods]).feeds[1].outage,undefined)
 assert.equal(office([goods,{...lost,url:'https://example.org/'}]).feeds[1].outage,undefined)
})
