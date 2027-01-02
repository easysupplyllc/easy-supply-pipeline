import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,slots,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const b=slots.find(b=>b.key==='fdlwi'),city=slots.find(b=>b.key==='city76')
const at='2027-01-02T05:47:54.000Z',later='2027-01-02T21:47:54.000Z'
const html=(...rows)=>'<html><title>Bids, Proposals &amp; Quotes - Administration - City of Fond du Lac</title>'+
 '<link rel="canonical" href="'+b.url+'" /><h2><span>Open Bids</span></h2></div>'+
 '<div class="fusion-blog-shortcode fusion-blog-shortcode-1 fusion-blog-archive fusion-blog-layout-large fusion-blog-pagination fusion-blog-no-images">'+
 '<div class="fusion-posts-container fusion-posts-container-pagination fusion-no-meta-info" data-pages="1">'+rows.join('')+
 '</div></div><div class="fusion-clearfix"></div></div></div><div class="fusion-layout-column"><span>View Closed Bids</span></div></html>'
const row=(id,label,body)=>'<article id="blog-1-post-'+id+'" class="fusion-post-large post-'+id+' post type-post status-publish format-standard hentry category-open-bids">'+
 '<div class="fusion-post-content post-content"><h2 class="blog-shortcode-post-title entry-title">'+label+
 '</h2><div class="fusion-post-content-container"><p>'+body+'</p></div></div><div class="fusion-clearfix"></div></article>'
const active=row(801,'Request for Bid: 2026-999 Printed Tote Bags',
 'Sealed bids will be received in the City Administrative Office, Fond du Lac, Wisconsin, until 2:00 P.M. local time, Thursday, January 14, 2027 at which time bids will be publicly opened. Stamp “BID, NO.2026-999”. Check <a href="https://example.org/file">package</a>.')
const other=active.replaceAll('801','802').replaceAll('999','998').replace('Tote Bags','Pens')
const old=row(803,'Old Printed Tote Bags','Sealed proposals will be received at the City Administrative Offices, Fond du Lac, Wisconsin, until 10:00 AM CST, on Tuesday, December 15th, 2026.')
async function run(page,prior=b,time=at){
 let block,n=0
 const data=await refresh(b,prior,time,async(url,o)=>{
  n++
  assert.equal(url,b.url)
  assert.equal(o.method||'GET','GET')
  assert.equal(o.redirect,'manual')
  assert.deepEqual(o.headers,{})
  return new Response(page,{headers:{etag:'"sample"'}})
 },rows=>block={...register(rows,null,time),key:b.key,name:b.name,state:'WI',initial:false,stale:false})
 assert.equal(n,1)
 const source=combine([{...b,...data}],Date.parse(time))
 const jobs=async(receipts={})=>(await plan(source,{records:[]},[],[],time,receipts)).jobs
 return {block,source,data,jobs}
}
test('Fond du Lac validates dated open bids only on the alternate Savannah phase',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(city.shard,b.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(city,i)+ +dueAt(b,i),+(i%8===5))
 assert.equal(countyCode(b),undefined)
 assert.equal(boardSeed.fdlwi.rows.length,1)
 const a=await run(html(old,active,active))
 assert.equal(a.data.read,1)
 assert.equal(jurisdictionReport(a.source).totals.currentStatePortals,0)
 assert.deepEqual(a.block.rows[0].slice(0,5),['2026-999','Printed Tote Bags',b.name,'2027-01-14',b.url])
 const jobs=await a.jobs()
 assert.deepEqual(jobs.map(j=>j.type),['screen'])
 assert.match(jobs[0].note,/2:00 PM local/)
 assert.doesNotMatch(JSON.stringify([a,jobs]),/example.org|Old Printed/)
 const receipts={[jobs[0].key]:'2027-01-06T00:00:00Z'}
 for(const notice of [active,other,active.replace('/file','/revision'),active.replace('2:00','1:30')]){
  const next=await run(html(notice,...(notice===other?[active]:[])),a.data,later)
  assert.equal((await next.jobs(receipts)).length,notice===active?0:1)
 }
 const {block}=await run(html(active,other))
 const tracker=[{id:'ES-990',url:b.url,agency:b.name,code:'2026-999',stage:'No bid',choice:'pass',due:'2027-01-14'}]
 const cards=prepare({blocks:[block],tracker,decisions:[]},new Date(at))
 assert.deepEqual(cards.filter(x=>x.project).map(x=>x.id),['2026-999'])
 assert.equal(cards.filter(x=>x.status==='Import match').length,1)
})
test('partial listings, disputed clocks and envelope references cannot replace prior evidence',async()=>{
 const a=await run(html(active))
 for(const broken of [html(),html(old),html(active,active.replace('Tote','Canvas')),html(active,active.replaceAll('801','805')),
  html(active).replace('pages="1"','pages="2"'),html(active).replace(b.url,'https://example.org/'),html(active).slice(0,-7),
  html(active,old.replace('15th','15st')),html(active,old.replace('CST','CDT')),
  ...['Thursday|Monday','14,|32,','2:00|13:00','NO.2026-999|NO.2026-998','Stamp|extended','Stamp|until','Printed|Closed','Printed|example@example.org','Printed|Cancelled','801|802'].map(x=>html(active.replace(...x.split('|'))))]){
  const y=await run(broken,a.data,later)
  assert.equal(y.data.failure,'layout')
  assert.equal(y.data.checked,at)
  assert.deepEqual(y.data.items,a.data.items)
  assert.equal(y.block,undefined)
  assert.deepEqual(await y.jobs(),[])
 }
})
