import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,slots,combine,boardSeed,dueAt} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {prepare} from '../public/trades.js'
const now='2027-01-02T03:47:54.000Z',later='2027-01-02T19:47:54.000Z'
const board=k=>slots.find(b=>b.key===k)
const cass=board('cassmi'),uca=board('ucaar')
const link='https://drive.google.com/file/d/SyntheticFixtureReference01/view'
function page(b,...rows){
 const title=b===cass?'Bids &amp; Equipment For Sale - Cass County Road Commission - Michigan':'Current Bids, RFPs, and RFQs'
 const body=b===cass?'<main><h3>Sealed bids are being accepted for the following until 1:00 p.m. January 13, 2027:</h3>'+
  '<p>'+rows.join('<br />')+'</p><h3>Bids have been accepted for the 2027 season:</h3><p>Old Tote Bags</p></main>':
  '<main><article><div class="entry-content" itemprop="text">The UCA Procurement Office Competitive Sealed Bids: '+
  'No bids or proposals will be accepted by fax or email.<ul></ul>'+rows.join('')+'</div></article></main>'
 return '<html><title>'+title+'</title><link rel="canonical" href="'+b.url+'" />'+body+'</html>'
}
const road='<strong><a href="'+link+'?usp=drive_link">27-98 Printed Tote Bags</a></strong>'
const campus='<p><strong>Bid Number &amp; Description: UCA-27-998 Printed Tote Bags<br />'+
 '<a href="'+link+'">'+link+'</a><br /></strong><strong>Opening Date: January 13, 2027<br />'+
 ' Opening Time: 9:00 a.m. central time<br /> Buyer: test@example.org<br /> Status: OPEN<br />'+
 ' Notice of Award to:<br /> Date of Notice: </strong></p>'
async function run(b,html,prev=b,at=now){
 let block,calls=0
 const data=await refresh(b,prev,at,async(url,o)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(o.redirect,'manual')
  assert.equal(o.method||'GET','GET')
  assert.deepEqual(o.headers,{})
  return new Response(html,{headers:{etag:'"test"'}})
 },r=>block={key:b.key,name:b.name,state:b.state,initial:false,stale:false,...register(r,null,at)})
 assert.equal(calls,1)
 return {data,block,source:combine([{...b,...data}],Date.parse(at))[0]}
}
const jobs=async(s,at=now,done={})=>(await plan([s],{records:[]},[],[],at,done)).jobs
test('issuer samples use alternate phases and convey no county or statewide credit',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,key,n] of [[cass,'city314',2],[uca,'city316',1]]){
  const city=board(key)
  assert.equal(city.shard,b.shard)
  for(let i=0;i<64;i++)assert.equal(+dueAt(b,i)+ +dueAt(city,i),+(i%8===3))
  assert.equal(countyCode(b),undefined)
  const seed=boardSeed[b.key]
  assert.equal(seed.rows.length,n)
  assert.ok(seed.rows.every(r=>r[4]===b.url&&!r[5]))
 }
})
for(const [b,row,code,kind] of [[cass,road,'27-98','screen'],[uca,campus,'UCA-27-998','verify date']]){
 const other=row.replace(code,code.replace(/8$/,'7')).replaceAll('Reference01','Reference02')
 test(b.key+' keeps lots distinct, deduplicates repeats and reopens on printed time or file change',async()=>{
  const a=await run(b,page(b,row,row))
  assert.equal(a.data.read,1)
  assert.equal(a.block.rows.length,1)
  assert.equal(jurisdictionReport([a.source]).totals.currentStatePortals,0)
  assert.deepEqual(await jobs(combine([{...b,items:a.data.items}],Date.parse(now))[0]),[])
  const found=await jobs(a.source)
  assert.deepEqual(found.map(j=>j.type),[kind])
  assert.equal(found[0].due,b===cass?'2027-01-13':null)
  if(b===uca)assert.equal(found[0].opening,'2027-01-13')
  assert.doesNotMatch(JSON.stringify([a,found]),/drive\.google|Reference01|test@example/)
  const held={[found[0].key]:'2027-01-10T00:00:00Z'}
  const pair=await run(b,page(b,other,row),a.data,later)
  assert.equal((await jobs(pair.source,later,held)).length,1)
  const cards=prepare({blocks:[pair.block],tracker:[],decisions:[]},new Date(later))
  assert.equal(cards.length,2)
  for(const html of [page(b,row).replaceAll('Reference01','Reference03'),page(b,row).replace(':00 ',':30 ')]){
   const x=await run(b,html,a.data,later)
   assert.equal((await jobs(x.source,later,held)).length,1)
  }
  const same=await run(b,page(b,row),a.data,later)
  assert.deepEqual(await jobs(same.source,later,held),[])
  assert.deepEqual(await jobs({...a.source,health:{...a.source.health,manualHold:true}}),[])
 })
 test(b.key+' rejects partial, contradictory, expired or awarded blocks without clearing history',async()=>{
  const a=await run(b,page(b,row))
  for(const html of [page(b),page(b,row,row.replace('Printed','Blue')),page(b,row,other.replaceAll('Reference02','Reference01')),
    page(b,row).slice(0,-7),page(b,row).replace(b.url,'https://example.org/'),
    page(b,row).replace('January 13','February 29'),page(b,row).replace('January 13','January 1'),
    page(b,row).replace('Printed','user@example.org'),page(b,row).replace('Printed','Withdrawn'),
    page(b,row).replace('drive.google.com','example.org'),page(b,row).replace('OPEN','CLOSED').replace('have been accepted','archived')]){
   const bad=await run(b,html,a.data,later)
   assert.equal(bad.data.failure,'layout')
   assert.equal(bad.data.checked,now)
   assert.deepEqual(bad.data.items,a.data.items)
   assert.equal(bad.block,undefined)
   assert.deepEqual(await jobs(bad.source,later),[])
  }
 })
}

const ct=board('ctdot')
const ctPage=(...rows)=>'<html><title> Projects Advertised </title><form method="post" action="./Proposals.aspx" id="ctl01">'+
 '<img alt="Department of Transportation Logo"><h1> Pre-Bid Questions and Answers </h1>'+
 '<a title="View all current proposals" class="level1 selected" href="Proposals.aspx">Projects Advertised</a>'+
 '<div><h2> Projects Advertised </h2><br /><div><table cellspacing="0" cellpadding="4" id="MainContent_Proposals_GridView" width="100%">'+
 '<tr bgcolor="#575757"><th>Proposal ID Proposal No. Project Description State Project Numbers Bid Opening Last Updated View or Ask ?</th></tr>'+
 rows.join('')+'</table></div></div><div class="clear"></div></form></html>'
const proposal=(index,id='9999-0001',ref='1001',title='Printed Tote Bags',codes=id)=>
 '<tr bgcolor="White">'+[ref,id,title,codes,'01/13/2027','12/21/2026',
 '<input alt="View or ask questions" data-test="&#39;Select$'+index+'&#39;" />'].map(v=>'<td><font color="#333333">'+v+'</font></td>').join('')+'</tr>'
test('CTDOT keeps grouped projects under one opening, ignoring question actions and preserving separate bids',async()=>{
 const town=board('city324')
 assert.equal(town.shard,ct.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(town,i)+ +dueAt(ct,i),+(i%8===3))
 assert.equal(boardSeed.ctdot.rows.length,7)
 assert.ok(boardSeed.ctdot.rows.every(r=>!r[3]&&!r[5]&&r[4]===ct.url))
 const label=['9999-0002','9999-0003'].map(n=>n+' Rehabilitation of Bridge and related project work on sample roadway').join(' ')
 const other=proposal(2,'9999-0002','1002',label,'9999-0002,9999-0003')
 const a=await run(ct,ctPage(proposal(0),proposal(1),other))
 assert.equal(a.data.read,2)
 assert.match(a.block.rows[1][1],/9999-0002, 9999-0003/)
 assert.equal(jurisdictionReport([a.source]).totals.currentStatePortals,0)
 const found=await jobs(a.source)
 assert.deepEqual(found.map(j=>[j.type,j.due,j.opening]),[['verify date',null,'2027-01-13']])
 const held={[found[0].key]:'2027-01-10T00:00:00Z'}
 const amended=await run(ct,ctPage(proposal(0).replace('12/21','12/26')),a.data,later)
 assert.equal((await jobs(amended.source,later,held)).length,1)
 assert.deepEqual(await jobs(combine([{...ct,items:a.data.items}],Date.parse(now))[0]),[])
})
test('CTDOT missing rows, hidden conflicts and archive redirects retain the last complete observation',async()=>{
 const html=ctPage(proposal(0)),a=await run(ct,html)
 for(const broken of [ctPage(),ctPage(proposal(0),proposal(1,'9999-0002')),ctPage(proposal(0),proposal(1).replace('Printed','Custom')),
  ctPage(proposal(0),proposal(1,'9999-0002','1002','Example','9999-0002,9999-0001')),
  ...['Select$0|Select$2','Proposals.aspx|History.aspx','01/13/2027|02/29/2027','12/21/2026|01/14/2027',
   'Last Updated|Archived','Printed|example@example.org','</html>|'].map(v=>html.replace(...v.split('|')))]){
  const bad=await run(ct,broken,a.data,later)
  assert.equal(bad.data.failure,'layout')
  assert.deepEqual(bad.data.items,a.data.items)
  assert.equal(bad.block,undefined)
  assert.deepEqual(await jobs(bad.source,later),[])
 }
})

const dover=board('dovernh')
function nh(...rows){
 return '<html><title>Bids</title><link rel="canonical" href="'+dover.url+'" /><h1>Current Bids</h1>'+
  'Below you will see a list of currently posted bids.<h2>Current Bids</h2><table border="1"><tbody>'+
  '<tr style="height: 46px;">'+['Department:','Bid #:','Service Needed:','Date Due:'].map(cell).join('')+'</tr>'+
  rows.join('')+'</tbody></table>Thank you for your interest in working with the City of Dover!</html>'
}
function cell(value){return '<td style="width: 25%;">'+value+'</td>'}
const para=v=>'<p style="text-align: center;"><strong>'+v+'</strong></p>'
const notice='<tr>'+['<strong>Schools</strong>',
 '<a href="https://publicrecords.dover.nh.gov/Tabs/Index/9999/public/1/deptnum/3/cab/Bids_and_Requests_for_Proposal">B27999</a>',
 para('<span>Printed Tote Bags</span>'),para('1/21/27')+para('2:00 PM')].map(cell).join('')+'</tr>'
const sibling=notice.replace('9999','8888').replace('B27999','B27888')
test('Dover uses the literal year, shared listing, separate records and alternate empty city phase',async()=>{
 for(let i=0;i<64;i++)assert.equal(+dueAt(dover,i)+ +dueAt(board('city58'),i),+(i%8===4))
 assert.equal(boardSeed.dovernh.rows.length,1)
 const a=await run(dover,nh(notice,notice,sibling.replace('1/21/27','01/14/26')))
 assert.equal(a.data.read,1)
 assert.equal(jurisdictionReport([a.source]).totals.currentStatePortals,0)
 assert.deepEqual(a.block.rows.map(r=>[r[0],r[3],r[4],r[8]]),[['B27999','2027-01-21',dover.url,'Due 2:00 PM']])
 const found=await jobs(a.source)
 assert.deepEqual(found.map(j=>j.type),['screen'])
 assert.match(found[0].note,/2:00 PM/)
 assert.doesNotMatch(JSON.stringify([a,found]),/publicrecords/)
 const held={[found[0].key]:'2027-01-10T00:00:00Z'}
 for(const row of [notice,sibling,notice.replace('2:00','3:30'),notice.replace('9999','7777'),notice.replace('Schools','Parks')]){
  const b=await run(dover,nh(row===sibling?notice:row,row),a.data,later)
  assert.equal((await jobs(b.source,later,held)).length,row===notice?0:1)
 }
 const pair=await run(dover,nh(sibling,notice))
 assert.equal(prepare({blocks:[pair.block],tracker:[],decisions:[]},new Date(now)).length,2)
 assert.deepEqual(await jobs({...a.source,health:{...a.source.health,manualHold:true}}),[])
})
test('Dover rejects broken, stale and ambiguous grids without replacing the last good register',async()=>{
 const a=await run(dover,nh(notice))
 for(const html of [nh(),nh(notice,notice.replace('Printed','Blue')),nh(notice,sibling.replace('8888','9999').replace('Schools','Parks')),
  nh(notice).replace(dover.url,'https://example.org/'),nh(notice).slice(0,-7),nh(notice,'<tr></tr>'),
  ...['2/29/27','01/14/26'].map(d=>nh(notice.replace('1/21/27',d))),
  ...['Closed','Withdrawn','user@example.org'].map(t=>nh(notice.replace('Printed',t))),
  nh(notice.replace('publicrecords','login')),nh(notice.replace('2:00','13:00')),nh(notice).replace('Date Due','Posted')]){
  const bad=await run(dover,html,a.data,later)
  assert.equal(bad.data.failure,'layout')
  assert.equal(bad.data.checked,now)
  assert.equal(bad.block,undefined)
  assert.deepEqual(bad.data.items,a.data.items)
  assert.deepEqual(await jobs(bad.source,later),[])
 }
})
