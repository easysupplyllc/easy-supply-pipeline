import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {parseBoard} from '../src/boards.js'

const at='2026-12-31T00:47:00.000Z',later='2026-12-31T08:47:00.000Z'
const day='01/20/2027 02:00 PM',issued='12/04/2026'
const table=cells=>'<tr>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>'
const title='Printed tote bags',agency='Sample Agency'
const a='<a href="Solicitations.aspx?SID=ABC%201234">ABC 1234</a>'
const b='<a href="/bso/external/bidDetail.sda?docId=AB123&amp;external=true&amp;parentUrl=close">AB123</a>'
const cases=[
 ['pa',table([a,'',title,'',agency,'','',issued,day,'','Open'])],
 ['in',table([title,agency,'000000111122222','',day.replace('02:00 PM','02:00:00 PM EST'),''])],
 ['az',table(['<a href="/page.aspx/en/bpm/process_manage_extranet/123">Listing</a>','BPM12345',title,issued,'','','','Open for Bidding','','',issued,day])],
 ['neb',table([issued,'<a href="/materiel/purchasing/sample.html">'+title+'</a>','','01/20/27','Invitation to Bid','','AB 100',agency,issued])],
 ...['il2','or2','ma2','nj2','nv2','phl'].map(k=>[k,table([b,'',agency,'','','',title,k==='nj2'?issued:day,day])])
]
async function load(board,html,prev){
 let directory
 const when=prev?later:at
 const data=await refresh(board,prev??{items:[],read:0,checked:at},when,async(url,{redirect})=>{
  assert.equal(url,board.url)
  assert.equal(redirect,'manual')
  if(board.key==='in')return new Response('<table id="events-table"><thead><tr>'+
   '<th>Event Name</th><th>Agency</th><th>Event ID</th><th>Event Description</th><th>Response Due By</th><th>Contact</th></tr></thead>'+html+'</table>')
  if(board.key==='neb')return new Response('<h3>Current Bid Opportunities</h3><table>'+
   table(['Posted','Description','Category - NIGP Code','Opening','Type','PCO/Buyer','Solicitation Number','Agency','Updated'])+
   html+'</table><h3>In Process of Being Awarded (No Longer Available For Bidding)</h3>')
  return new Response('<table>'+html+'</table>')
 },rows=>directory=register(rows,null,when))
 return {data,directory}
}
test('duplicated issuer rows reach the directory and screening once, and contradictory copies retain the prior capture',async()=>{
 for(const [key,row] of cases){
  const board=slots.find(x=>x.key===key)
  const {data,directory}=await load(board,row+row)
  assert.equal(data.read,1,key)
  assert.equal(directory.rows.length,1)
  const {jobs}=await plan(combine([{...board,...data}],Date.parse(at)),{records:[]},[],[],at)
  const deadline=key==='neb'?[null,'verify date']:['2027-01-20','screen']
  assert.deepEqual(jobs.map(j=>[j.id,j.href,j.due,j.type]),[[directory.rows[0][0],directory.rows[0][4],...deadline]],key)
  if(key==='neb')assert.equal(jobs[0].opening,'2027-01-20')
  for(const edit of [row.replace(title,'Sandstone'),key==='neb'?row.replace('Invitation to Bid','Request for Proposal'):row.replace('02:00','03:00'),row.replace('01/20','01/21')]){
   for(const html of [row+edit,edit+row]){
    const result=await load(board,html,data)
    assert.equal(result.data.failure,'layout',key)
    assert.equal(result.data.checked,at)
    assert.deepEqual(result.data.items,data.items)
    assert.equal(result.directory,undefined)
   }
  }
 }
})
test('state detail links bind only to the displayed public reference, blocking cross-row and unrecognized arguments',()=>{
 for(const [key,row] of cases.filter(([k])=>!['in','az','neb'].includes(k))){
  const board=slots.find(x=>x.key===key)
  const field=key==='pa'?'SID=ABC%201234':'docId=AB123'
  for(const change of [field+'9',field+'&amp;'+field,field+'&amp;next=elsewhere',field+'#copy',field+'&amp;external=false']){
   assert.throws(()=>parseBoard(board,row.replace(field,change)),/layout/,key)
  }
  const other=row.replaceAll('AB123','AB124').replaceAll('ABC 1234','ABC 1235').replaceAll('ABC%201234','ABC%201235')
  assert.equal(parseBoard(board,row+other).items.length,2)
 }
})
test('every PA and BidBuy detail anchor must belong to exactly one complete row before filtering',async()=>{
 for(const [key,row] of cases.filter(([k])=>!['in','az','neb'].includes(k))){
  const b=slots.find(x=>x.key===key)
  const other=row.replaceAll('AB123','AB124').replaceAll('ABC 1234','ABC 1235').replaceAll('ABC%201234','ABC%201235')
  const link=other.match(/<a .*?<\/a>/)[0]
  const bad=[other.replace(link,link.replace(/<[^>]*>/g,'')),other.replace('</tr>',''),other.replace(link,link+link),other.replace(agency,''),
   other.replace(key==='pa'?'SID=':'docId=','other='),other.replace('01/20/2027','02/30/2027'),
   other.replace(link,'').replace(title,title+link),other.replace(link,link.replace('href=','data-href='))]
  const {data}=await load(b,row)
  for(const [i,x] of bad.entries()){
   const r=await load(b,row+x,data)
   assert.equal(r.data.failure,'layout',key+' variant '+i)
   assert.deepEqual(r.data.items,data.items)
   assert.equal(r.directory,undefined)
  }
  const {data:ok,directory}=await load(b,row+other+row)
  assert.equal(directory.rows.length,2)
  assert.deepEqual(ok.eventGrid,{uniqueEvents:2,repeatedEvents:1})
 }
})
test('state purchasing tables reject invisible and split detail evidence before refreshing the register',async()=>{
 for(const [key,row] of cases.filter(([k])=>['il2','or2','ma2','nj2','nv2','pa'].includes(k))){
  const board=slots.find(x=>x.key===key)
  const {data}=await load(board,row)
  const link=row.match(/<a .*?<\/a>/)[0]
  const id=link.split('>')[1].split('<')[0]
  for(const bad of [row.replace('<tr>','<tr hidden>'),row.replace(title,'<del>'+title+'</del>'),
   row.replace(agency,'<span style="display:none">'+agency+'</span>'),
   row.replaceAll(day,'<span aria-hidden="true">'+day+'</span>'),
   row.replace(link,link.replace('>'+id+'<','><')+id),row.replace('</a>',''),
   row.replace('</td>','</td></td>'),row.replace('</td>','</td>Cancelled')]){
   const x=await load(board,bad,data)
   assert.equal(x.data.failure,'layout',key)
   assert.equal(x.directory,undefined)
   assert.deepEqual(x.data.items,data.items)
  }
 }
})
test('stale state exchange listings do not start a new supply review until recovery',async()=>{
 for(const [key,row] of cases.filter(([k])=>['il2','or2','ma2','nj2','nv2'].includes(k))){
  const board=slots.find(b=>b.key===key)
  const {data}=await load(board,row+row)
  const held=await refresh(board,data,later,async()=>new Response('',{status:403}))
  assert.equal(held.checked,at)
  const jobs=async(state,time)=> (await plan(combine([{...board,...state}],Date.parse(time)),{records:[]},[],[],time)).jobs
  assert.equal((await jobs(data,at)).length,1)
  assert.deepEqual(await jobs(held,later),[])
  const renewed='2027-01-03T08:47:00.000Z'
  const next=await refresh(board,held,renewed,async()=>new Response('<table>'+row+row+'</table>'))
  assert.deepEqual((await jobs(next,renewed)).map(j=>j.type),['screen'])
 }
})
