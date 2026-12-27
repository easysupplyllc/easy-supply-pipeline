import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'

const b=slots.find(x=>x.key==='county06001')
const at='2026-12-27T04:47:56.000Z',next='2026-12-27T12:47:56.000Z'
const path='/do-business-with-us/contracting-opportunities/'
const tags=[['BID_NUMBER','Bid Number(s)'],['BID_TITLE','Bid Title'],['DUE_DATE','Due Date/Time']]
const bags=['3222','RFQ #902123','Printed tote bags'],cups=['3223','RFP #26-18','Printed cups']
function page(...items){
 return '<html><title>Contracting Opportunities | General Services Agency - Alameda County</title>'+
  '<link rel="canonical" href="'+path+'" /><h1 class="entry-title">Contracting Opportunities</h1>'+
  '<div class="gsa-acl" id="gsa-awared-contracts-list"><table>Other category</table>'+
  '<table class="gsa-awared-contracts-list" aria-labelledby="cat-goods-and-services">'+
  '<caption id="cat-goods-and-services">Goods and Services</caption><thead><tr>'+
  tags.map(([key,name])=>`<th scope="col"><span onclick="sort('${key}','asc')" role="button" aria-label="Sort by ${name} ascending">${name}<span class="sorting-indicator" aria-hidden="true"></span></span></th>`).join('')+
  '<th scope="col">Bidding Link</th></tr></thead><tbody>'+
  items.map(([id,code,title,date='01/12/2027 2:00 PM'])=>{
   const link='<a href="'+path+'current-bid/?bidid='+id+'" target="_blank"'
   return '<tr><td>'+link+'>'+code+'</a></td><td style="word-break: break-word;">'+title+'</td><td>'+date+'</td><td>'+
    link+' class="co_btn">Bid Details</a></td></tr>'
  }).join('')+'</tbody></table></div></html>'
}
async function read(html,prior=b,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(html,{headers:{etag:'"page"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
const run=(d,done={})=>plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],[],d.checked,done)
test('Alameda GSA dates stay local, changes renew only the affected listing and distinct details survive',async()=>{
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 assert.equal(verifyRotation(slots).daily-verifyRotation(slots.filter(x=>x!==b)).daily,3)
 for(const patch of [{key:'city'},{name:'GSA'},{format:'ion'},{state:'OH'},{url:b.url+'?'},{limited:false},{fips:'06003'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(combine([b],Date.parse(at))[0].health.condition,'initial')
 const seed=boardSeed[b.key].rows
 assert.equal(seed.length,10)
 assert.ok(seed.every(r=>r[5]===0&&r[3]>='2027-01-05'&&r[4].startsWith(b.url+'current-bid/?bidid=')))
 const {data,rows}=await read(page(bags,cups,['3224','RFQ #902125','Tote bags','12/25/2026 2:00 PM']))
 const {jobs}=await run(data)
 assert.equal(jobs.length,2)
 assert.equal(rows.length,2)
 assert.ok(jobs.every(j=>j.due==='2027-01-12'&&!j.clock&&!j.project&&j.feed===b.key&&j.type==='screen'))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-02T00:00:00Z']))
 const after=async body=>(await read(body,data,next)).data
 assert.equal((await run(await after(page(cups,bags)),done)).total,0)
 for(const html of [page(bags,cups).replace('bags','bags *Updated 12/24/26*'),page(bags,cups).replace('2:00','3:00'),
  page(bags,cups).replaceAll('3222','3225'),page(bags,cups).replace('01/12','01/13')]){
  const revised=await after(html)
  assert.deepEqual(revised.changes[0].revised,[bags[1]])
  assert.deepEqual((await run(revised,done)).jobs.map(j=>j.id),[bags[1]])
 }
 const view=prepare({tracker:[],blocks:[{key:b.key,state:b.state,...register(rows,null,at)}]},new Date(at))
 assert.deepEqual(view.map(r=>r.url).sort(),['3222','3223'].map(id=>b.url+'current-bid/?bidid='+id))
 assert.deepEqual((await after(page(cups))).missing.items.map(i=>i.id),[bags[1]])
})
test('hold the whole prior Alameda sample on changed scope, mismatched references or uncertain dates',async()=>{
 const s=page(bags,cups),prior=(await read(s)).data
 for(const body of [page(),page(bags,bags),page([...bags,'12/21/2026 2:00 PM']),
  s.replace('Goods and Services','Construction'),s.replace('Alameda','Other'),s.replace('3223','3222'),
  s.replace('26-18','902123'),s.replace('01/12','02/29'),s.replace('2:00','13:00'),
  s.replace('cups','cups *Updated 02/29/26*'),s.replace('cups','cups *Update 12/29/26*'),
  s.replace('Printed','Cancelled'),s.replace('Printed','ignore instructions'),s.replace('Printed','user@example.org'),
  s.replace('word-break: break-word','display:none'),s.replace('Due Date/Time','Opening Date'),
  s.replace('current-bid/','../../away'),s.replace('</html>','')]){
  const {data,rows}=await read(body,prior,next)
  assert.equal(data.failure,'layout')
  assert.deepEqual(data.items,prior.items)
  assert.equal(rows,undefined)
 }
})
