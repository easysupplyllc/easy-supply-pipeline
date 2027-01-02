import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {portalWindow} from '../scripts/portal-window.mjs'

const board=slots.find(x=>x.key==='in'),id='000900000001234'
const time=n=>new Date(Date.UTC(2027,0,1,6+8*n,47)).toISOString()
const link='<a href="/idoa/proc/solicitations/files/'+id+'.zip">Bid Documents</a>'
const row='<tr><td>Printed tote bags<br>'+link+'</td><td>Revenue</td><td>'+id+
 '</td><td>Delivery in 60 days. sample@example.org</td><td>1/26/2027 2:15:00PM EST</td><td>Contact Name</td></tr>'
const other=row.replaceAll(id,'000900000001235').replace('Printed tote bags','Ditch repair')
const html=rows=>'<table id="events-table"><thead><tr><th>Event Name</th><th>Agency</th><th>Event ID</th>'+
 '<th>Event Description</th><th>Response Due By</th><th>Contact</th></tr></thead>'+rows+'</table>'
async function read(n,body,prior={items:[],read:0}){
 let dir
 const at=time(n)
 const data=await refresh(board,prior,at,async(url,opt)=>{
  assert.equal(url,board.url)
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return new Response(html(body))
 },rows=>dir=register(rows,null,at))
 const source=combine([{...board,...data}],Date.parse(at),true)[0]
 const jobs=async(receipts={},records=[])=>(await plan([source],{records:[]},[],records,at,receipts)).jobs.filter(j=>j.feed==='in')
 return {data,dir,source,jobs}
}

test('IDOA rejects conflicting requirements or ambiguous file associations before either projection',async()=>{
 const first=await read(0,row+other)
 for(const bad of [row.replace('60 days','10 days'),row.replace(link,link+'<a href="/idoa/proc/solicitations/files/123.zip"></a>'),
  row.replace(link,'<a href="/idoa/proc/solicitations/files/123.zip">Attachments</a>')]){
  for(const body of [bad+row,row+bad]){
   const failed=await read(1,body,first.data)
   assert.equal(failed.data.failure,'layout')
   assert.equal(failed.dir,undefined)
   assert.deepEqual(failed.data.items,first.data.items)
   assert.equal(failed.data.checked,time(0))
  }
 }
})
test('IDOA description, agency and document availability edits renew one screen, including reversions',async()=>{
 const first=await read(0,row+other)
 const [job]=await first.jobs()
 assert.equal(job.type,'screen')
 const receipt={[job.key]:time(15)}
 const next=await read(1,other+row.replace('Contact Name','New Contact').replace('60 days','60   days')+row,first.data)
 assert.equal(next.data.read,2)
 assert.equal((await next.jobs(receipt)).length,0)
 assert.deepEqual(next.data.changes,first.data.changes)
 for(const changed of [row.replace('60 days','10 days'),row.replace(link,''),row.replace('Revenue','Administration')]){
  const edit=await read(2,changed+other,next.data)
  assert.deepEqual(edit.data.changes[0].revised,[id])
  const directory=register(parseBoard(board,html(changed+other),true).items,next.dir,time(2))
  assert.equal(directory.rows.filter(r=>r[0]===id).length,1)
  assert.equal(edit.data.missing.items.length,0)
  const tasks=await edit.jobs(receipt)
  assert.equal(tasks.length,1)
  assert.notEqual(tasks[0].key,job.key)
  assert.match(tasks[0].note,/listing changed/i)
  assert.doesNotMatch(JSON.stringify([edit.data,edit.dir,tasks]),/example.org|days|Contact Name|\.zip|Delivery in/)
  const held={...receipt,[tasks[0].key]:time(15)}
  const stable=await read(3,changed+changed,edit.data)
  assert.equal((await stable.jobs(held)).length,0)
  const restored=await read(4,row,stable.data)
  assert.equal((await restored.jobs(held)).length,1)
  const p={id:'ES-999',code:id,agency:'Revenue',due:'2027-01-26T14:15:00',links:[{url:board.url}],stage:'Research hold'}
  assert.deepEqual((await edit.jobs({},[p])).map(j=>[j.type,j.project]),[['recheck',p.id]])
  assert.equal((await edit.jobs({},[{...p,parked:true}])).length,0)
 }
})
test('first description baseline preserves receipts and requires fresh bytes for legacy validators',async()=>{
 const legacy=parseBoard(board,html(row))
 const prior={...legacy,checked:time(0),attempted:time(0),downloaded:time(0),filterVersion:2,etag:'"old"'}
 const [old]= (await plan(combine([{...board,...prior}],Date.parse(time(0))),{records:[]},[],[],time(0),{})).jobs
 const now=await read(1,row,prior)
 assert.equal(now.data.failure,undefined)
 assert.equal(now.data.changes.length,0)
 assert.equal((await now.jobs({[old.key]:time(15)})).length,0)
 assert.match(now.data.items[0].idoaDigest,/^[a-f0-9]{64}$/)
})
test('IDOA duplicate and filtered counts agree with the public directory and product matches',async()=>{
 const {source,dir}=await read(0,row+row+other+other.replaceAll('1235','1236').replace('Ditch repair','RFI repairs'))
 const block={key:'in',name:board.name,state:'IN',initial:false,stale:false,...dir}
 source.matches=source.items.length
 const audit=()=>portalWindow(jurisdictionReport([source]),{version:1,blocks:[block]},[source],{sources:[]},time(0))
 assert.deepEqual(audit().eventGrids,[{key:'in',status:'checked',checked:time(0),retrieval:'downloaded',
  uniqueEvents:3,repeatedEvents:1,filtered:1,listed:2,matches:1}])
 for(const [index,value] of [[0,id],[4,board.url+'x'],[5,1],[8,'12:00 PM']]){
  const saved=dir.rows[1]
  dir.rows[1]=saved.with(index,value)
  assert.throws(audit)
  dir.rows[1]=saved
 }
})

test('IDOA ignores inactive copies, rejects hidden deadlines and verifies each column separately',async()=>{
 const first=await read(0,row+other)
 const phantom=row.replaceAll(id,'000900000009999')
 const visible=await read(1,'<!--'+phantom+'-->'+row+'<script>'+phantom+'</script>'+other,first.data)
 assert.equal(visible.data.read,2)
 assert.deepEqual(visible.dir.rows,first.dir.rows)
 assert.deepEqual((await visible.jobs()).map(j=>j.key),(await first.jobs()).map(j=>j.key))
 const grid=html(row)
 for(const broken of ['<!--'+grid+'-->','<template>'+grid+'</template>',grid.replace('<table','<table hidden'),
  grid.replace('<th>Agency</th><th>Event ID','<th>Agency Event ID'),
  grid.replace('<td>1/26','<td hidden>1/26'),grid.replace('<td>Revenue','<td style="display: none">Revenue'),
  grid.replace('Revenue','<del>Revenue</del>'),grid.replace('Revenue','Revenue</td><td hidden>')]){
  assert.throws(()=>parseBoard(board,broken),/layout/)
 }
})
