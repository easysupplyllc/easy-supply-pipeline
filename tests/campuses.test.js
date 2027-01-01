import test from 'node:test'
import assert from 'node:assert/strict'
import {campusFeeds,slots,combine,dueAt,refresh,boardSeed} from '../src/network.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {manualRoutes} from '../public/markets.js'
import {parseBoard} from '../src/boards.js'
const at='2026-12-30T21:00:00Z'
test('dedicated higher education boards stay outside geographic coverage',()=>{
 const c=combine(campusFeeds,Date.parse(at))
 const report=jurisdictionReport(c)
 assert.equal(report.universities.length,44)
 assert.equal(report.universities.filter(r=>r.key==='uwprojects'&&r.state==='WI').length,1)
 assert.equal(report.universities.filter(r=>r.key==='uncsystem'&&r.state==='NC').length,1)
 assert.equal(report.universities.filter(r=>r.key==='tntech'&&r.state==='TN').length,1)
 assert.equal(report.universities.filter(r=>r.key==='wlu'&&r.state==='WV').length,1)
 assert.equal(report.universities.filter(r=>r.key==='uofl'&&r.state==='KY').length,1)
 assert.equal(report.universities.filter(r=>r.key==='cwi'&&r.state==='ID').length,1)
 assert.deepEqual(report.universities.map(r=>r.key).sort(),campusFeeds.map(b=>b.key).sort())
 assert.equal(report.universities.filter(r=>r.key==='waubonsee'&&r.state==='IL').length,1)
 assert.equal(report.totals.currentStatePortals,0)
 assert.equal(report.totals.currentDirect,0)
 assert.deepEqual(jurisdictionReport(c,'FL').universities.map(x=>x.key).sort(),['bfucf','jgFSU','jgFlorida'])
 assert.match(manualRoutes(report),/Florida State University/)
 const newBoards=campusFeeds.filter(b=>b.campusOrg)
 assert.equal(newBoards.reduce((n,b)=>n+boardSeed[b.key].rows.length,0),23)
 for(const b of newBoards)assert.ok(boardSeed[b.key].rows.every(r=>r[4]===b.url&&r[3]&&r[0]))
 for(const b of slots.filter(x=>x.format==='jaggaer')){
  const hits=Array.from({length:16},(_,i)=>dueAt(b,i)).filter(Boolean).length
  assert.equal(hits,campusFeeds.includes(b)?1:2)
 }
})
test('a wrong campus, repeated event or incomplete listing cannot overwrite a good capture',async()=>{
 const b=campusFeeds.find(x=>x.key==='jgFSU')
 const head='<title>FSU Public Bid Opportunities</title><button id="PhoenixNavLink_PHX_NAV_SourcingOpenForBid"></button>'
 const row='<tr><span>Open</span><a class="btn-link-header" href="?secret">Promotional Products</a><div id="SourcingPublicSite_LABEL_NUMBER"><div class="phx data-row-content">ITN 1</div><div id="SourcingPublicSite_LABEL_CLOSE"><div class="phx data-row-content">1/5/2027, 2:00 PM EST</div></tr>'
 const prev=await refresh(b,null,at,async()=>new Response(head+row))
 assert.equal(prev.items[0].href,b.url)
 for(const html of [head+row+row,head+row+'<span>Open</span>',head.replace('FSU','Florida')+row]){
  assert.throws(()=>parseBoard(b,html))
  const next=await refresh(b,prev,at,async()=>new Response(html))
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,prev.items)
 }
})
