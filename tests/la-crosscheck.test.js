import test from 'node:test'
import assert from 'node:assert/strict'
import {crosscheckLA,laWindow} from '../scripts/la-crosscheck.mjs'
import {boardSeed,slots} from '../src/network.js'

const board=slots.find(b=>b.key==='county06037'),id='RFB-IS-12345678'
const county=[id,'Private subject','Los Angeles County','2027-01-08',
 'https://dpw.lacounty.gov/contracts/rfb/ProjectDetail.aspx?project_id='+id,0,'','2026-12-17','']
const ramp=['123456',id+' - '+county[1],county[2],county[3],'https://www.rampla.org/s/opportunity-details?id=006AAAAAAAAAAAAAAA',0,'','2026-12-18','']
const edit=(r,k,v)=>r.map((x,i)=>i===k?v:x)
function make(hour,rows=[county],region=[ramp]){
 const checked='2026-12-27T'+hour+':47:54.000Z'
 const props={checked,stale:false,initial:false,state:'CA',omitted:0}
 return {at:checked,directory:{blocks:[{...props,key:board.key,name:board.name,rows},
  {...props,key:'la',name:'Los Angeles RAMP',rows:region}]}}
}
test('scheduled DPW and RAMP samples compare distinct open and posted days and surface corrections without inferring withdrawal',()=>{
 const prior=make('05'),out=crosscheckLA(make('13'),prior)
 assert.equal(out.issuerVerified,false)
 assert.equal(out.reviewRequired,true)
 assert.deepEqual(out.changes,[])
 assert.equal(out.entries[0].countyOpened,'2026-12-17')
 assert.equal(out.entries[0].regionalPosted,'2026-12-18')
 assert.equal(out.entries[0].status,'same-close-day')
 for(const [c,r,status,field] of [
  [edit(county,1,'Another name'),ramp,'subject-change','countySubject'],
  [edit(county,3,'2027-01-09'),ramp,'close-change','countyClose'],
  [county,edit(ramp,3,'2027-01-09'),'close-change','regionalClose'],
  [county,edit(ramp,6,'2026-12-26'),'regional-absent','regionalAbsent'],
  [edit(county,6,'2026-12-27'),ramp,'county-absent','countyAbsent'],
  [county,edit(ramp,2,'City of Los Angeles'),'unpaired','ref']]){
   const result=crosscheckLA(make('13',[c],[r]),prior)
   assert.equal(result.entries[0].status,status)
   assert.ok(result.changes[0].fields.includes(field))
   assert.doesNotMatch(JSON.stringify(result),/Private|https|006A|Another/)
 }
 assert.deepEqual(crosscheckLA(make('13',[]),prior).changes,[{id,fields:['left-register']}])
 assert.deepEqual(crosscheckLA(make('13'),make('05',[])).changes,[{id,fields:['entered-register']}])
 const conflict=make('13',[county],[ramp,edit(ramp,0,'123457')])
 assert.equal(crosscheckLA(conflict).entries[0].status,'unpaired')
})
test('only complete, adjacent captures can show changes, a matching seed remains initial',()=>{
 const prior=make('05')
 for(const bad of [make('13',[county,county]),make('13',[edit(county,4,county[4]+'?')]),
    make('13',[edit(county,7,'2027-01-01')]),make('13',[edit(county,3,'2027-02-29')]),
    make('05'),make('21'),make('14')])assert.throws(()=>crosscheckLA(bad,prior),/fresh/)
 for(const patch of [{stale:true},{initial:true},{omitted:1},{historyGap:true},{name:'Other'},{state:'NY'}]){
  for(const i of [0,1]){
   const bad=make('13')
   Object.assign(bad.directory.blocks[i],patch)
   assert.throws(()=>crosscheckLA(bad,prior),/fresh/)
  }
 }
 const seed=make('05')
 Object.assign(seed.directory.blocks[0],structuredClone(boardSeed[board.key]),{stale:true,initial:true})
 assert.equal(crosscheckLA(seed).initial,true)
 assert.throws(()=>crosscheckLA(make('13'),seed),/fresh/)
 seed.directory.blocks[0].rows.pop()
 assert.throws(()=>crosscheckLA(seed),/fresh/)
})

test('regional subject and link changes stay visible through continuing disagreement or county absence',()=>{
 const a=edit(ramp,1,id+' - Old specification'),b=edit(ramp,1,id+' - Revised specification')
 for(const row of [county,edit(county,6,'2026-12-25')]){
  const prior=make('05',[row],[a])
  const now=make('13',[row],[edit(b,4,ramp[4].replace('006A','006B'))])
  const result=crosscheckLA(now,prior)
  assert.deepEqual(result.changes,[{id,fields:['regionalSubject','regionalLink']}])
  assert.doesNotMatch(JSON.stringify(result),/specification|006A|006B|https/)
 }
})

test('adjacent LA checkpoint matches a raw replay without persisting subjects or links',()=>{
 const a=make('05'),b=make('13',[edit(county,1,'Corrected')],[edit(ramp,3,'2027-02-12')])
 const first=laWindow(a)
 assert.equal(first.changes,undefined)
 const saved=JSON.stringify(first.window)
 assert.doesNotMatch(saved,/Private|https|006A|Los Angeles|123456"/)
 const {window,...rest}=laWindow(b,JSON.parse(saved))
 assert.deepEqual(rest,crosscheckLA(b,a))
 assert.deepEqual(rest.changes,[{id,fields:['status','regionalClose','countySubject']}])
 assert.equal(window.checked,b.at)
 assert.deepEqual(laWindow(make('21',[]),window).changes,[{id,fields:['left-register']}])
 assert.throws(()=>laWindow(a,first.window),/fresh/)
 assert.throws(()=>laWindow(make('21'),first.window),/fresh/)
 for(const patch of [{at:b.at},{checked:b.at},{regionalChecked:b.at},{rows:[]},{sha256:'0'.repeat(64)},
  {rows:[...first.window.rows,...first.window.rows]},{rows:[[id,'private']]}])
  assert.throws(()=>laWindow(b,{...first.window,...patch}),/fresh/)
 const broken=JSON.parse(saved)
 broken.rows[0][2]='0'.repeat(64)
 assert.throws(()=>laWindow(b,broken),/fresh/)
 const initial=make('05')
 Object.assign(initial.directory.blocks[0],structuredClone(boardSeed[board.key]),{initial:true,stale:true})
 assert.throws(()=>laWindow(initial),/fresh/)
})
