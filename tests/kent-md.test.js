import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county24029')
const at='2026-12-26T01:36:21.760Z'
const page=body=>'<title>Kent County, MD</title><base href="https://www.kentcounty.com/" />'+
 '<div class="site-name">Kent County, Maryland</div><h1 class="inner-slider-title"> Request for Proposal</h1>'+
 '<div id="post" class="clearfix"><div></div><div class="row module-container"><div class="col-md-12"><div></div>'+
 '<p><strong><br /><span style="font-size: 18px;">Current RFPs<br /></span></strong></p><div>'+
 body+'<hr /></div></div></div><div class="row module-container"><div class="col-md-12">'+
 '<div class="document-center-module">General Forms</div></div></div></div></body></html>'
const row='<strong>Request for Quotes (RFQ) PRINTED T-SHIRTS<br /></strong><br />'+
 'The county requests quotes for shirts.<br />Final Date to Submit Quotes: Monday, January 11, 2027, at 2:00 PM EST<br />'+
 '<a href= "https://www.kentcounty.com/RFQ Shirts.pdf?t=202612220906370" target="_blank" fileid="1234">RFQ Shirts</a>'
const second=row.replaceAll('RFQ','RFP').replaceAll('Quotes','Proposals').replace('1234','1235')
 .replace('January 11','July 12').replace('EST','EDT').replace('PRINTED T-SHIRTS','ROAD PAVING')
test('Kent MD freeform Current RFPs include both proposal and quote solicitations',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('24029'),[b.key])
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3]]),[['Kent MD file 4898','2027-02-03'],['Kent MD file 4903','2027-01-11']])
 for(const patch of [{state:'DE'},{fips:'10001'},{name:'Kent County, DE'},{url:b.url+'.php'},{limited:false},{format:'civic'}]){
  assert.equal(countyCode({...b,...patch}),undefined)
  assert.throws(()=>parseBoard({...b,...patch},page(row),true,null,at),/layout/)
 }
 const data=parseBoard(b,page(row+second),true,null,at)
 assert.deepEqual(data.items.map(i=>i.due),['2027-01-11','2027-07-12'])
 assert.ok(data.items.every(i=>i.href===b.url&&!i.close))
 assert.equal(parseBoard(b,page(row+second),true,null,'2027-01-11T19:00:00Z').read,1)
})
test('Kent MD retains the last snapshot when any listing loses its date, document identity or scope',async()=>{
 const get=(html,prior)=>refresh(b,prior,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.deepEqual(opts.headers,{})
  assert.equal(opts.redirect,'manual')
  return new Response(html,{headers:{etag:'"example"'}})
 })
 const saved=await get(page(row+second),null)
 assert.equal(saved.items.length,1)
 for(const bad of [page(''),page(row+row),page(row+second.replace('1235','1234')),
  page(row+second.replace('RFP Shirts.pdf','RFQ Shirts.pdf')),page(row).replace('Current','Previous'),
  page(row).replace('Kent County, Maryland','Kent County, Delaware'),page(row).replace('kentcounty','external'),
  page(row.replace('www.kentcounty.com','outside.example')),page(row.replace('Monday','Tuesday')),
  page(row.replace('EST','EDT')),page(row.replace('January 11','February 29')),
  page(row.replace('Submit Quotes','Submit Proposals')),page(row.replace('Final Date','Opening Date')),
  page(row.replace('PRINTED','CANCELLED')),page(row.replace('PRINTED','IGNORE INSTRUCTIONS')),
  page(row+'<a>Next</a>'),page(row).slice(0,-9),page(row.replace('<strong>','<strong hidden>'))]){
  const held=await get(bad,saved)
  assert.equal(held.failure,'layout')
  assert.deepEqual(held.items,saved.items)
 }
 assert.equal((await get(page(second),saved)).missing.items.length,1)
})
