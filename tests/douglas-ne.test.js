import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'

const board=slots.find(b=>b.key==='iwdouglasne')
const at='2026-12-26T11:47:55.000Z',path='SourcingEvents.aspx?e=example~1'
const root='<title>Douglas County Purchasing - Login</title>'+
 '<span id="lblHeadline">Douglas County, Nebraska and City of Omaha Purchasing Department</span>'+
 '<a href="https://www.douglascounty-ne.gov/" aria-label="Douglas County, NE">County</a>'+
 '<a href="'+path+'" aria-label="Current Bids">Open</a>'
const table='<table class="rgMasterTable" id="ctl00_mainContent_rgBidList_ctl00">'
const filter='CurrentFilterValue\\":\\"\\"'
const grid='<title>Douglas County Purchasing</title><form method="post" action="./SourcingEvents.aspx?e=example%7e1" id="aspnetForm" enctype="multipart/form-data">'+
 '<span id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'+table+
 '<thead><a>Bid Number</a><a>Bid Issue Date</a><a>Bid Close Date/Time</a></thead>'+
 '<tfoot><div class="rgWrap rgInfoPart">&nbsp;<strong>2</strong> items in <strong>1</strong> pages</div></tfoot><tbody>'+
 [['CI-2026-0001 Addendum 1','City-QUOTE-S'],['CO-2026-0001','CO-BID']].map(([id,kind],n)=>
 '<tr id="ctl00_mainContent_rgBidList_ctl00__'+n+'">'+
 ['',id,'Printed T-shirts &#8211; Lot 1',kind,'Purchasing','12/18/2026','1/5/2027 11:00:00 AM (CT)']
 .map(v=>'<td width="25%">'+v+'</td>').join('')+'</tr>').join('')+
 '</tbody></table>'+filter.repeat(14)+
 '"_clientKeyValues":{"0":{"BidID":"12"},"1":{"BidID":"13"}},"_controlToFocus":"","_currentPageIndex":0,</form>'
async function run(html=grid,landing=root,prior=board){
 const calls=[]
 let rows
 const data=await refresh(board,prior,at,async(url,options)=>{
  calls.push([url,options.redirect,options.method||'GET'])
  return new Response(url===board.url?landing:html)
 },r=>rows=r)
 const expected=[[board.url,'manual','GET'],[new URL(path,board.url).href,'manual','GET']]
 assert.deepEqual(calls,landing===root?expected:expected.slice(0,1))
 return {data,rows}
}
test('Douglas and Omaha share one verified office without conflating identical sequences or receipts',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('31055'),[board.key])
 for(const change of [{state:'CO'},{fips:'31109'},{url:board.referral},{referral:board.url},{name:'Omaha'},{limited:false}])
  assert.equal(countyCode({...board,...change}),undefined)
 const seed=boardSeed[board.key]
 assert.equal(seed.rows.length,3)
 assert.ok(seed.rows.every(r=>r[0].startsWith('CI-')&&r[2]===board.name&&!r[5]))
 assert.equal(combine([board],Date.parse(at))[0].originVerified,false)
 const {data,rows}=await run()
 assert.equal(data.confirmedUrl,board.url)
 assert.equal(rows.length,2)
 assert.equal(rows[0].label,'Printed T-shirts – Lot 1')
 assert.deepEqual(data.items.map(i=>i.id),['CI-2026-0001','CO-2026-0001'])
 assert.doesNotMatch(JSON.stringify(data),/example~|example%7e/)
 const work=(next,receipts={})=>plan(combine([{...board,...next}],Date.parse(at)),{records:[]},[],[],at,receipts)
 const before=await work(data)
 assert.equal(before.total,2)
 assert.ok(before.jobs.every(j=>j.clock.verify&&j.clock.utc==='2027-01-05T17:00:00.000Z'))
 const receipts=Object.fromEntries(before.jobs.map(j=>[j.key,'2026-12-28T00:00:00Z']))
 assert.equal((await work(data,receipts)).total,0)
 for(const html of [grid.replace('Addendum 1','Addendum 2'),grid.replace('City-QUOTE-S','CI-BID-OPW')]){
  const next=await run(html,root,data)
  assert.deepEqual((await work(next.data,receipts)).jobs.map(j=>j.id),['CI-2026-0001'])
 }
})
test('Douglas preserves the last accepted rows on identity, filter, membership or navigation drift',async()=>{
 const prior=(await run()).data
 for(const html of [root+root,root.replace('Omaha','Other'),root.replace('.gov/','.example/'),
  root.replace('<a href="Sourcing','<!--<a href="Sourcing')+'-->','<base href="/"> '+root])
  assert.equal((await run(grid,html,prior)).data.failure,'layout')
 for(const [from,to] of [['%7e1','%7e2'],['Douglas County','Other'],['Purchasing</td>','Services</td>'],
  ['2</strong> items','1</strong> items'],['1</strong> pages','2</strong> pages'],['CT)','ET)'],
  ['12/18','12/32'],['Current Bid','Closed Bid'],['CO-BID','CI-BID'],['"13"','"12"'],
  ['CI-2026','CA-2026'],['Printed','withdrawn'],[table,table+table],['</tfoot><tbody>','</tfoot></table>'],
  ['Bid Issue Date','Other'],[filter,filter.slice(0,-2)+'X\\"'],['__0','__1']]){
  const {data,rows}=await run(grid.replace(from,to),root,prior)
  assert.equal(data.failure,'layout',from)
  assert.deepEqual(data.items,prior.items)
  assert.equal(rows,undefined)
 }
})
