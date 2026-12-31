import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {projectAssets} from '../src/screen-assets.js'
import pins from '../src/screen-assets.json' with {type:'json'}
import {verifyFile} from '../scripts/verify-release.mjs'
import {output} from '../src/output.js'

test('public screening pins bind exact local bytes, declaration, project, code and revision',async()=>{
 for(const {id,code,path,revision,size,sha256} of pins.local){
  const f=Object.freeze({name:'Public screen brief',sourceCopy:false,path,revision})
  const record=Object.freeze({id,code,revision,files:[f]})
  const [asset]=projectAssets(record).files
  assert.deepEqual(asset,{...f,size,sha256})
  const bytes=await readFile('public'+path)
  verifyFile(asset,bytes)
  assert.throws(()=>verifyFile(asset,bytes.slice(1)),/incomplete/)
  bytes[0]^=1
  assert.throws(()=>verifyFile(asset,bytes),/Corrupt/)
  for(const patch of [{code:code+'x'},{id:id+'0'},{revision:'2'}])
   assert.equal(projectAssets({...record,...patch}).files[0],f)
  for(const patch of [{sourceCopy:true},{name:'Original'},{path:path+'.pdf'},{size},{sha256},{revision:'2'},{size,sha256},{url:'https://example.org'}]){
   const changed={...f,...patch}
   assert.equal(projectAssets({...record,files:[changed]}).files[0],changed)
  }
 }
})
test('exact public references stay external and cannot satisfy a local file or delivery gate',()=>{
 for(const {id,code,revision,url,size,sha256} of pins.external){
  const ref=Object.freeze({revision,url,size,sha256,sourceCopy:true,name:'Issuer original'})
  const record={id,code,revision,files:[ref]}
  const result=projectAssets(record)
  assert.deepEqual(result,{files:[],externalDocuments:[ref]})
  const day='2026-12-31'
  assert.deepEqual(output(day,[{...record,...result}],{[day]:[{id,revision}]}).ids,[])
  for(const change of [{id:id+'0'},{code:'other'},{revision:'2'}])
   assert.throws(()=>projectAssets({...record,...change}),/Unrecognized/)
  for(const change of [{url:url+'x'},{sourceCopy:false},{path:''},{size:size+1},{revision:'2'},{sha256:'0'.repeat(64)}])
   assert.throws(()=>projectAssets({...record,files:[{...ref,...change}]}),/Unrecognized/)
  const upstream={...ref,path:'/files/'+id+'/original.pdf'}
  assert.deepEqual(projectAssets({...record,files:[upstream]}),{files:[upstream]})
 }
})
