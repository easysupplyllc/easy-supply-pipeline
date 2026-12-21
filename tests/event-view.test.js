import test from 'node:test'
import assert from 'node:assert/strict'
import {eventView} from '../src/event-view.js'
import {index,projects,snapshot} from '../src/pipeline.js'
import worker from '../src/worker.js'
import {plan} from '../src/work.js'
import {output} from '../src/output.js'

const first={id:'ES-940',code:'B1234567',agency:'City of Philadelphia',stage:'Active review',
 due:'2027-01-20T13:00',revision:'one',links:[{url:'https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId=B1234567&external=true&parentUrl=close'}]}
const second={...first,id:'ES-941',revision:'two',due:'2027-01-20T13:00:00-05:00'}
const pair=patch=>eventView({records:[first,{...second,...patch}]}).records
test('one event row retains both revisions, decisions remain separate under reconciliation',async()=>{
 const records=pair({})
 assert.deepEqual(records.map(p=>p.groupedUnder),[undefined,first.id])
 assert.deepEqual(records.map(p=>p.relatedProjects),[[second.id],[first.id]])
 assert.equal(first.relatedProjects,undefined)
 const choices=records.map(p=>({id:p.id,revision:p.revision,choice:'produce'}))
 const result=await plan([],{records:[]},choices,records,'2027-01-19T15:00:00Z')
 assert.deepEqual(result.jobs.map(j=>[j.project,j.type]),records.map(r=>[r.id,'check source']))
 const docs=records.map(p=>({...p,files:['decision','rfq'].map(path=>({path,sha256:'test',revision:p.revision}))}))
 assert.deepEqual(output('2027-01-19',docs,{'2027-01-18':[first],'2027-01-19':[second]}).ids,[])
})
test('different or ambiguous cutoff remains visible and held, unrelated or archived records stay independent',()=>{
 for(const due of ['2027-01-20T13:01','2027-01-20T13:00-04:00',null]){
  assert.ok(pair({due}).every(p=>!p.groupedUnder&&p.relatedProjects.length===1))
 }
 for(const patch of [{links:[]},{agency:'Other'},{code:'B1234568'},{parked:true},{stage:'Screened out'}]){
  assert.ok(pair(patch).every(p=>!p.groupedUnder&&!p.relatedProjects))
 }
})
test('every linked detail keeps original assets and rejects direct decisions before storage',async()=>{
 const base='https://unit.example'
 for(const p of index.records.filter(p=>p.relatedProjects)){
  const env={PUBLIC_READ_ONLY:'true',REVIEW_LOG:{getByName(){throw Error('unexpected storage')}}}
  const res=await worker.fetch(new Request(base+'/api/projects/'+p.id),env)
  const {record}=await res.json()
  assert.deepEqual(record.relatedProjects,p.relatedProjects)
  assert.deepEqual(record.files,snapshot.records.find(q=>q.id===p.id).files)
  assert.equal(projects.records.find(q=>q.id===p.id).groupedUnder,p.groupedUnder)
  for(const choice of ['pass','produce','reset']){
   const body=JSON.stringify({id:p.id,version:index.version,revision:p.revision,previous:0,choice})
   const req=new Request(base+'/api/decisions',{method:'POST',body,headers:{Origin:base,'Content-Type':'application/json','Content-Length':String(body.length)}})
   assert.equal((await worker.fetch(req,env)).status,409)
  }
 }
})
