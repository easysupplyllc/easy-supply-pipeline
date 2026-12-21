import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {slots,boardSeed,refresh,dueAt} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {register} from '../src/register.js'
const [rfb,rfp,cc]=['county34025','county34025rfp','county34025cc'].map(key=>slots.find(b=>b.key===key))
const at='2026-12-21T04:47:00.000Z'
const form=b=>b===rfb?'RFB':b===cc?'CC':'RFP'
function fixture(b=rfb,titles=['Paper bags &amp; boxes','Road repair']){
 const name=b===cc?'Upcoming RFP&#39;s Competitive Contracting Process':b===rfb?'Upcoming RFB&#39;s Search':'Upcoming RFP&#39;s Fair &amp; Open Process'
 const cards=[],rows=[]
 for(const [i,label] of titles.entries()){
  const id=(b===rfb?'F':b===cc?'CC':'P')+'-'+(i+1)+'-2027'
  const url='/BidDetails?ID='+id+'&amp;BidType='+(b===rfb?0:b===cc?5:3)
  cards.push('<div class="card bg-white"><strong>Request ID: '+id+'</strong><small>Due Date: 1/6/2027</small><br>'+label+'<a href="'+url+'">View</a></div>')
  rows.push('<tr><td>1/6/2027</td><td><a href="'+url+'">'+id+'</a></td><td>'+label+'</td></tr>')
 }
 return '<title>'+name+'</title><h4 id="purchasing-header">Monmouth County Purchasing Division</h4>'+
  '<form action="/Upcoming'+form(b)+'" method="post"><input id="Keywords" name="Keywords" type="text" value="" />'+
  '<input id="RequestID" name="RequestID" type="text" value="" /></form>'+cards.join('')+
  '<table id="bidTable" class="table"><thead>Due Date Request ID Title</thead><tbody>'+rows.join('')+'</tbody></table>'
}
test('Monmouth public bids, proposals and competitive contracts share one county and stagger requests, never infer time',()=>{
 assert.deepEqual(countyFeeds.get('34025'),[rfb.key,rfp.key,cc.key])
 const feeds=[rfb,rfp,cc]
 assert.equal(new Set(feeds.map(b=>b.shard)).size,1)
 for(let h=0;h<8;h++)assert.ok(feeds.filter(b=>dueAt(b,h)).length<=1)
 for(const b of feeds){
  assert.equal(boardSeed[b.key].rows.length,b===rfb?4:b===cc?2:1)
  let rows
  const data=parseBoard(b,fixture(b),false,x=>{rows=register(x,null,at).rows})
  assert.equal(data.read,2)
  assert.equal(data.items.length,1)
  assert.equal(rows.length,2)
  assert.equal(rows[0][1],'Paper bags & boxes')
  assert.equal(rows[0][3],'2027-01-06')
  assert.equal(rows[0][8],'')
  assert.equal(rows[0][4],'https://pol.co.monmouth.nj.us/BidDetails?ID='+(b===cc?'CC-1-2027&BidType=5':b===rfb?'F-1-2027&BidType=0':'P-1-2027&BidType=3'))
  for(const change of [{state:'NY'},{fips:'34029'},{name:'Other'},{limited:false},{url:b.url+'?archive'}])
   assert.equal(countyCode({...b,...change}),undefined)
 }
})
test('empty, filtered, wrong channel, conflicting card and table, invalid or partial snapshots fail closed',()=>{
 const html=fixture()
 for(const body of [fixture(rfp),fixture(rfb,[]),html+html,html.replace('value=""','value="x"'),
  html.replace('Paper bags','Paper cups'),html.replace('1/6','2/1'),html.replaceAll('1/6','2/29'),
  html.replaceAll('F-2','F-1'),html.replaceAll('BidType=0','BidType=3'),html.replaceAll('/BidDetails','//other/BidDetails'),
  html.replaceAll('Road repair','Cancelled'),html.replaceAll('Road repair','name@example.com'),
  html.replace(/<tr>.*?<\/tr>/,''),html.replace('Monmouth','Other'),html+'<a rel="next">Next</a>'])
  assert.throws(()=>parseBoard(rfb,body),/layout/,body)
})
test('a changed addendum beyond the preview triggers revision and a later outage retains it',async()=>{
 const run=(text,prev,time)=>refresh(rfb,prev,time,(url,opts)=>{
  assert.equal(url,rfb.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method,undefined)
  return new Response(text)
 })
 const title='Paper bags '+'for delivery '.repeat(14)
 const first=await run(fixture(rfb,[title]),null,at)
 const changed=await run(fixture(rfb,[title+'ADDENDUM #1']),first,'2026-12-21T12:47:00.000Z')
 assert.equal(changed.items[0].label,first.items[0].label)
 assert.deepEqual(changed.changes[0].revised,['F-1-2027'])
 const failed=await run(fixture(rfb,[]),changed,'2026-12-21T20:47:00.000Z')
 assert.equal(failed.failure,'layout')
 assert.deepEqual(failed.items,changed.items)
 assert.equal(failed.checked,changed.checked)
})
