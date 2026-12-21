import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {slots,boardSeed,refresh} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='county34007')
const at='2026-12-21T10:47:00.000Z'
const row=(n=1,code='BID# B1-27')=>`<tr class="even">
 <td>${code}</td><td><a href="/procurements/${n}">Paper bags &amp; boxes</a></td>
 <td>Camden County</td><td>Retail paper supplies<br /><br />
 <a href="/uploads/procurement/advertisement/${n}/notice.pdf" target="_blank">View Advertisement</a></td>
 <td>Bid</td><td>Open</td><!-- <td>12/04/26 10:30 AM</td> --><td>01/05/27  2:30 PM</td></tr>`
const page=body=>`<title>Camden County Purchasing Opportunities</title>
 <div class="dropdown"><span>Camden County</span><a href="?entity=Camden%20County">Camden County</a></div>
 <input name="search" value=""><section class="content"><table>
 <tr><th>#</th><th>Title</th><th>Entity</th><th>Description</th><th>Type</th><th>Status</th><th>Opening Date</th></tr>
 ${body}</table></section>`
test('Camden selects the county only and routes openings to independent deadline verification',async()=>{
 assert.deepEqual(countyFeeds.get('34007'),[b.key])
 for(const change of [{url:b.url.split('?')[0]},{state:'NC'},{fips:'34025'},{name:'Camden County College'},{limited:false}])
  assert.equal(countyCode({...b,...change}),undefined)
 const rows=boardSeed[b.key].rows
 assert.equal(rows.length,9)
 assert.ok(rows.every(r=>r[2]===b.name&&!r[3]&&!r[8]&&r[1].startsWith('Opening ')))
 const data=parseBoard(b,page(row()+row(2,'--')+row(3,'--')))
 assert.deepEqual(data.items.map(i=>i.id),['BID# B1-27','Camden listing 2','Camden listing 3'])
 const [item]=data.items
 assert.equal(item.href,'https://procurements.camdencounty.com/procurements/1')
 assert.equal(item.label,'Paper bags & boxes')
 assert.equal(item.due,null)
 const jobs=(await plan([{...b,...data,status:'updated'}],{records:[]},[],[],at)).jobs
 assert.equal(jobs.length,3)
 assert.ok(jobs.every(j=>j.type==='verify date'&&j.opening==='2027-01-05 2:30 PM'&&!j.due))
})
test('reject mixed buyers, unbound ads, broken dates, hidden scope changes and partial captures',()=>{
 const r=row(),s=page(r)
 for(const bad of [page(''),page(r+row(2)),page(r+row(1,'--')),page(r+'<tr></tr>'),s+'<div class="pagination">',
  s.replace('value=""','value="truck"'),s.replace('<span>Camden County','<span>All Entities'),
  s.replace('County</td>','County College</td>'),s.replace('Open<','Closed<'),s.replace('01/05','02/29'),
  s.replace('2:30','2:70'),s.replace('notice.pdf','../notice.pdf'),s.replace('advertisement/1','advertisement/2'),
  s.replace('/procurements/','//other.example/procurements/'),s.replace('Retail','cancelled'),s.replace('bags','user@example.org')])
  assert.throws(()=>parseBoard(b,bad),/layout/)
})
test('visible ad replacement triggers review and bad refresh preserves the prior listing',async()=>{
 const run=(html,prev,time)=>refresh(b,prev,time,(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.method,undefined)
  assert.equal(opts.redirect,'manual')
  return new Response(html)
 })
 const first=await run(page(row()),null,at)
 const second=await run(page(row().replace('notice.pdf','update.pdf')),first,'2026-12-21T18:47:00.000Z')
 assert.deepEqual(second.changes[0].revised,['BID# B1-27'])
 const failed=await run(page(''),second,'2026-12-22T02:47:00.000Z')
 assert.equal(failed.failure,'layout')
 assert.deepEqual(failed.items,second.items)
 assert.equal(failed.checked,second.checked)
})
