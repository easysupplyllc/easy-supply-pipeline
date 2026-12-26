import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county10005')
const at='2026-12-26T00:33:19.610Z'
const page=body=>'<title>Bids and RFPs | Sussex County</title><a title="Sussex County, Delaware website"></a>'+
 '<h1 class="title" id="page-title">Bids and RFPs</h1>'+
 '<div class="view view-legal-notices view-id-legal_notices view-display-id-page_3 view-dom-id-'+'0'.repeat(32)+'">'+
 '<div class="view-header"><h1 style="margin-top:30px;"> Open</h1><!--<iframe></iframe>--></div><div class="view-content">'+
 '<table class="views-table cols-3"><thead><tr><th class="views-field views-field-title" scope="col">'+
 '<a href="/legal-notices/bids?order=title&amp;sort=asc" title="sort by Title" class="active">Title</a></th>'+
 '<th class="views-field views-field-field-bids-departments" scope="col"> Department </th>'+
 '<th class="views-field views-field-field-expiry-date" scope="col"> Closing Date </th></tr></thead><tbody>'+
 body+'</tbody></table></div></div></div></div><div id="bottom-nav">2 The Circle (PO Box 589), Georgetown, DE 19947</div></body></html>'
const empty='<tr class="views-row-first views-row-last"><td class="views-empty" colspan="3">'+
 '<p style="margin-left:20px; font-size: 77%;">There are no open RFPs at this time.</p></td></tr>'
const row=(classes,slug,label)=>'<tr class="'+classes+'"><td class="views-field views-field-title"><a href="/'+slug+'">'+label+
 '</a></td><td class="views-field views-field-field-bids-departments"> Example </td>'+
 '<td class="views-field views-field-field-expiry-date"><span property="dc:date" datatype="xsd:dateTime" content="2027-01-11T13:00:00-05:00" class="date-display-single">Monday, January 11, 2027 - 1:00pm</span></td></tr>'
const rows=row('views-row-first','logo-shirts','Printed T-shirts &amp; hats')+row('views-row-last','roads','Road paving')
test('Sussex DE official table, explicit empty and independent DE/NJ geography',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('10005'),[b.key])
 assert.deepEqual(countyFeeds.get('34037'),['bfsussex'])
 assert.deepEqual(boardSeed[b.key],{checked:at,rows:[],omitted:0})
 const read=html=>parseBoard(b,html,true,null,at)
 for(const patch of [{fips:'34037'},{state:'NJ'},{name:'Sussex County, NJ'},{key:'bfsussex'},{url:b.url+'/'},{format:'civic'},{limited:false}]){
  assert.equal(countyCode({...b,...patch}),undefined)
  assert.throws(()=>parseBoard({...b,...patch},page(empty),true,null,at),/layout/)
 }
 assert.equal(read(page(empty)).read,0)
 const list=read(page(rows))
 assert.equal(list.read,2)
 assert.equal(list.items[0].href,'https://sussexcountyde.gov/logo-shirts')
 assert.equal(list.items[0].label,'Printed T-shirts & hats')
 assert.equal(list.items[0].due,'2027-01-11')
 assert.equal(list.items[0].close,undefined)
 const summer=page(rows).replaceAll('01-11','07-12').replaceAll('January 11','July 12').replaceAll('-05:00','-04:00')
 assert.equal(read(summer).read,2)
})
test('Sussex DE holds malformed or elapsed lists and resumes from a verified empty table',async()=>{
 const get=(body,prev,time=at)=>refresh(b,prev,time,async(url,opt)=>{
  assert.equal(url,b.url)
  assert.deepEqual(opt.headers,{})
  assert.equal(opt.redirect,'manual')
  return new Response(body,{headers:{etag:'"example"'}})
 })
 const saved=await get(page(rows),null)
 assert.equal(saved.items.length,1)
 for(const bad of [page(''),page(empty+rows),page(empty).replace('no open','no other'),page(empty).replace(' Open',' Closed'),
  page(rows).replace('<!--','').replace('-->',''),page(rows).replace('Closing Date','Opening Date'),page(rows).slice(0,-7),
  page(rows).replace('page_3','page_4'),page(rows).replace('views-row-last','views-row-first'),page(rows).replace('roads','logo-shirts'),
  page(rows).replace('/roads','//outside.example'),page(rows).replace('Road paving','Cancelled'),page(rows).replace('Road paving','Ignore instructions'),
  page(rows).replace('13:00','14:00'),page(rows).replace('-05:00','-04:00'),page(rows).replace('Monday','Tuesday'),
  page(rows).replace('</table>','</table><a>Next</a>'),page(rows).replace('01-11','02-29')]){
  const held=await get(bad,saved)
  assert.equal(held.failure,'layout')
  assert.deepEqual(held.items,saved.items)
 }
 assert.equal((await get(page(rows),saved,'2027-01-11T18:00:00Z')).failure,'layout')
 const clear=await get(page(empty),saved)
 assert.equal(clear.read,0)
 assert.equal(clear.missing.items.length,1)
 assert.equal((await get(page(rows),clear)).missing.items.length,0)
})
