import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed,dueAt} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {classify} from '../src/markets.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {prepare} from '../public/trades.js'
import {supplyLead} from '../public/directory.js'
import pages from '../src/municipal-pages.json' with {type:'json'}

const b=slots.find(b=>b.key==='berkeleyca'),path=new URL(b.url).pathname
const at='2027-01-12T19:47:55.000Z',close='2027-01-12T22:00:00Z'
const title='Food Service Supplies and Equipment for North Camp and South Camp'
function page(...rows){
 return '<html><title>Bid &amp; Proposal Opportunities | City of Berkeley</title><link rel="canonical" href="'+b.url+'" />'+
  '<p class="lead">View open opportunities to work with the City of Berkeley in the list below. All bids and proposals close at 2:00 pm on the date specified.</p>'+
  '<table class="hover stack"> <thead> <tr> <th>Name</th> <th>Spec #</th> <th>Due</th> <th>Posted</th> </tr> </thead> <tbody> '+rows.join(' ')+' </tbody> </table></html>'
}
function row(id='27-12345-C',subject=title,when=close,date='01/12/2027'){
 const field=(key,value)=>'<td class="co-'+key+' views-field views-field-field-'+key+'" headers="view-field-'+key+'-table-column"> '+value+' </td> '
 return '<tr> <td class="co-name views-field views-field-title is-active" headers="view-title-table-column"> <a href="'+path+'/'+subject.toLowerCase().replaceAll(' ','-')+'" hreflang="en">'+subject+'</a> </td> '+
 field('spec-number',id)+field('due-date','<time datetime="'+when+'">'+date+'</time>')+
 field('post-date','<time datetime="2026-12-08T01:00:00Z">12/07/2026</time>')+'</tr>'
}
async function read(html,prior,t=at){
 let block
 const result=await refresh({...b,items:[]},prior,t,async(url,o)=>{
  assert.equal(url,b.url)
  assert.equal(o.redirect,'manual')
  assert.equal(o.method||'GET','GET')
  assert.deepEqual(o.headers,{})
  return new Response(html,{headers:{etag:'"fixture"'}})
 },rows=>block={...register(rows,null,t),key:b.key,state:b.state,name:b.name,initial:false,stale:false})
 return {result,block,source:combine([{...b,...result}],Date.parse(t))[0]}
}
const jobs=async(s,t=at,r={})=>(await plan(s,{records:[]},[],[],t,r)).jobs
const cards=(blocks,t=at)=>prepare({blocks,tracker:[],decisions:[]},new Date(t))
const other=row('27-12346-C','Road Repairs')
test('promote a municipal page exactly once, never promote a seed or a California portal',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 const old=slots.find(x=>x.key==='usmilfordde')
 for(let t=0;t<64;t++)assert.equal(+dueAt(b,t)+ +dueAt(old,t),+(t%8===3))
 assert.equal(b.shard,old.shard)
 assert.equal(boardSeed[b.key].rows.length,7)
 for(const p of pages.filter(p=>p.scheduled))assert.deepEqual(slots.filter(s=>s.url===p.url&&s.state===p.state).map(s=>s.key),[p.scheduled])
 assert.ok(!jurisdictionReport([]).municipal.pages.some(p=>p.url===b.url))
 assert.equal(countyCode(b),undefined)
 assert.deepEqual(await jobs(combine([b],Date.parse(b.checked)),b.checked),[])
 const {source}=await read(page(row()))
 assert.equal(jurisdictionReport([source]).totals.currentStatePortals,0)
})
test('one verified supplies screen across exact mirrors, independent of order and prior receipts',async()=>{
 const {result,block,source}=await read(page(row(),other))
 assert.equal(result.read,2)
 assert.equal(result.items.length,1)
 const i=result.items[0]
 const copy={...i,href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/123456789.htm',
  buyer:'California · verify issuer',label:title+' ('+i.id+')',posted:'2026-12-02',close:'',rev:''}
 const gc={key:'gc',items:[copy],status:'updated',read:1}
 const mirror={...register([copy],null,at),key:'gc129',platform:'GovernmentContracts.us',initial:false,stale:false}
 for(const sources of [[source,gc],[gc,source]]){
  const found=await jobs(sources)
  assert.deepEqual(found.map(j=>[j.type,j.feed,j.id]),[['screen',b.key,i.id]])
  assert.match(found[0].note,/separately/)
  const receipts={[found[0].key]:'2027-01-14T00:00:00.000Z'}
  const again=await read(page(other,row()),result,'2027-01-12T20:00:00.000Z')
  assert.deepEqual(await jobs([again.source,gc],at,receipts),[])
  const different=await read(page(row().replaceAll('01/12','01/13').replace('01-12','01-13')),result,'2027-01-12T20:00:00.000Z')
  assert.equal((await jobs([different.source],at,receipts)).length,1)
 }
 for(const blocks of [[mirror,block],[block,mirror]]){
  assert.equal(cards(blocks).length,2)
  assert.equal(cards(blocks).filter(supplyLead).length,1)
  assert.equal(cards(blocks,close).filter(x=>x.phase==='Expired').length,2)
  assert.equal(cards([{...block,initial:true,stale:true},mirror]).length,3)
 }
 assert.equal((await jobs([source],'2027-01-12T21:59:59Z')).length,1)
 assert.equal((await jobs([source],close)).length,0)
 assert.equal((await jobs([{...source,status:'failed'}])).length,0)
 assert.equal(parseBoard(b,page(row(undefined,title,'2027-06-08T21:00:00Z','06/08/2027')),true,null,at).read,1)
 for(const t of ['Food Service Equipment for North Camp','Food Service Supplies and Equipment Repair',title+' Services','Cancelled '+title,title.replace('North','Rental')])
  assert.deepEqual(classify(t),[])
})
test('reject timezone, row, destination and identity drift atomically',async()=>{
 const html=page(row(),other),{result}=await read(html)
 for(const change of [{state:'KS'},{url:b.url+'/'},{key:'unverified'},{limited:false},{name:'Other'},{fips:'06001'},{site:b.url}])
  assert.throws(()=>parseBoard({...b,...change},html))
 for(const bad of [page(),page(row(),row()),html.replace('27-12346','27-12345'),html.replace('T22:00','T21:00'),
  html.replace('T01:00','T12:00'),html.replace('01/12','01/13'),html.replace('2:00 pm','3:00 pm'),
  html.replace('road-repairs','other-card'),html.replace('Road Repairs','Closed'),html.replace('Road Repairs','user@example.org'),
  html.replace('href="/','href="//other.org/'),html.replace('<tr> <td','<tr hidden> <td'),html.slice(0,-10),'<title>Login</title>']){
   const f=await read(bad,result,'2027-01-12T20:00:00.000Z')
   assert.ok(f.result.failure)
   assert.equal(f.block,undefined)
   assert.equal(f.result.checked,at)
   assert.deepEqual(await jobs([f.source]),[])
 }
})
