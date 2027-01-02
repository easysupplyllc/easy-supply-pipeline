import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {portalWindow} from '../scripts/portal-window.mjs'

const b=slots.find(x=>x.key==='az')
const at='2027-01-02T00:47:55.000Z',later='2027-01-02T08:47:55.000Z'
const path='/page.aspx/en/bpm/process_manage_extranet/'
function row(n,id,title,status='Open for Bidding'){
 const cells=['<a href="'+path+n+'">View</a>',id,title,'12/15/2026','','','',status,'','','12/28/2026','1/21/2027 2:00:00 PM']
 return '<tr id="body_x_grid_grd_tr_'+n+'" data-object-type="rfp" data-id="'+n+'">'+cells.map(s=>'<td>'+s+'</td>').join('')+'</tr>'
}
const a=row(101,'BPM000111','Printed Tote Bags'),other=row(102,'BPM000222','Water Pumps')
async function run(body,prev,when=at){
 let dir
 const data=await refresh(b,prev??{checked:at,items:[],read:0},when,async(url,options)=>{
  assert.equal(url,b.url)
  assert.equal(options.redirect,'manual')
  return new Response('<table>'+body+'</table>')
 },rows=>dir=register(rows,null,when))
 return {dir,data,source:combine([{...b,...data}],Date.parse(when),true)[0]}
}
test('Arizona never shares an issuer route between distinct public codes, even across status changes',()=>{
 for(const html of [row(101,'BPM000333','Water Pumps'),a.replace('Open for Bidding','Closed'),
  a.replace('data-id="101"','data-id="102"'),a.replace('tr_101','tr_102'),
  a.replace(path+'101',path+'102'),a.replace(path,path+'../'),a.replace(path+'101',path+'101?other=1'),
  a.replace('</a>','</a><a href="'+path+'102">Other</a>')]){
  for(const pair of [a+html,html+a])assert.throws(()=>parseBoard(b,pair),/layout/)
 }
})
test('incomplete Arizona captures retain the last register and do not count as working discovery',async()=>{
 const good=await run(a+other)
 for(const bad of [other.slice(0,-5),other.replace('1/21/2027','2/29/2027'),other.replace('12/15/2026','1/22/2027'),
  other.replace(path,'/missing/'),other.replace('BPM000222',''),other.replace('Open for Bidding',''),
  other.replace('<td>1/21/2027 2:00:00 PM</td>',''),other.replace('BPM000222','BPM000111')]){
  const failed=await run(a+bad,good.data,later)
  assert.equal(failed.data.failure,'layout')
  assert.equal(failed.data.checked,at)
  assert.deepEqual(failed.data.items,good.data.items)
  assert.equal(failed.dir,undefined)
  assert.equal(jurisdictionReport([failed.source]).totals.currentStatePortals,0)
 }
})
test('Arizona deduplicates both outputs before classification, renews time edits and verifies route counts',async()=>{
 const {dir,data,source}=await run(a+other+a+row(100,'BPM000111','Older round','Closed'))
 assert.deepEqual(dir.rows.map(r=>[r[0],r[5]]),[['BPM000111',1],['BPM000222',0]])
 assert.equal(source.portalCapture.uniqueEvents,2)
 assert.equal(source.portalCapture.repeatedEvents,1)
 const block={...dir,key:b.key,name:b.name,state:b.state,initial:false,stale:false}
 source.matches=source.items.length
 const audit=(rows=dir.rows,s=source)=>portalWindow(jurisdictionReport([s]),{version:1,blocks:[{...block,rows}]},[s],{sources:[]},at)
 assert.equal(audit().eventGrids[0].matches,1)
 assert.throws(()=>audit([dir.rows[0],dir.rows[1].with(4,dir.rows[0][4])]))
 assert.throws(()=>audit(dir.rows,{...source,matches:2}))
 const review=(s,r={})=>plan([s],{records:[]},[],[],s.checked,r)
 const {jobs}=await review(source)
 assert.deepEqual(jobs.map(j=>[j.id,j.type,j.href]),[['BPM000111','screen',dir.rows[0][4]]])
 const prior={[jobs[0].key]:'2027-01-03T00:00:00.000Z'}
 const same=await run(other+a,data,later)
 assert.deepEqual((await review(same.source,prior)).jobs,[])
 const edit=await run(other+a.replace('2:00:00','3:00:00'),data,later)
 assert.equal((await review(edit.source,prior)).jobs.length,1)
})
test('Arizona distinguishes decorative controls from hidden records and reports bounded parser reasons',async()=>{
 const decorated=a.replace('View','<i aria-hidden="true"></i>View').replace('<td></td>','<td><input type="hidden"></td>')
 const good=await run('<template>'+a+'</template>'+decorated+other)
 assert.equal(good.data.read,2)
 assert.equal(good.dir.rows.length,2)
 assert.equal(good.source.azCheck,undefined)
 for(const [reason,bad] of [
  ['visibility',a.replace('<tr ','<tr hidden ')],['visibility',a.replace('Printed Tote Bags','<s>Printed Tote Bags</s>')],
  ['action',a.replace('href=', 'data-href=')],['reference',a.replace('BPM000111','Bad code')],
  ['process',a.replace('tr_101','tr_999')],['fields',a.replace('1/21/2027','2/31/2027')],
  ['route',a.replace('BPM000111','BPM000999')],['conflict',a.replace('2:00:00','3:00:00')],
  ['count',a.slice(0,-5)]
 ]){
  const x=await run(a+bad,good.data,later)
  assert.equal(x.data.failure,'layout')
  assert.equal(x.source.azCheck,reason)
  assert.deepEqual(x.data.items,good.data.items)
  assert.equal(x.dir,undefined)
  const forged={...b,...x.data,azCheck:'untrusted issuer value'}
  assert.equal(combine([forged],Date.parse(later),true)[0].azCheck,'unclassified')
  assert.equal(combine([forged],Date.parse(later))[0].azCheck,undefined)
 }
})
test('Arizona never starts new screens on stale discovery, recovery restores one',async()=>{
 const good=await run(a+a)
 const failed=await run(a+a.replace('BPM000111','BPM000112'),good.data,later)
 const screens=async(x,time)=>(await plan([x.source],{records:[]},[],[],time)).jobs
 assert.deepEqual(await screens(failed,later),[])
 const next='2027-01-06T08:47:55.000Z'
 assert.deepEqual((await screens(await run(a+a,failed.data,next),next)).map(x=>x.id),['BPM000111'])
})
