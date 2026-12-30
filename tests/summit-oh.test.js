import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county39153')
const at='2026-12-22T04:59:00.000Z',later='2026-12-22T05:00:00.000Z'
const card='<li><a href="/files-generic/12345/file/bidnotice120126.pdf">Paper towels &amp; napkins</a> (PDF, 70.6k) '+
 '<span class="theDescription">Closing Date: Monday, December 21, 2026, at 2:00 p.m.</span></li>'
const page='<title>Purchasing : Summit County, Ohio - Executive Office</title><h1 class="dept-header-title">Purchasing</h1>'+
 '<a href="#nav-custom2" role="tab" aria-controls="nav-custom2" aria-selected="false"><span>Bidding Opportunities</span></a>'+
 '<div class="tab-pane fade" id="nav-custom2" role="tabpanel" aria-labelledby="nav-custom2-tab">'+
 '<div class="container-fluid"><div class="container content-container tabContent"><div class="row deptCopy">'+
 '<div class="col-md-10 offset-md-1"><ul class="theResources">'+
 '<li><a href="/files-generic/20387/file/bid-submittal-guide-2023.pdf">Bid Submittal Guide 2023</a> (PDF, 481.6k) </li>'+
 card+card.replace('12345','12346').replace('21,','14,').replace('00 p','00p')+
 '</ul></div></div></div></div></div><div class="tab-pane fade" id="nav-faqs"></div>Akron, OH 44308</html>'

test('Summit Ohio public ads stay separate from Colorado, guides and VSS',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('39153'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,1)
 assert.equal(boardSeed[b.key].rows[0][3],'2027-01-05')
 for(const patch of [{state:'CO'},{name:'Summit County, CO'},{limited:false},{fips:'08117'},
  {key:'county08117'},{format:'civic'},{url:b.url+'?other'}])assert.equal(countyCode({...b,...patch}),undefined)
 const result=parseBoard(b,page,true,null,at)
 assert.equal(result.read,1)
 const [item]=result.items
 assert.equal(item.label,'Paper towels & napkins')
 assert.equal(item.href,'https://co.summitoh.net/files-generic/12345/file/bidnotice120126.pdf')
 assert.equal(item.due,'2026-12-21')
 assert.equal(item.close,undefined)
 assert.equal(item.posted,null)
 assert.equal(parseBoard(b,page,true,null,later).read,0)
 assert.throws(()=>parseBoard(b,page,true,null,'2027-03-01T12:00:00Z'),/layout/)
})

test('Summit Ohio refreshes on Eastern midnight, keeps prior data on malformed or incomplete ads',async()=>{
 const run=(html,prev,time=at)=>refresh(b,prev,time,async(url,opt)=>{
  assert.equal(url,b.url)
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return new Response(html,{headers:{etag:'"summit"'}})
 })
 const first=await run(page,null)
 assert.equal(first.items.length,1)
 assert.equal((await run(page,first,later)).read,0)
 const changed=await run(page.replace('Monday, December 21','Tuesday, December 22'),first,later)
 assert.equal(changed.items[0].due,'2026-12-22')
 for(const bad of [page.replace(card,card+card),page.replace('Akron','Denver'),page.replace('Bidding Opportunities','Results'),
  page.replace('Monday','Tuesday'),page.replace('December 21','February 30'),page.replace('2:00','13:00'),
  page.replace('Paper','Withdrawn'),page.replace('Paper','Prompt'),page.replace('Closing Date','Opening Date'),
  page.replace(card,'<li>new</li>'+card),page.replace(card,'<div hidden>'+card+'</div>'),
  page.replace('/files-generic/12345','//example.org/12345'),page.replace('</html>',''),
  page.replace('</html>','Next page</html>'),page.replace('bidnotice','addendum')]){
  const next=await run(bad,first,'2026-12-22T04:59:30.000Z')
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,first.checked)
  assert.deepEqual(next.items,first.items)
 }
})

test('Summit OH attributes only fixed parser checks to the failed scheduled attempt',async()=>{
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const first='2026-12-21T10:47:56.000Z',next='2026-12-21T18:47:54.000Z'
 const run=(html,prev,time)=>refresh(b,prev,time,async url=>{
  assert.equal(url,b.url)
  return new Response(html,{headers:{'content-type':'text/html'}})
 })
 const view=(data,details=true)=>combine([{...b,...data}],Date.parse(data.attempted),details)[0]
 const saved=await run(page,null,first),before=view(saved),tick=before.health.nextCheck
 assert.equal(tick,'2026-12-21T18:47:00.000Z')
 for(const [reason,html] of [
  ['page identity',page.replace('Akron','Denver')],
  ['navigation',page.replace('</html>','Next page</html>')],
  ['panel',page.replace('nav-faqs','nav-missing')],
  ['panel opening',page.replace('theResources','documents')],
  ['guide size',page.replace('481.6k','482k')],
  ['guide edition',page.replaceAll('2023','2027')],
  ['guide edition',page.replace('20387','20789')],
  ['guide position',page.replace('theResources">','theResources">'+card)],
  ['guide caption',page.replace('Submittal Guide','Withdrawn untrusted')],
  ['guide mismatch',page.replace('2023.pdf','2027.pdf')],
  ['guide path',page.replace('/20387/file','/20387/untrusted')],
  ['guide path',page.replace('bid-submittal-guide','bidnotice')],
  ['guide unknown',page.replace('theResources">','theResources">untrusted')],
  ['guide markup',page.replace('theResources"><li>','theResources"><li hidden>')],
  ['guide metadata',page.replace('481.6k','untrusted')],
  ['guide caption',page.replace('Guide 2023','Guide 2023 withdrawn')],
  ['guide position',page.replace('theResources">','theResources">'+card).replace('Bid Submittal','Bid&nbsp;Submittal')],
  ['empty panel',page.replace(/<li><a href="\/files-generic\/12345.*?<\/ul>/,'</ul>')],
  ['row structure',page.replace('2:00','14:00')],
  ['outside panel',page.replace('</html>','Closing Date:</html>')],
  ['duplicate',page.replace('12346','12345')],
  ['calendar',page.replace('Monday','Tuesday')],
  ['notice text',page.replace('Paper','Withdrawn untrusted')],
  ['expired archive',page.replaceAll('December','September')]
 ]){
  const failed=await run(html,saved,next)
  assert.equal(failed.failure,'layout')
  assert.equal(failed.checked,first)
  assert.deepEqual(failed.items,saved.items)
  assert.equal(view(failed,false).summitOhioCheck,undefined)
  const after=view(failed)
  assert.equal(after.summitOhioCheck,reason)
  const audit=patch=>auditTick(tick,[before],[{...after,...patch}])
  assert.equal(audit({}).failed[0].summitOhioCheck,reason)
  assert.doesNotMatch(JSON.stringify(audit({})),/untrusted|Withdrawn|12345/)
  for(const patch of [{summitOhioCheck:'untrusted'},{westchesterCheck:'posting'},
   {failuresByPage:[{...after.failuresByPage[0],lastAttempt:first}]}])
   assert.throws(()=>audit(patch),/Unpaired/)
  assert.equal(view({...failed,summitOhioCheck:'untrusted'}).summitOhioCheck,'unclassified')
  assert.equal(view({...failed,summitOhioCheck:undefined}).summitOhioCheck,undefined)
  const retry='2026-12-22T02:47:54.000Z'
  assert.equal(view(await run(page,failed,retry)).summitOhioCheck,undefined)
  const unavailable=await refresh(b,failed,retry,async()=>new Response('',{status:503}))
  assert.equal(view(unavailable).summitOhioCheck,undefined)
 }
})

test('Summit OH accepts equivalent guide markup only inside the unique bidding panel',async()=>{
 const run=(html,prev,time=at)=>refresh(b,prev,time,async()=>new Response(html,{headers:{'content-type':'text/html'}}))
 const first=await run(page,null)
 const exact=page.slice(page.indexOf('<li>'),page.indexOf(card))
 for(const guide of [
  exact.replace('Bid Submittal Guide 2023','Bid&nbsp;Submittal&#160;Guide&#xA0;2023'),
  exact.replace('<li>', '<li >').replace('.pdf">','.pdf" >').replace('</a> (PDF, ','</a>(PDF,&nbsp;'),
  exact.replace('k) </li>','k)</li>'),
  exact.replace(/"/g,"'").replace('href=', 'href = ').replace('>Bid','> Bid').replace('2023</a>','2023 </a>'),
  exact.replace(' (PDF, 481.6k) ','\n(PDF,\t481.6k)\n')
 ]){
  const next=await run(page.replace(exact,guide),first,'2026-12-22T04:59:30.000Z')
  assert.equal(next.failure,undefined)
  assert.equal(next.read,1)
  assert.deepEqual(next.items,first.items)
 }
 for(const [reason,html] of [
  ['guide missing',page.replace(exact,'')],
  ['guide size',page.replace('481.6k) </li>','481.7k)</li>')],
  ['guide edition',page.replaceAll('2023','2027').replace(/k\) <\/li>/,'k)</li>')],
  ['guide metadata',page.replace('481.6k','481.6 MB')],
  ['guide markup',page.replace('2023.pdf"','2023.pdf\'')],
  ['guide markup',page.replace('href="/files-generic','hidden href="/files-generic')],
  ['guide caption',page.replace('>Bid Submittal','>Withdrawn Bid Submittal')],
  ['guide caption',page.replace('Bid Submittal','Bid&amp;nbsp;Submittal')],
  ['guide path',page.replace('20387','20387&nbsp;')],
  ['guide markup',page.replace('.pdf">Bid','.pdf" hidden>Bid')],
  ['guide metadata',page.replace('481.6k','481.6k) Withdrawn (481.6k')],
  ['row structure',page.replace(exact,exact+exact)],
  ['navigation',page.replace('</html>','<div id="nav-faqs"></div></html>')]
 ]){
  const next=await run(html,first,'2026-12-22T04:59:30.000Z')
  assert.equal(next.failure,'layout')
  assert.equal(next.summitOhioCheck,reason)
  assert.deepEqual(next.items,first.items)
  assert.equal(next.checked,first.checked)
 }
})
