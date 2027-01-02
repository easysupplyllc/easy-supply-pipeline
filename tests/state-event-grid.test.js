import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {parseBoard} from '../src/boards.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
const boards=slots.filter(b=>['jgStateOfNewMexico','jgStateOfMontana','jgGeorgia','jgDASIowa'].includes(b.key))
const at='2027-01-01T22:47:55.000Z',later='2027-01-02T06:47:55.000Z'
const title=b=>'<title>'+b.key.slice(2)+' Public Bid Opportunities</title>'
const field=(key,value)=>'<div id="SourcingPublicSite_LABEL_'+key+'"><div class="phx data-row-content">'+value+'</div></div>'
const event=(id,label)=>'<tr><span>Open</span><a class="btn-link-header" href="/session/omit">'+label+'</a>'+
 field('NUMBER',id)+field('OPEN','12/30/2026, 2:00 PM MST')+field('CLOSE','1/18/2027, 3:00 PM MST')+'</tr>'
const a=event('EXAMPLE-01','Printed Tote Bags'),other=event('EXAMPLE-02','Pump Installations')
async function run(b,html,prior,when=at){
 let dir,headers
 const data=await refresh(b,prior??{checked:at,items:[],read:0},when,async(url,options)=>{
  assert.equal(url,b.url)
  assert.equal(options.redirect,'manual')
  headers=options.headers
  return new Response(html,{headers:{etag:'"grid"'}})
 },rows=>dir=register(rows,null,when))
 return {dir,headers,data,source:combine([{...b,...data}],Date.parse(when),true)[0]}
}
test('each statewide grid reconciles identical public events before filtering and never stores session links',async()=>{
 assert.equal(boards.length,4)
 for(const b of boards){
  const good=await run(b,title(b)+a+other+a.replace('omit','changed'))
  assert.equal(good.data.read,2)
  assert.equal(good.dir.rows.length,2)
  assert.equal(good.data.items.length,1)
  assert.equal(good.source.portalCapture.uniqueEvents,2)
  assert.equal(good.source.portalCapture.repeatedEvents,1)
  assert.doesNotMatch(JSON.stringify(good),/session\/|omit"|changed"/)
  assert.equal(jurisdictionReport([good.source]).totals.currentStatePortals,1)
  const review=(s,r={})=>plan([s],{records:[]},[],[],s.checked,r)
  const {jobs}=await review(good.source)
  assert.deepEqual(jobs.map(i=>[i.id,i.type,i.href]),[['EXAMPLE-01','screen',b.url]])
  const reordered=await run(b,title(b)+other+a,good.data,later)
  assert.equal(reordered.source.portalCapture.repeatedEvents,0)
  assert.deepEqual((await review(reordered.source,{[jobs[0].key]:'2027-01-03T00:00:00.000Z'})).jobs,[])
 }
})
test('contradictory reference, title, posted or response clock cannot split the directory from the screen',async()=>{
 for(const b of boards){
  const header=title(b),good=await run(b,header+a+other)
  for(const row of [a.replace('Printed Tote Bags','Consulting Services'),a.replace('12/30','12/29'),
    a.replace('3:00 PM','4:00 PM'),a.replace('1/18','1/19'),a.replace('EXAMPLE-01','example-01').replace('Printed','Plain')]){
   for(const body of [row+a,a+row]){
    const r=await run(b,header+body,good.data,later)
    assert.equal(r.data.failure,'layout')
    assert.equal(r.dir,undefined)
    assert.equal(r.data.checked,at)
    assert.deepEqual(r.data.items,good.data.items)
    assert.equal(r.source.portalCapture.uniqueEvents,null)
    assert.equal(jurisdictionReport([r.source]).totals.currentStatePortals,0)
   }
  }
 }
})
test('no partial, empty, wrong-state, cross-tenant or impossible date refresh can replace the last statewide capture',async()=>{
 const b=boards[0],head=title(b)
 for(const extra of [other.slice(0,-5),other.replace('Open','Closed'),other.replace('CLOSE','DUE'),
  other.replace('1/18/2027','2/30/2027'),other.replace('12/30/2026','1/19/2027'),other.replace('3:00','37:00'),
  other.replace('EXAMPLE-02',''),other.replace('Pump Installations',''),other.replace('</tr>',field('CLOSE','1/24/2027')+'</tr>')])
  assert.throws(()=>parseBoard(b,head+a+extra),/layout/)
 for(const html of [title(boards[1])+a,head+'No open results',head+'<tr><span>Open</span></tr>No opportunities',
  '<title>Sign In</title>Public Bid Opportunities'+a,head+head+a])
  assert.throws(()=>parseBoard(b,html),/layout/)
 for(const override of [{url:boards[1].url},{state:'RI'},{site:'https://example.org'},{limited:false}])
  assert.throws(()=>parseBoard({...b,...override},head+a),/layout/)
 const prev=await run(b,head+a)
 const legacy={...prev.data,filterVersion:undefined}
 const repaired=await run(b,head+a,legacy,later)
 assert.deepEqual(repaired.headers,{})
 assert.equal(repaired.source.portalCapture.uniqueEvents,1)
})

test('state exchange outages cannot reuse retained or seed listings as fresh screening evidence',async()=>{
 for(const b of boards){
  const html=title(b)+a+a
  const first=await run(b,html)
  const jobs=async(s,r={})=>(await plan([s],{records:[]},[],[],s.health.lastAttempt||at,r)).jobs
  const [job]=await jobs(first.source)
  assert.equal(job.type,'screen')
  const failed=await run(b,html.replace('3:00 PM','4:00 PM'),first.data,later)
  assert.equal(failed.data.failure,'layout')
  assert.deepEqual(failed.data.items,first.data.items)
  assert.deepEqual(await jobs(failed.source),[],b.key)
  assert.equal(failed.source.freshForScreening,false)
  assert.equal(first.source.freshForScreening,true)
  for(const patch of [{manualHold:true},{retryAt:later},{lastSuccess:later},{lastAttempt:null},{stale:true},{failures:1}])
   assert.deepEqual(await jobs({...first.source,health:{...first.source.health,...patch}}),[])
  const [seed]=combine([{...b,items:first.data.items}],Date.parse(at),true)
  assert.equal(seed.freshForScreening,false)
  assert.deepEqual(await jobs(seed),[])
  const until={[job.key]:'2027-01-04T00:00:00.000Z'}
  for(const [body,n] of [[html,0],[html.replaceAll('3:00 PM','4:00 PM'),1]]){
   const next=await run(b,body,failed.data,'2027-01-02T14:47:55.000Z')
   assert.equal(next.source.freshForScreening,true)
   assert.equal((await jobs(next.source,until)).length,n)
   const [standard]=combine([{...b,...next.data}],Date.parse(next.data.checked))
   assert.equal(Object.hasOwn(standard,'freshForScreening'),false)
   assert.deepEqual(await jobs(standard),await jobs(next.source))
  }
 }
})
