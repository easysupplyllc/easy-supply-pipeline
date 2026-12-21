import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {audit,verifyFile} from '../scripts/verify-release.mjs'
const bytes=Buffer.from('%PDF-1.6\nlocal\n%%EOF\n')
const f={path:'/files/ES-901/a.pdf',revision:'1',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
const record={id:'ES-901',links:[],revision:'1',files:[f]}
const input={records:[record],read:async()=>bytes}
test('release checks reject partial or changed bytes even with successful HTTP responses',async()=>{
 const remote=async path=>path.startsWith('/api')?JSON.stringify({record}):bytes
 assert.equal((await audit({...input,remote})).size,1)
 assert.throws(()=>verifyFile(f,bytes.slice(1)),/incomplete/)
 await assert.rejects(audit({...input,remote:path=>path.startsWith('/api')?remote(path):Buffer.alloc(bytes.length)}),/Corrupt/)
 await assert.rejects(audit({...input,remote:()=>JSON.stringify({record:{...record,revision:'2'}})}),/differs/)
 await assert.rejects(audit({...input,ids:['ES-902']}),/Unknown/)
})
test('each project is renderable with absolute source links and local attachments kept distinct',async()=>{
 const {snapshot}=await import('../src/pipeline.js')
 for(const p of snapshot.records)assert.ok(p.links.every(l=>!p.files.some(f=>f.path===l.url)))
})
test('a reopened historical screen has one current work identity and one first delivery',async()=>{
 const {snapshot}=await import('../src/pipeline.js')
 const {recordFor}=await import('../src/review.js')
 const {output}=await import('../src/output.js')
 const original={id:'ES-041',code:'IFB-2498',agency:'University',due:'2027-01-07',links:[{url:'https://example.org/IFB-2498.pdf'}]}
 const active={...original,id:'ES-056',agency:'University, SC',links:[{url:'https://example.org/bids/'}]}
 const records=[original,active]
 assert.equal(recordFor({id:'IFB-2498'},records),active)
 assert.equal(recordFor({id:'Other123',href:original.links[0].url},records),active)
 assert.equal(recordFor({id:'Other123',href:active.links[0].url},records),undefined)
 const current=snapshot.records.find(p=>p.id==='ES-056')
 assert.notEqual(current.stage,'Ready to decide')
 const docs=records.map(r=>({...r,files:['decision','rfq'].map(path=>({path,sha256:'test',revision:'v'}))}))
 const ledger={'2026-11-30':[],'2026-12-01':[{id:'ES-041',revision:'v'}],'2026-12-03':[{id:'ES-056',revision:'v'}]}
 const result=output('2026-12-03',docs,ledger)
 assert.deepEqual(result.ids,[])
 assert.equal(result.pace.firstDeliveries,1)
 assert.equal(result.pace.unloggedCompletedDates,1)
 assert.deepEqual(result.pace.completedWeek.slice(0,3).map(r=>r.count),[null,1,0])
})
test('prepublish attachment receipts must cover exact bytes once per path',async()=>{
 const {verifyStaged}=await import('../scripts/verify-release.mjs')
 const blobs=await audit(input)
 const receipt={path:'public'+f.path,sha:blobs.get(f.path)}
 verifyStaged(blobs,[receipt])
 assert.throws(()=>verifyStaged(blobs,[]),/Missing/)
 assert.throws(()=>verifyStaged(blobs,[receipt,receipt]),/repeated/)
 const prefix=bytes.subarray(0,12)
 const sha=createHash('sha1').update('blob '+prefix.length+'\0').update(prefix).digest('hex')
 assert.throws(()=>verifyStaged(blobs,[{...receipt,sha}]),/differs/)
})
test('only exact existing public originals can supply alternate Git blobs',async()=>{
 const {sources}=await import('../scripts/source-reuse.mjs')
 const target={...f,sourceCopy:true}
 const other={...target,path:'/files/ES-902/b.pdf'}
 const pair=[{...record,files:[target]},{id:'ES-902',files:[other]}]
 const get=read=>sources([record.id],pair,read)
 const result=await get(async path=>{assert.equal(path,other.path);return bytes})
 assert.deepEqual(result.available,[{path:'public'+target.path,from:'public'+other.path,sha:verifyFile(f,bytes)}])
 assert.deepEqual((await get(async()=>bytes.subarray(1))).missing,['public'+target.path])
 other.sourceCopy=false
 assert.equal((await get(async()=>bytes)).available.length,0)
 other.sourceCopy=true
 other.path=target.path
 assert.equal((await get(async()=>bytes)).available.length,0)
 other.size++
 await assert.rejects(get(async()=>bytes),/Conflicting/)
 other.path='/files/../x'
 await assert.rejects(get(async()=>bytes),/Invalid/)
})
test('large attachment transport stays bounded, SHA pinned and lossless across base64 boundaries',async()=>{
 const {describe,part}=await import('../scripts/stage-attachment.mjs')
 for(const size of [179999,180000,180001,786445,2064731]){
  const b=Buffer.alloc(size,0xfe)
  b.write('%PDF-1.7\n')
  b.write('%%EOF',size-5)
  const file={...f,size,sha256:createHash('sha256').update(b).digest('hex')}
  const plan=describe(file,b)
  const encoded=plan.parts.map(({index,length,sha256})=>{
   const s=part(file,b,plan.sha,index)
   assert.equal(s.length,length)
   assert.ok(length<=240000)
   assert.equal(createHash('sha256').update(Buffer.from(s,'base64')).digest('hex'),sha256)
   return s
  })
  assert.deepEqual(Buffer.from(encoded.join(''),'base64'),b)
  assert.throws(()=>part(file,b,plan.sha,encoded.length),/invalid/)
  assert.throws(()=>part(file,b,'old',0),/Changed/)
  assert.throws(()=>part(file,b.subarray(1),plan.sha,0),/Corrupt/)
 }
})

import {withHistory} from '../src/asset-history.js'
test('a retired issuer copy cannot displace or relabel the older delivery evidence',async()=>{
 const id='ES-061',revision='2026-12-21-A1',old='2026-12-20-R01'
 const files=Array.from({length:6},(_,i)=>({...f,path:'/files/ES-082/'+i+'.pdf',revision}))
 const links=[{url:'https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId=B2728620&external=true'}]
 const p={id,agency:'City of Philadelphia',code:'B2728620',due:'2026-12-22T12:00:00-05:00',revision,files,links}
 const archive={...p,id:'ES-082',parked:true,stage:'Screened out',milestone:'Archived duplicate · '+id}
 const ledger={'2026-12-20':[{id,revision:old}]}
 const result=withHistory(p,archive,ledger)
 const history=result.files.slice(6)
 assert.equal(history.length,6)
 assert.deepEqual(result.files.slice(0,6),files)
 assert.equal(result.revision,revision)
 assert.ok(history.every(x=>x.revision===old&&x.path.startsWith('/files/ES-061/')&&x.name.startsWith('Historical')))
 assert.equal((await audit({records:[{...p,files:history}]})).size,6)
 assert.equal(withHistory(result,archive,ledger),result)
 for(const patch of [{revision:old},{links:[]},{due:null},{agency:'Other'},{parked:false},{code:'B1234567'},
   {milestone:'Archived duplicate · ES-055'},{files:[{...f},...files.slice(1)]}])
  assert.equal(withHistory(p,{...archive,...patch},ledger),p)
 assert.equal(withHistory(p,archive,{}),p)
 assert.equal(withHistory(p,archive,{'2026-12-20':[{id:archive.id,revision:old}]}),p)
})
