import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,refresh,combine} from '../src/network.js'
import {countyFeeds,jurisdictionReport} from '../src/jurisdictions.js'
import wave from '../src/county-wave.json' with {type:'json'}
import areas from '../src/counties.json' with {type:'json'}
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
const at='2026-12-31T08:00:00.000Z'
test('county expansion respects every tick and separates individual listings from page changes',()=>{
 verifyRotation(slots)
 const seen=new Set()
 for(const pair of wave.pairs){
  const old=slots.find(b=>b.key===pair.key),b=slots.find(x=>x.key===pair.partner)
  const k=b.fips||b.key.slice(4)
  assert.ok(areas[b.state].some(([code,n])=>code===k&&n===b.county))
  assert.ok(!seen.has(k))
  seen.add(k)
  assert.equal(old.shard,b.shard)
  for(let h=0;h<64;h++)assert.equal(+dueAt(old,h)+Number(dueAt(b,h)),Number(h%8===pair.slot))
  assert.equal(countyFeeds.has(k),b.format!=='countyPage')
 }
 assert.equal(seen.size,wave.boards.length)
 assert.ok(seen.size>=166)
})
test('a link change surfaces without generating a bid; refuse error and wrong-buyer pages',async()=>{
 const b=wave.boards.find(x=>x.format==='countyPage')
 const get=(page,prior=null)=>refresh(b,prior,at,async()=>new Response(page))
 const html='<html><title>Current bids</title><body>'+b.county+'<a href="/1.pdf?v=42">Bid packet</a></body></html>'
 const first=await get(html)
 assert.ok(first.pageHash)
 const next=await get(html.replace('42','81'),{...first,pageChanged:null})
 assert.equal(next.pageChanged,null)
 const change=await get(html.replace('1.pdf','2.pdf'),next)
 const sources=combine([{...b,...change}],Date.parse(at))
 assert.equal(jurisdictionReport(sources,b.state).countyPages.find(x=>x.code===b.key.slice(4)).changed,at)
 assert.equal((await plan(sources,{records:[]},[],[],at,{})).jobs.length,0)
 assert.ok((await get(html.replace(b.county,'Other County'))).failure)
 assert.ok((await get(html.replace('Current bids','404'))).failure)
})

test('BuyNet keeps open bids and requires matching detail routes',async()=>{
 const b=wave.boards.find(x=>x.format==='buyNet')
 const row=(n,status)=>'<tr id="body_x_grid_grd_tr_'+n+'" data-object-type="rfp" data-id="'+n+'">'+
  ['<a href="/page.aspx/en/bpm/process_manage_extranet/'+n+'">View</a>','BPM01343'+n,'RFP - Uniforms','1','1','','','12/28/2026 3:00:00 PM','2/5/2027 3:00:00 PM','',status,'','','','',''].map(c=>'<td>'+c+'</td>').join('')+'</tr>'
 const html='<html><title>View Solicitations: San Diego County BuyNet</title><body>RFx Begin Date RFx End Date<table>'+row(5,'Open')+row(6,'Cancelled')+row(7,'Closed')+'</table></body></html>'
 const get=s=>refresh(b,null,at,async()=>new Response(s))
 assert.equal((await get(html)).read,1)
 assert.ok((await get(html.replace('extranet/5','extranet/9'))).failure)
})

test('BuyNet replaces an identical California index lead only on the same deadline',async()=>{
 const b=wave.boards.find(x=>x.format==='buyNet')
 const [source]=combine([b],Date.parse(at))
 const i=source.items[0]
 const copy={...i,state:'CA',label:i.label+' ('+i.id+')',buyer:'California · verify issuer',href:'https://www.governmentcontracts.us/example'}
 const jobs=async due=>(await plan([source,{...source,key:'gc',items:[{...copy,due}]}],{records:[]},[],[],at,{})).jobs.filter(j=>j.id===i.id).map(j=>j.feed)
 assert.deepEqual(await jobs(i.due),[b.key])
 assert.ok((await jobs('2027-02-06')).includes('gc'))
})

test('Houston County requires consistent dates and county detail paths',async()=>{
 const b=wave.boards.find(x=>x.format==='houstonGA')
 const stamp=d=>'<td><span class="hidden">'+d+'</span>'+d+'</td>'
 const page='<html><title>Current Bids - Houston County</title><h3>Current Bids</h3><table class="table"><thead><tr><th>Name</th><th>Start</th><th>End</th></tr></thead><tbody><tr><td><a href="/business/current-bids.cms/245/27-06 Bags" title="View Bid Detail">27-06 Bags</a></td>'+stamp('12/22/2026 09:30 AM')+stamp('1/29/2027 02:00 PM')+'</tr></tbody></table></html>'
 const get=html=>refresh(b,null,at,async()=>new Response(html))
 const result=await get(page)
 assert.equal(result.read,1)
 assert.ok((await get(page.replace('1/29/2027','1/28/2027'))).failure)
 assert.ok((await get(page.replace('/business/','//other.example/'))).failure)
})
