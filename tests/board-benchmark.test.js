import test from 'node:test'
import assert from 'node:assert/strict'
import {benchmark,expectedDispatches} from '../scripts/bench-boards.mjs'
import {slots} from '../src/network.js'
import {feeds} from '../src/markets.js'

test('count exact phases across a whole rotation, including 16h partners and each 64-hour index slot',()=>{
 const jobs=[{key:'a',slot:4,every:16},{key:'b',slot:12,every:16},{key:'index',slot:63,every:64}]
 assert.deepEqual([...expectedDispatches(jobs)],['4:a','20:a','36:a','52:a','12:b','28:b','44:b','60:b','63:index'])
 assert.throws(()=>expectedDispatches([...jobs,jobs[0]]),/Duplicate/)
 assert.throws(()=>expectedDispatches([{key:'c',slot:0,every:3}]))
 assert.throws(()=>expectedDispatches([{key:'d',slot:-1}]))
 assert.throws(()=>expectedDispatches(jobs,[{key:'b'}]),/Duplicate/)
})
test('actual bounded dispatch covers every board phase and every hourly core task exactly once',async()=>{
 const result=await benchmark(slots,4,true,feeds)
 assert.equal(result.hours,64)
 assert.equal(result.tasks,64*feeds.length+slots.reduce((n,b)=>n+64/(b.every??8),0))
 assert.ok(result.peak>0&&result.peak<=24)
})
