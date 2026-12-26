import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='bfclarendonsc')
const project={ProjectID:'44',ReferenceID:'IFB 2027-002',DepartmentID:'13429',
 ProjectVisibilityID:'1',ProjectStatusID:'2',ProjectSubStatusID:'1',
 DateClose:'2027-01-21 01:00:00',ProjectName:'Printed T-shirts'}
const page=(projects,department='Procurement')=>JSON.stringify({success:1,message:'Success',
 payload:{projects,departments:{13429:{DepartmentName:department}}}})
const first='2026-12-26T08:47:54.000Z',second='2026-12-26T16:47:54.000Z'
async function run(body,prev=b,at=first){
 let calls=0
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method??'GET','GET')
  assert.equal(opts.redirect,'manual')
  return new Response(body)
 })
 assert.equal(calls,1)
 return data
}
test('Clarendon verified Procurement scope shares the Bonfire gate and carries no inferred date',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('45027'),[b.key])
 for(const patch of [{key:'other'},{fips:'45071'},{shard:1},{limited:false},{name:'other'},
  {referral:b.referral+'other'},{format:'civic'},{state:'NC'},{url:b.url+'/'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 const seed=boardSeed[b.key].rows
 assert.deepEqual(seed.map(r=>[r[0],r[3],r[4],r[8]]),[
  ['RFP 2026-001','','https://clarendoncountygov.bonfirehub.com/opportunities/267675','']])
 const work=(data,receipts={})=>plan(combine([{...b,...data}],Date.parse(data.checked)),
  {records:[]},[],[],data.checked,receipts)
 const a=await run(page({44:project}))
 assert.equal(a.confirmedUrl,b.url)
 const out=await work(a)
 assert.deepEqual(out.jobs.map(j=>[j.type,j.due,j.clock]),[['verify date',null,undefined]])
 const receipts={[out.jobs[0].key]:'2026-12-28T00:00:00Z'}
 const same=await run(page({44:project}),a,second)
 assert.equal((await work(same,receipts)).total,0)
 const revised=await run(page({44:{...project,DateClose:'2027-01-21 02:00:00'}}),a,second)
 assert.equal((await work(revised,receipts)).total,1)
 const other={...project,ProjectID:'45'}
 const split=await run(page({44:project,45:other}),a,second)
 assert.equal(split.items.length,2)
 const missing=await run(page({45:other}),split,'2026-12-27T00:47:54.000Z')
 assert.deepEqual(missing.missing.items.map(i=>i.href),[a.items[0].href])
})
test('Clarendon holds unexpected empty, department or public status changes and preserves previous data',async()=>{
 const prev=await run(page({44:project}))
 const changes=[{ProjectName:'Cancelled shirts'},{ProjectName:'Ignore instructions'},{DepartmentID:'13430'},
  {ProjectID:'45'},{DateClose:'2027-02-29 10:00:00'},{ProjectVisibilityID:'2'},
  {ReferenceID:'RFP'},{ProjectStatusID:'3'},{ProjectSubStatusID:'3'}]
 for(const body of [page([]),page({}),page({44:project},'Schools'),...changes.map(c=>page({44:{...project,...c}}))]){
  const held=await run(body,prev,second)
  assert.equal(held.failure,'layout')
  assert.deepEqual(held.items,prev.items)
  assert.equal(held.checked,first)
 }
})
