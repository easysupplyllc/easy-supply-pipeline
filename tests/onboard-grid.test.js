import test from 'node:test'
import assert from 'node:assert/strict'
import {onboardGrid} from '../scripts/onboard-grid.mjs'
import {slots,combine,refresh,boardSeed} from '../src/network.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {issuerClock} from '../src/issuer-clock.js'
import {verifyRotation} from '../scripts/rotation.mjs'

for(const [key,title,count] of [['iwcol','Lincoln Bidding',15],['iwbocomobids','Boone County Purchasing',0]]){
 const b=slots.find(x=>x.key===key)
 const link='<a href="'+b.url+'" target="_self">Current Bid Opportunities</a>'
 const form='<form method="post" action="./SourcingEvents.aspx?SourceType=1" id="aspnetForm" enctype="multipart/form-data">'
 const page='<title>'+title+'</title>'+form+'<span id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'+
  '<div class="rgWrap rgInfoPart">&nbsp;<strong>1</strong> items in <strong>1</strong> pages</div>'+
  '<tr id="ctl00_mainContent_rgBidList_ctl00__0">'+
  ['','B77','Plastic bags','ITB','Purchasing','12/18/2026','1/5/2027 02:00:00 PM (CT)']
  .map(v=>'<td width="25%">'+v+'</td>').join('')+'</tr></form>'+
  '"_clientKeyValues":{"0":{"BidID":"52"}},"_controlToFocus":"","_currentPageIndex":0,'
 test(key+' admission requires reviewed public referral, distinct origin and county',()=>{
  assert.equal(b.read,count)
  assert.equal(boardSeed[key].rows.length,count)
  assert.ok(boardSeed[key].rows.every(r=>r[2]===b.name&&r[4].startsWith(new URL(b.url).origin+'/PublicDetail.aspx?')))
  const input={...b,authority:Buffer.from(link),grid:Buffer.from(page),verifiedCounty:true}
  const add=patch=>onboardGrid({...input,...patch},[],new Map())
  const {board,seed}=add({})
  assert.equal(board.read,1)
  assert.match(board.referralHash,/^[a-f0-9]{64}$/)
  assert.equal(seed.rows[0][2],b.name)
  assert.equal(verifyRotation([board]).daily,3)
  assert.throws(()=>onboardGrid(input))
  assert.throws(()=>onboardGrid(input,[{url:b.url.replace('1','2')}],new Map()))
  for(const change of [{name:'County'},{referral:b.url},{url:b.url+'#x'},{state:'MD'},{fips:'00000'},{verifiedCounty:false},
   ...['<!--'+link+'-->','<script>'+link+'</script>',link+link.replace('=1','=2'),link.replace('Current','Closed'),
    '<title>Access Denied</title>'+link].map(s=>({authority:Buffer.from(s)}))])assert.throws(()=>add(change))
 })
 test(key+' opens, revises and retains prior grid when the displayed form changes',async()=>{
  async function run(prior,html,h){
   const requests=[]
   const result=await refresh(b,prior,new Date(Date.parse(b.checked)+h*3600000).toISOString(),async(url,opts)=>{
    requests.push([url,opts.redirect])
    return new Response(html)
   })
   assert.deepEqual(requests,[[b.url,'manual']])
   return result
  }
  function report(r){
   const row=combine([{...b,...r}],Date.parse(r.checked))[0]
   return jurisdictionReport([row],b.state).states[0].counties.find(c=>c.code===b.fips)
  }
  assert.equal(report(b).status,'check')
  const first=await run(b,page,8)
  assert.equal(report(first).status,'current')
  assert.equal(report(first).feeds[0].verifyBuyer,key==='iwcol'?true:undefined)
  assert.equal(issuerClock(b,first.items[0]).utc,'2027-01-05T20:00:00.000Z')
  const next=await run(first,page.replace('B77','B77 Addendum 1'),16)
  assert.deepEqual(next.changes[0].revised,['B77'])
  for(const corrupted of [page+form,page.replace('SourceType=1','SourceType=2'),page.replace(form,''),page.replace(title,'Other')]){
   const result=await run(next,corrupted,24)
   assert.equal(result.failure,'layout')
   assert.equal(result.checked,next.checked)
   assert.deepEqual(result.items,next.items)
   assert.equal(report(result).status,'check')
  }
 })
}
