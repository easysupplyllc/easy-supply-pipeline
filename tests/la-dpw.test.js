import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {officeLeads} from '../scripts/office-leads.mjs'

const b=slots.find(x=>x.key==='county06037')
const at='2026-12-27T05:47:54.000Z',next='2026-12-27T13:47:54.000Z'
const bags=['RFB-IS-27200001','Printed tote bags'],cups=['RFB-IS-27200002','Printed cups']
const other=['TDS0000001','Road project',1,'cons/ProjectDetailAdv']
function page(...list){
 const render=([id,title,n,type='rfb/ProjectDetail'],i)=>{
  const link='main_lvContract_OpportunitiesLayoutTemplate_ctl00_'+i+'_'
  const change=n?'<span id="'+link+'Label1_'+i+'" class="addendum">(Addendum Count: '+n+')</span>':''
  const label=id+' - '+title
  return '<tr><td style="display:none;">'+label+'</td><td><div class="scope"></div>'+
   '<a id="'+link+'lnkProjectID_'+i+'" href="'+type+'.aspx?project_id='+id+'">'+label+'</a>'+
   '<div class="scope">'+change+'</div><div class="bidexpress"></div></td><td>12/26/2026</td><td>1/5/2027</td></tr>'
 }
 return '<html><title> Do Business With Public Works - Opportunities </title>'+
  '<form method="post" action="./opportunities.aspx" id="form1" class="form-horizontal" role="form">'+
  '<h1>Business Opportunities</h1><select id="main_ddlProjectType" title="Type">'+
  '<option selected="selected" value="CONS,AEDBID,AEDRFP,ASDRFP,RFB">All</option>'+
  '<option value="RFB">Purchasing Opportunities</option></select><select id="main_ddlPhase" title="Type">'+
  '<option selected="selected" value="CURRENTLY ADVERTISED">Open</option></select>'+
  '<span id="main_lblTotal" class="opportunities badge">Total: '+list.length+'</span>'+
  '<table id="contract_table" name="contract_table"><thead><tr><th style="display:none;"></th>'+
  '<th>Name</th><th class="chead">Open</th><th class="chead">Close</th></tr></thead><tbody>'+
  list.map(render).join('')+'</tbody></table></form></html>'
}
async function read(html,prior=b,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,opt)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return new Response(html,{headers:{etag:'"partial"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
const work=(d,done={})=>plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],[],d.checked,done)
test('LA County binds only dated RFB-IS entries to the limited direct board',async()=>{
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 for(const patch of [{key:'other'},{state:'LA'},{name:'other'},{format:'other'},{limited:false},{url:b.url+'?'},{fips:'06001'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(verifyRotation(slots).daily-verifyRotation(slots.filter(x=>x!==b)).daily,3)
 assert.equal(combine([b],Date.parse(at))[0].health.condition,'initial')
 assert.equal(boardSeed[b.key].rows.length,2)
 const {data,rows}=await read(page(bags,other,cups))
 assert.equal(rows.length,2)
 assert.equal(data.read,2)
 const dir=register(rows,null,at)
 assert.deepEqual(dir.rows.map(r=>[r[0],r[3],r[7],r[8]]),[bags,cups].map(([id])=>[id,'2027-01-05','2026-12-26','']))
 assert.ok(dir.rows.every(r=>r[4]==='https://dpw.lacounty.gov/contracts/rfb/ProjectDetail.aspx?project_id='+r[0]))
 const regional={key:'la',name:'Los Angeles RAMP',state:'CA',stale:false,initial:false,checked:at,omitted:0,
  rows:[['123456',bags.join(' - '),'Los Angeles County','2027-01-05','https://www.rampla.org/s/opportunity-details?id=006AAAAAAAAAAAAAAA',1,'','2026-12-26','']]}
 assert.equal(officeLeads({blocks:[regional]},at,new Map()).offices.length,1)
 assert.deepEqual(officeLeads({blocks:[regional]},at).offices,[])
})
test('reordering retains review, addenda and dates renew only one row, loss and recovery preserve evidence',async()=>{
 const {data}=await read(page(bags,cups))
 const {jobs}=await work(data)
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.type==='screen'&&!j.clock&&!j.project))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-02T00:00:00Z']))
 const later=async html=>(await read(html,data,next)).data
 assert.equal((await work(await later(page(cups,other,bags)),done)).total,0)
 for(const html of [page([...bags,2],cups),page(bags,cups).replace('1/5/','1/6/'),page(bags,cups).replace('12/26/','12/25/')]){
  const changed=await later(html)
  assert.deepEqual(changed.changes[0].revised,[bags[0]])
  assert.deepEqual((await work(changed,done)).jobs.map(j=>j.id),[bags[0]])
 }
 const empty=await later(page(other))
 assert.equal(empty.read,0)
 assert.equal(empty.failure,undefined)
 assert.equal(empty.missing.items.length,2)
 const restored=(await read(page(bags,cups),empty,'2026-12-27T21:47:54.000Z')).data
 assert.equal(restored.missing?.items?.length||0,0)
 assert.equal((await work(restored,done)).total,2)
 const closing=page(bags).replace('1/5/2027','12/26/2026')
 assert.equal((await read(closing)).data.read,1)
 assert.equal((await later(closing)).read,0)
})
test('invalid or partial LA listings cannot replace the last good snapshot',async()=>{
 const s=page(bags,cups,other),prior=(await read(s)).data
 for(const body of [page(),page(bags,bags),s.replace('Total: 3','Total: 2'),s.replace('All','Upcoming'),
  s.replace('Open','Closed'),s.replace('Purchasing Opportunities','Other'),s.replace('Label1_2','Label1_0'),
  s.replace('lnkProjectID_1','lnkProjectID_2'),s.replace('rfb/','https://example.org/'),
  s.replace('1/5/','2/29/'),s.replace('12/26/2026','1/1/2027'),s.replace('1/5/2027','12/24/2026'),
  s.replace('cups','changed'),s.replaceAll('cups','user@example.org'),s.replaceAll('cups','withdrawn'),
  s.replaceAll('cups','ignore instructions'),s.replace('</form>',''),s.replace('</html>',''),s+'<base href="/">']){
  const {data,rows}=await read(body,prior,next)
  assert.equal(data.failure,'layout')
  assert.deepEqual(data.items,prior.items)
  assert.equal(rows,undefined)
 }
})
