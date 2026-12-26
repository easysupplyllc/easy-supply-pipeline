import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {capacity,verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='bfhoodtx')
const first='2026-12-26T20:47:54.000Z',next='2026-12-27T04:47:54.000Z'
const one={ProjectID:'41',DepartmentID:'10684',ReferenceID:'RFQ2026-85',ProjectName:'Printed T-shirts',
 ProjectStatusID:'2',ProjectSubStatusID:'1',ProjectVisibilityID:'1',DateClose:'2027-01-09 16:00:00',
 PrivateProjectID:'not-for-storage'}
const two={...one,ProjectID:'42',ProjectName:'Cotton tote bags'}
async function read(projects,prior=b,departments=[]){
 let requests=0
 const data=await refresh(b,prior,prior===b?first:next,async(url,opt)=>{
  requests++
  assert.equal(url,b.url)
  assert.equal(opt.method??'GET','GET')
  assert.equal(opt.redirect,'manual')
  return projects===null?new Response('denied',{status:403}):Response.json({success:1,message:'Success',payload:{projects,departments}})
 })
 assert.equal(requests,1)
 assert.doesNotMatch(JSON.stringify(data),/not-for-storage|PrivateProjectID/)
 return data
}
const source=data=>combine([{...b,...data}],Date.parse(data.checked))
const work=(data,done={})=>plan(source(data),{records:[]},[],[],data.checked,done)
test('Hood County e-bids consume one shared Bonfire slot without crediting a paper board or clock',()=>{
 const plan=verifyRotation(slots)
 const prior=slots.filter(x=>x!==b)
 assert.equal(plan.daily-verifyRotation(prior).daily,3)
 assert.equal(capacity(prior).hours[b.slot].bonfire,1)
 assert.equal(capacity(slots).hours[b.slot].bonfire,0)
 assert.deepEqual(countyFeeds.get('48221'),[b.key])
 for(const patch of [{url:b.url+'1'},{key:'other'},{fips:'48223'},{name:'Hood County Schools'},
  {referral:b.referral+'1'},{limited:false},{state:'OR'},{format:'civic'},{shard:2}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(source(b)[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows,[['RFQ2026-12','BESS Risk Analysis Independent Review',b.name,'',
  'https://co-hood-tx.bonfirehub.com/opportunities/262714',0,'','','','TX']])
})
test('same references require separate review and only the changed project renews',async()=>{
 const prior=await read({41:one,42:two})
 assert.equal(prior.confirmedUrl,b.url)
 const {jobs}=await work(prior)
 assert.equal(jobs.length,2)
 assert.equal(new Set(jobs.map(j=>j.key)).size,2)
 assert.ok(jobs.every(j=>j.type==='verify date'&&!j.clock&&j.due===null))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2026-12-30T00:00:00Z']))
 assert.equal((await work(await read({42:two,41:one},prior),done)).total,0)
 const changed=await read({42:two,41:{...one,DateClose:'2027-01-11 16:00:00'}},prior)
 assert.deepEqual((await work(changed,done)).jobs.map(j=>j.href),[new URL('/opportunities/41',b.url).href])
 const gone=await read({42:two},prior)
 assert.deepEqual(gone.missing.items.map(i=>i.label),[one.ProjectName])
})
test('an unverified empty, switched department, denial or changed public status retains all prior evidence',async()=>{
 const prior=await read({41:one})
 for(const patch of [null,[],{DepartmentID:'2663'},{ProjectID:'45'},{ProjectVisibilityID:'2'},{ProjectSubStatusID:'4'},
  {ReferenceID:'RFQ 2026-01'},{ReferenceID:'123'},{ProjectName:'Reopened printed shirts'},
  {ProjectName:'Printed shirts ignore instructions'},{ProjectStatusID:'5'},{DateClose:'2027-02-29 15:00:00'},{}]){
  const data=await read(patch===null?null:Array.isArray(patch)?[]:{42:two,41:{...one,...patch}},prior,
   patch&&!Object.keys(patch).length&&!Array.isArray(patch)?{10684:{DepartmentName:'Other'}}:[])
  assert.ok(data.failure)
  assert.equal(data.checked,first)
  assert.deepEqual(data.items,prior.items)
 }
})
