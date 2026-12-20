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
