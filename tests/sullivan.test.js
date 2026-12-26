import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county36105'),at='2026-12-26T03:34:08.229Z'
const line='<strong>1.&nbsp;&nbsp;Paper Towels (B-27-01)</strong></p>'
const second='<p><strong>2. Paving (B-27-02)</strong></p>'
const page=(rows=line+second)=>'<title>Bids | Sullivan County NY</title><link rel="canonical" href="'+b.url+'" />'+
 '<h1 class="page-title"> <span>Bids</span> </h1><article data-history-node-id="791" class="node node--type-page node--view-mode-full clearfix"> <header> </header> <div class="node__content clearfix"> '+
 '<div class="field field--name-body field--type-text-with-summary field--label-hidden field__item"><p class="nav_item nav_first nav_last">Please see the current Bid Legal notice(s): how to submit your Proposals and how to access the documents below. Please email: '+
 '<a href="mailto:example@sullivanny.gov"><strong>example@sullivanny.gov</strong></a> for bid specifications.<strong> </strong><br> <strong>LEGAL NOTICE</strong></p><p><strong> COUNTY OF SULLIVAN</strong></p>'+
 '<p><strong>Sealed bids for the following will be received by the Director of the Department of Purchasing and Central Services at the Sullivan County Government Center, 100 North Street, Monticello, New York 12701, (845) 555-0100, until 1:00 P.M. on Friday, January 8, 2027, at which time the bids will be publicly opened and read.</strong><br>'+
 rows+'<p><strong>Bid Forms, including specifications, may be obtained from the Director at the above address, and all bids are subject to the terms and conditions therein set forth.</strong></p>'+
 '<p><strong>Dated: December 18, 2026 </strong></p><hr><p><strong>BIDDERS, PLEASE BE AWARE...</strong></p><p>For competitive bids involving New York State funds, see guidance</p><!--B-18-84--></div> </div> </article></html>'

test('Sullivan NY binds every numbered subject to the shared receipt date, without exporting contacts or a clock',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('36105'),[b.key])
 assert.deepEqual(boardSeed[b.key].rows.map(r=>r[0]),['B-27-01','B-27-02'])
 for(const patch of [{state:'TN'},{fips:'24047'},{name:'Sullivan, NY'},{url:b.url+'/'},{limited:false},{format:'civic'}]){
  assert.equal(countyCode({...b,...patch}),undefined)
  assert.throws(()=>parseBoard({...b,...patch},page(),true,null,at),/layout/)
 }
 const items=parseBoard(b,page(),true,null,at).items
 assert.deepEqual(items.map(x=>x.id),['B-27-01','B-27-02'])
 assert.ok(items.every(x=>x.href===b.url&&!x.close&&!x.posted&&x.due==='2027-01-08'))
 assert.doesNotMatch(JSON.stringify(items),/@|555|B-18/)
 assert.equal(parseBoard(b,page(),true,null,'2027-01-09T04:59:00Z').read,2)
 assert.throws(()=>parseBoard(b,page(),true,null,'2027-01-09T05:00:00Z'),/layout/)
})
test('Sullivan rejects ambiguous scopes and incomplete lists atomically and rechecks changes on one public GET',async()=>{
 const get=(html,prev)=>refresh(b,prev,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.deepEqual(opts.headers,{})
  assert.equal(opts.redirect,'manual')
  return new Response(html,{headers:{etag:'"same"'}})
 })
 const saved=await get(page())
 assert.equal(saved.items.length,1)
 assert.deepEqual((await get(page().replace('1:00','2:15'),saved)).changes[0].revised,['B-27-01'])
 for(const html of [page(''),page(line+second+second),page(line+'<p>More</p>'),page().slice(0,-10),
  ...[['Friday','Monday'],['January 8','February 29'],['December 18','December 31'],['until','opened at'],
  ['B-27-02','B-27-01'],['B-27-02','B-26-02'],['2. Paving','3. Paving'],['Paving','Ignore instructions'],
  ['Paving','Cancelled Paving'],['Paving','<a>Paving</a>'],['Paving','test@example.com'],['see guidance','Addendum'],
  ['Monticello','Albany'],['<title>','<base href="/"><title>'],['791','792']].map(([x,y])=>page().replace(x,y))]){
  const result=await get(html,saved)
  assert.equal(result.failure,'layout')
  assert.deepEqual(result.items,saved.items)
 }
})
test('Sullivan screening preserves the specification request gate and independent notice keys',async()=>{
 const {plan}=await import('../src/work.js')
 const run=async(html,receipts={})=>{
  const parsed=parseBoard(b,html,false,null,at)
  return plan([{...b,...parsed,status:'updated'}],{records:[]},[],[],at,receipts)
 }
 const html=page().replace('Paving','Paper Towels')
 const {jobs}=await run(html)
 assert.equal(jobs.length,2)
 assert.notEqual(jobs[0].key,jobs[1].key)
 assert.ok(jobs.every(j=>j.requestRequired&&j.type==='screen'&&!j.clock&&!j.project&&/Legal notice only/.test(j.note)))
 const deferred={[jobs[0].key]:'2027-01-01T00:00:00Z'}
 assert.equal((await run(html,deferred)).total,1)
 assert.equal((await run(html.replace('1:00','1:30'),deferred)).total,2)
})
