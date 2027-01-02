import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed,dueAt} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {jurisdictionReport,countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {inventory} from '../scripts/county-sweep.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'

const board=slots.find(b=>b.key==='county20103'),town=slots.find(b=>b.key==='city70')
const at='2027-01-02T05:47:54.000Z',later='2027-01-02T21:47:54.000Z'
const page=(...rows)=>'<base href="https://files.leavenworthcounty.gov/" /><title>Welcome to Leavenworth County, KS</title>'+
 '<h2 id="flyout-header">Bid Notices</h2><a>Standalone Tote Bags</a><!--Bids Posting Starts--><div>'+
 '<table width="100%" style="font-size:14px;" class="rpfbids"><tbody><tr bgcolor="#000" id="rz-rpfbids-row">'+
 '<td width="50%"><font color="#ffffff">&nbsp;<b>Description</b></font></td>'+
 '<td width="25%" ><font color="#ffffff">&nbsp;<b>Opening Date/Time</b></font></td>'+
 '<td width="25%"><font color="#ffffff">&nbsp;<b>Closing Date/Time</b></font></td></tr><tr><td colspan="3">'+
 rows.join('\n')+'</td></tr></tbody></table></div><!--Bids Posting Ends-->Leavenworth, KS 66048'
function row(number,title,route='bid_detail_T35_R'+number+'.php',clock=':'){
 return '<table border="0" width="100%"><tbody><tr><td width="50%"><a name="rfpbid_rz'+number+'"></a>'+
  '<script>unused()</script><a href="'+route+'">'+title+'</a><br></td>'+
  '<td width="25%" align="center"> December 31, 2026 : </td><td width="25%" align="center"> January 20, 2027 '+clock+
  ' </td></tr><tr><td colspan="3"><hr width="100%" color="000066"></td></tr></tbody></table>'
}
const file='Bid Notices/Printed Goods.pdf?t=202612310944140'
const a=row(999,'Printed Tote Bags',file,'10:00 AM'),b=row(998,'Canvas Tote Bags'),c=row(997,'Bridge Replacement')
async function replay(html,prior=board,when=at){
 let block,calls=0
 const data=await refresh(board,prior,when,async(url,o)=>{
  assert.equal(url,board.url)
  assert.equal(o.redirect,'manual')
  assert.equal(o.method||'GET','GET')
  assert.deepEqual(o.headers,{})
  calls++
  return new Response(html,{headers:{etag:'"board"'}})
 },r=>block={...register(r,null,when),key:board.key,name:board.name,state:'KS',stale:false,initial:false})
 assert.equal(calls,1)
 return {data,block,source:combine([{...board,...data}],Date.parse(when))[0]}
}
const jobs=async(s,receipts={},t=at)=>(await plan([s],{records:[]},[],[],t,receipts)).jobs
test('KS county sample earns direct credit on refresh only, without expanding the request budget',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(town.shard,board.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(board,i)+ +dueAt(town,i),+(i%8===5))
 assert.deepEqual(countyFeeds.get('20103'),[board.key])
 assert.equal(inventory().find(x=>x.code==='20103').mode,'listing')
 assert.equal(boardSeed[board.key].rows.length,3)
 for(const patch of [{key:'wrong'},{url:board.url+'?archive'},{name:'Other'},{state:'MO'},{limited:false},{site:board.url},{fips:'20101'}]){
  const bad={...board,...patch}
  assert.equal(countyCode(bad),undefined)
  assert.throws(()=>parseBoard(bad,page(a)))
 }
 const {source,data}=await replay(page(a))
 const initial=combine([{...board,items:data.items}],Date.parse(at))
 assert.equal(jurisdictionReport(initial).totals.currentDirect,0)
 assert.deepEqual(await jobs(initial[0]),[])
 const totals=jurisdictionReport([source]).totals
 assert.equal(totals.currentDirect,1)
 assert.equal(totals.currentStatePortals,0)
})
test('one screen per county record, separate shared links, explicit missing clock and revision evidence',async()=>{
 const x=await replay(page(a,b,a,c))
 assert.equal(x.data.read,3)
 assert.deepEqual(x.block.rows.map(r=>[r[0],r[3],r[8]]),[
  ['KS20103-999','2027-01-20','Due 10:00 AM'],['KS20103-998','2027-01-20',''],['KS20103-997','2027-01-20','']])
 const tasks=await jobs(x.source)
 assert.equal(tasks.length,2)
 assert.ok(tasks.every(t=>t.type==='screen'&&t.href===board.url))
 assert.match(tasks.find(t=>t.id.endsWith('999')).note,/10:00 AM/)
 assert.match(tasks.find(t=>t.id.endsWith('998')).note,/time missing/)
 assert.doesNotMatch(JSON.stringify([x,tasks]),/Printed Goods|bid_detail|Standalone/)
 const receipts=Object.fromEntries(tasks.map(t=>[t.key,'2027-01-04T00:00:00Z']))
 for(const change of [a,a.replace('4140','4150'),a.replace('10:00','11:00'),a.replace('20,','21,')]){
  const y=await replay(page(c,b,change),x.data,later)
  assert.deepEqual((await jobs(y.source,receipts,later)).map(t=>t.id),change===a?[]:['KS20103-999'])
 }
 const tracker=[{id:'ES-999',agency:board.name,url:board.url,code:'KS20103-998',stage:'No bid',choice:'pass',due:'2027-01-20'}]
 for(const rows of [x.block.rows,x.block.rows.toReversed()]){
  const view=prepare({blocks:[{...x.block,rows}],tracker,decisions:[]},new Date(at))
  assert.deepEqual(view.filter(v=>v.project).map(v=>v.id),['KS20103-998'])
  assert.equal(view.filter(v=>v.status==='Import match').length,1)
 }
 assert.deepEqual(await jobs({...x.source,health:{...x.source.health,manualHold:true}}),[])
})
test('partial, malformed, closed and disputed grids retain the last successful observation',async()=>{
 const x=await replay(page(a,b))
 for(const html of [page(),page(a,'<table>'),page(a,a.replace('10:00','11:00')),page(a,row(980,'New Gloves',file)),
  page(a,row(981,'Printed Tote Bags')),page(a).replace('files.','archive.'),page(a).replace('Closing Date','Opening Date'),
  page(a).split('<!--Bids Posting Ends-->')[0],page(a,b.replace('_R998','_R997')),page(a.replace('10:00','13:00')),
  page(a.replace('January 20','February 29')),page(a.replace('2027','2026')),page(a.replace(file,'https://example.org/')),
  ...['Cancelled','Notice of Award','test@example.org','Addendum'].map(v=>page(b,a.replace('Printed',v)))]){
  const y=await replay(html,x.data,later)
  assert.equal(y.data.failure,'layout')
  assert.equal(y.data.checked,at)
  assert.deepEqual(y.data.items,x.data.items)
  assert.equal(y.block,undefined)
  assert.deepEqual(await jobs(y.source,{},later),[])
 }
})
test('Kansas calendar retains the last local day without assuming a time for a blank cell',async()=>{
 const d=b.replace('January 20','January 01')
 const x=await replay(page(d,c))
 assert.equal(x.data.read,2)
 assert.equal((await jobs(x.source)).length,1)
 const y=await replay(page(d,c),x.data,later)
 assert.equal(y.data.read,1)
 assert.deepEqual(await jobs(y.source,{},later),[])
})
