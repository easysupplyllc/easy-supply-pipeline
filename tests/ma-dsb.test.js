import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,refresh,combine,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {stateReach} from '../scripts/state-reach.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'

const board=key=>slots.find(b=>b.key===key)
const b=board('madsb'),at='2027-01-01T13:47:55.000Z',next='2027-01-01T21:47:55.000Z'
const page=(...rows)=>'<html><title>DSB Projects | Mass.gov</title><link rel="canonical" href="'+b.url+'" />'+
 'Designer Selection Board (DSB) Public Notice listings: <table class="ma__table"><thead><tr><th scope="col">PROJECT LISTING</th>'+
 '<th scope="col">Due Date</th></tr></thead><tbody>'+rows.join('')+
 '<tr><td><h3 id="dsb-equity-statement"><span><strong>DSB EQUITY STATEMENT</strong></span></h3><p>Guidance</p>'+
 '</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table></html>'
function row(id='26-20',date='1/04/2027',time='2:00 PM'){
 return '<tr><td><a href="/doc/dsb-list-'+id+'-uniforms-printing-center/download">DSB List #'+id+
 ' - Uniforms &amp; Printing Center</a></td><td><strong>'+date+'</strong><br><strong>'+time+'</strong></td></tr>'
}
async function run(html,prev,t=at){
 let block
 const r=await refresh(b,prev,t,async(url,options)=>{
  assert.equal(url,b.url)
  assert.equal(options.redirect,'manual')
  assert.equal(options.method||'GET','GET')
  assert.deepEqual(options.headers,{})
  return new Response(html,{headers:{etag:'"test"'}})
 },rows=>block={key:b.key,state:b.state,name:b.name,initial:false,stale:false,...register(rows,null,t)})
 return {r,block,sources:combine([{...b,...r}],Date.parse(t))}
}
const ma=s=>jurisdictionReport(s,'MA').states[0].portal
test('DSB shares the original request budget and cannot hide an unavailable COMMBUYS board',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(let i=0;i<64;i++){
  assert.equal(dueAt(b,i),i%8===5)
  assert.equal(dueAt(board('uscottonwoodaz'),i),i%16===5)
  assert.equal(dueAt(board('usjohnstonri'),i),i%16===13)
 }
 assert.equal(boardSeed.madsb.rows.length,1)
 assert.match(b.sourceHash,/^[a-f0-9]{64}$/)
 const {sources}=await run(page(row()))
 const p=ma([...sources,{key:'ma2',status:'failed',health:{condition:'restricted',stale:true}}])
 assert.equal(p.status,'current')
 assert.match(p.scope,/design services only.*COMMBUYS/)
 assert.ok(p.quality.partial&&p.quality.restricted&&p.quality.stale&&p.quality.sampledOnly)
 assert.deepEqual(p.feeds.map(f=>f.status),['failed','current'])
 for(const inputs of [combine([b],Date.parse(at)),[{...sources[0],read:0}],[{...sources[0],health:{stale:true,condition:'current'}}]])
  assert.equal(ma(inputs).status,'check')
})
test('DSB design notices preserve wall clocks and distinct list numbers without manufacturing goods screens',async()=>{
 const old=row('26-01','12/31/2026'),first=row(),second=row('26-21','01/04/2027','12:10 AM')
 for(const rows of [[first,old,second],[second,old,first]]){
  const {r,block,sources}=await run(page(...rows))
  assert.equal(r.read,2)
  assert.equal(r.items.length,0)
  assert.deepEqual(block.rows.map(x=>[x[0],x[3],x[5],x[8]]).sort(),[
   ['DSB List #26-20','2027-01-04',0,'14:00'],['DSB List #26-21','2027-01-04',0,'00:10']])
  assert.doesNotMatch(JSON.stringify(block),/download|Guidance/)
  const dir={version:1,blocks:[block],tracker:[],decisions:[]}
  assert.equal(prepare(dir,new Date(at)).length,2)
  const {jobs}=await plan(sources,{records:[]},[],[],at,{})
  assert.equal(jobs.length,0)
  const result=stateReach(jurisdictionReport(sources),dir,{version:1,jobs,total:0,day:'2027-01-01'},at)
  assert.equal(result.states.MA.notices,2)
  assert.equal(result.states.MA.buyerLabels,1)
  assert.equal(result.states.MA.fit,0)
 }
 const html=page(row('26-22','1/01/2027','12:00 PM'))
 assert.equal(parseBoard(b,html,true,null,'2027-01-02T04:59:59.000Z').items[0].close,'12:00')
 assert.throws(()=>parseBoard(b,html,true,null,'2027-01-02T05:00:00.000Z'))
})
test('DSB refuses ambiguous or clipped grids, link mismatches, expired-only pages and sign-in walls atomically',async()=>{
 const html=page(row()),{r}=await run(html)
 for(const patch of [{url:b.url+'?x'},{key:'other'},{site:b.url},{limited:false},{state:'RI'},{fips:'25001'}])
  assert.throws(()=>parseBoard({...b,...patch},html))
 for(const bad of [page(),page(row(),row()),page(row('26-12','2/29/2027')),page(row('26-12','12/30/2026')),
  html.replace('2:00','13:00'),html.replace('26-20','26-22'),html.replace('Due Date','Meeting'),html.slice(0,-7),
  html.replace('Guidance',row()),html.replace('/doc/','//example.org/doc/'),html.replace('Printing','Closed'),
  html.replace('Printing','name@example.org'),html.replace('uniforms','closed'),html.replace('<html>','<html><base href="/">'),
  '<title>Sign in</title>']){
  const failure=await run(bad,r,next)
  assert.equal(failure.r.failure,bad.includes('Sign in')?'login':'layout')
  assert.equal(failure.block,undefined)
  assert.equal(failure.r.checked,r.checked)
  assert.equal(ma(failure.sources).status,'check')
 }
})
