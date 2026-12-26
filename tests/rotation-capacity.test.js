import test from 'node:test'
import assert from 'node:assert/strict'
import {slots} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const civic={url:'https://office.example.org/bids',slot:0,shard:1}
test('aggregate room does not grant additional visits to a shared host',()=>{
 for(const change of [{slot:1},{url:'https://OFFICE.example.org./other'}])
  assert.throws(()=>verifyRotation([civic,{...civic,...change}]),/host budget/)
 assert.throws(()=>verifyRotation([{...civic,every:4}]),/host budget/)
 assert.throws(()=>verifyRotation([{...civic,url:'https://data.austintexas.gov/new'}]),/host budget/)
 assert.equal(verifyRotation([{...civic,format:'ion'}]).daily,6)
 const tx=slots.filter(b=>b.format==='tx')
 assert.throws(()=>verifyRotation([...tx.slice(1),{...tx[0],slot:tx[0].slot+1}]),/host budget/)
})
test('Bonfire tenants keep one shared cooldown owner and a bounded peak even with spare shard room',()=>{
 const tenant=n=>({key:'bf'+n,url:'https://agency'+n+'.bonfirehub.com/PublicPortal/',shard:21,slot:0,format:'bonfire'})
 const four=Array.from({length:4},(_,i)=>tenant(i))
 verifyRotation(four)
 assert.throws(()=>verifyRotation([...four,tenant(4)]),/host budget/)
 for(const change of [{shard:11},{format:'civic'},{url:civic.url}])
  assert.throws(()=>verifyRotation([{...tenant(1),...change}]),/Bonfire/)
 assert.throws(()=>verifyRotation([...four,{...tenant(2),slot:4}]),/host budget/)
})

test('alternative admissions share the same finite capacity and consume it at actual cost',async()=>{
 const {capacity}=await import('../scripts/rotation.mjs')
 const pool=slots.slice()
 for(const {h,bonfire,twoStepOn21} of capacity(pool).hours){
  if(!bonfire)continue
  const prior=capacity(pool)
  pool.push({format:'bonfire',url:'https://tenant'+h+'.bonfirehub.com/',slot:h,shard:21})
  assert.equal(capacity(pool).independent,prior.independent-1)
  assert.equal(capacity(pool).hours[h].bonfire,0)
  if(twoStepOn21)assert.equal(capacity(pool).hours[h].twoStepOn21,0)
 }
 assert.equal(capacity(pool).bonfire,0)
})
