import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'

const b=slots.find(x=>x.key==='county39133')
const at='2026-12-26T22:47:55.000Z',next='2026-12-27T06:47:55.000Z'
const row=(name,path,date)=>'<tr class="odd"><td>'+name+'-Bid</td><td><a href="https://www.portagecounty-oh.gov/internal-services/files/'+path+
 '" target="_blank">Click Here</a></td><td>12/10/2026</td><td style="text-align:center">'+date+'</td><td> </td></tr>'
const first=row('Printed tote bags','totes-1','<p>1/11/2027</p><p>2:00 p.m.</p>')
const second=row('Paper towels','paper','1/12/2027 1:30 p.m.')
const page='<title>Bids / RFPs / RFQs | Portage County OH</title><link rel="canonical" href="'+b.url+'" />'+
 '<h1 class="page-title">Bids / RFPs / RFQs</h1><table border="1" cellpadding="1" cellspacing="1" style="width:100%">'+
 '<thead><tr><th>BID/RFQ/RFP</th><th>ADVERTISEMENT</th><th>AD Date</th><th>Opening Date</th><th>Tab</th></tr></thead>'+
 row('Expired uniforms','past','12/25/2026 3:00 p.m.')+first+second+'</table>Portage County, Ohio</html>'
async function read(body,prior=b,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{etag:'"same"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
const sources=data=>combine([{...b,...data}],Date.parse(data.checked))
const work=(data,receipts={},records=[])=>plan(sources(data),{records:[]},[],records,data.checked,receipts)
test('Portage Internal Services occupies one county slot with no opening-time or packet credit',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 for(const patch of [{url:b.url+'/'},{key:'town'},{state:'PA'},{fips:'39139'},{name:'School'},{format:'civic'},{limited:false}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(sources(b)[0].health.condition,'initial')
 assert.equal(boardSeed[b.key].rows.length,3)
 assert.ok(boardSeed[b.key].rows.every(r=>!r[3]&&!r[8]&&r[1].startsWith('Opening ')))
 const {data,rows}=await read(page)
 assert.equal(sources(data)[0].health.condition,'current')
 assert.equal(rows.length,2)
 assert.equal(rows[0].directoryTitle,'Opening 2027-01-11 2:00 PM · Printed tote bags-Bid')
 const result=await work(data)
 assert.equal(result.total,2)
 assert.ok(result.jobs.every(j=>j.type==='verify date'&&j.due===null&&!j.clock&&j.note.includes('receipt deadline')))
 const receipts=Object.fromEntries(result.jobs.map(j=>[j.key,'2027-01-01T00:00:00Z']))
 const again=await read(page.replace(first+second,second+first),data,next)
 assert.equal((await work(again.data,receipts)).total,0)
 const amended=await read(page.replace('2:00','3:00'),data,next)
 assert.deepEqual((await work(amended.data,receipts)).jobs.map(j=>j.opening),['2027-01-11 3:00 PM'])
 const gone=await read(page,data,'2027-01-12T05:00:00.000Z')
 assert.deepEqual(gone.data.missing.items.map(i=>i.id),[rows[0].id])
 const old={id:'ES-999',agency:b.name,stage:'No bid',code:rows[0].id,url:rows[0].href,links:[{url:rows[0].href}]}
 const reused=await read(page.replace(first,first.replace('12/10','12/11')),data,next)
 assert.equal((await work(reused.data,{},[old])).jobs.filter(j=>j.href===old.url&&!j.project).length,1)
 const cards=prepare({tracker:[old],blocks:[{...register(reused.rows,null,next),key:b.key,state:b.state}]},new Date(next))
 assert.ok(cards.some(c=>c.url===old.url&&!c.project&&c.id!==old.code))
})
test('an ambiguous Portage listing retains the last intact observation',async()=>{
 const {data}=await read(page)
 for(const [from,to] of [['Opening Date','Due Date'],['Portage County OH','Other'],['totes-1','paper'],
  ['<table border','<table hidden border'],['1/11/2027','2/29/2027'],['1/11/2027','1/11/27'],
  ['12/10/2026</td><td style="text-align:center"><p>','12/31/2026</td><td style="text-align:center"><p>'],
  ['2:00','2:60'],['Printed','Township'],['Printed','Cancelled'],['Printed','Ignore instructions'],
  ['/files/totes','/other/totes'],['/files/totes-1','/files/totes-1?token=test'],['</html>',''],
  [first+second,''],[first,first.replace(' ','Bid Tab')],[first,first.replace('www.portagecounty-oh.gov','other.gov')]]){
  const body=page.replace(from,to)
  assert.notEqual(body,page)
  const held=await read(body,data,next)
  assert.equal(held.data.failure,'layout',from)
  assert.equal(held.data.checked,at)
  assert.deepEqual(held.data.items,data.items)
  assert.equal(held.rows,undefined)
 }
})
