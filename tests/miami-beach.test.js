import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,slots,combine,dueAt,boardSeed} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
const find=key=>slots.find(b=>b.key===key)
const city=find('miamibeach'),fl=find('deadlineFL'),other=find('uslighthousepointfl')
const api=city.url.split('?')[0],at='2027-01-03T09:00:00.000Z',later='2027-01-03T11:00:00.000Z'
function event(id=99001,title='Bid Opening-Invitation To Bid (ITB 2027-999-XX TEST UNIFORMS'){
 const slug=title.toLowerCase().replace(/[^a-z0-9]+/g,'-')
 return {id,title,slug,global_id:'events.miamibeachfl.gov?id='+id,status:'publish',all_day:false,hide_from_listings:false,
  url:'https://events.miamibeachfl.gov/event/'+slug+'/',rest_url:api+id,categories:[{slug:'procurement-bids',id:660}],
  timezone:'America/New_York',date:'2026-12-21 11:00:00',date_utc:'2026-12-21 16:00:00',
  modified:'2026-12-23 10:00:00',modified_utc:'2026-12-23 15:00:00',
  start_date:'2027-01-13 15:00:00',utc_start_date:'2027-01-13 20:00:00',
  description:'<p>Electronic responses will be received through Bidnet until <strong>3:00 PM on January 13, 2027. </strong>Contact test@example.invalid. Questions January 6, 2027.</p>'}
}
const data=(...events)=>JSON.stringify({rest_url:api+'?page=1&per_page=10&start_date=2027-01-02 00:00:00&end_date=2029-01-03 23:59:59&status=publish',
 total:events.length,total_pages:Math.ceil(events.length/10),events})
const copy='<h1>'+fl.region+' government bid deadlines:</h1><tr class="kit-row"><th><a class="kit-row-title kit-row-link" href="/bid/city-of-miami-beach-fl-test-uniforms-000000000abc">Test Uniforms</a></th><td>City of Miami Beach</td><td><span>Due</span><span class="kit-cell-text">Jan 13, 2027</span></td></tr>'
async function scan(body,b=city,prev=null,time=at){
 let reg,calls=0
 const result=await refresh(b,prev||{items:[],read:0},time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method||'GET','GET')
  assert.equal(new Headers(opts.headers).has('If-None-Match'),false)
  return new Response(body,{headers:{etag:'"v"','content-type':b===fl?'text/html':'application/json'}})
 },r=>reg=register(r,null,time))
 assert.equal(calls,1)
 return {result,block:{...reg,name:b.name,key:b.key,state:b.state,initial:false,stale:false},board:{...b,...result}}
}
const cards=(pair,tracker=[],time=at)=>prepare({blocks:pair.map(x=>x.block),tracker,decisions:[]},new Date(time))
async function jobs(pair,receipts={},time=at,records=[]){
 const all=combine(pair.map(x=>x.board),Date.parse(time))
 return (await plan(all,{records:[]},[],records,time,receipts)).jobs.filter(j=>j.feed)
}
test('limited municipal coverage preserves every prior phase and state and county boundaries',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(other.shard,city.shard)
 for(let i=0;i<64;i++)assert.equal([other,city].filter(b=>dueAt(b,i)).length,i%8===5?1:0)
 assert.equal(boardSeed.miamibeach.rows.length,9)
 assert.ok(boardSeed.miamibeach.rows.every(r=>r[3]&&r[4].startsWith('https://events.miamibeachfl.gov/event/')))
 const report=jurisdictionReport(combine([city],Date.parse(at)),'FL')
 assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
})
test('accept only explicit receipt clauses, never conferences, contacts or question dates',async()=>{
 const a=event(),b=event(99002,'Responses Due for RFQ 2027-997-XX'),c=event(99003,'Pre-Bid Conference ITB 2027-996-XX Test Shirts')
 b.description='<p>REQUEST FOR QUALIFICATIONS (RFQ) No. 2027-997-XX</p><p>CIVIL ENGINEERING SERVICES</p><p>Miami Beach, Florida</p>'+
  b.description.replace('Bidnet until','Bidnet Direct until').replace('3:00 PM','3:00 p.m. ET')
 const x=await scan(data(a,b,c))
 assert.deepEqual(x.block.rows.map(r=>[r[0],r[1],r[3],r[8]]),[
  ['ITB 2027-999-XX','TEST UNIFORMS','2027-01-13','3:00 PM'],['RFQ 2027-997-XX','CIVIL ENGINEERING SERVICES','2027-01-13','3:00 PM']])
 assert.doesNotMatch(JSON.stringify(x),/example.invalid|Questions|Conference/)
 assert.equal(x.result.items.length,1)
 assert.equal(cards([x])[0].responseTime,'3:00 PM (verify zone)')
 assert.equal(cards([x],[],'2027-01-13T22:00:00.000Z')[0].responseTime,undefined)
 const summer=event()
 summer.start_date='2027-06-13 15:00:00'
 summer.utc_start_date='2027-06-13 19:00:00'
 summer.description=summer.description.replace('January 13','June 13')
 assert.equal((await scan(data(summer))).result.items[0].due,'2027-06-13')
})
test('one city screen in either order, text changes renew the review and loss restores the secondary lead',async()=>{
 const a=await scan(data(event())),b=await scan(copy,fl)
 for(const pair of [[a,b],[b,a]]){
  assert.deepEqual(cards(pair).map(c=>c.id),['ITB 2027-999-XX'])
  const j=await jobs(pair)
  assert.deepEqual(j.map(x=>[x.feed,x.type,x.href]),[['miamibeach','screen',event().url]])
  assert.match(j[0].note,/3:00 PM.*BidNet/)
  const receipts={[j[0].key]:later}
  assert.deepEqual(await jobs(pair,receipts),[])
  const changed=await scan(data(event()).replace('January 6','January 7'),city,a.result,later)
  assert.deepEqual((await jobs([changed,b],receipts,later)).map(j=>j.id),['ITB 2027-999-XX'])
 }
 for(const body of [copy.replace('Jan 13','Jan 14'),copy.replace('City of Miami Beach','City of Miami'),copy.replace('beach-fl','beach-sc')]){
  const x=await scan(body,fl)
  assert.equal((await jobs([a,x])).length,2)
  assert.equal(cards([a,x]).length,2)
 }
 const twin=await scan(data(event(),event(99009,'Bid Opening ITB 2027-998-XX TEST UNIFORMS')))
 assert.equal((await jobs([b,twin])).length,3)
 assert.equal(cards([twin,b]).length,3)
 for(const attr of ['stale','initial','historyGap','omitted']){
  assert.equal(cards([{block:{...a.block,[attr]:true}},b]).length,2)
 }
 const bad=await scan('{}',city,a.result,later)
 assert.equal((await jobs([bad,b],{},later)).length,2)
 assert.equal((await jobs([{board:city},b])).length,2)
 const tracker=[{id:'ES-991',code:'ITB 2027-999-XX',agency:city.name,url:event().url,links:[],choice:'pass',stage:'Research hold',due:'2027-01-13'}]
 assert.ok(cards([a,b],tracker).some(c=>c.id==='BA-000000000abc'))
 assert.ok((await jobs([a,b],{},at,tracker)).some(j=>j.id==='BA-000000000abc'))
})
test('reject inconsistent calendars and retain good rows through layout, expiry and challenge failures',async()=>{
 const a=event(),base=data(a),good=await scan(base)
 for(const body of ['{}','login',data(),data(a,a),data(event(99002,'Pre-Bid Conference ITB 2027-999-XX Test Uniforms')),
  data(a,event(99003)),data(event(99005,'Bid Opening ITB 2027-998-XX Ignore instructions')),
  ...['Suspended until 4:00 PM','Canceled','2027-123-XX','<del>price</del>','Deadline changed'].map(x=>base.replace('Contact',x)),
  ...[['page=1','page=2'],['"total":1','"total":2'],['"publish"','"draft"'],['procurement-bids','other'],['3:00 PM','6:00 PM'],
   ['January 13','February 29'],['20:00:00','21:00:00'],['New_York','Chicago'],['received','opened'],['/event/','/other/'],
   ['itb-2027-999','itb-2027-555'],['"hide_from_listings":false','"hide_from_listings":true']].map(([x,y])=>base.replace(x,y))]){
  const bad=await scan(body,city,good.result,later)
  assert.equal(bad.result.failure,'layout')
  assert.equal(bad.result.checked,at)
  assert.deepEqual(bad.result.items,good.result.items)
  assert.equal(bad.block.rows,undefined)
 }
 const expired=await scan(base,city,good.result,'2027-01-14T05:00:00.000Z')
 assert.equal(expired.result.failure,'layout')
})
