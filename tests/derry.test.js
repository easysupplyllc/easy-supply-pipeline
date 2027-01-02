import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {countyCode,jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const board=slots.find(b=>b.key==='derrynh'),city=slots.find(b=>b.key==='city229')
const at='2027-01-02T08:47:54.000Z',later='2027-01-03T00:47:54.000Z'
function html(...rows){
 return '<html><title>Bids &amp; RFPs | About</title>'+
  '<meta property="og:url" content="'+board.url+'" /><meta name="campussuite:tenant" content="1559190" />'+
  '<img alt="Derry Cooperative School District" /><h1>Bids &amp; RFPs</h1>'+
  '<table class="table-striped"><tbody><tr><th>CLOSING DATE</th><th>DESCRIPTION</th><th>RFP, RFQ, IFP, ETC.</th><th>AWARDED TO</th></tr>'+
  rows.join('')+'</tbody></table><p>The proposals submitted are available for review at the Office of the Superintendent, 18 South Main Street.</p></html>'
}
function row(label,slug,stamp='January 27, 2027'){
 return '<tr><td>'+stamp+'</td><td>'+label+'</td><td><a href="/about/files/documents/'+slug+'.pdf" target="_blank">RFP</a></td><td>&nbsp;</td></tr>'
}
const first=row('Printed Tote Bags','sample-one'),second=row('Printed Pens','sample-two','February 2, 2027 by 1:30 PM')
const old=row('Printed Hats','other','Friday, May 9th, 2025 (OPEN)')
async function read(page,prior=board,time=at){
 let block,n=0
 const data=await refresh(board,prior,time,async(url,options)=>{
  n++
  assert.equal(url,board.url)
  assert.equal(options.method||'GET','GET')
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(page,{headers:{etag:'"example"'}})
 },rows=>block={...register(rows,null,time),key:board.key,name:board.name,state:'NH',initial:false,stale:false})
 assert.equal(n,1)
 const source=combine([{...board,...data}],Date.parse(time))
 const jobs=async(receipts={})=>(await plan(source,{records:[]},[],[],time,receipts)).jobs
 return {data,block,source,jobs}
}
test('Derry shares the Garland rotation, keeps scope local and requires fresh evidence',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(board.shard,city.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(board,i)+ +dueAt(city,i),+(i%8===0))
 assert.equal(countyCode(board),undefined)
 assert.equal(boardSeed.derrynh.rows.length,1)
 assert.equal(boardSeed.derrynh.rows[0][5],0)
 const result=await read(html(first,first,old))
 assert.equal(jurisdictionReport(result.source).totals.currentStatePortals,0)
 assert.equal(result.data.read,1)
 assert.deepEqual(result.block.rows[0].slice(1,6),['Printed Tote Bags',board.name,'2027-01-27',board.url,1])
 const jobs=await result.jobs()
 assert.deepEqual(jobs.map(j=>j.type),['screen'])
 assert.match(jobs[0].note,/Local reference/)
 assert.doesNotMatch(JSON.stringify([result,jobs]),/sample-one|Printed Hats/)
 const receipts={[jobs[0].key]:'2027-01-03T02:00:00Z'}
 for(const edit of ['','sample-one|replaced','January 27|January 28','RFP</a>|RFQ</a>','2027|2027 by 11:00 AM']){
  const next=await read(edit?html(first).replace(...edit.split('|')):html(first),result.data,later)
  assert.equal((await next.jobs(receipts)).length,edit?1:0)
 }
 const {block}=await read(html(first,second))
 const code=block.rows[0][0]
 const tracker=[{id:'ES-990',url:board.url,agency:board.name,code,stage:'No bid',choice:'pass',due:'2027-01-27'}]
 const cards=prepare({blocks:[block],tracker,decisions:[]},new Date(at))
 assert.deepEqual(cards.filter(x=>x.project).map(x=>x.id),[code])
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
 assert.equal(block.rows[1][8],'Due 1:30 PM')
})
test('Derry retains the last observation without screens on conflicting or damaged rows',async()=>{
 const prior=await read(html(first))
 for(const bad of [html(),html(old),html(first,first.replace('27,','26,')),html(first,second.replace('sample-two','sample-one')),
  html(first.slice(0,first.indexOf('<td><a')),second),html(first).slice(0,-7),
  ...['January 27|February 29','2027|2027 by 13:00 PM','2027|2027 (CLOSED)','Printed|Cancelled','&nbsp;|Awarded','sample-one|withdrawn',
   '<tr><td>|<tr hidden><td>','/about/|//example.org/','www.sau10.nh.gov|example.org','RFP</a>|Addendum</a>',
   '1559190|190','CLOSING DATE|OPENING'].map(edit=>html(first).replace(...edit.split('|')))]){
  const x=await read(bad,prior.data,later)
  assert.equal(x.data.failure,'layout')
  assert.equal(x.data.checked,at)
  assert.deepEqual(x.data.items,prior.data.items)
  assert.equal(x.block,undefined)
  assert.deepEqual(await x.jobs(),[])
 }
})
test('Derry uses the Eastern date for new screens and suppresses unobserved seeds',async()=>{
 const x=await read(html(first),board,'2027-01-28T04:30:00.000Z')
 assert.equal((await x.jobs()).length,1)
 const seed=combine([{...board,items:x.data.items}],Date.parse(at))
 assert.deepEqual((await plan(seed,{records:[]},[],[],at,{})).jobs,[])
 const expired=await read(html(first),board,'2027-01-28T05:00:00.000Z')
 assert.equal(expired.data.failure,'layout')
})

test('Derry external file references are only revision evidence',async()=>{
 const page=html(first.replace('/about/files/documents/sample-one.pdf','https://drive.google.com/file/d/abcdefghijklmnopqrstuvwx/view?usp=sharing'))
 const r=await read(page)
 assert.equal(r.block.rows[0][4],board.url)
 assert.equal((await r.jobs()).length,1)
 assert.doesNotMatch(JSON.stringify([r,await r.jobs()]),/google|abcdefghijkl/)
 const bad=await read(page.replace('google.com','google.com.example.org'),r.data,later)
 assert.equal(bad.data.failure,'layout')
 assert.deepEqual(await bad.jobs(),[])
})
