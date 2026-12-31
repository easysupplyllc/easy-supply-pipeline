import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,dueAt,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {jurisdictionReport} from '../src/jurisdictions.js'

const b=slots.find(x=>x.key==='uofl')
const at='2026-12-31T19:45:00.000Z'
const root='https://university-of-louisville.public-portal.us.workdayspend.com/'
const row=(path,title)=>'<tr><td><a href="'+path+'">'+title+'</a></td><td>December 11, 2026</td>'+
 '<td>January 15, 2027 at 2:00p.m. EST</td><td><a href="mailto:example@louisville.edu">Example</a>&nbsp;</td></tr>'
const event=row(root+'bid-details/9800001','Canvas Tote Bags')
const pkg=row('https://louisville.box.com/s/'+'a'.repeat(32),'New Health Sciences Building - BP08 Lighting')
const wrap=body=>'<html><title>Invitation to Bids and Requests for Proposals | University of Louisville</title>'+
 '<link rel="canonical" href="'+b.url+'" /><main id="main" class="c-main" role="main" tabindex="-1">'+
 '<p>Below is a list of Active Invitations to Bid (Bid) and Requests for Proposals (RFP). '+
 '<a href="'+root+'" data-entity-type="external"><strong>University of Louisville Public Bids</strong></a></p>'+
 '<table><thead><tr><th>Event ID (ID# and Title)</th><th>Issue Date</th><th>Closing Date &amp; Time</th><th>Contact Person</th></tr></thead><tbody>'+
 body+'</tbody></table></main></html>'
const page=wrap(event+pkg)
test('Louisville alternates one slot without moving the other index searches',()=>{
 const peer=slots.find(x=>x.key==='gc220')
 assert.equal(peer.shard,b.shard)
 assert.equal(verifyRotation(slots).daily,2688)
 for(let t=0;t<64;t++){
  assert.equal(dueAt(b,t),t%16===9)
  assert.equal(dueAt(peer,t),t%16===1)
 }
 assert.equal(boardSeed.uofl.rows.length,4)
 assert.ok(boardSeed.uofl.rows.every(r=>r[4]===b.url&&!r[5]))
})
test('Louisville preserves non-fits on the common board and never publishes external paths or contacts',()=>{
 let dir
 const result=parseBoard(b,page,false,rows=>dir=register(rows,null,at),at)
 assert.equal(result.read,2)
 assert.deepEqual(result.items.map(i=>i.id),['Workday 9800001'])
 assert.deepEqual(dir.rows.map(r=>[r[0],r[3],r[5],r[7]]),[
  ['Workday 9800001','2027-01-15',1,'2026-12-11'],
  ['New Health Sciences Building BP08','2027-01-15',0,'2026-12-11']])
 assert.ok(dir.rows.every(r=>r[4]===b.url))
 assert.doesNotMatch(JSON.stringify([dir,result]),/@|workdayspend|box\.com|aaaaaa/)
 assert.equal(parseBoard(b,page,false,null,'2027-01-16T04:59:59Z').read,2)
 assert.throws(()=>parseBoard(b,page,false,null,'2027-01-16T05:00:00Z'),/layout/)
})
test('Louisville rejects uncertain scope, duplicates, inactive rows and layout drift',()=>{
 for(const bad of [wrap(''),wrap(event+event),wrap(pkg+pkg),...[
  ['<tr><td>','<tr hidden><td>'],['Active Invitations','Previous Invitations'],['Closing Date','Opening Date'],
  ['bid-details/9800001','login'],['bid-details/9800001','bid-details/9800001?x=1'],
  ['.box.com/','.example.org/'],['BP08','pending'],['January 15','February 29'],['2:00p.m.','13:00p.m.'],
  ['December 11, 2026','January 17, 2027'],['Canvas','Cancelled'],['Lighting','Awarded'],
  [b.url,b.url+'/other'],['</html>',''],['<main','<template><main']
 ].map(edit=>page.replace(...edit))])assert.throws(()=>parseBoard(b,bad,false,null,at),/layout/)
})
test('Louisville retains the last good capture, separates events and renews only the revised clock',async()=>{
 const html=wrap(event+event.replace('9800001','9800002')+pkg)
 async function read(content,prev,time){
  let dir,calls=0
  const next=await refresh(b,prev,time,async(url,options)=>{
   calls++
   assert.equal(url,b.url)
   assert.equal(options.method||'GET','GET')
   assert.equal(options.redirect,'manual')
   assert.deepEqual(options.headers,{})
   return new Response(content,{headers:{etag:'"same"'}})
  },rows=>dir=register(rows,null,time))
  assert.equal(calls,1)
  const sources=combine([{...b,...next}],Date.parse(time))
  const jobs=async receipts=>(await plan(sources,{records:[]},[],[],time,receipts)).jobs
  return {next,dir,sources,jobs}
 }
 const first=await read(html,null,at)
 const tasks=await first.jobs({})
 assert.equal(tasks.length,2)
 assert.ok(tasks.every(t=>t.type==='screen'&&t.href===b.url&&t.note.includes('event title')))
 const report=jurisdictionReport(first.sources,'KY')
 assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
 const block={...first.dir,key:b.key,name:b.name,state:b.state,order:0,initial:false,stale:false}
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.length,3)
 const receipts=Object.fromEntries(tasks.map(t=>[t.key,'2027-01-05T00:00:00Z']))
 const later='2027-01-01T01:47:55.000Z'
 const revision=await read(html.replace('2:00p.m.','3:00p.m.'),first.next,later)
 assert.deepEqual((await revision.jobs(receipts)).map(t=>t.id),['Workday 9800001'])
 const failed=await read(wrap(event+event),first.next,later)
 assert.equal(failed.next.failure,'layout')
 assert.deepEqual(failed.next.items,first.next.items)
 assert.equal(failed.dir,undefined)
})
