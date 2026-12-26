import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'

const b=slots.find(r=>r.key==='county12015')
const first='2026-12-26T23:47:55.000Z',second='2026-12-27T07:47:55.000Z'
const link=(n,kind='D')=>'<a href=\'/ContractsCatalogs/ShowDoc/'+n+'?tp='+kind+'\' TARGET="_blank" >'+n+'</a>'
const due=t=>'/Date('+Date.parse(t)+')/'
function entry(id,cid){
 const n='27'+id
 return {FileNo:'27-'+id,FileNumber10:'20270'+id,cid,Description:'Forestry Compliant Boots',Type:'Bid',
  ContractSpecialist:'example@example.org',DueDate:due('2027-01-05T19:00Z'),AdNo:link(n+1),PackNo:link(n+2),
  NotNo:link(n+3),Addendum:null,RecNo:null,SignNo:null,ResNo:null,DateCancelled:null,bcancelled:null,bAwarded:false}
}
const a=entry(111,123),other=entry(112,124)
const sources=d=>combine([{...b,...d}],Date.parse(d.checked))
async function read(entries,prev={...b,items:[]},at=first){
 let rows,calls=0
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  assert.deepEqual(opts.headers,{})
  return new Response(typeof entries==='string'?entries:JSON.stringify(entries),{headers:{'content-type':'application/json',etag:'"same"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {rows,data}
}
test('Charlotte catalog is limited to prospective notices, Eastern date only, without contacts or documents',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('12015'),[b.key])
 for(const patch of [{key:'x'},{limited:false},{fips:'12016'},{state:'GA'},{site:b.url},{url:b.site},{name:'Other'},{format:'civic'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(boardSeed[b.key].rows.length,10)
 assert.equal(sources(b)[0].health.condition,'initial')
 const past={...entry(110,122),DueDate:due('2026-12-26T04:59Z'),ResNo:'past'}
 const {data,rows}=await read([past,{...a,DueDate:due('2026-12-26T05:00Z')},other])
 assert.deepEqual(rows.map(i=>[i.id,i.due,i.close]),[['27-111','2026-12-26',undefined],['27-112','2027-01-05',undefined]])
 assert.deepEqual(rows[0].groups,['Workwear & safety'])
 assert.equal(sources(data)[0].health.condition,'current')
 assert.doesNotMatch(JSON.stringify({data,rows,b}),/@|ShowDoc|ContractSpecialist/)
})
test('Charlotte requires matching detail and number for history, rechecks only changed notices',async()=>{
 const {data,rows}=await read([a,other])
 const work=(d,tracker=[],done={})=>plan(sources(d),{records:[]},[],tracker,d.checked,done)
 const {jobs}=await work(data)
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>!j.clock&&j.note.includes('addendum')))
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-01T00:00:00Z']))
 const update=async patch=>work((await read([other,{...a,...patch}],data,second)).data,[],receipts)
 assert.equal((await update({})).total,0)
 for(const patch of [{Addendum:link('271116a','A')},{Type:'Quote'},{DueDate:due('2027-01-05T20:00Z')},{cid:125}])
  assert.deepEqual((await update(patch)).jobs.map(j=>j.id),[a.FileNo])
 for(const [code,url,n] of [[a.FileNo,rows[0].href,1],[a.FileNo,rows[1].href,2],['27-113',rows[0].href,2]]){
  const tracker=[{id:'ES-901',code,url,agency:b.name,links:[{url}],stage:'No bid'}]
  const cards=prepare({tracker,blocks:[{...register(rows,null,first),key:b.key,state:'FL'}]},new Date(first))
  assert.equal(cards.filter(i=>!i.project).length,n)
  assert.equal((await work(data,tracker)).total,n)
 }
})
test('Charlotte rejects incomplete or contradictory catalogs without losing the preceding capture',async()=>{
 const {data}=await read([a,other])
 const bad=[[],[a,a],[{...a,DueDate:due('2026-12-15T12:00Z')}],JSON.stringify([a]).replace('"cid":','"cid":9,"cid":')]
 for(const patch of [{FileNumber10:'20270001'},{cid:123},{Description:'contact@example.org'},{Description:'Awarded'},
  {Type:'Other'},{DueDate:'/Date(0000000000000)/'},{DateCancelled:'yesterday'},{bcancelled:true},{bAwarded:true},
  {ResNo:'results'},{SignNo:'signed'},{AdNo:a.AdNo},{PackNo:null},{Addendum:link('271126b','A')},{Addendum:'https://example.org'}])
  bad.push([a,{...other,...patch}])
 for(const [i,entries] of bad.entries()){
  const r=await read(entries,data,second)
  assert.equal(r.data.failure,'layout',String(i))
  assert.equal(r.rows,undefined)
  assert.equal(r.data.checked,first)
  assert.deepEqual(r.data.items,data.items)
 }
})
