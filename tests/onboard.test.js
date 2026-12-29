import test from 'node:test'
import assert from 'node:assert/strict'
import {onboard} from '../scripts/onboard.mjs'
import {countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import additions from '../src/county-boards.json' with {type:'json'}
const html='<title>Bid Postings • Page County, VA • CivicEngage</title><div class="bidTitle"><a href="bids.aspx?bidID=7">Interior painting</a></div><div class="bidStatus">Status: Closes: Open 1/4/2027 11:00 AM</div>'
const input={state:'VA',fips:'51139',verifiedCounty:true,url:'https://www.example.gov/bids.aspx',bytes:Buffer.from(html),checked:'2026-12-20T07:00:00.000Z'}
test('isolated onboarding verifies county scope, fixes placement and preserves non-fit notices',()=>{
 const {boards,seed}=onboard([input],[],new Map())
 assert.equal(boards[0].read,1)
 assert.equal(boards[0].items.length,0)
 assert.equal(seed.county51139.rows.length,1)
 assert.equal(seed.county51139.rows[0][3],'2027-01-04')
 assert.throws(()=>parseBoard(boards[0],html.replace('Page County','Page County Schools')))
 assert.throws(()=>onboard([input],boards,new Map()))
})
test('reject redirects, wrong agencies, canonical aliases, duplicates and out-of-state IDs',()=>{
 for(const change of [{state:'MD'},{url:'https://example.gov/PublicLogin.aspx'},{verifiedCounty:false},
    {bytes:Buffer.from(html.replace('Page County','City of Page'))},{url:'https://example.gov.invalid/bids.aspx'}]){
  assert.throws(()=>onboard([{...input,...change}],[],new Map()))
 }
 assert.throws(()=>onboard([input],[{url:'https://example.gov/Bids'}],new Map()))
 assert.throws(()=>onboard([input,input],[],new Map()))
})
test('regional batch adds unique mappings and bounded seed records',()=>{
 for(const b of additions.boards){
  assert.ok(countyFeeds.get(b.fips).includes(b.key))
  assert.equal(b.read,additions.seed[b.key].rows.length)
  assert.match(b.sourceHash,/^[a-f0-9]{64}$/)
  assert.equal(b.limited,true)
 }
})
test('official alternate preserves county and rotation, ignores validators from the broken origin',async()=>{
 const {slots,refresh,combine}=await import('../src/network.js')
 const b=slots.find(x=>x.key==='comoorecountync')
 assert.equal(b.shard,17)
 assert.equal(b.slot,4)
 assert.ok(countyFeeds.get('37125').includes(b.key))
 assert.equal(b.referral,'https://www.moorecountync.gov/262/Purchasing')
 const old={...b,etag:'"old"',downloaded:b.checked}
 const now='2026-12-20T09:00:00Z'
 const next=await refresh(b,old,now,async(url,opts)=>{
  assert.deepEqual(opts.headers,{})
  assert.equal(url,'https://nc-moorecounty.civicplus.com/bids.aspx')
  assert.equal(opts.redirect,'manual')
  return new Response('<title>Bid Postings • Moore County, NC • CivicEngage</title>There are no open bid postings at this time.')
 })
 assert.equal(next.confirmedUrl,b.url)
 const [s]=combine([{...b,...next}],Date.parse(now))
 assert.equal(s.originVerified,true)
 assert.equal(s.health.condition,'empty')
})
test('one Civic posting in two categories counts once and distinct IDs survive',()=>{
 const repeat=html+html+html.replace('bidID=7','bidID=8')
 const {boards,seed}=onboard([{...input,bytes:Buffer.from(repeat)}],[],new Map())
 assert.equal(boards[0].read,2)
 assert.equal(seed.county51139.rows.length,2)
})
test('saturate the fixed shard pool without moving a single existing page',async()=>{
 const {slots,shards}=await import('../src/network.js')
 const {limits,placeCounty,verifyRotation}=await import('../scripts/rotation.mjs')
 const pool=slots.slice(),initial=verifyRotation(pool)
 const expected=Math.floor((limits.perDay-initial.daily)/3)
 const original=structuredClone(slots)
 for(let i=0;i<expected;i++){
  const next=placeCounty(pool)
  assert.ok(![20,21,24].includes(next.shard))
  pool.push({...next,format:'civic',url:'https://county'+i+'.example.org/bids.aspx'})
 }
 const plan=verifyRotation(pool)
 assert.equal(plan.daily,limits.perDay)
 assert.ok(plan.hours.every(x=>x.requests===limits.perHour&&x.load.length===shards))
 assert.deepEqual(slots,original)
 assert.throws(()=>placeCounty(pool),/full/)
 assert.throws(()=>verifyRotation([...pool,{...pool.at(-1),url:'https://overflow.example.org'}]),/budget/)
 assert.throws(()=>verifyRotation([{...slots[0],every:3}]),/Invalid/)
 assert.throws(()=>verifyRotation([inputWithShard(0),inputWithShard(1)]),/Uncoordinated/)
 function inputWithShard(shard){return {shard,slot:1,url:input.url}}
 assert.throws(()=>verifyRotation(Array.from({length:3},()=>({...inputWithShard(1),format:'ion'}))),/budget/)
})
test('county exceptions are bound to reviewed domains and official successors require review',async()=>{
 const url='https://www.hokecounty.net/bids.aspx'
 assert.throws(()=>onboard([{...input,url}],[],new Map()),/unsupported portal/)
 const hoke={...input,state:'NC',fips:'37093',url,bytes:Buffer.from(html.replace('Page County, VA','Hoke County, NC'))}
 const [b]=onboard([hoke],[],new Map()).boards
 assert.equal(b.fips,hoke.fips)
 const moved=Buffer.from(hoke.bytes+'<span>NEW eProcurement Portal</span>')
 assert.throws(()=>onboard([{...hoke,bytes:moved}],[],new Map()),/successor portal/)
 const {refresh,combine}=await import('../src/network.js')
 const now='2026-12-20T12:00:00.000Z'
 const next=await refresh(b,b,now,async()=>new Response(moved))
 assert.equal(next.failure,'successor portal')
 assert.equal(next.checked,b.checked)
 assert.deepEqual(next.items,b.items)
 assert.equal(next.retryAt,'2026-12-21T12:00:00.000Z')
 const source=combine([{...b,...next}],Date.parse(now))[0]
 assert.equal(source.status,'failed')
 assert.equal(source.health.condition,'moved')
})
test('custom county heading requires the reviewed origin, geography and local address',()=>{
 const b=additions.boards.find(b=>b.fips==='06023')
 const body=html.replace('Bid Postings • Page County, VA','Bid Opportunities • County of Humboldt')+'<p>Eureka, CA 95501</p>'
 assert.equal(parseBoard(b,body).read,1)
 assert.throws(()=>parseBoard(b,body.replace('CA 95501','NV 95501')),/layout/)
 assert.throws(()=>parseBoard({...b,url:input.url},body),/layout/)
 assert.throws(()=>parseBoard({...b,fips:'32013'},body),/layout/)
})
test('Tuolumne-style portal transition cannot masquerade as open solicitations',()=>{
 const notice=html.replace('Interior painting',"Announcement: Sign up! All New Bids, RFP's, & RFQ's Platform: Procurenow")
 assert.throws(()=>onboard([{...input,bytes:Buffer.from(notice)}],[],new Map()),/successor portal/)
 assert.throws(()=>parseBoard({format:'civic'},notice),/successor portal/)
})
test('county scope survives encoded apostrophes and noncalendar close fields',()=>{
 const queen=additions.boards.find(b=>b.fips==='24035')
 const body=html.replace('Page County, VA','Queen Anne&#39;s County, MD').replace('1/4/2027 11:00 AM','Upon Contract')
 assert.equal(parseBoard(queen,body,true).items[0].due,null)
 assert.throws(()=>onboard([{...input,url:queen.url}],[],new Map()),/unsupported portal/)
 const ottawa=additions.seed.county39123
 assert.ok(ottawa.rows.length>0&&ottawa.rows.every(row=>row[3]===''&&row[5]===0))
})
test('Freeborn non-calendar listings cannot inherit footer dates or unrelated times',()=>{
 const b=additions.boards.find(b=>b.fips==='27047')
 assert.equal(b.read,10)
 assert.ok(additions.seed[b.key].rows.every(r=>!r[3]&&!r[8]))
 const sample=html.replace('Page County, VA',b.name)+'<span>Meeting 2/3/2027 2:00 PM</span>'
 const read=s=>parseBoard(b,sample.replace('1/4/2027 11:00 AM',s),true).items[0]
 for(const close of ['Upon Contract','TBD','2/29/2027 1:00 PM','']){
  assert.equal(read(close).due,null)
  assert.equal(read(close).close,'')
 }
 assert.equal(read('1/4/2027').due,'2027-01-04')
 assert.equal(read('1/4/2027').close,'')
 assert.equal(read('1/4/2027 12:01 PM').close,'12:01 PM')
 assert.throws(()=>parseBoard(b,sample+'County has partnered with OpenGov and is excited to announce our transition'),/successor portal/)
})
test('county rotation retains unfiltered listings and checks a first posting after an empty seed',async()=>{
 const {refresh,combine,boardSeed}=await import('../src/network.js')
 for(const [fips,n] of [['39093',4],['39173',2],['13139',2],['47119',0]]){
  const b=additions.boards.find(x=>x.fips===fips)
  assert.equal(boardSeed[b.key].rows.length,n)
  assert.deepEqual(countyFeeds.get(fips),[b.key])
  assert.equal(combine([b],Date.parse(b.checked))[0].refreshed,0)
  for(const row of boardSeed[b.key].rows){
   assert.equal(row[2],b.name)
   assert.ok(row[4].startsWith(b.url+'?bidID='))
   assert.match(row[8],/^\d+:\d\d [AP]M$/)
  }
 }
 const b=additions.boards.find(x=>x.fips==='47119')
 let last=b
 for(const [h,title] of [[8,'Paper towels'],[16,'Paper towels revised']]){
  const now=new Date(Date.parse(b.checked)+h*3600000).toISOString()
  const next=await refresh(b,last,now,async()=>new Response(html.replace('Page County, VA',b.name).replace('Interior painting',title)))
  last={...b,...next}
  const [s]=combine([last],Date.parse(now))
  assert.equal(s.refreshed,1)
  assert.equal(s.read,1)
  assert.equal(s.health.condition,'current')
 }
 const hall=additions.boards.find(x=>x.fips==='13139')
 assert.throws(()=>onboard([{...input,url:hall.url}],[],new Map()),/unsupported portal/)
})
test('full state spelling is bound to the Colorado issuer and an independent address',()=>{
 const park=additions.boards.find(x=>x.fips==='08093')
 const sample=html.replace('Page County, VA','Park County, Colorado').replace('1/4/2027 11:00 AM','Upon Contract')
 const body=sample+'<p>Fairplay, CO 80440</p>'
 assert.equal(parseBoard(park,body,true).items[0].due,null)
 assert.throws(()=>parseBoard(park,sample),/layout/)
 assert.throws(()=>parseBoard({...park,url:input.url},body),/layout/)
 assert.throws(()=>parseBoard({...park,fips:'56029'},body),/layout/)
 assert.equal(additions.seed.county08093.rows[0][3],'')
 assert.equal(additions.seed.county13045.rows.length,0)
 assert.deepEqual(countyFeeds.get('13045'),['county13045'])
})
test('official GA and KS referrals require fresh checks and retain undated non-fit notices',async()=>{
 const {refresh,combine,boardSeed,slots}=await import('../src/network.js')
 for(const code of ['13199','13291','20031']){
  const b=slots.find(x=>x.fips===code)
  assert.deepEqual(countyFeeds.get(code),[b.key])
  assert.equal(new URL(b.referral).origin,new URL(b.url).origin)
  const seed=boardSeed[b.key].rows
  assert.deepEqual(seed.map(row=>[row[3],row[8]]),code==='13199'?
   [['2026-12-23','2:00 PM'],['',''],['','']]:[])
  assert.equal(combine([b],Date.parse(b.checked))[0].refreshed,0)
  let last=b
  for(const h of [8,16]){
   const at=new Date(Date.parse(b.checked)+h*3600000).toISOString()
   const next=await refresh(b,last,at,async(url,opt)=>{
    assert.equal(url,b.url)
    assert.equal(opt.redirect,'manual')
    return new Response(html.replace('Page County, VA',b.name).replace('Interior painting','Paper towels'))
   })
   last={...b,...next}
   const [row]=combine([last],Date.parse(at))
   assert.equal(row.originVerified,true)
   assert.equal(row.refreshed,1)
   assert.equal(last.items.length,1)
  }
  assert.throws(()=>parseBoard(b,html),/layout/)
 }
 const coffey=slots.find(x=>x.fips==='20031')
 assert.throws(()=>onboard([{...input,url:coffey.url}],[],new Map()),/unsupported portal/)
})
test('Black Hawk punctuation exception requires exact site, FIPS and Waterloo address',()=>{
 const b=additions.boards.find(x=>x.fips==='19013')
 const body=html.replace('Page County, VA','Black Hawk County IA  ')+'<p>Waterloo, IA 50703</p>'
 assert.equal(parseBoard(b,body,true).read,1)
 for(const wrong of [body.replace('50703','507031'),body.replace('Waterloo','Other'),body.replace('County IA','County Schools IA')])
  assert.throws(()=>parseBoard(b,wrong),/layout/)
 assert.throws(()=>parseBoard({...b,url:input.url},body),/layout/)
 assert.throws(()=>parseBoard({...b,fips:'55097'},body),/layout/)
})
test('IA and WI official listings stay distinct across two scheduled refreshes',async()=>{
 const {slots,refresh,combine,boardSeed}=await import('../src/network.js')
 for(const id of ['19013','55029','55097']){
  const b=slots.find(x=>x.fips===id)
  assert.deepEqual(countyFeeds.get(id),[b.key])
  assert.equal(boardSeed[b.key].rows.length,id==='55029'?1:0)
  if(id==='55029')assert.equal(boardSeed[b.key].rows[0][3],'2027-01-15')
  assert.equal(combine([b],Date.parse(b.checked))[0].refreshed,0)
  const body=id==='19013'?html.replace('Page County, VA','Black Hawk County IA')+'Waterloo, IA 50703':
   html.replace('Page County, VA',b.name)
  let prev=b
  for(const h of [8,16]){
   const at=new Date(Date.parse(b.checked)+h*3600000).toISOString()
   prev={...b,...await refresh(b,prev,at,async()=>new Response(body))}
   const [row]=combine([prev],Date.parse(at))
   assert.equal(row.refreshed,1)
   assert.equal(row.health.condition,'current')
  }
 }
})
test('Grant WA official current postings keep the open-ended notice undated and require live refresh',async()=>{
 const {slots,refresh,combine,boardSeed}=await import('../src/network.js')
 const b=slots.find(x=>x.fips==='53025')
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 assert.equal(b.referral,'https://www.grantcountywa.gov/163/Bids-Proposals-Qualifications')
 const [row]=boardSeed[b.key].rows
 assert.deepEqual([row[0],row[3],row[4],row[8]],['2017-001','',b.url+'?bidID=19',''])
 assert.equal(combine([b],Date.parse(b.checked))[0].refreshed,0)
 let prev=b
 for(const [i,close] of ['Upon Contract','1/12/2027 3:45 PM'].entries()){
  const at=new Date(Date.parse(b.checked)+(i+1)*8*3600000).toISOString()
  const body=html.replace('Page County, VA',b.name).replace('Interior painting','Paper towels').replace('1/4/2027 11:00 AM',close)
  prev={...b,...await refresh(b,prev,at,async(url,opts)=>{
   assert.equal(url,b.url)
   assert.equal(opts.redirect,'manual')
   return new Response(body)
  })}
  assert.equal(combine([prev],Date.parse(at))[0].refreshed,1)
  assert.equal(prev.items[0].due,i?'2027-01-12':null)
 }
})
test('contradictory repeated Civic cards cannot replace verified hours by document order',async()=>{
 const {refresh}=await import('../src/network.js')
 const b={...input,items:[],read:0,format:'civic',name:'Page County, VA',key:'county51139'}
 const body=html.replace('Interior painting','Paper towels')
 const prev=await refresh(b,b,input.checked,async()=>new Response(body+body))
 assert.equal(prev.read,1)
 for(const changed of [body.replace('11:00','11:01'),body.replace('1/4/','1/5/'),body.replace('Paper towels','Work boots')]){
  for(const page of [changed+body,body+changed]){
   const failed=await refresh(b,prev,'2026-12-20T15:00:00.000Z',async()=>new Response(page))
   assert.equal(failed.failure,'layout')
   assert.deepEqual(failed.items,prev.items)
   assert.equal(failed.checked,prev.checked)
  }
 }
})

test('county public grids are limited, linked by displayed ordinal and checked independently of empty boards',async()=>{
 const {slots,combine,refresh}=await import('../src/network.js')
 const {countyCode}=await import('../src/jurisdictions.js')
 const root='<a href="SourcingEvents.aspx?e=now~1" aria-label="Current Bids">'
 for(const [key,fips,title,count] of [
  ['iwlexingtoncounty','45063','Lexington E-Procurement',7],
  ['iwblounttn','47009','Blount County Bids and Contracts',1],
  ['iwelliscounty','48139','Ellis County & Contracting',1]
 ]){
  const b=slots.find(x=>x.key===key)
  assert.equal(b.read,count)
  assert.equal(b.items.length,0)
  assert.equal(b.limited,true)
  assert.equal(countyCode(b),fips)
  assert.equal(countyFeeds.get(fips).length,key==='iwlexingtoncounty'?1:2)
  assert.equal(combine([b],Date.parse(b.checked))[0].originVerified,false)
  const row=(n,id)=>'<tr id="ctl00_mainContent_rgBidList_ctl00__'+n+'">'+
   ['',id,'Plastic bags','ITB','Procurement','12/18/2026','1/5/2027 02:00:00 PM (ET)']
   .map(v=>'<td width="25%">'+v+'</td>').join('')+'</tr>'
  const page='<title>'+title+'</title><span id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'+
   '<div class="rgWrap rgInfoPart">&nbsp;<strong>2</strong> items in <strong>1</strong> pages</div>'+
   row(0,'A1')+row(1,'B2')+'"_clientKeyValues":{"0":{"BidID":"12"},"1":{"BidID":"45"}},"_controlToFocus":"","_currentPageIndex":0,'
  async function run(html,prior,h){
   const urls=[]
   const next=await refresh(b,prior,new Date(Date.parse(b.checked)+3600000*h).toISOString(),async(url,opts)=>{
    urls.push(url)
    assert.equal(opts.redirect,'manual')
    return new Response(url===b.url?root:html)
   })
   assert.deepEqual(urls,[b.url,new URL('SourcingEvents.aspx?e=now~1',b.url).href])
   return next
  }
  const first=await run(page,b,8)
  assert.equal(first.confirmedUrl,b.url)
  assert.equal(first.items[1].href,new URL('PublicDetail.aspx?bidID=45&SourceType=1',b.url).href)
  const next=await run(page.replace('B2','B2 Addendum 2'),first,16)
  assert.deepEqual(next.changes[0].revised,['B2'])
  assert.doesNotMatch(JSON.stringify(next),/now~1/)
  for(const wrong of [{url:input.url},{state:'AL'},{referral:input.url},{fips:'01001'}]){
   assert.equal(countyCode({...b,...wrong}),undefined)
   assert.throws(()=>parseBoard({...b,...wrong},page))
  }
  for(const [from,to] of [[title,'Other'],['__0','__1'],['"0":','"1":'],['"45"','"12"'],['B2','A1'],
    ['2</strong> items','3</strong> items'],['1</strong> pages','2</strong> pages'],
    ['Current Bid','Awarded Bid'],['12/18/2026','12/18/2027'],['1/5/2027','2/29/2027']]){
   const failed=await run(page.replace(from,to),next,24)
   assert.equal(failed.failure,'layout',from)
   assert.deepEqual(failed.items,next.items)
  }
 }
})

test('direct public Missouri county referral accepts only a complete empty grid and retains prior notices on damage',async()=>{
 const {slots,refresh,combine}=await import('../src/network.js')
 const {countyCode}=await import('../src/jurisdictions.js')
 const {directGrid}=await import('../src/county-ion.js')
 const b=slots.find(b=>b.key==='iwchristiancountymo')
 assert.equal(countyCode(b),'29043')
 assert.equal(directGrid(b),true)
 assert.equal(combine([b],Date.parse(b.checked))[0].originVerified,false)
 const title='<title>Christian County Purchasing</title><span id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'
 const total='<div class="rgWrap rgInfoPart">&nbsp;<strong>0</strong> items in <strong>1</strong> pages</div>'
 const empty=title+'<table class="rgMasterTable" id="ctl00_mainContent_rgBidList_ctl00"><thead>'+
  '<a>Bid Number</a><a>Bid Close Date/Time</a></thead><tfoot>'+total+'</tfoot>'+
  '<tbody><tr class="rgNoRecords"><td colspan="6"><div>No records to display.</div></td></tr></tbody></table>'+
  '"_currentPageIndex":0,'
 const open=title+total.replace('0</strong>','1</strong>')+'<tr id="ctl00_mainContent_rgBidList_ctl00__0">'+
  ['','TEST','Plastic bags','ITB','Procurement','12/18/2026','1/5/2027 02:00:00 PM (CT)']
   .map(v=>'<td width="25%">'+v+'</td>').join('')+'</tr>'+
  '"_clientKeyValues":{"0":{"BidID":"18"}},"_controlToFocus":"","_currentPageIndex":0,'
 async function run(html,prior,h){
  const calls=[]
  const next=await refresh(b,prior,new Date(Date.parse(b.checked)+h*3600000).toISOString(),async(url,opts)=>{
   calls.push(url)
   assert.equal(opts.redirect,'manual')
   return new Response(html)
  })
  assert.deepEqual(calls,[b.url])
  return next
 }
 const first=await run(empty,b,8)
 assert.equal(first.read,0)
 assert.equal(first.confirmedUrl,b.url)
 const next=await run(open,first,16)
 assert.equal(next.items[0].id,'TEST')
 assert.equal((await run(empty,next,24)).missing.items[0].id,'TEST')
 for(const patch of [{url:b.url.replace('=1','=2')},{referral:b.url},{fips:'29041'},{state:'KS'}]){
  assert.equal(directGrid({...b,...patch}),false)
  assert.throws(()=>parseBoard({...b,...patch},empty))
 }
 for(const html of [empty+'"_clientKeyValues":{}',empty+'"BidID":"18"',empty.replace('0</strong>','1</strong>'),
  empty.replace('Current Bid','Previous Bid'),empty.replace('County','City'),empty.replace('rgNoRecords','rgRow'),
  empty.replace('Bid Number','Number'),empty.replace('</table>',''),empty.replace('Index":0','Index":1'),
  empty.replace('<tbody>','<tbody><tr></tr></tbody><tbody>'),empty.replace('1</strong> pages','2</strong> pages')]){
  const failed=await run(html,next,24)
  assert.equal(failed.failure,'layout')
  assert.deepEqual(failed.items,next.items)
  assert.equal(failed.checked,next.checked)
 }
})

const openFilter='<select id="CatID"><option value="showStatus" selected>Open Bids</option></select><input id="showAllBids" name="showAllBids">'
const emptyBanner='There are no open bid postings at this time.'
const archiveFilter=openFilter.replace('showStatus','All').replace('Open Bids','All Bids').replace('name="showAllBids"','name="showAllBids" checked')
test('empty county onboarding needs recent closed evidence, which never seeds the register',()=>{
 const title=html.split('<div')[0]
 const archive=title+archiveFilter+'<div class="bidTitle"><a href="bids.aspx?bidID=31">Road work</a></div><div class="bidStatus"><span>Closed</span><br> <span>12/3/2026 10:00 AM</span></div>'
 const admit=(s,body=title+openFilter+emptyBanner)=>onboard([{...input,bytes:Buffer.from(body),archive:s&&Buffer.from(s)}],[],new Map())
 const {boards:[b],seed}=admit(archive)
 assert.equal(b.archiveProof.date,'2026-12-03')
 assert.equal(b.archiveProof.id,'31')
 assert.deepEqual(seed[b.key].rows,[])
 for(const s of [undefined,archive.replace('Page County','Other County'),archive.replace('Closed','Open'),
  archive.replace('12/3','2/30'),archive.replace('12/3','3/1'),archive.replace('12/3','12/21'),
  archive.replace(' checked',''),archive.replace('All Bids','Open Bids')])assert.throws(()=>admit(s))
 for(const change of [archiveFilter,openFilter+openFilter,openFilter+'<a href="bids.aspx?bidID=1">',
   openFilter.replace('Open Bids','Roads'),openFilter+emptyBanner])
  assert.throws(()=>admit(archive,title+change+emptyBanner))
})
test('Georgia archive-backed feeds accept new open postings, retain prior after ambiguous clears',async()=>{
 const {refresh}=await import('../src/network.js')
 for(const [id,title] of [['13175','Laurens County, GA'],['13261','Sumter County']]){
  const b=additions.boards.find(b=>b.fips===id)
  assert.equal(b.read,0)
  const body=html.replace('Page County, VA',title).replace('Interior painting','Paper towels')+openFilter+' Americus, GA 31709'
  const run=(old,s)=>refresh(b,old,'2026-12-22T00:47:00Z',async url=>{
   assert.equal(url,b.url)
   return new Response(s)
  })
  const live=await run(null,body)
  assert.equal(live.read,1)
  for(const s of [body+emptyBanner,body+'<a href="bids.aspx?bidID=83">extra</a>',body+'<div class="bidStatus">',
    body.replace(openFilter,archiveFilter),body.replace('Closes: Open','Closes: Closed'),
    body.replace(title,'Other County'),...(id==='13261'?[body.replace('31709','00000')]:[])]){
   const held=await run(live,s)
   assert.ok(held.failure)
   assert.equal(held.read,1)
  }
 }
})
test('Washington boards keep undated and closed notices separate and reject exchanged origins',()=>{
 const [a,b]=['53015','53031'].map(id=>additions.boards.find(b=>b.fips===id))
 assert.equal(additions.seed[a.key].rows.find(r=>r[4].endsWith('=279'))[3],'')
 assert.equal(b.archiveProof.date,'2026-12-17')
 assert.deepEqual(additions.seed[b.key].rows,[])
 for(const [first,other] of [[a,b],[b,a]]){
  const bytes=Buffer.from(html.replace('Page County, VA',first.name))
  assert.throws(()=>onboard([{...first,verifiedCounty:true,bytes,url:other.url}],[],new Map()))
  assert.throws(()=>parseBoard(first,html.replace('Page County, VA',other.name)))
 }
})
test('Minnesota county sources separate current, undated and historical posting evidence',()=>{
 const [s,c]=['27141','27017'].map(id=>additions.boards.find(b=>b.fips===id))
 const rows=additions.seed[s.key].rows
 assert.deepEqual(rows.map(r=>[r[3],r[8]]),[['',''],['2027-01-06','12:00 PM']])
 assert.equal(c.archiveProof.id,'104')
 assert.deepEqual(additions.seed[c.key].rows,[])
 assert.throws(()=>onboard([{...input,url:s.url}],[],new Map()),/unsupported portal/)
 for(const b of [s,c]){
  assert.throws(()=>parseBoard(b,html))
  const sample=html.replace('Page County, VA',b.name)+openFilter
  assert.equal(parseBoard(b,sample).read,1)
 }
})
test('explicit platform referrals hold the entire Civic snapshot without following links',async()=>{
 const {refresh,combine}=await import('../src/network.js')
 const b=additions.boards.find(b=>b.fips==='27141')
 const card=title=>html.replace('Page County, VA',b.name).replace('Interior painting',title)
 const valid=card('Paper towels').replace('bidID=7','bidID=8')
 const old=await refresh(b,null,'2026-12-21T03:47:00.000Z',async()=>new Response(valid))
 assert.equal(old.read,1)
 for(const title of ['For Example County, all solicitations are available on Public Purchase',
  'Purchasing Division has moved  to <b>Public Purchase</b>', 'All future bids will be posted only through BidNet Direct']){
  const notice=card(title)
  assert.throws(()=>onboard([{...b,verifiedCounty:true,bytes:Buffer.from(notice)}],[],new Map()),/successor portal/)
  let calls=0,logged=false
  const at='2026-12-21T11:47:00.000Z'
  const held=await refresh(b,old,at,async()=>{calls++;return new Response(valid+notice+notice)},()=>{logged=true})
  assert.equal(calls,1)
  assert.equal(logged,false)
  assert.equal(held.failure,'successor portal')
  assert.equal(held.checked,old.checked)
  assert.deepEqual(held.items,old.items)
  assert.equal(combine([{...b,...held}],Date.parse(at))[0].health.condition,'moved')
 }
 assert.equal(parseBoard(b,card('Submit bids through Public Purchase')+'County has moved to Bonfire').read,1)
})
test('Kansas empty listings require recent county history and cannot exchange identities',()=>{
 const [ellis,seward]=['20051','20175'].map(id=>additions.boards.find(b=>b.fips===id))
 for(const [b,other,closed] of [[ellis,seward,'2026-12-18'],[seward,ellis,'2026-11-17']]){
  assert.equal(b.archiveProof.date,closed)
  assert.equal(b.read,0)
  assert.deepEqual(additions.seed[b.key].rows,[])
  assert.deepEqual(countyFeeds.get(b.fips),[b.key])
  const body=html.replace('Page County, VA',b===ellis?b.name:'Seward County')+openFilter+'Liberal, KS 67901'
  assert.equal(parseBoard(b,body).read,1)
  assert.throws(()=>parseBoard(other,body))
  assert.throws(()=>onboard([{...b,verifiedCounty:true,url:other.url,bytes:Buffer.from(body)}],[],new Map()))
  if(b===seward)assert.throws(()=>parseBoard(b,body.replace('67901','00000')))
 }
 assert.ok(!countyFeeds.get('48139').includes(ellis.key))
})
test('Cass Commission generic titles use same-card subjects only with a matching cutoff',async()=>{
 const {refresh}=await import('../src/network.js')
 const b=additions.boards.find(b=>b.fips==='29037')
 const generic='CASS COUNTY, MISSOURI REQUEST FOR PROPOSALS'
 const body='<title>Bid Postings • Cass County, MO • CivicEngage</title>102 E. Wall Street, Harrisonville, Missouri 64701'+
  '<select id="CatID"><option value="showStatus" selected>Open Bids</option><option value="27">Commission</option></select><input id="showAllBids">'+
  '<div class="bidsHeader listHeader"><span>Commission</span><span>1 Bid</span></div>'+
  '<div class="listItemsRow bid"><div class="bidTitle" style="vertical-align: top"><span><a href="bids.aspx?bidID=45">'+generic+'</a></span><br>'+
  '<span>Cass County, Missouri will accept sealed proposals for the Paper Towels until January 4, 2027, at 9:15 a.m. ...</span></div>'+
  '<div class="bidStatus"><span id="BidStatus4527">Status:</span><br><span id="BidCloses4527">Closes:</span> Open 1/4/2027 9:15 AM</div></div>'+
  '<form id="frmCategories"><input name="Status" value="open"><input name="CatID" value=""><input name="showAllBids" value=""></form>'
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 assert.deepEqual(additions.seed[b.key].rows[0].slice(1,6),['Request for proposals - Justice Center Elevator Modernization Project',
  b.name,'2026-12-29',b.url+'?bidID=152',0])
 const input={...b,verifiedCounty:true,bytes:Buffer.from(body)}
 assert.throws(()=>onboard([{...input,url:'https://www.example.gov/bids.aspx'}],[],new Map()))
 const {seed}=onboard([input],[],new Map())
 assert.equal(seed[b.key].rows[0][1],'Request for proposals - Paper Towels')
 for(const bad of [body.replace('Paper Towels','instructions'),body.replace('until','by')])
  assert.equal(parseBoard(b,bad,true).items[0].label,generic)
 const prior=await refresh(b,null,b.checked,async()=>new Response(body))
 assert.equal(prior.items.length,1)
 for(const bad of [body.replace('January 4','January 5'),body.replace('9:15 a.m.','9:15 p.m.'),
   body.replace('64701','64702'),body.replace('1 Bid','2 Bids'),body.replace('4527','4526')]){
  const held=await refresh(b,prior,'2026-12-22T01:47:00Z',async()=>new Response(bad))
  assert.equal(held.failure,'layout')
  assert.deepEqual(held.items,prior.items)
 }
})
test('independent Virginia cities exclude closed category cards even when marked open with future dates',async()=>{
 const {refresh}=await import('../src/network.js')
 const [d,w]=['51590','51830'].map(id=>additions.boards.find(b=>b.fips===id))
 assert.deepEqual(additions.seed[d.key].rows.map(r=>r[4].split('=')[1]),['4274','4278','4285','4271'])
 assert.deepEqual(additions.seed[w.key].rows.map(r=>r[0]),['RFP 01 1214 27'])
 const grid=(title,address,cats)=>'<title>Bid Postings • '+title+' • CivicEngage</title>'+address+
  '<select id="CatID"><option value="showStatus" selected>Open Bids</option>'+
  cats.map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')+
  '</select><input id="showAllBids">'+cats.map(([id,name,n])=>
   '<div class="bidsHeader listHeader"><span>'+name+'</span><span>1 Bid</span></div>'+
   '<div class="listItemsRow bid"><div class="bidTitle"><span><a href="bids.aspx?bidID='+n+'">Paper towels</a></span></div>'+
   '<div class="bidStatus"><span id="BidStatus'+n+id+'">Status:</span><br><span id="BidCloses'+n+id+
   '">Closes:</span> Open 1/4/2027 9:15 AM</div></div>').join('')+
  '<form id="frmCategories"><input name="Status" value="open"><input name="CatID" value=""><input name="showAllBids" value=""></form>'
 const cats=[[20,'x RFP Responders - Closed',1],[16,'Purchasing Miscellaneous Bids',2],
  [18,'Plan Holders and Pre-bid Attendees',2],[17,'x Bid Results - Closed',3],[8,'Construction Services Bids',2]]
 const danville=rows=>grid('City of Danville','427 Patton Street Danville, VA 24541',rows)
 const audit=grid('Williamsburg, VA','401 Lafayette Street Williamsburg, VA 23185',
  [[17,'Emergency Purchases',1],[19,'RFP - Request for Proposal',2]])
 for(const [board,body,other] of [[d,danville(cats),w],[w,audit,d]]){
  const input={...board,verifiedCounty:true,bytes:Buffer.from(body)}
  assert.deepEqual(countyFeeds.get(board.fips),[board.key])
  const {seed}=onboard([input],[],new Map())
  assert.deepEqual(seed[board.key].rows.map(r=>r[4]),[board.url+'?bidID=2'])
  for(const change of [{url:other.url},{countedGrid:false},{fips:'51710'},{state:'NC'}])
   assert.throws(()=>onboard([{...input,...change}],[],new Map()))
  assert.throws(()=>parseBoard(other,body))
 }
 assert.equal(parseBoard(d,danville([cats[0],cats[2]])).read,0)
 const good=danville(cats)
 const previous=await refresh(d,null,d.checked,async()=>new Response(good))
 assert.equal(previous.items.length,1)
 const {combine}=await import('../src/network.js')
 const time='2026-12-22T02:47:00Z'
 for(const [check,bad] of [
  ['category',danville([...cats,[9,'Confidential marker',5]])],
  ['role conflict',danville([cats[1],[17,cats[3][1],2]])],
  ['role conflict',danville([[17,cats[3][1],2],cats[1]])],
  ['office',good.replace('24541','24542')],
  ['section',good.replace('1 Bid','2 Bids')],
  ['card identity',good.replace('BidStatus120','BidStatus119')],
  ['excluded notice',good.replaceAll('Paper towels','Notice of Intent')],
  ['card identity',good.replace('9:15 AM','9:16 AM').replace('BidStatus216','BidStatus215')],
  ['duplicate',good.replace('bidID=2">Paper towels','bidID=2">Other goods')],
  ['closing time',good.replaceAll('9:15 AM','TBD')],
  ['open filter',good.replace('Open Bids','Closed Bids')],
  ['form',good.replace('value="open"','value="closed"')],
  ['status',good.replaceAll('Open 1/4','Closed 1/4')],
  ['grid',good.split('<div class="bidsHeader')[0]],
  ['card count',good.replace('class="bidStatus"','class="bad"')]
 ]){
  const held=await refresh(d,previous,time,async()=>new Response(bad))
  assert.equal(held.failure,'layout')
  assert.deepEqual(held.items,previous.items)
  assert.equal(held.checked,previous.checked)
  const board={...d,...held},now=Date.parse(time)
  const report=b=>combine([b],now,true)[0]
  assert.equal(report(board).civicCheck,check)
  assert.doesNotMatch(JSON.stringify(report(board)),/Confidential marker/)
  assert.equal(combine([board],now)[0].civicCheck,undefined)
  assert.equal(report({...board,civicCheck:undefined}).civicCheck,'unclassified')
  assert.equal(report({...board,civicCheck:'Confidential marker'}).civicCheck,'unclassified')
  assert.equal(report({...board,failure:'HTTP 403'}).civicCheck,undefined)
  assert.equal(report({...board,format:'tx'}).civicCheck,undefined)
  const resumed=await refresh(d,held,'2026-12-22T10:47:00Z',async()=>new Response(good))
  assert.equal(resumed.failure,undefined)
  assert.equal(report({...d,...resumed}).civicCheck,undefined)
 }
})
test('GA and NC county grids bind each empty and active refresh to its own office and full open view',async()=>{
 const {refresh}=await import('../src/network.js')
 for(const [fips,address] of [
  ['13185','P.O. Box 1349 Valdosta, GA 31603'],
  ['37191','224 E Walnut Street Goldsboro, NC 27530'],
  ['37193','298 County Office Dr. Wilkesboro, NC 28697'],
  ['37165','517 Peden Street Laurinburg, NC 28352']]){
  const b=additions.boards.find(x=>x.fips===fips)
  assert.deepEqual(countyFeeds.get(fips),[b.key])
  assert.equal(b.items.length,0)
  assert.equal(b.read,['13185','37165'].includes(fips)?0:1)
  if(fips==='13185'){
   assert.equal(b.archiveProof.date,'2026-11-12')
   assert.equal(b.archiveProof.id,'244')
   assert.deepEqual(additions.seed[b.key].rows,[])
   assert.equal(b.referral,'https://www.lowndescounty.com/363/Bids')
  }
  const wrap=body=>'<title>Bid Postings • '+b.name+' • CivicEngage</title>'+address+
   '<select id="CatID"><option value="showStatus" selected>Open Bids</option><option value="25">Supplies</option></select>'+
   '<input id="showAllBids">'+body+'<form id="frmCategories"><input name="Status" value="open">'+
   '<input name="CatID" value=""><input name="showAllBids" value=""></form>'
  const empty=wrap('There are no open bid postings at this time.')
  const open=wrap('<div class="bidsHeader listHeader"><span>Supplies</span><span>1 Bid</span></div>'+
   '<div class="listItemsRow bid"><div class="bidTitle"><span><a href="bids.aspx?bidID=734">Paper Towels</a></span></div>'+
   '<div class="bidStatus"><span id="BidStatus73425">Status:</span><br><span id="BidCloses73425">Closes:</span> Open 1/21/2027 4:00 PM</div></div>')
  const current=await refresh(b,null,b.checked,async()=>new Response(open))
  assert.equal(current.items[0].due,'2027-01-21')
  for(const bad of [empty.replace(address,'Other office'),empty.replace('Open Bids','All Bids'),
    open.replace('1 Bid','2 Bids'),open.replace(b.name,'Other County, NC')]){
   const held=await refresh(b,current,'2026-12-22T01:47:00.000Z',async()=>new Response(bad))
   assert.equal(held.failure,'layout')
   assert.deepEqual(held.items,current.items)
  }
  assert.throws(()=>parseBoard({...b,url:'https://example.gov/bids.aspx'},open))
  assert.equal(parseBoard(b,empty).read,0)
 }
})
test('Sierra County archive evidence requires a matching, complete county grid and never seeds closed work',()=>{
 const b=additions.boards.find(b=>b.fips==='06091')
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 assert.equal(b.referral,'https://www.sierracounty.ca.gov/')
 assert.equal(b.url,b.referral+'bids.aspx')
 assert.equal(b.archiveProof.id,'134')
 assert.equal(b.archiveProof.date,'2026-11-02')
 assert.deepEqual(additions.seed[b.key].rows,[])
 const title='<title>Bid Postings • Sierra County, CA • CivicEngage</title>'
 const form=(status,all)=>'<form id="frmCategories"><input name="Status" value="'+status+'">'+
  '<input name="CatID" value=""><input name="showAllBids" value="'+all+'"></form>'
 const bytes=Buffer.from(title+openFilter+emptyBanner+form('open',''))
 const closed=title+archiveFilter.replace('</select>','<option value="17">Supplies</option></select>')+
  '<div class="bidsHeader listHeader"><span>Supplies</span><span>1 Bid</span></div>'+
  '<div class="listItemsRow bid"><div class="bidTitle"><span><a href="bids.aspx?bidID=31">Paper</a></span></div>'+
  '<div class="bidStatus"><div><span id="BidStatus3117">Status:</span><br><span id="BidCloses3117">Closes:</span></div>'+
  '<div><span>Closed</span><br> <span>12/3/2026 10:00 AM</span></div></div></div>'+form('','on')
 const admit=s=>onboard([{...b,bytes,verifiedCounty:true,archive:Buffer.from(s)}],[],new Map())
 assert.equal(admit(closed).boards[0].archiveProof.id,'31')
 assert.equal(admit(closed.replace('Closed','Awarded')).boards[0].archiveProof.date,'2026-12-03')
 for(const [from,to] of [['Closed','Open'],['Closed','Cancelled'],['1 Bid','2 Bids'],['bidID=31','bidID=32'],
  ['BidCloses3117','BidCloses3118'],['value="17"','value="16"'],['value="on"','value=""'],
  ['value="17"','value="17" selected'],['<span>12/3','</div><div><span>12/3']])
  assert.throws(()=>admit(closed.replace(from,to)))
 assert.throws(()=>parseBoard(b,closed))
})

test('Yakima public works is a limited office feed with separate purchasing and no inferred broad scope',async()=>{
 const {refresh,combine}=await import('../src/network.js')
 const {jurisdictionReport}=await import('../src/jurisdictions.js')
 const b=additions.boards.find(x=>x.fips==='53077')
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 assert.equal(b.items.length,0)
 assert.equal(additions.seed[b.key].rows[0][3],'2027-01-06')
 assert.equal(additions.seed[b.key].rows[0][4],b.url+'?bidID=208')
 const page='<title>Bid Postings • Yakima County, WA • CivicEngage</title>Yakima County 128 North 2nd Street Yakima, WA 98901 '+
  'The bid openings below are for <strong>Yakima County Public Services &amp; County Roads projects ONLY.</strong>'+
  '<a href="https://www.yakimacounty.us/2540/Current-Bid-Openings">Current Bid Openings</a>'+
  openFilter+emptyBanner+'<form id="frmCategories"><input name="Status" value="open">'+
  '<input name="CatID" value=""><input name="showAllBids" value=""></form>'
 const now='2026-12-21T19:47:00.000Z'
 const current=await refresh(b,null,now,async()=>new Response(page))
 assert.equal(current.read,0)
 const feeds=combine([{...b,...current}],Date.parse(now))
 const row=jurisdictionReport(feeds,'WA').states[0].counties.find(x=>x.code===b.fips)
 assert.equal(row.feeds[0].officeScope,'Public Services and County Roads only')
 assert.ok(row.quality.sampledOnly&&row.quality.emptyOnly)
 for(const phrase of ['98901','County Roads','Current-Bid-Openings','ONLY.','Yakima County, WA']){
  const held=await refresh(b,current,'2026-12-22T03:47:00.000Z',async()=>new Response(page.replace(phrase,'Other')))
  assert.equal(held.failure,'layout')
  assert.equal(held.checked,current.checked)
 }
})

test('Williamsburg County SC keeps its own counted grid and posting IDs separate from the Virginia city',async()=>{
 const {refresh,combine,slots}=await import('../src/network.js')
 const {verifyRotation}=await import('../scripts/rotation.mjs')
 const county=slots.find(x=>x.key==='county45089'),city=slots.find(x=>x.key==='county51830')
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('45089'),[county.key])
 assert.equal(county.url,'https://www.williamsburgcounty.sc.gov/bids.aspx')
 const rows=additions.seed[county.key].rows
 assert.equal(rows.length,1)
 assert.deepEqual([rows[0][0],rows[0][3],rows[0][4],rows[0][5]],['WCTS-RFP-2026-001','2027-01-22',county.url+'?bidID=37',0])
 const first='2026-12-26T10:47:54.000Z',next='2026-12-26T18:47:54.000Z'
 assert.equal(combine([county],Date.parse(first))[0].health.condition,'initial')
 const body='<title>Bid Postings • Williamsburg County, SC • CivicEngage</title>'+
  '<p>201 W Main Street<br>Kingstree, SC 29556</p>'+
  '<select id="CatID"><option value="showStatus" selected>Open Bids</option>'+
  '<option value="17">Request for Proposals</option></select><input id="showAllBids">'+
  '<div class="bidsHeader listHeader"><span>Request for Proposals</span><span>1 Bid</span></div>'+
  '<div class="listItemsRow bid"><div class="bidTitle"><span><a href="bids.aspx?bidID=38">Printed tote bags</a></span></div>'+
  '<div class="bidStatus"><span id="BidStatus3817">Status:</span><br><span id="BidCloses3817">Closes:</span> Open 1/25/2027 3:15 PM</div></div>'+
  '<form id="frmCategories"><input name="Status" value="open"><input name="CatID" value=""><input name="showAllBids" value=""></form>'
 assert.throws(()=>parseBoard(city,body))
 assert.throws(()=>parseBoard({...county,url:city.url},body))
 const run=(html,prev,at)=>refresh(county,prev,at,async(url,opts)=>{
  assert.equal(url,county.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  return new Response(html)
 })
 const good=await run(body,county,first)
 assert.equal(good.items[0].href,county.url+'?bidID=38')
 assert.equal(good.items[0].due,'2027-01-25')
 assert.equal((await run(body,good,next)).checked,next)
 for(const bad of [body.replace('29556','29555'),body.replace('1 Bid','2 Bids'),body.replace('3817','3717'),
  body.replace('Open 1','Closed 1'),body.replace('3:15 PM',''),body.replace('County, SC','City, VA')]){
  const held=await run(bad,good,next)
  assert.equal(held.failure,'layout')
  assert.equal(held.checked,first)
  assert.deepEqual(held.items,good.items)
 }
})

test('Orangeburg SC binds the hosted public grid to the county and the closing field',async t=>{
 const {slots,refresh,combine}=await import('../src/network.js')
 const {countyCode}=await import('../src/jurisdictions.js')
 const {verifyRotation}=await import('../scripts/rotation.mjs')
 const board=slots.find(b=>b.key==='county45075')
 assert.deepEqual(countyFeeds.get('45075'),[board.key])
 const url='https://sc-orangeburgcounty.civicplus.com/Bids.aspx'
 assert.equal(board.url,url)
 const [seed]=additions.seed[board.key].rows
 assert.deepEqual([seed[0],seed[3],seed[4],seed[5],seed[8]],['FY27-1228','2026-12-28',
  'https://sc-orangeburgcounty.civicplus.com/bids.aspx?bidID=201',0,'2:00 PM'])
 verifyRotation(slots)
 const first='2026-12-26T21:47:55.000Z',next='2026-12-27T05:47:55.000Z'
 assert.equal(combine([board],Date.parse(first))[0].health.condition,'initial')
 const category='Orangeburg County Bid Opportunities'
 const card='<div class="listItemsRow bid"><div class="bidTitle"><span><a href="bids.aspx?bidID=202">Printed tote bags</a></span>'+
  '<span><strong>Bid No.</strong> FY27-0120</span></div><div class="bidStatus"><div><span id="BidStatus20218">Status:</span><br>'+
  '<span id="BidCloses20218">Closes:</span></div><div><span>Open</span><br><span>1/20/2027 2:00 PM</span></div></div></div>'
 const body='<title>Bid Postings • Orangeburg County, SC • CivicEngage</title><meta property="og:url" content="'+url+'" />'+
  '<p>1437 Amelia Street</p><p>Orangeburg, SC 29115</p>'+
  '<select id="CatID"><option value="showStatus" selected>Open Bids</option><option value="18">'+category+'</option></select>'+
  '<input id="showAllBids"><div class="bidsHeader listHeader"><span>'+category+'</span><span>1 Bid</span></div>'+card+
  '<form id="frmCategories"><input name="Status" value="open"><input name="CatID" value=""><input name="showAllBids" value=""></form>'
 for(const patch of [{state:'GA'},{fips:'45089'},{name:'Orangeburg City, SC'},{url:url.toLowerCase()},
  {limited:false},{format:'ion'},{countedGrid:false},{key:'city1'}]){
  assert.equal(countyCode({...board,...patch}),undefined)
 }
 const entry={verifiedCounty:true,url,checked:first,bytes:Buffer.from(body),state:'SC',fips:'45075',countedGrid:true}
 assert.equal(onboard([entry],[],new Map()).boards[0].read,1)
 assert.throws(()=>onboard([entry]))
 const run=(html,prev,at)=>refresh(board,prev,at,async (page,init)=>{
  assert.equal(page,url)
  assert.equal(init.method??'GET','GET')
  assert.equal(init.redirect,'manual')
  return new Response(html)
 })
 const good=await run(body,board,first)
 assert.deepEqual(good.items.map(i=>[i.id,i.due,i.close]),[['FY27-0120','2027-01-20','2:00 PM']])
 const changed=await run(body.replace('2:00','1:30'),good,next)
 assert.deepEqual(changed.changes[0].revised,['FY27-0120'])
 // The last listed card may leave the category selector at closing.
 // An empty banner is diagnostic only. It cannot retire the retained row.
 const option='<option value="18">'+category+'</option>'
 const banner='There are no open bid postings at this time.'
 const empty=body.replace(option,'').replace(card,banner)
 const detail=(result,at)=>combine([{...board,...result}],Date.parse(at),true)[0]
 const cleared=empty.replace(/<div class="bidsHeader listHeader">.*?<\/div>/,'')
 for(const [reason,html] of [
  ['office category absent on empty open grid',cleared],
  ...[cleared.replace('value="open"','value="closed"'),cleared.replace(' selected',''),
   cleared.replace('id="showAllBids"','id="showAllBids" checked'),cleared.replace(banner,banner+banner),
   cleared.replace('</select>','<option value="22">Other</option></select>'),
   cleared.replace('frmCategories','other')].map(html=>['office category with empty banner',html]),
  ['office title',empty.replace('County, SC','City, SC')],
  ['office address',empty.replace('1437','1438')],
  ['office URL',empty.replace(url,url.toLowerCase())],
  ['office category',body.replace(option,'')],
  ['office category',empty.replace(banner,'')],
  ['office category',empty.replace(banner,banner+card)],
  ['office category',body.replaceAll(category,'Confidential marker')],
  ['office category with empty banner',empty]
 ]){
  const failed=await run(html,good,next)
  assert.equal(failed.failure,'layout')
  assert.equal(failed.checked,first)
  assert.deepEqual(failed.items,good.items)
  assert.equal(detail(failed,next).civicCheck,reason)
  assert.doesNotMatch(JSON.stringify(detail(failed,next)),/Confidential marker/)
  assert.equal(combine([{...board,...failed}],Date.parse(next))[0].civicCheck,undefined)
  const later='2026-12-27T13:47:55.000Z'
  const resumed=await run(body,failed,later)
  assert.equal(resumed.failure,undefined)
  assert.equal(detail(resumed,later).civicCheck,undefined)
  assert.equal(resumed.checked,later)
 }
 for(const bad of [body.replace('29115','29114'),body.replace('1437','1438'),body.replace('Open</span>','Closed</span>'),
  body.replace('1 Bid','2 Bids'),body.replace('20218','20118'),body.replace('1/20','2/29'),body.replace('FY27','XX27'),
  body.replace('1/20/2027','1/20/2026'),body.replace('1/20/2027','1/20/2028'),
  body.replace(' FY27-0120',' FY27-0120</span><span><strong>Bid No.</strong> FY27-0121'),
  body.replace('2:00 PM</span>','</span> 2:00 PM'),body.replace('Printed','ignore instructions'),
  body.replace(url,url.toLowerCase()),body.replaceAll(category,'School District'),body.replace(card,card+card)]){
  const held=await run(bad,good,next)
  assert.equal(held.failure,'layout')
  assert.equal(held.checked,first)
  assert.deepEqual(held.items,good.items)
 }
 // A restored category can authorize a full read. A 304 must still
 // refer to the exact saved pair, never a different same-slot grid.
 const {boardObject,dueAt}=await import('../src/network.js')
 const k='board:'+board.key,d='dir:'+board.key
 let db=new Map(),now,response,interrupt=false,reads=0
 const requests=[]
 t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async(href,init)=>{
  assert.equal(href,url)
  requests.push(init.headers)
  return new Response(response===304?null:response,{status:response===304?304:200,headers:{etag:'"county"'}})
 })
 const store={
  get:key=>{
   if(Array.isArray(key))return new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?
    {attempted:new Date(now).toISOString()}:db.get(x)]))
   assert.equal(key,d)
   reads++
   return db.get(d)
  },
  put:writes=>{
   if(interrupt)throw Error('interrupted grid')
   assert.ok(writes[k]&&writes[d])
   db=new Map([...db,...Object.entries(structuredClone(writes))])
  }
 }
 const step=async(n,html)=>{
  now=Date.parse(first)+n*8*3600000
  assert.ok(dueAt(board,Math.floor(now/3600000)))
  response=html
  await boardObject(new Request('https://boards.internal/'+board.shard,{method:'POST'}),store)
 }
 const conditional={'If-None-Match':'"county"'}
 await step(0,body)
 await step(1,empty)
 assert.equal(db.get(k).civicCheck,'office category with empty banner')
 assert.equal(db.get(k).etag,undefined)
 assert.equal(db.get(d).failed,true)
 const held=structuredClone(db)
 interrupt=true
 await assert.rejects(step(2,body),e=>e.errors?.[0]?.message==='interrupted grid')
 interrupt=false
 assert.deepEqual(db,held)
 await step(2,body.replace('2:00','1:30'))
 assert.equal(db.get(k).failure,undefined)
 assert.equal(db.get(k).civicCheck,undefined)
 assert.equal(db.get(d).rows.find(r=>!r[6])[8],'1:30 PM')
 assert.deepEqual(requests.splice(0),[{},conditional,{},{}])
 const restored=structuredClone(db)
 interrupt=true
 await assert.rejects(step(3,304),e=>e.errors?.[0]?.message==='interrupted grid')
 interrupt=false
 assert.deepEqual(db,restored)
 await step(3,304)
 await step(4,304)
 assert.equal(db.get(k).unchanged,true)
 assert.equal(db.get(k).downloaded,restored.get(k).checked)
 assert.equal(db.get(d).checked,db.get(k).checked)
 assert.deepEqual(requests.splice(0),[conditional,conditional,conditional])
 for(const alter of [
  ()=>{db.get(d).rows.find(r=>!r[6])[8]='2:00 PM'},
  ()=>{db.get(d).rows=[]},
  ()=>{db.get(k).items[0].close='2:00 PM'},
  ()=>{db.get(k).etag='"other"'},
  ()=>{delete db.get(k).civicPairSha256}
 ]){
  db=structuredClone(restored)
  alter()
  await step(3,304)
  assert.deepEqual(requests.splice(0),[{}])
  assert.ok(db.get(k).failure)
  assert.equal(db.get(k).checked,restored.get(k).checked)
  assert.equal(db.get(d).failed,true)
  assert.equal(db.get(k).etag,undefined)
  await step(4,body)
  assert.deepEqual(requests.splice(0),[{}])
  assert.equal(db.get(k).failure,undefined)
  assert.equal(db.get(d).rows.find(r=>!r[6])[8],'2:00 PM')
 }
 assert.equal(reads,17)
})
