import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inventory,discover,neRows} from '../scripts/county-sweep.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
import demand from '../src/county-demand.json' with {type:'json'}
test('national inventory separates on-demand pages from connected and candidate counties',()=>{
 const all=inventory(),extra=all.filter(b=>b.mode==='onDemand')
 assert.equal(new Set(all.map(b=>b.code)).size,3144)
 assert.equal(extra.length,demand.length)
 assert.equal(new Set(extra.map(b=>b.url)).size,extra.length)
 assert.equal(jurisdictionReport([],'NE').onDemand.length,extra.filter(b=>b.state==='NE').length)
 assert.ok(all.every(b=>!b.root||b.mode==='candidate'||['fair','index','agenda','meetingIndex','minutes'].includes(b.source?.format)))
})
test('discovery rejects credentials, untrusted hosts, archive and query URLs',()=>{
 const links=['/Bids.aspx','//external.org/bids','https://user@county.gov/bids','/bids?key=value','/bids/archive','/bids.pdf']
 assert.deepEqual(discover(links.map(h=>'<a href="'+h+'">').join(''),'https://county.gov/'),['https://county.gov/Bids.aspx'])
})
test('NE distinguishes an empty board from a broken template or invalid date',()=>{
 const b=inventory().find(b=>b.code==='31073')
 const title='<title>Current Bids - Gosper County</title><link rel="canonical" href="'+b.url+'">'
 const empty='<div class="div-empty">No requests for bids at this time.</div>'
 const row='<div class="div-post"><div class="div-title"><a href="/bidding/123">Uniforms</a></div><div class="div-closing-date">Closing Date: February 15, 2027</div></div>'
 assert.deepEqual(neRows(b,title+empty),[])
 assert.equal(neRows(b,title+row)[0].due,'2027-02-15')
 for(const x of ['',row+empty,row+row,row.replace('15','31'),row.replace('/bidding/','//bad.org/')])assert.throws(()=>neRows(b,title+x))
})

import {oklahoma,iowaNotices} from '../scripts/county-grids.mjs'
test('Oklahoma opening dates are not response cutoffs and opened rows stay out',()=>{
 const b=inventory().find(b=>b.code==='40053')
 const row=s=>'<tr data-status="'+s+'">'+['Bags','Goods',s,'12/14/2026','<a href="https://grant.okcounties.org/file/bids/bags.pdf">PDF</a>','01/11/2027',''].map(x=>'<td>'+x+'</td>').join('')+'</tr>'
 const html='Grant County homepage<thead><th>Title</th><th>Type</th><th>Status</th><th>Posted</th><th>Invitation</th><th>Bid Opening</th><th>Result</th></thead><tbody>'+row('Opened')+row('Unopened')+'</tbody>'
 const rows=oklahoma(b,html)
 assert.equal(rows.length,1)
 assert.equal(rows[0].opening,'2027-01-11')
 assert.equal(rows[0].due,null)
 assert.throws(()=>oklahoma(b,html.replaceAll('grant.okcounties.org','other.example')))
 assert.throws(()=>oklahoma(b,html.replace('Unopened','Cancelled')))
})
test('Iowa notice links and deadline must agree with the card',()=>{
 const b=inventory().find(b=>b.code==='19043')
 const html='<h1>Bid Notices</h1>Active bid notices for Clayton County departments<div class="bidNotice"><h2><a href="/bid_notices/104/">Totes</a></h2>Deadline: <b>January 12, 2027</b> at <b>9:00 a.m.</b><a href="/bid_notices/104/" class="button">Bid Notice Details</a></div>'
 assert.equal(iowaNotices(b,html)[0].due,'2027-01-12')
 assert.throws(()=>iowaNotices(b,html.replace('104','105')))
 assert.throws(()=>iowaNotices(b,html.replace('January 12','February 30')))
})

import {inspect} from '../scripts/county-sweep.mjs'
test('secondary county matches exclude results, preserve unknown dates and require matching buyer',async()=>{
 const b={state:'VA',code:'51179',county:'Stafford County',url:'https://bidauthor.com/agency/county-of-stafford-va-a0bffaec9ce3',source:{format:'index'}}
 const intro='<link rel="canonical" href="'+b.url+'"><h1>Stafford County</h1>County government, Stafford, Virginia '
 const row='<tr class="kit-row"><th><span class="kit-row-title">Cotton totes</span></th><td><span>Closes </span><span class="kit-cell-text">Jan 5, 2027 · 6 days</span></td></tr>'
 const results='<table><caption>Bid results at Stafford County</caption>'+row+'</table>'
 const board=intro+results+'<table><caption>Bids open now at Stafford County. <time dateTime="2026-12-30T10:00:00Z"></time></caption><thead><tr><th>Closes</th></tr></thead><tbody>'+row+'</tbody></table>'
 const r=await inspect(b,board)
 assert.equal(r.rows.length,1)
 assert.equal(r.rows[0].due,null)
 assert.equal(r.rows[0].indexDate,'2027-01-05')
 assert.equal((await inspect(b,board.replaceAll('6 days','5 days'),r)).changed,false)
 for(const value of ['No date given','Dec 31 · 1 day'])assert.equal((await inspect(b,board.replaceAll('Jan 5, 2027 · 6 days',value))).rows[0].indexDate,null)
 assert.deepEqual((await inspect(b,intro+'Stafford County has no bids open today'+results)).rows,[])
 for(const bad of [intro+results,board.replaceAll('Jan 5','Feb 30'),board.replace('now at Stafford','now at Fairfax'),board.replace('stafford-va','stafford-tx')])await assert.rejects(inspect(b,bad))
})
test('mixed notices require procurement text and the right county',async()=>{
 const b={county:'Hill County',url:'https://www.co.hill.tx.us/page/hill.County.News',source:{format:'notice'}}
 const html='<html><title>Hill County</title><p>Request for bids on paper goods</p></html>'
 assert.equal((await inspect(b,html)).rows,undefined)
 await assert.rejects(inspect(b,html.replace('Request for bids','Public meeting')))
 await assert.rejects(inspect(b,html.replace('Hill','Falls')))
})

test('FairCounty scopes public leads to the county, ignores stale dates, cancellations and closed sections',async()=>{
 const b={code:'37067',county:'Forsyth County',state:'NC',url:'https://www.faircounty.com/counties/nc/forsyth/rfqs',source:{format:'fair'}}
 const row=(slug,title,date='')=>'<li class="usa-collection__item"><h3 class="usa-collection__heading"><a href="/bids/nc/forsyth/'+slug+'">'+title+'</a></h3><span><span>● </span>Open</span>'+(date?'<li class="usa-collection__meta-item">Due '+date+'</li>':'')+'</li>'
 const page='<title>Forsyth County, NC Open Bids &amp; RFQs (6) | FairCounty</title><link rel="canonical" href="'+b.url+'"/><main><span>Open: <strong>6</strong></span><div>Showing all bids.</div><h2>Open (6)</h2>'+
  row('bags','Drawstring Bags','Jan 2, 2027')+row('fuel','Fuel bid')+row('dated','Dec 31, 2026')+row('late','Uniforms','Dec 29, 2026')+row('cancelled','Hats CANCELLED')+row('meeting','County Board Meeting')+
  '<h2>Recently closed and awarded</h2>'+row('closed','Pencils')+'</main>'
 const run=(s,prior)=>inspect(b,s,prior,'2026-12-30T15:00:00Z')
 const result=await run(page)
 assert.deepEqual(result.rows.map(r=>[r.title,r.due,r.indexDate,r.indexOnly]),[['Drawstring Bags',null,'2027-01-02',true],['Fuel bid',null,null,true]])
 const seeded={...b,source:{...b.source,hash:result.hash,undated:result.undated}}
 const checkPage=html=>inspect(seeded,html,null,'2026-12-30T15:00:00Z')
 assert.deepEqual((await checkPage(page)).rows.map(r=>r.title),['Drawstring Bags'])
 assert.equal((await checkPage(page)).changed,false)
 assert.equal((await checkPage(page.replace('Fuel bid','Cotton shirts'))).rows[1].title,'Cotton shirts')
 assert.equal((await run(page.replace('Pencils','Old award'),result)).changed,false)
 assert.equal((await run(page.replace('Fuel bid','Cleaning supplies'),result)).changed,true)
 for(const invalid of [page.replace('nc/forsyth/bags','nc/wake/bags'),page.replace('Jan 2','Feb 30'),page.replace('Open (6)','Open (8)'),page.replace('Forsyth County','Wake County'),page.replace('>Open</span>','>Closed</span>')])await assert.rejects(run(invalid))
})

test('board changes signal procurement without inventing a deadline or exposing contacts',async()=>{
 const b={county:'Lake County',url:'https://lakecounty.gov/agendas',source:{format:'agenda'}}
 const html='<html><title>Lake County</title><h1>Meeting agendas</h1><a href="/agenda-2026.pdf?token=private">Meeting packet</a><a href="/bid-25.pdf">RFP 25 for uniforms</a></html>'
 const base=await inspect(b,html)
 assert.equal(base.signals,1)
 assert.deepEqual(base.rows,[])
 assert.equal(base.agendaOnly,true)
 assert.equal(JSON.stringify(base).includes('private'),false)
 assert.equal((await inspect(b,html.replace('private','other'),base)).changed,false)
 assert.equal((await inspect(b,html.replace('uniforms','linens'),base)).changed,true)
 for(const broken of [html.replace('Lake County','Other County'),html.replace(/<a .*<\/a>/,'<a href="/directory">Staff directory</a>'),html.split('</html>')[0]])await assert.rejects(inspect(b,broken))
})
test('secondary meeting dates are only change hints and partial or wrong-county results fail',async()=>{
 const b={county:'Lake County',state:'FL',url:'https://www.faircounty.com/counties/fl/lake',source:{format:'meetingIndex'}}
 const html='<html><title>Lake County, FL Bids and Procurement | FairCounty</title><link rel="canonical" href="'+b.url+'"><h2 id="open-title">Bids</h2><a href="https://lake.gov/bids">Bids page</a><h2 id="meetings-title">Board meetings</h2>Collecting automatically · Checked today · Newest item Dec 12, 2026 Upcoming (0) Past (3) Purchasing items</section></html>'
 const base=await inspect(b,html)
 assert.equal(base.latest,'2026-12-12')
 assert.equal(base.indexOnly,true)
 assert.deepEqual(base.rows,[])
 assert.equal((await inspect(b,html.replace('today','yesterday'),base)).changed,false)
 for(const updated of [html.replace('Dec 12','Dec 19'),html.replace('lake.gov/bids','lake.gov/rfp')])assert.equal((await inspect(b,updated,base)).changed,true)
 for(const bad of [html.replace('FL','GA'),html.replace('Upcoming (0)','Upcoming (1)'),html.replace('Dec 12','Feb 31'),html.replace('Purchasing items','Other')])await assert.rejects(inspect(b,bad))
})

import {parseIndex,searchSweep} from '../scripts/county-search.mjs'
import {minutes} from '../scripts/county-agenda.mjs'
test('index matches distinguish independent city, county and school; incomplete feeds fail closed',async()=>{
 const areas=[{code:'51159',name:'Richmond County',state:'VA'},{code:'51760',name:'Richmond city',state:'VA'}]
 const xml='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['county-of-richmond-va','city-of-richmond-va','richmond-county-schools-va','richmond-county-ga'].map(n=>'<url><loc>https://bidauthor.com/bid/'+n+'-pens-abc123abc123</loc></url>').join('')+'</urlset>'
 const {hits}=parseIndex('national',xml,areas)
 assert.deepEqual([...hits].map(([code,rows])=>[code,rows.length,rows[0].due]),[['51159',1,null],['51760',1,null]])
 assert.throws(()=>parseIndex('national',xml.slice(0,-1),areas))
 const called=[]
 const {results}=await searchSweep({areas,now:0,prior:{national:{retryAfter:'2026-01-01'}},load:k=>{called.push(k);throw Error('HTTP 403')}})
 assert.deepEqual(called,['county'])
 assert.ok(results.every(x=>x.error&&x.retryAfter))
})
test('minutes track changes without inventing bid rows',()=>{
 const url='https://www.faircounty.com/counties/fl/lake/minutes'
 const b={state:'FL',county:'Lake County',url,source:{}}
 const html='<title>Lake County, FL Agendas &amp; Minutes | FairCounty</title><link rel="canonical" href="'+url+'"><main><li class="usa-collection__item"><h3 class="usa-collection__heading"><time dateTime="2026-12-01T00:00">December 1</time> Bid discussion</h3></li></main>'
 const first=minutes(b,html)
 assert.deepEqual(first.rows,[])
 assert.equal(minutes(b,html,first).changed,false)
 assert.throws(()=>minutes(b,html.replace('12-01','12-32')))
 assert.throws(()=>minutes(b,html.replace('Lake County','Other County')))
})
