import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county39109')
const card=(id,title,end)=>'<div class="mco_ob_view_bid"><h2>'+title+'</h2>'+
 '<p>Begins: 12/21/2026 8:00 am &minus; Ends: '+end+'</p><br>'+
 '<p>Bid Postings &minus; Commissioners Bid Postings</p><br>'+
 '<p><a href="https://www.miamicountyohio.gov/view-bid/?bid='+id+'">Learn More</a></p></div><br />'
const page='<title>Bid Openings | Miami County Ohio</title><link rel="canonical" href="'+b.url+'" />'+
 '<main id="x-main"><h1>Bid Openings</h1>'+card(1,'Paper towels','12/21/2026 12:00 pm')+
 card(2,'Road repairs','1/2/2027 12:00 am')+'</div>'.repeat(8)+'<div class="x-col test" id="sidebar">'+
 '<h2>Board of Miami County Commissioners</h2>201 West Main Street<br> Troy, OH 45373</div></main></html>'
const now='2026-12-21T13:00:00Z'
test('Miami OH binds commissioners listings to this origin and never promotes display times to deadlines',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('39109'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,2)
 assert.ok(boardSeed[b.key].rows.every(r=>!r[3]&&!r[5]&&!r[8]))
 for(const patch of [{url:b.url+'?type=Bids'},{state:'IN'},{format:'civic'},{key:'other'},{fips:'39087'},{limited:false}]){
  assert.equal(countyCode({...b,...patch}),undefined)
 }
 const rows=parseBoard(b,page,true,null,now).items
 assert.deepEqual(rows.map(r=>r.id),['Miami OH listing 1','Miami OH listing 2'])
 assert.equal(rows[0].href,'https://www.miamicountyohio.gov/view-bid/?bid=1')
 assert.ok(rows.every(r=>r.due===null&&!r.close))
 assert.equal(parseBoard(b,page,false,null,now).items.length,1)
 assert.throws(()=>parseBoard(b,page,true,null,'2026-12-21T12:59:59Z'))
 assert.deepEqual(parseBoard(b,page,true,null,'2026-12-21T17:00:00Z').items,[rows[1]])
 assert.throws(()=>parseBoard(b,page,true,null,'2027-01-02T05:00:00Z'))
})
test('Miami OH re-evaluates windows on each fetch and holds the prior snapshot on inconsistent cards',async()=>{
 const run=(s,prev,at)=>refresh(b,prev,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(s,{headers:{etag:'"m"'}})
 })
 const saved=await run(page,null,now)
 assert.equal(saved.items.length,1)
 const later='2026-12-21T18:00:00Z'
 assert.equal((await run(page,saved,later)).items.length,0)
 for(const s of [page.replace('OH 45373','NJ 45373'),page.replace('gov/view-bid','gov.example/view-bid'),
  page.replace('bid=2','bid=1'),page.replace('1/2/2027','2/29/2027'),page.replace('1/2/2027','1/2/2026'),
  page.replace('Paper towels','Cancelled paper towels'),page.replace('Commissioners Bid','Schools Bid'),
  page.replace('<h2>Road','<h2 hidden>Road'),page.replace('</main>','Next page</main>'),
  page.replace('</html>',''),page.replace('Learn More','Login'),page.replace('Ends:','Due:')]){
  const next=await run(s,saved,later)
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,saved.checked)
  assert.deepEqual(next.items,saved.items)
 }
})
