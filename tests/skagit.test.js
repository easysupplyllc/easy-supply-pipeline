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

test('Skagit diagnostics identify only the failing stage on a paired HTML attempt',async()=>{
 const {combine}=await import('../src/network.js')
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const tick='2026-12-22T07:47:00.000Z',time='2026-12-22T07:47:54.000Z'
 const run=(old,input,when=time)=>refresh(b,old,when,async()=>
  new Response(typeof input==='string'?input:null,{status:typeof input==='number'?input:200,headers:{'content-type':'text/html'}}))
 const saved=await run(null,page,'2026-12-21T23:47:54.000Z')
 const report=(result,details=true)=>combine([{...b,...result}],Date.parse(result.attempted),details)[0]
 const before=report(saved)
 assert.equal(before.health.nextCheck,tick)
 for(const [reason,damaged] of [
  ['page identity',page.replace('98273','98274')],
  ['page structure',page.replace('</main>','Next page</main>')],
  ['heading',page.replace('base-heading','heading-other')],
  ['table',page.replace('table1','table2')],
  ['columns',page.replace('Closing Date','Opening Date')],
  ['row structure',page.replace('12/21/26','undisclosed deadline')],
  ['dates',page.replace('12/21/26','2/29/27')],
  ['funding scope',page.replace('NOFA','untrusted')],
  ['archive link',page.replace(root,'//example.org/')],
  ['archive year',page.replace(root,root.replace('2026','2027'))],
  ['archive slug',page.replace('towels/','towels_2/')],
  ['archive suffix',page.replace('towels/','towels')],
  ['archive structure',page.replace(root,new URL(b.url).pathname)],
  ['archive structure',page.replace(root,b.url+'current/')],
  ['archive year',page.replace(root,b.url+'2027-archive/')],
  ['archive year',page.replace(root+'repairs/',b.url+'2028-archive/repairs/')],
  ['archive year',page.replace(root+'repairs/',b.url+'2027-archive/repairs/?wrong')],
  ['archive suffix',page.replace(root,b.url+'2026-archive/').replace('towels/','towels/?changed')],
  ['archive slug',page.replace(root,b.url+'2026-archive/../2026-archive/')],
  ['archive slug',page.replace(root,b.url+'2026-archive/%2e%2e/')],
  ['archive slug',page.replace(root,b.url+'2026-archive/#')],
  ['archive link',page.replace(root,b.url.replace('.gov/','.gov.example.org/')+'2026-archive/')],
  ['archive link',page.replace(root,b.url.replace('https:','http:')+'2026-archive/')],
  ['archive link',page.replace('/services/',new URL(b.url).origin+'/services/')],
  ['duplicate',page.replace(card,card+card.replace(root,b.url+'2026-archive/'))],
  ['duplicate',page.replace(root+'soap/',b.url+'2026-archive/towels/')],
  ['dates',page.replace(root,b.url+'2026-archive/').replace('12/21/26','2/29/27')],
  ['title',page.replace(root,b.url+'2026-archive/').replace('Roster only','Withdrawn')],
  ['archive link',page.replace(root,'https://example.org/'+root)],
  ['duplicate',page.replace(card,card+card)],
  ['current results',page.replace('12/21/26</td><td>','12/21/26</td><td><a href="/x">Results</a>')],
  ['title',page.replace('Roster only','Withdrawn untrusted')]
 ]){
  const failure=await run(saved,damaged)
  assert.equal(failure.failure,'layout')
  assert.deepEqual(failure.items,saved.items)
  assert.equal(failure.checked,saved.checked)
  assert.equal(report(failure,false).skagitCheck,undefined)
  const row=report(failure)
  assert.equal(row.skagitCheck,reason)
  const check=patch=>auditTick(tick,[before],[{...row,...patch}])
  assert.equal(check({}).failed[0].skagitCheck,reason)
  assert.doesNotMatch(JSON.stringify(check({})),/untrusted|undisclosed|example.org/)
  assert.equal(report({...failure,skagitCheck:'untrusted'}).skagitCheck,'unclassified')
  for(const patch of [{skagitCheck:'untrusted'},{civicCheck:'grid'},{rssCheck:'channel'},
    {failuresByPage:[{...row.failuresByPage[0],lastAttempt:tick}]},
    {failuresByPage:[{...row.failuresByPage[0],diagnostic:{page:1,stage:'headers',status:503}}]}])
   assert.throws(()=>check(patch),/Unpaired/)
  const offline=await run(failure,503,'2026-12-22T15:47:54.000Z')
  assert.equal(report(offline).skagitCheck,undefined)
  const restored=await run(offline,page,'2026-12-22T23:47:54.000Z')
  assert.equal(report(restored).skagitCheck,undefined)
  assert.equal(restored.failure,undefined)
 }
})

test('Skagit unifies issuer absolute and relative notices without resolving links or salvaging a partial table',async()=>{
 const absolute=b.url+'2026-archive/'
 const mixed=page.replace(root,absolute)
 const all=page.replaceAll(root,absolute)
 const expected=parseBoard(b,page,true,null,at)
 for(const html of [mixed,all]){
  assert.deepEqual(parseBoard(b,html,true,null,at),expected)
  assert.equal(parseBoard(b,html,true,null,'2027-01-10T12:00:00Z').read,0)
 }
 let requests=0
 const run=(prev,html,time)=>refresh(b,prev,time,async(url,opts)=>{
  requests++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  return new Response(html,{headers:{'content-type':'text/html'}})
 })
 const prior=await run(null,page,at)
 const update=all.replace('Roster only','New')
 const bad=await run(prior,update.replace('soap/','soap%2f/'),'2026-12-22T07:59:20Z')
 assert.equal(bad.skagitCheck,'archive slug')
 assert.equal(bad.checked,prior.checked)
 assert.deepEqual(bad.items,prior.items)
 const restored=await run(bad,update,'2026-12-22T07:59:50Z')
 assert.equal(requests,3)
 assert.equal(restored.failure,undefined)
 assert.equal(restored.skagitCheck,undefined)
 assert.equal(restored.items[0].href,prior.items[0].href)
 assert.equal(restored.items[0].label,'New paper towels')
})

test('Skagit accepts the adjacent closing archive without inferring posting, expiry or duplicate identity from the path',async()=>{
 const rollover=root.replace('2026','2027')+'repairs/'
 const revised=page.replace(root+'repairs/',rollover).replace('Pavement repairs','Printed tote bags')
 const absolute=revised.replace(rollover,b.url+'2027-archive/repairs/')
 const before='2027-01-04T07:59:59.999Z',after='2027-01-04T08:00:00.000Z'
 const get=(body,prior,when)=>refresh(b,prior,when,async url=>{
  assert.equal(url,b.url)
  return new Response(body,{headers:{'content-type':'text/html'}})
 })
 const prior=await get(page,null,at)
 const saved=await get(revised,prior,'2026-12-30T07:47:53Z')
 assert.equal(saved.failure,undefined)
 assert.equal(saved.items.length,1)
 const [item]=saved.items
 assert.deepEqual([item.id,item.posted,item.due,item.href,item.close],
  ['Skagit 2026 repairs','2026-12-04','2027-01-03',b.url+'2027-archive/repairs/',undefined])
 assert.deepEqual(parseBoard(b,absolute,true,null,before).items,saved.items)
 assert.equal(parseBoard(b,absolute,true,null,after).read,0)
 for(const invalid of [
  revised.replace('01/03/2027','01/03/2028').replace('2027-archive','2028-archive'),
  revised.replace('2027-archive','2025-archive'),
  revised.replace('repairs/','%2frepairs/'),absolute.replace('repairs/','../repairs/'),
  revised.replace('01/03/2027</td><td>','01/03/2027</td><td><a href="/result">Results</a>'),
  ...[root+'repairs/',rollover,b.url+'2027-archive/repairs/'].map(href=>
   revised.replace(card,card+row(href,'Second posting',href.startsWith(root)?'12/25/26':'1/2/27')))
 ]){
  const failed=await get(invalid,saved,before)
  assert.equal(failed.failure,'layout')
  assert.equal(failed.checked,saved.checked)
  assert.deepEqual(failed.items,saved.items)
 }
})
