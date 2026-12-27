import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {slots,dueAt,detailedCoverage,texasRegisterHash} from '../src/network.js'
import {texasWindow} from '../scripts/texas-window.mjs'

const hour=3600000,tick=Date.UTC(2026,11,27,14)/hour
const boards=slots.filter(b=>b.format==='tx')
const due=boards.filter(b=>dueAt(b,tick))
const page=b=>Number(new URL(b.url).searchParams.get('page')||1)
const [a,b,c,d,e]=due
async function capture(end,{legacy,late,hold,edit,validated=[]}={}){
 const blocks=[]
 const data=await Promise.all(boards.map(async board=>{
  const slot=end-(end-board.slot%8+8)%8-(late===board?8:0)
  const checked=new Date(slot*hour+47*60000+53000).toISOString()
  const rows=['shared',board.key].map(id=>[id,'private label','buyer','2027-01-01','https://example.org/'+id,0,'','2026-12-01',''])
  rows.push(['old','prior','buyer','','',0,'2026-12-25'])
  edit?.(board,rows)
  const block={key:board.key,state:'TX',checked,initial:false,stale:false,omitted:0,rows}
  blocks.push(block)
  const listingKeys=rows.filter(r=>!r[6]).map(r=>[r[0],r[2]])
  return {...board,checked,attempted:checked,read:listingKeys.length,listed:12,listingKeys,items:[],
   manualHold:hold===board,unchanged:validated.includes(board),pageLinks:{confirmed:page(board),highest:41},
   registerSha256:board===legacy?undefined:await texasRegisterHash(board.key,block)}
 }))
 return [await detailedCoverage(data.reverse(),(end+1)*hour),{blocks:blocks.reverse()}]
}
test('only the due cohort earns metadata changes, scoped to the same page, code and agency',async()=>{
 const prior=texasWindow(...await capture(tick-1,{legacy:e})).window
 const args=await capture(tick,{validated:[b],edit:(board,rows)=>{
  if(board===a){
   Object.assign(rows[0],{1:'revised',3:'2027-02-01',4:'https://example.org/new',5:1,7:'2026-12-15',8:'10 AM'})
   rows[1][3]='2027-02-02'
  }
  if(board===c)rows[0][2]='other buyer'
  if(board===d){rows[1][6]='2026-12-26';rows[2][6]=''}
  rows[2][1]='removed title'
  rows.reverse()
 }})
 const result=texasWindow(...args,prior)
 assert.equal(result.status,'adjacent')
 assert.equal(result.witnessed,40)
 assert.deepEqual(result.seeded,[page(e)])
 assert.equal(result.compared.length,4)
 const find=board=>result.compared.find(r=>r.page===page(board))
 assert.deepEqual(find(a),{page:page(a),retrieval:'downloaded',shared:2,entered:0,left:0,changed:2,
  changes:{title:1,due:2,link:1,fit:1,posted:1,clock:1}})
 assert.deepEqual(find(b),{page:page(b),retrieval:'revalidated',shared:2,entered:0,left:0,changed:0,changes:{}})
 for(const x of [c,d])assert.deepEqual(find(x),{page:page(x),retrieval:'downloaded',shared:1,entered:1,left:1,changed:0,changes:{}})
 assert.doesNotMatch(gunzipSync(Buffer.from(result.window.gzip,'base64')).toString(),/buyer|example.org|private label|revised|2027-02/)
 assert.deepEqual(texasWindow(...args,result.window).compared,[])
 const gap=texasWindow(...await capture(tick+2),result.window)
 assert.equal(gap.status,'skipped interval')
 assert.equal(gap.compared.length,0)
})
test('Texas metadata needs a settled full sample, exact registers and consistent 304s',async()=>{
 const prior=texasWindow(...await capture(tick-1)).window
 for(const issue of [{late:a},{hold:a}]){
  const args=await capture(tick,issue)
  const registered=args[0][0].sampleWindow.registerPages
  assert.equal(registered.includes(page(a)),false)
  assert.equal(registered.length,39)
  const result=texasWindow(...args,prior)
  assert.deepEqual(result.window,prior)
  assert.deepEqual(result.compared,[])
 }
 const change=target=>(board,rows)=>{if(board===target)rows[0][3]='2027-01-09'}
 for(const [issue,error] of [[{validated:[a],edit:change(a)},/304/],
  [{edit:change(boards.find(x=>!due.includes(x)))},/Unscheduled/]]){
  const args=await capture(tick,issue)
  assert.throws(()=>texasWindow(...args,prior),error)
 }
 const args=await capture(tick)
 assert.throws(()=>texasWindow(...args,{...prior,digest:'bad'}),/checkpoint/)
 args[0][0].sampleWindow.registerPages.pop()
 assert.throws(()=>texasWindow(...args,prior),/checkpoint/)
 args[1].blocks[0].rows[0][4]='https://example.org/stale'
 assert.throws(()=>texasWindow(...args,prior),/metadata/)
})

test('all eight cohorts compare once per rotation and never reuse an unwitnessed download',async()=>{
 const legacy=texasWindow(...await capture(tick-1,{legacy:a})).window
 const bad=await capture(tick,{validated:[a]})
 assert.throws(()=>texasWindow(...bad,legacy),/No prior/)
 let prior=legacy
 const counts=new Map()
 for(let end=tick;end<tick+16;end++){
  const args=await capture(end)
  const result=texasWindow(...args,prior)
  for(const item of result.compared){
   assert.equal(item.changed,0)
   assert.equal(item.shared,2)
   counts.set(item.page,(counts.get(item.page)||0)+1)
  }
  prior=result.window
 }
 for(const board of boards)assert.equal(counts.get(page(board)),board===a?1:2)
})
