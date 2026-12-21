import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county53057')
const root=new URL(b.url).pathname+'2026-archive/'
const row=(path,label,due,updated='')=>'<tr><td><p><a href="'+path+'"><strong>'+label+
 '</strong></a></p></td><td>12/4/26</td><td>'+due+'</td><td>'+updated+'</td></tr>'
const card=row(root+'towels/','Roster only paper towels','12/21/26')
const page='<title>Requests for Proposals | Skagit County</title><link rel="canonical" href="'+b.url+'" />'+
 '<main id="site-content" tabindex="-1"><h1 class="heading main base-heading">Requests for Proposals</h1>'+
 '<table class="table1"><tbody><tr><th>Title</th><th>Posted Date</th><th>Closing Date</th><th>Updated</th></tr>'+
 row('/services/public-health/community-services/home/','Program (NOFA)','2/5/2027')+card+
 row(root+'repairs/','Pavement repairs','01/03/2027')+
 row(root+'soap/','Soap','12/10/26','<a href="/media/results.pdf">Results</a>')+
 '</tbody></table></main>Mount Vernon, WA 98273</html>'
const at='2026-12-22T07:59:00Z'
test('Skagit monitors the direct RFP table, excluding grants and past results, with no inferred clock',()=>{
 verifyRotation(slots)
 assert.equal(parseBoard(b,page,true,null,'2027-01-10T12:00:00Z').read,0)
 assert.throws(()=>parseBoard(b,page,true,null,'2027-05-10T12:00:00Z'),/layout/)
 assert.deepEqual(countyFeeds.get('53057'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,2)
 assert.ok(boardSeed[b.key].rows.every(r=>r[4].startsWith(b.url)&&r[7]&&!r[8]))
 for(const patch of [{state:'OR'},{url:b.url+'archive/'},{name:'Other County, WA'},{key:'county53001'},
  {fips:'53001'},{limited:false},{format:'civic'}])assert.equal(countyCode({...b,...patch}),undefined)
 const rows=parseBoard(b,page,true,null,at).items
 assert.deepEqual(rows.map(x=>x.due),['2026-12-21','2027-01-03'])
 assert.equal(rows[0].href,b.url+'2026-archive/towels/')
 assert.equal(rows[0].label,'Roster only paper towels')
 assert.equal(rows[0].posted,'2026-12-04')
 assert.equal(rows[0].close,undefined)
 assert.equal(parseBoard(b,page,true,null,'2026-12-22T08:00:00Z').read,1)
})
test('Skagit rechecks Pacific date on refresh, retaining earlier rows on layout or scope failure',async()=>{
 const run=(s,prev,time)=>refresh(b,prev,time,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(s,{headers:{etag:'"sk"'}})
 })
 const saved=await run(page,null,at)
 assert.equal(saved.items.length,1)
 const later='2026-12-22T08:01:00Z'
 assert.equal((await run(page,saved,later)).items.length,0)
 for(const bad of [page.replace(card,card+card),page.replace('98273','98274'),
  page.replace(root,'//other.gov/'),page.replace('12/21/26','2/29/27'),page.replace('01/03/2027','1/3/26'),
  page.replace('Closing Date','Opening Date'),page.replace('Roster only','Withdrawn'),
  page.replace('12/21/26</td><td>','12/21/26</td><td><a href="/file">Results</a>'),
  page.replace('Roster only','Prompt'),page.replace('<tr>','<tr hidden>'),
  page.replace('</main>','Next page</main>'),page.replace('</html>',''),page.replace('NOFA','Supplies')]){
  const next=await run(bad,saved,'2026-12-22T07:59:45Z')
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,saved.checked)
  assert.deepEqual(next.items,saved.items)
 }
})
