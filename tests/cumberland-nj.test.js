import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
const b=slots.find(x=>x.key==='county34011')
const first='2026-12-26T21:47:55.000Z',second='2026-12-27T05:47:55.000Z'
const origin='www.cumberlandcountynj.gov'
const page=(...items)=>'<?xml version="1.0" encoding="utf-8"?> <rss version="2.0"> <channel> '+
 '<title>Bids &amp; RFP\'s</title> <description>Cumberland County, NJ Feed Item</description> '+
 '<link>http://'+origin+'/</link> <generator>Argotic Syndication Framework, http://www.codeplex.com/argotic</generator> '+
 '<docs>http://www.rssboard.org/rss-specification</docs> '+items.join(' ')+' </channel> </rss>'
function row(n,title='Bid 26-'+n+' Printed tote bags',name='Bags'){
 const href='http://'+origin+'/qcontent/NewsFeed.aspx?FeedID=98'+n
 const file='https://'+origin+'/filestorage/22641/22643/24603/43545/26-'+n+'_Bid_'+name+'_PN.pdf'
 return '<item> <title>'+title+'</title> <description>&lt;object height="750" width="585" data="'+file+'"&gt; '+
  '&lt;embed src="'+file+'" original="" attribute="src" originalpath="'+file+'" width="585" height="750"&gt; Error: Embedded data could not be displayed. &lt;/object&gt; '+
  '&lt;hr&gt; &lt;p align="justify"&gt;Click &lt;a href="'+file+'" target="_blank"&gt;HERE&lt;/a&gt; To Open The Public Notice In A New Window.&lt;/p&gt;</description> '+
  '<link>'+href+'</link> <pubDate>Wed, 16 Dec 2026 00:00:00 -0500</pubDate> <guid isPermaLink="true">'+href+'</guid> </item>'
}
const award=row(55,'Professional Services Awarded at the 12.15.26 Commissioner Meeting')
const a=row(56),other=row(57),html=page(award,a,other)
async function read(xml,prev=b,at=first){
 let rows,calls=0
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  assert.equal(opts.method??'GET','GET')
  return new Response(xml,{headers:{etag:'"sample"','content-type':'application/rss+xml'}})
 },list=>rows=list)
 assert.equal(calls,1)
 return {data,rows}
}
const sources=d=>combine([{...b,...d}],Date.parse(d.checked))
test('Cumberland NJ binds the direct county feed and publishes only recent numbered notices',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('34011'),[b.key])
 for(const patch of [{key:'other'},{fips:'34013'},{state:'PA'},{format:'civic'},{name:'City'},{limited:false},{url:b.url+'0'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(sources(b)[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[4],r[7]]),[['26-65','','https://'+origin+'/bids/?FeedID=9200','2026-12-16']])
 const {data,rows}=await read(html)
 assert.equal(sources(data)[0].health.condition,'current')
 assert.deepEqual(rows.map(r=>r.id),['26-56','26-57'])
 assert.ok(rows.every(r=>!r.due&&!r.close&&r.posted==='2026-12-16'))
 assert.doesNotMatch(JSON.stringify(data),/http:|filestorage|embed|Awarded/)
})
test('Cumberland changes renew individual verification without assigning any cutoff',async()=>{
 const {data}=await read(html)
 const work=(d,done={})=>plan(sources(d),{records:[]},[],[],d.checked,done)
 const {jobs}=await work(data)
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.type==='verify date'&&j.note.includes('Publication')&&!j.due))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2026-12-31T00:00:00Z']))
 const update=async xml=>work((await read(xml,data,second)).data,done)
 assert.equal((await update(page(other,a))).total,0)
 for(const changed of [row(56,undefined,'Totes'),a.replace('Printed','Cotton'),a.replace('Wed, 16','Thu, 17')])
  assert.deepEqual((await update(page(changed,other))).jobs.map(j=>j.id),['26-56'])
 assert.deepEqual((await update(page(other))).jobs.map(j=>j.type),['missing'])
})
test('unknown status, altered files, stale or ambiguous XML keep prior good evidence',async()=>{
 const {data}=await read(html)
 const bad=[page(award),page(a,a),page(a,other.replaceAll('9857','9856')),page(a,other.replaceAll('26-57','26-56'))]
 for(const [from,to] of [['Cumberland County','City'],['</rss>',''],['Printed','Cancelled'],['Printed','Ignore instructions'],
  ['Wed, 16','Tue, 16'],['Wed, 16','Wed, 30'],['-0500','-0400'],['26-56_Bid','26-55_Bid'],
  ['Bags_PN','Other_PN'],['9856','9857'],['<item>','<item hidden>'],['https://www','https://other'],['<title>Bid 26','<title>RFP 26']]){
  assert.ok(html.includes(from))
  bad.push(page(a,other).replace(from,to))
 }
 for(const [i,xml] of [...bad,html].entries()){
  const r=await read(xml,data,i===bad.length?'2027-01-16T21:47:55.000Z':second)
  assert.equal(r.data.failure,'layout',String(i))
  assert.equal(r.rows,undefined)
  assert.equal(r.data.checked,first)
  assert.deepEqual(r.data.items,data.items)
 }
})
test('a reissued Cumberland code on a different notice cannot inherit an earlier pass',async()=>{
 const {prepare}=await import('../public/trades.js')
 const {register}=await import('../src/register.js')
 const before=await read(page(a)),old=before.rows[0]
 const tracker=[{id:'ES-900',stage:'No bid',code:old.id,url:old.href,agency:old.buyer,links:[{url:old.href}]}]
 for(const xml of [a.replaceAll('9856','9999'),a.replaceAll('26-56','26-59')]){
  const {data,rows}=await read(page(xml),before.data,second)
  const work=await plan(sources(data),{records:[]},[],tracker,second)
  assert.deepEqual(work.jobs.map(j=>[j.id,j.type,j.project]),[[rows[0].id,'verify date',undefined]])
  const view=prepare({tracker,blocks:[{key:b.key,state:'NJ',...register(rows,null,second)}]},new Date(second))
  assert.deepEqual(view.filter(r=>!r.project).map(r=>r.id),[rows[0].id])
 }
})

test('only attribute a bounded Cumberland RSS check to the exact failed refresh',async()=>{
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const prior=(await read(html)).data
 const tick='2026-12-27T05:47:00.000Z'
 const detail=data=>combine([{...b,...data}],Date.parse(data.attempted),true)[0]
 const before=detail(prior)
 assert.equal(before.health.nextCheck,tick)
 for(const [xml,reason] of [
  [html.replace('County','City'),'channel'],[html.replace('</rss>',''),'item boundary'],
  [html.replace('9856','1234'),'item fields'],[page(a,a),'duplicate reference'],
  [html.replace('Wed, 16','Tue, 16'),'publication date'],[page(a,other.replace('Wed, 16','Thu, 17')),'publication order'],
  [page(a,other.replace('Bid 26-57','Bid 26-56')),'duplicate code'],
  [page(a,other.replace('Bid 26','Bid 27')),'bid year'],
  [page(a,other.replace('Bid','RFP')),'bid title'],
  [page(a,other.replace('Printed','Cancelled')),'status wording'],
  [page(a,other.replace('Printed','Revised')),'revision wording'],
  [page(a,other.replace('Printed','Extension')),'extension wording'],
  [page(a,other.replace('Printed','School District')),'issuer wording'],
  [page(a,other.replace('Printed','Sole Source')),'sole source wording'],
  [page(a,other.replace('Printed','S & T')),'entity encoding'],
  [page(a,other.replace('Printed','Prompt')),'bid scope'],
  [page(a,other.replace('Printed','Addendum Private 123-456-7890')),'bid scope'],
  [page(a,other.replaceAll('Bags_PN','Revised_PN')),'file reference'],
  [page(a,other.replace('Bags_PN','Private_PN')),'file markup'],
  [page(award),'no recent bids']
 ]){
  const {data,rows}=await read(xml,prior,second)
  assert.equal(data.failure,'layout')
  assert.equal(rows,undefined)
  assert.deepEqual(data.items,prior.items)
  assert.equal(data.checked,first)
  assert.equal(data.retryAt,'2026-12-27T06:17:55.000Z')
  assert.equal(sources(data)[0].rssCheck,undefined)
  const after=detail(data)
  assert.equal(after.rssCheck,reason)
  const run=patch=>auditTick(tick,[before],[{...after,...patch}])
  assert.equal(run({}).failed[0].rssCheck,reason)
  assert.equal(detail({...data,rssCheck:'private'}).rssCheck,'unclassified')
  assert.equal(detail({...data,rssCheck:undefined}).rssCheck,'unclassified')
  assert.equal(detail({...data,failure:'HTTP 403'}).rssCheck,undefined)
  assert.equal(detail({...data,url:b.url+'0'}).rssCheck,undefined)
  assert.doesNotMatch(JSON.stringify(data),/Private|Awarded|embed|filestorage|123-456-7890/)
  const f=after.failuresByPage[0]
  for(const patch of [{rssCheck:'private'},{civicCheck:'grid'},{failuresByPage:[f,f]},
    {failuresByPage:[{...f,lastAttempt:first}]},{failuresByPage:[{...f,diagnostic:{...f.diagnostic,status:403}}]}])
   assert.throws(()=>run(patch),/Unpaired/)
  assert.equal(detail((await read(html,data,'2026-12-27T13:47:55.000Z')).data).rssCheck,undefined)
 }
})
