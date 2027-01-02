import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,slots,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const b=slots.find(b=>b.key==='randwv'),city=slots.find(b=>b.key==='city177')
const at='2027-01-02T06:47:54.000Z',later='2027-01-02T22:47:54.000Z'
const active='<tr><td colwidth="440" style="width: 440px;"><p>Request for Proposals Printed Tote Bags</p></td>'+
 '<td colwidth="505" style="width: 505px;"><p><a target="_blank" rel="noopener noreferrer nofollow" href="https://aptg.co/Test01">RFP</a> - sample@example.org</p></td>'+
 '<td colwidth="136" style="width: 136px;"><p>January 14, 2027</p></td><td><p>2:00 pm</p></td>'+'<td><p></p></td>'.repeat(3)+'</tr>'
const other=active.replace('Tote Bags','Pens').replace('Test01','Test02')
const old=other.replace('2027','2026')
function html(...rows){
 const table='<table style="width: 100%;"><colgroup>'+'<col style="width: 20px;">'.repeat(7)+'</colgroup><tbody><tr>'+
  ['Item','Bid Specifications','Submittal Date','Submittal Time','','',''].map(x=>'<th scope="col"><p>'+x+'</p></th>').join('')+
  '</tr>'+rows.join('')+'</tbody></table>'
 const node=(type,html)=>({type:'CONTENT_NODE_'+type,content:{html}})
 const nodes=[[node('HEADING',''),node('HEADING','<h3>Requests for Bids &amp; Proposals</h3>')],[node('TEXT','')],
  [node('SEPARATOR')],[node('SEPARATOR'),node('TABLE',table)],[]].map((nodes,i)=>({
   type:i?'LAYOUT_NODE_FULL_WIDTH_COLUMN':'LAYOUT_NODE_SINGLE_COLUMN',nodes:[{type:'BASE_COLUMN',nodes}]}))
 const page={id:1811255,slug:'rfp-bid-request',name:'RFP & Bid Request',status:'published'}
 const shared={host:'boe.rand.k12.wv.us',secondaryOrgId:26970,page}
 const data={...shared,org:26970,page:{...page,secOrgId:26970,password_protected:null,content:{structure:{nodes}}}}
 const encode=x=>JSON.stringify(JSON.stringify(x))
 return '<html><title>RFP &amp; Bid Request | Randolph County School District</title>'+
  '<link rel="canonical" href="https://boe.rand.k12.wv.us/page/rfp-bid-request/">'+
  '<script type="text/javascript">window.clientWorkStateTemp = JSON.parse('+encode(data)+
  '); window.clientWorkState = JSON.parse('+encode(shared)+')</script></html>'
}
async function run(page,prior=b,time=at){
 let block,n=0
 const data=await refresh(b,prior,time,async(url,o)=>{
  n++
  assert.equal(url,b.url)
  assert.equal(o.method||'GET','GET')
  assert.equal(o.redirect,'manual')
  assert.deepEqual(o.headers,{})
  return new Response(page,{headers:{etag:'"sample"'}})
 },rows=>block={...register(rows,null,time),key:b.key,name:b.name,state:'WV',initial:false,stale:false})
 assert.equal(n,1)
 const source=combine([{...b,...data}],Date.parse(time))
 const jobs=async(receipts={})=>(await plan(source,{records:[]},[],[],time,receipts)).jobs
 return {block,source,data,jobs}
}
test('Randolph school RFPs share the Green Bay slot without state or county credit',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(city.shard,b.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(city,i)+ +dueAt(b,i),+(i%8===6))
 assert.equal(countyCode(b),undefined)
 assert.equal(boardSeed.randwv.rows.length,1)
 const a=await run(html(old,active,active))
 assert.equal(a.data.read,1)
 assert.equal(jurisdictionReport(a.source).totals.currentStatePortals,0)
 assert.deepEqual(a.block.rows[0].slice(1,5),['Printed Tote Bags',b.name,'2027-01-14',b.url])
 const jobs=await a.jobs()
 assert.deepEqual(jobs.map(j=>j.type),['screen'])
 assert.match(jobs[0].note,/2:00 PM/)
 assert.doesNotMatch(JSON.stringify([a,jobs]),/example.org|aptg|Test01|Pens/)
 const receipts={[jobs[0].key]:'2027-01-06T00:00:00Z'}
 for(const notice of [active,other,active.replace('Test01','Test03'),active.replace('sample','new'),active.replace('2:00','1:30')]){
  const next=await run(html(notice,...(notice===other?[active]:[])),a.data,later)
  assert.equal((await next.jobs(receipts)).length,notice===active?0:1)
 }
 const {block}=await run(html(active,other))
 const code=block.rows[0][0]
 const tracker=[{id:'ES-990',url:b.url,agency:b.name,code,stage:'No bid',choice:'pass',due:'2027-01-14'}]
 const cards=prepare({blocks:[block],tracker,decisions:[]},new Date(at))
 assert.deepEqual(cards.filter(x=>x.project).map(x=>x.id),[code])
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
})
test('Randolph rejects unverified district, partial, conflicting or inactive tables',async()=>{
 const a=await run(html(active))
 for(const broken of [html(),html(old),html(active,active.replace('2:00','1:00')),html(active,other.replace('Test02','Test01')),
  html(active).replace('published','draft'),html(active).replace('1811255','1811256'),html(active).slice(0,-7),
  html(active).replace('Submittal Date','Opening Date'),html(active).replace('CONTENT_NODE_TABLE','ARCHIVE'),
  ...['aptg.co|example.org','14,|32,','2:00|13:00','Printed|Closed','Printed|sample@example.org','Printed|Cancelled','<td><p></p>|<td><p>Updated</p>'].map(x=>html(active.replace(...x.split('|'))))]){
  const y=await run(broken,a.data,later)
  assert.equal(y.data.failure,'layout')
  assert.equal(y.data.checked,at)
  assert.deepEqual(y.data.items,a.data.items)
  assert.equal(y.block,undefined)
  assert.deepEqual(await y.jobs(),[])
 }
})
