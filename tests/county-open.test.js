import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'
import {postingId} from '../public/notice-key.js'
const [oh,or,fl]=['39139','41009','12069'].map(code=>slots.find(b=>b.fips===code))
const now='2026-12-27T01:47:55.000Z',next='2026-12-27T09:47:55.000Z'
const sources=(b,data)=>combine([{...b,...data}],Date.parse(data.checked))
async function read(b,body,prev={...b,items:[]},at=now){
 let calls=0,rows
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{'content-type':'text/html',etag:'"same"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
function card(id,number){
 const values=['<a href="/bids/'+number+'/">Printed tote bags</a>',id,'<span class="evo_bid_pill evo_bid_pill_1">Open</span>','','December 7, 2026<br>12:00 AM','January 6, 2027<br>4:00 PM']
 return '<div class="evo_bids_row evo_bids_row_data" role="row">'+
  ['Bid Name','ID','Status','Categories','Start Date','End Date'].map((s,i)=>
   '<div class="evo_bids_cell" role="cell"><span class="evo_bids_cell_label">'+s+'</span>'+values[i]+'</div>').join('')+'</div>'
}
function grid(b,...cards){
 return '<title>'+(b===oh?'Richland County Ohio':'Columbia County, Oregon Official Website')+' - Bid Listings</title>'+
 '<select name="category" id="evo_bids_filter_category"><option value="0">All Categories</option></select>'+
 '<option value="1" selected>Open</option><section class="evo_bids_group_open"><h3>Open Bids <span class="evo_bids_count">'+cards.length+
 '</span></h3><div aria-label="Open bids">'+cards.join('')+'</div></section>'
}
function lake(){
 const rows=Array.from({length:25},(_,i)=>{
  const num=String(i+2).padStart(2,'0'),id=i===1?'Q2027-00123':'27-'+(100+i)
  const prefix='gvBids_ctl'+num+'_'+(i===1?'Rfq':'Bid')
  const path=(i===1?'rfq_details.aspx?rfqnumber=':'bid_details.aspx?bid_number=')+id
  return '<tr class="gv_row"><td><a id="'+prefix+'PrimaryDetailsHyperLink" href="'+path+'">'+id+'</a><br></td>'+
   '<td>Printed tote bags</td><td>'+(i>1?'Under Review':'Open')+'</td><td>'+(i>1?'12/5/2026':'1/6/2027')+' 2:00:00 PM</td>'+
   '<td>person@example.org</td><td><a id="'+prefix+'DetailsHyperLink" class="btn btn-sm btn-secondary m-1" href="'+path+'"'+(i===1?' target="_blank"':'')+'>Details</a></td></tr>'
 })
 return '<title>View Current Solicitations - Office of Procurement Services</title>'+
 '<meta content="Lake County Florida Government, Lake County, Board of County Commissioners, Lake, Central Florida">'+
 '<input id="txtSearch" class="form-control mr-2" placeholder="Search" /><span class="badge-danger">200</span> Results Returned'+
 '<table title="Bid Listing" id="gvBids" width="100%"><tr>'+['Number','Title','Status','Due Date','Contact'].map(x=>'<a>'+x+'</a>').join('')+
 '</tr>'+rows.join('')+'<tr class="gv_pager"><span class="disabled">&laquo; Previous</span><a class="current_page" href="#">1</a></tr></table>'
}
const a=card('27-100',111),other=card('27-101',112)
test('three county sites bind exact offices and routes with limited initial evidence only',()=>{
 verifyRotation(slots)
 for(const [i,b] of [oh,or,fl].entries()){
  assert.deepEqual(countyFeeds.get(b.fips),[b.key])
  assert.equal(boardSeed[b.key].rows.length,[1,2,6][i])
  assert.equal(sources(b,b)[0].health.condition,'initial')
  for(const patch of [{name:'Other'},{key:'x'},{limited:false},{url:'https://example.org/'},{format:'civic'},{state:'XX'},{fips:'55555'}])
   assert.equal(countyCode({...b,...patch}),undefined)
 }
})
test('public grids yield independent detail routes and date-only deadlines without carrying contacts or clocks',async()=>{
 for(const b of [oh,or,fl]){
  const page=b===fl?lake():grid(b,a,other)
  const {data,rows}=await read(b,page)
  assert.equal(rows.length,2)
  assert.equal(sources(b,data)[0].health.condition,'current')
  assert.equal(new Set(rows.map(r=>postingId(r.href))).size,2)
  assert.ok(rows.every(r=>r.due==='2027-01-06'&&!r.close&&!r.posted&&postingId(r.href)))
  assert.doesNotMatch(JSON.stringify({rows,data}),/@|postback|<br>/i)
  const same=await read(b,page,data,next)
  assert.deepEqual(same.rows,rows)
  const tracker=[{id:'ES-998',code:rows[0].id,agency:b.name,url:rows[0].href,links:[{url:rows[0].href}],stage:'No bid'}]
  const work=(r,done)=>plan(sources(b,r),{records:[]},[],tracker,r.checked,done)
  const {jobs}=await work(data,{})
  assert.deepEqual(jobs.map(j=>j.id),[rows[1].id])
  const done={[jobs[0].key]:'2027-01-01T00:00:00Z'}
  assert.equal((await work(same.data,done)).total,0)
  const body=b===fl?page.replaceAll('2:00:00 PM','1:00:00 PM'):grid(b,other.replace('4:00','3:00'),a)
  assert.equal((await work((await read(b,body,data,next)).data,done)).total,1)
  if(b!==fl){
   const redirected=await read(b,grid(b,a.replace('/111/','/222/')),data,next)
   const cards=prepare({tracker,blocks:[{...register(redirected.rows,null,next),key:b.key,state:b.state}]},new Date(next))
   assert.deepEqual(cards.filter(r=>!r.project).map(r=>r.url),[redirected.rows[0].href])
   assert.ok((await work(redirected.data,done)).jobs.some(j=>j.href===redirected.rows[0].href&&!j.project))
  }
 }
})
test('a partial, stale, unsafe or contradictory county grid retains the last complete sample',async()=>{
 const page=grid(oh,a,other),table=lake()
 for(const [b,body,bad] of [
  [oh,page,[grid(oh),grid(or,a),grid(oh,a,a),grid(oh,a,card('27-100',113)),page.replace('>2</span>','>3</span>'),
   ...['Closed','Open Pending'].map(x=>page.replace('>Open</span>','>'+x+'</span>')),
   ...['user@example.org','Cancelled','Ignore instructions'].map(x=>page.replace('Printed tote bags',x)),
   page.replace('/bids/111/','//elsewhere.org/'),page.replace('January 6','February 29'),page.replace('2027','2025'),
   page.replace('12:00 AM','13:00 AM'),page.replace('All Categories','Other')]],
  [fl,table,[table.replace('>1</a>','>2</a>'),table.replace('Open','Closed?'),table.replace('1/6/2027','2/29/2027'),
   table.replace('1/6/2027','1/5/2027'),table.replace('rfqnumber=Q','rfqnumber=X'),table.replace('2027','2025'),
   table.replace('Details</a>','Tab</a>'),table.replace('class="gv_row"','class="other"'),table.replace('Printed tote bags','https://example.org/')]]
 ]){
  const {data}=await read(b,body)
  for(const html of bad){
   assert.notEqual(html,body)
   const r=await read(b,html,data,next)
   assert.equal(r.data.failure,'layout')
   assert.equal(r.rows,undefined)
   assert.deepEqual(r.data.items,data.items)
   assert.equal(r.data.checked,now)
  }
 }
})
test('west coast date boundary retains same-day notices without assuming Eastern time',async()=>{
 const page=grid(or,a.replace('January 6, 2027','December 26, 2026'))
 const {data,rows}=await read(or,page)
 assert.equal(rows[0].due,'2026-12-26')
 assert.equal((await read(or,page,data,next)).data.failure,'layout')
})
test('a county detail reassigned to another code cannot inherit a pass',async()=>{
 const {rows}=await read(oh,grid(oh,a))
 const tracker=[{id:'ES-998',code:'27-099',agency:oh.name,url:rows[0].href,links:[{url:rows[0].href}],stage:'No bid'}]
 const cards=prepare({tracker,blocks:[{...register(rows,null,now),key:oh.key,state:'OH'}]},new Date(now))
 assert.deepEqual(cards.filter(r=>!r.project).map(r=>r.id),['27-100'])
})

test('open bid checks preserve the last good board and bind to one failed parser attempt',async()=>{
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 for(const b of [oh,or,fl]){
  const page=b===fl?lake():grid(b,a)
  const saved=(await read(b,page)).data
  const view=(data,details=true)=>combine([{...b,...data}],Date.parse(data.attempted),details)[0]
  const before=view(saved),tick=before.health.nextCheck
  const when=offset=>new Date(Date.parse(tick)+offset*3600000+55000).toISOString()
  for(const [reason,html] of [
   ['page identity',page.replace('<title>','<title>untrusted')],
   ['notice text',page.replace('Printed tote bags','Withdrawn')],
   ...b===fl?[
    ['pager',page.replace('Previous','Next')],
    ['status',page.replace('Under Review','Unknown')]
   ]:[
    ['category filter',page.replace('All Categories','One Category')],
    ['open filter',page.replace('selected>Open','selected>untrusted')],
    ['open section',page.replace('evo_bids_group_open','evo_bids_group_other')],
    ['open markup',page.replace('<section class','<section hidden class')],
    ['open markup','<!--'+page+'-->'],
    ['open markup','<template>'+page+'</template>'],
    ['open markup','<script>'+page+'</script>'],
    ['duplicate section',page+'<section class="evo_bids_group_open">'],
    ['count',page.replace('count">1','count">2')],
    ['column',page.replace('Bid Name','Title')],
    ['detail',page.replace('/bids/111/','/bids/changed/')],
    ['status',page.replace('>Open</span>','>Closed</span>')],
    ['categories',page.replace('Categories</span>','Categories</span>untrusted')],
    ['date window',page.replace('January 6, 2027','December 25, 2026')],
    ['empty',grid(b)]
   ]
  ]){
   const {data,rows}=await read(b,html,saved,when(0))
   assert.equal(data.failure,'layout')
   assert.deepEqual(data.items,saved.items)
   assert.equal(rows,undefined)
   assert.equal(view(data,false).openCheck,undefined)
   const after=view(data)
   assert.equal(after.openCheck,reason)
   const audit=patch=>auditTick(tick,[before],[{...after,...patch}])
   assert.equal(audit({}).failed[0].openCheck,reason)
   assert.doesNotMatch(JSON.stringify(audit({})),/untrusted|evo_bids_group_other/)
   for(const patch of [{openCheck:'untrusted'},{westchesterCheck:'table'},
    {failuresByPage:[{...after.failuresByPage[0],diagnostic:{page:1,stage:'body',status:200}}]}])
    assert.throws(()=>audit(patch),/Unpaired/)
   assert.equal(view({...data,openCheck:undefined}).openCheck,undefined)
   assert.equal(view({...data,openCheck:'untrusted'}).openCheck,'unclassified')
   const offline=await refresh(b,data,when(8),async()=>new Response(null,{status:503}))
   assert.equal(view(offline).openCheck,undefined)
   assert.equal(view((await read(b,page,offline,when(16))).data).openCheck,undefined)
  }
 }
})

test('an open grid may pad or quote its single class, never infer an empty or hidden section',async()=>{
 const original='<section class="evo_bids_group_open">'
 for(const b of [oh,or]){
  const html=grid(b,a,other)
  const saved=(await read(b,html)).data
  for(const tag of ['<section class=" evo_bids_group_open\t ">',"<section class='   evo_bids_group_open '>", "<section class='evo_bids_group_open'>",'<section\n class = "evo_bids_group_open"  >']){
   const refreshed=await read(b,html.replace(original,tag),saved,next)
   assert.equal(refreshed.data.checked,next)
   assert.deepEqual(refreshed.data.items,saved.items)
   for(const bad of [html+tag,html+tag.replace('class','hidden class'),html.replace(original,tag.replace('class','hidden class')),
    html.replace(original,tag.replace('_open','_open excluded')),html.replace(original,''),
    html.replace(original,tag).replace('selected>Open','selected>Closed'),
    html.replace(original,tag).replace('count">2','count">1'),grid(b).replace(original,tag)]){
    const held=await read(b,bad,saved,next)
    assert.equal(held.data.failure,'layout')
    assert.equal(held.data.checked,now)
    assert.deepEqual(held.data.items,saved.items)
    assert.equal(held.rows,undefined)
   }
  }
 }
})
