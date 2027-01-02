import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {countyCode,jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const board=slots.find(b=>b.key==='newtonks'),city=slots.find(b=>b.key==='city185')
const at='2027-01-02T07:47:54.000Z',later='2027-01-02T23:47:54.000Z'
function html(...rows){
 return '<html><title>Requests for Proposals/Bids  | City of Newton, KS</title>'+
  '<link rel="canonical" href="'+board.url+'" /><div id="main-content" class="main-container clearfix">'+
  "<h1 class='oc-page-title '>Requests for Proposals/Bids</h1>"+
  '<p>Parties interested in bidding on City projects should contact the Engineering Office directly to be added to the bidders list.</p>'+
  '<h2>2026</h2>'+rows.join('')+'</div>'.repeat(7)+'<div class="back-to-top-container text-center"></div></html>'
}
function row(label,slug,stamp='10 a.m. Jan. 27, 2027'){
 return '<h3>'+label+'</h3><p><strong>Work:</strong> Sample scope for July 2027.</p>'+
  '<p><strong>Closes:</strong> '+stamp+'</p><p><a href="/files/assets/newtonkansas/v/1/public-works/documents/requests-for-bids/'+
  slug+'.pdf" class="document ext-pdf"><i aria-hidden="true"></i>'+label+'<span class="file-info">(PDF,&nbsp;2MB)</span></a></p>'
}
const first=row('Printed Tote Bags','sample-one'),second=row('Printed Pens','sample-two','1:30 p.m. on Feb. 2, 2027')
const old=row('Printed Hats','other','5 p.m. Sept. 15, 2026')
async function read(page,prior=board,time=at){
 let block,n=0
 const data=await refresh(board,prior,time,async(url,options)=>{
  n++
  assert.equal(url,board.url)
  assert.equal(options.method||'GET','GET')
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(page,{headers:{etag:'"example"'}})
 },rows=>block={...register(rows,null,time),key:board.key,name:board.name,state:'KS',initial:false,stale:false})
 assert.equal(n,1)
 const source=combine([{...board,...data}],Date.parse(time))
 const jobs=async(receipts={})=>(await plan(source,{records:[]},[],[],time,receipts)).jobs
 return {data,block,source,jobs}
}
test('Newton shares the Peoria rotation, keeps scope local and requires fresh evidence',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(board.shard,city.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(board,i)+ +dueAt(city,i),+(i%8===7))
 assert.equal(countyCode(board),undefined)
 assert.equal(boardSeed.newtonks.rows.length,1)
 assert.equal(boardSeed.newtonks.rows[0][5],0)
 const result=await read(html(first,first,old))
 assert.equal(jurisdictionReport(result.source).totals.currentStatePortals,0)
 assert.equal(result.data.read,1)
 assert.deepEqual(result.block.rows[0].slice(1,6),['Printed Tote Bags',board.name,'2027-01-27',board.url,1])
 const jobs=await result.jobs()
 assert.deepEqual(jobs.map(j=>j.type),['screen'])
 assert.match(jobs[0].note,/10:00 AM/)
 assert.doesNotMatch(JSON.stringify([result,jobs]),/sample-one|Sample scope|Printed Hats/)
 const receipts={[jobs[0].key]:'2027-01-03T00:00:00Z'}
 for(const edit of ['','v/1|v/2','Sample scope|More items','10 a.m.|11 a.m.','directly|in writing']){
  const next=await read(edit?html(first).replace(...edit.split('|')):html(first),result.data,later)
  assert.equal((await next.jobs(receipts)).length,edit?1:0)
 }
 const {block}=await read(html(first,second))
 const code=block.rows[0][0]
 const tracker=[{id:'ES-990',url:board.url,agency:board.name,code,stage:'No bid',choice:'pass',due:'2027-01-27'}]
 const cards=prepare({blocks:[block],tracker,decisions:[]},new Date(at))
 assert.deepEqual(cards.filter(x=>x.project).map(x=>x.id),[code])
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
 assert.equal(block.rows[1][8],'Closes 1:30 PM')
})
test('Newton retains the last observation without screens on conflicting or damaged rows',async()=>{
 const prior=await read(html(first))
 for(const bad of [html(),html(old),html(first,first.replace('27,','26,')),html(first,second.replace('sample-two','sample-one')),
  html(first.slice(0,first.indexOf('<p><a')),second),html(first).slice(0,-7),
  ...['Jan. 27|Feb. 29','10 a.m.|13 a.m.','Closes|Opens','Printed|Cancelled','Printed|Different','sample-one|withdrawn',
   '<h3>|<h3 hidden>','/files/|//example.org/','www.newtonkansas.com|example.org','Sample scope|Postponed','v/1|v/0',
   'directly|see addendum','<h2>2026|<h2>2025'].map(edit=>html(first).replace(...edit.split('|')))]){
  const x=await read(bad,prior.data,later)
  assert.equal(x.data.failure,'layout')
  assert.equal(x.data.checked,at)
  assert.deepEqual(x.data.items,prior.data.items)
  assert.equal(x.block,undefined)
  assert.deepEqual(await x.jobs(),[])
 }
})
test('Newton uses the Central date for new screens and suppresses unobserved seeds',async()=>{
 const x=await read(html(first),board,'2027-01-28T05:30:00.000Z')
 assert.equal((await x.jobs()).length,1)
 const seed=combine([{...board,items:x.data.items}],Date.parse(at))
 assert.deepEqual((await plan(seed,{records:[]},[],[],at,{})).jobs,[])
 const expired=await read(html(first),board,'2027-01-28T06:00:00.000Z')
 assert.equal(expired.data.failure,'layout')
})
