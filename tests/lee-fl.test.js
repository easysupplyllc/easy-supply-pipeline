import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='iwleegov'),at='2026-12-26T07:47:56.000Z'
const path='SourcingEvents.aspx?e=test~1'
const root='<title>Lee County Bids & Contracts - Login</title><a href="'+path+'" aria-label="Current Bids">'
const grid='<title>Lee County Bids & Contracts</title><form method="post" action="./SourcingEvents.aspx?e=test%7e1" id="aspnetForm" enctype="multipart/form-data">'+
 '<span id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'+
 '<div class="rgWrap rgInfoPart">&nbsp;<strong>2</strong> items in <strong>1</strong> pages</div>'+
 [['B270012ABC Addendum 1','IB'],['SS270013ABC','Single Source']].map(([id,kind],n)=>
 '<tr id="ctl00_mainContent_rgBidList_ctl00__'+n+'">'+
 ['',id,'Custom printed T-shirts',kind,'Lee County Bids & Contracts','12/18/2026','1/5/2027 02:00:00 PM (ET)']
 .map(v=>'<td width="25%">'+v+'</td>').join('')+'</tr>').join('')+
 '"_clientKeyValues":{"0":{"BidID":"12"},"1":{"BidID":"13"}},"_controlToFocus":"","_currentPageIndex":0,</form>'
async function run(html=grid,landing=root,prior=b){
 const calls=[]
 let rows
 const data=await refresh(b,prior,at,async(url,opt)=>{
  calls.push([url,opt.redirect,opt.method||'GET'])
  return new Response(url===b.url?landing:html)
 },r=>rows=r)
 const expected=[[b.url,'manual','GET'],[new URL(path,b.url).href,'manual','GET']]
 assert.deepEqual(calls,landing===root?expected:expected.slice(0,1))
 return {data,rows}
}
test('Lee County verifies public navigation and separates noncompetitive notices from screening',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('12071'),[b.key])
 for(const patch of [{state:'GA'},{fips:'12073'},{url:b.referral},{referral:b.url},{name:'Other'},{limited:false}])
  assert.equal(countyCode({...b,...patch}),undefined)
 const seed=boardSeed[b.key]
 assert.equal(seed.rows.length,11)
 assert.equal(seed.rows.filter(r=>r[0].startsWith('SS')&&/^(Single|Sole) Source · /.test(r[1])&&!r[5]).length,5)
 assert.equal(combine([b],Date.parse(at))[0].originVerified,false)
 const {data,rows}=await run()
 assert.equal(data.confirmedUrl,b.url)
 assert.equal(rows.length,2)
 assert.equal(rows[1].groups.length,0)
 assert.deepEqual(data.items.map(x=>x.id),['B270012ABC'])
 assert.doesNotMatch(JSON.stringify(data),/test~|test%7e/)
 const work=(v,receipts={})=>plan(combine([{...b,...v}],Date.parse(at)),{records:[]},[],[],at,receipts)
 const initial=await work(data)
 assert.equal(initial.total,1)
 const receipts={[initial.jobs[0].key]:'2026-12-28T00:00:00Z'}
 assert.equal((await work(data,receipts)).total,0)
 const changed=await run(grid.replace('Addendum 1','Addendum 2'),root,data)
 assert.equal((await work(changed.data,receipts)).total,1)
})
test('Lee holds prior rows on a changed buyer, form, access path, grid or kind',async()=>{
 const prior=(await run()).data
 for(const html of [root+root,root.replace('Lee','Other'),'<base href="/"> '+root])
  assert.equal((await run(grid,html,prior)).data.failure,'layout')
 for(const [from,to] of [['%7e1','%7e2'],['%7e1','%2f1'],['Lee County','Other'],['Contracts</td>','Services</td>'],
  ['2</strong> items','1</strong> items'],['1</strong> pages','2</strong> pages'],['ET','CT'],
  ['12/18','12/32'],['Current Bid','Closed Bid'],['Single Source','IB'],['"13"','"12"'],['printed','withdrawn']]){
  const {data,rows}=await run(grid.replace(from,to),root,prior)
  assert.equal(data.failure,'layout',from)
  assert.deepEqual(data.items,prior.items)
  assert.equal(rows,undefined)
 }
})
