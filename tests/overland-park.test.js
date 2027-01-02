import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed,dueAt,combine} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='opks'),now='2027-01-02T01:47:54.000Z',next='2027-01-02T17:47:54.000Z'
const widget='36e4cb9c-0337-4860-ac85-d3742f2392d4'
const card=(n=1,title='BID - Printed Tote Bags',stamp='Jan. 5, 2027 at 2 p.m.')=>{
 const id='aaaa0000-aaaa-4000-aaaa-00000000000'+n
 return '<div data-id="'+id+'" data-testid="contentItem"><h2 class="widgetTitle">'+
  '<a id="content-item-title-'+widget+'-'+id+'" href="?contentId='+id+'" rel="noreferrer">'+
  '<div class="cp-fieldWrapper">'+title+'</div></a></h2><div class="widgetMeta contentItem-secondary">'+
  '<div class="cp-fieldWrapper">'+stamp+'</div></div><div class="widgetDesc"><p>'+
  '<a href="https://example.org/file">'+title+'</a></p><p>Contact: hidden@example.org</p></div></div>'
}
const page=cards=>'<html><title>Bids and Proposals | Overland Park, KS - Official Website</title>'+
 '<h1 id="versionHeadLine" class="headline">Bids and Proposals</h1>The City advertises for bids online'+
 '<div id="widget'+widget+'" class="cp-format--event ">'+cards+'</div><div id="interiorContentContainer3TS"></div></html>'
const other=card(2,'RFP - Engineering Services','March 2, 2027 at 11:30 a.m.')
async function load(body,prior=b,when=now){
 let block
 const data=await refresh(b,prior,when,async(url,options)=>{
  assert.equal(url,b.url)
  assert.equal(options.method||'GET','GET')
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(body,{headers:{etag:'"op"'}})
 },rows=>block=register(rows,null,when))
 return {data,block,source:combine([{...b,...data}],Date.parse(when))[0]}
}
const jobs=async(s,at=now,r={})=>(await plan([s],{records:[]},[],[],at,r)).jobs
test('Kansas municipal calendar keeps existing capacity and gives no statewide, county or seed credit',async()=>{
 const partner=slots.find(x=>x.key==='city274')
 assert.equal(partner.shard,b.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(b,i)+ +dueAt(partner,i),+(i%8===1))
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(countyCode(b),undefined)
 const seed=boardSeed.opks
 assert.equal(seed.rows.length,2)
 assert.ok(seed.rows.every(r=>!r[3]&&!r[5]&&r[4]===b.url+'?contentId='+r[0].slice(3)))
 const {data,source}=await load(page(card()))
 assert.equal(jurisdictionReport([source]).totals.currentStatePortals,0)
 assert.deepEqual(await jobs(combine([{...b,items:data.items}],Date.parse(now))[0]),[])
})
test('one date verification per posting, renewed on calendar or document edits, no external routes',async()=>{
 const a=await load(page(card()+other+card()))
 assert.equal(a.data.read,2)
 assert.equal(a.block.rows.length,2)
 assert.equal(a.block.rows[0][1],'Listed 2027-01-05 2:00 PM · BID - Printed Tote Bags')
 const found=await jobs(a.source)
 assert.deepEqual(found.map(j=>j.type),['verify date'])
 assert.match(found[0].note,/2027-01-05 2:00 PM/)
 assert.doesNotMatch(JSON.stringify([a,found]),/example.org/)
 const held={[found[0].key]:'2027-01-12T00:00:00Z'}
 const repeat=await load(page(other+card().replace('hidden','new')),a.data,next)
 assert.deepEqual(await jobs(repeat.source,next,held),[])
 for(const row of [card().replace('2 p.m.','3 p.m.'),card().replace('/file','/new')]){
  const changed=await load(page(row+other),a.data,next)
  assert.equal((await jobs(changed.source,next,held)).length,1)
 }
 const end='2027-01-06T05:59:59.000Z'
 const late=await load(page(card()+other),a.data,end)
 assert.equal((await jobs(late.source,end)).length,1)
 assert.equal((await jobs(late.source,'2027-01-06T06:00:00Z')).length,0)
})
test('reject missing or conflicting cards as a unit and keep the prior register',async()=>{
 const a=await load(page(card()+other))
 for(const bad of [page(''),page(card()).slice(0,-8),page(card()+card().replace('2 p.m.','5 p.m.')),
  page(card()+card(2)),page(card().replace('?contentId=a','?contentId=b')),
  page(card().replace('Jan. 5','Feb. 29')),page(card().replace('2 p.m.','13 p.m.')),
  page(card().replace('Printed','Other')),page(card().replace('Printed','user@example.org')),
  page(card()+other.replace('widgetMeta','missing')),page(card()).replace('Official Website','Login')]){
  const x=await load(bad,a.data,next)
  assert.equal(x.data.failure,'layout')
  assert.equal(x.data.checked,now)
  assert.deepEqual(x.data.items,a.data.items)
  assert.equal(x.block,undefined)
  assert.deepEqual(await jobs(x.source,next),[])
 }
})
