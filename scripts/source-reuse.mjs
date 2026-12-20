// Read-only recovery for a checkout of the exact publishing base.
// node scripts/source-reuse.mjs ES-060
// Use only existing Git blobs with the same manifest SHA256 and size.
// Re-run verify-release on the complete candidate tree before publishing.
// Does not change files, attest to currency, or replace issuer review.
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {snapshot} from '../src/pipeline.js'
import {verifyFile} from './verify-release.mjs'

export async function sources(ids,records=snapshot.records,read=path=>readFile(new URL('../public'+path,import.meta.url))){
 if(!ids.length||ids.some(id=>!records.some(r=>r.id===id)))throw Error('Select known records')
 const originals=records.flatMap(r=>r.files).filter(f=>f.sourceCopy===true)
 const selected=records.filter(r=>ids.includes(r.id)).flatMap(r=>r.files).filter(f=>f.sourceCopy===true)
 const available=[],missing=[]
 const paths=new Map()
 for(const f of originals){
  if(!/^\/files\/[a-z0-9._/-]+$/i.test(f.path)||f.path.split('/').some(x=>x==='..'||x==='.')||
     !Number.isSafeInteger(f.size)||f.size<=0||!/^[a-f0-9]{64}$/.test(f.sha256))throw Error('Invalid original')
  const key=f.sha256+':'+f.size
  if(paths.has(f.path)&&paths.get(f.path)!==key)throw Error('Conflicting original')
  paths.set(f.path,key)
 }
 for(const f of new Map(selected.map(f=>[f.path,f])).values()){
  const path='public'+f.path
  const candidates=originals.filter(g=>g.path!==f.path&&g.sha256===f.sha256&&g.size===f.size)
  let found=false
  for(const g of candidates){
   let bytes
   try{bytes=await read(g.path)}catch(e){if(e.code==='ENOENT')continue;throw e}
   let sha
   try{sha=verifyFile(f,bytes);verifyFile(g,bytes)}catch{continue}
   available.push({path,sha,from:'public'+g.path})
   found=true
   break
  }
  if(!found)missing.push(path)
 }
 return {available,missing}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(await sources(process.argv.slice(2))))
