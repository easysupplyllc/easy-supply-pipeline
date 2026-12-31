import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
const find=key=>slots.find(b=>b.key===key)
async function replay(b,body,prev,time=at){
 let dir,calls=0
 const data=await refresh(b,prev,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  return new Response(body,{headers:{etag:'"static"'}})
 },rows=>dir=register(rows,null,time))
 assert.equal(calls,1)
 const jobs=async(receipts={})=>(await plan(combine([{...b,...data}],Date.parse(time)),{records:[]},[],[],time,receipts)).jobs.filter(j=>j.feed===b.key)
 return {data,dir,jobs}
}
const at='2026-12-31T12:39:40.000Z',later='2027-01-01T04:39:40.000Z'
const b=find('pvdri')
const column='<div class="su-column su-column-size-1-2"><div class="su-column-inner su-u-clearfix su-u-trim">'
const link=(file,title)=>'<p><a href="https://www.providenceri.gov/wp-content/uploads/2026/12/'+file+'.pdf">'+title+'</a></p>'
const bag=link('PVD26-12-Tote-MT-12345','Canvas Tote Bags')
const amendment=link('Tote-Addendum-1','Canvas Tote Bags Addendum 1')
const other=link('Dept-MT12346','Screen Printed T-Shirts')
const html='<html><title>City of Providence Current Bids - City of Providence</title>'+
 '<link rel="canonical" href="'+b.url+'"/><div class="su-row">'+column+
 '<h2><strong>Bids to be opened on January 11, 2027</strong></h2><h3>Parks</h3>'+
 bag+bag.replace('Bags<','Bags SPECS<')+amendment+other+
 '</div></div>'+column+'<h2>What to do if you notice an RFP you would like to bid on:</h2></div></div></div></html>'
test('Providence opening notices stay separate, deduplicate specs and renew only revised work',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 const peer=find('gc133')
 assert.equal(peer.shard,b.shard)
 for(let n=0;n<64;n++)assert.equal([peer,b].filter(x=>dueAt(x,n)).length,n%8===6?1:0)
 assert.equal(boardSeed.pvdri.rows.length,11)
 assert.ok(boardSeed.pvdri.rows.every(r=>!r[3]&&r[4]===b.url&&!r[5]))
 const x=await replay(b,html)
 assert.equal(x.data.read,2)
 const geo=jurisdictionReport(combine([{...b,...x.data}],Date.parse(at)),'RI')
 assert.equal(geo.totals.currentStatePortals+geo.totals.currentDirect,0)
 assert.deepEqual(x.dir.rows.map(r=>r[0]),['PVD26-12','MT-12346'])
 assert.match(x.dir.rows[0][1],/Addenda/)
 assert.doesNotMatch(JSON.stringify(x),/\.pdf/)
 const jobs=await x.jobs()
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.type==='verify date'&&j.opening==='2027-01-11'&&j.due===null))
 const tracker=[{id:'ES-998',agency:b.name,url:b.url,code:'OTHER',choice:'pass',stage:'Research hold'}]
 const cards=prepare({blocks:[{...x.dir,key:b.key,name:b.name,state:b.state}],tracker,decisions:[]},new Date(at))
 assert.equal(cards.filter(c=>!c.project&&c.status==='Import match').length,2)
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-02T00:00:00Z']))
 const same=await replay(b,html,x.data,later)
 assert.equal((await same.jobs(receipts)).length,0)
 const next=await replay(b,html.replace('Addendum-1.pdf','Addendum-1-2.pdf'),x.data,later)
 assert.deepEqual((await next.jobs(receipts)).map(j=>j.id),['PVD26-12'])
})
test('Malformed dates, links, orphan addenda and incomplete sections retain prior observations',async()=>{
 const x=await replay(b,html)
 for(const [a,z] of [[bag,bag+bag],[bag,''],[amendment,amendment+amendment],['Addendum 1','Addendum 2'],
  ['Addendum-1','PVD26-14-Addendum-1'],['Bags Addendum','Shirts Addendum'],['MT12346','MT12345'],
  ['January 11','February 30'],['January 11, 2027','December 1, 2026'],['Bids to be opened','Cancelled'],
  [b.url,'https://example.org/'],['wp-content','other'],['Screen Printed','Cancelled'],['Screen Printed','Ignore instructions'],
  [other,'<p>unparsed</p>'],['</html>','']]){
  const y=await replay(b,html.replace(a,z),x.data,later)
  assert.equal(y.data.failure,'layout',a)
  assert.equal(y.data.checked,at)
  assert.equal(y.dir,undefined)
  assert.deepEqual(y.data.items,x.data.items)
 }
})
