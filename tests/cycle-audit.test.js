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
