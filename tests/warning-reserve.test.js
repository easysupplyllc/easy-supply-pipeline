import test from 'node:test'
import assert from 'node:assert/strict'
import {warningReserve,warningLists} from '../src/register.js'

const size=x=>new TextEncoder().encode(JSON.stringify(x)).length
const paths=Array.from({length:3000},(_,i)=>[String(100000+i),1800000000000+i])
const lists=[paths,[...paths.slice(0,-2),paths.at(-1),[paths.at(-2)[0],paths.at(-2)[1],'7770003']]]
function archive(room){
 const base={mdPaths:paths,rows:[['history','']]}
 base.rows[0][1]='x'.repeat(120000-128-room-size(base))
 return base
}
async function literalSize(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value))
 const stream=new Response(bytes).body.pipeThrough(new CompressionStream('gzip'))
 return (await new Response(stream).arrayBuffer()).byteLength
}

test('the full shared prefix can fit after the literal warning reserve exceeds capacity',async()=>{
 const original=structuredClone(lists)
 const bytes=await literalSize(lists)
 for(const over of [1,64,128]){
  const page=archive(bytes-over)
  const copy=await warningReserve(lists,page)
  assert.ok(copy instanceof Uint8Array)
  assert.ok(size(page)+128+copy.length<=120000)
  const restored=await warningLists(copy)
  assert.deepEqual(restored,original)
  restored[0][0][0]='changed'
  assert.deepEqual(restored[1],original[1])
 }
 // Equal path numbers alone do not establish a shared observation.
 for(const first of [[...paths[0],'7770003'],[paths[0][0],paths[0][1]+1],paths[1]]){
  const different=[paths,[first,...lists[1].slice(1)]]
  assert.equal(await warningReserve(different,archive(await literalSize(different)-1)),undefined)
 }
 assert.equal(await warningReserve(lists,archive(1)),undefined)
 assert.deepEqual(lists,original)
})

test('failure of the second compression retains only a complete literal that fits',async()=>{
 const bytes=await literalSize(lists)
 const Native=globalThis.CompressionStream
 for(const spare of [0,-1]){
  let calls=0
  try{
   globalThis.CompressionStream=class extends Native{
    constructor(format){
     if(++calls===2)throw Error('codec unavailable')
     super(format)
    }
   }
   const copy=await warningReserve(lists,archive(bytes+spare))
   assert.equal(calls,2)
   if(spare<0)assert.equal(copy,undefined)
   else{
    assert.equal(copy.length,bytes)
    assert.deepEqual(await warningLists(copy),lists)
   }
  }finally{globalThis.CompressionStream=Native}
 }
})

test('an interrupted first encoding is not a size measurement',async()=>{
 const Native=globalThis.CompressionStream
 let calls=0
 const page=archive(20000)
 const before=structuredClone(page)
 try{
  globalThis.CompressionStream=class extends Native{
   constructor(format){
    if(++calls===1)throw Error('capacity')
    super(format)
   }
  }
  assert.equal(await warningReserve(lists,page),undefined)
  assert.equal(calls,1)
  assert.deepEqual(page,before)
 }finally{globalThis.CompressionStream=Native}
})
