import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,refresh,boardSeed,combine} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {prepare} from '../public/trades.js'

const b=slots.find(x=>x.key==='uncsystem')
const at='2027-01-01T12:47:54.000Z',later='2027-01-02T04:47:54.000Z'
const path='/apps/finance/vendors/opportunities.htm'
const sections=[
 ['des_solicit','Designer Solicitations','Closing'],['db_risk','Design-Build Solicitations','Closing'],
 ['app_contract','Approved Design Contracts'],['bid_solicit','Construction Bids','Bid Date'],
 ['pre_solicit','Construction Solicitations to Prequalify Contractors','Due Date'],
 ['bidpre_solicit','Construction Bid Solicitations from Prequalified Contractors','Bid Date'],
 ['cm_risk','Construction Manager-at-Risk Solicitations','Closing'],['pub_meeting','Public Meeting Notices under GS 133-3']
]
function page(data){
 return '<html><title> Opportunities to Do Business with the Universities | UNC System</title><h1> Opportunities to Do Business with the Universities</h1>'+
 sections.map(([code,name,heading],i)=>{
  const rows=data[i]||[]
  const head='<div class="accordion_header"><h4><a href=\''+path+'?mode=results&code='+code+
   '\' onclick=\'finads_toggle_actions(this,"finads_'+code+'"); return false;\'>'+name+'</a> ('+rows.length+') </h4></div>'+
   '<div class="accordion_results" style="display:none;" id="finads_'+code+'"><div class="toolbar_header"></div>'
  if(!rows.length)return head+' Currently, no results. </div>'
  return head+'<table id="finads_archive_table_'+code+'" class="reponsive-table"><thead><tr>'+
   ['University','Project','Initial Posting',heading].map(c=>'<th scope="col" aria-sort="none"><button type="button" class="finads-sort-header">'+c+'</button></th>').join('')+
   '</tr></thead><tbody>'+rows.map(([id,title,due])=>'<tr><td headers="University">Sample University</td><td headers="Project"><a href=\''+
    path+'?mode=view&code='+code+'&id='+id+'\' onClick="activateLightBox(this.href,true); return false;">'+title+'</a></td>'+
    '<td headers="Initial Posting" align=\'center\'>12/14/26</td><td headers="'+(i===5?'Due Date':heading)+'" align=\'center\'>'+due+'</td></tr>').join('')+
    '</tbody></table></div>'
 }).join('')+"<div class='accordion_footer'></div></html>"
}
const goods=['123456','Printed tote bags','01/09/27'],other=['123457','Renovations','01/18/27']
const sample={0:[['123452','Design','12/31/26']],2:[goods],3:[goods,other],5:[['123458','Renovations','01/18/27']],7:[goods]}
const html=page(sample)
async function scan(body,prior,t=at,source=b){
 let block,calls=0
 const result=await refresh(source,prior,t,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{etag:'"test"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:'NC',initial:false,stale:false})
 assert.equal(calls,1)
 const sources=combine([{...source,...result}],Date.parse(t))
 return {result,block,sources}
}
const jobs=async x=>(await plan(x.sources,{records:[]},[],[],x.result.checked)).jobs
test('UNC System is higher education only, with no extra scheduler requests',async()=>{
 const city=slots.find(x=>x.key==='usveronawi')
 assert.equal(verifyRotation(slots).daily,2688)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(city,t),t%16===12)
  assert.equal(dueAt(b,t),t%16===4)
 }
 const rows=boardSeed.uncsystem.rows
 assert.equal(new Set(rows.map(r=>r[4])).size,25)
 assert.equal(new Set(rows.map(r=>r[2])).size,11)
 const report=jurisdictionReport((await scan(html)).sources,'NC')
 assert.equal(report.universities.find(x=>x.key===b.key).status,'current')
 assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
})
test('exclude meetings, contracts and past dates, keep stage and buyer, link each code once',async()=>{
 const x=await scan(html),tasks=await jobs(x)
 assert.equal(x.result.read,3)
 assert.equal(x.block.rows.length,3)
 assert.equal(tasks.length,1)
 assert.deepEqual([tasks[0].id,tasks[0].buyer,tasks[0].type,tasks[0].href],['UNC-123456','Sample University','screen',b.url+'?mode=view&code=bid_solicit&id=123456'])
 assert.match(tasks[0].note,/prequalification/)
 const tracker=[{id:'ES-901',agency:tasks[0].buyer,code:tasks[0].id,url:tasks[0].href,stage:'No bid'}]
 for(const rows of [x.block.rows,x.block.rows.toReversed()]){
  const cards=prepare({blocks:[{...x.block,rows}],tracker,decisions:[]},new Date(at))
  assert.equal(cards.length,3)
  assert.deepEqual(cards.filter(c=>c.project).map(c=>c.id),['UNC-123456'])
  assert.match(cards.find(c=>c.id==='UNC-123458').label,/Prequalified only/)
 }
 const key=async body=>(await jobs(await scan(body,x.result,later)))[0].key
 assert.equal(await key(page({...sample,3:[other,goods]})),tasks[0].key)
 for(const pair of [['Printed','Custom'],['01/09/27','01/11/27'],['Sample University','Sample College'],['12/14/26','12/15/26']])
  assert.notEqual(await key(html.replaceAll(...pair)),tasks[0].key)
 for(const [t,n] of [['2027-01-10T04:59:59.000Z',3],['2027-01-10T05:00:00.000Z',2]])
  assert.equal((await scan(html,x.result,t)).result.read,n)
})
test('wrong category, inconsistent dates, duplicates and partial results retain prior snapshot',async()=>{
 const {result}=await scan(html)
 for(const [from,to] of [['</html>',''],['<h1>','<base><h1>'],['(2)','(1)'],['123457','123456'],
  ['01/09/27','02/29/27'],['12/14/26','12/31/27'],['01/18/27','11/01/26'],['01/09/27','01/09/28'],
  ['Printed','email@example.org'],['Printed','Cancelled'],['University</button>','Closing</button>'],
  ['bid_solicit&id','cm_risk&id'],['Due Date"','Bid Date"'],['?mode=view','?next=https://example.org'],
  [path,'https://example.org'],['<tr>','<tr hidden>'],['Initial Posting"','Bid Date"']]){
  const bad=await scan(html.replaceAll(from,to),result,later)
  assert.equal(bad.result.failure,'layout',from)
  assert.equal(bad.result.checked,at)
  assert.deepEqual(bad.result.items,result.items)
  assert.equal(bad.block,undefined)
 }
 assert.equal((await scan(page({2:[goods]}),result,later)).result.failure,'layout')
 for(const patch of [{fips:'37001'},{name:'Other'},{limited:false},{state:'SC'}])
  assert.equal((await scan(html,result,later,{...b,...patch})).result.failure,'layout')
})
