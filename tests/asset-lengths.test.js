import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {publicAsset} from '../src/asset-lengths.js'
import pins from '../src/asset-lengths.json' with {type:'json'}
import {lengths} from '../scripts/asset-lengths.mjs'
import {verifyFile} from '../scripts/verify-release.mjs'

test('length pins require every binding and never modify release records or accept truncated bytes',async()=>{
 for(const {id,path,revision,sha256,declared,size} of pins){
  const f=Object.freeze({path,revision,sha256,size:declared,sourceCopy:true})
  const asset=publicAsset(id,f)
  assert.deepEqual(asset,{...f,size})
  assert.equal(publicAsset(id+'0',f),f)
  for(const change of [{path:path+'a'},{revision:'other'},{sha256:'0'.repeat(64)},{size},{size:declared+1}]){
   const next={...f,...change}
   assert.equal(publicAsset(id,next),next)
  }
  const bytes=await readFile('public'+path)
  verifyFile(asset,bytes)
  assert.throws(()=>verifyFile(asset,bytes.subarray(0,-1)),/incomplete/)
  bytes[10]^=1
  assert.throws(()=>verifyFile(asset,bytes),/Corrupt/)
 }
})
test('offline diagnosis emits only exact digest matches and rejects a mixed corrupt batch',async()=>{
 const b=Buffer.from('%PDF-1.7\nfixture\n%%EOF\n')
 const id='ES-901',path='/files/ES-901/a.pdf',revision='1',sha256=createHash('sha256').update(b).digest('hex')
 const f={path,revision,sha256,size:10}
 const check=(...files)=>lengths([{id,files}],async()=>b)
 assert.deepEqual(await check(f),[{id,path,revision,sha256,declared:10,size:b.length}])
 assert.deepEqual(await check({...f,size:b.length}),[])
 await assert.rejects(check(f,{...f,sha256:'0'.repeat(64)}),/Corrupt/)
 await assert.rejects(check({...f,path:'/files/../a.pdf'}),/Invalid/)
 await assert.rejects(check({...f,revision:null}),/metadata/)
 await assert.rejects(check({...f,path:'/files/ES-902/a.pdf'}),/metadata/)
})
