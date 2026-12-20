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
