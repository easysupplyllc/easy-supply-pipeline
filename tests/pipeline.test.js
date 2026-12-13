import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import worker from '../src/worker.js'
const identity=p=>(p.agency+':'+p.code.split(/ · v| Add\. | v\d+$/i)[0]).toLowerCase().replace(/[^a-z0-9:]/g,'')
function validLink(s){
 const u=new URL(s)
 assert.equal(u.protocol,'https:')
 assert.ok(!u.username&&!u.password)
}
const records=JSON.parse(readFileSync('src/snapshot.json')).records
test('snapshot is deduplicated, aluminum bids inactive, dollar history not offered',()=>{
 assert.equal(new Set(records.map(identity)).size,44)
 assert.equal(records.filter(p=>p.stage==='Research hold').length,34)
 assert.equal(records.filter(p=>p.stage==='Active review').length,2)
 assert.equal(records.filter(p=>p.stage==='Submitted').length,0)
 assert.equal(records.filter(p=>p.stage==='No bid'&&p.action.includes('aluminum')).length,3)
 for(const p of records){
  assert.ok(p.links.length)
  for(const l of p.links)validLink(l.url)
 }
})
test('bundled documents and images exist and hashes match',()=>{
 for(const f of records.flatMap(p=>p.files)){
  const b=readFileSync('public'+f.path)
  assert.equal(b.length,f.size)
  assert.equal(createHash('sha256').update(b).digest('hex'),f.sha256)
  for(const i of f.images||[])assert.ok(readFileSync('public'+i.path).length>0)
 }
})
test('no unauthenticated records or assets; no writes even in local preview',async()=>{
 for(const path of ['/','/api/projects','/files/nassau.pdf']){
   for(const env of [{},{LOCAL_ONLY:'1'}]){
    assert.equal((await worker.fetch(new Request('https://bids.example.org'+path),env)).status,403)
   }
 }
 const base='http://127.0.0.1:8787'
 const env={LOCAL_ONLY:'1'}
 for(const method of ['POST','PATCH','PUT','DELETE']){
  for(const url of ['/api/projects','/api/save','/api/upload/foo']){
   assert.equal((await worker.fetch(new Request(base+url,{method}),env)).status,405)
  }
 }
 const r=await worker.fetch(new Request(base+'/api/projects'),env)
 assert.equal((await r.json()).records.length,44)
})
