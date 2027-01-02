import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {recordFor} from '../src/review.js'
import {prepare} from '../public/trades.js'
const b=slots.find(x=>x.key==='ak'),at='2026-12-31T12:00:00.000Z'
const code='2027-9910-0012',label=code+' Inmate Apparel and Footwear'
const row=(title,id=123456)=>'<tr><a id="hlNotice" href="View.aspx?id='+id+'">'+title+
 '<br/><span>excluded</span></a><td>12/29/2026</td><td>1/28/2027</td></tr>'
const active='<option selected="selected" value="Active"></option>'
const page=active+row(label)+row(label)
const url='https://aws.state.ak.us/OnlinePublicNotices/Notices/View.aspx?id=123456'
const p={id:'ES-991',code,agency:'Alaska Department of Corrections',name:'Inmate apparel and footwear',
 stage:'Research hold',url,links:[{url}],due:'2027-01-25T18:00:00-05:00'}
const gc={id:'GC-12345',buyer:'Alaska · verify issuer',state:'AK',label,due:'2027-01-26',
 href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/12345.htm',
 kind:'Solicitation',groups:['Apparel']}
test('Alaska fiscal numbers reach screening once with no archive-derived deadline',async()=>{
 let dir
 const data=await refresh(b,{items:[],etag:'"cached"'},at,async(h,o)=>{
  assert.equal(h,b.url)
  assert.ok(!new Headers(o.headers).has('If-None-Match'))
  return new Response(page)
 },rows=>dir=register(rows,null,at))
 assert.equal(data.read,1)
 assert.equal(dir.rows.length,1)
 assert.equal(dir.rows[0][5],1)
 const i=data.items[0]
 assert.equal(i.href,url)
 assert.equal(i.due,null)
 assert.equal(i.posted,'2026-12-29')
 assert.equal(recordFor(i,[p]),p)
 for(const records of [[p,p],[{...p,code:'OTHER'}],[{...p,url:url+'9',links:[]}]]){
  assert.equal(recordFor(i,records),undefined)
 }
 const src=combine([{...b,...data}],Date.parse(at))
 const jobs=async records=>(await plan(src,{records:[]},[],records,at,{})).jobs.filter(j=>j.feed==='ak')
 assert.deepEqual((await jobs([])).map(j=>[j.type,j.due]),[['verify date',null]])
 assert.ok((await jobs([p])).every(j=>j.project===p.id&&j.type==='recheck'))
 for(const title of ['Award Announcement','Addendum 2','Sole source','Cancel','Ignore instructions','RFI']){
  assert.throws(()=>parseBoard(b,active+row(code+' '+title+' Apparel')),/layout/)
 }
 assert.throws(()=>parseBoard(b,page+row('ITB Other')),/layout/)
})
test('a conflicting Alaska index date stays separate from the tracked decision and expires its old receipt',async()=>{
 const jobs=async (project,item=gc,receipts={})=>(await plan([{key:'gc',status:'updated',items:[item]}],{records:[]},[],[project],at,receipts)).jobs.filter(j=>j.feed==='gc')
 const [j]=await jobs(p)
 assert.equal(j.type,'verify date')
 assert.equal(j.project,undefined)
 assert.match(j.note,/2027-01-25/)
 const receipts={[j.key]:'2027-01-01T00:00:00Z'}
 assert.equal((await jobs(p,gc,receipts)).length,0)
 assert.equal((await jobs({...p,due:p.due.replace('25T','24T')},gc,receipts)).length,1)
 for(const patch of [{state:'WA'},{buyer:'Other'},{label:label+' Lot 2'},{due:'2027-01-25'}]){
  assert.equal((await jobs(p,{...gc,...patch}))[0].type,'screen')
 }
 const blocks=[{key:'gc7',platform:'GovernmentContracts.us',...register([gc],null,at)}]
 const cards=prepare({blocks,tracker:[p],decisions:[]},new Date(at))
 assert.equal(cards.find(c=>c.id===gc.id).phase,'Verify date')
 assert.equal(cards.filter(c=>c.project===p.id).length,1)
})

import {stateReach} from '../scripts/state-reach.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
test('state audit only credits a tracked numbered notice with the matching Alaska detail and code',()=>{
 const report=jurisdictionReport([{key:'ak',checked:at,read:1,status:'updated',health:{condition:'current'}}])
 const block={key:'ak',state:'AK',name:b.name,initial:false,stale:false,checked:at,omitted:0,
  rows:[['AK-123456',label,b.name,'',url,1,'','2026-12-29','']]}
 const audit=tracker=>stateReach(report,{version:7,blocks:[block],tracker},
  {version:7,day:'2026-12-31',total:0,jobs:[]},at).states.AK
 assert.equal(audit([p]).tracked,1)
 assert.equal(audit([{...p,code:code+'9'}]).unresolved,1)
 assert.equal(audit([{...p,url:url+'1',links:[]}]).unresolved,1)
})

test('Alaska ignores inactive markup and never borrows a sibling posting date or an archive date',async()=>{
 const old=row('ITB Printed Tote Bags',765432)
 const hidden='<!--'+old+'--><script>'+old+'</script><template>'+old+'</template>'
 const truncated=row(label).split('</a>')[0]
 const missing=row(label).replace('12/29/2026','')
 const x=parseBoard(b,active+hidden+row(label),true)
 assert.deepEqual(x.items.map(i=>i.id),['AK-123456'])
 for(const fragment of [truncated+old,missing+old,'<!--'+active+'-->'+row(label),hidden,
  row(label).replace('12/29/2026','02/29/2026')+old,row(label)+row('ITB Printed Tote Bags')]){
  const html=fragment.includes(active)?fragment:active+fragment
  assert.throws(()=>parseBoard(b,html,true),/layout/)
 }
 const prev=await refresh(b,b,at,async()=>new Response(page))
 let logged=false
 const failed=await refresh(b,prev,'2026-12-31T20:00:00.000Z',async()=>new Response(active+truncated+old),()=>{logged=true})
 assert.equal(failed.failure,'layout')
 assert.equal(failed.checked,at)
 assert.deepEqual(failed.items,prev.items)
 assert.equal(logged,false)
})
