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
test('unconfigured and partially configured private deployments deny anonymous requests',async()=>{
 for(const path of ['/','/api/projects','/files/nassau.pdf']){
   for(const env of [{},{LOCAL_ONLY:'1'},{PUBLIC_READ_ONLY:'true',ACCESS_AUD:'example'},{PUBLIC_READ_ONLY:'true',ACCESS_TEAM:'example',ACCESS_AUD:'example',ALLOWED_EMAILS:'test@example.org'}]){
    assert.equal((await worker.fetch(new Request('https://bids.example.org'+path),env)).status,403)
   }
 }
})
test('published configuration serves dashboard, data and PDFs without granting writes',async()=>{
 const base='https://bids.example.org'
 const config=JSON.parse(readFileSync('wrangler.jsonc'))
 const env={...config.vars,ASSETS:{async fetch(req){
  const path=new URL(req.url).pathname
  return new Response(readFileSync(path==='/'?'public/index.html':'public'+path))
 }}}
 for(const path of ['/','/app.js','/styles.css','/files/nassau.pdf','/api/projects']){
  const res=await worker.fetch(new Request(base+path),env)
  assert.equal(res.status,200,path)
  assert.match(res.headers.get('X-Robots-Tag'),/noindex/)
  const head=await worker.fetch(new Request(base+path,{method:'HEAD'}),env)
  assert.equal(head.status,200)
  assert.equal(head.body,null)
 }
 for(const method of ['POST','PATCH','PUT','DELETE']){
  for(const url of ['/api/projects','/api/save','/api/upload/foo']){
   assert.equal((await worker.fetch(new Request(base+url,{method}),env)).status,405)
  }
 }
 const r=await worker.fetch(new Request(base+'/api/projects'),env)
 assert.equal((await r.json()).records.length,44)
})
