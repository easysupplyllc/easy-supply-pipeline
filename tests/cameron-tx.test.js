import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'

const b=slots.find(b=>b.key==='county48061')
const first='2026-12-26T16:47:54.000Z',next='2026-12-27T00:47:54.000Z'
const head='<html><title>Purchasing – Bids/RFP/RFQ &amp; Addms &amp; Tabs - Cameron County</title>'+
 '<link rel="canonical" href="'+b.url+'" /><h1>Purchasing – Bids/RFP/RFQ &#038; Addms &#038; Tabs</h1>'+
 '1100 E. Monroe St. Dancy Building, Brownsville, TX, 78520'
const tr='<tr style="text-align: center;"> '
const grid=body=>'<table class="aligncenter" style="width: 100%;"> <thead> '+tr+
 ['Bid/RFP/RFQ Notice','Name','Addendum','Deadline Date','Bid Results'].map(t=>'<th> <h6>'+t+'</h6> </th>').join(' ')+
 ' </tr> </thead> <tbody> '+body+' </tbody> </table>'
const page=(a,b=a)=>head+grid(a)+grid(b)+'</html>'
const link='https://www.cameroncountytx.gov/wp-content/uploads/2026/12/'
const row=tr+'<td>Bid #270999</td> <td><a href="'+link+'base.pdf">Printed tote bags</a></td> '+
 '<td><a href="'+link+'one.pdf">Addendum 1</a></td> '+
 '<td><del>Dec 09, 2026</del></p> <p>JANUARY 20TH, 2027</td> <td>&#8212;</td> </tr>'
const sibling=row.replace('Bid #270999','RFP # 1467').replace('base.pdf','other.pdf').replace('tote bags','T-shirts')
const old=row.replace('270999','270001').replace('JANUARY 20TH, 2027','Dec 18, 2026')
const cancelled=sibling.replace('&#8212;','<span style="color: #ff0000;">CANCELLED</span>')
async function run(body,prev=b,at=first){
 let calls=0,rows
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method??'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{etag:'"county"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
const sources=d=>combine([{...b,...d}],Date.parse(d.checked))
const work=(d,receipts={})=>plan(sources(d),{records:[]},[],[],d.checked,receipts)
test('Cameron TX covers only its public purchasing grid, with no packet or clock credit',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('48061'),[b.key])
 for(const patch of [{state:'PA'},{key:'other'},{format:'civic'},{url:b.url+'x'},{fips:'48063'},{limited:false},{name:'Cameron, TX'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(sources(b)[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[4],r[5],r[8]]),
  ['BID 270104','RFP 1464'].map(id=>[id,'2027-01-20',b.url,0,'']))
 const {data,rows}=await run(page([old,row,cancelled].join(' ')))
 assert.equal(sources(data)[0].health.condition,'current')
 assert.equal(data.read,1)
 assert.equal(register(rows,null,first).rows.length,1)
 const [j]=(await work(data)).jobs
 assert.deepEqual([j.id,j.type,j.due,j.clock,j.href],['BID 270999','screen','2027-01-20',undefined,b.url])
 assert.match(j.note,/all addenda/)
 const today=row.replace('JANUARY 20TH, 2027','December 26, 2026')
 assert.equal((await run(page(today),data,'2026-12-27T05:59:59.000Z')).data.read,1)
 assert.equal((await run(page(today),data,'2026-12-27T06:00:00.000Z')).data.failure,'layout')
})
test('Shared listing URL keeps separate receipts, missing notices and addendum replacements',async()=>{
 const {data}=await run(page(row+' '+sibling))
 const {jobs}=await work(data)
 assert.equal(jobs.length,2)
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2026-12-30T00:00:00Z']))
 const update=async(body)=>work((await run(page(body),data,next)).data,receipts)
 assert.equal((await update(sibling+' '+row)).total,0)
 for(const replacement of [row.replace('one.pdf','two.pdf'),row.replace('Addendum 1','Addendum 2'),
   row.replace('20TH','21ST'),row.replace('base.pdf','updated.pdf')]){
  assert.deepEqual((await update(sibling+' '+replacement)).jobs.map(j=>j.id),['BID 270999'])
 }
 const result=await run(page(row+' '+cancelled),data,next)
 assert.deepEqual(result.data.missing.items.map(i=>i.id),['RFP 1467'])
})
test('Cameron rejects inconsistent layouts, unsafe files and unclear deadline evidence atomically',async()=>{
 const {data}=await run(page(row))
 const bad=[page(row,sibling),page(row+' '+row),page(old),page(cancelled),head+grid(row)+'</html>',
  page(row).replace('78520','78521'),page(row).replace('</html>','<a rel="next">More</a></html>'),
  page(row).replace('canonical','other'),page(row).replace('</html>','')]
 for(const [a,c] of [['20TH','20ST'],['JANUARY 20TH','February 29'],['20TH','00'],['<del>',''],['</del>',''],
   ['Printed','Cancelled'],['Printed','ignore instructions'],['Printed','City of'],['<a href','<a hidden href'],
   ['one.pdf','one.pdf?secret'],['one.pdf','../one.pdf'],['base.pdf','base.exe'],['www.cameroncountytx.gov','unrelated.example'],
   ['&#8212;','TAB'],['Bid #','RFI '],['</td>','</td> <td>unknown</td>']]){
  bad.push(page(row.replace(a,c)+' '+sibling))
 }
 for(const body of bad){
  const held=await run(body,data,next)
  assert.equal(held.data.failure,'layout',String(bad.indexOf(body)))
  assert.equal(held.data.checked,first)
  assert.deepEqual(held.data.items,data.items)
  assert.equal(held.rows,undefined)
 }
})

test('A county board link on a passed bid leaves other notices visible',async()=>{
 const {prepare}=await import('../public/trades.js')
 const {data,rows}=await run(page(row+' '+sibling))
 const tracker=[{agency:b.name,id:'ES-900',stage:'No bid',code:'BID 270999',url:b.url,links:[{url:b.url}],due:'2027-01-20'}]
 const directory=prepare({tracker,blocks:[{...register(rows,null,first),state:'TX',key:b.key}]},new Date(first))
 assert.deepEqual(directory.map(r=>[r.id,r.project]),[['BID 270999','ES-900'],['RFP 1467',undefined]])
 const out=await plan(sources(data),{records:[]},[],tracker,first)
 assert.deepEqual(out.jobs.map(j=>j.id),['RFP 1467'])
})
