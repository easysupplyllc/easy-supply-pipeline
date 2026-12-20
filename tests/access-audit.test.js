import test from 'node:test'
import assert from 'node:assert/strict'
import {accessAudit} from '../scripts/access-audit.mjs'
import {slots,combine} from '../src/network.js'
const board=slots.find(b=>b.format==='civic')
const row=combine([board],Date.now())[0]
function capture(hour,condition='challenge'){
 const lastAttempt='2026-12-20T'+hour+':47:54.000Z'
 const health={...row.health,lastAttempt,condition,failures:2,manualHold:true,nextCheck:null}
 return [{...row,health,failuresByPage:[{key:row.key,...health,diagnostic:{stage:'listing',status:200,bytes:7040}}]}]
}
test('access audit distinguishes repeated observation from failure streak and retained attempts',()=>{
 const first=capture('10'),next=capture('18')
 const check=captures=>accessAudit(captures,[board]).groups[0]
 const r=check([first,first])
 assert.deepEqual([r.platform,r.kind,r.hosts,r.streak,r.repeated,r.manual,r.pages.length],
  ['civic','challenge',1,1,0,1,1])
 assert.equal(check([first,next]).repeated,1)
 assert.equal(check([first,capture('18','moved')]).repeated,0)
 assert.equal(check([first,[row]]),undefined)
 assert.throws(()=>check([first,next,first]))
 assert.throws(()=>check([[{...first[0],failuresByPage:[]}]]))
 assert.throws(()=>check([[{...next[0],failuresByPage:first[0].failuresByPage}]]))
 const moved=accessAudit([[{...first[0],url:'https://other.example/'}]],[board])
 assert.deepEqual(moved,{groups:[],unmatched:[row.key]})
})
test('grouped pages on one platform count a host once and preserve separate holds',()=>{
 const boards=slots.filter(b=>b.format==='gc').slice(0,2)
 const g=combine(boards,Date.now(),true)[0]
 g.observations.forEach(({health},i)=>Object.assign(health,{condition:'rate_limit',failures:1,
  lastAttempt:'2026-12-20T10:47:53.000Z',manualHold:!!i}))
 g.failuresByPage=g.observations.map(({key,health})=>({key,...health})).reverse()
 const {groups:[r]}=accessAudit([[g]],boards)
 assert.deepEqual([r.hosts,r.pages.length,r.manual,r.repeated],[1,2,1,0])
})
