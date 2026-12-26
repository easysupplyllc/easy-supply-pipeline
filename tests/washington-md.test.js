import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {recordFor} from '../src/review.js'

const b=slots.find(x=>x.key==='iwwashcomd')
const path='SourcingEvents.aspx?e=example~1'
const root='<title>Washington County, MD - Login</title><a href="'+path+'" aria-label="Current Bids">'
const technical=['12','PUR-1234 Addendum 1','Plastic bags (TECHNICAL ONLY)']
const pricing=['45','PUR-1234','Plastic bags (PRICING ONLY)']
const grid=parts=>'<title>Washington County, MD</title><form method="post" action="./'+path+'" id="aspnetForm" enctype="multipart/form-data">'+
 '<span id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'+
 '<div class="rgWrap rgInfoPart">&nbsp;<strong>'+parts.length+'</strong> items in <strong>1</strong> pages</div>'+
 parts.map(([,code,title],n)=>'<tr id="ctl00_mainContent_rgBidList_ctl00__'+n+'">'+
 ['',code,title,'RFP','Purchasing','12/18/2026','1/5/2027 02:00:00 PM (ET)']
 .map(v=>'<td width="25%">'+v+'</td>').join('')+'</tr>').join('')+
 '"_clientKeyValues":'+JSON.stringify(Object.fromEntries(parts.map(([BidID],i)=>[i,{BidID}])))+',"_controlToFocus":"","_currentPageIndex":0,</form>'
const at='2026-12-26T06:47:55.000Z'
const run=(html,prior=b,landing=root,time=at)=>refresh(b,prior,time,async(url,opt)=>{
 assert.equal(opt.redirect,'manual')
 assert.ok([b.url,new URL(path,b.url).href].includes(url))
 return new Response(url===b.url?landing:html)
})
test('Washington MD official public referral verifies two requests and preserves component identity',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('24043'),[b.key])
 for(const patch of [{fips:'24045'},{state:'WA'},{name:'Other'},{limited:false},{referral:b.url},{url:b.referral}])
  assert.equal(countyCode({...b,...patch}),undefined)
 const seed=boardSeed[b.key]
 assert.equal(seed.rows.length,8)
 assert.equal(new Set(seed.rows.map(r=>r[4])).size,8)
 assert.equal(new Set(seed.rows.map(r=>r[0])).size,2)
 assert.equal(combine([b],Date.parse(at))[0].originVerified,false)
 const first=await run(grid([technical,pricing]))
 assert.equal(first.confirmedUrl,b.url)
 assert.doesNotMatch(JSON.stringify(first),/example~1/)
 assert.equal(first.items.length,2)
 const [a,p]=first.items
 assert.equal(a.id,p.id)
 assert.notEqual(a.href,p.href)
 const tracked={id:'ES-900',code:a.id,agency:b.name,links:[{url:a.href}]}
 assert.equal(recordFor(a,[tracked]),tracked)
 assert.equal(recordFor(p,[tracked]),undefined)
 const work=(data,receipts={})=>plan(combine([{...b,...data}],Date.parse(at)),{records:[]},[],[],at,receipts)
 const initial=await work(first)
 assert.equal(initial.total,2)
 assert.ok(initial.jobs.every(j=>j.note.includes('components')))
 const receipt={[initial.jobs[0].key]:'2026-12-27T12:00:00Z'}
 const reordered=await run(grid([pricing,technical]),first)
 assert.equal((await work(reordered,receipt)).total,1)
 const revised=await run(grid([pricing,technical]).replace('Addendum 1','Addendum 2'),first,root,'2026-12-26T14:47:55.000Z')
 assert.equal((await work(revised,receipt)).total,2)
 assert.equal(revised.changes[0].revised.length,2)
})
test('Washington MD holds orphaned, conflicting or unverified components and rejects navigation changes',async()=>{
 const good=grid([technical,pricing]),prior=await run(good)
 for(const html of [grid([pricing]),grid([technical]),grid([technical,pricing,pricing]),
  good.replace('Plastic bags','Paper towels'),good.replace('TECHNICAL','PRICING'),
  good.replace('Purchasing','Other'),good.replace('ET','CT'),good.replace('1/5/2027','1/6/2027'),
  good.replace('12/18','12/17'),good.replace('Current Bid','Awarded Bid'),good.replace(path,path+'x'),
  good.replace('1</strong> pages','2</strong> pages'),good.replace('Addendum 1','Addendum X')]){
  const next=await run(html,prior)
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,prior.items)
 }
 for(const landing of [root+root,root.replace('Washington','Another')])
  assert.equal((await run(good,prior,landing)).failure,'layout')
 const single=await run(grid([['20','PUR-1241','Paper towels']]),prior)
 assert.equal(single.read,1)
 assert.equal(single.missing.items.length,2)
 assert.equal((await run(good,single)).missing.items.length,1)
})
