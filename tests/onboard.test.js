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
