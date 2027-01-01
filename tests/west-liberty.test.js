import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,refresh,boardSeed,combine} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {prepare} from '../public/trades.js'
const find=key=>slots.find(b=>b.key===key)
const b=find('wlu'),other=find('uspinetoplakesideaz')
const at='2027-01-02T06:00:00.000Z',later='2027-01-03T06:00:00.000Z'
const tr=cols=>'<tr>'+cols.map(s=>'<td>'+s+'</td>').join('')+'</tr>'
const bold=s=>'<strong>'+s+'</strong>'
const active=(code,date,title)=>tr(['<a href="'+b.url+'rfb-'+code+'-sample/">'+bold(code)+'</a>',bold(title),bold(date),bold('In Progress'),''])
const head='<html><title>Purchasing &amp; Bid Opportunities | West Liberty University</title><link rel="canonical" href="'+b.url+'" />'+
 '<template data-nitro-marker-id="sample"></template><section><h2 class="yellow">Purchasing Bid</h2><h3 class="black">Opportunities</h3>'+
 '<table><tbody>'+tr(['Bid Number','Description','Bids Due','Status','Awarded to'].map(bold))
const foot='</tbody></table></section></html>'
const goods=active('27-0991','2/3/27','Custom Lanyards')
const past=active('26-0991','12/31/26','Logo Hats')
const closed=tr(['27-0989','Pens','2/8/27','Closed','Private vendor'])
const construction=active('27-0992','2/4/2027','Roof Replacement')
const html=head+closed+past+goods+construction+foot
async function scan(body,prev=null,time=at,board=b){
 let block,calls=0
 const data=await refresh(board,prev||{read:0,items:[]},time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method||'GET','GET')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{'content-type':'text/html',etag:'"test"'}})
 },rows=>block={...register(rows,null,time),key:b.key,name:b.name,state:b.state,initial:false,stale:false})
 assert.equal(calls,1)
 return {data,block}
}
async function jobs(data){
 return (await plan(combine([{...b,...data}],Date.parse(data.checked)),{records:[]},[],[],data.checked)).jobs
}
test('West Liberty shares one phase with an empty city, never fills a state or county gap',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,other.shard)
 for(let tick=0;tick<64;tick++)assert.equal([b,other].filter(x=>dueAt(x,tick)).length,tick%8===6?1:0)
 const report=jurisdictionReport(combine([b],Date.parse(b.checked)),'WV')
 assert.equal(report.totals.currentDirect+report.totals.currentStatePortals,0)
 assert.equal(report.universities.find(x=>x.key===b.key).status,'initial')
 assert.deepEqual(boardSeed.wlu.rows.map(r=>[r[0],r[3],r[5]]),[['27-0006','2027-02-03',0],['27-0007','2027-02-03',0]])
})
test('date-only issuer routes exclude awards and expired evaluations, screen a match once and renew on revision',async()=>{
 const {data,block}=await scan(html)
 assert.deepEqual(block.rows.map(r=>[r[0],r[3],r[5],r[8]]),[['27-0991','2027-02-03',1,''],['27-0992','2027-02-04',0,'']])
 assert.doesNotMatch(JSON.stringify({data,block}),/Private vendor|Logo Hats/)
 const tasks=await jobs(data)
 assert.deepEqual(tasks.map(t=>[t.id,t.type,t.href]),[['27-0991','screen',b.url+'rfb-27-0991-sample/']])
 assert.match(tasks[0].note,/receipt/)
 for(const rows of [block.rows,block.rows.toReversed()]){
  const cards=prepare({blocks:[{...block,rows}],tracker:[],decisions:[]},new Date(at))
  assert.equal(cards.length,2)
  assert.equal(cards.filter(x=>x.status==='Import match').length,1)
 }
 const key=async body=>(await jobs((await scan(body,data,later)).data))[0].key
 assert.equal(await key(head+construction+goods+foot),tasks[0].key)
 assert.notEqual(await key(html.replace('Custom','Printed')),tasks[0].key)
 assert.notEqual(await key(html.replace('27-0991-sample','27-0991-revised')),tasks[0].key)
 assert.equal((await scan(html,data,'2027-02-04T04:59:00.000Z')).data.read,2)
 assert.equal((await scan(html,data,'2027-02-04T05:00:00.000Z')).data.read,1)
})
test('ambiguous routes, dates, statuses or scope retain prior data without fresh credit',async()=>{
 const {data}=await scan(html)
 for(const [from,to] of [[goods,goods+goods],[goods,closed],['27-0991-sample','27-0993-sample'],
  [b.url+'rfb','https://example.org/rfb'],['2/3/27','2/29/27'],['Bids Due','Openings'],
  ['Custom','Cancelled'],['Custom','staff@example.org'],['Custom','&#65;'],['In Progress','Pending'],
  ['</template>','extra</template>'],['<table>','<div hidden><table>'],['</html>',''],[b.url,'https://example.org/'],
  [closed+past+goods+construction,closed+past],['</table>','</table><table></table>']]){
  const x=await scan(html.replace(from,to),data,later)
  assert.equal(x.data.failure,'layout',from)
  assert.deepEqual(x.data.items,data.items)
  assert.equal(x.data.checked,at)
  assert.equal(x.block,undefined)
 }
})
