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
 const withCodes=[paths,paths.map((r,i)=>[...r,String(7000000+i)])]
 for(const value of [lists,withCodes]){
  const bytes=await literalSize(value)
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
    const copy=await warningReserve(value,archive(bytes+spare))
    assert.equal(calls,2)
    if(spare<0)assert.equal(copy,undefined)
    else{
     assert.equal(copy.length,bytes)
     assert.deepEqual(await warningLists(copy),value)
    }
   }finally{globalThis.CompressionStream=Native}
  }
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

test('aligned exact work codes can retain both full histories beyond the literal gzip limit',async()=>{
 const pairs=paths.slice(0,2900)
 const coded=pairs.map(([path,until],i)=>[path,until,String(7000000+i)])
 const value=[pairs,coded],original=structuredClone(value)
 const bytes=await literalSize(value)
 assert.ok(size({missing:{mdGaps:coded}})<115000)
 for(const over of [1,128]){
  const doc=archive(bytes-over)
  const copy=await warningReserve(value,doc)
  assert.ok(copy instanceof Uint8Array)
  assert.ok(copy.length+128+size(doc)<=120000)
  const saved=await warningLists(copy)
  assert.deepEqual(saved,original)
  saved[1][0][0]='0'
  assert.deepEqual(saved[0],pairs)
  assert.equal(await warningLists(copy.slice(0,-1)),undefined)
 }
 for(const changed of [
  [coded[1],coded[0],...coded.slice(2)],
  [[coded[0][0],coded[0][1]+1,coded[0][2]],...coded.slice(1)],
  [pairs[0],...coded.slice(1)],
  [coded[0],...coded],
  [[...pairs[0],'ABC1234'],...coded.slice(1)]
 ]){
  const uneven=[pairs,changed]
  assert.equal(await warningReserve(uneven,archive(await literalSize(uneven)-1)),undefined)
 }
 assert.deepEqual(value,original)
})

test('coded reserve decoding rejects partial, ambiguous and overexpanded histories',async()=>{
 const {gzipSync}=await import('node:zlib')
 const a=['123',1800000000000,'0000001'],b=['124',1800000000001,'0000002']
 const pack=rows=>gzipSync(JSON.stringify(['paired-codes-v1',rows]))
 assert.deepEqual(await warningLists(pack([a,b])),[[a.slice(0,2),b.slice(0,2)],[a,b]])
 for(const rows of [null,[a],[a,a],[b,a],[a,b.slice(0,2)],[a,[...b,1]],
  [a,['124',-1,'0000002']],[a,['124',b[1],1234567]],[a,['X',b[1],'0000002']],
  Array.from({length:5000},(_,i)=>[String(i+10000),b[1],b[2]])]){
  assert.equal(await warningLists(pack(rows)),undefined)
 }
})

test('one shared path can retain several independent codes when the literal backup overflows',async()=>{
 const directory=paths.slice(0,2600)
 const gaps=directory.map(([path,until],i)=>[path,until,String(7000000+i)])
 const [path,until]=directory[20]
 gaps.splice(20,0,[path,until-1000,'0000001'])
 gaps.splice(22,0,[path,until-500,'9000000'])
 const value=[directory,gaps],original=structuredClone(value)
 const bytes=await literalSize(value)
 for(const over of [1,128]){
  const page=archive(bytes-over)
  const backup=await warningReserve(value,page)
  assert.ok(backup instanceof Uint8Array)
  assert.ok(size(page)+128+backup.length<=120000)
  assert.deepEqual(await warningLists(backup),original)
  assert.equal(await warningLists(backup.slice(0,-1)),undefined)
 }
 const changed=structuredClone(directory)
 changed[20][1]--
 for(const mismatch of [[changed,gaps],[directory,[gaps[1],gaps[0],...gaps.slice(2)]],
  [directory,[...gaps.slice(0,21),gaps[20],...gaps.slice(21)]],
  [directory,[...gaps.slice(0,20),gaps[21],gaps[20],...gaps.slice(22)]]]){
  assert.equal(await warningReserve(mismatch,archive(await literalSize(mismatch)-1)),undefined)
 }
 assert.deepEqual(value,original)
})

test('grouped code payloads require ordered unique pairs and bounded reconstruction',async()=>{
 const {gzipSync}=await import('node:zlib')
 const a=['123',1800000000000,'0000001'],b=['123',1800000000001,'0000002'],c=['124',1800000000002,'0000001']
 const pack=(rows,tag='grouped-codes-v1')=>gzipSync(JSON.stringify([tag,rows]))
 const rows=[a,b,c]
 assert.deepEqual(await warningLists(pack(rows)),[[b.slice(0,2),c.slice(0,2)],rows])
 assert.equal(await warningLists(pack(rows,'paired-codes-v1')),undefined)
 const huge=Array.from({length:5000},(_,i)=>[String(i+10000),b[1],b[2]])
 huge.unshift([huge[0][0],a[1],a[2]])
 for(const bad of [[a,c],[a,b],[a,a,c],[a,[a[0],b[1],a[2]],c],[b,a,c],[a,c,b],
  [a,b,c.slice(0,2)],[a,b,[c[0],0,c[2]]],[a,b,[c[0],c[1],'ABC1234']],huge])
  assert.equal(await warningLists(pack(bad)),undefined)
})

test('a legacy warning sharing an exact path retains its own expiry under gzip pressure',async()=>{
 const directory=paths.slice(0,2600)
 const [path,until]=directory[18]
 for(const later of [true,false]){
  const work=directory.map(([p,u],i)=>[p,u,String(7000000+i)])
  if(later)work[18][1]--
  work.splice(18,0,[path,later?until:until-1])
  const value=[directory,work],original=structuredClone(value)
  for(const over of [1,128]){
   const doc=archive(await literalSize(value)-over)
   const copy=await warningReserve(value,doc)
   assert.ok(copy instanceof Uint8Array)
   assert.ok(copy.length+128+size(doc)<=120000)
   const restored=await warningLists(copy)
   assert.deepEqual(restored,original)
   assert.equal(restored[1][18].length,2)
   restored[0][18][1]=0
   assert.deepEqual(restored[1],work)
   assert.equal(await warningLists(copy.slice(0,-1)),undefined)
  }
  const wrong=structuredClone(value)
  wrong[0][18][1]--
  assert.equal(await warningReserve(wrong,archive(await literalSize(wrong)-1)),undefined)
  assert.deepEqual(value,original)
 }
})

test('only ordered, independently dated mixed omissions can share a path in a mixed reserve',async()=>{
 const {gzipSync}=await import('node:zlib')
 const a=['123',1800000000000],b=['123',1800000000001,'0000001'],c=['124',1800000000002,'0000002']
 const pack=rows=>gzipSync(JSON.stringify(['mixed-codes-v1',rows]))
 const rows=[a,b,c]
 assert.deepEqual(await warningLists(pack(rows)),[[b.slice(0,2),c.slice(0,2)],rows])
 for(const bad of [[a,b],[a,c],[b,c],[b,a,c],[a,a,b,c],[a,b,b,c],[a,c,b],
  [a,b,[...c,1]],[[...a,''],b,c],[[...a,null],b,c],[[a[0],-1],b,c],
  [a,b,['124',c[1],'123']], [a,b,...Array.from({length:5000},(_,i)=>[String(20000+i),c[1],c[2]])]])
  assert.equal(await warningLists(pack(bad)),undefined)
})

test('legacy-only paths can coexist with grouped exact codes even after a shared warning expires',async()=>{
 const directory=paths.slice(0,2600)
 for(const prefix of [0,1,9]){
  const work=directory.map(([p,u],i)=>i<prefix||i===18?[p,u]:[p,u,String(7000000+i)])
  const [path,until]=directory[17]
  work.splice(17,0,[path,until-1,'0000001'])
  const original=structuredClone([directory,work])
  for(const over of [1,128]){
   const doc=archive(await literalSize(original)-over)
   const backup=await warningReserve([directory,work],doc)
   assert.ok(backup instanceof Uint8Array)
   assert.ok(size(doc)+128+backup.length<=120000)
   const restored=await warningLists(backup)
   assert.deepEqual(restored,original)
   restored[0][18][1]--
   assert.deepEqual(restored[1],work)
   assert.equal(await warningLists(backup.slice(0,-1)),undefined)
  }
  assert.deepEqual([directory,work],original)
 }
})

test('separate legacy paths do not relax existing formats or admit unmatched directory expirations',async()=>{
 const {gzipSync}=await import('node:zlib')
 const a=['123',1800000000000],b=['124',1800000000001,'0000001'],c=['124',1800000000002,'0000002']
 const pack=(rows,tag='split-codes-v1')=>gzipSync(JSON.stringify([tag,rows]))
 assert.deepEqual(await warningLists(pack([a,b,c])),[[a,c.slice(0,2)],[a,b,c]])
 for(const tag of ['paired-codes-v1','grouped-codes-v1','mixed-codes-v1'])
  assert.equal(await warningLists(pack([a,b,c],tag)),undefined)
 for(const bad of [[b,c],[a,b],[a,b,b],[a,c,b],[a,a,b,c],[b,c,a],
  [a,b.slice(0,2),b,c],[[...a,null],b,c],[a,b,[...c,1]],[a,b,[c[0],0,c[2]]],
  [a,b,c,...Array.from({length:5000},(_,i)=>[String(20000+i),c[1],c[2]])]])
  assert.equal(await warningLists(pack(bad)),undefined)
 const work=paths.map(([p,u],i)=>i===18?[p,u]:[p,u,String(7000000+i)])
 work.splice(17,0,[paths[17][0],paths[17][1]-1,'0000001'])
 const directory=structuredClone(paths)
 directory[17][1]--
 const value=[directory,work]
 assert.equal(await warningReserve(value,archive(await literalSize(value)-1)),undefined)
})

test('after the last grouped code expires, distinct legacy and exact gaps still fit their bound directory',async()=>{
 const {gunzipSync,gzipSync}=await import('node:zlib')
 for(const prefix of [0,1,18]){
  const gaps=paths.map(([p,u],i)=>i<prefix||i===20?[p,u]:[p,u,String(7000000+i)])
  const value=[paths,gaps]
  const packet=['distinct-codes-v1',gaps]
  const room=await literalSize(packet)
  assert.ok(room+128<await literalSize(value))
  const doc=archive(room)
  const backup=await warningReserve(value,doc)
  assert.ok(backup instanceof Uint8Array)
  assert.equal(size(doc)+128+backup.length,120000)
  assert.deepEqual(JSON.parse(gunzipSync(backup)),packet)
  assert.deepEqual(await warningLists(backup),value)
  assert.equal(await warningReserve(value,archive(room-1)),undefined)
  const wrong=structuredClone(doc)
  wrong.mdPaths[20][1]--
  assert.equal(await warningReserve(value,wrong),undefined)
 }
 const a=['123',1800000000000],b=['124',1800000000001,'0000001']
 const unpack=rows=>warningLists(gzipSync(JSON.stringify(['distinct-codes-v1',rows])))
 assert.deepEqual(await unpack([a,b]),[[a,b.slice(0,2)],[a,b]])
 for(const bad of [[a,a],[a,b.slice(0,2)],[[...a,b[2]],b],[b,a],[a,b,b],[a,[...b,null]],
  [a,[b[0],b[1],'bad']],[a,[b[0],0,b[2]]],[a,[...a,b[2]],b],
  [a,...Array.from({length:5000},(_,i)=>[String(20000+i),b[1],b[2]])]])
  assert.equal(await unpack(bad),undefined)
})
