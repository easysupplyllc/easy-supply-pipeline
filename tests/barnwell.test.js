import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh} from '../src/network.js'
import {countyFeeds,jurisdictionReport} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'

const board=slots.find(b=>b.key==='cobarnwellcountysc')
const title='<title>Bid Postings • Barnwell, SC • CivicEngage</title>'
const grid='<select id="CatID"><option value="showStatus" selected>Open Bids</option></select><input id="showAllBids">'
const footer='<a href="/Bids.aspx">Bids</a>Barnwell County<br>Administration Building<br>57 Wall Street<br>Barnwell, SC 29812'
const banner='There are no open bid postings at this time.'
const row='<div class="bidTitle"><a href="bids.aspx?bidID=11">Paper supplies</a></div><div class="bidStatus">Status: Closes: Open 1/22/2027 3:00 PM</div>'
const empty=title+grid+banner+footer
test('Barnwell is one direct county feed, sharing its rotation with Charlton County and requiring a fresh body',async()=>{
 assert.deepEqual(countyFeeds.get('45011'),[board.key])
 assert.deepEqual([board.slot,board.shard,board.every,board.limited],[3,13,16,true])
 const partner=slots.find(b=>b.key==='county13049')
 assert.deepEqual([partner.slot,partner.shard,partner.every],[11,13,16])
 assert.equal(slots.filter(b=>b.url===board.url).length,1)
 const at='2026-12-21T11:47:00.000Z'
 const report=b=>jurisdictionReport(combine([b],Date.parse(at))).totals.currentDirect
 const prev={...board,downloaded:'2026-12-21T03:47:00.000Z',attempted:'2026-12-21T03:47:00.000Z',etag:'"old"'}
 assert.equal(report(prev),0)
 const next=await refresh(board,prev,at,async(url,opts)=>{
  assert.equal(url,board.url)
  assert.deepEqual(opts.headers,{})
  return new Response(empty)
 })
 assert.equal(next.confirmedUrl,board.url)
 assert.equal(next.read,0)
 assert.equal(report({...board,...next}),1)
 assert.equal(parseBoard(board,title+grid+row+footer).read,1)
})
test('Barnwell refuses city, ambiguous address, filtered archive and mixed grids',()=>{
 for(const s of [empty.replace('County','City'),empty.replace('29812','29813'),empty.replace('SC •','NC •'),
  empty.replace('showStatus','All'),empty.replace(banner,row+banner),empty.replace(banner,row.replace('Open','Closed'))])
  assert.throws(()=>parseBoard(board,s),/layout/)
 assert.throws(()=>parseBoard({...board,url:'https://example.org/bids.aspx'},empty),/layout/)
})
test('stored empty grid awaits county evidence without inventing a failure or clearing holds',async()=>{
 const {network}=await import('../src/network.js')
 const at=new Date().toISOString()
 const saved={read:0,items:[],checked:at,attempted:at}
 const env={REVIEW_LOG:{getByName:name=>({fetch:async()=>Response.json({
  shard:Number(name.split('-').at(-1)),updates:{['board:'+board.key]:saved}
 })})}}
 const get=async()=>(await network(env)).find(r=>r.key===board.key)
 const pending=await get()
 assert.equal(pending.health.condition,'initial')
 assert.equal(pending.health.lastAttempt,at)
 assert.equal(pending.refreshed,0)
 assert.equal(pending.originVerified,false)
 saved.failure='HTTP 403'
 saved.manualHold=true
 const blocked=await get()
 assert.equal(blocked.health.condition,'restricted')
 assert.equal(blocked.health.nextCheck,null)
 delete saved.failure
 delete saved.manualHold
 saved.confirmedUrl=board.url
 assert.equal((await get()).refreshed,1)
})
