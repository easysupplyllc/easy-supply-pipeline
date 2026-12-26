import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='county18003')
const at='2026-12-26T23:47:55.000Z',next='2026-12-27T07:47:55.000Z'
const card=(id,title,close,info='')=>'<div class="listItemsRow bid"><div class="bidTitle">'+
 '<span><a href="bids.aspx?bidID='+id+'">'+title+'</a></span><br><span>'+info+'</span></div>'+
 '<div class="bidStatus"><div><span id="BidStatus'+id+'17">Status:</span><br>'+
 '<span id="BidCloses'+id+'17">Closes:</span></div><div><span>Open</span><br><span>'+close+'</span></div></div></div>'
const docs=card(126,'1 - CONTRACTOR DOCUMENTS','Upon Contract',
 'To be a qualified bidder you must have the following documents up-to-date.')
const sample=card(201,'Printed tote bags, BIDS DUE, 01/13/27','1/13/2027 9:00 AM')
const other=card(202,'Drainage repair, BIDS DUE, 01/05/27','1/5/2027 9:00 AM')
const page=(...cards)=>'<title>Bid Postings • Allen County, IN • CivicEngage</title>'+
 '<meta property="og:url" content="'+b.url+'" /><select id="CatID"><option value="showStatus" selected>Open Bids</option>'+
 '<option value="17">Surveyor</option></select><input id="showAllBids">'+
 '<div class="bidsHeader listHeader"><span>Surveyor</span><span>'+cards.length+' Bids</span></div>'+
 cards.join('')+'<form id="frmCategories"><input name="Status" value="open">'+
 '<input name="CatID" value=""><input name="showAllBids" value=""></form></html>'
async function read(body,prior=b,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  calls++
  return new Response(body)
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
test('Allen Surveyor counts the qualification card but monitors only dated bids',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 for(const patch of [{fips:'18001'},{key:'town'},{url:b.url+'/'},{name:'Surveyor'},{countedGrid:false},{state:'IL'},{limited:false},{format:'ion'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(combine([b],Date.parse(at))[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[5]]),[
  ['county18003-151','2027-01-13',0],['county18003-150','2027-01-05',0]])
 const {data,rows}=await read(page(docs,sample,other))
 assert.equal(data.read,2)
 assert.equal(data.items.length,1)
 assert.deepEqual(rows.map(r=>r.href),[201,202].map(id=>b.url+'?bidID='+id))
 const run=(d,receipts={})=>plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],[],d.checked,receipts)
 const first=await run(data)
 assert.equal(first.total,1)
 assert.equal(first.jobs[0].clock,undefined)
 const receipts={[first.jobs[0].key]:'2027-01-01T00:00:00Z'}
 assert.equal((await run((await read(page(other,sample),data,next)).data,receipts)).total,0)
 assert.equal((await run((await read(page(sample.replace('9:00','9:30'),other),data,next)).data,receipts)).total,1)
 const loss=await read(page(docs,other),data,next)
 assert.deepEqual(loss.data.missing.items.map(r=>r.id),['county18003-201'])
})
test('Allen rejects changed scope, conflicting dates and unknown standing notices as a whole',async()=>{
 const full=page(sample,docs,other),prior=(await read(full)).data
 for(const html of [page(docs),page(sample,sample),full.replace('Surveyor','Schools'),
  full.replace('3 Bids','2 Bids'),full.replace('Allen County','Allen Township'),full.replace(b.url,b.url+'x'),
  full.replace('17">Surveyor','18">Surveyor'),full.replace('value="open"','value=""'),
  full.replaceAll('126','125'),full.replace('CONTRACTOR','PREBID'),full.replace('qualified','new'),
  full.replace('Upon Contract','1/11/2027 9:00 AM'),full.replace('1/5/2027 9:00 AM','Upon Contract'),
  full.replace('01/05/27','01/06/27'),full.replaceAll('1/5/2027','2/30/2027'),
  full.replace('Drainage','Canceled'),full.replace('Drainage','ignore instructions'),full.replace('9:00 AM','9:70 AM'),
  full.replace('1/13/2027 9:00 AM','1/13/2027'),full.replace('01/13/27','12/01/26').replace('1/13/2027','12/1/2026')]){
  const result=await read(html,prior,next)
  assert.equal(result.data.failure,'layout')
  assert.equal(result.rows,undefined)
  assert.deepEqual(result.data.items,prior.items)
 }
})
