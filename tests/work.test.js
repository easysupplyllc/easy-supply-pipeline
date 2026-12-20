import {slots} from '../src/network.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {plan} from '../src/work.js'
import {retain} from '../src/backlog.js'
import {classify} from '../src/markets.js'
import worker,{ReviewLog} from '../src/worker.js'
const now='2026-12-20T01:00:00Z'
const item={kind:'Solicitation',id:'SALE1234',buyer:'Schools',due:'2026-12-26',label:'Promotional goods',groups:['Promotional goods'],href:'https://example.org/bid'}
const feed={items:[item],key:'ia',read:10,status:'updated'}
const project={id:'ES-300',code:item.id,stage:'Active review',revision:'a',due:'2026-12-26T12:00',links:[]}
const build=(s=feed,c=[],p=[],r={})=>plan([s],{records:[]},c,p,now,r)
test('retain disappearance, expire, and recover listings without duplicates',async()=>{
 const empty={...feed,items:[]}
 const missing=retain(null,feed,empty,now)
 const lost=await build({...empty,missing})
 assert.equal(lost.jobs[0].type,'missing')
 assert.equal(retain(missing,empty,feed,now).items.length,0)
 assert.equal(retain(missing,empty,empty,'2027-01-01T12:00Z').items.length,0)
 assert.equal((await build({...feed,missing})).total,1)
})
test('ET day boundary, unchanged feed, revision invalidates deferral',async()=>{
 const q=await build()
 assert.equal(q.day,'2026-12-19')
 assert.equal(q.digest,(await build({...feed,checked:now})).digest)
 const receipt={[q.jobs[0].key]:'2026-12-21T00:00:00Z'}
 assert.equal((await build(feed,[],[],receipt)).total,0)
 assert.equal((await build({...feed,items:[{...item,due:'2026-12-25'}]},[],[],receipt)).total,1)
 assert.equal((await build({...feed,items:[{...item,due:'2026-12-19'}]})).total,1)
 assert.equal((await build({...feed,items:[{...item,due:null}]})).jobs[0].type,'verify date')
})
test('preserve decisions, skip passed, flag outages and near deadlines',async()=>{
 const choice={id:project.id,revision:'a',choice:'produce',sequence:3}
 assert.equal((await build(feed,[choice],[project])).jobs[0].type,'prepare')
 assert.equal((await build(feed,[{...choice,choice:'pass'}],[project])).total,0)
 assert.equal((await build(feed,[],[{...project,due:'2026-12-20T12:00'}])).jobs[0].type,'deadline')
 assert.equal((await build({...feed,status:'offline'},null)).issues.length,2)
 assert.equal((await build(feed,[],[project])).total,0)
})
test('priority notices and foodservice coverage',async()=>{
 const items=[{...item,id:'ALT',groups:['Other']},item]
 assert.equal((await build({...feed,items})).jobs[0].id,item.id)
 for(const v of ['compostable hinged food trays','disposable cutlery','bagasse clamshells'])assert.ok(classify(v).includes('Foodservice disposables'))
})
test('read-only work snapshot, no external calls or writes',async()=>{
 const env={PUBLIC_READ_ONLY:'true',REVIEW_LOG:{getByName:()=>({fetch:(url,opts)=>new ReviewLog({storage:{get:()=>null,list:()=>new Map()}}).fetch(new Request(url,opts))})}}
 for(const path of ['work','work/all']){
  const call=(method='GET',e=env)=>worker.fetch(new Request('https://example.org/api/'+path,{method}),e)
  assert.equal((await call('POST')).status,405)
  assert.equal((await call('GET',{})).status,403)
  const res=await call()
  assert.equal(res.status,200)
  const q=await res.json()
  assert.equal(q.feeds,slots.length-39-8-(slots.filter(b=>b.format==='gc').length-1)-2+6)
  assert.equal(q.jobs.length,path==='work'?Math.min(8,q.total):q.total)
 }
})
test('match physical supplies independently of service and software listings',()=>{
 for(const t of ['Customer Plastic Library Card/Key Tag Combination Sets','Plastic tube sleeves','Safety Supplies','Compostable foodservice products','Janitorial and sanitation supplies'])assert.ok(classify(t).length,t)
 for(const t of ['Janitorial services','Key management software','OSHA safety consulting'])assert.deepEqual(classify(t),[])
})

import {beforeCutoff,easternCutoff,cutoffClock} from '../public/cutoff.js'
test('Eastern deadline alerts use elapsed time across both clock changes',async()=>{
 const queue=async(due,at,c=[])=>plan([],{records:[]},c,[{...project,due}],at)
 const spring='2027-03-15T12:00'
 assert.equal((await queue(spring,'2027-03-12T15:59:59Z')).total,0)
 assert.equal((await queue(spring,'2027-03-12T16:00:00Z')).jobs[0].type,'deadline')
 assert.equal((await queue(spring,'2027-03-15T16:00:00Z')).total,0)
 const fall='2027-11-08T12:00'
 assert.equal((await queue(fall,'2027-11-05T16:59:59Z')).total,0)
 assert.equal((await queue(fall,'2027-11-05T17:00:00Z')).jobs[0].type,'deadline')
 const c={id:project.id,revision:'a',choice:'produce',sequence:1}
 for(const due of ['2027-03-14T02:30','2027-11-07T01:30','2027-02-29T10:00','2027-04-03','2027-01-01T24:00']){
  assert.equal(easternCutoff(due),null)
  assert.equal(beforeCutoff(due,Date.parse(now)),false)
  const q=await queue(due,now,[c])
  assert.equal(q.jobs[0].type,'check source')
  assert.ok(q.issues.includes(project.id+' verify Eastern cutoff'))
  assert.equal((await queue(due,now,[{...c,choice:'pass'}])).total,0)
 }
})
test('clock labels preserve minutes when seconds are zero and close exactly on the last second',()=>{
 assert.equal(cutoffClock('2027-01-02T00:00'),'12 AM')
 assert.equal(cutoffClock('2027-01-02T12:30:00'),'12:30 PM')
 assert.equal(cutoffClock('2027-01-02T23:59:59'),'11:59:59 PM')
 assert.equal(beforeCutoff('2027-01-02T23:59:59',Date.parse('2027-01-03T04:59:58.999Z')),true)
 assert.equal(beforeCutoff('2027-01-02T23:59:59',Date.parse('2027-01-03T04:59:59Z')),false)
})

import {issuerClock} from '../src/issuer-clock.js'
const ion=slots.find(b=>b.key==='iwaliefisd')
const timed={...item,href:'https://aliefisd.ionwave.net/PublicDetail.aspx?bidID=22&SourceType=1',close:'11:00:00 AM (CT)'}
test('US issuer times preserve wall readings and hold DST gaps, duplicate hours and missing zones',()=>{
 const clock=(due,close)=>issuerClock(ion,{...timed,due,close})
 assert.equal(clock('2027-01-12','12:00:01 AM (PT)').utc,'2027-01-12T08:00:01.000Z')
 assert.equal(clock('2027-07-12','12:00:01 PM (MT)').utc,'2027-07-12T18:00:01.000Z')
 assert.equal(clock('2027-03-14','02:30:00 AM (ET)').utc,null)
 assert.equal(clock('2027-11-07','01:30:00 AM (CT)').utc,null)
 assert.equal(clock('2027-01-12','11:00:00 AM').utc,null)
 assert.equal(clock('2027-01-12','11:00 AM (CT)').utc,null)
 assert.equal(issuerClock(ion,item),undefined)
 assert.doesNotMatch(JSON.stringify(clock('2027-01-12','untrusted')),/untrusted/)
})
test('same-day time change on a current exact posting holds production without changing the choice',async()=>{
 const p={...project,links:[{url:timed.href}]}
 const choice={id:p.id,revision:p.revision,choice:'produce',sequence:5}
 const run=(close,status='updated',vote=choice)=>build({...feed,key:ion.key,status,items:[{...timed,close}]},[vote],[p])
 assert.equal((await run(timed.close)).jobs[0].type,'prepare')
 const result=await run('11:00:01 AM (CT)')
 assert.equal(result.jobs[0].type,'check source')
 assert.equal(result.jobs[0].clockChecks[0].clock.utc,'2026-12-26T17:00:01.000Z')
 assert.equal(result.decisionSequence,5)
 assert.equal((await run('11:00:01 AM (CT)','failed')).jobs[0].clockChecks,undefined)
 assert.equal((await run('11:00:01 AM (CT)','updated',{...choice,choice:'pass'})).jobs.length,0)
 const q=await build({...feed,key:ion.key,items:[timed]})
 assert.equal(q.jobs[0].clock.local,'2026-12-26 11:00:00 AM (CT)')
 assert.equal(choice.choice,'produce')
})
test('compare absolute issuer and tracker clocks across midnight and hold date-only changes',async()=>{
 const p={...project,links:[{url:timed.href}],due:'2026-12-26T01:00'}
 const c={id:p.id,revision:p.revision,choice:'produce',sequence:7}
 const run=async(due,close,href=timed.href)=>{
  const r=await build({...feed,key:ion.key,items:[{...timed,href,close,due}]},[c],[p])
  return r.jobs.find(j=>j.sequence===7)
 }
 assert.equal((await run('2026-12-25','10:00:00 PM (PT)')).type,'prepare')
 for(const due of ['2026-12-24','2026-12-27']){
  const job=await run(due,'10:00:00 PM (PT)')
  assert.equal(job.type,'check source')
  assert.equal(job.clockChecks[0].clock.local,due+' 10:00:00 PM (PT)')
 }
 assert.equal((await run('2026-12-27','10:00:00 PM (PT)',timed.href.replace('=22','=23'))).type,'prepare')
})
test('same Philadelphia detail across tracker revisions holds both projects independently, retaining the mirror',async()=>{
 const code='B1234567'
 const url='https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId='+code+'&external=true&parentUrl=close'
 const a={...project,agency:'City of Philadelphia, PA',code,links:[{url}]}
 const b={...a,id:'ES-301',revision:'b',agency:'City of Philadelphia',due:a.due+':00-05:00'}
 const notice={...item,state:'PA',buyer:'Pennsylvania · verify issuer',id:code,label:'Promotional goods ('+code+')'}
 const s={...feed,key:'gc',items:[notice]}
 const approve={id:a.id,revision:a.revision,sequence:4,choice:'produce'}
 const q=await build(s,[approve],[a,b])
 assert.equal(q.total,2)
 assert.ok(q.jobs.every(j=>j.type==='check source'&&j.duplicateMirrors[0].href===notice.href))
 assert.deepEqual(q.jobs.map(j=>[j.project,j.sequence,j.relatedProjects]),[[a.id,4,[b.id]],[b.id,0,[a.id]]])
 assert.ok(q.issues.some(x=>x.includes('duplicate issuer event')))
 assert.ok(!q.issues.includes(b.id+' verify Eastern cutoff'))
 const wrong=await build(s,[approve],[a,{...b,due:a.due+':00-04:00'}])
 assert.ok(wrong.issues.includes(b.id+' verify Eastern cutoff'))
 assert.ok(wrong.jobs.every(j=>j.type==='check source'))
 const pass=await build(s,[{...approve,choice:'pass'}],[a,b])
 assert.ok(!pass.jobs.some(j=>j.project===a.id))
 assert.ok(pass.jobs.some(j=>j.project===b.id&&j.type==='check source'))
 assert.ok(pass.jobs.some(j=>j.feed==='gc'))
 for(const patch of [{due:'2026-12-27'},{label:'Withdrawn '+notice.label},{label:'Lot 2 '+notice.label}]){
  const out=await build({...s,items:[{...notice,...patch}]},[],[a,b])
  assert.ok(out.jobs.some(j=>j.feed==='gc'))
 }
 const changed=await build({...s,changes:[{at:now,revised:[code],added:[]}]},[],[a,b])
 assert.ok(changed.jobs.some(j=>j.feed==='gc'))
 const other=await build(s,[],[a,{...b,links:[{url:'https://www.phlcontracts.phila.gov/bso/'}]}])
 assert.ok(!other.jobs.some(j=>j.relatedProjects))
})
test('western posting survives Eastern midnight and only exact extensions surface for verification',async()=>{
 const row={...timed,due:'2026-12-19',close:'11:00:00 PM (PT)'}
 const p={...project,links:[{url:row.href}],due:'2026-12-19T23:00'}
 const choice={id:p.id,revision:p.revision,sequence:4,choice:'produce'}
 const run=(r=row,project=p,vote=choice,status='updated',at='2026-12-20T06:59:59Z')=>
  plan([{...feed,key:ion.key,status,items:[r]}],{records:[]},[vote],project?[project]:[],at)
 const q=await run(row,null)
 assert.equal(q.past,0)
 assert.equal(q.jobs[0].clock.utc,'2026-12-20T07:00:00.000Z')
 const result=await run()
 assert.equal(result.total,1)
 const [j]=result.jobs
 assert.equal(j.type,'check source')
 assert.equal(j.possibleExtension,true)
 assert.equal(j.sequence,4)
 assert.equal(j.due,p.due)
 assert.equal(j.clockChecks[0].clock.utc,q.jobs[0].clock.utc)
 for(const args of [[row,p,{...choice,choice:'pass'}],[row,{...p,stage:'No bid'}],[row,{...p,parked:true}],
  [row,p,choice,'failed'],[row,p,choice,'updated','2026-12-20T07:00:00Z'],
  [{...row,id:'OTHER'}],[{...row,href:row.href.replace('=22','=23')}],
  [{...row,close:'11:00 PM (PT)'}],[{...row,missingSince:now}]]){
  assert.ok(!(await run(...args)).jobs.some(x=>x.project===p.id))
 }
 assert.equal(choice.choice,'produce')
})

test('exact issuer status and disappeared listings supersede prepare until verified, never edit the vote',async()=>{
 for(const [board,path] of [[ion,'/PublicDetail.aspx?bidID=22&SourceType=1'],
   [slots.find(b=>b.format==='civic'),'/bids.aspx?bidID=22'],
   [slots.find(b=>b.format==='bonfire'),'/opportunities/22']]){
  const href=new URL(path,board.url).href
  const row={...timed,href,label:'Promotional goods – Cancelled'}
  const p={...project,links:[{url:href}]}
  const vote={id:p.id,revision:p.revision,sequence:3,choice:'produce'}
  const src={...feed,key:board.key,items:[row],refreshed:1,pages:1,originVerified:true}
  const run=(patch={},v=vote)=>build({...src,...patch},[v],[p])
  for(const label of ['Cancelled','Canceled','Bid Withdrawal – Withdrawn','Reopened','Rescheduled','Postponed']){
   const q=await run({items:[{...row,label}]})
   const j=q.jobs.find(x=>x.project===p.id)
   assert.equal(j.type,'check source')
   assert.equal(j.statusChecks[0].reason,'verify issuer status')
   assert.equal(j.sequence,3)
  }
  const lost={items:[],health:{condition:'empty'},missing:{items:[{...row,label:'Paper',missingSince:now}]}}
  const q=await run(lost)
  assert.equal(q.jobs[0].statusChecks[0].reason,'absent from listing')
  assert.equal(q.jobs[0].type,'check source')
  const current=await run({items:[{...row,label:'Paper'}]})
  assert.equal(current.jobs[0].type,'prepare')
  assert.notEqual(q.digest,current.digest)
  assert.ok(!(await run({},{...vote,choice:'pass'})).jobs.some(x=>x.project===p.id))
  assert.equal(vote.choice,'produce')
  for(const patch of [{...lost,status:'failed'},{refreshed:0},{originVerified:false},
   {health:{condition:'current',stale:true}},{items:[{...row,id:'other'}]}])
   assert.ok(!(await run(patch)).jobs.some(j=>j.statusChecks))
 }
})
test('withdrawn future posting does not signal a possible extension',async()=>{
 const p={...project,due:'2026-12-18T12:00',links:[{url:timed.href}]}
 const row={...timed,label:'Withdrawn – Promotional goods'}
 const src={...feed,key:ion.key,items:[row]}
 assert.ok(!(await build(src,[],[p])).jobs.some(j=>j.possibleExtension))
 assert.equal((await build(src)).jobs[0].type,'verify date')
})
test('explicit parked duplicate resolves only a consistent unchanged PA mirror without transferring a decision',async()=>{
 const code='B1234567'
 const url='https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId='+code+'&external=true&parentUrl=close'
 const a={...project,agency:'City of Philadelphia, PA',code,links:[{url}]}
 const b={...a,id:'ES-301',revision:'b',agency:'City of Philadelphia',due:a.due+':00-05:00',
  stage:'Screened out',parked:true,milestone:'Archived duplicate · '+a.id}
 const notice={...item,state:'PA',buyer:'Pennsylvania · verify issuer',id:code,label:'Promotional goods ('+code+')'}
 const s={...feed,key:'gc',items:[notice]}
 const archivedVote={id:b.id,revision:b.revision,sequence:7,choice:'produce'}
 const q=await build(s,[archivedVote],[b,a])
 assert.equal(q.known,1)
 assert.ok(!q.jobs.some(j=>j.feed==='gc'||j.project===b.id||j.sequence===7||j.type==='prepare'))
 assert.ok(!q.issues.some(x=>x.includes('duplicate issuer event')))
 for(const patch of [{parked:false},{stage:'Preparing'},{milestone:'Archived duplicate · ES-999'},
  {links:[]},{due:a.due+':00-04:00'}]){
  assert.ok((await build(s,[],[a,{...b,...patch}])).jobs.some(j=>j.feed==='gc'))
 }
 for(const patch of [{due:'2026-12-30'},{label:'Amendment '+notice.label},{label:'Lot 2 '+notice.label}]){
  assert.ok((await build({...s,items:[{...notice,...patch}]},[],[a,b])).jobs.some(j=>j.feed==='gc'))
 }
 const revised=await build({...s,changes:[{at:now,revised:[code],added:[]}]},[],[a,b])
 assert.ok(revised.jobs.some(j=>j.feed==='gc'))
})
test('offset-bearing tracker values must corroborate a unique Eastern instant and cannot release uncertainty',async()=>{
 for(const [due,instant,clock] of [
  ['2027-01-06T11:30:00-05:00','2027-01-06T16:30:00Z','11:30 AM'],
  ['2027-06-06T14:30-04:00','2027-06-06T18:30:00Z','2:30 PM'],
  ['2027-06-06T23:59:59-04:00','2027-06-07T03:59:59Z','11:59:59 PM']]){
  const stop=Date.parse(instant)
  assert.equal(easternCutoff(due),stop)
  assert.equal(cutoffClock(due),clock)
  assert.equal(beforeCutoff(due,stop-1),true)
  assert.equal(beforeCutoff(due,stop),false)
  const p={...project,due,uncertain:true}
  const vote={id:p.id,revision:p.revision,sequence:2,choice:'produce'}
  const q=await plan([],{records:[]},[vote],[p],now)
  assert.equal(q.jobs[0].type,'check source')
  assert.ok(q.issues.includes(p.id+' verify issuer deadline'))
  assert.equal((await plan([],{records:[]},[{...vote,choice:'pass'}],[p],now)).total,0)
 }
 for(const due of ['2027-11-07T01:30-04:00','2027-11-07T01:30-05:00','2027-03-14T02:00-05:00',
  '2027-02-29T12:00-05:00','2027-01-01T12:00-04:00','2027-08-01T12:00-05:00',
  '2027-01-01T12:00Z','2027-01-01T12:00+05:00','2027-01-01T12:00-06:00']){
  assert.equal(easternCutoff(due),null)
  assert.equal(cutoffClock(due),'Verify time')
 }
})
