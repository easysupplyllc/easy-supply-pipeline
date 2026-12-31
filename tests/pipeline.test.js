import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import worker from '../src/worker.js'
const identity=p=>(p.agency.replace(/^City of Philadelphia, PA$/,'City of Philadelphia')+':'+p.code.split(/ · v| Add\. | v\d+$/i)[0]).toLowerCase().replace(/[^a-z0-9:]/g,'')
function validLink(s){
 const u=new URL(s)
 assert.equal(u.protocol,'https:')
 assert.ok(!u.username&&!u.password)
}
import {snapshot,index,projectById} from '../src/pipeline.js'
const {records}=snapshot
test('snapshot is deduplicated, aluminum bids inactive, dollar history not offered',()=>{
 const events=index.records.filter(p=>!p.groupedUnder)
 assert.equal(new Set(events.map(identity)).size,events.length)
 assert.deepEqual(index.records.map(p=>p.id),records.map(p=>p.id))
 for(const p of index.records.filter(p=>p.groupedUnder)){
  const root=events.find(q=>q.id===p.groupedUnder)
  assert.equal(identity(root),identity(p))
  if(p.screenPeers){
   assert.ok(p.screenPeers.includes(root.id)&&root.screenPeers.includes(p.id))
   for(const item of [root,p]){
    assert.ok(item.parked&&!item.relatedProjects&&!item.archiveOf)
    assert.equal(item.stage,'Screened out')
    const record=projectById.get(item.id)
    assert.deepEqual(record.links.map(l=>l.url),['https://www.txsmartbuy.gov/esbd/'+root.code])
    assert.equal(item.name,root.name)
    assert.equal(item.due,root.due)
   }
  }else if(p.archiveOf){
   assert.equal(p.archiveOf,root.id)
   assert.ok(root.archivedProjects.includes(p.id)&&p.parked&&!root.parked)
   if(p.stage==='Archived duplicate'){
    const raw=records.find(x=>x.id===p.id)
    assert.equal(raw.duplicateOf,root.id)
    assert.equal(raw.review.complete,false)
    assert.equal(raw.review.viable,false)
    assert.deepEqual(raw.links.filter(l=>l.url.startsWith('/#')).map(l=>l.url),['/#'+root.id])
   }else{
    assert.equal(p.stage,'Screened out')
    assert.equal(p.milestone,'Archived duplicate · '+root.id)
   }
   assert.ok(!root.relatedProjects&&!p.relatedProjects)
  }else assert.ok(root.relatedProjects.includes(p.id)&&p.relatedProjects.includes(root.id))
 }
 assert.equal(new Set(records.map(p=>p.id)).size,records.length)
 assert.ok(records.every(p=>/^ES-\d{3,}$/.test(p.id)&&p.stage&&p.agency&&p.code&&p.name))
 for(const id of ['ES-037','ES-038','ES-039']){
  const p=records.find(r=>r.id===id)
  assert.match(p.name,/aluminum/i)
  assert.equal(p.stage,'No bid')
 }
 for(const p of records){
  assert.ok(p.links.length)
  const detail=projectById.get(p.id)
  assert.deepEqual(detail.links,p.links.filter(l=>!(detail.archiveOf&&l.url==='/#'+detail.archiveOf)))
  assert.ok(detail.links.length)
  for(const l of detail.links)validLink(l.url)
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
 for(const path of ['/','/api/projects','/api/index','/api/projects/ES-010','/files/nassau.pdf']){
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
  for(const url of ['/api/projects','/api/index','/api/projects/ES-010','/api/save','/api/upload/foo']){
   assert.equal((await worker.fetch(new Request(base+url,{method}),env)).status,405)
  }
 }
 const r=await worker.fetch(new Request(base+'/api/projects'),env)
 assert.equal((await r.json()).records.length,records.length)
})

test('small index, conditional refresh and matching details',async()=>{
 const get=(path,headers)=>worker.fetch(new Request('https://bids.example.org/api/'+path,{headers}),{PUBLIC_READ_ONLY:'true'})
 const r=await get('index')
 const tag=r.headers.get('etag')
 assert.ok(tag)
 const previous='W/"pipeline-'+snapshot.version+'-8-'+index.records.reduce((h,p)=>(Math.imul(h,31)+(p.rank||0))>>>0,0)+'"'
 assert.equal((await get('index',{'If-None-Match':previous})).status,200)
 assert.equal((await get('index',{'If-None-Match':tag})).status,304)
 assert.equal((await get('index',{'If-None-Match':'"old"'})).status,200)
 const data=await r.json()
 assert.equal(data.version,snapshot.version)
 assert.equal(data.records.length,records.length)
 for(const summary of data.records){
  assert.equal(summary.lines,undefined)
  assert.equal(summary.files,undefined)
  const d=await (await get('projects/'+summary.id)).json()
  assert.equal(d.version,data.version)
  assert.equal(d.record.id,summary.id)
  assert.equal(d.record.files.length,summary.fileCount)
 }
 assert.equal((await get('projects/ES-missing')).status,404)
})
test('declared HTML originals resolve only their exact static alias and stay sandboxed',async()=>{
 const origin='https://unit.example'
 const path=records.flatMap(r=>r.files).find(f=>f.path.endsWith('.html')).path
 const bytes=readFileSync('public'+path)
 const clean=path.slice(0,-5)+'?audit=1'
 async function run(location,route=path+'?audit=1',method='GET'){
  const calls=[]
  const env={PUBLIC_READ_ONLY:'true',ASSETS:{async fetch(req){
   assert.equal(req.method,method)
   calls.push(req.url)
   if(req.url===origin+clean)return new Response(bytes,{headers:{'Content-Type':'text/html; charset=UTF-8'}})
   return new Response(null,{status:307,headers:{location}})
  }}}
  const res=await worker.fetch(new Request(origin+route,{method}),env)
  return {res,calls}
 }
 for(const location of [clean,origin+clean]){
  const {res,calls}=await run(location)
  assert.deepEqual(calls,[origin+path+'?audit=1',origin+clean])
  assert.equal(res.status,200)
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),bytes)
  assert.match(res.headers.get('Content-Security-Policy'),/^sandbox; default-src 'none'/)
  assert.equal(res.headers.get('Referrer-Policy'),'no-referrer')
 }
 assert.equal((await run(clean,clean)).calls.length,1)
 assert.equal((await run(clean,path+'?audit=1','HEAD')).res.body,null)
 for(const target of ['https://example.org'+clean,clean+'0','/api/index','//example.org'+clean]){
  const {res,calls}=await run(target)
  assert.equal(res.status,502)
  assert.equal(calls.length,1)
 }
 assert.equal((await run(clean,'/files/other.html')).res.status,307)
})
