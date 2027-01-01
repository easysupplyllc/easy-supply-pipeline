import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,combine,refresh,dueAt} from '../src/network.js'
import {countyCode,countyFeeds,jurisdictionReport} from '../src/jurisdictions.js'
import {classify} from '../src/markets.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {supplyLead} from '../public/directory.js'
import {prepare,cityMirrors} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const at='2027-01-01T16:47:58.000Z',later='2027-01-02T08:47:58.000Z'
const find=key=>slots.find(b=>b.key===key)
const md=find('county24510'),ma=find('worcesterma')
function card(id,title){
 const field=(key,value)=>'<div class="d-flex mb-3 fs-18 bid-card-text"><span><strong>'+key+':</strong> '+value+'</span></div>'
 return '<div class="card rounded-3 p20 mb-20" style="background:#FAFAFA"><div class="card-body"><div><div class="heading">'+
  '<h2 class="desktop">'+title+'</h2><span class="status-open-pill green"><span class="icon"><i class="check" style="color:inherit;"></i></span>'+
  '<span class="fw-normal">Open</span></span><h2 class="mobile">'+title+'</h2></div>'+
  '<div class="bid-description text"><span class="line-clamp-2">Test description. user@example.org</span></div>'+
  field('Commodity','SC640000 - Test supplies')+field('RFQ Number',id)+field('Deadline','01/22/2027')+
  '<a class="btn" href="bid-details/'+id+'">View Details<span class="visually-hidden"> for '+title+'</span></a></div></div></div>'
}
function portal(...cards){
 return '<html><base href="/suppliers/" /><button id="tab-current" class="tab active" role="tab" aria-selected="true" aria-controls="panel-current" tabindex="0">'+
  'Open Bids<span class="count">('+cards.length+')</span></button><div id="panel-current" role="tabpanel" aria-labelledby="tab-current" tabindex="0" class="tab-card">'+
  cards.join('')+'</div></div></div><div class="container-fluid p-0 mx-0"><a href="https://www.baltimorecity.gov/procurement"></a></div></html>'
}
const cols=['field-bid-posting-bid-number','title','field-bid-posting-close-date']
function cells(tag,values){
 return '<tr>'+cols.map((k,i)=>'<'+tag+' '+(tag==='th'?'id':'headers')+'="view-'+k+'-table-column" class="views-field views-field-'+k+'"'+
  (tag==='th'?' scope="col"':'')+'>'+values[i]+'</'+tag+'>').join('')+'</tr>'
}
function bid(id,title){
 return cells('td',['<a href="/finance/purchasing-bids/bids/'+id.toLowerCase()+'" hreflang="en">'+id+'</a>',title,
  '<time datetime="2027-07-22T20:00:00Z" class="datetime">07/22/2027 - 04:00 PM</time>'])
}
function table(...rows){
 return '<html><title>Open Bids | City of Worcester</title><div class="view-id-view_bids view-display-id-open_bids_page sample">'+
  '<table class="table table-bordered table-hover cols-3"><thead>'+cells('th',['Bid Number','Title','Close Date'])+
  '</thead><tbody>'+rows.join('')+'</tbody></table></div></html>'
}
const c=card('RFQ-111111','Traffic Cones'),d=card('RFQ-222222','Road repair'),grid=portal(c,d)
const w=bid('1234-A7','Graduation Regalia (2027) / WPS'),v=bid('CR-2345-B7','Water main work'),view=table(w,v)
async function run(b,text,prev,t=at){
 let block,calls=0
 const data=await refresh(b,prev,t,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  calls++
  return new Response(text,{headers:{etag:'"a"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:b.state,initial:false,stale:false})
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify([block,data]),/example.org|description|SC640000/)
 return {data,block,source:combine([{...b,...data}],Date.parse(t))[0]}
}
const jobs=async (sources,receipts={},t=at)=>(await plan(sources,{records:[]},[],[],t,receipts)).jobs
const cards=blocks=>prepare({blocks,tracker:[],decisions:[]},new Date(at))
test('two local samples use existing opposite phases. Only Baltimore city counts as a county equivalent',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,prior,n] of [[md,'uscapitolheightsmd',10],[ma,'usbillerica',6]]){
  assert.equal(b.shard,find(prior).shard)
  assert.equal(boardSeed[b.key].rows.length,n)
  for(let t=0;t<64;t++){
   assert.equal(dueAt(b,t),t%16===8)
   assert.equal(dueAt(find(prior),t),t%16===0)
  }
  for(const change of [{key:'other'},{name:'Another City'},{fips:'24005'},{site:b.url},{url:b.url+'?closed'},{limited:false},{state:'VA'}]){
   assert.throws(()=>parseBoard({...b,...change},b===md?grid:view))
   assert.equal(countyCode({...b,...change}),undefined)
  }
 }
 const initial=combine([ma,md],Date.parse(at))
 assert.equal(jurisdictionReport(initial).totals.currentDirect,0)
 assert.deepEqual(await jobs(initial),[])
 const sources=[(await run(md,grid)).source,(await run(ma,view)).source]
 const report=jurisdictionReport(sources)
 assert.equal(report.totals.currentDirect,1)
 assert.equal(report.totals.currentStatePortals,0)
 assert.deepEqual(countyFeeds.get('24510'),[md.key])
 assert.equal(countyCode(ma),undefined)
})
test('one product screen per issuer, stable across reorder and renewed on visible changes',async()=>{
 const a=await run(md,grid),b=await run(ma,view)
 assert.equal(a.data.read,2)
 assert.equal(b.data.read,2)
 assert.equal(a.block.rows[0][8],'')
 assert.equal(b.block.rows[0][8],'04:00 PM ET')
 assert.equal(cards([a.block,b.block]).length,4)
 const q=await jobs([a.source,b.source])
 assert.deepEqual(q.map(x=>x.id).sort(),['1234-A7','RFQ-111111'])
 assert.ok(q.every(x=>x.type==='screen'))
 assert.match(q.find(x=>x.feed===md.key).note,/Workday/)
 const receipts=Object.fromEntries(q.map(x=>[x.key,'2027-01-06T00:00:00.000Z']))
 for(const [board,prior,reordered,changed] of [[md,a,portal(d,c),grid.replace('Test description','Revised scope')],
  [ma,b,table(v,w),view.replace('20:00:00','19:00:00').replace('04:00 PM','03:00 PM')]]){
  const next=async html=>jobs([(await run(board,html,prior.data,later)).source],receipts,later)
  assert.deepEqual(await next(reordered),[])
  assert.equal((await next(changed)).length,1)
 }
})
test('ambiguous cards, mixed states, date disagreement, redirects and partial renders retain prior observations',async()=>{
 for(const [b,html,bad] of [[md,grid,[portal(),portal(c,c),grid.replace('(2)','(1)'),grid.replace('>Open<','>Closed<'),
  grid.replace('bid-details/RFQ-111111','bid-details/RFQ-222222'),grid.replace('Traffic','Orange'),grid.replace('01/22','02/29'),
  grid.replace('Test description','Cancelled'),grid.replace('/suppliers/','https://example.org/'),grid.replace('true','false')]],
  [ma,view,[table(),table(w,w),view.replace('1234-a7','1234-a8'),view.replace('open_bids_page','closed_bids_page'),
   view.replace('20:00:00','21:00:00'),view.replace('07/22','07/23'),view.replace('Graduation','user@example.org'),
   view.replace('Close Date','Opening Date'),view.replace('Graduation','<del>Graduation</del>')]]]){
  const first=await run(b,html)
  for(const invalid of [...bad,html.slice(0,-8),html.replace('<html>','<html><base href="/">')]){
   const failure=await run(b,invalid,first.data,later)
   assert.equal(failure.data.failure,'layout')
   assert.equal(failure.block,undefined)
   assert.equal(failure.data.checked,at)
   assert.deepEqual(failure.data.items,first.data.items)
  }
 }
})
test('collapse only unique untracked city mirrors on verified routes in the directory and work queue',async()=>{
 for(const [b,html,slug] of [[md,grid,'city-of-baltimore-md-traffic-cones'],[ma,view,'city-of-worcester-ma-graduation-regalia']]){
  const {source,block}=await run(b,html)
  const original=source.items[0],id='BA-abcdef123456',href='https://bidauthor.com/bid/'+slug+'-'+id.slice(3)
  const copy={...original,id,href,state:b.state}
  const index={...source,key:'deadline'+b.state,items:[copy]}
  const shadow={...block,key:index.key,rows:[[id,copy.label,copy.buyer,copy.due,href,1,'','','',b.state]]}
  assert.equal(cards([shadow,block]).length,2)
  assert.deepEqual((await jobs([index,source])).map(x=>x.id),[original.id])
  const issuer={...original,state:b.state,fit:1}
  const mirror={...copy,fit:1,row:copy}
  const count=(list=[issuer],patch={},linked=()=>false)=>cityMirrors(list,[{...mirror,...patch}],linked,b.key).size
  assert.equal(count(),1)
  assert.equal(count([issuer,issuer]),0)
  assert.equal(count(undefined,{},()=>true),0)
  for(const change of [{missingSince:at},{buyer:'Other'},{state:'VA'},{due:'2027-07-25'},{fit:0},{href:href+'a'}])
   assert.equal(count(undefined,change),0)
 }
})
test('product screens exclude rentals, support work and prior awards',()=>{
 for(const title of ['Traffic Cones','Graduation Regalia (2027) / WPS']){
  assert.equal(classify(title).length,1)
  assert.equal(supplyLead({label:title,status:'Other trade'}),true)
  for(const label of [title+' rental','Removal of '+title,title+' - award notice','Cancelled '+title]){
   assert.deepEqual(classify(label),[])
   assert.equal(supplyLead({label,status:'Other trade'}),false)
  }
 }
})
