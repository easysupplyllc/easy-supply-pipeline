import test from 'node:test'
import assert from 'node:assert/strict'
import {auditTick} from '../scripts/cycle-audit.mjs'
const tick='2026-12-20T12:47:00.000Z',stamp='2026-12-20T12:47:56.000Z'
const old={key:'one',pages:1,status:'failed',health:{condition:'layout',nextCheck:tick}}
const ok={...old,status:'updated',refreshed:1,health:{condition:'empty',lastAttempt:stamp,lastSuccess:stamp}}
test('distinguish recovery, missed checks, failed layouts and held hosts',()=>{
 const run=b=>auditTick(tick,[old],[b])
 assert.deepEqual(run(ok).recovered,['one'])
 assert.deepEqual(run(old).missing,['one'])
 assert.deepEqual(run({...old,health:{condition:'deferred'}}).held,['one'])
 assert.deepEqual(run({...ok,health:{...ok.health,lastAttempt:'2026-12-20T13:47:00Z'}}).missing,['one'])
 assert.equal(run({...ok,health:{...ok.health,lastSuccess:tick}}).failed.length,1)
 assert.deepEqual(run({...ok,url:'new'}).changed,['one'])
 const held={...old,health:{nextCheck:null,manualHold:true}}
 assert.deepEqual(auditTick(tick,[held],[ok]).holdViolations,['one'])
 assert.throws(()=>auditTick(tick,[old,old],[ok]))
 assert.throws(()=>auditTick(stamp,[old],[ok]))
})
test('aggregated pages receive one observation without individual page credit',()=>{
 const a={...old,pages:40},b={...ok,pages:40,refreshed:39}
 const r=auditTick(tick,[a],[b])
 assert.equal(r.observed,1)
 assert.equal(r.aggregated[0].refreshed,39)
 assert.equal(r.healthy.length,0)
 assert.equal(auditTick(tick,[{...a,health:{...a.health,lastAttempt:stamp}}],[b]).observed,0)
})
test('only corresponding pages can earn two successful rotations or report a regression',()=>{
 const previous='2026-12-20T04:47:53Z'
 const page=(key,condition,at)=>({key,health:{condition,host:'example.org',nextCheck:tick,
  lastAttempt:at,lastSuccess:condition==='current'?at:null}})
 const group=observations=>[{...ok,pages:observations.length,observations}]
 const a=group([page('a','current',previous),page('b','layout',previous),page('c','current',previous),
  page('d','initial',null),page('e','current','2026-12-20T05:47:53Z')])
 const b=group([page('b','current',stamp),page('a','layout',stamp),page('c','current',stamp),
  page('d','current',stamp),page('e','current',stamp)])
 const audit=auditTick(tick,a,b).pageAudit
 assert.equal(audit.observed,5)
 assert.deepEqual(audit.rotation,{healthy:['one/c'],regressed:['one/a'],recovered:['one/b'],
  failedAgain:[],first:['one/d'],otherInterval:['one/e']})
 assert.deepEqual(audit.recovered,['one/b'])
 assert.throws(()=>auditTick(tick,a,[{...b[0],observations:[]}]))
 assert.throws(()=>auditTick(tick,a,group([...b[0].observations,b[0].observations[0]])))
})
test('sparse transport failures belong to the exact page and attempt, with separate sample deltas',()=>{
 const group=(at,failuresByPage=[])=>[{...ok,key:'tx',pages:3,failuresByPage,
  observations:['a','b','c'].map((key,i)=>{
   const failed=at===stamp&&key!=='b'
   return {key,page:i+1,identified:!failed,measured:key==='b'&&at===stamp,
    navigation:at===stamp?true:undefined,health:{host:'example.org',nextCheck:tick,
     condition:failed?'transient':'current',lastAttempt:at,lastSuccess:failed?null:at}}
  })}]
 const before=group('2026-12-20T04:47:52Z')
 const error=(key,transport)=>({key,host:'example.org',condition:'transient',lastAttempt:stamp,
  diagnostic:{stage:'request',transport,duration:'15s+'}})
 const a=error('a','timeout'),c=error('c','unknown')
 const run=errors=>auditTick(tick,before,group(stamp,errors)).pageAudit
 assert.deepEqual(run([c,a]).failed.map(f=>[f.key,f.diagnostic]),[['tx/a',a.diagnostic],['tx/c',c.diagnostic]])
 assert.equal(run([c]).failed[0].diagnostic,undefined)
 assert.deepEqual(run([a,c]).sampling,{identified:{gained:[],lost:['tx/a','tx/c']},measured:{gained:['tx/b'],lost:[]}})
 for(const errors of [[a,a],[{...c,host:'other'}],[{...a,lastAttempt:tick}],[{...a,key:'b'}]])
  assert.throws(()=>run(errors),/Ambiguous/)
})

import {hostIncidents} from '../scripts/cycle-audit.mjs'
test('host history deduplicates evidence, groups attempts by tick and separates deferrals from failures',()=>{
 const host='one.example',prior='2026-12-20T11:48:00.000Z'
 const page=(key,condition,lastAttempt)=>({key,health:{host,condition,lastAttempt,lastSuccess:condition==='current'?lastAttempt:null}})
 const a=page('a','transient',prior),b=page('b','transient',prior),c=page('c','initial',null)
 const failure=({key,health},diagnostic)=>({key,...health,diagnostic})
 const slow={stage:'request',duration:'15s+',transport:'timeout'}
 const first={key:'x',pages:3,url:'https://one.example/',health:{host},observations:[a,b,c],
  failuresByPage:[failure(b,{stage:'request'}),failure(a,slow)]}
 const held=page('b','deferred',prior)
 const next={...first,observations:[held,c,page('a','current',stamp)],failuresByPage:[failure(held)]}
 const other={...ok,key:'different',health:{...ok.health,host:'two.example'}}
 const [x,y]=hostIncidents([first],[first,other],[next,other])
 assert.deepEqual(x.ticks.map(t=>[t.tick,t.attempts,t.slowTimeout,t.other,t.success]),
  [['2026-12-20T11:47:00.000Z',2,1,1,0],[tick,1,0,0,1]])
 assert.deepEqual(x.deferred,['x/b'])
 assert.deepEqual(x.unattempted,['x/c'])
 assert.equal(x.ticks[0].evidence.find(e=>e.kind==='slowTimeout').key,'x/a')
 assert.equal(y.ticks[0].attempts,1)
 assert.equal(hostIncidents([next])[0].ticks.length,1)
 assert.throws(()=>hostIncidents([next],[first]),/order/)
 assert.throws(()=>hostIncidents([first],[{...first,failuresByPage:[failure(a),failure(b)]}]),/Conflicting/)
 assert.throws(()=>hostIncidents([{...first,failuresByPage:[{key:'unknown'}]}]),/Unmatched/)
 assert.throws(()=>hostIncidents([{...other,failuresByPage:[{key:other.key,host}]}]),/Ambiguous/)
})

import {cycleWindow} from '../scripts/cycle-window.mjs'
const savedAt='2026-12-20T12:30:00.000Z',readAt='2026-12-20T13:30:00.000Z'
const priorAttempt='2026-12-20T04:47:12.000Z'
function samples(before){
 const t=before?priorAttempt:stamp
 const h={condition:'current',host:'example.org',lastAttempt:t,lastSuccess:t,stale:false,
  manualHold:false,retryAt:null,nextCheck:before?tick:'2026-12-20T20:47:00.000Z'}
 const page=(key,page)=>({key,health:{...h},page,identified:before,measured:true})
 return [{...ok,url:'https://example.org/',health:h,referral:'https://buyer.example/',originVerified:true},
  {...ok,key:'tx',url:'https://example.org/list',pages:2,health:h,observations:[page('a',1),page('b',2)]}]
}
test('rolling page evidence survives a private checkpoint and agrees with full adjacent captures',()=>{
 const before=samples(true),after=samples(false)
 const {window}=cycleWindow(before,savedAt)
 assert.equal(window.count,3)
 assert.equal(window.tick,tick)
 after[1].observations.reverse()
 const check=cycleWindow(after,readAt,JSON.parse(JSON.stringify(window)))
 assert.deepEqual(check.audit,auditTick(tick,before,after).pageAudit)
 assert.equal(check.audit.rotation.healthy.length,3)
 assert.equal(check.audit.sampling.identified.lost.length,2)
 assert.equal(cycleWindow(before,'2026-12-20T12:40:00.000Z',window).status,'same interval')
 assert.equal(cycleWindow(after,'2026-12-20T13:47:00.000Z',window).status,'skipped interval')
 for(const change of [{count:2},{at:tick},{sha256:'x'},{gzip:'x'},{tick:stamp}])
  assert.throws(()=>cycleWindow(after,readAt,{...window,...change}))
 assert.throws(()=>cycleWindow(after,savedAt))
 assert.throws(()=>cycleWindow(before,readAt))
 assert.throws(()=>cycleWindow(before,savedAt,window))
})
test('changed origins, unverified successors and attempts during a hold earn no second cycle',()=>{
 const before=samples(true),after=samples(false)
 const run=()=>cycleWindow(after,readAt,cycleWindow(before,savedAt).window).audit
 after[0].referral='https://other.example/'
 after[1].observations[0].health.host='different.example'
 before[1].observations[1].health.retryAt=readAt
 const r=run()
 assert.deepEqual(r.changed,['one','tx/a'])
 assert.deepEqual(r.holdViolations,['tx/b'])
 assert.deepEqual(r.healthy,[])
 after[0].referral=before[0].referral
 after[0].originVerified=false
 assert.deepEqual(run().healthy,[])
 after[1].failuresByPage=[{key:'absent'}]
 assert.throws(run,/Unmatched/)
})

test('a stale deferral cannot mask a missing dispatch when nextCheck rolls forward',()=>{
 const before=samples(true),after=samples(false)
 const previous=before[1].observations
 const expired='2026-12-20T05:03:02.000Z'
 for(const row of previous)Object.assign(row.health,{condition:'deferred',retryAt:expired})
 const [a,b]=after[1].observations
 const nextCheck=a.health.nextCheck
 for(const row of [a,b])row.health={...previous[0].health,nextCheck}
 const run=()=>cycleWindow(after,readAt,cycleWindow(before,savedAt).window).audit
 b.health.retryAt='2026-12-20T13:03:02.000Z'
 assert.deepEqual(run().missing,['tx/a'])
 assert.deepEqual(run().held,['tx/b'])
 assert.deepEqual(run().deferrals,{missed:['tx/a'],heldAgain:['tx/b'],resumed:[],failed:[]})
 a.health.retryAt=tick
 assert.deepEqual(run().missing,['tx/a'])
 Object.assign(a.health,{manualHold:true,retryAt:null,nextCheck:null})
 assert.deepEqual(run().held,['tx/a','tx/b'])
 Object.assign(a.health,{manualHold:false,nextCheck,condition:'current',lastAttempt:stamp,lastSuccess:stamp})
 Object.assign(b.health,{condition:'transient',lastAttempt:stamp})
 assert.deepEqual(run().deferrals,{resumed:['tx/a'],failed:['tx/b'],missed:[],heldAgain:[]})
 previous[0].health.retryAt=readAt
 assert.deepEqual(run().holdViolations,['tx/a'])
 assert.deepEqual(run().deferrals.resumed,[])
})

test('audit four actual eligible deferrals, never age an unchanged hold into an incident',()=>{
 const time=(n,minutes=0)=>new Date(Date.parse(tick)+3600000*n+60000*minutes).toISOString()
 const run=(edit=()=>{})=>{
  const h={host:'www.governmentcontracts.us',lastAttempt:priorAttempt,lastSuccess:priorAttempt,
   condition:'current',manualHold:false,stale:false,retryAt:null,nextCheck:tick}
  const input=[{key:'gc',url:'https://www.governmentcontracts.us/government-contracts/',health:h,pages:2,
   observations:[{key:'gc1',health:h},{key:'gc2',health:{...h,manualHold:true,nextCheck:null,condition:'restricted'}}]}]
  let w=cycleWindow(input,savedAt).window,result
  for(let i=0;i<=24;i++){
   if(i%8===0)Object.assign(h,{condition:'deferred',retryAt:time(i,16),nextCheck:time(i+8)})
   if(edit(h,i,input)==='skip')continue
   result=cycleWindow(input,time(i,25),w)
   w=cycleWindow(input,time(i,30),result.window).window
  }
  return result.audit
 }
 const x=run()
 assert.deepEqual(x.serviceReview,[{key:'gc/gc1',rotations:4}])
 assert.equal(x.observed,0)
 assert.deepEqual(x.healthy,[])
 assert.equal(run((h,i)=>i===3?'skip':null).waiting[0].rotations,3)
 assert.equal(run((h,i,g)=>{if(i===9)g[0].url+='changed'}).serviceReview,undefined)
 assert.equal(run((h,i)=>{if(i===8)h.retryAt=time(0,16)}).serviceReview,undefined)
 assert.equal(run((h,i)=>{if(i===16)Object.assign(h,{condition:'transient',lastAttempt:time(i,1)})}).waiting[0].rotations,1)
 assert.equal(run((h,i)=>{if(i===24)Object.assign(h,{manualHold:true,nextCheck:null})}).serviceReview,undefined)
})
test('same-slot retry after expiry is separate from scheduled credit and hold violations',async()=>{
 const {slots}=await import('../src/network.js')
 const b=slots.find(x=>x.key==='phl')
 const t='2026-12-21T07:47:00.000Z',retryAt='2026-12-21T07:47:53.593Z'
 const base={key:b.key,url:b.url,pages:1,status:'failed'}
 const health={manualHold:false,condition:'restricted',host:new URL(b.url).hostname,retryAt,
  nextCheck:'2026-12-21T15:47:00.000Z'}
 const run=(at,changes={},extra={})=>auditTick(t,[{...base,...extra,health:{...health,...changes}}],
  [{...base,...extra,health:{...health,lastAttempt:at}}])
 const at='2026-12-21T07:47:53.872Z'
 for(const attempt of [retryAt,at]){
  const r=run(attempt)
  assert.deepEqual(r.afterExpiry,[{key:b.key,retryAt,attempt,condition:'restricted'}])
  assert.equal(r.expected+r.observed+r.healthy.length+r.unexpected.length+r.holdViolations.length,0)
 }
 for(const r of [run(t),run(at,{manualHold:true})]){
  assert.deepEqual(r.holdViolations,[b.key])
  assert.deepEqual(r.unexpected,[b.key])
  assert.equal(r.afterExpiry,undefined)
 }
 for(const r of [run(at,{retryAt:null}),run(at,{nextCheck:null}),run(at,{}, {pages:2}),
   run(at,{}, {url:'https://other.gov/'}),run('2026-12-21T08:00:00.000Z')])
  assert.deepEqual(r.unexpected,[b.key])
})
test('an in-flight rotation can settle across reads without losing its checkpoint or crediting partial work',()=>{
 const before=samples(true),after=samples(false)
 const saved=cycleWindow(before,savedAt).window
 const early=structuredClone(after)
 for(const page of early[1].observations)Object.assign(page.health,{lastAttempt:priorAttempt,lastSuccess:priorAttempt})
 const first=cycleWindow(early,stamp,saved)
 assert.equal(first.status,'settling')
 assert.equal(first.pending,2)
 assert.equal(first.audit,undefined)
 assert.deepEqual(first.window,saved)
 assert.equal(first.recheckAt,'2026-12-20T12:50:00.000Z')
 early[1].observations[0]=after[1].observations[0]
 const partial=cycleWindow(early,'2026-12-20T12:49:59.999Z',first.window)
 assert.equal(partial.pending,1)
 const done=cycleWindow(after,first.recheckAt,partial.window)
 assert.deepEqual(done.audit,auditTick(tick,before,after).pageAudit)
 assert.equal(cycleWindow(after,readAt,done.window).status,'same interval')
 assert.deepEqual(cycleWindow(early,first.recheckAt,saved).audit.missing,['tx/b'])
 before[0].health.manualHold=true
 before[0].health.nextCheck=null
 const warning=cycleWindow(early,stamp,cycleWindow(before,savedAt).window)
 assert.deepEqual(warning.holdViolations,['one'])
 assert.deepEqual(warning.unexpected,['one'])
})
test('Texas page binding changes need explicit evidence on both observations',()=>{
 const before=samples(true),after=samples(false)
 const run=()=>cycleWindow(after,readAt,cycleWindow(before,savedAt).window).audit.sampling
 after[1].observations[0].confirmed=true
 assert.equal(run().confirmed,undefined)
 before[1].observations[0].confirmed=false
 before[1].observations[1].confirmed=true
 after[1].observations[1].confirmed=false
 assert.deepEqual(run().confirmed,{gained:['tx/a'],lost:['tx/b']})
})

test('a deferral cannot erase or rewind the last observed page attempt',()=>{
 const page=(condition,lastAttempt)=>[{...ok,url:'https://example.org/',health:{
  host:'example.org',condition,lastAttempt,lastSuccess:condition==='current'?lastAttempt:null}}]
 const first=page('current',priorAttempt),latest=page('current',stamp)
 const held=at=>page('deferred',at)
 for(const invalid of [held(priorAttempt),held(null),held(0),held('invalid'),page('initial',null)])
  assert.throws(()=>hostIncidents(latest,invalid),/order/)
 assert.throws(()=>hostIncidents(first,held(stamp),first),/order/)
 const [host]=hostIncidents(held(null),first,held(priorAttempt),latest,held(stamp))
 assert.deepEqual(host.deferred,['one'])
 assert.deepEqual(host.ticks.map(t=>t.success),[1,1])
})

test('a manual hold or premature attempt cannot earn Texas sampling gains',()=>{
 const before=samples(true),after=samples(false)
 const [a,b]=before[1].observations
 a.health.retryAt=readAt
 a.confirmed=b.confirmed=false
 for(const row of after[1].observations)row.confirmed=true
 const h=after[1].observations[1].health
 h.manualHold=true
 h.nextCheck=null
 const run=()=>auditTick(tick,before,after).pageAudit
 const audit=run()
 assert.deepEqual(audit.holdViolations,['tx/a'])
 assert.deepEqual(audit.healthy,['one'])
 assert.deepEqual(audit.rotation.healthy,['one'])
 assert.equal(audit.sampling?.confirmed,undefined)
 assert.deepEqual(audit.sampling.identified.lost,['tx/a','tx/b'])
 h.manualHold=false
 h.nextCheck='2026-12-20T20:47:00.000Z'
 assert.deepEqual(run().sampling.confirmed,{gained:['tx/b'],lost:[]})
})

test('a rolling checkpoint rejects missing or older attempts and successes on the same page',()=>{
 const before=samples(true),saved=cycleWindow(before,savedAt).window
 for(const [same,at] of [[true,'2026-12-20T12:35:00.000Z'],[false,stamp],[false,readAt]]){
  for(const field of ['lastAttempt','lastSuccess']){
   for(const value of [null,'2026-12-20T04:47:11.999Z']){
    const rows=samples(same)
    const h=rows[1].observations.reverse()[0].health
    Object.assign(h,{condition:'deferred',[field]:value})
    assert.throws(()=>cycleWindow(rows,at,saved),new RegExp('regressed '+field+' for tx/b'))
   }
  }
 }
 const clean=samples(false)
 assert.equal(cycleWindow(clean,readAt,saved).audit.rotation.healthy.length,3)
 const reset=clean[0].health
 Object.assign(reset,{condition:'initial',lastAttempt:null,lastSuccess:null})
 assert.throws(()=>cycleWindow(clean,readAt,saved),/lastAttempt for one/)
 assert.equal(cycleWindow(clean,'2026-12-20T13:47:00.000Z',saved).status,'skipped interval')
 clean[0].referral='https://new.example/'
 const audit=cycleWindow(clean,readAt,saved).audit
 assert.deepEqual(audit.changed,['one'])
 assert.deepEqual(audit.healthy,['tx/a','tx/b'])
})

test('only the current Civic parser attempt can explain a failed county grid',async()=>{
 const {slots}=await import('../src/network.js')
 const {key,url}=slots.find(b=>b.key==='county51590')
 const host=new URL(url).hostname
 const before={...old,key,url,health:{...old.health,host}}
 const error={key,host,lastAttempt:stamp,condition:'layout',diagnostic:{stage:'parser',page:1,status:200}}
 const row={...before,health:{...before.health,lastAttempt:stamp},failuresByPage:[error],civicCheck:'role conflict'}
 const run=patch=>auditTick(tick,[before],[{...row,...patch}])
 assert.equal(run({}).failed[0].civicCheck,'role conflict')
 assert.equal(run({civicCheck:'unclassified'}).failed[0].civicCheck,'unclassified')
 assert.equal(auditTick(tick,[row],[row]).failed.length,0)
 for(const patch of [{civicCheck:'untrusted'}, {failuresByPage:[]},{failuresByPage:[error,error]},
  ...[{lastAttempt:tick},{host:'other'},{key:'other'},{condition:'http'},
      {diagnostic:{stage:'request'}}].map(change=>({failuresByPage:[{...error,...change}]}))])
  assert.throws(()=>run(patch),/Unpaired Civic/)
})
