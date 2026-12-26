import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='iwtarranttx')
const at='2026-12-26T18:47:55.000Z',later='2026-12-27T02:47:55.000Z'
const path='SourcingEvents.aspx?e=public~sample'
const root='<title>Tarrant County eProcurement - Login</title><span id="lblHeadline">Tarrant County Texas</span>'+
 '<a href="https://www.tarrantcounty.com/en/purchasing.html" aria-label="Tarrant County, TX">County</a>'+
 '<a href="'+path+'" aria-label="Current Bids">Current</a>'
const empty='CurrentFilterValue\\":\\"\\"'
const table='<table class="rgMasterTable" id="ctl00_mainContent_rgBidList_ctl00">'
const grid='<title>Tarrant County eProcurement</title><form method="post" action="./'+path.replace('~','%7e')+'" id="aspnetForm" enctype="multipart/form-data">'+
 '<span id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'+table+
 '<thead>'+['Bid Number','Bid Title','Bid Type','Organization','Bid Issue Date','Bid Close Date/Time'].map(x=>'<a>'+x+'</a>').join('')+'</thead>'+
 '<tfoot><div class="rgWrap rgInfoPart">&nbsp;<strong>2</strong> items in <strong>1</strong> pages</div></tfoot><tbody>'+
 ['F2027100 Addendum 1','I20270100'].map((code,i)=>'<tr id="ctl00_mainContent_rgBidList_ctl00__'+i+'">'+
 ['',code,'Printed tote bags',i?'RFP':'IFB','Purchasing','12/17/2026','1/15/2027 02:00:00 PM (CT)']
 .map(x=>'<td width="25%">'+x+'</td>').join('')+'</tr>').join('')+
 '</tbody></table>'+empty.repeat(14)+'"_clientKeyValues":{"0":{"BidID":"11"},"1":{"BidID":"22"}},"_controlToFocus":"","_currentPageIndex":0,</form>'
async function run(body=grid,prior=b,landing=root){
 let rows
 const calls=[]
 const next=await refresh(b,prior,prior===b?at:later,async(url,opts)=>{
  calls.push([url,opts.method??'GET',opts.redirect])
  return new Response(url===b.url?landing:body)
 },r=>rows=r)
 const urls=[b.url,new URL(path,b.url).href]
 assert.deepEqual(calls,urls.slice(0,landing===root?2:1).map(url=>[url,'GET','manual']))
 return {next,rows}
}

test('Tarrant registers both series and reopens only the changed method, addendum or cutoff',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('48439'),[b.key])
 for(const change of [{name:'City'},{state:'NE'},{fips:'48085'},{limited:false},{url:b.url+'/'},{referral:b.url}])
  assert.equal(countyCode({...b,...change}),undefined)
 const seed=boardSeed[b.key]
 assert.equal(seed.rows.length,19)
 assert.equal(new Set(seed.rows.map(r=>r[4])).size,19)
 assert.equal(combine([b],Date.parse(at))[0].originVerified,false)
 const {next,rows}=await run()
 assert.equal(next.confirmedUrl,b.url)
 assert.equal(rows.length,2)
 assert.doesNotMatch(JSON.stringify(next),/sample/)
 const work=(data,receipts={})=>plan(combine([{...b,...data}],Date.parse(data.checked)),{records:[]},[],[],data.checked,receipts)
 const first=await work(next)
 assert.deepEqual(first.jobs.map(j=>j.id),['F2027100','I20270100'])
 assert.ok(first.jobs.every(j=>j.clock.verify&&j.clock.utc==='2027-01-15T20:00:00.000Z'))
 const receipts=Object.fromEntries(first.jobs.map(j=>[j.key,'2027-01-01T05:00:00Z']))
 assert.equal((await work((await run(grid,next)).next,receipts)).total,0)
 for(const [from,to] of [['Addendum 1','Addendum 2'],['IFB','RFQ'],['02:00','03:00']]){
  const changed=await run(grid.replace(from,to),next)
  assert.deepEqual((await work(changed.next,receipts)).jobs.map(j=>j.id),['F2027100'])
 }
})
test('Tarrant holds earlier data on routing, pagination, filters, identity or field drift',async()=>{
 const prior=(await run()).next
 for(const landing of [root+root,root.replace('Texas','City'),root.replace('.com/','.example/'),root.replace('<a href="Sourcing','<!--<a href="Sourcing')+'-->'])
  assert.equal((await run(grid,prior,landing)).next.failure,'layout')
 for(const [from,to] of [['%7e','-'],['Bid Type','Other'],['Bid Title','Organization'],['2</strong> items','1</strong> items'],
  ['1</strong> pages','2</strong> pages'],['CT)','ET)'],['Purchasing','School'],['IFB','RFI'],['I20270100','F2027100'],
  ['__1','__0'],['"22"','"11"'],['Addendum 1','Addendum 0'],['Printed','Canceled'],['12/17','12/32'],
  [empty,empty.slice(0,-2)+'X\\"'],[table,table+table],['Current Bid','Closed Bid']]){
  const {next,rows}=await run(grid.replace(from,to),prior)
  assert.equal(next.failure,'layout',from)
  assert.equal(next.checked,at)
  assert.deepEqual(next.items,prior.items)
  assert.equal(rows,undefined)
 }
})
