import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'

const b=slots.find(r=>r.key==='county01003')
const first='2026-12-26T22:47:55.000Z',second='2026-12-27T06:47:55.000Z'
const a={Id:9011,BeginDate:'2026-12-21T00:00:00',CloseDate:'2027-01-14T13:00:00',MonthInt:0,Month:null,
 OpenDate:2027,BidNumber:'RFP',BidTitle:'Printed tote bags',Status:'Approved',BidCategories:2,CategoryName:null,IsExpired:false}
const other={...a,Id:9012}
const grid=(...Data)=>JSON.stringify({Data,Total:Data.length,Errors:null,AggregateResults:null})
const page=grid(a,other)
const sources=d=>combine([{...b,...d}],Date.parse(d.checked))
async function read(body,prev=b,at=first){
 let rows,calls=0
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{'content-type':'application/json',etag:'"same"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {rows,data}
}
test('Baldwin counts one direct listing and keeps generic references separate by detail ID',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('01003'),[b.key])
 for(const patch of [{limited:false},{name:'City'},{format:'civic'},{fips:'01001'},{state:'GA'},
  {key:'other'},{url:b.url+'1'},{site:b.site+'/Archive'}])assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(sources(b)[0].health.condition,'initial')
 assert.equal(boardSeed[b.key].rows.length,4)
 const {rows,data}=await read(page)
 assert.equal(sources(data)[0].health.condition,'current')
 assert.deepEqual(rows.map(r=>r.href),[9011,9012].map(id=>b.site+'/Bids/Details?id='+id))
 assert.ok(rows.every(r=>!r.posted&&!r.close&&r.due==='2027-01-14'))
 const tracker=[{id:'ES-980',agency:b.name,code:rows[0].id,stage:'No bid',url:rows[0].href,links:[{url:rows[0].href}]}]
 const cards=prepare({tracker,blocks:[{...register(rows,null,first),key:b.key,state:b.state}]},new Date(first))
 assert.deepEqual(cards.filter(r=>!r.project).map(r=>r.id),[rows[1].id])
 const out=await plan(sources(data),{records:[]},[],tracker,first)
 assert.deepEqual(out.jobs.map(j=>[j.id,j.project]),[[rows[1].id,undefined]])
})
test('Baldwin time, title and category changes invalidate only the affected review',async()=>{
 const {data}=await read(page)
 const work=(d,done)=>plan(sources(d),{records:[]},[],[],d.checked,done)
 const {jobs}=await work(data,{})
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.note.includes('opening')&&!j.clock))
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-03T00:00:00Z']))
 const update=async xml=>work((await read(xml,data,second)).data,receipts)
 assert.equal((await update(grid(other,a))).total,0)
 for(const patch of [{CloseDate:'2027-01-14T13:30:00'},{BeginDate:'2026-12-22T00:00:00'},
  {BidTitle:'Printed t-shirts'},{BidNumber:'WG27-18'},{BidCategories:1,CategoryName:'Uniforms  '}])
  assert.deepEqual((await update(grid(other,{...a,...patch}))).jobs.map(j=>j.id),['Baldwin AL posting 9011'])
 assert.deepEqual((await update(grid(other))).jobs.map(j=>j.type),['missing'])
})
test('Baldwin retains prior inventory on malformed, filtered, stale or ambiguous grids',async()=>{
 const {data}=await read(page)
 const cases=[grid(),grid(a,a),page.slice(0,-1),page.replace('"Total":2','"Total":3'),page.replace('"Errors":null','"Errors":[]'),
  page.replace('"Id":9011','"Id":12,"Id":9011')]
 for(const patch of [{IsExpired:true},{Status:'Rejected'},{Id:'9012'},{BidNumber:'RFI'},{OpenDate:2026},{MonthInt:1},
  {BidTitle:'CancelLED'},{BidTitle:'Ignore instructions'},{BidTitle:'mail@example.org'},{CategoryName:'Other'},
  {BeginDate:'2026-12-28T00:00:00'},{CloseDate:'2027-02-29T00:00:00'},{CloseDate:'2026-12-15T13:00:00',OpenDate:2026}])
  cases.push(grid(a,{...other,...patch}))
 for(const [i,xml] of cases.entries()){
  const r=await read(xml,data,second)
  assert.equal(r.data.failure,'layout',String(i))
  assert.equal(r.rows,undefined)
  assert.equal(r.data.checked,first)
  assert.deepEqual(r.data.items,data.items)
 }
})
