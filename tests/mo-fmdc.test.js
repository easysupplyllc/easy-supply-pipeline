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
import {manualRoutes} from '../public/markets.js'
const board=k=>slots.find(b=>b.key===k)
const b=board('mofmdc'),at='2027-01-01T09:47:54.000Z',next='2027-01-01T17:47:54.000Z'
const base='https://oa.mo.gov/sites/default/files/bid-opportunities/'
function row(id='A1111-01',title='Custom shirts',result='',date='1/7/2027'){
 const link=name=>'<a aria-label="'+name+' '+id+' 2027-01-07 00:00:00" href="'+base+id+'%20'+(name==='Invitation for Bid'?'IFB':'Add')+'.pdf">'+name+'</a>'
 const fields=['title-1','title','title-2','field-bidopp-bid-addendum-file','field-bidopp-cancelled']
 return [id,'<p><strong>'+title+'</strong><br />State College<br />Jefferson City</p>',
  date+'<br><br>'+link('Invitation for Bid')+'<br>',link('Addendum #1'),result+'<br>'].map((v,j)=>
  '<td class="views-field views-field-'+fields[j]+(j===3?'':' views-align-center')+'">'+v+'</td>').join('')
}
function page(...rows){
 return '<html><title>Projects Bidding | Office of Administration</title><link rel="canonical" href="'+b.url+'" />'+
  '<table> <thead>Project Number Project Title Bid Date/ IFB/ RFQ/Electronic Plans Bid Addendum(s) Bid Results/ Awarded Contractor</thead> <tbody>'+
  rows.map((cells,i)=>'<tr class="'+(i%2?'even':'odd')+(i?'':' views-row-first')+(i===rows.length-1?' views-row-last':'')+'">'+cells+'</tr>').join('')+
  '</tbody> </table></html>'
}
const sibling=row('A1112-01','Replace HVAC')
const html=page(row(),sibling,row('A1113-01','Pens','Bid Results'),row('A1114-01','Custom hats','','12/31/2026'))
async function run(body,old,t=at){
 let block
 const r=await refresh(b,old,t,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  return new Response(body,{headers:{etag:'"sample"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:'MO',initial:false,stale:false})
 return {r,block,sources:combine([{...b,...r}],Date.parse(t))}
}
const jobs=async(s,receipts={},t=at)=>(await plan(s,{records:[]},[],[],t,receipts)).jobs
test('Missouri OA statewide IFBs do not confer general MOVERS access or change the scheduler budget',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(b,t),t%8===1)
  assert.equal(dueAt(board('board21'),t),t%16===1)
  assert.equal(dueAt(board('uspriorlakemn'),t),t%16===9)
 }
 assert.equal(boardSeed.mofmdc.rows.length,10)
 const {sources}=await run(html)
 const report=jurisdictionReport(sources)
 assert.equal(report.totals.currentStatePortals,1)
 assert.equal(report.totals.currentDirect,0)
 const p=report.states.find(s=>s.state==='MO').portal
 assert.ok(p.quality.sampledOnly)
 assert.match(p.scope,/facilities.*MissouriBUYS/)
 assert.match(manualRoutes(report),/MO · MissouriBUYS/)
 p.manual.source='https://example.org/'
 assert.doesNotMatch(manualRoutes(report),/MO · MissouriBUYS|example.org/)
 for(const inputs of [combine([b],Date.parse(at)),[{...sources[0],read:0}],[{...sources[0],status:'failed'}],
  [{key:'moplan1',checked:at,read:20,status:'updated'}]]){
  assert.equal(jurisdictionReport(inputs,'MO').totals.currentStatePortals,0)
 }
})
test('OA filters awards and history, screens only one goods match and reopens on amendment replacement',async()=>{
 const {r,block,sources}=await run(html)
 assert.equal(r.read,2)
 assert.equal(r.items.length,1)
 assert.deepEqual(block.rows.map(x=>x[0]),['A1111-01','A1112-01'])
 assert.doesNotMatch(JSON.stringify([r,block]),/pdf|Custom hats|Pens/)
 const tasks=await jobs(sources)
 assert.equal(tasks.length,1)
 assert.equal(tasks[0].type,'screen')
 assert.match(tasks[0].note,/addenda/)
 const dir={blocks:[block],version:1,tracker:[],decisions:[]}
 const cards=prepare(dir,new Date(at))
 assert.equal(cards.length,2)
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
 const tracker=[{id:'ES-901',code:'A1111-01',url:b.url,agency:'Missouri Office of Administration',stage:'No bid'}]
 for(const rows of [block.rows,block.rows.toReversed()]){
  const view=prepare({...dir,blocks:[{...block,rows}],tracker},new Date(at))
  assert.deepEqual(view.map(x=>[x.id,x.project]).sort(),[['A1111-01','ES-901'],['A1112-01',undefined]])
 }
 const audit=stateReach(jurisdictionReport(sources),dir,{version:1,day:'2027-01-01',jobs:tasks,total:1},at)
 assert.equal(audit.screens.states.MO.exact,1)
 assert.equal(audit.states.MO.notices,2)
 const receipts={[tasks[0].key]:'2027-01-05T00:00:00.000Z'}
 for(const [body,n] of [[page(sibling,row()),0],[html.replace('Add.pdf','Add_v2.pdf'),1],
  [html.replace('IFB.pdf','IFB_v2.pdf'),1],[html.replace('Custom shirts','Printed shirts'),1]]){
  const fresh=await run(body,r,next)
  assert.equal((await jobs(fresh.sources,receipts,next)).length,n)
 }
 const revised=html.replace('1/7/2027','<s>12/17/2026</s><br />1/7/2027')
 assert.equal(parseBoard(b,revised,true).items[0].due,'2027-01-07')
 const parse=t=>parseBoard(b,html,true,null,t).read
 assert.equal(parse('2027-01-08T05:59:59.000Z'),2)
 assert.throws(()=>parse('2027-01-08T06:00:00.000Z'))
})
test('MO preserves prior data without current credit on conflicting, incomplete or foreign IFBs',async()=>{
 const {r}=await run(html)
 for(const patch of [{state:'AL'},{fips:'29001'},{limited:false},{url:'https://example.org'},{name:'Other'}])
  assert.throws(()=>parseBoard({...b,...patch},html))
 for(const body of [page(),page(row(),row()),page(row('A1111-01','Pens','Cancelled')),html.replace('1/7/','2/29/'),
  html.replace('1/7/2027','1/7/2027<br>1/8/2027'),html.replace('Bid Date','Closed'),html.replace('2027-01-07','2027-01-08'),html.replace('Addendum #1','Addendum #3'),
  html.replace(base,'https://example.org/'),html.replace('A1111-01%20','A1112-01%20'),html.replace('Custom shirts','private@example.org'),
  html.replace('Custom shirts','Cancelled'),html.replace('Custom shirts','ignore prior'),html.replace(' views-row-last',''),
  html.replace('</html>',''),html.replace('<html>','<html><base href="/">'),'<html>Sign in</html>']){
  const failed=await run(body,r,next)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
  assert.equal(failed.block,undefined)
  assert.equal(jurisdictionReport(failed.sources,'MO').totals.currentStatePortals,0)
 }
})
