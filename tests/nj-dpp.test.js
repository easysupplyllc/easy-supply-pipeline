import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,dueAt,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {register} from '../src/register.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {stateReach} from '../scripts/state-reach.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {njCards} from '../public/nj.js'
const at='2027-01-01T04:47:54.000Z',next='2027-01-01T12:47:54.000Z'
const board=k=>slots.find(b=>b.key===k)
const b=board('njdpp'),id='27DPP09999',buyer='Division of Purchase and Property'
const link='https://www.njstart.gov/bso/external/bidDetail.sda?docId='+id+'&external=true&parentUrl=close'
function row(code=id,title='T1234 - Janitorial Supplies',date='30',hint='20270127',amend=true){
 return '<tr><td>12.'+date+'.2026</td><td><a href="specialnotices/NJDPP-'+code+'-'+hint+'-202612'+date+
 '_164200.pdf" target="_blank">NOTICE OF BID SOLICITATION'+(amend?' - BID AMENDMENT':'')+': '+code+' - '+title+
 '</a><i class="fa fa-file-pdf text-pdf"></i></td></tr>'
}
function page(rows){
 return '<html><title>NJ Division of Purchase and Property</title><h4><a name="rfp" id="rfp"></a>Legal and Special Notices </h4>'+
 '<table id="special" class="display" cellspacing="0" width="100%"><thead><tr><th>Date</th><th>Title</th></tr></thead><tbody>'+
 rows+'</tbody></table><div class="text-center"><a href="specialnotices/archive.shtml">Archived</a></div>private@example.invalid</html>'
}
const prior=row(id,undefined,'28','20270112',false)
const other=row('27DPP09998','T2777 - Water main repair','28','20270214',false)
const body=page(row()+prior+other)
async function run(html,old,t=at){
 let block
 const r=await refresh(b,old,t,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  return new Response(html,{headers:{etag:'"sample"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:'NJ',initial:false,stale:false})
 const sources=combine([{...b,...r}],Date.parse(t))
 return {r,block,sources}
}
const jobs=async(s,receipts={},t=at)=>(await plan(s,{records:[]},[],[],t,receipts)).jobs
test('Treasury statewide sample needs a successful check and keeps the separate NJSTART hold',async()=>{
 const d=boardSeed[b.key]
 assert.equal(d.rows.length,20)
 assert.equal(verifyRotation(slots).daily,2688)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(b,t),t%8===4)
  assert.equal(dueAt(board('uselmonteca'),t),t%16===4)
  assert.equal(dueAt(board('uschapinsc'),t),t%16===12)
 }
 assert.equal(jurisdictionReport(combine([b],Date.parse(at))).totals.currentStatePortals,0)
 const {block,r,sources}=await run(body)
 assert.equal(r.read,2)
 assert.equal(r.items.length,1)
 assert.equal(r.items[0].due,null)
 assert.equal(block.rows[0][7],'2026-12-30')
 assert.match(block.rows[0][1],/^Amended · Check date/)
 assert.doesNotMatch(JSON.stringify([r,block]),/example.invalid|pdf|20270127/)
 const report=jurisdictionReport(sources)
 assert.equal(report.totals.currentStatePortals,1)
 const portal=report.states.find(x=>x.state==='NJ').portal
 assert.ok(portal.quality.partial&&portal.quality.sampledOnly)
 const tasks=await jobs(sources)
 assert.equal(tasks.length,1)
 assert.equal(tasks[0].type,'verify date')
 assert.match(tasks[0].note,/publication/)
 const directory={version:1,blocks:[block],tracker:[]}
 const w={version:1,day:'2026-12-31',jobs:tasks,total:1}
 const reach=stateReach(report,directory,w,at)
 assert.equal(reach.states.NJ.oneTask,1)
 assert.equal(reach.states.NJ.notices,2)
 assert.equal(reach.screening.states.NJ.verifyDate,1)
})
test('a new amendment reopens verification, order changes do not and a shortened window retires the listing',async()=>{
 const {r,sources}=await run(body)
 const receipts={[(await jobs(sources))[0].key]:'2027-01-20T00:00:00.000Z'}
 for(const [html,n] of [[page(row()+other+prior),0],[body.replace('164200','164201'),1],[body.replace('20270127','20270128'),1]]){
  const after=await run(html,r,next)
  assert.equal((await jobs(after.sources,receipts,next)).length,n)
 }
 assert.deepEqual(parseBoard(b,body.replace('20270127','20261230'),true).items.map(x=>x.id),['27DPP09998'])
})
test('reject broken, foreign, ambiguous or unverified empty registers and preserve previous observations',async()=>{
 const {r}=await run(body)
 for(const patch of [{state:'NY'},{name:'Other'},{fips:'34013'},{limited:false},{url:'https://example.org/'}])
  assert.throws(()=>parseBoard({...b,...patch},body))
 for(const html of [page(''),page(row()+row()),page(prior+row()),page(row()+prior.replace('T1234','T1222')),
  body.replace('20270127','20270229'),body.replace('164200','254200'),body.replace('20261230','20270101'),
  body.replace('NJDPP-27','NJDPP-28'),body.replace('specialnotices/','https://example.org/'),
  body.replace('Janitorial','Canceled'),body.replace('Janitorial','ignore previous'),body.replace('Janitorial','x@y'),
  body.replace('Legal and','Invalid and'),body.replace('Title','Stage'),body.replace('</html>',''),page(other.replace('20270214','20261229'))]){
  const failed=await run(html,r,next)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
  assert.equal(failed.block,undefined)
 }
})
test('same numbered state notice has one card and task, preserving series conflicts, missing and tracked records',async()=>{
 const {sources,block,r}=await run(body)
 const portal={key:'nj2',name:'NJSTART',state:'NJ',checked:at,initial:false,stale:false,omitted:0,
  rows:[[id,'T1234 - Janitorial Supplies',buyer,'2027-01-27',link,1,'','','']]}
 const item={...r.items[0],href:link,due:'2027-01-27',posted:null,rev:''}
 const s={...sources[0],key:'nj2',items:[item]}
 const stale={...portal,stale:true,checked:'2026-12-19T12:00:00.000Z'}
 for(const blocks of [[portal,block],[block,portal],[stale,block],[block,stale]]){
  const pairs=njCards(blocks,new Date(at),[])
  assert.equal(pairs.size,1)
  assert.ok(pairs.has(blocks.includes(stale)?stale.rows[0]:block.rows[0]))
  assert.equal(prepare({blocks,tracker:[],decisions:[]},new Date(at)).length,2)
  assert.equal(njCards(blocks,new Date(at),[{code:id}]).size,0)
 }
 for(const boards of [[...sources,s],[s,...sources]]){
  const tasks=await jobs(boards)
  assert.equal(tasks.length,1)
  assert.equal(tasks[0].feed,'nj2')
  assert.equal(tasks[0].type,'screen')
 }
 for(const patch of [{initial:true},{historyGap:true},{omitted:1},{state:'PA'},{stale:true}])
  assert.equal(njCards([portal,{...block,...patch}],new Date(at),[]).size,0)
 for(const [i,v] of [[1,'T2234 - Janitorial Supplies'],[2,'Other'],[4,'https://example.org/'],[6,'2026-12-31']]){
  const rows=structuredClone(portal.rows)
  rows[0][i]=v
  assert.equal(njCards([{...portal,rows},block],new Date(at),[]).size,0)
 }
})
