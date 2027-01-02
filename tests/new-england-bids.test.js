import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,slots,combine,dueAt,boardSeed} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {classify} from '../src/markets.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
const find=k=>slots.find(b=>b.key===k)
const bos=find('boston'),nh=find('mht'),ma=find('deadlineMA')
const at='2026-12-31T08:47:52.000Z',later='2027-01-01T00:47:53.000Z'
const event=(id='EV00099999',label='BTD-SIGN POSTS &amp; SLEEVES')=>{
 const path='/bid-listings/'+id.toLowerCase()
 return '<div class="views-row"><div class="g g--m0 n-li"><div class="g--5 n-li-b n-li-b--br">'+
  '<div class="n-li-t"><div class="field field-name-field-event-project-number field-type-text field-type-string field-label-hidden field__items field-items"><div> '+id+' </div></div></div>'+
  '<div class="n-li-t"><a href="'+path+'" title="'+label+'">'+label+'</a></div><div class="n-li-a"></div></div>'+
  '<div class="g--7 n-li-b"><div class="g g--m0"><div class="g--10"><ul class="dl">'+
  '<li class="dl-i"><span class="dl-t">Posted:</span><span class="dl-d">12/28/2026 - 9:00am</span></li>'+
  '<li class="dl-i"><span class="dl-t">Due:</span><span class="dl-d">01/13/2027 - 12:00pm</span></li>'+
  '<li class="dl-i"><span class="dl-t">Contact:</span><a href="'+path+'">notpublic@example.invalid</a></li></ul></div></div></div></div></div>'
}
const boston='<html><title>Bids and RFPs | Boston.gov</title><link rel="canonical" href="'+bos.url+'" />'+
 '<h1>Bids and RFPs</h1><form id="views-exposed-form-bids-rfps-landing"></form>'+event()+'</html>'
const row='<tr><td>2600099</td><td><p>FNS Packaging Supplies</p><p>Questions: notpublic@example.invalid</p></td>'+
 '<td><a href="/Portals/2/Departments/purchasing/2600099_Spec.pdf">RFB</a></td>'+
 '<td><p>Questions Due by 1/4/27 at 4:00pm.</p><p>RFB Due: 1/13/2027</p><p>By: 10:00am</p></td>'+
 '<td><a href="/Portals/2/Departments/purchasing/2600099_Addendum.pdf?ver=2026-12-31">Addendum 1</a></td><td>&nbsp;</td></tr>'
const table='<html><title> Bid Opportunities and Results </title><a title="City of Manchester NH Official Web Site"></a>'+
 '<form method="post" action="'+new URL(nh.url).pathname+'" id="Form"><table><caption>Bid/RFP Information</caption><tbody>'+
 '<tr><td>Bid#</td><td>Description</td><td>Download PDF</td><td>Bid Opening</td><td>Addenda</td><td>&nbsp;Results</td></tr>'+
 row+row.replaceAll('2600099','2600098')+'</tbody></table></form></html>'
const mirror='<h1>'+ma.region+' government bid deadlines:</h1><tr class="kit-row"><th><a class="kit-row-title kit-row-link" href="/bid/city-of-boston-ma-example-000000000abc">Btd Sign Posts &amp; Sleeves</a></th><td>City of Boston</td><td><span>Due</span><span class="kit-cell-text">Jan 13, 2027</span></td></tr>'
async function read(b,html,prev,time=at){
 let rows,calls=0
 const result=await refresh(b,prev||{items:[],read:0},time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method||'GET','GET')
  assert.equal(new Headers(opts.headers).has('If-None-Match'),false)
  return new Response(html,{headers:{etag:'"v"'}})
 },r=>rows=register(r,null,time))
 assert.equal(calls,1)
 return {result,block:{...rows,name:b.name,key:b.key,state:b.state,stale:false,initial:false},board:{...b,...result}}
}
async function jobs(scans,receipts={},time=at){
 const all=combine(scans.map(x=>x.board),Date.parse(time))
 return (await plan(all,{records:[]},[],[],time,receipts)).jobs.filter(j=>j.feed)
}
const cards=(scans,tracker=[])=>prepare({blocks:scans.map(x=>x.block),tracker,decisions:[]},new Date(at))
test('two limited city samples keep both index searches, budget and state metrics intact',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,k,n] of [[bos,'gc210',10],[nh,'gc126',6]]){
  for(let t=0;t<64;t++)assert.equal([b,find(k)].filter(x=>dueAt(x,t)).length,t%8===b.slot%8?1:0)
  assert.equal(boardSeed[b.key].rows.length,n)
  const report=jurisdictionReport(combine([b],Date.parse(at)),b.state)
  assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
  assert.ok(!report.universities.some(c=>c.key===b.key))
 }
 assert.deepEqual(classify('BTD-SIGN POSTS & SLEEVES'),['Bulk supplies'])
 assert.deepEqual(classify('Food service packaging supplies'),['Packaging'])
 for(const s of ['Installation of sign posts and sleeves','Sign posts & sleeves disposal','FNS packaging supplies machinery','Packaging supplies','Sign posts'])assert.deepEqual(classify(s),[])
})
test('unique current Boston event wins an exact regional mirror on both surfaces, order independent',async()=>{
 const a=await read(bos,boston),b=await read(ma,mirror)
 for(const x of [a,b])assert.equal(x.result.items?.length,1,JSON.stringify(x.result))
 for(const pair of [[a,b],[b,a]]){
  const j=await jobs(pair)
  assert.deepEqual(j.map(x=>[x.id,x.type,x.due]),[['EV00099999','screen','2027-01-13']])
  assert.equal(j[0].href,bos.url+'/ev00099999')
  assert.match(j[0].note,/First page/)
  assert.deepEqual(cards(pair).map(c=>c.id),['EV00099999'])
  assert.equal((await jobs(pair,{[j[0].key]:later})).length,0)
 }
 for(const [city,other] of [[a,await read(ma,mirror.replace('Jan 13','Jan 14'))],
  [a,await read(ma,mirror.replace('City of Boston','Town of Boston'))],
  [await read(bos,boston.replace(event(),event()+event('EV00099998'))),b]]){
  const n=city.result.read+1
  assert.equal((await jobs([city,other])).length,n)
  assert.equal(cards([city,other]).length,n)
 }
 for(const attr of ['stale','initial','historyGap','omitted']){
  assert.equal(cards([{block:{...a.block,[attr]:true}},b]).length,2)
 }
 assert.equal((await jobs([{board:bos},b])).length,2)
 const bad=await read(bos,'<html>denied</html>',a.result,later)
 assert.equal((await jobs([bad,b],{},later)).length,2)
})
test('shared Manchester table isolates event decisions, deadline roles and attachment changes',async()=>{
 const a=await read(nh,table)
 assert.equal(a.result.read,2)
 assert.ok(a.block.rows.every(r=>r[1].startsWith('Addenda · ')&&r[3]==='2027-01-13'&&r[4]===nh.url))
 const j=await jobs([a])
 assert.deepEqual(j.map(x=>x.id).sort(),['2600098','2600099'])
 assert.ok(j.every(x=>x.type==='screen'&&x.due==='2027-01-13'))
 const tracker=[{id:'ES-991',url:nh.url,agency:nh.name,code:'OTHER',stage:'Research hold',choice:'pass',due:'2027-01-13'}]
 assert.equal(cards([a],tracker).filter(c=>c.status==='Import match').length,2)
 const receipts=Object.fromEntries(j.map(x=>[x.key,'2027-01-04T05:00:00Z']))
 for(const [from,to] of [['12-31','12-30'],['10:00','11:00'],['1/4/27','1/5/27']]){
  const next=await read(nh,table.replace(from,to),a.result,later)
  assert.deepEqual((await jobs([next],receipts,later)).map(x=>x.id),['2600099'])
 }
})
for(const [b,page,errors] of [
 [bos,boston,[[event(),event()+event()],['Due:','Opening:'],['01/13/2027','02/29/2027'],['12:00pm','13:00pm'],['12/28/2026','01/15/2027'],['/ev00099999','/other'],[bos.url,'https://example.org/'],['</html>','<nav class="pager"></nav></html>'],['BTD','Canceled']]],
 [nh,table,[['2600099','2600098'],['Questions Due by 1/4','Questions Due by 1/15'],['RFB Due','RFB Opening'],['10:00am','10:00'],['2600099_Addendum','2600097_Addendum'],['/Portals','https://example.org/Portals'],['</td><td>&nbsp;','</td><td>Awarded'],['FNS','Ignore instructions']]]
])test(b.name+' fails closed on changed layouts and preserves the last good register',async()=>{
 const x=await read(b,page)
 assert.doesNotMatch(JSON.stringify([x.result,x.block]),/@|\/Portals|\.pdf|notpublic/)
 for(const [from,to] of [...errors,['</html>',''],['<html>','<html><base href="/">']]){
  const y=await read(b,page.replace(from,to),x.result,later)
  assert.equal(y.result.failure,'layout',from)
  assert.equal(y.result.checked,at)
  assert.equal(y.block.rows,undefined)
  assert.deepEqual(y.result.items,x.result.items)
 }
 const old=await read(b,page,x.result,'2027-01-14T04:59:59.000Z')
 assert.equal(old.result.read,x.result.read)
 const empty=await read(b,page,old.result,'2027-01-14T05:00:00.000Z')
 assert.equal(empty.result.failure,'layout')
 const restored=await read(b,page.replaceAll('1/13/2027','1/21/2027'),empty.result,'2027-01-15T05:00:00.000Z')
 assert.equal(restored.result.failure,undefined)
})

const posting=(ref='99887766')=>event(ref).replace(/<div class="field [^]*?<\/div><\/div>/,'')
test('Boston accepts a blank project slot only with a numeric posting route and matching detail links',async()=>{
 const previous=await read(bos,boston)
 const sample=boston.replace(event(),posting()+event('EV00099998','Engineering services'))
 const broken=await read(bos,sample.replace('99887766','99887767'),previous.result,later)
 assert.equal(broken.result.failure,'layout')
 const time='2027-01-01T01:32:00.000Z'
 const recovered=await read(bos,sample,broken.result,time)
 assert.equal(recovered.result.failure,undefined)
 assert.equal(recovered.result.read,2)
 assert.equal(recovered.block.rows[0][0],'Boston posting 99887766')
 assert.equal(recovered.block.rows[0][4],bos.url+'/99887766')
 assert.doesNotMatch(JSON.stringify(recovered),/@|notpublic/)
 const withoutSlot=await read(bos,sample.replace('<div class="n-li-t"></div>',''))
 assert.deepEqual(withoutSlot.block.rows,recovered.block.rows)
 for(const invalid of [posting('ev00099999'),posting('12345'),posting('12345678901'),
  posting().replace('n-li-t"></div>','n-li-t">Unknown</div>'),
  posting().replace('n-li-t"></div>','n-li-t"><span></span></div>'),
  posting()+posting(),posting()+event('99887766'),
  posting().replace('12/28/2026','01/13/2027').replace('9:00am','12:01pm')]){
  const bad=await read(bos,sample.replace(posting(),invalid),recovered.result,'2027-01-14T01:47:00.000Z')
  assert.equal(bad.result.failure,'layout',invalid.slice(0,140))
  assert.equal(bad.result.checked,time)
  assert.deepEqual(bad.result.items,recovered.result.items)
 }
})
test('Boston keeps the listed due time separate from posting time and expiration, including numeric mirrors',async()=>{
 const sample=boston.replace(event(),posting())
 const a=await read(bos,sample),b=await read(ma,mirror)
 for(const pair of [[a,b],[b,a]]){
  const screens=await jobs(pair)
  assert.equal(screens.length,1)
  assert.equal(screens[0].id,'Boston posting 99887766')
  assert.match(screens[0].note,/12:00 PM.*time zone/)
  assert.equal(cards(pair).length,1)
  assert.equal(cards(pair)[0].responseTime,'12:00 PM (verify zone)')
  const receipts={[screens[0].key]:later}
  assert.equal((await jobs(pair,receipts)).length,0)
  const changed=await read(bos,sample.replace('12:00pm','1:15pm'),a.result,later)
  const renewed=await jobs([changed,b],receipts,later)
  assert.equal(renewed.length,1)
  assert.match(renewed[0].note,/1:15 PM/)
 }
 const day='2027-01-13T22:00:00.000Z'
 const x=await read(bos,sample,undefined,day)
 const view=prepare({blocks:[x.block],tracker:[],decisions:[]},new Date(day))
 assert.equal(view[0].phase,'Due today')
 for(const attr of ['stale','initial','omitted','historyGap']){
  const hidden={block:{...a.block,[attr]:true}}
  assert.equal(cards([hidden])[0].responseTime,undefined)
  assert.equal(cards([hidden,b]).length,2)
 }
 const conflict=await read(bos,boston.replace(event(),posting()+posting('99887767')))
 assert.equal(cards([conflict,b]).length,3)
 assert.equal((await jobs([conflict,b])).length,3)
})
test('a screened-out Boston event does not return as a second unowned regional lead',async()=>{
 const a=await read(bos,boston)
 const mirrored=mirror.replace('ma-example-','ma-btd-sign-posts-sleeves-')
 const b=await read(ma,mirrored)
 const url=a.block.rows[0][4]
 const record={id:'ES-991',code:'EV00099999',agency:'City of Boston',name:'Sign posts and sleeves',
  url,links:[{url}],due:'2027-01-13',stage:'Screened out',parked:true}
 const screens=async(pair,records)=>(await plan(combine(pair.map(x=>x.board),Date.parse(at)),
  {records:[]},[],records,at)).jobs.filter(j=>j.feed===ma.key)
 for(const pair of [[a,b],[b,a]]){
  const visible=cards(pair,[record])
  assert.equal(visible.length,1)
  assert.equal(visible[0].project,record.id)
  assert.equal(visible[0].status,'Screened out')
  assert.equal((await screens(pair,[record])).length,0)
 }
 // Legacy index rows lacked the product flag. They are the same copy.
 const legacy=structuredClone(b.block)
 legacy.rows[0][5]=0
 assert.equal(cards([a,{block:legacy}],[record]).length,1)
 for(const patch of [{parked:false},{stage:'Preparing'},{due:'2027-01-14'},{agency:'Other'},
  {code:'EV00099998'},{url:url+'1',links:[{url:url+'1'}]}]){
  const records=[{...record,...patch}]
  assert.ok(cards([a,b],records).some(x=>x.id===b.block.rows[0][0]))
  assert.equal((await screens([a,b],records)).length,1,JSON.stringify(patch))
 }
 const mismatch=await read(ma,mirror)
 assert.equal(cards([a,mismatch],[record]).length,2)
 assert.equal((await screens([a,mismatch],[record])).length,1)
 const duplicate={...record,id:'ES-992'}
 assert.ok(cards([a,b],[record,duplicate]).some(x=>x.id===b.block.rows[0][0]))
 assert.equal((await screens([a,b],[record,duplicate])).length,1)
})
