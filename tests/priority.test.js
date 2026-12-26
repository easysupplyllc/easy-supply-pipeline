import test from 'node:test'
import assert from 'node:assert/strict'
import {index} from '../src/pipeline.js'
import priority from '../src/priority-order.json' with {type:'json'}
import {sourcing} from '../public/sourcing.js'
test('review order discloses only event keys and applies to matching revisions',()=>{
 assert.deepEqual(Object.keys(priority).sort(),['order','version'])
 assert.equal(new Set(priority.order.map(p=>p.id)).size,priority.order.length)
 for(const p of priority.order)assert.deepEqual(Object.keys(p).sort(),['code','due','id','revision'])
 for(const p of index.records.filter(p=>p.rank)){
  const {id,code,due,revision=null}=p
  assert.deepEqual(priority.order[p.rank-1],{id,code,due,revision})
 }
})
test('permission to use overseas partners stays scoped to the reviewed Q&A',()=>{
 const p={id:'ES-017',revision:'2026-12-18-QA-20b1059d'}
 assert.equal(sourcing(p).origin,'Overseas partners permitted')
 assert.equal(sourcing({...p,revision:'new'}).origin,'Origin unconfirmed')
})
