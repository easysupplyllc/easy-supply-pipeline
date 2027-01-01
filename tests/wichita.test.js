import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,dueAt,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'

const b=slots.find(x=>x.key==='wichitaks'),partner=slots.find(x=>x.key==='uslakecitysc')
const at='2027-01-01T14:47:55.000Z',later='2027-01-02T06:47:55.000Z'
const page=(...rows)=>'<html><title>Purchasing | Wichita, KS </title><h1 id="versionHeadLine" class="headline"> Purchasing </h1>'+
 '<h2 class="headerTitle" data-headertext="Open Public Opportunities">Open Public Opportunities</h2> </div> </header> <div class="widgetBody"> <ol class="semanticList "> '+
 rows.join(' ')+' </ol> </div> <div class="widgetFooter"></div></html>'
const row=(id,project,title,stamp='Jan 15, 2027 10:00 AM CST')=>'<li class="widgetItem " > <h3 class="widgetTitle">'+
 '<a href="https://wichita.bonfirehub.com/opportunities/'+project+'" >Reference #: '+id+'. Name: '+title+'</a></h3> '+
 '<p style="display:inline;" class="widgetDesc"> Description: The City of Wichita is seeking bids from firm(s) for delivery, test@example.org. Project closes '+stamp+'. </p> </li>'
const one=row('270001','268111','Janitorial Supplies'),two=row('270002','268112','Tree Removal'),html=page(one,two)
async function run(body,prev,t=at){
 let block,calls=0
 const r=await refresh(b,prev,t,async(url,options)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(options.redirect,'manual')
  assert.equal(options.method||'GET','GET')
  assert.deepEqual(options.headers,{})
  return new Response(body,{headers:{etag:'"test"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:b.state,stale:false,initial:false})
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify([r,block]),/bonfirehub|example.org|268111|for delivery/)
 return {r,block}
}
async function jobs(r,receipts={}){
 const sources=combine([{...b,...r}],Date.parse(r.checked))
 return (await plan(sources,{records:[]},[],[],r.checked,receipts)).jobs.filter(j=>j.feed===b.key)
}
test('Wichita shares an empty municipal slot without counting toward Kansas statewide or county coverage',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(partner.shard,b.shard)
 for(let i=0;i<64;i++){
  assert.equal(dueAt(b,i),i%16===6)
  assert.equal(dueAt(partner,i),i%16===14)
 }
 assert.equal(boardSeed[b.key].rows.length,13)
 assert.match(b.sourceHash,/^[a-f0-9]{64}$/)
 const {r}=await run(html)
 const j=jurisdictionReport(combine([{...b,...r}],Date.parse(at)),'KS')
 assert.equal(j.totals.currentStatePortals+j.totals.currentDirect,0)
 for(const patch of [{name:'Other'},{state:'MI'},{fips:'20155'},{limited:false},{site:b.url},{url:'https://example.org/'}])
  assert.throws(()=>parseBoard({...b,...patch},html))
})
test('one public register row per reference and only one screen per relevant revision',async()=>{
 const {r,block}=await run(html)
 assert.equal(r.read,2)
 assert.deepEqual(block.rows.map(x=>[x[0],x[3],x[4],x[5],x[8]]),[
  ['270001','2027-01-15',b.url,1,'10:00 AM CST'],['270002','2027-01-15',b.url,0,'10:00 AM CST']])
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.length,2)
 assert.equal(cards.filter(c=>c.status==='Import match').length,1)
 const q=await jobs(r)
 assert.deepEqual(q.map(j=>[j.id,j.href,j.type]),[['270001',b.url,'screen']])
 assert.match(q[0].note,/10:00 AM CST/)
 const done={[q[0].key]:'2027-01-10T00:00:00.000Z'}
 for(const same of [html,page(two,one),page(one,two.replace('delivery','pickup'))])
  assert.deepEqual(await jobs((await run(same,r,later)).r,done),[])
 for(const edit of [html.replace('268111','268119'),html.replace('delivery','pickup'),html.replace('10:00','10:10')])
  assert.deepEqual((await jobs((await run(edit,r,later)).r,done)).map(j=>j.id),['270001'])
})
test('Wichita deadlines round-trip the printed Central clock before excluding elapsed notices',()=>{
 const summer=one.replace('Jan 15, 2027 10:00 AM CST','Jun 01, 2027 9:15 PM CDT')
 const read=t=>parseBoard(b,page(summer),true,null,t)
 assert.equal(read('2027-06-02T02:14:59Z').items[0].due,'2027-06-01')
 assert.throws(()=>read('2027-06-02T02:15:00Z'))
 assert.throws(()=>parseBoard(b,page(summer.replace('CDT','CST'))))
 assert.equal(parseBoard(b,page(one,two.replace('Jan 15, 2027','Dec 15, 2026'))).read,1)
})
test('no partial commits from malformed, ambiguous, unsafe, empty or withdrawn city listings',async()=>{
 const {r}=await run(html)
 for(const bad of [page(),page(one,one),page(one,two.replace('268112','268111')),html.slice(0,-7),
  html.replace('270002','270001'),html.replace('Tree','Cancelled'),html.replace('Tree','test@example.org'),
  html.replace('Wichita, KS','Other'),html.replace('Open Public','Archived'),html.replace('wichita.','wrong.'),
  html.replace('Jan 15','Feb 29'),html.replace('10:00','13:00'),html.replace('10:00','10:70'),
  html.replace('Jan 15, 2027 10:00 AM','Mar 14, 2027 2:10 AM'),html.replace('<html>','<html><base href="/">'),
  html.replace('Project closes','Meeting date'),html.replace('</ol>',two+'</ol>'),html.replace('</ol>','</ol>'+one)]){
  const failed=await run(bad,r,later)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.block,undefined)
  assert.equal(failed.r.checked,r.checked)
  assert.deepEqual(failed.r.items,r.items)
 }
})
test('elapsed screens require the same healthy observation and exact closing revision',async()=>{
 const {r}=await run(page(one.replace('Jan 15','Jan 01')))
 const t='2027-01-01T16:00:00.000Z'
 const [s]=combine([{...b,...r}],Date.parse(t))
 const screen=async (patch={},when=t)=>(await plan([{...s,...patch}],{records:[]},[],[],when,{})).jobs.filter(j=>j.feed===b.key)
 assert.equal((await screen({},'2027-01-01T15:59:59.000Z')).length,1)
 assert.equal((await screen()).length,0)
 for(const patch of [{health:{...s.health,stale:true}},{health:{...s.health,failures:1}},
  {url:b.url+'?x'},{items:[{...s.items[0],close:'9:00 AM CST'}]},{items:[{...s.items[0],rev:'10:00 AM CST'}]}]){
  const jobs=await screen(patch)
  assert.equal(jobs.length,1)
  assert.doesNotMatch(jobs[0].note,/CST/)
 }
})
test('a tracked reference on the shared Wichita page cannot absorb a neighboring opportunity',async()=>{
 const {block,r}=await run(page(one,two.replace('Tree Removal','Printed Cups')))
 const held={id:'ES-900',url:b.url,code:'270001',due:'2027-01-15',name:'Janitorial Supplies',agency:b.name,choice:'pass',stage:'Screened out'}
 const cards=prepare({blocks:[block],tracker:[held],decisions:[]},new Date(at))
 assert.equal(cards.filter(c=>c.project===held.id).length,1)
 const adjacent=cards.find(c=>c.id==='270002')
 assert.equal(adjacent?.status,'Import match')
 assert.equal(adjacent.project,undefined)
 const sources=combine([{...b,...r}],Date.parse(at))
 const {jobs}=await plan(sources,{records:[]},[],[{...held,links:[{url:b.url}]}],at,{})
 assert.deepEqual(jobs.filter(j=>j.feed===b.key&&j.type==='screen').map(j=>j.id),['270002'])
})
