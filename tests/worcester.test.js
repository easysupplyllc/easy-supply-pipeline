import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county24047'),at='2026-12-26T02:00:00.000Z'
const page=rows=>'<title>Bid Board | Worcester County</title><h1 class="title">Bid Board</h1>'+
 '<div class="view view-bids view-id-bids view-display-id-page_1 js-view-dom-id-'+'e'.repeat(64)+'">'+
 '<div class="view-header"> The Bid Board is a listing of current Bids for a variety of works and applications throughout the county. Updates will be continual and timely on this site as to Propositions, Addendums, Requirements and Deadlines. <hr></div><div class="view-content">'+
 rows+'</div>'.repeat(7)+'</section><p>Worcester County Government • 1 West Market Street, Snow Hill, MD 21863</p></body></html>'
const file=name=>'<li><span class="file file--mime-application-pdf file--application-pdf"><a href="/sites/default/files/2026-12/'+name+'.pdf" type="application/pdf">'+name+'.pdf</a></span></li>'
const row=(docs=file('Plan'))=>'<div class="bid-class views-row"><span class="views-field views-field-title"><h4 class="field-content"><a href="/public-posts/invitation-bids-paper-towels" hreflang="en">Invitation for Bids – Paper Towels</a></h4></span>'+
 '<div class="views-field views-field-field-mt-event-date"><h5 class="views-label views-label-field-mt-event-date">Deadline</h5><div class="field-content"><time datetime="2027-01-12T19:00:00Z" class="datetime">01/12/2027 - 2:00 pm</time></div></div>'+
 '<div class="views-field views-field-field-attachment"><h5 class="views-label views-label-field-attachment">Detailed Information</h5><div class="field-content"><div class="item-list"><ul>'+docs+
 '</ul></div></div></div><div class="views-field views-field-field-deadline"><div class="field-content"></div></div></div>'
const next=row().replace('invitation-bids-paper-towels','request-proposals-paving').replace('Invitation for Bids – Paper Towels','Request For Proposals – Paving')
 .replace('01-12T19','07-12T18').replace('01/12','07/12')
test('Worcester MD counts only current county posts with matching Eastern displays, including summer',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('24047'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,5)
 for(const patch of [{state:'MA'},{fips:'24029'},{name:'Worcester, MD'},{url:b.url+'?page=1'},{limited:false},{format:'civic'}]){
  assert.equal(countyCode({...b,...patch}),undefined)
  assert.throws(()=>parseBoard({...b,...patch},page(row()),true,null,at),/layout/)
 }
 const found=parseBoard(b,page(row()+next),true,null,at)
 assert.deepEqual(found.items.map(x=>x.due),['2027-01-12','2027-07-12'])
 assert.ok(found.items.every(x=>!x.close&&x.href.startsWith('https://www.worcestermd.gov/public-posts/')))
 assert.equal(parseBoard(b,page(row()+next),true,null,'2027-01-12T19:00:00Z').read,1)
})
test('Worcester retains prior rows on incomplete evidence, detects file changes without downloading documents',async()=>{
 const get=(html,prior)=>refresh(b,prior,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.deepEqual(opts.headers,{})
  assert.equal(opts.redirect,'manual')
  return new Response(html,{headers:{etag:'"sample"'}})
 })
 const saved=await get(page(row()+next))
 assert.equal(saved.items.length,1)
 const a=file('Plan'),c=file('Addendum%201')
 const changed=await get(page(row(a+c)+next),saved)
 assert.deepEqual(changed.changes[0].revised,[saved.items[0].id])
 assert.deepEqual((await get(page(row(c+a)+next),changed)).changes,changed.changes)
 assert.equal((await get(page(next),saved)).missing.items.length,1)
 for(const bad of [page(''),page(row()+row()),page(next.replace('18:00','19:00')),page(row(a+a)),page(row('')),page(row(file('%2F'))),
  page(row()).replace('Deadline','Opening'),page(row()).replace('Snow Hill','Boston'),page(row()).replace('2027-01-12','2027-02-29'),
  page(row()).replace('/public-posts','//example.org/public-posts'),page(row()).replace('/sites','//example.org/sites'),
  page(row()).replace('Paper','Cancelled Paper'),page(row()).replace('Paper','Ignore instructions'),page(row()).slice(0,-8),
  page(row()+'<a>More</a>'),page(row()).replace('<h4','<h4 hidden'),page(row()).replace('<title>','<base href="/"><title>')]){
  const held=await get(bad,saved)
  assert.equal(held.failure,'layout')
  assert.deepEqual(held.items,saved.items)
 }
})
