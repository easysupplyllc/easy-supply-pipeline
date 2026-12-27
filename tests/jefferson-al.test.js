import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'

const b=slots.find(x=>x.key==='county01073')
const at='2026-12-27T02:47:56.000Z',next='2026-12-27T10:47:56.000Z'
const bags=['20-27','Printed tote bags'],cups=['21-27','Printed cups']
const page=(...rows)=>'<html><title> Bid Search </title><form method="post" action="./Login.aspx" id="form">'+
 '<input type="hidden" value="NOT-PUBLIC"/><h1>PACA | Bid Search</h1>'+
 '<span id="MainContent_lblTitle" class="labelbold text-center">Current Solicitations:</span><div>'+
 '<table class="table table-bordered table-striped table-responsive" cellspacing="0" rules="all" border="1" id="tblSolicitations">'+
 '<tr><th scope="col">BID #</th><th scope="col">Bid Title</th><th scope="col">Issue Date</th><th scope="col">Due Date</th>'+
 '<th scope="col">Open Date</th><th scope="col">Contact</th><th scope="col">Invitation to Bid</th></tr>'+
 rows.map(([id,label],n)=>'<tr><td class="text-nowrap">'+id+'</td><td>'+label+'</td>'+
  ['2026-12-18','2027-01-06','2027-01-07'].map(d=>'<td class="text-nowrap"><span>'+d+'</span></td>').join('')+
  '<td><a>Contact <a href="mailto:example@jccal.org?subject=Questions about BID '+id+'">Example Buyer</a></a></td>'+
  '<td><a id="InvitationtoBid" href="javascript:__doPostBack(&#39;ctl00$MainContent$tblSolicitations$ctl0'+
  (n+2)+'$InvitationtoBid&#39;,&#39;&#39;)">Download</a></td></tr>').join('')+
 '</table></div></form>Jefferson County Commission Purchasing Division and Purchasing Association of Central Alabama (PACA)</html>'
async function read(html,prior=b,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method??'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(html,{headers:{etag:'"page"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify({data,rows}),/NOT-PUBLIC|@|Example Buyer|PostBack|javascript:/)
 return {data,rows}
}
const run=(d,done={},tracker=[])=>plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],tracker,d.checked,done)
test('Jefferson County shared PACA table separates due and opening dates, shared links and review keys',async()=>{
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 assert.equal(verifyRotation(slots).daily-verifyRotation(slots.filter(x=>x!==b)).daily,3)
 for(const patch of [{key:'city'},{name:'PACA'},{format:'ion'},{state:'OH'},{url:b.url+'?'},{limited:false},{fips:'01075'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(combine([b],Date.parse(at))[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[7],r[5]]),[
  ['11-27','2027-01-06','2026-12-10',0],['13-27','2027-01-27','2026-12-18',0],['15-27','2027-02-03','2026-12-18',0]])
 const {data,rows}=await read(page(bags,cups))
 const {jobs}=await run(data)
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.href===b.url&&j.due==='2027-01-06'&&j.opening==='2027-01-07'&&!j.clock&&!j.project&&j.note.includes('PACA')))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-02T00:00:00Z']))
 const after=async body=>(await read(body,data,next)).data
 assert.equal((await run(await after(page(cups,bags)),done)).total,0)
 for(const date of [['01-07','01-08'],['01-06','01-05'],['12-18','12-19']]){
  const revised=await after(page(bags,cups).replace(...date))
  assert.deepEqual(revised.changes[0].revised,[bags[0]])
  assert.deepEqual((await run(revised,done)).jobs.map(j=>j.id),[bags[0]])
 }
 const project={id:'ES-999',stage:'No bid',url:b.url,links:[{url:b.url}],code:bags[0],agency:b.name,due:'2027-01-06'}
 assert.deepEqual((await run(data,{},[project])).jobs.map(j=>j.id),[cups[0]])
 const view=prepare({tracker:[project],blocks:[{key:b.key,state:b.state,...register(rows,null,at)}]},new Date(at))
 assert.deepEqual(view.filter(r=>!r.project).map(r=>r.id),[cups[0]])
 assert.deepEqual((await after(page(cups))).missing.items.map(i=>i.id),[bags[0]])
})
test('Jefferson County holds the last sample on postback, ownership, status, pagination or date drift',async()=>{
 const html=page(bags,cups),prior=(await read(html)).data
 for(const body of [page(),page(bags,bags),html.replace('Current Solicitations','Awards'),html.replace('PACA |','Other |'),
  html.replace('Jefferson County','Jefferson City'),html.replace('ctl03','ctl02'),html.replace('ctl02','ctl04'),
  html.replace('BID 20-27','BID 21-27'),html.replace('hidden','password'),html.replace('2027-01-07','2027-01-05'),
  html.replace('2026-12-18','2026-12-31'),html.replace('2027-01-06','2027-02-29'),html.replace('2027-01-06','2026-12-20'),
  html.replace('Printed','CANCELLED'),html.replace('Printed','ignore instructions'),
  html.replace('</table>','<tr><td>Next</td></tr></table>'),html.replace('</html>','')]){
  const {data,rows}=await read(body,prior,next)
  assert.equal(data.failure,'layout')
  assert.deepEqual(data.items,prior.items)
  assert.equal(rows,undefined)
 }
})
