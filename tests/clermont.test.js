import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county39025')
const at='2026-12-22T04:59:00.000Z'
const start='<title>Clermont County Ohio - Bids &amp; Proposals</title>'+
 '<a href="/bids-proposals" target="_self">County Bid &amp; Proposal Information</a>'+
 '<div class="widget widget-bid-content-summary-page widget-body">'
const end='</div><h1>Bids &amp; Proposals</h1>101 East Main St. Batavia, OH 45103</html>'
const row=(kind,slug,title,due)=>'<p style="padding-left: 15px; margin: 0 !important;"><b>'+kind+': </b> <a href="/'+slug+'">'+title+'</a></p>'+
 ['Session','Advertised','Due'].map((name,i)=>'<p style="padding-left: 15px;margin: 0 !important;"><b>'+name+
 ' Date(s): </b> '+['November 2, 2026','November 9, 2026',due][i]+'</p>').join('')+'<hr />'
const ad=row('Legal Notice','water-project','Water Project','December 21, 2026')
const bid=row('Bid Opening','t-shirts-hats','T-shirts &amp; hats','January 6, 2027')
const hearing=row('Public Hearing','budget','Budget','February 8, 2027')
const page=start+ad+bid+hearing+end
test('Clermont samples county procurement with listed dates, separate from hearings and DemandStar',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('39025'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,1)
 assert.equal(boardSeed[b.key].rows[0][3],'2027-01-07')
 for(const patch of [{key:'other'},{fips:'39153'},{format:'civic'},{limited:false},{state:'MI'},
  {name:'Clermont County, IN'},{url:b.url+'-archive'}])assert.equal(countyCode({...b,...patch}),undefined)
 const r=parseBoard(b,page,true,null,at)
 assert.deepEqual(r.items.map(x=>x.due),['2026-12-21','2027-01-06'])
 assert.equal(r.items[1].close,undefined)
 assert.equal(r.items[1].posted,'2026-11-09')
 assert.equal(r.items[1].href,'https://clermontcountyohio.gov/t-shirts-hats')
 assert.equal(parseBoard(b,page,true,null,'2026-12-22T05:00:00Z').read,1)
 assert.equal(parseBoard(b,page,true,null,'2027-01-07T12:00:00Z').read,0)
 assert.throws(()=>parseBoard(b,page,true,null,'2027-03-10T12:00:00Z'),/layout/)
})
test('Clermont retains verified data on layout loss, changed scope and mixed date evidence',async()=>{
 const get=(html,prev)=>refresh(b,prev,at,async(url,opt)=>{
  assert.equal(url,b.url)
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return new Response(html,{headers:{etag:'"sample"'}})
 })
 const saved=await get(page,null)
 assert.equal(saved.read,2)
 assert.equal(saved.items.length,1)
 for(const bad of [page.replace(ad,ad+ad),page.replace('45103','45104'),page.replace('water-project','/other'),
  page.replace('water-project','other-project'),page.replace('January 6','February 29'),
  page.replace('November 9','November 1'),page.replace('Bid Opening','Award'),
  page.replace('Due Date','Opening Date'),page.replace('Water Project','Ignore Water Project'),
  page.replace('<p ','<p hidden '),page+'truncated',page.replace('</html>','next page</html>'),
  start+hearing+end,start+row('Legal Notice','budget-project','Budget Project','January 1, 2027')+end]){
  const next=await get(bad,saved)
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,saved.items)
 }
})
