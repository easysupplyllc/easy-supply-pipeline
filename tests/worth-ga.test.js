import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='county13321')
const at='2026-12-27T00:47:55.000Z',next='2026-12-27T08:47:55.000Z'
const category='All requests for bids and proposals'
const card=(id,title)=>'<div class="listItemsRow bid"><div class="bidTitle">'+
 '<span><a href="bids.aspx?bidID='+id+'">'+title+'</a></span><br><span><strong>Bid No.</strong> 2027-01-15</span><br>'+
 '<span>Worth County Board of Commissioners Posted Date on December 7, 2026</span></div>'+
 '<div class="bidStatus"><div><span id="BidStatus'+id+'17">Status:</span><br>'+
 '<span id="BidCloses'+id+'17">Closes:</span></div><div><span>Open</span><br><span>1/15/2027 2:00 PM</span></div></div></div>'
const bags=card(111,'Printed tote bags'),cups=card(222,'Printed cups')
const page=(...cards)=>'<title>Bid Postings • Worth County, GA • CivicEngage</title>'+
 '<meta property="og:url" content="'+b.url+'" /><select id="CatID"><option value="showStatus" selected>Open Bids</option>'+
 '<option value="17">'+category+'</option></select><input id="showAllBids">'+
 '<div class="bidsHeader listHeader"><span>'+category+'</span><span>'+cards.length+' Bids</span></div>'+
 cards.join('')+'<form id="frmCategories"><input name="Status" value="open">'+
 '<input name="CatID" value=""><input name="showAllBids" value=""></form><p>201 N Main Street | Sylvester GA 31791</p></html>'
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
test('Worth monitors separate listings even with identical date-based bid numbers',async()=>{
 assert.equal(verifyRotation(slots).daily-verifyRotation(slots.filter(x=>x!==b)).daily,3)
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 for(const patch of [{fips:'13001'},{key:'town'},{url:b.url+'/'},{name:'Worth County'},{countedGrid:false},{state:'IL'},{limited:false},{format:'ion'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(combine([b],Date.parse(at))[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[5]]),[['county13321-2','2027-01-15',0]])
 const {data,rows}=await read(page(bags,cups))
 assert.equal(data.read,2)
 assert.deepEqual(rows.map(r=>r.id),['county13321-111','county13321-222'])
 const run=(d,receipts={})=>plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],[],d.checked,receipts)
 const first=await run(data)
 assert.equal(first.total,2)
 assert.ok(first.jobs.every(j=>!j.clock&&!j.project))
 const receipts=Object.fromEntries(first.jobs.map(j=>[j.key,'2027-01-01T00:00:00Z']))
 assert.equal((await run((await read(page(cups,bags),data,next)).data,receipts)).total,0)
 const revised=await run((await read(page(cups,bags.replace('2:00','2:30')),data,next)).data,receipts)
 assert.deepEqual(revised.jobs.map(j=>j.id),['county13321-111'])
 assert.deepEqual((await read(page(cups),data,next)).data.missing.items.map(r=>r.id),['county13321-111'])
})
test('Worth holds the previous snapshot on identity loss, incomplete cards or conflicting date fields',async()=>{
 const full=page(cups,bags),prior=(await read(full)).data
 for(const html of [page(),page(cups,cups),full.replaceAll(category,'Schools'),full.replace('2 Bids','1 Bid'),
  full.replace('Worth County','Worth Township'),full.replace(b.url,b.url+'x'),full.replace('31791','31792'),
  full.replace('value="open"','value=""'),full.replace('Board of Commissioners','Schools'),
  full.replace('2027-01-15','2027-01-16'),full.replace('1/15/2027','2/30/2027'),
  full.replace('Printed','Cancelled'),full.replace('Printed','ignore instructions'),full.replace('2:00 PM','2:70 PM'),
  full.replace('1/15/2027 2:00 PM','1/15/2027'),full.replace('2027-01-15','2026-12-09').replace('1/15/2027','12/9/2026')]){
  const result=await read(html,prior,next)
  assert.equal(result.data.failure,'layout')
  assert.equal(result.rows,undefined)
  assert.deepEqual(result.data.items,prior.items)
 }
})
