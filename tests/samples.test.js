import test from 'node:test'
import assert from 'node:assert/strict'
import {samples} from '../public/samples.js'
import {index} from '../src/pipeline.js'
test('sample rules follow the event and expire on amendment or extension',()=>{
 const p={id:'ES-013',revision:null,code:'18651 Add. 3',due:'2027-01-05T16:00'}
 assert.equal(samples(p).status,'required')
 for(const change of [{code:'new'},{revision:'new'},{due:'2027-01-08'},{relatedProjects:['ES-200']}])
  assert.equal(samples({...p,...change}).status,'unknown')
 assert.equal(samples({id:'ES-999'}).status,'unknown')
})
test('all tracker rows have instructions and a source or verification step',()=>{
 for(const p of index.records){
  const s=samples(p)
  assert.ok(s.note&&s.label&&s.ref&&Number(s.order)>=0)
 }
})
