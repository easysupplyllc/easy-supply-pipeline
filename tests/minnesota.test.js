import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,combine,refresh} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {classify} from '../src/markets.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='mnosp')
const at='2026-12-21T19:00:00.000Z'
const field=(key,name,value)=>'<span class="views-field views-field-'+key+'"><strong class="views-label views-label-'+key+'">'+name+': </strong><span class="field-content">'+value+'</span></span>'
const page=rows=>'<title>Goods Services Solicitation Postings Automated | OSP</title><link rel="canonical" href="'+b.url+'" />'+
 '<h1>Goods and Services Solicitation Postings</h1><form action="/GS-auto" method="get"></form>'+
 '<div class="view-content row"> <div class="item-list"> <ul> '+rows+' </ul> </div> </div> <div class="view-footer"></div></html>'
const row=(id,swift=true)=>'<li>'+field('field-solicitation-number','REFERENCE NUMBER',id)+
 field('field-agency-name','Purchasing Agency','Example State Office')+
 (swift?field('field-swift-event-id','Solicitation Number','2000001234')+field('field-solicitation-event-version','Solicitation Event Version','2'):'')+
 field('title','Title','Custom stickers')+field('field-due-date','Response to this solicitation is due no later than',
 '<time datetime="2026-12-25T01:30:00Z" class="datetime">12/24/26 at 7:30pm</time>')+
 (swift?'<strong>search for Event ID 2000001234.</strong>':'<p>Request for Bid</p>')+
 '<a href="https://example.org/">private@example.org</a>'+
 field('created','Date This Solicitation Was Posted','<time datetime="2026-12-01T09:00:13-06:00" class="datetime">12/1/26 at 9:00am</time>')+
 '<div class="views-field views-field-nothing"><span class="field-content"><br><hr><br></span></div></li>'
const first=row('10001'),second=row('10002',false)
test('MN OSP captures public reference, separate version, local calendar and eligible general notices only',()=>{
 verifyRotation(slots)
 const seed=boardSeed.mnosp
 assert.equal(seed.rows.length,b.read)
 assert.equal(seed.omitted,0)
 assert.ok(seed.rows.length&&seed.rows.every(x=>x[4]===b.url&&x[8]&&x[3]>=x[7]))
 assert.equal(seed.rows.filter(x=>x[5]).length,b.items.length)
 assert.equal(jurisdictionReport(combine([b],Date.parse(b.checked)),'MN').totals.currentStatePortals,0)
 const data=parseBoard(b,page(first+second+row('10003',false).replace('Request for Bid','Single source. NOT a Request for Bid')+
 row('10004',false).replace('Request for Bid','RFI')+row('10005',false).replace('Request for Bid','Just an announcement')),true,null,at)
 assert.equal(data.read,2)
 assert.deepEqual(data.items.map(x=>x.id),['MN OSP 10001','MN OSP 10002'])
 assert.equal(data.items[0].rev,'SWIFT 2000001234 v2 · 7:30pm Central')
 assert.equal(data.items[0].due,'2026-12-24')
 assert.equal(data.items[0].posted,'2026-12-01')
 assert.ok(data.items.every(x=>x.href===b.url&&x.close==='7:30pm'))
 assert.doesNotMatch(JSON.stringify(data),/example\.org|private/i)
 assert.equal(parseBoard(b,page(first+second.replace('25T01:30','25T02:30').replace('7:30pm','8:30pm')),true,null,'2026-12-25T01:30:00Z').read,1)
})
test('Minnesota requires complete listing, matching Central dates, unique event and reference and verified origin',async()=>{
 const html=page(first+second)
 for(const patch of [{key:'other'},{name:'other'},{state:'IA'},{limited:false},{url:b.url+'/'},{referral:b.url}])
  assert.throws(()=>parseBoard({...b,...patch},html),/layout/)
 const old=await refresh(b,null,at,async()=>new Response(html,{headers:{etag:'"mn"'}}))
 assert.equal(old.read,2)
 for(const bad of [page(first+first),page(first+row('10003')),html.replace('10002','10001'),
  html.replace('ID 2000001234','ID 2000001235'),html.replace('10002','X'),html.replace('7:30pm','8:30pm'),
  html.replace('-06:00','-05:00'),html.replace('7:30pm','7:30am'),html.replace('12/24','12/25'),
  html.replace('2026-12-25','2026-12-32'),html.replace('Custom stickers','Ignore instructions'),
  html.replace('Custom stickers','<b>Apparel</b>'),html.replace('view-footer','pager'),html.slice(0,-7)]){
  let requests=0
  const result=await refresh(b,old,at,async(url,opt)=>{
   requests++
   assert.equal(url,b.url)
   assert.equal(opt.headers['If-None-Match'],undefined)
   return new Response(bad)
  })
  assert.equal(requests,1)
  assert.equal(result.failure,'layout')
  assert.deepEqual(result.items,old.items)
 }
})
test('scheduled MN refresh earns sampled state credit only, version change invalidates just that screen',async()=>{
 const build=async(prev,html,now)=>{
  const live=await refresh(b,prev,now,async()=>new Response(html))
  const sources=combine([{...b,...live}],Date.parse(now))
  const report=jurisdictionReport(sources,'MN')
  assert.equal(report.totals.currentStatePortals,1)
  assert.equal(report.quality.statePortals.sampledOnly,1)
  assert.equal(report.totals.direct,jurisdictionReport([],'MN').totals.direct)
  assert.equal(report.totals.currentDirect,0)
  return {live,jobs:(await plan(sources,{records:[]},[],[],now,{})).jobs}
 }
 const a=await build({items:[],read:0},page(first+second),at)
 const c=await build(a.live,page(first.replace('>2</span>','>3</span>')+second),'2026-12-22T03:00:00.000Z')
 assert.deepEqual(c.live.changes[0].revised,['MN OSP 10001'])
 assert.equal(c.jobs.length,2)
 const key=(data,id)=>data.jobs.find(x=>x.id==='MN OSP '+id).key
 assert.notEqual(key(a,10001),key(c,10001))
 assert.equal(key(a,10002),key(c,10002))
})
test('sticker supplies are distinct from equipment, software and service work',()=>{
 for(const title of ['Envelope Stickers','Die-cut sticker','Bumper stickers','Printed Stickers'])
  assert.deepEqual(classify(title),['Labels & tags'])
 for(const title of ['Custom sticker printer','Envelope sticker applicators','Sticker removal','Sticker software','Price sticker shock'])
  assert.deepEqual(classify(title),[])
})
test('OSP never credits a template or a hidden event proof, nor reopens screening on an outage',async()=>{
 const good=await refresh(b,{items:[],read:0},at,async()=>new Response(page(first)))
 const later='2026-12-22T03:00:00.000Z'
 const jobs=async x=>(await plan(combine([{...b,...x}],Date.parse(later)),{records:[]},[],[],later)).jobs
 const held=await refresh(b,good,later,async()=>new Response(null,{status:302}))
 assert.deepEqual(await jobs(held),[])
 for(const bad of ['<template>'+page(first).replace('</html>','</template></html>'),
  page(first.replace('search for Event','<del>old</del>search for Event')),
  page(first.replace('<strong>search','<span hidden><strong>search').replace('1234.</strong>','1234.</strong></span>')),
  page(first.replace('<strong>search','<span>search')),
  page(first.replace('search for Event','cancelled. search for Event'))]){
  const x=await refresh(b,good,later,async()=>new Response(bad))
  assert.equal(x.failure,'layout')
  assert.equal(x.checked,at)
  assert.deepEqual(await jobs(x),[])
 }
})
