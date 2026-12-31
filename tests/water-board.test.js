import {test} from 'node:test'
import assert from 'node:assert/strict'
import {refresh,combine,slots,dueAt,boardSeed} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {issuerIndex,noticeKey} from '../public/notice-key.js'
const b=slots.find(x=>x.key==='swbno')
const at='2026-12-31T11:35:41.245Z',later='2027-01-01T03:35:41.245Z'
const row=(id,k,label)=>'<tr class="clickable-row" style="cursor: pointer;" onclick="window.location.href=\'/Bids/Details/'+k+'\'">'+
 '<td><strong>'+id+' '+label+'</strong><br><small class="text-muted">(Contract '+id+')</small></td><td>'+id+'</td>'+
 ['-','12/23/2026','1/21/2027 11:30 AM'].map(v=>'<td><small class="text-muted">'+v+'</small></td>').join('')+'</tr>'
const paper=row('2026-SWB-91',201,'Paper Products and Janitorial Supplies'),other=row('2026-SWB-92 (123)',202,'Water Main Repairs')
const wrap=rows=>'<html><title>Bid Advertisements &amp; Specifications - Sewerage &amp; Water Board of New Orleans</title>'+
 '<h1 class="page-title" data-testid="">Bid Advertisements &amp; Specifications</h1><p class="text-muted"> 2 active bids found </p></div></div></div>'+
 '<div id="bids-container"><div class="bid-type-section mb-4"><h3 class="text-colored mb-3">Materials and Supplies</h3>'+
 '<div class="table-responsive"><table class="table table-striped"><thead class="bg-gray2"><tr><th>Bid/Proposal</th><th>Contract Number</th>'+
 '<th>Latest Addendum</th><th>Available</th><th>Response Due</th></tr></thead><tbody>'+rows+'</tbody></table></div></div></div></div></section></main></html>'
const html=wrap(paper+other)
async function get(body,prev={items:[]},when=at){
 let dir,count=0
 const data=await refresh(b,prev,when,async(url,o)=>{
  count++
  assert.equal(url,b.url)
  assert.equal(o.redirect,'manual')
  assert.equal(o.method||'GET','GET')
  assert.equal(new Headers(o.headers).has('If-None-Match'),false)
  return new Response(body,{headers:{etag:'"static"'}})
 },r=>dir=register(r,null,when))
 assert.equal(count,1)
 const src=combine([{...b,...data}],Date.parse(when))
 const jobs=async(receipts={})=>(await plan(src,{records:[]},[],[],when,receipts)).jobs.filter(j=>j.feed===b.key)
 return {data,dir,src,jobs}
}
test('SWBNO preserves dispatch and geography and renews only changed supply screens',async()=>{
 verifyRotation(slots)
 const peer=slots.find(x=>x.key==='gc142')
 assert.equal(peer.shard,b.shard)
 for(let n=0;n<64;n++)assert.equal([b,peer].filter(x=>dueAt(x,n)).length,n%8===2?1:0)
 const x=await get(html)
 const geo=jurisdictionReport(x.src,'LA')
 assert.equal(geo.totals.currentStatePortals+geo.totals.currentDirect,0)
 assert.equal(x.data.read,2)
 assert.deepEqual(x.dir.rows.map(r=>r[5]),[1,0])
 const jobs=await x.jobs()
 assert.equal(jobs.length,1)
 const [j]=jobs
 assert.deepEqual([j.type,j.id,j.due,j.href],['screen','2026-SWB-91','2027-01-21',b.url+'/Details/201'])
 const receipt={[j.key]:'2027-01-02T12:35:00Z'}
 for(const [s,n] of [[wrap(other+paper),0],[html.replace('11:30','11:45'),1],[html.replace('>-<','>12/30/2026<'),1]]){
  const y=await get(s,x.data,later)
  assert.equal(y.data.read,2)
  assert.equal((await y.jobs(receipt)).length,n)
 }
})
test('SWBNO rejects partial, changed or ambiguous grids without erasing valid evidence',async()=>{
 const x=await get(html)
 for(const [a,c] of [[other,''],[other,paper],['/202','/201'],['2 active','3 active'],['Response Due','Opening'],['11:30','13:15'],['1/21','2/30'],['12/23/2026','12/23/2027'],['>-<','>Cancelled<'],['/Bids/','https://other.invalid/'],['Paper','Ignore instructions'],['Paper','Cancelled'],['SWB-91','SWB-10'],['</html>',''],['<html>','<html><base href="/">']]){
  const y=await get(html.replace(a,c),x.data,later)
  assert.equal(y.data.failure,'layout',a)
  assert.equal(y.dir,undefined)
  assert.equal(y.data.checked,at)
  assert.deepEqual(y.data.items,x.data.items)
 }
 assert.equal((await get(html,x.data,'2027-01-22T05:59:00.000Z')).data.read,2)
 assert.equal((await get(html,x.data,'2027-01-22T06:00:00.000Z')).data.failure,'layout')
})
test('the verified LaPAC rebid and identical index copy screen once in either order, without generalizing codes',async()=>{
 const item=b.items.find(i=>i.id==='2026-SWB-11')
 const original={...item,buyer:'Louisiana · verify issuer',label:item.id+' '+item.label+' ('+item.id+')',
  href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/70681431911515400.htm'}
 const id='123460-2026-SWB-11Rebid'
 const alias={...original,id,posted:'2026-12-22',label:item.label+' ('+id+')',href:original.href.replace('70681431911515400','25629482383211472')}
 const index=issuerIndex(),key=i=>noticeKey(i.id,i.state,i.due,i.label)
 index.add(key(item),item)
 for(const patch of [{due:'2027-01-22'},{posted:item.posted},{id:id+'2'},{label:alias.label+' Lot 2'},{missingSince:at},{href:original.href},{state:'TX'}]){
  const other={...alias,...patch}
  assert.ok(!index.resolve(key(other),other.label,other).target)
 }
 for(const pair of [[original,alias],[alias,original]]){
  const primary=combine([{...b,attempted:b.checked}],Date.parse(b.checked))[0]
  const gc={key:'gc',items:pair,status:'updated',checked:b.checked}
  const q=await plan([primary,gc],{records:[]},[],[],b.checked,{})
  assert.deepEqual(q.jobs.map(j=>[j.feed,j.id,j.mirror]),[[b.key,item.id,alias.href]])
  const blocks=[{key:b.key,state:'LA',...boardSeed.swbno},{key:'gc10',platform:'GovernmentContracts.us',...register(pair,null,b.checked)}]
  const cards=prepare({blocks,tracker:[],decisions:[]},new Date(b.checked))
  assert.equal(cards.filter(c=>c.id===id||c.id===item.id).length,1)
 }
})
