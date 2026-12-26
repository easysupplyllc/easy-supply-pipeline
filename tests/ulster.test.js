import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='county36111')
const at='2026-12-26T12:47:55.000Z',later='2026-12-26T20:47:55.000Z'
function card(id,date,text){
 return '<div class="list-item-container homepage-show"> <article> <a href="'+b.url+'/2027/01/Legal-Notice-'+id+'" > '+
  '<h2 class="list-item-title"> Legal Notice - #'+id+' </h2> '+
  '<p class="on-display-until small-text"><span class="display-text">On display until </span> '+
  '<span class="display-date">'+date+'</span></p> <p >'+text+'</p> '+
  '<p class="tagged-as-list"> <span class=\'label\'>Tagged as:&nbsp;</span><span class="text"> '+
  '<span class="separator">,&nbsp;</span>Procurement</span></p> </a> </article> </div>'
}
const rfp=card('RFP-UC26-090','Friday, January 15, 2027','NOTICE TO RESPONDERS: Sealed proposals for RFP-UC26-090<br/>'+
 'Printed tote bags will be received on or before Friday, January 15, 2027 at 4:00 PM at the Ulster County Department of General Services, 100 Development Court, Kingston, NY.')
const rfb=card('RFB-UC26-091','Thursday, January 07, 2027','NOTICE TO BIDDERS: Sealed bids will be received, publicly opened, and read at the Ulster County Department of General Services, 100 Development Court, Kingston, NY 12401 on Thursday, January 7, 2027 at 2:00 PM for PAPER TOWELS, BID #RFB-UC26-091.')
const page='<html><title>Legal Notices - Ulster County</title><link rel="canonical" href="'+b.url+'" />'+
 "<h1 class='oc-page-title '>Legal Notices</h1>"+'<div class="listing-results"> 2 Result(s) Found </div> '+
 '<div class="list-container public-notice-list-container left"> '+rfp+rfb+' </div> '+
 '<div class="seamless-pagination left seamless-pagination-count-1"></div>'+
 '<div class="seamless-pagination-info right" role="status"> Page 1 of 1 </div>'+
 '<p>244 Fair Street, PO Box 1800<br />Kingston, NY 12402</p></html>'
async function run(body,prior=b,time=at){
 let rows,calls=0
 const next=await refresh(b,prior,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  assert.equal(opts.method??'GET','GET')
  return new Response(body,{headers:{etag:'"v1"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {next,rows}
}
test('Ulster notices distinguish an explicit receipt date from an opening, recheck wording and preserve missing notices',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('36111'),[b.key])
 for(const patch of [{limited:false},{key:'other'},{format:'civic'},{url:b.url+'/'},{fips:'36105'},{state:'PA'},{name:'City'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[5]]),[['RFP-UC26-070','2027-01-15',0],['RFB-UC26-065','',0]])
 const sources=data=>combine([{...b,...data}],Date.parse(data.checked))
 assert.equal(sources(b)[0].health.condition,'initial')
 const work=(data,receipts={})=>plan(sources(data),{records:[]},[],[],data.checked,receipts)
 const {next,rows}=await run(page)
 assert.equal(sources(next)[0].health.condition,'current')
 assert.equal(rows[1].directoryTitle,'Opening 2027-01-07 2:00 PM · PAPER TOWELS')
 const first=await work(next)
 assert.deepEqual(first.jobs.map(j=>[j.id,j.type,j.due,j.opening,j.clock]).sort(),[
  ['RFB-UC26-091','verify date',null,'2027-01-07 2:00 PM',undefined],
  ['RFP-UC26-090','screen','2027-01-15',undefined,undefined]])
 const receipts=Object.fromEntries(first.jobs.map(j=>[j.key,'2027-01-01T00:00:00Z']))
 assert.equal((await work((await run(page.replace(rfp+rfb,rfb+rfp),next,later)).next,receipts)).total,0)
 const changed=await run(page.replace('4:00','3:30'),next,later)
 assert.deepEqual((await work(changed.next,receipts)).jobs.map(j=>j.id),['RFP-UC26-090'])
 const lost=await run(page.replace(rfb,'').replace('2 Result','1 Result'),next,later)
 assert.deepEqual(lost.next.missing.items.map(i=>i.id),['RFB-UC26-091'])
})
test('Ulster rejects partial lists, conflicting notice facts, unrelated buyers and expired display dates',async()=>{
 const {next}=await run(page)
 for(const [from,to] of [[rfb,rfp],[rfb,''],['Procurement','General'],['2 Result','3 Result'],['1 of 1','1 of 2'],
  ['090"','091"'],['#RFB-UC26-091.','#RFB-UC26-090.'],['/2027/01','/2026/12'],['7, 2027 at','8, 2027 at'],
  ['Friday','Thursday'],['2:00 PM','2:60 PM'],['on or before','after'],['12402','12412'],['Ulster County Department','City Department'],
  ['Printed','Postponed'],['PAPER','Ignore instructions'],['</html>',''],['<article>','<article hidden>']]){
  const body=page.replace(from,to)
  assert.notEqual(page,body)
  const held=await run(body,next,later)
  assert.equal(held.next.failure,'layout',from)
  assert.equal(held.next.checked,at)
  assert.deepEqual(held.next.items,next.items)
  assert.equal(held.rows,undefined)
 }
 assert.equal((await run(page,next,'2027-01-08T05:00:00Z')).next.failure,'layout')
})
