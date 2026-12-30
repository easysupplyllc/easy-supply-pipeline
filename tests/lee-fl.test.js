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

test('Lee pairs a fixed grid diagnostic with only the rejected second response and keeps the prior register',async()=>{
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const saved=(await run()).data
 const tick='2026-12-26T15:47:00.000Z',when='2026-12-26T15:47:57.000Z'
 const report=(x,details=true)=>combine([{...b,...x}],Date.parse(x.attempted),details)[0]
 const before=report(saved)
 for(const [reason,html] of [
  ['row count',grid.replace('</form>','<tr id="ctl00_mainContent_rgBidList_ctl00__2"><td>untrusted</td></tr></form>')],
  ['row count',grid.replace('width="25%"','width="25%" id="ctl00_mainContent_rgBidList_ctl00__1"')],
  ['form target',grid.replace('%7e1','%7e2')],
  ['heading',grid.replace('Current Bid','Closed Bid')],
  ['pagination',grid.replace('1</strong> pages','2</strong> pages')],
  ['detail keys',grid.replace('"13"','"12"')],
  ['row identity',grid.replace('__1','__0')],
  ['office or date',grid.replace('ET','CT')],
  ['bid method on other series',grid.replace('B270012','X270012')],
  ['bid method on other series',grid.replace('B270012','XX270012').replace('>IB<','>IB-DOT-C<')],
  ['proposal method on other series',grid.replace('B270012','XX270012').replace('>IB<','>RFP<')],
  ['reference series',grid.replace('B270012','XX270012').replace('>IB<','>untrusted<')],
  ['pagination',grid.replace('</form>','"_currentPageIndex":1,</form>')],
  ['heading',grid.replace('</form>','<span id="ctl00_mainContent_lblPageHeader">Closed</span></form>')],
  ['detail keys',grid.replace('</form>','"_clientKeyValues":{},</form>')],
  ['source method on other series',grid.replace('SS270013','RFI270013')],
  ['quotation series',grid.replace('B270012','RFQ270012').replace('>IB<','>RFQ<')],
  ['information series',grid.replace('SS270013','RFI270013').replace('Single Source','RFI')],
  ['qualification series',grid.replace('B270012','CN270012').replace('>IB<','>Request for Qualifications<')],
  ['bid method on other series',grid.replace('B270012','RFQ270012')],
  ['quote method on other series',grid.replace('B270012','CN270012').replace('>IB<','>RFQ<')],
  ['reference separator',grid.replace('B270012','B-270012')],
  ['reference separator',grid.replace('SS270013','SS 270013')],
  ['reference case',grid.replace('SS270013ABC','ss270013abc')],
  ['reference',grid.replace('B270012','X27001')],
  ['reference',grid.replace('SS270013ABC','SS-untrusted')],
  ['reference digits',grid.replace('SS270013ABC','SS2700131ABC')],
  ['reference digits',grid.replace('B270012','B27001')],
  ['reference letters',grid.replace('SS270013ABC','SS270013')],
  ['reference letters',grid.replace('B270012ABC','B270012ABCD')],
  ['reference suffix',grid.replace('SS270013ABC','SS270013ABC-untrusted')],
  ['reference addendum',grid.replace('Addendum 1','Addendum 0')],
  ['reference addendum',grid.replace('Addendum 1','addendum untrusted')],
  ['method',grid.replace('Single Source','IB')],
  ['title',grid.replace('printed','withdrawn')],
  ['date or duplicate',grid.replace('12/18','12/32')]
 ]){
  let writes=0,calls=0
  const get=(old,body,time)=>refresh(b,old,time,async url=>{
   calls++
   return new Response(url===b.url?root:body,{headers:{'content-type':'text/html'}})
  },()=>writes++)
  const failed=await get(saved,html,when)
  assert.deepEqual([failed.failure,failed.checked,writes,calls],['layout',at,0,2],reason)
  assert.deepEqual(failed.items,saved.items)
  const row=report(failed)
  assert.equal(report(failed,false).ionCheck,undefined)
  const audit=patch=>auditTick(tick,[before],[{...row,...patch}])
  assert.equal(row.ionCheck,reason)
  assert.equal(audit({}).failed[0].ionCheck,reason)
  assert.doesNotMatch(JSON.stringify([row,audit({})]),/test~|test%7e|untrusted|withdrawn/)
  assert.deepEqual(audit({referral:b.url}).changed,[b.key])
  assert.throws(()=>auditTick(tick,[{...before,referral:b.url}],[{...row,referral:b.url}]),/Unpaired/)
  const f=row.failuresByPage[0]
  for(const patch of [{ionCheck:'untrusted'},{civicCheck:'grid'},
   {failuresByPage:[{...f,lastAttempt:at}]},
   {failuresByPage:[{...f,diagnostic:{...f.diagnostic,page:1}}]}])
   assert.throws(()=>audit(patch),/Unpaired/,JSON.stringify(patch))
  assert.equal(report({...failed,ionCheck:'untrusted'}).ionCheck,'unclassified')
  const back=await get(failed,grid,'2026-12-26T23:47:55.000Z')
  assert.deepEqual([back.read,back.failure,report(back).ionCheck,writes,calls],[2,undefined,undefined,1,4])
 }
})

test('Lee method corrections invalidate a deferred screen even when the reference and close are unchanged',async()=>{
 const original=(await run()).data
 const check=(data,seen={})=>plan(combine([{...b,...data}],Date.parse(at)),{records:[]},[],[],at,seen)
 const seen={}
 for(const method of ['IB','IB-C','IB-DOT-C']){
  const html=grid.replace('>IB<','>'+method+'<')
  const {data}=await run(html,root,original)
  const q=await check(data,seen)
  assert.equal(q.total,1,method)
  assert.equal(q.jobs[0].id,'B270012ABC')
  seen[q.jobs[0].key]='2026-12-28T00:00:00Z'
  assert.equal((await check((await run(html,root,data)).data,seen)).total,0)
 }
})

test('Lee keeps deferred methods across unrelated grid revisions and renews a reversal after an outage',async()=>{
 const receipts={}
 let data=b
 for(let n=0;n<=10;n++){
  const time=new Date(Date.parse(at)+n*8*3600000).toISOString()
  const method=n===0||n>=9?'IB':'IB-C'
  const html=grid.replace('>IB<','>'+method+'<').replace('SS270013','B270013')
   .replace('Single Source','IB').replace('B270013ABC','B270013ABC Addendum '+(n+1))
  const old=data
  data=await refresh(b,old,time,async url=>new Response(url===b.url?root:n===7?html.replace('B270012','ZZ270012'):html))
  if(n===7){
   assert.equal(data.failure,'layout')
   assert.deepEqual(data.missing,old.missing)
   continue
  }
  assert.equal(data.checked,time)
  const sources=combine([{...b,...data}],Date.parse(time))
  const jobs=async seen=>(await plan(sources,{records:[]},[],[],time,seen)).jobs
  const all=await jobs({})
  assert.equal(all.length,2)
  const fresh=await jobs(receipts)
  assert.ok(fresh.some(j=>j.id==='B270013ABC'))
  assert.equal(fresh.some(j=>j.id==='B270012ABC'),[0,1,9].includes(n),'at '+n)
  assert.doesNotMatch(JSON.stringify([sources,all]),/buyerTimes|test%7e/)
  for(const j of all)receipts[j.key]='2027-01-03T00:00:00Z'
 }
})
