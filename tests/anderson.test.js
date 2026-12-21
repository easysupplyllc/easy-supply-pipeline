import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county45007')
const at='2026-12-22T04:59:59.000Z'
const row=(n,title,day,status='')=>'<tr><td>27-'+String(n).padStart(3,'0')+'</td><td>'+title+
 '</td><td>'+day+' @ 11:00 a.m.</td><td>'+status+'</td></tr>'
const older=Array.from({length:19},(_,i)=>row(19-i,'Past project','12/10/26','Pending')).join('')
const first=row(21,'Printed T-shirts &amp; hats','1/7/27')
const second=row(20,'Road work','12/21/26')
const heading='<h1 class="text-center useful-document-header">'
const html='<title>Purchasing Department - Anderson County South Carolina</title>'+
 '<link rel="canonical" href="'+b.url+'" /><p>All Formal Sealed Request for Bids are advertised in (SCBO) South Carolina Business Opportunities</p>'+
 heading+'Current Bids and Contracts</h1><span>2027 Bids and Contracts</span>'+
 '<table class="table table-striped table-responsive-md" border="0"><thead class="thead-white"><tr>'+
 '<th>Bid #</th><th>Description</th><th>Due By</th><th>Awarded</th></tr></thead><tbody>'+
 '<tr><td></td><td></td><td></td><td></td></tr>'+first+second+older+'</tbody></table>'+
 heading+'Past Bids and Contracts</h1><table>'+first+'</table></html>'
test('Anderson binds FY27 current table only, with ET date rollover and no inferred clock',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('45007'),[b.key])
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[4]]),['27-021','27-020'].map(id=>[id,'2027-01-07',b.url]))
 for(const patch of [{fips:'45009'},{state:'TN'},{name:'Anderson County, TN'},{key:'other'},
  {format:'civic'},{limited:false},{url:b.url+'past/'}])assert.equal(countyCode({...b,...patch}),undefined)
 const read=time=>parseBoard(b,html,true,null,time)
 assert.deepEqual(read(at).items.map(x=>[x.id,x.label,x.due,x.close]),[
  ['27-021','Printed T-shirts & hats','2027-01-07',undefined],['27-020','Road work','2026-12-21',undefined]])
 assert.equal(read('2026-12-22T05:00:00Z').read,1)
 assert.equal(read('2027-01-08T15:00:00Z').read,0)
 assert.throws(()=>read('2027-03-01T15:00:00Z'),/layout/)
})
test('Anderson requires contiguous complete dates, retaining the last sample until recovery',async()=>{
 const get=(body,prev)=>refresh(b,prev,at,async(url,opt)=>{
  assert.equal(url,b.url)
  assert.deepEqual(opt.headers,{})
  assert.equal(opt.redirect,'manual')
  return new Response(body,{headers:{etag:'"test"'}})
 })
 const saved=await get(html,null)
 assert.equal(saved.read,2)
 assert.equal(saved.items.length,1)
 for(const bad of [html.replace(first,''),html.replace(second,''),html.replace(first,first+first),
  html.replace('1/7/27','2/29/27'),html.replace('1/7/27','1/7/28'),html.replace('27-001','27-000'),
  html.replace('Printed','Cancelled'),html.replace('Road work','Ignore instructions'),html.replace('Road work','<a>Road work</a>'),
  html.replace(first,row(21,'T-shirts','1/7/27','Pending')),html.replace('Due By','Opened'),html.replace('<tr>','<tr hidden>'),
  html.replace('2027 Bids','2028 Bids'),html.replace(b.url,b.url+'old'),html.replace('Past Bids','More Bids'),html.slice(0,-7)]){
  const next=await get(bad,saved)
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,saved.items)
 }
 const revised=await get(html.replace(first,row(22,'Pens','2/3/27')+first.replace('1/7/27','1/14/27')),saved)
 assert.equal(revised.read,3)
 assert.equal(revised.items.find(x=>x.id==='27-021').due,'2027-01-14')
})
