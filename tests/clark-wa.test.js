import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county53011')
const at='2026-12-21T16:00:00Z'
const row=i=>'<div class="views-row"><div class="views-field views-field-title bg-primary p-3 text-white mt-4 mb-3">'+
 '<strong class="field-content">'+(i?'Roadwork':'Paper towels')+'</strong></div>'+
 '<div class="views-field views-field-field-id-number ml-3"><div class="field-content"><strong>RFP Number:</strong> '+
 (900-i)+' </div></div><div class="views-field views-field-field-open-dates ml-3"><div class="field-content">'+
 '<strong>Release Date:</strong> Wednesday, December 2, 2026<br />'+
 '<strong>Closing Date:</strong> '+(i?'Wednesday, December 16, 2026':'Wednesday, January 6, 2027')+
 '</div></div><div><a href="https://example.org/">Workday</a></div></div>'
const page='<title>REQUEST for PROPOSAL | Clark County</title><link rel="canonical" href="'+b.url+'" />'+
 '<p>Clark County, WA is a local government agency</p>'+
 '<div class="view view-purchasing-items view-id-purchasing_items view-display-id-purchasing_item_rfp_embed js-view-dom-id-'+
 'a'.repeat(64)+'"><div class="view-content">'+Array.from({length:10},(_,i)=>row(i)).join('')+
 '</div><nav class="pager"><a href="?page=0" title="Current page" aria-current="page">1</a>'+
 '<a href="?page=1" title="Go to next page" rel="next">Next</a></nav></div></html>'
test('Clark WA samples ten county RFPs, keeps date-only fields and never follows embedded links',()=>{
 verifyRotation(slots)
 assert.equal(parseBoard(b,page,true,null,'2027-01-10T12:00:00Z').read,0)
 assert.throws(()=>parseBoard(b,page,true,null,'2027-05-10T12:00:00Z'),/layout/)
 assert.deepEqual(countyFeeds.get('53011'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,1)
 assert.equal(boardSeed[b.key].rows[0][8],'')
 for(const patch of [{state:'NV'},{limited:false},{url:b.url+'?page=1'},{fips:'53057'},{format:'civic'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 const data=parseBoard(b,page,true,null,at)
 assert.equal(data.read,1)
 const [item]=data.items
 assert.equal(item.href,b.url)
 assert.equal(item.id,'RFP 900')
 assert.equal(item.posted,'2026-12-02')
 assert.equal(item.due,'2027-01-06')
 assert.equal(item.close,undefined)
 assert.equal(parseBoard(b,page,true,null,'2027-01-07T07:59:59Z').read,1)
 assert.equal(parseBoard(b,page,true,null,'2027-01-07T08:00:00Z').read,0)
})
test('Clark WA rejects partial, stale-scope, reordered and contradictory samples before replacing data',async()=>{
 const run=(html,prev)=>refresh(b,prev,prev?'2026-12-21T17:00:00Z':at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.deepEqual(opts.headers,{})
  assert.equal(opts.redirect,'manual')
  return new Response(html,{headers:{etag:'"a"'}})
 })
 const saved=await run(page)
 assert.equal(saved.items.length,1)
 for(const bad of [page.replace(row(9),''),page.replace('899','900'),page.replace('page=0','page=4'),
  page.replace('January 6','January 7'),page.replace('January 6','February 29'),
  page.replace('December 2','November 25'),page.replace('Closing Date','Opening Date'),
  page.replace('Paper towels','Cancelled'),page.replace('Clark County, WA','Clark County, NV'),
  page.replace('Paper towels','Paper towels <strong>Closing Date:</strong>'),
  page.replace('</html>',''),page.replace('rfp_embed','bid_embed')]){
  const next=await run(bad,saved)
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,saved.checked)
  assert.deepEqual(next.items,saved.items)
 }
})

test('Clark exposes a bounded reason only for its paired parser attempt, with no partial register',async()=>{
 const {combine}=await import('../src/network.js')
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const tick='2026-12-29T16:47:00.000Z',attempt='2026-12-29T16:47:55.010Z'
 const report=(r,details=true)=>combine([{...b,...r}],Date.parse(r.attempted),details)[0]
 const logs=[]
 const run=(old,html,when=attempt)=>refresh(b,old,when,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.deepEqual(opts.headers,{})
  return new Response(html,{status:html?200:503,headers:{'content-type':'text/html'}})
 },items=>logs.push(items))
 const saved=await run(null,page,'2026-12-29T08:47:54.000Z')
 const before=report(saved)
 assert.equal(before.health.nextCheck,tick)
 assert.equal(logs.pop().length,1)
 for(const [reason,damaged] of [
  ['identity',page.replace('Clark County, WA','Clark County, NV')],
  ['pager',page.replace('page=1','page=2')],
  ['view',page.replace('rfp_embed','bid_embed')],
  ['card count',page.replace(row(9),'')],
  ['field count',page.replace('Closing Date:','Opening Date:')],
  ['heading',page.replace('891','untrusted')],
  ['dates',page.replace('Wednesday, January 6, 2027','untrusted')],
  ['structure',page.replace('</div></div></div><nav','</div></div><nav')],
  ['duplicate',page.replace('891','900')],
  ['calendar',page.replace('January 6','January 7')],
  ['order',page.replace('December 2','November 25')],
  ['title',page.replace('Paper towels','untrusted@example.org')],
  ['status',page.replace('Paper towels','Withdrawn untrusted')],
  ['length',page.replace('Paper towels','x'.repeat(150))],
  ['freshness',page.replaceAll('Wednesday, December 2, 2026','Monday, June 1, 2026')
   .replaceAll('Wednesday, December 16, 2026','Friday, June 12, 2026')
   .replace('Wednesday, January 6, 2027','Friday, June 12, 2026')]
 ]){
  const failure=await run(saved,damaged)
  assert.deepEqual([failure.failure,failure.clarkCheck,logs.length],['layout',reason,0])
  assert.equal(failure.checked,saved.checked)
  assert.deepEqual(failure.items,saved.items)
  assert.equal(report(failure,false).clarkCheck,undefined)
  assert.equal(report({...failure,clarkCheck:undefined}).clarkCheck,undefined)
  assert.equal(report({...failure,clarkCheck:'untrusted'}).clarkCheck,'unclassified')
  const row=report(failure)
  const audit=patch=>auditTick(tick,[before],[{...row,...patch}])
  assert.equal(audit({}).failed[0].clarkCheck,reason)
  assert.doesNotMatch(JSON.stringify([failure,audit({})]),/untrusted|example.org/)
  for(const patch of [{clarkCheck:'unknown'},{skagitCheck:'title'},
   {failuresByPage:[{...row.failuresByPage[0],lastAttempt:tick}]},
   {failuresByPage:[{...row.failuresByPage[0],diagnostic:{stage:'headers',page:1,status:200}}]}])
   assert.throws(()=>audit(patch),/Unpaired/)
 }
 const failure=await run(saved,page.replace('891','900'))
 const offline=await run(failure,null,'2026-12-30T00:47:54.000Z')
 assert.equal(report(offline).clarkCheck,undefined)
 const restored=await run(offline,page,'2026-12-30T08:47:54.000Z')
 assert.equal(report(restored).clarkCheck,undefined)
 assert.deepEqual(logs.pop().map(x=>[x.id,x.due]),[['RFP 900','2027-01-06']])
})
