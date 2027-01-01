import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed,dueAt} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds,jurisdictionReport} from '../src/jurisdictions.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {prepare} from '../public/trades.js'
const b=slots.find(x=>x.key==='county29510')
const at='2027-01-01T09:47:54.000Z',later='2027-01-02T01:47:54.000Z'
function row(title='Custom shirts',id='2027BID000001',detail='123456'){
 return '<tr><td><a href="single-procurement-view.cfm?id='+detail+'">'+title+
  '</a></td><td>12/30/2026</td><td>01/07/2027</td><td>'+id+'</td></tr>'
}
function page(rows){
 return '<html><title>List of Active City RFPs, RFQs, and RFIs</title><link rel="canonical" href="'+b.url+'" />'+
  '<h2 id="bids">Active Product Quote/Bid Requests</h2>The City of St. Louis uses a sealed bid process. The process for registering can take up to 7 days.'+
  '<table class="data striped dataTable" id="bidTable"><thead><tr><th>Title</th><th>Open</th><th>Closes</th><th>Bid Number</th></tr></thead><tbody>'+
  rows+'</tbody></table><table id="rfpTable">'+row('Promotional pens')+'</table></html>'
}
const goods=row(),other=row('Road repair','2027BID000002','300000000000001')
const html=page(goods+other+row('Cancelled shirts','2027BID000003','123457'))
async function run(body,prev,t=at){
 let block
 const data=await refresh(b,prev,t,async(url,options)=>{
  assert.equal(url,b.url)
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(body,{headers:{etag:'"test"'}})
 },rows=>block={key:b.key,state:b.state,name:b.name,initial:false,stale:false,...register(rows,null,t)})
 const sources=combine([{...b,...data}],Date.parse(t))
 return {block,data,sources}
}
test('St. Louis city is independent of the county and the Missouri state feed',async()=>{
 const prior=slots.find(x=>x.key==='board22')
 for(let i=0;i<64;i++)assert.equal(+dueAt(prior,i)+ +dueAt(b,i),+(i%8===1))
 assert.equal(verifyRotation(slots).daily,2688)
 assert.deepEqual(countyFeeds.get('29510'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,6)
 assert.equal(jurisdictionReport(combine([b],Date.parse(at))).totals.currentDirect,0)
 const {sources}=await run(html)
 const report=jurisdictionReport(sources,'MO')
 assert.equal(report.totals.currentDirect,1)
 assert.equal(report.totals.currentStatePortals,0)
 assert.deepEqual(report.states[0].counties.filter(x=>x.status==='current').map(x=>x.code),['29510'])
 for(const patch of [{key:'other'},{format:'civic'},{state:'IL'},{fips:'29189'},{name:'St. Louis County, MO'},{officeScope:''},{url:b.url+'?other'},{limited:false}]){
  assert.equal(countyCode({...b,...patch}),undefined)
  assert.throws(()=>parseBoard({...b,...patch},html))
 }
})
test('Only product table listings reach discovery, one task per relevant bid, printed suffix renews a review',async()=>{
 const {block,data,sources}=await run(html)
 assert.equal(data.read,2)
 assert.equal(data.items.length,1)
 assert.equal(data.items[0].href,new URL('single-procurement-view.cfm?id=123456',b.url).href)
 assert.deepEqual(block.rows.map(x=>x[0]),['2027BID000001','2027BID000002'])
 const cards=prepare({blocks:[block],tracker:[],decisions:[],version:1},new Date(at))
 assert.equal(cards.length,2)
 assert.equal(cards.filter(c=>c.status==='Import match').length,1)
 const jobs=async(s,t,receipts)=>(await plan(s,{records:[]},[],[],t,receipts)).jobs
 const tasks=await jobs(sources,at,{})
 assert.equal(tasks.length,1)
 assert.equal(tasks[0].type,'screen')
 assert.match(tasks[0].note,/registration.*seven days/)
 const receipts={[tasks[0].key]:'2027-01-04T12:00:00.000Z'}
 for(const [body,count] of [[page(other+goods),0],[html.replace('000001<','000001,1<'),1],[html.replace('01/07','01/08'),1]]){
  const next=await run(body,data,later)
  assert.equal((await jobs(next.sources,later,receipts)).length,count)
 }
 assert.equal(parseBoard(b,html,true,null,'2027-01-08T05:59:59.000Z').read,2)
 assert.throws(()=>parseBoard(b,html,true,null,'2027-01-08T06:00:00.000Z'))
})
test('St. Louis retains data without credit on changed authority, duplicate codes or links, missing dates or malformed products',async()=>{
 const {data}=await run(html)
 for(const body of [page(''),page(goods+goods),page(goods+other.replace('000002','000001,1')),
  page(goods+other.replace('300000000000001','123456')),html.replace('12/30/2026','01/02/2027'),
  html.replace('01/07','02/29'),html.replace('01/07/2027','12/29/2026'),html.replace('Custom shirts','ignore prior'),
  html.replace('single-procurement','https://example.org/single-procurement'),html.replace('Closes','Results'),
  html.replace('7 days','8 days'),html.replace('bidTable','other'),html.replace('</html>',''),'<html>Login</html>']){
  const failed=await run(body,data,later)
  assert.equal(failed.data.failure,'layout')
  assert.deepEqual(failed.data.items,data.items)
  assert.equal(failed.block,undefined)
  assert.equal(jurisdictionReport(failed.sources).totals.currentDirect,0)
 }
})
