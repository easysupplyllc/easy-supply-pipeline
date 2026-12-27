import test from 'node:test'
import assert from 'node:assert/strict'
import {compareOpening} from '../scripts/la-opening.mjs'

const code='RFB-IS-12345678',at='2026-12-27T03:00:00.000Z'
const subject='Fixture & Sample'
const url='https://dpw.lacounty.gov/Contracts/rfb/ProjectDetail.aspx?project_id='+code
const row=['123456',code+' - '+subject,'Los Angeles County','2027-01-05',
 'https://www.rampla.org/s/opportunity-details?id=006AAAAAAAAAAAAAAA',0,'','2026-12-19','']
const block={key:'la',name:'Los Angeles RAMP',state:'CA',checked:at,rows:[row],stale:false,initial:false,omitted:0}
const fields={'Bid Number':code,'Bid Title':'Fixture &amp; Sample','Bid Type':'Commodity / Service',
 'Bid Description':'Fixture &amp; Sample',Department:'Internal Services Department','Commodity Code':'',
 'Commodity Description':'Sample','Bid Open Date':'12/18/2026','Bid Closing Date':'1/5/2027 12:00:00 PM'}
const html=`<html><title> Do Business With Public Works - Project Details </title>
<form method="post" action="./ProjectDetail.aspx?project_id=${code}" id="form1" class="form-horizontal" role="form">
<div id="main_pnlDetails" class="ContentDetailContainer">
<h2 role="heading" aria-level="1"><span>Purchasing Opportunity Summary</span></h2>
${Object.entries(fields).map(([k,v])=>`<div class="row"> <label class="col-sm-2">${k}: </label>
<div class="col-sm-10"><span>${v}</span></div> </div>`).join('\n')}
<div class="row"> <label class="col-sm-2">Contact Person: </label>
<label>Name: </label><label>Phone: </label><label>Email: </label>Private</div></div></form></html>`
const run=(capture={},change={})=>compareOpening({blocks:[{...block,...change}]},at,{url,checked:at,html,...capture})
const edit=(index,value)=>row.map((v,i)=>index===i?value:v)

test('compare county and regional days without elevating a regional posting into issuer proof',()=>{
 const expected={reviewRequired:true,issuerVerified:false,ref:'la/123456/'+code,
  countyOpened:'2026-12-18',regionalPosted:'2026-12-19',countyClose:'2027-01-05',regionalClose:'2027-01-05'}
 assert.deepEqual(run(),{...expected,result:'same-close-day'})
 assert.deepEqual(run({url:url.replace('Contracts','contracts'),html:html.replace('1/5/','01/06/')}),
  {...expected,countyClose:'2027-01-06',result:'close-change'})
 const changed=run({},{rows:[edit(1,code+' - Other')]})
 assert.deepEqual(changed,{reviewRequired:true,issuerVerified:false,ref:expected.ref,result:'subject-change'})
 assert.doesNotMatch(JSON.stringify([changed,run()]),/Private|Fixture|Other|https|12:00/)
})
test('refuse stale, historical, changed, ambiguous or wrongly scoped captures',()=>{
 for(const other of [url+'&extra',url+'#id',url.replace('gov','gov.invalid'),url.replace('https','http')])
  assert.equal(run({url:other}).result,'origin')
 for(const checked of [null,'2026-12-26T23:59:59.999Z','2026-12-27T03:00:00.001Z'])
  assert.equal(run({checked}).result,'capture-time')
 for(const change of [{stale:true},{omitted:1},{historyGap:at},{initial:true}])
  assert.equal(run({},change).result,'directory')
 for(const rows of [[edit(6,'2026-12-23')],[row,edit(0,'999999')],[row,edit(3,'2027-01-06')],
  [edit(2,'Los Angeles City')],[edit(3,'2026-12-24')]])
  assert.equal(run({},{rows}).result,'unpaired')
})
test('reject mismatched forms, relabeled fields, duplicates, impossible or zoned dates and inert content',()=>{
 const invalid=[html+html,html.slice(0,-7),'<script>'+html+'</script></html>','<!--'+html+'--></html>',
  html.replace('Phone','Bid Closing Date'),html.replace('Contact Person','Bid Number'),html.replace(code,'other'),
  html.replace('>'+code,'>Other'),html.replace('Internal Services','Unrelated'),html.replace('Fixture','Other'),
  html.replace('Bid Closing','Bid Opening'),html.replace('12/18/2026','12/27/2026'),html.replace('12/18/2026','12/18/2027'),
  ...['2/29/2027 12:00:00 PM','1/5/2027','1/5/2027 13:00:00 PM','1/5/2027 12:00:00 PM PST',
   '1/5/2027 12:00:00 PM</span><label>Bid Closing Date: </label><span>'].map(v=>html.replace(fields['Bid Closing Date'],v))]
 for(const value of invalid)assert.equal(run({html:value}).result,'detail')
})
