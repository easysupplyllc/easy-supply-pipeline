import test from 'node:test'
import assert from 'node:assert/strict'
import {countyGaps} from '../scripts/county-gaps.mjs'
const at='2026-12-20T19:38:00.000Z'
const ad=['EX-1','Plastic Bags','Greenville County','2026-12-31','https://scbo.sc.gov/printad?a=111',0,'','2026-12-11','']
const block={key:'sc11',state:'SC',initial:false,stale:false,omitted:0,checked:at,rows:[ad]}
const change=(i,v)=>ad.map((x,j)=>i===j?v:x)
const run=(...blocks)=>countyGaps({blocks},at)
test('one lead per exact office, no extra credit for repeated ads or configured counties',()=>{
 const b=run(block,{...block,key:'sc'},{...block,key:'gc0'})
 assert.equal(b.candidates.length,1)
 assert.deepEqual(b.candidates[0],{fips:'45045',agency:ad[2],fit:1,notices:[{url:ad[4],due:ad[3],fit:true}]})
 assert.equal(b.reviewRequired,true)
 assert.ok(!JSON.stringify(b).includes(ad[1]))
 for(const row of [change(2,'Greenville County School District'),change(2,'York County'),change(2,'Lexington County'),
  change(2,'County of Greenville'),change(3,'2026-12-20'),change(3,'2027-02-29'),change(6,'2026-12-19'),
  change(1,'Cancelled Plastic Bags'),change(7,'2026-12-21'),change(4,ad[4]+'&extra=1'),[...ad,'NC']])
  assert.equal(run({...block,rows:[row]}).candidates.length,0)
 assert.equal(run({...block,key:'gc7'}).candidates.length,0)
})
test('hold conflicting dates and buyer changes in both orders, reject stale and partial samples',()=>{
 for(const row of [change(3,'2026-12-17'),change(2,'Other'),change(1,'Updated Bags')]){
  for(const rows of [[ad,row,ad],[row,ad]]){
   const result=run({...block,rows})
   assert.deepEqual(result.conflicts,['111'])
   assert.deepEqual(result.candidates,[])
  }
 }
 for(const patch of [{initial:true},{stale:true},{omitted:1},{state:'NC'},{checked:'2026-12-21T00:00:00.000Z'},
  {checked:'2026-12-20T07:00:00.000Z'},{key:'sc',checked:'2026-12-20T16:30:00.000Z'}])
  assert.equal(run({...block,...patch}).excluded.length,1)
 assert.throws(()=>run(block,block))
 assert.throws(()=>countyGaps({blocks:[]},'now'))
})
