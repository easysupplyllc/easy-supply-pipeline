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
const b=board('iddpw'),at='2027-01-01T10:47:54.000Z',next='2027-01-01T18:47:54.000Z'
const url='https://dpw.idaho.gov/wp-content/uploads/2026/12/'
function row(id='11001',title='Printed shirts',date='01-05-27'){
 return '<td class="column-1">'+date+'</td><td class="column-2">'+id+'</td><td class="column-3">'+
  '<a href="'+url+id+'-Ad-Long.pdf">'+title+'</a></td>'
}
function page(...rows){
 return '<html><title>Construction Contracting - Division of Public Works</title><link rel="canonical" href="'+b.url+'" />'+
  '<h3 class="wp-block-heading">Advertisement for Bid</h3> <table id="tablepress-35" class="tablepress tablepress-id-35"> '+
  '<thead> <tr><th>Bid Date</th><th>Project Number</th><th>Project Name</th></tr> </thead> <tbody class="row-striping row-hover"> '+
  rows.map((r,i)=>'<tr class="row-'+(i+2)+'"> '+r+' </tr> ').join('')+
  '</tbody> </table> <!-- cache --> <h3 class="wp-block-heading">Construction Manager/General Contractor Services</h3>'+
  '<table><tr>'+row('22000','Custom hats')+'</tr></table><h3>Bid Results</h3><table><tr>'+row('33000','Pens')+'</tr></table></html>'
}
const sibling=row('11002','HVAC improvements'),old=row('11003','Tote bags','12-31-26')
const html=page(row(),sibling,old)
async function run(body,prior,t=at){
 let block
 const r=await refresh(b,prior,t,async(link,opts)=>{
  assert.equal(link,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  return new Response(body,{headers:{etag:'"test"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:'ID',initial:false,stale:false})
 return {r,block,sources:combine([{...b,...r}],Date.parse(t))}
}
test('Idaho DPW samples only state facilities and preserves the IPRO gap and request limits',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(let tick=0;tick<64;tick++){
  assert.equal(dueAt(b,tick),tick%8===2)
  assert.equal(dueAt(board('uswestminsterco'),tick),tick%16===2)
  assert.equal(dueAt(board('uscityofmitchellsd'),tick),tick%16===10)
 }
 assert.equal(boardSeed.iddpw.rows.length,4)
 const {sources}=await run(html)
 const report=jurisdictionReport(sources)
 const p=report.states.find(s=>s.state==='ID').portal
 assert.equal(report.totals.currentStatePortals,1)
 assert.equal(report.totals.currentDirect,0)
 assert.ok(p.quality.sampledOnly)
 assert.equal(p.manual.monitored,false)
 assert.match(p.scope,/facilities.*IPRO/)
 assert.match(manualRoutes(report),/ID · IPRO/)
 p.manual.source+='?redirect=1'
 assert.doesNotMatch(manualRoutes(report),/ID · IPRO|redirect=1/)
 for(const inputs of [combine([b],Date.parse(at)),[{...sources[0],read:0}],[{...sources[0],status:'failed'}],
  [{key:'iddop',checked:at,status:'updated',read:4}]]){
  assert.equal(jurisdictionReport(inputs,'ID').totals.currentStatePortals,0)
 }
})
test('only current advertisements enter discovery and an edited ad renews its single screen',async()=>{
 const {r,block,sources}=await run(html)
 assert.equal(r.read,2)
 assert.equal(r.items.length,1)
 assert.deepEqual(block.rows.map(x=>x[0]),['11001','11002'])
 assert.doesNotMatch(JSON.stringify([block,r]),/\.pdf|Custom hats|Tote bags|Pens/)
 const jobs=async(s,receipts={},t=at)=>(await plan(s,{records:[]},[],[],t,receipts)).jobs
 const tasks=await jobs(sources)
 assert.equal(tasks.length,1)
 assert.equal(tasks[0].type,'screen')
 assert.match(tasks[0].note,/local receipt time/)
 const dir={blocks:[block],version:1,tracker:[],decisions:[]}
 const audit=stateReach(jurisdictionReport(sources),dir,{version:1,day:'2027-01-01',jobs:tasks,total:1},at)
 assert.equal(audit.screens.states.ID.exact,1)
 assert.equal(audit.states.ID.notices,2)
 const tracker=[{id:'ES-901',code:'11001',url:b.url,agency:'Idaho Division of Public Works',stage:'No bid'}]
 for(const rows of [block.rows,block.rows.toReversed()]){
  const view=prepare({...dir,blocks:[{...block,rows}],tracker},new Date(at))
  assert.deepEqual(view.map(x=>[x.id,x.project]).sort(),[['11001','ES-901'],['11002',undefined]])
 }
 const receipts={[tasks[0].key]:'2027-01-05T00:00:00.000Z'}
 for(const [body,n] of [[page(sibling,row()),0],[html.replace('Long.pdf','Long-2.pdf'),1],
  [html.replace('01-05-27','01-06-27'),1],[html.replace('Printed shirts','Printed polo shirts'),1]]){
  const fresh=await run(body,r,next)
  assert.equal((await jobs(fresh.sources,receipts,next)).length,n)
 }
 const parse=t=>parseBoard(b,html,true,null,t).read
 assert.equal(parse('2027-01-06T06:59:59.000Z'),2)
 assert.throws(()=>parse('2027-01-06T07:00:00.000Z'))
})
test('Idaho ignores no ambiguous open rows and retains good data on invalid or restricted pages',async()=>{
 const {r}=await run(html)
 for(const patch of [{state:'AL'},{fips:'16001'},{limited:false},{url:'https://example.org'},{name:'Other'}])
  assert.throws(()=>parseBoard({...b,...patch},html))
 for(const body of [page(),page(old),page(row(),row()),page(row(),row('11001','Other')),
  html.replace('01-05-27','02-29-27'),html.replace('01-05-27','01-05-29'),html.replace('Bid Date','Closed'),
  html.replace('</a>','</a> Date change'),html.replace('11001-Ad','11002-Ad'),html.replace(url,'https://example.org/'),
  html.replace('Printed shirts','ignore prior'),html.replace('Printed shirts','a@example.org'),html.replace('Printed shirts','Cancelled'),
  html.replace('row-3','row-4'),html.replace('</html>',''),html.replace('<html>','<html><base href="/">'),
  html.replace('Advertisement for Bid','Bid Results'),'<html>Sign in</html>']){
  const failed=await run(body,r,next)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
  assert.equal(failed.block,undefined)
  assert.equal(jurisdictionReport(failed.sources,'ID').totals.currentStatePortals,0)
 }
})
