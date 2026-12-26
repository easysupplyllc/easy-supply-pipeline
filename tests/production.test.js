import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkRotation,monitor} from '../src/production.js'
import {createHash} from 'node:crypto'
test('scheduled audit rotates, keeps errors until rechecked, GET cannot trigger',async()=>{
 let state,calls=0
 const store={get:async()=>state,put:async(k,v)=>{state=v}}
 const assets={fetch:async()=>new Response(++calls===1?'bad':'ok')}
 const rows=Array.from({length:6},(_,n)=>({path:'/files/'+n+'.pdf',size:2,sha256:createHash('sha256').update('ok').digest('hex')}))
 const first=await checkRotation(store,assets,'2026-12-26T10:00Z',rows)
 assert.deepEqual(first.failed,['/files/0.pdf'])
 assert.equal(first.checked,4)
 await monitor({method:'GET'},store,assets)
 assert.equal(calls,4)
 const next=await checkRotation(store,assets,'2026-12-26T11:00Z',rows)
 assert.equal(next.checked,6)
 assert.deepEqual(next.failed,[])
})
