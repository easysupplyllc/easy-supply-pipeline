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
