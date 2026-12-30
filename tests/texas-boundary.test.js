import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,detailedCoverage,dueAt,texasRegisterHash} from '../src/network.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {partialTexas,texasFrame} from '../scripts/texas-audit.mjs'

const hour=3600000,at=Date.UTC(2026,11,27,11,47),tick=Math.floor(at/hour)
const boards=slots.filter(b=>b.format==='tx')
const active=boards.filter(b=>dueAt(b,tick))
const page=b=>Number(new URL(b.url).searchParams.get('page')||1)
const numbers=xs=>xs.map(page).sort((a,b)=>a-b)
async function capture(advanced=[],missing=[],held=[],now=at+59000){
 const blocks=[]
 const rows=boards.filter(b=>!missing.includes(b)).map(b=>{
  const age=active.includes(b)&&!advanced.includes(b)?8:(tick-b.slot%8+8)%8
  const checked=new Date(at-age*hour+53000).toISOString()
  const listingKeys=[[b.key,'Buyer'],['Shared','Buyer']]
  blocks.push({key:b.key,state:'TX',checked,initial:false,stale:false,omitted:0,
   rows:listingKeys.map(([id,buyer])=>[id,'',buyer,'','',0,''])})
  return {...b,checked,attempted:checked,manualHold:held.includes(b),read:2,listed:3,items:[],
   listingKeys,pageLinks:{confirmed:page(b),highest:41},unchanged:advanced.includes(b),
   priorSample:{checked:new Date(Date.parse(checked)-8*hour).toISOString(),confirmed:page(b),listingKeys,read:2,listed:3}}
 })
 for(const [i,b] of rows.entries())b.registerSha256=await texasRegisterHash(b.key,blocks[i])
 const coverage=await detailedCoverage(rows.reverse(),now)
 return [coverage,{blocks}]
}
const portal=coverage=>jurisdictionReport(coverage,'TX').states[0].portal
test('an intact previous rotation loses credit at :47 before the first shard returns',async()=>{
 const before=await capture([],[],[],at-1)
 assert.equal(portal(before[0]).status,'current')
 assert.equal(texasFrame(...before).confirmedPages,40)
 for(const advanced of [[],active.filter(b=>b.shard===0),active.slice(0,-1)]){
  const args=await capture(advanced),[rows]=args,w=rows[0].sampleWindow
  assert.equal(portal(rows).status,'check')
  assert.equal(w.drift.comparable,false)
  assert.throws(()=>texasFrame(...args))
  assert.deepEqual(w.pending,numbers(active.filter(b=>!advanced.includes(b))))
  assert.deepEqual(partialTexas(...args).pending,w.pending)
  assert.equal(partialTexas(...args).settled.uniqueRows,41-w.pending.length)
  const pending=rows[0].observations.find(o=>o.page===w.pending[0])
  assert.equal(pending.linkedRows,null)
  assert.equal(pending.recoveredLinks,0)
  pending.recoveredLinks=1
  assert.throws(()=>partialTexas(...args),/Unpaired Texas returns/)
 }
 const done=await capture(active)
 assert.equal(done[0][0].sampleWindow.drift.comparable,true)
 assert.equal(texasFrame(...done).confirmedPages,40)
 assert.equal(portal(done[0]).feeds[0].sample.revalidated,active.length)
 assert.equal(partialTexas(...done).uniqueRows,41)
})
test('missing pages, held siblings and pending shards have disjoint evidence and no drift',async()=>{
 const [a,b,c,...late]=active
 const args=await capture([a],[b],[c]),[rows,dir]=args,w=rows[0].sampleWindow
 assert.equal(portal(rows).status,'check')
 assert.equal(w.drift.comparable,false)
 assert.throws(()=>texasFrame(...args))
 const partial=partialTexas(...args)
 assert.deepEqual(partial.missing,[page(b)])
 assert.deepEqual(partial.unavailable,[page(c)])
 assert.deepEqual(partial.pending,numbers(late))
 assert.deepEqual(partial.settled,{pages:36,rows:72,uniqueRows:37,repeated:35})
 assert.equal(partial.comparable,false)
 const stale=(await capture())[1].blocks.find(d=>d.key===b.key)
 dir.blocks.push(stale)
 assert.throws(()=>partialTexas(...args))
 dir.blocks.pop()
 for(const patch of [{missing:[]},{pending:[]},{pending:[page(c)]},{through:new Date(at-hour).toISOString()}])
  assert.throws(()=>partialTexas([{...rows[0],sampleWindow:{...w,...patch}}],dir))
})
test('a stale shard cannot be hidden by a forged end slot, omitted pending list or clock rollover',async()=>{
 const args=await capture(),[rows,dir]=args,w=rows[0].sampleWindow
 for(const patch of [{pending:[]},{through:new Date(at-hour).toISOString(),pending:[]},{through:undefined}]){
  const bad=[{...rows[0],sampleWindow:{...w,...patch}}]
  assert.equal(portal(bad).status,'check')
  assert.throws(()=>texasFrame(bad,dir))
  assert.throws(()=>partialTexas(bad,dir))
 }
 const done=await capture(active),[tx]=done[0]
 const o=tx.observations.find(o=>o.key===active[0].key)
 o.health.nextCheck=new Date(at+16*hour).toISOString()
 assert.equal(portal(done[0]).status,'check')
 assert.throws(()=>texasFrame(...done))
 assert.throws(()=>partialTexas(...done))
})

test('timed holds and unresolved failures cannot carry rotation drift or page credit',async()=>{
 const [bad]=active
 for(const patch of [{retryAt:new Date(at+9*hour).toISOString()},{failures:1}]){
  const [_,directory]=await capture(active)
  const data=boards.map(b=>{
   const checked=directory.blocks.find(d=>d.key===b.key).checked
   const listingKeys=[[b.key,'Buyer'],['Shared','Buyer']]
   return {...b,checked,attempted:checked,read:2,listed:3,items:[],listingKeys,
    pageLinks:{confirmed:page(b),highest:41},...(b===bad?patch:{}),
    priorSample:{checked:new Date(Date.parse(checked)-8*hour).toISOString(),confirmed:page(b),listingKeys,read:2,listed:3}}
  })
  for(const time of [at+60000,at+4*hour,at+12*hour]){
   const rows=await detailedCoverage(data,time),w=rows[0].sampleWindow
   assert.ok(w.unavailable.includes(page(bad)))
   assert.equal(w.drift.comparable,false)
   assert.equal(portal(rows).status==='current',false)
   assert.throws(()=>texasFrame(rows,directory))
   const a=partialTexas(rows,directory)
   assert.equal(a.settledSample.pages,time<at+hour?39:time<at+5*hour?19:0)
   assert.equal(a.settledSample.unique,a.settledSample.pages?1+a.settledSample.pages:0)
  }
 }
})
test('cross-page identities count once across settled downloads and revalidations, excluding grace rows',async()=>{
 const [a,b,c]=active
 const args=await capture([a,b],[],[c]),[rows]=args,w=rows[0].sampleWindow
 const expected={pages:37,downloaded:35,revalidated:2,eligible:74,unique:38,repeated:36}
 assert.deepEqual(w.settled,expected)
 assert.deepEqual(partialTexas(...args).settledSample,expected)
 assert.equal(portal(rows).status,'check')
 const done=await capture(active),[tx]=done[0]
 assert.deepEqual(partialTexas(...done).settledSample,portal(done[0]).feeds[0].sample)
 const obs=tx.observations.find(o=>o.key===a.key)
 for(const field of ['retrieval','health']){
  const saved=obs[field]
  for(const replacement of field==='retrieval'?['downloaded','unknown',null]:
   [{...saved,retryAt:saved.nextCheck},{...saved,failures:2}]){
   obs[field]=replacement
   assert.equal(portal(done[0]).status,'check')
   assert.throws(()=>partialTexas(...done))
   assert.throws(()=>texasFrame(...done))
  }
  obs[field]=saved
 }
 tx.sampleWindow.settled.unique++
 assert.throws(()=>partialTexas(...done))
 assert.throws(()=>texasFrame(...done))
 assert.equal(portal(done[0]).status,'check')
})

test('page witnesses distinguish identical overlap counts across pending, downloaded and validated pages',async()=>{
 const [a,b,c,d]=active
 for(const advanced of [[a,b],active]){
  const args=await capture(advanced),[coverage,dir]=args
  const block=x=>dir.blocks.find(y=>y.key===x.key)
  const obs=x=>coverage[0].observations.find(y=>y.key===x.key)
  const audit=()=>partialTexas(...args)
  const original=audit()
  const other=boards.find(x=>!active.includes(x))
  assert.doesNotMatch(JSON.stringify(coverage[0].observations),/Buyer|Shared|listingKeys|etag/)
  // All blocks have an identical second identity. Swapping the first
  // cannot affect overlap, total, unique, or any page's cardinality.
  for(const [x,y] of [[a,b],[c,d],[a,c],[other,b]]){
   const left=block(x).rows,right=block(y).rows
   ;[left[0],right[0]]=[right[0],left[0]]
   assert.throws(audit,/identity mismatch/)
   if(advanced===active)assert.throws(()=>texasFrame(...args),/identity mismatch/)
   ;[left[0],right[0]]=[right[0],left[0]]
  }
  const rows=block(a).rows,old=rows[0].slice()
  old[0]='Former'
  old[6]='2026-12-20'
  rows.push(old)
  rows.reverse()
  assert.deepEqual(audit(),original)
  rows.at(-1)[6]=old[6]
  old[6]=''
  assert.throws(audit,/identity mismatch/)
  rows.at(-1)[6]=''
  old[6]='2026-12-20'
  const oa=obs(a),ob=obs(other)
  ;[oa.retrieval,ob.retrieval]=[ob.retrieval,oa.retrieval]
  assert.throws(audit,/identity mismatch/)
  ;[oa.retrieval,ob.retrieval]=[ob.retrieval,oa.retrieval]
  const hash=oa.identitySha256
  for(const wrong of [undefined,ob.identitySha256,'0'.repeat(64)]){
   oa.identitySha256=wrong
   assert.throws(audit,/identity mismatch/)
  }
  oa.identitySha256=hash
  assert.deepEqual(audit(),original)
 }
})

test('same identity cannot substitute an earlier close or link on a 304 or download',async()=>{
 const args=await capture(active),[coverage,dir]=args
 const audit=()=>partialTexas(...args)
 assert.deepEqual(audit().unwitnessed,[])
 for(const b of [active[0],boards.find(x=>!active.includes(x))]){
  const rows=dir.blocks.find(d=>d.key===b.key).rows
  const prior=rows[0].slice()
  prior[6]='2026-12-26'
  rows.push(prior)
  for(const [i,value] of [[1,'stale'],[3,'2027-01-02'],[4,'https://example.org/other'],[5,1]]){
   prior[i]=value
   assert.deepEqual(audit().unwitnessed,[])
   ;[prior[6],rows[0][6]]=[rows[0][6],prior[6]]
   assert.throws(audit,/metadata mismatch/)
   assert.throws(()=>texasFrame(...args),/metadata mismatch/)
   ;[prior[6],rows[0][6]]=[rows[0][6],prior[6]]
   prior[i]=rows[0][i]
  }
  const o=coverage[0].observations.find(x=>x.key===b.key)
  const hash=o.registerSha256
  o.registerSha256=null
  assert.throws(audit,/identity mismatch/)
  o.registerSha256=hash
 }
})

test('deadline counts cover paired pages only and independently match active register rows',async()=>{
 const [coverage,dir]=await capture(active)
 const boardsWithDays=await Promise.all(boards.map(async b=>{
  const d=dir.blocks.find(block=>block.key===b.key)
  const n=page(b),checked=d.checked
  d.rows[0][3]='2027-01-02'
  d.rows[1][3]=n===2?'2027-01-15':'2027-01-10'
  if(n===3)d.rows[1][2]='Other buyer'
  const listingKeys=d.rows.map(r=>[r[0],r[2]]),listingDays=d.rows.map(r=>r[3])
  d.rows.push(['Shared','','Buyer','2027-02-01','',0,'2026-12-26'])
  return {...b,listingKeys,listingDays,checked,attempted:checked,read:2,listed:2,items:[],
   pageLinks:{confirmed:n,highest:41},registerSha256:await texasRegisterHash(b.key,d)}
 }))
 const report=async()=>detailedCoverage(boardsWithDays,at+59000)
 const result=await report()
 assert.deepEqual(coverage[0].sampleWindow.deadlineSample,{pages:[],conflicts:0})
 const sample=result[0].sampleWindow.deadlineSample
 assert.deepEqual(sample,{pages:numbers(boards),conflicts:1})
 partialTexas(result,dir)
 assert.doesNotMatch(JSON.stringify(result),/2027-01-15|Shared|listingDays/)
 sample.conflicts=0
 assert.throws(()=>partialTexas(result,dir),/deadline sample/)
 const second=boardsWithDays.find(b=>page(b)===2)
 second.manualHold=true
 const held=await report()
 assert.deepEqual(held[0].sampleWindow.deadlineSample,{pages:numbers(boards).filter(n=>n!==2),conflicts:0})
 partialTexas(held,dir)
 second.manualHold=false
 second.listingDays=[]
 const legacy=await report()
 assert.deepEqual(legacy[0].sampleWindow.deadlineSample,held[0].sampleWindow.deadlineSample)
 assert.equal(partialTexas(legacy,dir).settledSample.pages,40)
})

test('the projected deadline and URL must match the register even when disagreement counts stay equal',async()=>{
 const [,dir]=await capture(active)
 const pages=await Promise.all(boards.map(async b=>{
  const d=dir.blocks.find(r=>r.key===b.key),checked=d.checked
  d.rows.forEach((r,i)=>{
   r[3]=i?'2027-01-07':'2027-01-08'
   r[4]='https://www.txsmartbuy.gov/esbd/'+r[0]
  })
  return {...b,checked,attempted:checked,read:2,listed:2,items:[],pageLinks:{confirmed:page(b)},
   listingKeys:d.rows.map(r=>[r[0],r[2]]),listingDays:d.rows.map(r=>r[3]),
   listingLinks:d.rows.map(r=>r[4]),registerSha256:await texasRegisterHash(b.key,d)}
 }))
 const audit=async()=>partialTexas(await detailedCoverage(pages,at+59000),dir)
 const result=await audit()
 assert.deepEqual(result.verifiedDates,numbers(boards))
 assert.deepEqual(result.linkedDates,numbers(boards))
 assert.deepEqual(result.returns,{pages:40,linkedRows:80,recoveredLinks:0})
 const view=await detailedCoverage(pages,at+59000)
 const observation=view[0].observations[0]
 assert.deepEqual(result.fitReturns,{pages:40,linkedFit:0,recoveredFit:0})
 for(const patch of [{linkedFit:1},{recoveredFit:1},{recoveredFit:null}]){
  const copy=structuredClone(view)
  Object.assign(copy[0].observations[0],patch)
  assert.throws(()=>partialTexas(copy,dir),/Texas fit return mismatch/)
 }
 for(const patch of [{linkedRows:1},{recoveredLinks:3},{recoveredLinks:-1},{recoveredLinks:0.1}]){
  const copy=structuredClone(view)
  Object.assign(copy[0].observations[0],patch)
  assert.throws(()=>partialTexas(copy,dir),/Texas return count/)
 }
 for(const patch of [{returnStorage:'linked',recoveredLinks:1},{returnStorage:'all'},
    {returnStorage:'none',recoveredLinks:1},{returnStorage:null},{returnStorage:'unrecognized'}]){
  const copy=structuredClone(view)
  Object.assign(copy[0].observations[0],patch)
  assert.throws(()=>partialTexas(copy,dir),/Texas return storage/)
 }
 observation.returnStorage='linked'
 observation.recoveredLinks=2
 assert.equal(partialTexas(view,dir).returns.recoveredLinks,2)
 delete observation.returnStorage
 delete observation.linkedRows
 assert.throws(()=>partialTexas(view,dir),/Unpaired Texas fit/)
 delete observation.linkedFit
 delete observation.recoveredFit
 observation.recoveredLinks=2
 assert.deepEqual(partialTexas(view,dir).returns,{pages:39,linkedRows:78,recoveredLinks:0})
 const b=pages[0]
 b.listingLinks.reverse()
 await assert.rejects(audit,/deadline binding mismatch/)
 delete b.listingLinks
 assert.deepEqual((await audit()).linkedDates,numbers(pages.slice(1)))
 b.listingDays[0]='2027-01-09'
 await assert.rejects(audit,/deadline binding mismatch/)
})

test('returned fit routes and non-fit links have independent capacity in the paired register',async()=>{
 const [,dir]=await capture(active)
 const pages=await Promise.all(boards.map(async b=>{
  const d=dir.blocks.find(r=>r.key===b.key),checked=d.checked
  const [fit,other]=d.rows
  fit[5]=1
  for(const row of d.rows)row[4]='https://www.txsmartbuy.gov/esbd/'+row[0]
  return {...b,checked,attempted:checked,read:2,listed:2,pageLinks:{confirmed:page(b)},
   items:[{id:fit[0],buyer:fit[2],href:fit[4]}],listingKeys:d.rows.map(r=>[r[0],r[2]]),
   listingDays:['',''],listingLinks:[fit[4],other[4]],returnSome:[checked,page(b)%2?'10':'01'],
   registerSha256:await texasRegisterHash(b.key,d)}
 }))
 const view=await detailedCoverage(pages,at+59000)
 assert.deepEqual(partialTexas(view,dir).fitReturns,{pages:40,linkedFit:40,recoveredFit:20})
 const observation=view[0].observations[0]
 for(const patch of [{linkedFit:0},{recoveredFit:2},{recoveredFit:0,recoveredLinks:2},
  {recoveredFit:1,recoveredLinks:0,returnStorage:'none'}]){
  const copy=structuredClone(view)
  Object.assign(copy[0].observations[0],patch)
  assert.throws(()=>partialTexas(copy,dir),/Texas fit return mismatch/)
 }
 delete observation.linkedFit
 delete observation.recoveredFit
 assert.equal(partialTexas(view,dir).fitReturns.pages,39)
})

test('a same-count substitution cannot move a fit or its return to another identity',async()=>{
 const [,dir]=await capture(active)
 const pages=await Promise.all(boards.map(async b=>{
  const d=dir.blocks.find(r=>r.key===b.key),checked=d.checked
  d.rows[0][5]=1
  for(const row of d.rows)row[4]='https://www.txsmartbuy.gov/esbd/'+row[0]
  const [fit]=d.rows
  return {...b,checked,attempted:checked,read:2,listed:2,pageLinks:{confirmed:page(b)},
   items:[{id:fit[0],buyer:fit[2],href:fit[4]}],listingKeys:d.rows.map(r=>[r[0],r[2]]),
   listingDays:['',''],listingLinks:d.rows.map(r=>r[4]),returnAll:checked,
   registerSha256:await texasRegisterHash(b.key,d)}
 }))
 for(const links of [true,false]){
  const b=pages[0],items=b.items
  if(!links)delete b.listingLinks
  const view=await detailedCoverage(pages,at+59000)
  const obs=view[0].observations.find(o=>o.key===b.key)
  assert.equal(partialTexas(view,dir).fitPages.length,40)
  const original=obs.fitSha256
  delete obs.fitSha256
  assert.equal(partialTexas(view,dir).fitPages.length,39)
  obs.fitSha256=original
  b.items=[{id:'Shared',buyer:'Buyer',href:'https://www.txsmartbuy.gov/esbd/Shared'}]
  const swapped=await detailedCoverage(pages,at+59000)
  assert.equal(swapped[0].observations.find(o=>o.key===b.key).recoveredFit,obs.recoveredFit)
  assert.throws(()=>partialTexas(swapped,dir),/fit identity/)
  assert.throws(()=>texasFrame(swapped,dir),/fit identity/)
  b.items=items
 }
})

test('Texas clock evidence separates legacy days, shifted time, unknown values and retained copies',async()=>{
 const [,dir]=await capture(active)
 const pages=await Promise.all(boards.map(async b=>{
  const d=dir.blocks.find(r=>r.key===b.key),checked=d.checked,n=page(b)
  const times=n===1?['00:15','12:00']:n===2?['','12:15']:n===3?['','12:00']:null
  for(const [i,r] of d.rows.entries()){
   r[3]='2027-01-09'
   r.push('2026-12-09',times?.[i]||'')
  }
  if(n===2)d.rows[1][5]=1
  const items=n===2?[{id:'Shared',buyer:'Buyer',due:d.rows[1][3],close:'12:15'}]:[]
  return {...b,checked,attempted:checked,read:2,listed:2,pageLinks:{confirmed:n},items,
   listingKeys:d.rows.map(r=>[r[0],r[2]]),listingDays:d.rows.map(r=>r[3]),
   ...(times?{listingClocks:times}:{}),unchanged:n===3,registerSha256:await texasRegisterHash(b.key,d)}
 }))
 const audit=rows=>partialTexas(rows,dir),view=()=>detailedCoverage(pages,at+59000)
 const original=await view()
 assert.deepEqual(audit(original).clockSample,{pages:[1,2,3],timed:4,conflicts:1})
 assert.equal(original[0].sampleWindow.deadlineSample.conflicts,0)
 assert.deepEqual(audit(original).clockFits,{pages:3,timed:4,timedFit:1})
 const overlap={untimed:0,partial:1,complete:0,partialConflicts:1,completeConflicts:0}
 assert.deepEqual(audit(original).clockOverlap,overlap)
 const wrong=structuredClone(original)
 wrong[0].sampleWindow.clockOverlap.partialConflicts=0
 assert.throws(()=>audit(wrong),/clock overlap/)
 delete wrong[0].sampleWindow.clockOverlap
 assert.equal(audit(wrong).clockOverlap,undefined)
 const clock=rows=>rows[0].observations.find(o=>o.page===2)
 assert.equal(clock(original).timedRows,1)
 assert.equal(original[0].observations.find(o=>o.page===4).timedRows,0)
 assert.deepEqual(audit(original).clockRows,{pages:40,untimed:37,partial:2,complete:1,timed:4,unknown:76})
 for(const [page,timedRows] of [[2,0],[2,2],[4,1],[1,'2'],[4,null]]){
  const edited=structuredClone(original)
  edited[0].observations.find(o=>o.page===page).timedRows=timedRows
  assert.throws(()=>audit(edited),/clock rows/)
 }
 const legacy=structuredClone(original)
 for(const o of legacy[0].observations)delete o.timedRows
 assert.equal(audit(legacy).clockRows,undefined)
 for(const patch of [{timedFit:0},{timedFit:2},{timedFit:'1'}]){
  const edited=structuredClone(original)
  Object.assign(clock(edited),patch)
  assert.throws(()=>audit(edited),/Texas timed fit/)
 }
 const old=structuredClone(original)
 delete clock(old).timedFit
 assert.deepEqual(audit(old).clockFits,{pages:2,timed:3,timedFit:0})
 const board=pages.find(b=>page(b)===2)
 board.items[0].close='12:16'
 const altered=await view()
 assert.throws(()=>audit(altered),/Texas timed fit/)
 board.items[0].close='12:15'
 const times=board.listingClocks
 delete board.listingClocks
 const lost=await view()
 assert.throws(()=>audit(lost),/Missing Texas clock/)
 board.listingClocks=times
 const first=pages.find(b=>page(b)===1)
 first.listingClocks.reverse()
 const swapped=await view()
 assert.throws(()=>audit(swapped),/clock binding mismatch/)
 first.listingClocks.reverse()
 const duplicate=structuredClone(original)
 duplicate[0].sampleWindow.clockSample.conflicts=0
 assert.throws(()=>audit(duplicate),/clock sample disagreement/)
 const second=pages.find(b=>page(b)===2)
 second.manualHold=true
 const held=await view()
 assert.deepEqual(audit(held).clockSample,{pages:[1,3],timed:3,conflicts:0})
 assert.deepEqual(audit(held).clockOverlap,{...overlap,partialConflicts:0})
 assert.equal(clock(held).timedRows,undefined)
 clock(held).timedRows=1
 assert.throws(()=>audit(held),/Unpaired Texas clock rows/)
 delete clock(held).timedRows
 const obs=rows=>rows[0].observations.find(o=>o.page===2)
 obs(held).clockSha256=obs(original).clockSha256
 assert.throws(()=>audit(held),/Unpaired Texas clock/)
})

test('Texas repeated closing times require the same buyer, code and closing date on settled pages',async()=>{
 const [,dir]=await capture(active)
 const pages=await Promise.all(boards.map(async b=>{
  const d=dir.blocks.find(r=>r.key===b.key),checked=d.checked,n=page(b)
  const times=n===1?['00:00','12:00']:n===2?['23:59','12:05']:['','']
  for(const [i,r] of d.rows.entries()){
   r[0]=i?'Shared':n<3?'Pair':n<6?'Unknown':'Undated'
   r[2]=n===3&&i?'Another buyer':'Buyer'
   r[3]=!i&&n>=6?'':i&&n>=4?'2027-01-10':'2027-01-09'
   r.push('',times[i])
  }
  d.rows.push(['Pair','','Buyer','2027-01-09','',0,'2026-12-26','',''])
  return {...b,checked,attempted:checked,read:2,listed:2,pageLinks:{confirmed:n},items:[],
   listingKeys:d.rows.slice(0,2).map(r=>[r[0],r[2]]),listingDays:d.rows.slice(0,2).map(r=>r[3]),
   ...(n<3?{listingClocks:times}:{}),unchanged:n===2,registerSha256:await texasRegisterHash(b.key,d)}
 }))
 const all=await detailedCoverage(pages,at+59000)
 assert.deepEqual(partialTexas(all,dir).clockOverlap,
  {untimed:2,partial:0,complete:2,partialConflicts:0,completeConflicts:2})
 const late=pages.find(b=>page(b)===1)
 late.manualHold=true
 const held=await detailedCoverage(pages,at+59000)
 assert.deepEqual(partialTexas(held,dir).clockOverlap,
  {untimed:2,partial:0,complete:0,partialConflicts:0,completeConflicts:0})
})

test('only active same-day copies can expose a fit to a non-fit clock conflict',async()=>{
 const [,dir]=await capture(active)
 const pages=await Promise.all(boards.map(async b=>{
  const d=dir.blocks.find(r=>r.key===b.key),checked=d.checked,n=page(b)
  const time=['','00:00','23:59','00:00','','08:00'][n]||''
  const fit=n===1||n===3||n===5
  const day=n<=4?'2027-01-09':'2027-01-10'
  d.rows[1]=['Shared','','Buyer',day,'',Number(fit),'','',time]
  // A removed fit would change the result if included.
  d.rows.push(['Shared','','Buyer','2027-01-09','',1,'2026-12-25','','09:00'])
  return {...b,checked,attempted:checked,read:2,listed:2,pageLinks:{confirmed:n},
   items:fit?[{id:'Shared',buyer:'Buyer',due:day,close:time}]:[],
   listingKeys:[[b.key,'Buyer'],['Shared','Buyer']],listingDays:['',day],
   ...(time?{listingClocks:['',time]}:{}),unchanged:n===2,registerSha256:await texasRegisterHash(b.key,d)}
 }))
 const captureView=()=>detailedCoverage(pages,at+59000)
 const first=await captureView(),audit=view=>partialTexas(view,dir).mixedClocks
 const expected={groups:2,incomplete:2,conflicts:1,nonFitRequired:1}
 assert.deepEqual(audit(first),expected)
 assert.equal(first[0].observations.find(o=>o.page===2).retrieval,'revalidated')
 for(const key of Object.keys(expected)){
  const wrong=structuredClone(first)
  wrong[0].sampleWindow.mixedClocks[key]--
  assert.throws(()=>audit(wrong),/mixed clock/)
 }
 const legacy=structuredClone(first)
 delete legacy[0].sampleWindow.mixedClocks
 assert.equal(audit(legacy),undefined)
 const third=pages.find(b=>page(b)===3),block=dir.blocks.find(d=>d.key===third.key)
 third.items[0].close=third.listingClocks[1]=block.rows[1][8]='09:00'
 third.registerSha256=await texasRegisterHash(third.key,block)
 assert.deepEqual(audit(await captureView()),{...expected,nonFitRequired:0})
 pages.find(b=>page(b)===2).manualHold=true
 assert.deepEqual(audit(await captureView()),{...expected,nonFitRequired:0})
 pages.find(b=>page(b)===4).manualHold=true
 assert.deepEqual(audit(await captureView()),{groups:1,incomplete:1,conflicts:0,nonFitRequired:0})
})

test('dated clock conflicts distinguish missing routes from exact and competing links',async()=>{
 const [,dir]=await capture(active)
 const pages=await Promise.all(boards.map(async b=>{
  const d=dir.blocks.find(r=>r.key===b.key),checked=d.checked,n=page(b)
  const id=n<=3?'First':n<=5?'Second':n<=7?'Third':'Other'
  const day=n>7?'':'2027-01-09',time=n===3?'':n%2?'00:00':'13:00'
  const route='https://www.txsmartbuy.gov/esbd/'+(n===5?'replacement':id)
  const fit=n===1||n===4||n===6
  d.rows[1]=[id,'','Buyer',day,route,Number(fit),'','',time]
  return {...b,checked,attempted:checked,read:2,listed:2,pageLinks:{confirmed:n},
   items:fit?[{id,buyer:'Buyer',due:day,href:route,close:time}]:[],
   listingKeys:[[b.key,'Buyer'],[id,'Buyer']],listingDays:['',day],
   ...(n!==3&&n!==7?{listingLinks:['',route]}:{}),
   ...(time?{listingClocks:['',time]}:{}),unchanged:n===2,registerSha256:await texasRegisterHash(b.key,d)}
 }))
 const view=()=>detailedCoverage(pages,at+59000)
 const first=await view(),audit=v=>partialTexas(v,dir)
 assert.equal(audit(first).clockSample.conflicts,3)
 const expected={same:1,different:1,missing:1}
 assert.deepEqual(audit(first).clockRoutes,expected)
 for(const field of Object.keys(expected)){
  const bad=structuredClone(first)
  bad[0].sampleWindow.clockRoutes[field]=0
  assert.throws(()=>audit(bad),/clock routes/)
 }
 const legacy=structuredClone(first)
 delete legacy[0].sampleWindow.clockRoutes
 assert.equal(audit(legacy).clockRoutes,undefined)
 legacy[0].sampleWindow.clockSample.conflicts=4
 assert.equal(audit(legacy).clockSample.conflicts,3)
 legacy[0].sampleWindow.clockSample.conflicts=5
 assert.throws(()=>audit(legacy),/clock sample/)
 const seven=pages.find(b=>page(b)===7)
 seven.listingLinks=['','https://www.txsmartbuy.gov/esbd/Third']
 assert.deepEqual(audit(await view()).clockRoutes,{same:2,different:1,missing:0})
 seven.manualHold=true
 assert.deepEqual(audit(await view()).clockRoutes,{same:1,different:1,missing:0})
 const five=pages.find(b=>page(b)===5),d=dir.blocks.find(r=>r.key===five.key)
 five.listingDays[1]=d.rows[1][3]='2027-01-10'
 five.registerSha256=await texasRegisterHash(five.key,d)
 assert.deepEqual(audit(await view()).clockRoutes,{same:1,different:0,missing:0})
 delete pages.find(b=>page(b)===2).listingLinks
 assert.deepEqual(audit(await view()).clockRoutes,{same:0,different:0,missing:1})
})

test('projected status counts reconcile only active non-fit rows on the paired page',async()=>{
 const [,directory]=await capture(active)
 const pages=await Promise.all(boards.map(async b=>{
  const d=directory.blocks.find(x=>x.key===b.key),checked=d.checked
  const [a,c]=d.rows
  a[1]='Withdrawn road project'
  c[1]='Cancelled bags'
  c[5]=1
  for(const r of d.rows)r[4]='https://www.txsmartbuy.gov/esbd/'+r[0]
  const board={...b,checked,attempted:checked,read:2,listed:2,pageLinks:{confirmed:page(b)},
   items:[{id:c[0],buyer:c[2],href:c[4],label:c[1]}],listingKeys:d.rows.map(r=>[r[0],r[2]]),
   listingDays:['',''],listingLinks:[a[4],c[4]],listingNotices:[[0,a[1]]],
   registerSha256:await texasRegisterHash(b.key,d)}
  d.rows.push(['Old','Postponed','Buyer','','',0,'2026-12-20'])
  return board
 }))
 const view=await detailedCoverage(pages,at+59000)
 const audit=()=>partialTexas(view,directory).statusRows
 assert.deepEqual(audit(),{pages:40,notices:40})
 const o=view[0].observations[0]
 assert.doesNotMatch(JSON.stringify(o),/Withdrawn|Cancelled|Postponed/)
 for(const n of [0,2,'1',-1,null]){
  o.offFilterNotices=n
  assert.throws(audit,/Texas status count/)
 }
 delete o.offFilterNotices
 assert.deepEqual(audit(),{pages:39,notices:39})
})
