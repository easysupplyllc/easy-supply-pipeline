import test from 'node:test'
import assert from 'node:assert/strict'
import {dueAt,slots,combine,refresh,boardObject,runBatch} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {parseBoard} from '../src/boards.js'
import {classify} from '../src/markets.js'
import worker from '../src/worker.js'
const at='2026-12-19T21:00:00Z'
const civic=slots.find(b=>b.format==='civic')
const html='<div class="bidTitle"><a href="bids.aspx?bidID=77">Bedding Items</a><strong>Bid No.</strong> ABC-123</span></div><div class="bidStatus">Status: Closes: Open 1/4/2027 11:00 AM</div>'
test('count independent sources, not Texas pages, and bound polling',()=>{
 const sources=combine(slots,Date.parse(at))
 assert.equal(sources.length,slots.length-39-8-(slots.filter(b=>b.format==='gc').length-1))
 assert.equal(new Set(sources.map(b=>b.name)).size,sources.length)
 assert.equal(sources.find(b=>b.key==='tx').pages,40)
 verifyRotation(slots)
 assert.ok(slots.every(s=>s.url.startsWith('https://')))
})
test('short product titles, public codes and date-only close',()=>{
 for(const s of ['Clothing','Laundry Cleaning Supplies','Bedding Items','Personal Care Items','Mattresses','work boots','blanket material'])assert.ok(classify(s).length,s)
 assert.equal(classify('Rental and cleaning of officer uniforms').length,0)
 const row=parseBoard(civic,html).items[0]
 assert.equal(row.id,'ABC-123')
 assert.equal(row.due,'2027-01-04')
 assert.equal(new URL(row.href).origin,new URL(civic.url).origin)
 assert.throws(()=>parseBoard(civic,'login required'))
 assert.equal(parseBoard(civic,'There are no open bid postings at this time.').read,0)
})
test('last good notice survives errors and changes go to review',async()=>{
 const ok=await refresh(civic,null,at,async()=>new Response(html))
 const fail=await refresh(civic,ok,at,async()=>new Response('challenge'))
 assert.equal(fail.failure,'layout')
 assert.deepEqual(fail.items,ok.items)
 const next=await refresh(civic,fail,at,async()=>new Response(html.replace('1/4/','1/5/')))
 assert.deepEqual(next.changes[0].revised,['ABC-123'])
 const gone=await refresh(civic,next,at,async()=>new Response('There are no open bid postings at this time.'))
 assert.equal(gone.missing.items[0].id,'ABC-123')
})
test('no arbitrary target, external write or silent offline',async()=>{
 const call=(method,env)=>worker.fetch(new Request('https://example.org/api/coverage',{method}),env)
 assert.equal((await call('GET',{})).status,403)
 assert.equal((await call('POST',{PUBLIC_READ_ONLY:'true'})).status,405)
 assert.ok((await (await call('GET',{PUBLIC_READ_ONLY:'true'})).json()).every(x=>x.status==='failed'))
 const r=await boardObject(new Request('https://boards.internal/0'),{list:()=>new Map()})
 assert.deepEqual(await r.json(),{shard:0,updates:{}})
})
test('eight simulated hours cover eligible pages on schedule even with repeated scheduler calls',async()=>{
 const {scheduleBoards,network}=await import('../src/network.js')
 const {ReviewLog}=await import('../src/worker.js')
 const db=new Map(),requests=[],origin=Date.now(),clock=Date.now,old=globalThis.fetch
 const env={REVIEW_LOG:{getByName(n){
  if(!db.has(n))db.set(n,new Map())
  const data=db.get(n),storage={list:({prefix})=>new Map([...data].filter(([k])=>k.startsWith(prefix))),get:keys=>Array.isArray(keys)?new Map(keys.map(k=>[k,data.get(k)])):data.get(keys),put:entries=>Object.entries(entries).forEach(([k,v])=>data.set(k,structuredClone(v)))}
  return {fetch:(url,opts)=>new ReviewLog({storage},env).fetch(new Request(url,opts))}
 }}}
 try{
  globalThis.fetch=async url=>{requests.push(url);return new Response('unavailable',{status:502})}
  for(let h=0;h<8;h++){
   Date.now=()=>origin+h*3600000
   const start=requests.length
   await scheduleBoards(env)
   await scheduleBoards(env)
   assert.ok(requests.slice(start).filter(u=>u.includes('txsmartbuy')).length<=5)
  }
  // The two-hour syndication schedule has four attempts in one eight-hour cycle.
  const eligible=Array.from({length:8},(_,h)=>slots.filter(b=>dueAt(b,Math.floor(origin/3600000)+h))).flat()
  assert.equal(requests.length,eligible.length)
  for(const b of slots.filter(b=>b.every===2))assert.equal(requests.filter(u=>u===b.url).length,4)
  assert.equal(new Set(requests).size,new Set(eligible).size)
  for(const b of eligible.filter(b=>b.format==='deadlineIndex'))assert.ok(requests.includes(b.url))
  const data=await network(env)
  assert.ok(data.filter(s=>eligible.some(b=>b.key===s.key)).every(s=>s.status==='failed'))
  assert.equal(data.reduce((n,s)=>n+s.read,0),slots.reduce((n,s)=>n+s.read,0))
 }finally{globalThis.fetch=old;Date.now=clock}
})
test('limit concurrent hosts, serialize shared hosts and finish survivors after a failure',async()=>{
 const active=new Set(),seen=[]
 let peak=0
 const jobs=['a','b','c','d','e','a'].map((host,i)=>({url:'https://'+host+'.example.org/'+i,i}))
 await assert.rejects(runBatch(jobs,async b=>{
  const host=new URL(b.url).host
  assert.equal(active.has(host),false)
  active.add(host)
  peak=Math.max(peak,active.size)
  await Promise.resolve()
  seen.push(b.i)
  active.delete(host)
  if(b.i===1)throw Error('injected failure')
 }),AggregateError)
 assert.equal(peak,4)
 assert.deepEqual(seen.sort(),[0,1,2,3,4,5])
})
test('conditional checks reuse verified content for less than a day',async()=>{
 const first=await refresh(civic,null,at,async()=>new Response(html,{headers:{etag:'"abc"'}}))
 const second=await refresh(civic,first,'2026-12-20T05:00:00Z',async(_,opts)=>{
  assert.equal(opts.headers['If-None-Match'],'"abc"')
  return new Response(null,{status:304})
 })
 assert.equal(second.unchanged,true)
 assert.deepEqual(second.items,first.items)
 const next=await refresh(civic,second,'2026-12-20T21:00:00Z',async(_,opts)=>{
  assert.equal(opts.headers['If-None-Match'],undefined)
  return new Response(html.replace('Bedding Items','Paving'))
 })
 assert.equal(next.items.length,0)
 assert.equal(next.missing.items.length,1)
})
test('state listing adapters distinguish closing dates and archive dates',()=>{
 const by=k=>slots.find(b=>b.key===k)
 const vt=parseBoard(by('vt'),`<span id="lblTitle">Search Results - All Open Bids</span>
  <select id="ddlSortBy"><option selected="selected" value="BidAddDate">Bid Add Date</option></select>
  <table id="gvResults"><table><span id="lblRowBreakTitle">12/30/2026</span>
  <a href="javascript:openPrintView('BidPreview.aspx?BidID=123', 'Window123');">Safety supplies</a><span id="lblOrganization">Town</span><span id="lblCloseDate">1/29/2027 4:00:00 PM</span></table></table>`,true)
 assert.equal(vt.items[0].due,'2027-01-29')
 assert.equal(vt.items[0].close,'4:00 PM')
 assert.ok(vt.items[0].href.endsWith('/BidPreview.aspx?BidID=123'))
 const ak=parseBoard(by('ak'),'<option selected="selected" value="Active"></option><tr><a id="hlNotice" href="View.aspx?id=123">ITB Safety supplies<br/><span>Excluded detail</span></a><td>12/12/2026</td><td>1/3/2027</td></tr>',true)
 assert.equal(ak.items[0].due,null)
 assert.equal(ak.items[0].posted,'2026-12-12')
 assert.equal(ak.items[0].label,'ITB Safety supplies')
})
test('stable placement, host limits and unique source keys',()=>{
 assert.equal(new Set(slots.map(b=>b.key)).size,slots.length)
 assert.equal(new Set(slots.map(b=>b.url)).size,slots.length)
 for(let h=0;h<8;h++){
  const tx=slots.filter(b=>b.format==='tx'&&b.slot%8===h)
  assert.ok(new Set(tx.map(b=>b.shard)).size<=3)
  for(const b of tx)assert.ok(tx.filter(x=>x.shard===b.shard).length<=2)
 }
})
test('match latest records across duplicates without double counting a Texas listing',()=>{
 const sample=slots.filter(b=>b.format==='tx').slice(0,2).map(b=>({...b,items:[{id:'ONE',label:'Safety supplies'}]}))
 const result=combine(sample,Date.parse(at))
 assert.equal(result.length,1)
 assert.equal(result[0].items.length,1)
})
test('overlapping scheduler retries share work and commit directory with the source',async()=>{
 const {ReviewLog}=await import('../src/worker.js')
 const prior=globalThis.fetch,clock=Date.now
 const b=slots.find(s=>s.format==='civic'&&s.shard>=12)
 const target=Math.floor(Date.parse(at)/3600000)
 Date.now=()=>(target-target%8+b.slot%8)*3600000
 const puts=[]
 const instance=new ReviewLog({storage:{get:async keys=>Array.isArray(keys)?new Map():null,put:async writes=>puts.push(writes)}},{})
 let seen=0
 try{
  globalThis.fetch=async url=>{
   if(url!==b.url)return new Response(null,{status:503})
   seen++
   await Promise.resolve()
   return new Response(html)
  }
  const send=()=>instance.fetch(new Request('https://boards.internal/'+b.shard,{method:'POST'}))
  await Promise.all([send(),send()])
  assert.equal(seen,1)
  const pair=puts.find(data=>data['board:'+b.key])
  assert.equal(pair['dir:'+b.key].rows[0][1],'Bedding Items')
  assert.equal(pair['dir:'+b.key].checked,pair['board:'+b.key].checked)
 }finally{globalThis.fetch=prior;Date.now=clock}
})
function esbd(b,body){
 const n=new URL(b.url).searchParams.get('page')||1
 return '<html><body><p class="global-views-pagination-count">Page '+n+' of 2545 Pages</p>'+
  '<div data-view="ESBD.CollectionView">'+body.replaceAll('<div class="esbd-result-title">','<div class="esbd-result-row"><div class="esbd-result-title">')+'</div></body></html>'
}
test('Texas page drift prefers the freshest agency-specific notice and never guesses missing page counts',async()=>{
 const [a,b]=slots.filter(b=>b.format==='tx')
 const block=(agency,due)=>'<div class="esbd-result-title"><a href="/esbd/ONE">School Supplies</a>'+
  ' Solicitation ID: ONE Due Date: '+due+' Due Time: 12:00 PM Agency/Texas SmartBuy Member Number: '+agency+
  ' Status: Addendum Posted Posting Date: 12/10/2026 Last Updated: 12/15/2026</div>'
 const fresh={...a,...parseBoard(a,esbd(a,block('A','01/12/2027')+block('B','01/13/2027'))),checked:at}
 const old={...b,...parseBoard(b,esbd(b,block('A','01/02/2027'))),checked:'2026-12-19T15:00:00Z'}
 const summarize=pages=>combine(pages,Date.parse(at))[0]
 for(const pair of [[fresh,old],[old,fresh]]){
  const s=summarize(pair)
  assert.equal(s.items.length,2)
  assert.equal(s.items.find(i=>i.buyer==='Texas agency A').due,'2027-01-12')
  assert.equal(s.pageRows,3)
  assert.equal(s.uniqueRows,2)
  assert.equal(s.read,2)
  assert.equal(s.identifiedPages,2)
  assert.equal(s.limited,true)
  assert.equal(s.listingKeys,undefined)
 }
 const fail=await refresh(b,old,at,async()=>new Response(null,{status:403}))
 assert.equal(summarize([fresh,{...b,...fail}]).uniqueRows,2)
 assert.equal(summarize([fresh,{...b,...fail}]).status,'failed')
 for(const listingKeys of [undefined,[],[['id']]]){
  const legacy=summarize([fresh,{...old,listingKeys}])
  assert.equal(legacy.uniqueRows,null)
  assert.equal(legacy.read,3)
  assert.equal(legacy.identifiedPages,1)
 }
})
test('Texas samples distinguish unfiltered tail changes, page gaps, overlap and failed snapshots',async()=>{
 const pages=slots.filter(b=>b.format==='tx')
 const b=pages.find(x=>x.key==='tx40')
 const block=status=>'<div class="esbd-result-title"><a href="/esbd/ONE">School Supplies</a>'+
  ' Solicitation ID: ONE Due Date: 01/12/2027 Due Time: 12:00 PM Agency/Texas SmartBuy Member Number: A'+
  ' Status: '+status+' Posting Date: 12/10/2026</div>'
 const read=(old,body)=>refresh(b,old,at,async()=>new Response(esbd(b,body)))
 const first=await read(null,block('Closed')+block('Awarded'))
 const full=pages.map(p=>({...p,...first}))
 const window=rows=>combine(rows,Date.parse(at))[0].sampleWindow
 assert.deepEqual(window(full).tail,{listed:2,eligible:0,previousListed:null})
 assert.equal(window(full).measured,40)
 const failed=await read(first,'No results')
 assert.equal(failed.listed,2)
 const partial=full.filter(p=>p.key!=='tx2').map(p=>p.key==='tx40'?{...p,...failed}:p)
 const w=window(partial)
 assert.deepEqual(w.missing,[2])
 assert.deepEqual(w.unavailable,[40])
 assert.equal(w.tail,null)
 const next=await read(failed,block('Posted'))
 const restored=full.map(p=>['tx3','tx40'].includes(p.key)?{...p,...next}:p)
 assert.deepEqual(window(restored).tail,{listed:1,eligible:1,previousListed:2})
 assert.deepEqual(window(restored.reverse()).overlap,[{page:40,repeated:1,distinct:1}])
 assert.doesNotMatch(JSON.stringify(window(restored)),/ONE|School Supplies/)
 assert.deepEqual(window([{...b,...first,listed:undefined}]).unmeasured,[40])
})
test('scheduled ESBD navigation observes strictly scoped links without expanding the sample',async()=>{
 const b=slots.find(x=>x.key==='tx40')
 const block='<div class="esbd-result-title"><a href="/esbd/ONE">School Supplies</a>'+
  ' Solicitation ID: ONE Due Date: 01/12/2027 Due Time: 12:00 PM Agency/Texas SmartBuy Member Number: A'+
  ' Status: Posted Posting Date: 12/10/2026</div>'
 const bad='<a data-href="?page=79"><a href="//other.org/esbd?page=60"><a href="?page=65&foo=x">'+
  '<script>var x=\'<a href="?page=70">\'</script><!-- <a href="?page=75"> -->'+
  '<a title="see href=\'?page=85\'" href="/path?page=65"><a href="?page=999999">'
 let calls=0
 const read=extra=>refresh(b,null,at,async url=>{
  calls++;assert.equal(url,b.url);return new Response(esbd(b,block+extra+bad),{headers:{etag:'"1"'}})
 })
 const report=s=>combine([{...b,...s}],Date.parse(at))[0].sampleWindow.navigation
 const old=await read('')
 assert.deepEqual(report(old),{inspected:1,withLinks:0,highestLinked:null,beyondSample:[]})
 const live=await read('<a href="/esbd?page=39"><link rel="next" href="?page=41"><a href="https://www.txsmartbuy.gov/esbd?page=45">')
 assert.equal(calls,2)
 assert.deepEqual(report(live),{inspected:1,withLinks:1,highestLinked:45,beyondSample:[{page:40,linked:45,checked:at}]})
 const same=await refresh(b,live,at,async()=>new Response(null,{status:304}))
 assert.deepEqual(report(same),report(live))
 for(const x of [{...live,failure:'HTTP 403'},{...live,checked:'2025-01-01'},{...live,pageLinks:undefined},{...live,pageLinks:{highest:'text'}}])
  assert.equal(report(x).inspected,0)
})

test('commodity-first wording survives listing and directory without creating an issuer decision',()=>{
 const b=slots.find(s=>s.format==='gc')
 const titles=['BAG - PLASTIC, BLACK, 36 x 58, 100 EA/CS','BAG - CART, YELLOW, VINYL BAG',
  'TOWELS PAPER C-FOLD','Non-Food Consumables','Glove, mechanics, XL, Black, Quantity 10000',
  'Art Paper','Kraft Paper Grocery Bags']
 const page=titles.map((label,i)=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+i+
  '.htm">'+label+' (AB410'+i+')</a><strong>Texas</strong>Posted:</span> 12/19/2026< Due:</span> 01/12/2027<').join('')
 let raw
 const result=parseBoard(b,page,false,rows=>{raw=rows})
 assert.deepEqual(result.items.map(i=>i.label),titles.map((v,i)=>v+' (AB410'+i+')'))
 assert.ok(raw.every(r=>r.groups.length&&r.buyer.endsWith('verify issuer')))
 assert.deepEqual(result.items[2].groups,['Bulk supplies','Cleaning supplies'])
 assert.equal(result.items[6].groups[0],'Packaging')
 for(const other of ['Paper Bag Making Machine','Paper Bag Tax','Bag Claim Expansion','Art Paper Shredder',
  'BAG - PLASTIC PIPE','Towels, Paper Dispenser','Uniform formulary','Sanitary Sewer Liner','Janitorial Services',
  'Non-Food Consumables Software','Mechanics tools and equipment'])assert.deepEqual(classify(other),[],other)
})
test('ESBD binds the returned page, rejects truncated or substituted listings and drops old validators',async()=>{
 const b=slots.find(x=>x.key==='tx9')
 const block='<div class="esbd-result-title"><a href="/esbd/ONE">School Supplies</a>'+
  ' Solicitation ID: ONE Due Date: 01/12/2027 Due Time: 12:00 PM Agency/Texas SmartBuy Member Number: A'+
  ' Status: Posted Posting Date: 12/10/2026</div>'
 const page=esbd(b,'<a href="esbd?page=2545">Last</a>'+block+'<script><a href="esbd?page=8888"></script>')
 const prev=await refresh(b,null,at,async()=>new Response(page,{headers:{etag:'"old"'}}))
 assert.deepEqual(prev.pageLinks,{confirmed:9,highest:2545})
 const current=r=>combine([{...b,...r}],Date.parse(at))[0].sampleWindow.current
 assert.deepEqual(current(prev),{confirmedPages:1,identifiedPages:1,uniqueRows:1})
 const legacy=await refresh(b,{...prev,pageLinks:{highest:null}},at,async(url,opts)=>{
  assert.equal(opts.headers['If-None-Match'],undefined)
  return new Response(page)
 })
 assert.equal(legacy.pageLinks.confirmed,9)
 for(const body of [page.replace('Page 9','Page 1'),page.replace('2545 Pages','8 Pages'),
   page.replace('</html>',''),page.replace('<body>','<body><base href="/">'),
   page+page,page.replace('esbd-result-row','other'),page.replace('esbd-result-title','missing'),
   page.replace(/<p.*?<\/p>/,'<!--$&-->')]){
  let writes=0
  const r=await refresh(b,prev,at,async()=>new Response(body,{headers:{'retry-after':'90000'}}),()=>writes++)
  assert.equal(r.failure,'layout')
  assert.equal(Date.parse(r.retryAt)-Date.parse(at),90000000)
  assert.equal(writes,0)
  assert.deepEqual(r.items,prev.items)
  assert.deepEqual(current(r),{confirmedPages:0,identifiedPages:0,uniqueRows:0})
 }
})
