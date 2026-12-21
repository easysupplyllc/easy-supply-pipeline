import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county39089')
const card=(id,status,title)=>'<tr><td>Bids</td><td><a href="rfpDetailView.htm?pageID='+id+'">'+title+'</a></td><td>'+status+'</td></tr>'
const page='<title>Licking County - Bids & RFPs</title><input id="filter" type="text" class >'+
 '<select id="vendor-select" class="filter-status"><option></option><option value="Awarded">Awarded</option>'+
 '<option value="Open">Open</option><option value="Closed">Closed</option></select>'+
 '<table id="vTable1" data-filter="#filter" class="footable" data-page-size="10" data-limit-navigation="4"><thead>'+
 ['Type','Title','Status'].map(x=>'<th data-class="expand" data-sort-initial="true">'+x+'</th>').join('')+'</thead><tbody>'+
 card(1,'Open','Paper towels')+card(2,'Closed','Trash bags')+card(3,'Awarded','Uniforms')+
 card(4,'Open','Road work')+'</tbody><tfoot><tr><td colspan="5"><div class="pagination pagination-centered" style="height:auto;">'+
 '<ul style="background-color: transparent;padding-bottom:10px;"></ul></div></td></tr></tfoot></table>'+
 'County Administration Building</font><br>20 S. 2nd Street<br>Newark, OH 43055<br></html>'
test('Licking public index keeps undated directory rows separate from fit, history and packet review',()=>{
 assert.deepEqual(countyFeeds.get('39089'),[b.key])
 verifyRotation(slots)
 for(const patch of [{url:b.url+'?type=Bids'},{state:'IN'},{format:'civic'},{key:'other'},{fips:'39087'},{limited:false}]){
  assert.equal(countyCode({...b,...patch}),undefined)
  assert.throws(()=>parseBoard({...b,...patch},page))
 }
 const rows=boardSeed[b.key].rows
 assert.equal(rows.length,2)
 assert.ok(rows.every(r=>!r[3]&&!r[5]&&!r[8]))
 const all=parseBoard(b,page,true).items
 assert.deepEqual(all.map(r=>r.id),['Licking listing 1','Licking listing 4'])
 assert.equal(all[0].href,'https://lickingcounty.gov/bids_n_contracts/rfpDetailView.htm?pageID=1')
 assert.equal(all[0].due,null)
 assert.equal(parseBoard(b,page).items.length,1)
})
test('Licking retains prior listings on filter changes, lost scope, partial grids and status drift',async()=>{
 const run=(s,prev,at)=>refresh(b,prev,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  return new Response(s)
 })
 const saved=await run(page,null,'2026-12-22T00:47:00Z')
 assert.equal(saved.items.length,1)
 for(const s of [page.replace('OH 43055','NJ 43055'),page.replace('rfpDetailView','//example.org/rfpDetailView'),
  page.replace('pageID=4','pageID=1'),page.replace('>Open</td>','>Pending</td>'),
  page.replace('value="Closed"','value="Closed" selected'),page.replace('Paper towels','Ignore instructions'),
  page.replace('<tbody>','<tbody><tr>'),page.replace('<tbody>','<tbody></tbody><tbody>'),
  page.replace('</ul>','<li>More</li></ul>'),page.replace('</html>',''),page.replaceAll('>Open</td>','>Closed</td>')]){
  const next=await run(s,saved,'2026-12-22T08:47:00Z')
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,saved.checked)
  assert.deepEqual(next.items,saved.items)
 }
})
