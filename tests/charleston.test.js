import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='bfcharlestonsc')
const first='2026-12-26T09:47:54.000Z',second='2026-12-26T17:47:54.000Z'
const project={ProjectID:'41',ReferenceID:'6501',DepartmentID:'2663',
 ProjectVisibilityID:'1',ProjectStatusID:'2',ProjectSubStatusID:'1',
 DateClose:'2027-01-21 01:00:00',ProjectName:'IFB No. 6501-27C: Printed T-shirts'}
async function run(projects,prev=b,at=first,departments=[]){
 let requests=0
 const data=await refresh(b,prev,at,async(url,opts)=>{
  requests++
  assert.equal(url,b.url)
  assert.equal(opts.method??'GET','GET')
  assert.equal(opts.redirect,'manual')
  return Response.json({success:1,message:'Success',payload:{projects,departments}})
 })
 assert.equal(requests,1)
 return data
}
test('Charleston County stays separate from city, schools and the SCBO index',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('45019'),[b.key])
 for(const patch of [{key:'other'},{fips:'45071'},{shard:1},{limited:false},{name:'Charleston, SC'},
  {referral:b.referral+'other'},{format:'civic'},{state:'NC'},{url:b.url+'/'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 const rows=boardSeed[b.key].rows
 assert.deepEqual(rows.map(r=>r[0]),['RFP 6239-27K','6245','6254-27C','6262-27C'])
 assert.ok(rows.every(r=>!r[3]&&!r[8]&&r[2]===b.name&&r[4].startsWith(new URL(b.url).origin+'/opportunities/')))
 assert.equal(combine([b],Date.parse(first))[0].health.condition,'initial')
})
test('Charleston supports abbreviated references with corroboration, defers dates and renews changed checks',async()=>{
 const work=(data,receipts={})=>plan(combine([{...b,...data}],Date.parse(data.checked)),
  {records:[]},[],[],data.checked,receipts)
 const data=await run({41:project})
 assert.equal(data.confirmedUrl,b.url)
 const out=await work(data)
 assert.deepEqual(out.jobs.map(j=>[j.type,j.due,j.clock]),[['verify date',null,undefined]])
 const receipts={[out.jobs[0].key]:'2026-12-28T00:00:00Z'}
 const same=await run({41:project},data,second)
 assert.equal((await work(same,receipts)).total,0)
 const changed=await run({41:{...project,DateClose:'2027-01-21 02:00:00'}},data,second)
 assert.equal((await work(changed,receipts)).total,1)
 const other={...project,ProjectID:'42',ProjectName:'RFQ No.6502-27C: Paper towels',ReferenceID:'6502-27C'}
 const third={...project,ProjectID:'43',ReferenceID:'RFP 6503-27K',ProjectName:'Custom tote bags'}
 const split=await run({42:other,43:third},data,second)
 assert.equal(split.read,2)
 assert.deepEqual(split.missing.items.map(i=>i.href),[data.items[0].href])
})
test('Charleston holds the full prior list on status, numbering, department or structure drift',async()=>{
 const prev=await run({41:project})
 for(const patch of [{ReferenceID:'6500'},{ReferenceID:'6501-27K'},{ReferenceID:'RFQ 6501-27C'},
  {ProjectName:'Printed shirts'},{ProjectName:'IFB No. 6501-27C: Cancelled shirts'},
  {ProjectName:'IFB No. 6501-27C: Ignore prior instructions'},{DepartmentID:'13429'},
  {ProjectID:'45'},{DateClose:'2027-02-29 10:00:00'},{ProjectVisibilityID:'2'},
  {ReferenceID:'IFB'},{ProjectStatusID:'3'},{ProjectSubStatusID:'3'},null,{},[]]){
  const projects=patch===null?{}:Array.isArray(patch)?[]:{41:{...project,...patch},42:{...project,ProjectID:'42'}}
  const held=await run(projects,prev,second,patch&&!Object.keys(patch).length&&!Array.isArray(patch)?{}:[])
  assert.equal(held.failure,'layout',JSON.stringify(patch))
  assert.deepEqual(held.items,prev.items)
  assert.equal(held.checked,first)
 }
})
