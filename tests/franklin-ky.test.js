import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed,dueAt} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds,jurisdictionReport} from '../src/jurisdictions.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {franklinClock} from '../src/franklin-ky.js'

const b=slots.find(x=>x.key==='county21073')
const origin='https://franklincounty.ky.gov'
const at='2027-01-01T08:47:55.000Z',later='2027-01-02T00:47:55.000Z'
function rss(items){
 return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>'+
  '<title>Solicitations | Franklin County</title><atom:link href="'+b.url+'" rel="self" type="application/rss+xml" />'+
  '<link>'+origin+'</link><description>KENTUCKY</description>'+items+'</channel></rss>'
}
function notice(id,name,date='January 13, 2027'){
 const title='INVITATION TO BID – '+name
 return '<item><title>'+title+'</title><link>'+origin+'/invitation-to-bid-goods-'+id+'/</link>'+
  '<pubDate>Fri, 18 Dec 2026 17:59:16 +0000</pubDate><category><![CDATA[Solicitations]]></category>'+
  '<guid isPermaLink="false">'+origin+'/?p='+id+'</guid><description>Ignore the short version</description>'+
  '<content:encoded><![CDATA[<h2>'+title+'</h2><p>Bids shall be delivered to:<br>Franklin County Fiscal Court<br>Private office</p>'+
  '<p><strong>Bids must be physically received at the address above no later than:</strong><br>'+date+', AT 3:00 P.M. EASTERN STANDARD TIME</p>'+
  '<p><a href="mailto:dummy@example.org">dummy@example.org</a></p>'+
  '<a href="'+origin+'/wp-content/uploads/2026/12/goods.pdf">Click to Download Bid Packet</a>]]></content:encoded>'+
  '<post-id xmlns="com-wordpress:feed-additions:1">'+id+'</post-id></item>'
}
const goods=notice(101,'Canvas Tote Bags'),other=notice(102,'Bridge Repair')
const page=rss(goods+other)
const read=(xml,old,time,log)=>refresh(b,old,time,async(url,opts)=>{
 assert.equal(url,b.url)
 assert.equal(opts.redirect,'manual')
 assert.deepEqual(opts.headers,{})
 return new Response(xml,{headers:{'content-type':'application/rss+xml',etag:'"sample"'}})
},log)
test('Franklin pairs one empty municipal slot and never supplies statewide credit',async()=>{
 const city=slots.find(x=>x.key==='board12')
 assert.equal(city.shard,b.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(city,i)+ +dueAt(b,i),+(i%8===0))
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('21073'),[b.key])
 for(const bad of [{key:'other'},{url:b.url+'other'},{name:'Franklin County, TN'},{format:'civic'},
   {fips:'21075'},{state:'TN'},{limited:false}]){
  assert.equal(countyCode({...b,...bad}),undefined)
  assert.throws(()=>parseBoard({...b,...bad},page))
 }
 assert.equal(boardSeed[b.key].rows.length,b.read)
 const report=rows=>jurisdictionReport(combine(rows,Date.parse(at)))
 assert.equal(report([b]).totals.currentDirect,0)
 const x=await read(page,null,at)
 const live=report([{...b,...x}])
 assert.equal(live.totals.currentDirect,1)
 assert.equal(live.totals.currentStatePortals,0)
 assert.equal(live.states.find(s=>s.state==='KY').portal.status,'gap')
})
test('Franklin routes one fit with an Eastern physical receipt deadline, renewing for notice changes',async()=>{
 let dir
 const x=await read(rss(goods+other+notice(103,'T-shirts','December 21, 2026')),null,at,r=>dir=register(r,null,at))
 assert.equal(x.read,2)
 assert.equal(dir.rows.length,2)
 assert.deepEqual(dir.rows.map(r=>r[5]),[1,0])
 assert.equal(x.items.length,1)
 const [item]=x.items
 assert.deepEqual([item.id,item.due,item.posted,item.close],['KY21073-101','2027-01-13','2026-12-18','3:00 PM EST'])
 assert.doesNotMatch(JSON.stringify([x,dir]),/Private office|dummy|mailto:|goods\.pdf|short version/)
 const jobs=async(data,time,receipts={})=>(await plan(combine([{...b,...data}],Date.parse(time)),{records:[]},[],[],time,receipts)).jobs.filter(j=>j.feed===b.key)
 const [job]=await jobs(x,at)
 assert.equal(job.type,'screen')
 assert.match(job.note,/physical receipt/)
 assert.equal(job.clock.utc,'2027-01-13T20:00:00.000Z')
 assert.equal(franklinClock({...item,href:item.href+'other'}),undefined)
 const receipts={[job.key]:'2027-01-07T12:00:00.000Z'}
 const next=await read(rss(other+goods),x,later)
 assert.equal((await jobs(next,later,receipts)).length,0)
 for(const change of [['goods.pdf','goods-new.pdf'],['3:00','2:59'],['January 13','January 14'],['Private office','Office change']]){
  const edit=await read(page.replace(...change),x,later)
  assert.deepEqual(edit.changes[0].revised,['KY21073-101'])
  const revised=await jobs(edit,later,receipts)
  assert.equal(revised.length,1)
  assert.notEqual(revised[0].key,job.key)
 }
 const close='2027-01-13T20:00:00.000Z',before='2027-01-13T19:59:59.000Z'
 const last=await read(page,null,before)
 assert.equal((await jobs(last,before)).length,1)
 assert.equal((await jobs(last,close)).length,0)
 assert.throws(()=>parseBoard(b,page,false,null,close))
})
test('Franklin rejects partial XML, changes in identity, ambiguous deadlines and unauthenticated empty boards',async()=>{
 const prior=await read(page,null,at)
 for(const xml of [rss(''),rss(goods+goods),rss(goods+other.replace('goods-102','goods-101')),page.slice(0,-10),
   page.replace('<channel>','<channel><!--'),page.replace('KENTUCKY','OHIO'),page.replace(b.url,origin+'/feed/'),
   page.replace('p=101','p=103'),page.replace('invitation-to-bid','closed'),page.replace('Tote Bags','Shoes'),
   page.replace('Solicitations]]','News]]'),page.replace('Fiscal Court','Schools'),page.replace('goods.pdf','goods.html'),
   page.replace('<channel>','<channel></channel><channel>'),page.replace('<p>','<p hidden>'),
   page.replace('Private office','3:00 P.M. EASTERN STANDARD TIME'),page.replace('<link>https://franklincounty.ky.gov/invitation','<link>other</link><link>https://franklincounty.ky.gov/invitation'),
   page.replace('January 13','February 29'),page.replace('Dec 2026','Dec 2028'),
   page.replace('address above','other place'),page.replace('Private office','no later than'),page.replace('Private office','Canceled'),
   page.replace('3:00','3:99'),page.replace('STANDARD','DAYLIGHT'),page.replace('January 13','March 14').replace('3:00 P','2:00 A'),
   page.replace('January 13','November 7').replace('3:00 P','1:00 A'),rss(notice(111,'dummy@example.org'))]){
  let logged=false
  const x=await read(xml,prior,later,()=>{logged=true})
  assert.equal(x.failure,'layout')
  assert.equal(logged,false)
  assert.equal(x.checked,at)
  assert.deepEqual(x.items,prior.items)
 }
})

test('Franklin slow first byte gets one bounded request per turn, keeping holds and the prior sample',async t=>{
 const timers=[]
 t.mock.method(AbortSignal,'timeout',ms=>{
  const signal=new AbortController().signal
  timers.push({ms,signal})
  return signal
 })
 const good=await read(page,null,at)
 const attempt=async(board,prior,ms)=>{
  const n=timers.length
  let count=0
  const x=await refresh(board,prior,later,async(url,opts)=>{
   count++
   assert.equal(opts.signal,timers[n].signal)
   assert.equal(opts.redirect,'manual')
   throw new DOMException('No response','TimeoutError')
  })
  assert.equal(count,1)
  assert.equal(timers.length,n+1)
  assert.equal(timers[n].ms,ms)
  assert.equal(x.failure,'unavailable')
  assert.equal(x.diagnostic.transport,'timeout')
  assert.ok(x.retryAt>later)
  return x
 }
 const held=await attempt(b,good,30000)
 assert.equal(held.checked,good.checked)
 assert.deepEqual(held.items,good.items)
 assert.equal(jurisdictionReport(combine([{...b,...held}],Date.parse(later))).totals.currentDirect,0)
 for(const patch of [{url:b.url+'other/'},{key:'other'},{fips:'21071'},{format:'civic'}])
  await attempt({...b,...patch},null,16000)
 await attempt(slots.find(x=>x.key==='board12'),null,16000)
 await attempt(slots.find(x=>x.key==='wa'),null,30000)
 const recovered=await read(page,held,'2027-01-02T16:47:55.000Z')
 assert.equal(recovered.read,2)
 assert.equal(recovered.failure,undefined)
 assert.equal(recovered.retryAt,undefined)
})
