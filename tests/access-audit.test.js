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
 // A new seed is not evidence that a held origin recovered.
 assert.throws(()=>check([first,[row]]),/Invalid attempt order/)
 const at=next[0].health.lastAttempt
 const recovered={...row,checked:at,status:'updated',refreshed:1,health:{
  ...row.health,condition:'current',lastAttempt:at,lastSuccess:at,stale:false}}
 assert.equal(check([first,[recovered]]),undefined)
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

test('a stale failure copy cannot change the reported restriction, streak or retry window',()=>{
 const first=capture('10'),next=capture('18')
 for(const [field,value] of Object.entries({failures:3,manualHold:false,stale:!next[0].health.stale,
  nextCheck:'2026-12-21T02:47:00.000Z',retryAt:'2026-12-21T01:45:00.000Z',
  lastSuccess:'2026-12-20T09:47:54.000Z'})){
  for(const i of [0,1]){
   const pair=structuredClone([first,next])
   pair[i][0].failuresByPage[0][field]=value
   assert.throws(()=>accessAudit(pair,[board]),/Inconsistent access evidence/,field)
  }
 }
 assert.equal(accessAudit([first,next],[board]).groups[0].repeated,1)
})

test('a repeated access event needs a real timestamp and consistent retained success per page',()=>{
 const boards=slots.filter(b=>b.format==='gc').slice(0,2)
 const grouped=hour=>{
  const g=combine(boards,Date.now(),true)[0]
  g.observations.forEach(({health},i)=>Object.assign(health,{condition:'restricted',failures:2,
   lastAttempt:'2026-12-20T'+hour+':47:53.000Z',lastSuccess:'2026-12-20T0'+i+':47:53.000Z'}))
  g.failuresByPage=g.observations.map(({key,health})=>({key,...health})).reverse()
  return [g]
 }
 const first=grouped('10'),second=grouped('18')
 second[0].observations.reverse()
 const check=()=>accessAudit([first,second],boards).groups[0]
 assert.equal(check().repeated,2)
 const page=second[0].observations[0],copy=second[0].failuresByPage.find(f=>f.key===page.key)
 const set=change=>{for(const h of [page.health,copy])Object.assign(h,change)}
 for(const lastSuccess of [null,'2026-12-20T00:47:53.000Z','2026-12-20T19:47:53.000Z','invalid']){
  set({lastSuccess})
  assert.throws(check,/Invalid access chronology/)
 }
 set({lastSuccess:'2026-12-20T13:47:53.000Z'})
 assert.equal(check().repeated,2) // intervening successful attempt between captures
 set({lastAttempt:'2026-12-20T18:47:53Z'})
 assert.throws(check,/Invalid access chronology/)
})
