import test from 'node:test'
import assert from 'node:assert/strict'
import {directory} from '../src/directory.js'
import {output} from '../src/output.js'
import {index,snapshot} from '../src/pipeline.js'
import {replayDirectory} from '../scripts/replay-directory.mjs'

const release=JSON.parse(JSON.stringify(index))
const at='2026-12-29T01:44:00.000Z'
async function fixture(){
 const data=await (await directory({})).json()
 data.decisions=true
 Object.assign(data.tracker[0],{choice:'pass',at})
 return data
}

test('replay binds each release and preserves project decisions in both shard orders without exposing rows',async()=>{
 const data=await fixture()
 const original=structuredClone(data)
 const first=replayDirectory(data,release,at)
 assert.deepEqual(data,original)
 assert.equal(first.seeds,data.blocks.length)
 assert.equal(first.stale,first.seeds)
 assert.equal(first.projects,release.records.length)
 assert.equal(first.reverseOrder,true)
 assert.match(first.cardDigest,/^[a-f0-9]{64}$/)
 assert.doesNotMatch(JSON.stringify(first),/ES-|https:|pass|produce/)
 data.blocks.reverse()
 const reverse=replayDirectory(data,release,at)
 assert.equal(first.cardDigest,reverse.cardDigest)
 assert.notEqual(first.inputDigest,reverse.inputDigest)
 data.tracker[0].choice='draft'
 const changed=replayDirectory(data,release,at)
 assert.notEqual(changed.cardDigest,first.cardDigest)
 assert.equal(changed.projects,first.projects)
})
test('equal counts cannot mask missing blocks, duplicate decisions, altered links or a mixed revision',async()=>{
 const data=await fixture()
 for(const edit of [
  d=>d.version++,d=>d.sources--,d=>d.decisions=false,d=>d.tracker.pop(),
  d=>d.tracker[1]=d.tracker[0],d=>d.tracker[0].at='2026-12-29T02:00:00Z',
  d=>d.tracker[0].choice='unknown',d=>delete d.tracker[0].choice,
  d=>d.tracker[0].links=[{url:'https://example.org/unlisted'}],
  d=>d.tracker[0].agency='private change',d=>d.tracker[0].stage='unknown',
  d=>d.blocks.pop(),d=>d.blocks[1]=d.blocks[0],d=>d.blocks[1].order=d.blocks[0].order,
  d=>d.blocks[0].rows.push([]),d=>delete d.blocks[0].initial
 ]){
  const altered=structuredClone(data)
  edit(altered)
  assert.throws(()=>replayDirectory(altered,release,at),String(edit))
 }
 const changed=structuredClone(release)
 changed.records[0].fileCount++
 assert.throws(()=>replayDirectory(data,changed,at),/Release mismatch/)
 assert.throws(()=>replayDirectory(data,release,'2026-12-28'),/UTC/)
})

import updates from '../src/updates.json' with {type:'json'}

test('full work cross-checks current revisions and latest visible sequences without granting authority',async()=>{
 const data=await fixture()
 const floor=updates.workSequence??2
 const [a,b,c,d]=release.records.filter(p=>p.revision)
 const pendingChoices=[a,b].map(({id,revision},i)=>({id,revision,sequence:floor+2*i+1,choice:i?'draft':'produce'}))
 for(const r of data.tracker){
  delete r.choice
  delete r.at
  const choice=pendingChoices.find(p=>p.id===r.id)?.choice||([c.id,d.id].includes(r.id)?'reset':null)
  if(choice)Object.assign(r,{choice,at})
 }
 const jobs=[a,b,c,d].map(({id,revision},i)=>({project:id,revision,sequence:pendingChoices[i]?.sequence??i-1,
  type:['prepare','check source','deadline','check source'][i]}))
 const day='2026-12-28'
 const work={day,output:output(day,snapshot.records,updates.deliveries),version:release.version,decisionSequence:floor+3,total:jobs.length,jobs,issues:[],pendingChoices}
 const check=w=>replayDirectory(data,release,at,w)
 const original=structuredClone(work)
 const result=check(work)
 assert.deepEqual(work,original)
 assert.deepEqual(result.decisions,{sequence:floor+3,reconciledThrough:floor,pending:2,checkedJobs:4})
 assert.doesNotMatch(JSON.stringify(result),/ES-|https:|pass|produce|draft|prepare/)
 assert.equal(result.paceVerified,true)
 for(const edit of [
  w=>w.output.ids.push('extra'),w=>w.output.streak++,w=>w.output.shortfall++,w=>w.output.goal--,
  w=>w.output.pace.firstDeliveries++,w=>w.output.pace.completedWeek.reverse(),
  w=>w.output.pace.completedWeek[0].count=999,w=>delete w.output,w=>w.output.extra='private',
  w=>{w.day='2026-12-29';w.output=output(w.day,snapshot.records,updates.deliveries)}
 ]){
  const copy=structuredClone(work)
  edit(copy)
  assert.throws(()=>check(copy),/Delivery pace mismatch/,String(edit))
 }
 const reordered=check({...work,pendingChoices:pendingChoices.toReversed()})
 assert.deepEqual(reordered.decisions,result.decisions)
 assert.notEqual(reordered.workDigest,result.workDigest)
 assert.equal(reordered.cardDigest,result.cardDigest)
 for(const edit of [
  w=>w.version--,w=>w.issues.push('decision log unavailable'),w=>w.decisionSequence=floor-1,
  w=>w.decisionSequence++,w=>w.pendingChoices.pop(),w=>delete w.pendingChoices,w=>w.total++,
  (w,p)=>p.revision='old',(w,p)=>p.sequence=floor,(w,p)=>p.sequence=floor+3,
  (w,p)=>p.sequence+=0.5,(w,p)=>p.choice='pass',(w,p)=>p.id=b.id,(w,p)=>p.secret='never print',
  (w,p,j)=>j.revision='old',(w,p,j)=>j.sequence=floor,(w,p,j)=>j.project=b.id,
  w=>w.jobs[1].type='prepare',w=>w.jobs[2].sequence=0,w=>w.jobs[2].sequence=2,
  w=>w.jobs[3].sequence=floor+2,w=>delete w.jobs[3].sequence
 ]){
  const copy=structuredClone(work)
  edit(copy,copy.pendingChoices[0],copy.jobs[0])
  assert.throws(()=>check(copy),/capture|choice|decision|projection/,String(edit))
 }
})

import seeds from '../src/issuer-start.json' with {type:'json'}
import {targets,watchRecords} from '../src/market-watch.js'

// Active links can move to new positions without changing their URL.
// These cases append a *different* revision group, never a second
// observation of an active URL under its original slot number.
function independentSeed(docs){
 return watchRecords(seeds).find(s=>!docs.some(d=>d.id===s.id&&d.revision===s.revision))
}

test('watch replay binds visible holds to active revisions without inferring approval or disclosing routes',async()=>{
 const data=await fixture()
 for(const r of data.tracker){delete r.choice;delete r.at}
 const day='2026-12-28',floor=updates.workSequence??2
 const work={day,output:output(day,snapshot.records,updates.deliveries),version:release.version,
  decisionSequence:floor,total:0,jobs:[],issues:[],pendingChoices:[]}
 const docs=targets(snapshot.records,[],day).map(d=>({...d,checked:at,attempted:at,failed:false,hash:'a'.repeat(64)}))
 const watch={format:2,records:docs}
 const replay=(rows,w=work)=>replayDirectory(data,release,at,w,{...watch,records:rows})
 const first=replay(docs)
 assert.ok(first.watch.targets>0)
 assert.equal(first.watch.review,0)
 assert.equal(first.watch.missing,0)
 assert.doesNotMatch(JSON.stringify(first),/ES-|https:|aaa{20}/)
 assert.throws(()=>replayDirectory(data,release,at,undefined,watch),/watch/i)
 assert.throws(()=>replayDirectory(data,release,at,work,null),/watch/i)
 for(const kind of ['listing',undefined]){
  const doc=docs.find(r=>r.kind===kind)
  const rest=docs.filter(r=>r!==doc)
  const held={...work,jobs:[{project:doc.id,revision:doc.revision,sequence:0,type:'check source'}],total:1}
  // A retained record can share a URL and slot across revisions.
  // It cannot replace a current failure, or occupy two slots under
  // the same identity. Even passed records remain internally consistent.
  const former={...doc,revision:'former'}
  const failed={...doc,failed:true}
  for(const rows of [[former,...rest,failed],[failed,...rest,former]]){
   assert.throws(()=>replay(rows),/Missing watch hold/)
   assert.equal(replay(rows,held).watch.review,1)
   for(const bad of [{kind:'file'},{n:-1},{n:'0'},{n:1.5},{hash:'bad'},{checked:'invalid'}]){
    assert.throws(()=>replay([...rest,failed,{...former,...bad}],held),/watch/i)
   }
   for(const patch of [{url:doc.url+'-second'},{n:doc.n+1},{kind:kind?undefined:'listing'}])
    assert.throws(()=>replay([...rows,{...former,...patch}],held),/watch/i)
  }
  const boundary=new Date(Date.parse(at)-(kind?3:6)*3600000)
  const withRow=patch=>[...rest,{...doc,...patch}]
  const old=boundary.toISOString(),earlier=new Date(+boundary-1).toISOString()
  assert.equal(replay(withRow({checked:old,attempted:old})).watch.review,0)
  assert.equal(replay(withRow({checked:old,attempted:undefined})).watch.review,0)
  const retry={...failed,checked:old,changed:earlier}
  // The envelope may reflect a retry for a different target. It
  // cannot make an old success current or predate a stored attempt.
  const capture=(attempted,records,w=work)=>replayDirectory(data,release,at,w,{...watch,attempted,records})
  const priorTime=new Date(Date.parse(at)-60000).toISOString()
  const before=rest.map(r=>({...r,checked:priorTime,attempted:priorTime}))
  for(const stamp of ['invalid',null,new Date(Date.parse(at)+1).toISOString(),priorTime])
   assert.throws(()=>capture(stamp,[...before,doc]),/watch/i)
  assert.throws(()=>capture(priorTime,[...before,retry],held),/watch/i)
  assert.throws(()=>capture(priorTime,[...before,{...doc,attempted:undefined}]),/watch/i)
  const legacy={...doc,checked:priorTime,attempted:undefined}
  const baseline=capture(priorTime,[...before,legacy])
  const later=capture(at,[...before,legacy],work)
  assert.deepEqual(later.watch.window.rows,baseline.watch.window.rows)
  assert.equal(later.watch.window.attempted,at)
  assert.notEqual(later.watch.window.digest,baseline.watch.window.digest)
  assert.equal(capture(at,[...before,retry],held).watch.review,1)
  // A fresh deployment can append an exact checked-in baseline
  // to the previously stored envelope. No field substitution.
  const seed=independentSeed(docs)
  assert.ok(seed)
  const early=new Date(Date.parse(seed.attempted)-1).toISOString()
  const stale=docs.map(d=>({...d,checked:early,attempted:early}))
  const parked={...data,tracker:data.tracker.map(d=>({...d,choice:'pass',at}))}
  const seeded=extra=>replayDirectory(parked,release,at,work,{...watch,attempted:early,records:[...stale,extra]})
  assert.equal(seeded(structuredClone(seed)).watch.targets,0)
  assert.throws(()=>seeded({...seed,hash:'e'.repeat(64)}),/watch/i)
  for(const bad of [{...retry,attempted:earlier},{...retry,changed:at},
    {...retry,checked:null},{...retry,failed:false},{...doc,checked:null},{...doc,attempted:old}]){
   assert.throws(()=>replay([...rest,bad],held),/watch/i)
   for(const rows of [[...rest,retry,{...bad,revision:'former'}],[{...bad,revision:'former'},retry,...rest]])
    assert.throws(()=>replay(rows,held),/watch/i)
   assert.throws(()=>watchWindow(at,[[doc,bad]]),/checkpoint/i)
  }
  assert.equal(replay([retry,...rest,{...former,attempted:undefined}],held).watch.review,1)
  for(const rows of [rest,withRow({revision:'former'}),withRow({url:doc.url+'?other'}),
    withRow({checked:earlier,attempted:earlier}),withRow({changed:at}),withRow({failed:true}),
    withRow({checked:undefined,failed:true,hash:undefined})]){
   assert.throws(()=>replay(rows),/watch/i)
   assert.throws(()=>replay(rows,{...held,jobs:[{...held.jobs[0],type:'deadline'}]}),/watch/i)
   const result=replay(rows,held)
   assert.equal(result.watch.review,1)
   assert.equal(result.watch.missing,Number(!rows.some(r=>r.id===doc.id&&r.url===doc.url&&r.revision===doc.revision)))
   assert.equal(replay(rows.toReversed(),held).watch.review,1)
  }
  for(const rows of [[...docs,doc],withRow({kind:kind?undefined:'listing'}),withRow({n:99}),
    withRow({hash:null}),withRow({checked:'2027-01-01T00:00:00.000Z'}),withRow({failed:'false'})])
   assert.throws(()=>replay(rows,held),/watch/i)
  const passed=structuredClone(data)
  Object.assign(passed.tracker.find(r=>r.id===doc.id),{choice:'pass',at})
  const after=replayDirectory(passed,release,at,work,{...watch,records:rest})
  assert.equal(after.watch.review,0)
  assert.ok(after.watch.targets<first.watch.targets)
  for(const patch of [{kind:kind?undefined:'listing'},{n:doc.n+100}]){
   assert.throws(()=>replayDirectory(passed,release,at,work,{...watch,records:withRow(patch)}),/watch/i)
  }
 }
})

import {watchWindow} from '../scripts/watch-window.mjs'

test('only same-target observations after the prior capture count as new watch checks',()=>{
 for(const kind of ['listing',undefined]){
  const a={id:'ES-private',revision:'revision 1',url:'https://example.org/one',kind,n:0}
  const b={...a,n:1,url:'https://example.org/two'}
  const stamp=offset=>new Date(Date.parse(at)+offset).toISOString()
  const near={kind,checked:stamp(-(kind?3:6)*3600000)}
  const prior=watchWindow(at,[[a,near],[b,undefined]]).window
  assert.deepEqual(prior,watchWindow(at,[[b,undefined],[a,near]]).window)
  assert.doesNotMatch(JSON.stringify(prior),/ES-|revision|https:/)
  const stale=watchWindow(stamp(1),[[a,near],[b,{checked:at}]],prior)
  assert.deepEqual(stale.delta,{paired:2,removed:0,added:0,enteredReview:1,stillHeld:0,
   leftReview:1,newerChecks:0,regressed:0,missing:0})
  const next=watchWindow(stamp(3),[[a,{checked:stamp(2)}],[b,undefined]],stale.window)
  assert.deepEqual(next.delta,{paired:2,removed:0,added:0,enteredReview:1,stillHeld:0,
   leftReview:1,newerChecks:1,regressed:1,missing:1})
  for(const edit of [{revision:'rev2'},{id:'other'},{n:5},{url:b.url},{kind:kind?undefined:'listing'}]){
   const {delta}=watchWindow(stamp(4),[[{...a,...edit},{checked:stamp(4)}]],prior)
   assert.deepEqual([delta.added,delta.removed,delta.paired,delta.newerChecks],[1,2,0,0])
  }
  for(const r of [{...near,failed:true},{...near,changed:near.checked},undefined]){
   assert.equal(watchWindow(stamp(3),[[a,r]],stale.window).delta.stillHeld,1)
  }
  assert.throws(()=>watchWindow(stamp(3),[[a,{...near,changed:at}]],stale.window),/checkpoint/)
  for(const bad of [null,{...prior,at:stamp(-1)},{...prior,rows:[]},prior])
   assert.throws(()=>watchWindow(bad===prior?at:stamp(4),[],bad),/checkpoint/)
  assert.throws(()=>watchWindow(at,[[a,near],[a,near]]),/checkpoint/)
  assert.throws(()=>watchWindow(at,[[a,{checked:stamp(1)}]]),/checkpoint/)
 }
})

test('watch checkpoints quarantine a changed fingerprint at the same check and separate failed retries',()=>{
 for(const kind of ['listing',undefined]){
  const target={id:'ES-private',revision:'private revision',url:'https://example.org/private',kind,n:2}
  const stamp=n=>new Date(Date.parse(at)+n).toISOString()
  const first={kind,hash:'a'.repeat(64),checked:at,failed:false}
  const run=(n,r,prior)=>watchWindow(stamp(n),[[target,r]],prior?.window)
  const start=run(0,first)
  const changed={...first,hash:'b'.repeat(64)}
  const conflict=run(1,changed,start)
  assert.equal(conflict.evidence.sameCheckChanges,1)
  assert.equal(conflict.delta.enteredReview,1)
  assert.equal(conflict.delta.newerChecks,0)
  const again=run(2,changed,conflict)
  assert.equal(again.evidence.sameCheckChanges,0)
  assert.equal(again.delta.stillHeld,1)
  const age=(kind?3:6)*3600000
  const fail=run(age,{...changed,failed:true},again)
  assert.equal(fail.evidence.failedPastThreshold,0)
  const stale=run(age+1,{...changed,failed:true},fail)
  assert.equal(stale.evidence.failedPastThreshold,1)
  assert.equal(stale.delta.stillHeld,1)
  const unknown=run(age+2,{...changed,checked:null,failed:true},stale)
  assert.equal(unknown.evidence.noTimestamp,1)
  assert.equal(unknown.delta.newerChecks,0)
  assert.equal(unknown.delta.regressed,1)
  const back=run(age+3,{...first,checked:stamp(age+3)},unknown)
  assert.equal(back.delta.newerChecks,0)
  assert.equal(back.delta.leftReview,1)
  const normal=run(3,{...changed,checked:stamp(3)},again)
  assert.equal(normal.delta.leftReview,1)
  assert.equal(normal.delta.newerChecks,1)
  assert.doesNotMatch(JSON.stringify(conflict),/private|https:|a{32}|b{32}/)
  assert.throws(()=>run(1,{...first,hash:'truncated'},start),/checkpoint/)
 }
})

test('a missing or regressed watch cannot substitute a different fingerprint at the old time',()=>{
 const t={id:'private',revision:'r',url:'https://example.org/private',kind:'listing',n:0}
 const stamp=n=>new Date(Date.parse(at)+n).toISOString()
 const first={kind:t.kind,hash:'c'.repeat(64),checked:at}
 const next={...first,hash:'d'.repeat(64)}
 const run=(n,row,prior)=>watchWindow(stamp(n),[[t,row]],prior?.window)
 const start=run(0,first)
 for(const loss of [undefined,{...first,checked:null,failed:true},{...first,checked:stamp(-1)},
   {...first,failed:true,hash:null}]){
  const gap=run(1,loss,start)
  assert.equal(gap.evidence.quarantined,1)
  assert.equal(gap.delta.enteredReview,1)
  const returned=run(2,next,gap)
  assert.equal(returned.delta.stillHeld,1)
  assert.equal(returned.delta.newerChecks,0)
  const failed=run(3,{...next,failed:true,checked:stamp(3)},returned)
  const repeat=run(4,{...next,checked:stamp(3)},failed)
  assert.equal(repeat.evidence.quarantined,1)
  const restored=run(5,{...next,checked:stamp(5)},repeat)
  assert.equal(restored.delta.leftReview,1)
  assert.equal(restored.delta.newerChecks,1)
  const direct=run(2,{...next,checked:stamp(2)},gap)
  assert.equal(direct.delta.leftReview,1)
  assert.equal(direct.delta.newerChecks,loss?.checked?1:0)
  assert.doesNotMatch(JSON.stringify(restored),/private|https:|c{32}|d{32}/)
 }
})

test('a failed retry retaining only the timestamp cannot conceal a same-time proof change',()=>{
 const stamp=n=>new Date(Date.parse(at)+n).toISOString()
 const t={id:'private',revision:'r',url:'https://example.org/private',kind:'listing',n:0}
 const first={kind:t.kind,checked:at,hash:'a'.repeat(64)}
 const second={...first,hash:'b'.repeat(64)}
 const run=(n,row,prior,target=t)=>watchWindow(stamp(n),[[target,row]],prior?.window)
 const baseline=run(0,first)
 const retry={...first,failed:true,hash:null}
 const lost=run(1,retry,baseline),again=run(2,retry,lost)
 assert.equal(again.window.rows[0][3],null)
 for(const [row,changes] of [[first,0],[second,1]]){
  const back=run(3,row,again)
  assert.equal(back.evidence.sameCheckChanges,changes)
  assert.equal(back.delta.stillHeld,1)
  assert.equal(back.delta.newerChecks,0)
  assert.equal(run(4,row,back).evidence.sameCheckChanges,0)
  const restored=run(4,{...row,checked:stamp(4)},back)
  assert.equal(restored.delta.leftReview,1)
  assert.equal(restored.delta.newerChecks,1)
  assert.equal(restored.window.rows[0].length,5)
 }
 for(const other of [undefined,{...retry,checked:null},{...retry,checked:stamp(2)}]){
  const gap=run(3,other,again)
  assert.equal(run(4,second,gap).evidence.sameCheckChanges,0)
 }
 const replaced=run(3,second,again,{...t,revision:'next'})
 assert.equal(replaced.evidence.sameCheckChanges,0)
 assert.equal(replaced.delta.paired,0)
 assert.doesNotMatch(JSON.stringify(again),/private|https:|a{32}|b{32}/)
})

test('timestamp-only watch checkpoints bind the target and never renew a failed retry at the age boundary',async()=>{
 const {createHash}=await import('node:crypto')
 const stamp=n=>new Date(Date.parse(at)+n).toISOString()
 for(const kind of [undefined,'listing']){
  const t={id:'private',revision:'R1',url:'https://example.org/private',kind,n:2}
  const age=(kind?3:6)*3600000
  const first={kind,checked:at,hash:'e'.repeat(64)}
  const run=(ms,r,w,target=t)=>watchWindow(stamp(ms),[[target,r]],w)
  const base=run(0,first).window
  const aged=run(age+1,{checked:at,hash:first.hash},base)
  assert.equal(aged.delta.enteredReview,1)
  const retry={checked:at,failed:true}
  const exact=run(age,retry,base)
  assert.equal(exact.evidence.failedPastThreshold,0)
  const lost=run(age+1,retry,exact.window)
  assert.equal(lost.evidence.failedPastThreshold,1)
  assert.equal(lost.delta.stillHeld,1)
  const row=lost.window.rows[0]
  assert.deepEqual(row,[base.rows[0][0],at,'review',null,true,base.rows[0][3]])
  const seal=rows=>{
   const when=lost.window.at
   return {at:when,rows,digest:createHash('sha256').update(JSON.stringify([when,rows])).digest('hex')}
  }
  // Recompute the outer checksum to exercise semantic validation.
  for(const [i,value] of [[0,''],[1,null],[1,stamp(age+3)],[2,'fresh'],[2,'missing'],
    [3,row[5]],[4,false],[5,'invalid'],[5,null]]){
   assert.throws(()=>run(age+2,first,seal([row.with(i,value)])),/checkpoint/)
  }
  const changed={...first,hash:'f'.repeat(64)}
  for(const edit of [{id:'other'},{revision:'R2'},{url:t.url+'/2'},{n:3},{kind:kind?undefined:'listing'}]){
   const target={...t,...edit}
   const next=run(age+2,{...changed,kind:target.kind},lost.window,target)
   assert.deepEqual([next.delta.paired,next.delta.added,next.delta.removed,next.delta.newerChecks],[0,1,1,0])
   assert.equal(next.evidence.sameCheckChanges,0)
  }
  const back=run(age+2,changed,lost.window)
  assert.equal(back.evidence.sameCheckChanges,1)
  assert.equal(back.delta.newerChecks,0)
  const legacy=run(age+2,changed,seal([row.slice(0,3)]))
  assert.equal(legacy.evidence.sameCheckChanges,0)
  assert.equal(legacy.delta.stillHeld,1)
  assert.throws(()=>run(age+2,{...first,kind:'other'},lost.window),/checkpoint/)
  assert.doesNotMatch(JSON.stringify(lost),/private|https:|e{32}/)
 }
})

test('shared watch routes cannot swap sibling observations on a revision change',()=>{
 const stamp=n=>new Date(Date.parse(at)+n).toISOString()
 const a={id:'private-A',revision:'1',url:'https://example.org/private',n:0,kind:'listing'}
 const b={...a,id:'private-B',n:1}
 const fresh={...a,checked:at,hash:'b'.repeat(64)}
 const base=watchWindow(at,[[a,fresh],[b,undefined]]).window
 const next={...b,revision:'2'}
 const run=row=>watchWindow(stamp(1),[[next,row],[a,{checked:at,failed:true}]],base)
 for(const row of [false,[],fresh,{...b,checked:at},{...next,n:0},{...next,id:a.id},
   {url:a.url+'/other'},{kind:'wrong'},...['',false,0,[],{},stamp(2),'not a date'].map(checked=>({checked}))])
  assert.throws(()=>run(row),/checkpoint/)
 for(const row of [undefined,{...next,failed:true},{...next,checked:at,failed:true}]){
  const result=run(row)
  assert.deepEqual(result.delta,{added:1,removed:1,paired:1,enteredReview:1,
   stillHeld:0,leftReview:0,newerChecks:0,regressed:0,missing:row?0:1})
  assert.equal(result.evidence.quarantined,1)
  assert.doesNotMatch(JSON.stringify(result),/private|https:|b{32}/)
 }
})

test('watch capture time cannot roll back through a retry, a deployment seed or a legacy read',async()=>{
 const data=await fixture(),day='2026-12-28'
 for(const r of data.tracker){delete r.choice;delete r.at}
 const work={day,output:output(day,snapshot.records,updates.deliveries),version:release.version,
  decisionSequence:updates.workSequence??2,total:0,jobs:[],issues:[],pendingChoices:[]}
 const stamp=n=>new Date(Date.parse(at)+n*1000).toISOString()
 const docs=targets(snapshot.records,[],day).map(d=>({...d,checked:stamp(-6),attempted:stamp(-6),failed:false,hash:'a'.repeat(64)}))
 const seed=independentSeed(docs)
 assert.ok(seed)
 const run=(n,attempted,prior,records=docs,w=work)=>replayDirectory(data,release,stamp(n),w,
  {format:2,attempted,records},prior).watch
 const legacy=run(0,undefined)
 const first=run(1,stamp(-2),legacy.window)
 assert.equal(first.delta.newerChecks,0)
 const failed={...docs[0],failed:true,attempted:stamp(-2)}
 const held={...work,jobs:[{project:failed.id,revision:failed.revision,sequence:0,type:'check source'}],total:1}
 const retry=run(2,stamp(-2),first.window,[failed,...docs.slice(1)],held)
 assert.equal(retry.delta.enteredReview,1)
 assert.equal(retry.delta.newerChecks,0)
 for(const prior of [first,retry,run(3,undefined,retry.window),run(4,stamp(-2),retry.window,[...docs,seed])]){
  assert.throws(()=>run(5,stamp(-3),prior.window),/checkpoint/)
  assert.throws(()=>run(5,stamp(5),{...prior.window,attempted:stamp(-4)}),/checkpoint/)
  assert.equal(run(5,stamp(5),prior.window).delta.newerChecks,0)
 }
 const next=run(6,stamp(6),retry.window,[{...docs[0],checked:stamp(6),attempted:stamp(6)},...docs.slice(1)])
 assert.equal(next.delta.newerChecks,1)
 assert.equal(next.delta.leftReview,1)
 assert.doesNotMatch(JSON.stringify(next),/ES-|https:|a{32}/)
})

test('same-envelope watch replacements cannot refresh an older sibling or erase a retained retry',()=>{
 const stamp=n=>new Date(Date.parse(at)+n).toISOString()
 const make=i=>({id:'private-'+i,url:'https://example.org/private',n:i,revision:'v1',kind:'listing'})
 const success=(target,n)=>[target,{...target,checked:stamp(n),attempted:stamp(n),failed:false,hash:'a'.repeat(64)}]
 const [a,b,c,d]=[0,1,2,3].map(make)
 const renew=t=>({...t,revision:'v2'})
 const before=[success(a,-2),success(b,-1),success(c,-3),success(d,-1)]
 const prior=watchWindow(at,before,undefined,at).window
 const retry=[c,{...before[2][1],attempted:at,failed:true}]
 const next=[success(renew(b),0),retry,success(d,-4),success(renew(a),-2)]
 const after=watchWindow(stamp(1),next,prior,at)
 assert.deepEqual(after.delta,{paired:2,added:2,removed:2,enteredReview:2,stillHeld:0,leftReview:0,
  newerChecks:0,regressed:1,missing:0})
 assert.equal(after.evidence.quarantined,1)
 assert.deepEqual(watchWindow(stamp(1),next.toReversed(),prior,at),after)
 const held=watchWindow(stamp(2),next.with(2,before[3]),after.window,at)
 assert.equal(held.delta.stillHeld,2)
 assert.equal(held.delta.newerChecks,0)
 const clean=watchWindow(stamp(4),next.with(2,success(d,3)),held.window,stamp(3))
 assert.equal(clean.delta.stillHeld,1)
 assert.equal(clean.delta.leftReview,1)
 assert.equal(clean.delta.newerChecks,1)
 assert.equal(clean.evidence.quarantined,0)
 assert.doesNotMatch(JSON.stringify(clean),/private|https:|a{32}/)
})

test('a retained watch revision and a deployment seed cannot replace a missing active slot or repair another retry',async()=>{
 const data=await fixture(),day='2026-12-28'
 for(const r of data.tracker){delete r.choice;delete r.at}
 const stamp=n=>new Date(Date.parse(at)+n*1000).toISOString()
 const docs=targets(snapshot.records,[],day).map(d=>({...d,checked:stamp(-5),attempted:stamp(-5),failed:false,hash:'a'.repeat(64)}))
 const a=docs.find(d=>d.revision),b=docs.find(d=>d.id!==a.id&&!d.revision)??docs.find(d=>d.id!==a.id)
 const others=docs.filter(d=>d!==a&&d!==b)
 const seed=independentSeed(docs)
 assert.ok(a&&b&&seed)
 const run=(n,rows,prior,holds=[])=>{
  // A legacy watch uses an empty revision, while the work row
  // carries the project's own revision (possibly absent).
  const jobs=holds.map(({id})=>({project:id,revision:snapshot.records.find(p=>p.id===id).revision,
   sequence:0,type:'check source'}))
  const work={day,output:output(day,snapshot.records,updates.deliveries),version:release.version,
   decisionSequence:updates.workSequence??2,total:jobs.length,jobs,issues:[],pendingChoices:[]}
  return replayDirectory(data,release,stamp(n),work,{format:2,attempted:stamp(n),records:[...rows,seed]},prior).watch
 }
 const base=run(0,docs)
 const old={...a,revision:'former'},retry={...b,hash:null,failed:true,attempted:stamp(1)}
 const rows=[old,retry,...others]
 for(const holds of [[a],[b]])assert.throws(()=>run(1,rows,base.window,holds),/Missing watch hold/)
 const missing=run(1,rows,base.window,[a,b])
 assert.deepEqual([missing.missing,missing.review,missing.delta.enteredReview,missing.evidence.quarantined],[1,2,2,2])
 assert.deepEqual(missing.window,run(1,rows.toReversed(),base.window,[b,a]).window)
 const replaced=run(2,[old,a,{...b,hash:'b'.repeat(64)},...others],missing.window)
 assert.deepEqual([replaced.delta.stillHeld,replaced.evidence.sameCheckChanges,replaced.delta.newerChecks],[2,1,0])
 const fresh=(r,n)=>({...r,checked:stamp(n),attempted:stamp(n)})
 const recovery=run(3,[old,fresh(a,3),retry,...others],replaced.window,[b])
 assert.deepEqual([recovery.delta.leftReview,recovery.delta.newerChecks,recovery.evidence.quarantined],[1,1,1])
 const final=run(4,[fresh(a,3),fresh(b,4),...others],recovery.window)
 assert.deepEqual([final.delta.leftReview,final.delta.newerChecks,final.evidence.quarantined],[1,1,0])
 assert.doesNotMatch(JSON.stringify(missing),/ES-|https:|a{32}|former/)
})

test('a projected document slot still requires a unique original slot and an exact current target',async()=>{
 const data=await fixture()
 for(const r of data.tracker){delete r.choice;delete r.at}
 const day='2026-12-28',work={day,output:output(day,snapshot.records,updates.deliveries),version:release.version,
  decisionSequence:updates.workSequence??2,total:0,jobs:[],issues:[],pendingChoices:[]}
 const docs=targets(snapshot.records,[],day).map(d=>({...d,checked:at,attempted:at,failed:false,hash:'b'.repeat(64)}))
 const file=docs.find(d=>!d.kind&&docs.some(x=>x.id===d.id&&x.n!==d.n))
 const peer=docs.find(x=>x.id===file.id&&x.n!==file.n)
 const run=patch=>replayDirectory(data,release,at,work,{format:2,attempted:at,
  records:docs.map(d=>d===file?{...d,...patch}:d)})
 assert.equal(run({observedSlot:100}).watch.missing,0)
 for(const observedSlot of [peer.n,file.n,-1,null,'1',.5])
  assert.throws(()=>run({observedSlot}),/watch origin/i)
 for(const patch of [{n:100},{kind:'listing'},{revision:'previous'},{url:file.url+'?other'}])
  assert.throws(()=>run({observedSlot:101,...patch}),/watch/i)
})

test('a shared original watch position needs an exact deployment seed and a distinct current peer',async()=>{
 const data=await fixture()
 for(const r of data.tracker){delete r.choice;delete r.at}
 const day='2026-12-28'
 const docs=targets(snapshot.records,[],day)
 const same=(a,b)=>a.id===b.id&&a.revision===b.revision
 const seed=seeds.find(s=>docs.some(d=>same(d,s)&&d.url===s.url&&s.n!==d.n)&&
  docs.some(d=>same(d,s)&&d.url!==s.url&&d.n!==s.n))
 assert.ok(seed)
 const peer=docs.find(d=>same(d,seed)&&d.url!==seed.url&&d.n!==seed.n)
 const rows=docs.filter(d=>!same(d,seed)||d.url!==seed.url)
  .map(d=>({...d,n:d===peer?seed.n:d.n,checked:at,attempted:at,failed:false,hash:'b'.repeat(64)}))
 const records=watchRecords(rows,docs,[seed]),appended=records.at(-1)
 const jobs=[{project:seed.id,revision:seed.revision,sequence:0,type:'check source'}]
 const run=(entries,holds=jobs)=>{
  const work={day,output:output(day,snapshot.records,updates.deliveries),version:release.version,
   decisionSequence:updates.workSequence??2,total:holds.length,jobs:holds,issues:[],pendingChoices:[]}
  return replayDirectory(data,release,at,work,{format:2,attempted:at,records:entries}).watch
 }
 assert.equal(appended.deploymentSeed,true)
 const check=run(records)
 assert.equal(check.missing,0)
 assert.equal(check.review,1)
 assert.deepEqual(check.window,run(records.toReversed()).window)
 assert.throws(()=>run(records,[]),/Missing watch hold/)
 for(const patch of [{deploymentSeed:false},{deploymentSeed:undefined},{observedSlot:123},
  {hash:'c'.repeat(64)},{checked:at,attempted:at},{failed:true},{extra:true}]){
  assert.throws(()=>run(records.with(-1,{...appended,...patch})),/watch/i)
 }
 assert.throws(()=>run(records.filter(r=>r.url!==peer.url)),/watch/i)
})

test('named product audit separates saved flags, ambiguous routes and actual same-source screens',async()=>{
 const {goodsAudit}=await import('../scripts/replay-directory.mjs')
 const {prepare}=await import('../public/trades.js')
 const title='Printed egg cartons',due='2027-01-14',href='https://example.org/bids'
 const job={feed:'ny',id:'123',buyer:'Example',due,href,type:'screen',label:'Packaging',key:'one'}
 const block=(key,id,buyer,match,url=href)=>({key,name:key,checked:at,state:'NY',initial:false,stale:false,
  rows:[[id,title,buyer,due,url,match,'','2026-12-20','']]})
 const ny=block('ny','123','Example',1)
 const peer={...block('gc1','GC-123','New York · verify issuer',0,href+'2'),platform:'GovernmentContracts.us'}
 const blocks=[ny,peer,{...block('older','999','Other',1),stale:true}]
 const cards=prepare({blocks,tracker:[]},new Date(at))
 const check=(jobs,all=blocks)=>goodsAudit(all,cards,jobs)
 const expected={open:3,stale:1,titleOnly:1,imported:1,linkedScreens:1,ambiguous:0}
 assert.deepEqual(check([job]),expected)
 for(const edit of [{feed:'gc'},{buyer:'Another'},{due:'2027-01-15'},{type:'verify date'},
  {href:href+'/'},{id:'GC-123'},{project:'X'}])
  assert.deepEqual(check([{...job,...edit}]),{...expected,linkedScreens:0})
 const conflict={...expected,linkedScreens:0,ambiguous:1}
 assert.deepEqual(check([job,{...job,key:'two'}]),conflict)
 assert.deepEqual(check([{...job,label:'Printed egg cartons Lot 2'}]),conflict)
 assert.deepEqual(check([{...job,label:title}]),expected)
 const lot=structuredClone(ny)
 lot.rows[0][1]='Printed egg cartons Lot 2'
 assert.deepEqual(check([job],[lot,...blocks]),conflict)
 assert.deepEqual(check([job],[...blocks,structuredClone(ny)]),expected)
 assert.deepEqual(check([job],blocks.toReversed()),expected)
})

test('WEBS amendment banners bind only exact Washington screen titles and routes',async()=>{
 const {goodsAudit}=await import('../scripts/replay-directory.mjs')
 const {prepare}=await import('../public/trades.js')
 const label='Promotional & Branded Products-Restricted Licensees'
 const due='2027-01-15',href='https://pr-webs-vendor.des.wa.gov/Search_BidDetails.aspx?ID=12345'
 const job={feed:'wa',id:'WA-12345',buyer:'Washington WEBS',due,href,type:'screen',label,key:'one'}
 function audit(change={},prefix='Amended 2026-12-14 · ',body=label,duplicate=false){
  const task={...job,...change}
  const block={key:task.feed,name:task.buyer,checked:at,state:'WA',initial:false,stale:false,
   rows:[[task.id,prefix+body,task.buyer,due,task.href,1,'','','']]}
  const cards=prepare({blocks:[block],tracker:[]},new Date(at))
  return goodsAudit([block],cards,duplicate?[task,{...task,key:'two'}]:[task])
 }
 assert.equal(audit().linkedScreens,1)
 assert.equal(audit({},'Amended 2026-12-14 · ',label,true).ambiguous,1)
 for(const edit of [{id:'WA-12346'},{feed:'gc'},{buyer:'Other'},{href:href+'&other=1'},
  {href:'https://example.org/Search_BidDetails.aspx?ID=12345'},{label:label+' Lot 1'}]){
  assert.equal(audit(edit).linkedScreens,0)
 }
 for(const prefix of ['Amended 2026-02-29 · ','Amended 2027-01-16 · ','Updated 2026-12-14 · ','Amended 2026-12-14 · Extra · '])
  assert.equal(audit({},prefix).linkedScreens,0)
})
