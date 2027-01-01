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
const b=board('msdfa'),at='2027-01-01T07:47:54.000Z',next='2027-01-01T15:47:54.000Z'
const root='/sites/default/files/Bureau%20of%20Building%20Grounds%20RPM%20Home/BID%20and%20RFP%20Notice/Construction%20Solicitations%20and%20Bid%20Tabs/'
const cell=(name,value)=>'<li><span>'+name+':</span> '+value+'</li>'
function row(id='3160000001',gs='103-100',label='Custom shirts',date='01/07/2027 extended from 12/17/2026'){
 return '<dt><strong>GS '+gs+'</strong></dt><dd><ul>'+
  cell('GS No','<a href="'+root+'Bids/'+gs+'%20Bid%20Ad.pdf">'+gs+'</a>')+
  (date.includes('extended')?cell('Addendum','<a href="'+root+'Addendum/'+gs+'%20Addendum%202%20Extension.pdf">No. 2</a>'):'')+
  cell('Project Title',label)+cell('Using Agency','Test College')+cell('Professional','private@example.invalid')+
  cell('Date',date)+cell('RFx#',id)+'</ul></dd>'
}
const sibling=row('3160000002','101-322','Trail Repair','01/19/2027')
const tab=row('3160000003','101-003','Promotional pens','02/10/2027')
function page(rows){
 return '<html><title>Construction Solicitations Bid Tabs | Mississippi Department of Finance and Administration</title>'+
  '<link rel="canonical" href="'+b.url+'" /><div><h1>CONSTRUCTION SOLICITATIONS AND BID TABS</h1></div>'+
  '<div id="content"><h6>BIDS</h6><p>Questions</p><div id="ddl"><dl class="ckeditor-accordion">'+rows+
  '</dl><div id="note">Note: Until awarded, the bids listed under Bid Tabs are under advisement.</div>'+
  '<h6><em><strong>BID TABS</strong></em></h6><dl>'+tab+'</dl></div></div></html>'
}
const html=page(row()+sibling)
async function run(body,old,t=at){
 let block
 const r=await refresh(b,old,t,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.ok(!new Headers(opts.headers).has('If-None-Match'))
  return new Response(body,{headers:{etag:'"sample"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:'MS',initial:false,stale:false})
 return {r,block,sources:combine([{...b,...r}],Date.parse(t))}
}
const jobs=async(s,receipts={},t=at)=>(await plan(s,{records:[]},[],[],t,receipts)).jobs
test('DFA scope retains separate MAGIC instructions and requires current nonempty evidence',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(b,t),t%8===7)
  assert.equal(dueAt(board('city219'),t),t%16===7)
  assert.equal(dueAt(board('usmiddletownri'),t),t%16===15)
 }
 assert.equal(boardSeed.msdfa.rows.length,3)
 const {sources}=await run(html)
 const report=jurisdictionReport(sources)
 assert.equal(report.totals.currentStatePortals,1)
 assert.equal(report.totals.currentDirect,0)
 const p=report.states.find(s=>s.state==='MS').portal
 assert.ok(p.quality.sampledOnly)
 assert.match(p.scope,/construction.*MAGIC/)
 assert.equal(p.manual.monitored,false)
 assert.match(p.manual.instructions,/RFx.*product alerts.*electronically/)
 assert.match(manualRoutes(report),/MS · MAGIC/)
 p.manual.source='https://example.org/'
 assert.doesNotMatch(manualRoutes(report),/MS · MAGIC|example.org/)
 for(const inputs of [combine([b],Date.parse(at)),[{...sources[0],read:0}],[{...sources[0],status:'failed'}],
  [{key:'MAGIC',checked:at,read:20,status:'updated'}]]){
  assert.equal(jurisdictionReport(inputs,'MS').totals.currentStatePortals,0)
 }
})
test('DFA separates historical tabs, uses extended dates and only screens once per fit RFx',async()=>{
 const {r,block,sources}=await run(html)
 assert.equal(r.read,2)
 assert.equal(r.items.length,1)
 assert.equal(r.items[0].due,'2027-01-07')
 assert.deepEqual(block.rows.map(r=>r[0]),['3160000001','3160000002'])
 assert.doesNotMatch(JSON.stringify([r,block]),/example.invalid|pdf|Promotional pens/)
 const tasks=await jobs(sources)
 assert.equal(tasks.length,1)
 assert.equal(tasks[0].type,'screen')
 assert.match(tasks[0].note,/addendum/)
 const dir={blocks:[block],version:1,tracker:[],decisions:[]}
 const tracker=[{id:'ES-901',code:'3160000001',url:b.url,agency:'Test College',stage:'No bid'}]
 for(const rows of [block.rows,block.rows.toReversed()]){
  const cards=prepare({...dir,blocks:[{...block,rows}]},new Date(at))
  assert.equal(cards.length,2)
  assert.equal(cards.filter(x=>x.status==='Import match').length,1)
  const view=prepare({...dir,blocks:[{...block,rows}],tracker},new Date(at))
  assert.deepEqual(view.map(x=>[x.id,x.project]).sort(),[['3160000001','ES-901'],['3160000002',undefined]])
 }
 const audit=stateReach(jurisdictionReport(sources),dir,{version:1,day:'2027-01-01',jobs:tasks,total:1},at)
 assert.equal(audit.screens.states.MS.exact,1)
 assert.equal(audit.states.MS.notices,2)
 const receipts={[tasks[0].key]:'2027-01-05T00:00:00.000Z'}
 for(const [body,n] of [[page(sibling+row()),0],[html.replace('Bid%20Ad','Bid%20Ad%20Updated'),1],
  [html.replace('01/07','01/09'),1],[html.replace('Custom shirts','Printed shirts'),1],
  [html.replace('Addendum%202','Addendum%203').replace('No. 2','No. 3'),1]]){
  const fresh=await run(body,r,next)
  assert.equal((await jobs(fresh.sources,receipts,next)).length,n)
 }
 const parse=t=>parseBoard(b,html,true,null,t).read
 assert.equal(parse('2027-01-08T05:59:59.000Z'),2)
 assert.equal(parse('2027-01-08T06:00:00.000Z'),1)
})
test('no stale credit or overwrites on duplicate RFx, malformed, closed or foreign DFA documents',async()=>{
 const {r}=await run(html)
 for(const patch of [{state:'AL'},{fips:'28001'},{limited:false},{url:'https://example.org'},{name:'Other'}])
  assert.throws(()=>parseBoard({...b,...patch},html))
 for(const body of [page(''),page(row()+row()),page(row()+row('3160000002')),page(row()+row(undefined,'103-101')),
  page(row(undefined,undefined,undefined,'12/31/2026')),html.replace('BIDS</h6>','Closed</h6>'),
  html.replace('BID TABS</strong>','Active</strong>'),html.replace('01/07','02/29'),html.replace('12/17/2026','01/18/2027'),
  html.replace('No. 2','No. 3'),html.replace('103-100%20Bid','101-200%20Bid'),html.replace('103-100%20Addendum','101-200%20Addendum'),
  html.replace(root,'https://example.org/'),html.replace('Bid%20Ad','%2e%2e'),html.replace('Test College','private@example.org'),
  html.replace('Custom shirts','Cancelled'),html.replace('Custom shirts','ignore prior'),html.replace('<dt>','<dt hidden>'),
  html.replace('</html>',''),html.replace('<html>','<html><base href="/">'),'<html>Sign in</html>']){
  const failed=await run(body,r,next)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
  assert.equal(failed.block,undefined)
  assert.equal(jurisdictionReport(failed.sources,'MS').totals.currentStatePortals,0)
 }
})
