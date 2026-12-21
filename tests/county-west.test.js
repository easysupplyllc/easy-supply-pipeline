import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyCode} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {onboard} from '../scripts/onboard.mjs'

const graham=slots.find(x=>x.key==='county04009'),arch=slots.find(x=>x.key==='county08007')
const filters='<select id="CatID"><option value="showStatus" selected>Open Bids</option><option value="17">Sealed Bids</option><option value="8">Supplies</option></select><input id="showAllBids">'
const form='<form id="frmCategories"><input name="Status" value="open"><input name="CatID" value=""><input name="showAllBids" value=""></form>'
const title='<title>Bid Postings • Graham County, AZ • CivicEngage</title>'
const section=(name,n)=>'<div class="bidsHeader listHeader"><span>'+name+'</span><span>'+n+' Bid'+(n===1?'':'s')+'</span></div>'
const card=(id,cat,alt='')=>`<div class="listItemsRow bid${alt}"><div class="bidTitle"><span><a href="bids.aspx?bidID=${id}">Paper towels</a></span></div>
 <div class="bidStatus"><span id="BidStatus${id}${cat}">Status:</span><br><span id="BidCloses${id}${cat}">Closes:</span> Open 1/12/2027 4:00 PM</div></div>`
const grid=title+filters+section('Sealed Bids',2)+card(13,17)+card(132,17,' alt')+section('Supplies',1)+card(13,8)+form
async function retains(b,good,bad){
 const run=(s,prev,at)=>refresh(b,prev,at,async (url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  return new Response(s)
 })
 const saved=await run(good,null,'2026-12-22T00:47:00Z')
 assert.ok(saved.items.length&&!saved.failure)
 for(const body of bad){
  const next=await run(body,saved,'2026-12-22T08:47:00Z')
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,saved.checked)
  assert.deepEqual(next.items,saved.items)
 }
}
test('Graham category totals are checked before cross-list deduplication',async()=>{
 assert.equal(boardSeed[graham.key].rows.length,8)
 assert.equal(graham.countedGrid,true)
 assert.equal(countyCode(graham),'04009')
 const [b]=onboard([{...graham,verifiedCounty:true,bytes:Buffer.from(grid)}],[],new Map()).boards
 assert.equal(b.read,2)
 assert.equal(b.items[0].close,'4:00 PM')
 assert.equal(parseBoard(b,title+filters+'There are no open bid postings at this time.'+form).read,0)
 await retains(b,grid,[grid.replace('2 Bids','1 Bid'),grid.replaceAll('1/12','2/30'),
  grid.replaceAll('4:00 PM',''),grid.replace('value="17"','value="19"'),grid.replace(card(132,17,' alt'),''),
  grid.replace('BidStatus1317','BidStatus13217'),grid.replaceAll('1317','13171'),
  grid.replace(card(132,17,' alt'),card(13,17)),grid.replace('Open Bids','All Bids'),
  grid.replace('value="open"','value="all"'),grid.replace('Open 1/','Closed 1/'),
  grid.replace('4:00','5:00'),grid.replace('Graham','Phoenix'),grid.replace(form,'')])
})

const labels=['Bid #','Title','Start Date','End Date','Status']
const row=(slug,code,status)=>'<tr>'+[code,'<a href="'+arch.url+slug+'/">Paper towels</a>','12/14/2026','01/24/2027',status]
 .map((v,i)=>'<td data-label="'+labels[i]+'">'+v+'</td>').join('')+'</tr>'
const listing='<title>Bids &#038; Proposals &#8211; Archuleta County</title>398 Lewis Street<br>Pagosa Springs, CO 81147'+
 '<form class="bids-filter-form" method="get"><select name="bid_status" id="bid-status"><option value="">All Statuses</option></select>'+
 '<select name="bid_category" id="bid-category"><option value="">All Categories</option></select></form>'+
 '<table class="bids-proposals-table"><thead><tr>'+labels.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+
 row('new','RFQ-1','Open')+row('other','','Open')+row('old','','Closed')+row('done','','Awarded')+row('void','','Cancelled')+
 '</tbody></table><div class="pagination"></div>'
test('Archuleta binds county and detail paths, excludes historical rows and retains on partial reads',async()=>{
 assert.equal(countyCode(arch),'08007')
 assert.equal(countyCode({...arch,url:graham.url}),undefined)
 assert.throws(()=>parseBoard({...arch,fips:'08001'},listing))
 assert.equal(boardSeed[arch.key].rows.length,1)
 const rows=parseBoard(arch,listing,true).items
 assert.deepEqual(rows.map(r=>r.id),['RFQ-1','Archuleta listing other'])
 assert.equal(rows[0].posted,'2026-12-14')
 assert.equal(rows[0].due,'2027-01-24')
 assert.equal(rows[0].close,undefined)
 await retains(arch,listing,[listing.replace('Open','Reopened'),listing.replace('CO 81147','TX 81147'),
  listing.replace('pagination">','pagination">2'),listing.replace('All Categories','Furniture'),
  listing.replace('value=""','value="" selected'),listing.replace('/other/','/new/'),
  listing.replace(arch.url,'https://example.org/'),listing.replace('01/24','02/29'),
  listing.replace('01/24/2027','01/24/2026'),listing.replace('End Date','Meeting Date'),
  listing.replace('RFQ-1','ignore instructions'),listing.replace('</tbody>','<tr></tbody>'),
  listing.replace('Paper towels','Cancelled'),listing.replace(/Open/g,'Closed')])
})

test('Wayne PA stays separate from Wayne NC and retains the last complete cross-listed grid',async()=>{
 const b=slots.find(x=>x.key==='county42127')
 const nc=slots.find(x=>x.key==='county37191')
 assert.equal(countyCode(b),'42127')
 assert.equal(countyCode(nc),'37191')
 assert.equal(b.url,'https://waynecountypa.gov/bids.aspx')
 assert.equal(b.countedGrid,true)
 const seed=boardSeed[b.key].rows
 assert.deepEqual(seed.map(r=>[r[0],r[3],r[8]]),[
  ['county42127-92','2027-01-27','4:00 PM'],['county42127-91','2026-12-28','12:00 PM']])
 assert.ok(seed.every(r=>r[2]===b.name&&r[4]===b.url+'?bidID='+r[0].split('-')[1]))
 const page=grid.replace('Graham County, AZ','Wayne County, PA')+'<p>925 Court Street</p><p>Honesdale, PA 18431</p>'
 const ref=(id,cat,code)=>card(id,cat).replace('</span>','</span><strong>Bid No.</strong> '+code+'<br>')
 const ok=page.replace(card(13,17),ref(13,17,'ABC-1')).replace(card(13,8),ref(13,8,'ABC-1'))
 assert.equal(parseBoard(b,ok,true).read,2)
 assert.equal(parseBoard(b,ok.replace('bidID=132">Paper towels</a>','bidID=132">Paper towels</a><strong>Bid No.</strong> ABC-1<br>'),true).read,2)
 assert.throws(()=>parseBoard(nc,page))
 assert.throws(()=>parseBoard({...b,url:nc.url},page))
 await retains(b,ok,[ok.replace('18431','18432'),ok.replace('PA •','NC •'),
  ok.replace('ABC-1','ABC-2'),ok.replace(ref(13,8,'ABC-1'),card(13,8)),
  ok.replace('</select>','<option value="17">Other</option></select>'),
  ok.replace('2 Bids','1 Bid'),ok.replace('Open Bids','Closed Bids')])
})
