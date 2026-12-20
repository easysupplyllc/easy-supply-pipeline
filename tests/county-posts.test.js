import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyFeeds} from '../src/jurisdictions.js'
import {register} from '../src/register.js'

const dodge=slots.find(b=>b.format==='dodge'),scurry=slots.find(b=>b.format==='scurry')
const at='2026-12-20T15:00:00.000Z'
const card='<title>RFP - Dodge County, Wisconsin</title><div class="fsItemCount_1" data-board-id="17">'+
 '<article class="fsStyleAutoclear fsBoard-17 fsCategory-3" data-post-id="114">'+
 '<li class="fsCategory">Open</li><a class="fsPostLink" data-slug="rfp/post/paper" href="https://www.co.dodge.wi.gov/p-clone/~board/rfp/post/paper">Copy paper</a>'+
 '<div class="fsSummary">RFB Number: #12-99<br />Start Date: 12/17/2026<br />Close Date: 1/5/2027 11:30 am</div></article></div>'
const texas='<title>County Bids | Scurry County, Texas</title><span class="Pagename">County Bids</span><div class="eztext_area"><ul>'+
 '<li><a href="/upload/page/0083/PAPER.doc">NOTICE TO BIDDERS OF SCURRY COUNTY&rsquo;S INTENTION TO RECEIVE BID PROPOSALS TO CONSIDER PURCHASE OF COPY PAPER.</a>&nbsp;'+
 "Scurry County Commissioners' Court will receive bids until <strong>TUESDAY, JANUARY 26</strong>, 2027, at 10:00 A.M.</li></ul></div>"
test('Dodge keeps explicit status, detail identity, start and local close in one card',async()=>{
 assert.deepEqual(countyFeeds.get('55027'),[dodge.key])
 const read=(html,last)=>refresh(dodge,last,at,async()=>new Response(html))
 const first=await read(card)
 assert.equal(first.confirmedUrl,dodge.url)
 assert.equal(first.items[0].posted,'2026-12-17')
 assert.equal(first.items[0].due,'2027-01-05')
 assert.equal(first.items[0].close,'11:30 am')
 const changed=await read(card.replace('11:30','11:00'),first)
 assert.deepEqual(changed.changes[0].revised,['#12-99'])
 for(const bad of ['Count_1','fsBoard-17','Open','Wisconsin','www.co.dodge.wi.gov','11:30','Close Date','1/5/2027']){
  const fail=await read(card.replace(bad,'changed'),first)
  assert.equal(fail.failure,'layout',bad)
  assert.deepEqual(fail.items,first.items)
 }
 assert.equal((await read(card.replace('Category-3','Category-5').replace('Open','Canceled'),first)).read,0)
})
test('Scurry limits discovery to purchases, validates the calendar and never exposes an attachment URL',()=>{
 assert.deepEqual(countyFeeds.get('48415'),[scurry.key])
 const [item]=parseBoard(scurry,texas).items
 assert.equal(item.due,'2027-01-26')
 assert.equal(item.href,scurry.url)
 assert.equal(item.close,'10:00 AM')
 assert.equal(parseBoard(scurry,texas.replace('TO CONSIDER PURCHASE OF','FOR THE SALE OF')).read,0)
 for(const bad of ['Scurry County, Texas','2027','TUESDAY','10:00','/upload/','until','JANUARY','<li>']){
  assert.throws(()=>parseBoard(scurry,texas.replace(bad,'changed')),/layout/)
 }
 assert.throws(()=>parseBoard(scurry,texas.replace('PAPER.doc','PAPER.doc?token=private')),/layout/)
 assert.equal(register([item],null,at).rows[0][8],'10:00 AM')
})
test('limited county seeds include only the five open buying notices, all outside fit',()=>{
 for(const [b,n] of [[dodge,1],[scurry,4]]){
  assert.equal(b.limited,true)
  assert.equal(b.items.length,0)
  assert.equal(boardSeed[b.key].rows.length,n)
  assert.ok(boardSeed[b.key].rows.every(r=>!r[5]&&r[8]&&!/SCRAP METAL/.test(r[1])))
 }
})
test('Salem ignores expired Current entries in New Jersey time without persisting sessions',async()=>{
 const b=slots.find(x=>x.format==='salem')
 assert.deepEqual(countyFeeds.get('34033'),[b.key])
 const page='<title>Purchasing Portal</title><h3>Search Results</h3><input class="base_url" value="https://salempurchasing.org/">'+
  '<table id="example"><thead># Status Title Posted Date Due Commodity</thead><tbody>'+
  '<tr class="pointer"><td nowrap><a href="/bids/view?rfp_session=20261118120000">26-01</a></td>'+
  '<td>Current</td><td>Copy paper</td><td>12/01/2026</td><td>12/20/2026</td><td>Ignored</td></tr></tbody></table>'
 const read=(at,last)=>refresh(b,last,at,async(url,o)=>{
  assert.equal(url,b.url)
  assert.deepEqual(o.headers,{})
  return new Response(page,{headers:{etag:'"static"'}})
 })
 const initial=await read('2026-12-21T04:59:00Z')
 assert.equal(initial.read,1)
 assert.equal(initial.items[0].due,'2026-12-20')
 assert.equal(initial.items[0].href,b.url)
 assert.doesNotMatch(JSON.stringify([initial,boardSeed[b.key]]),/rfp_session|20261118120000|Ignored/)
 const expired=await read('2026-12-21T05:00:00Z',initial)
 assert.equal(expired.read,0)
 assert.equal(expired.failure,undefined)
 for(const bad of ['Current','rfp_session','12/20/2026','salempurchasing.org','Status Title','26-01','<tr']){
  assert.throws(()=>parseBoard(b,page.replace(bad,'changed')),/layout/)
 }
})
