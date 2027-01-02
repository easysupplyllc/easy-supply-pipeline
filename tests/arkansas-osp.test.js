import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh} from '../src/network.js'
import {plan} from '../src/work.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {register} from '../src/register.js'
const board=slots.find(x=>x.key==='arosp')
const at='2027-01-05T02:47:54.000Z',later='2027-01-05T10:47:54.000Z'
const page=body=>'<table><thead>Status RFP Name Description Posting Date Response Deadline Department Details</thead><tbody>'+body+'</tbody></table>'
const link='<a href="https://portal.us.bn.cloud.ariba.com/dashboard/public/appext/comsapsbncdiscoveryui#/RfxEvent/preview/1234567890?anId=ANONYMOUS">View</a>'
const row='<tr>'+['publish','SP-27-123-IFB Printed pens','100 cases private@example.org','12/14/2026','1/20/2027','Test agency',link].map(x=>'<td>'+x+'</td>').join('')+'</tr>'
const second=row.replace('-123-','-456-').replace('1234567890','1234567891').replace('Printed pens','Drainage study')
async function run(body,prior,time=at){
 let dir
 const data=await refresh(board,prior??{items:[],read:0},time,async(url,opt)=>{
  assert.equal(url,board.url)
  assert.equal(opt.redirect,'manual')
  return body===null?new Response(null,{status:403}):new Response(body)
 },rows=>dir=register(rows,null,time))
 const source=combine([{...board,...data}],Date.parse(time),true)
 const jobs=async(receipts={})=>(await plan(source,{records:[]},[],[],time,receipts)).jobs
 return {data,dir,jobs,current:jurisdictionReport(source,'AR').totals.currentStatePortals}
}
test('Arkansas repeated previews produce one screen and private description edits renew just that screen',async()=>{
 const x=await run(page(row+second+row))
 assert.equal(x.current,1)
 assert.equal(x.data.read,2)
 assert.deepEqual(x.dir.rows.map(r=>r[5]),[1,0])
 const jobs=await x.jobs()
 assert.deepEqual(jobs.map(j=>[j.id,j.type]),[['SP-27-123-IFB','screen']])
 assert.doesNotMatch(JSON.stringify([x,jobs]),/100 cases|private@example/)
 const done={[jobs[0].key]:'2027-01-06T00:00:00.000Z'}
 for(const edit of [false,true]){
  const y=await run(page(second+(edit?row.replace('100 cases','110 cases'):row)),x.data,later)
  assert.equal((await y.jobs(done)).length,+edit)
 }
})
test('Arkansas rejects an incomplete table, ambiguous event or invisible response and freezes new screens during outages',async()=>{
 const x=await run(page(row))
 const bad=[row.replace('1234567890','1234567891'),row.replace('100 cases','120 cases'),second.replace('1234567891','1234567890'),
  second.slice(0,-5),second.replace('href=','data-href='),second.replace('</a>', '</a>'+link),
  second.replace('<tr>','<tr hidden>'),second.replace('Drainage study','<del>Drainage study</del>'),
  second.replace('<td>1/20','<td hidden>1/20'),second.replace('1/20/2027','1/20/2027 1/21/2027'),
  second.replace('12/14/2026','1/21/2027'),second.replace('</td>','</td>Cancelled')]
 for(const html of [null,'<template>'+page(row)+'</template>','<!--'+page(row)+'-->',...bad.flatMap(s=>[page(row+s),page(s+row)])]){
  const y=await run(html,x.data,later)
  assert.equal(y.current,0)
  assert.deepEqual(y.data.items,x.data.items)
  assert.equal(y.data.checked,at)
  assert.equal(y.dir,undefined)
  assert.deepEqual(await y.jobs(),[])
 }
})
