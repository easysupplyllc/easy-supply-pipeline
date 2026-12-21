import assert from 'node:assert/strict'
import test from 'node:test'
import {slots,boardSeed,refresh} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const b=slots.find(x=>x.key==='lapac')
const at='2026-12-21T15:45:31.000Z'
const sort=(key,name)=>'<th><a href="/osp/lapac/dspBid.cfm?search=department&amp;term=1&amp;order=ascending&amp;sort='+key+'">'+name+'</a></th>'
const header=sort('bidno','Bid Number')+'<th>Description</th><th>Date Issued</th>'+sort('opendate','Bid Open Date/Time')+'<th>Help</th>'
const start='<title>LaPAC Solicitations</title>Louisiana Procurement and Contract Network (LaPAC)'+
 '<h3>*** State Procurement ***</h3><table class="bid"><tr>'+header+'</tr>'
const end='</table></body></html>'
const rows='<tr class="oddRow"><td rowspan="2">3000011111</td><td class="txt">Bedding Items <br />'+
 '<strong>Original:</strong><a href="/osp/lapac/agency/pdf/9000000.pdf">3000011111</a></td>'+
 '<td>12/01/2026</td><td rowspan="2">12/22/2026 <br />10:00:00 AM CT</td><td rowspan="2">Help</td></tr>'+
 '<tr class="oddRow"><td class="txt">Schedule Change<br /><strong>Addendum 1:</strong>'+
 '<a href="/osp/lapac/agency/pdf/9000001-00.docx">3000011111-1</a></td><td>12/10/2026</td></tr>'
const page=start+rows+end
test('State procurement openings have no response clock and do not follow document links',()=>{
 verifyRotation(slots)
 const seed=boardSeed.lapac
 assert.equal(seed.rows.length,32)
 assert.equal(seed.rows.length,b.read)
 assert.ok(seed.rows.every(r=>!r[3]&&r[4]===b.url&&r[1].startsWith('Opening ')))
 assert.ok(!seed.rows.some(r=>r[0]==='3000026956'))
 const item=parseBoard(b,page).items[0]
 assert.equal(item.due,null)
 assert.equal(item.href,b.url)
 assert.equal(item.rev,'Opening 2026-12-22 · Addenda 1')
 const cancelled=rows.replaceAll('3000011111','3000011112').replaceAll('900000','900001').replace('Schedule Change','Cancel &amp; Rebid')
 assert.equal(parseBoard(b,start+rows+cancelled+end).read,1)
})
test('Department changes, malformed addenda, stale lists and ambiguous removals retain the register',async()=>{
 const old=await refresh(b,null,at,async()=>new Response(page,{headers:{etag:'"old"'}}))
 assert.equal(old.read,1)
 for(const damaged of [page.replace('term=1','term=9'),page.replace('State Procurement','Other'),
  page.replace('3000011111-1','3000011111-2'),page.replace('Addendum 1','Addendum 2'),
  page.replace('rowspan="2"','rowspan="3"'),page.replace('Schedule Change','Cancelled'),
  page.replace('12/10/2026','11/30/2026'),page.replace('12/22/2026','12/32/2026'),
  page.replace('12/22/2026','12/20/2026'),page.replace('/osp/lapac/agency','https://example.org'),
  page.replace('</html>',''),start+rows+rows+end]){
  let requests=0
  const next=await refresh(b,old,at,async(url,opt)=>{
   requests++
   assert.equal(url,b.url)
   assert.equal(opt.headers['If-None-Match'],undefined)
   return new Response(damaged)
  })
  assert.equal(requests,1)
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,old.items)
 }
 assert.throws(()=>parseBoard({...b,url:b.url+'0'},page))
})
