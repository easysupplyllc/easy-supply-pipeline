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
