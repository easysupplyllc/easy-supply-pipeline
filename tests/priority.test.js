import test from 'node:test'
import assert from 'node:assert/strict'
import {priority} from '../src/priority.js'
import {plan} from '../src/work.js'
const day='2026-12-20', job={type:'screen',fit:50,feed:'buyer',due:'2027-01-20',key:'a'}
const entry={day,locator:'p. 1',sha256:'a'.repeat(64),packet:'retrieved',response:'electronic',units:5000,uom:'EA',delivery:'2027-05-01',friction:['bond','bond']}
const score=(override={},j={},status='updated')=>priority({...job,...j},status,day,{a:{...entry,...override}})
test('volume, route, delivery and burden are independent, no inferred quantities or fake slack',()=>{
 assert.equal(score().score,92)
 assert.equal(score({uom:'CS'}).score,82)
 assert.equal(score({delivery:'2027-02-30'}).score,82)
 assert.equal(score({delivery:'2027-01-25'}).score,64)
 assert.equal(score({response:'physical'}).score,57)
 assert.equal(score({packet:'restricted'}).score,46)
 assert.equal(score({}, {due:day}).factors.shortWindow,-15)
})
test('ignore stale, future, unproven, secondary and changed evidence',()=>{
 for(const e of [{day:'2026-12-13'},{day:'2026-12-21'},{sha256:''},{locator:''}]){
  assert.equal(score(e).score,50)
 }
 assert.equal(score({day:'2026-12-14'}).score,92)
 assert.equal(score({},{key:'b',label:'free electronic shipment 100000 units'}).score,50)
 assert.equal(score({},{feed:'gc'}).score,38)
 assert.equal(score({},{},'failed').score,30)
 for(const type of ['recheck','missing','verify date'])assert.equal(score({},{type}).score,50)
})
test('protect action tiers, preserve original fit and do not drop failed feeds',async()=>{
 const source=(key,status)=>({key,status,items:[{id:key,buyer:key,kind:'Solicitation',due:job.due,label:'Cases',groups:[]}]})
 const q=await plan([source('a','failed'),source('b','updated')],{records:[]},[],[
  {id:'ES-111',due:day+'T23:00',stage:'Preparing',links:[]}
 ],day+'T12:00:00Z')
 assert.deepEqual(q.jobs.map(j=>j.id||j.project),['ES-111','b','a'])
 assert.equal(q.jobs[1].fit,q.jobs[2].fit)
 assert.equal(q.jobs[1].screeningRank.score-q.jobs[2].screeningRank.score,20)
})
test('seeded, stale and unverified origin listings retain identity but need a fresh issuer check',async()=>{
 const source={key:'countyTest',status:'updated',items:[{id:'A',buyer:'Sample County',kind:'Solicitation',
  due:job.due,label:'Cleaning supplies',href:'https://example.gov/list',groups:['Cleaning supplies']}]}
 const queue=(patch,receipts)=>plan([{...source,...patch}],{records:[]},[],[],day+'T12:00:00Z',receipts)
 const current=(await queue({health:{condition:'current'},originVerified:true})).jobs[0]
 assert.equal(current.type,'screen')
 assert.deepEqual(current.screeningRank.factors,{})
 for(const patch of [{health:{condition:'initial',stale:false}},{health:{stale:true}},
  {health:{manualHold:true}},{originVerified:false}]){
  const q=await queue(patch)
  assert.equal(q.total,1)
  const [row]=q.jobs
  assert.equal(row.key,current.key)
  assert.equal(row.fit,current.fit)
  assert.equal(row.screeningRank.score,current.fit-20)
  assert.deepEqual(row.screeningRank.factors,{recheckFeed:-20})
  assert.equal((await queue(patch,{[current.key]:'2026-12-21T00:00:00Z'})).deferred,1)
 }
})
