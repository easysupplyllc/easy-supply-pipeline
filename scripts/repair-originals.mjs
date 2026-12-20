// Offline diagnostics for an already broken checkout. No writes or network.
// node scripts/repair-originals.mjs [extracted-repair-tree]
// A repair proof is never release approval. Always run verify-release.mjs
// and check-candidate.mjs independently before a deployment.
import {lstat,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {snapshot} from '../src/pipeline.js'
import {verifyFile} from './verify-release.mjs'

const base=fileURLToPath(new URL('../',import.meta.url))
async function read(root,path){
 let dir=root
 for(const part of path.split('/').slice(0,-1)){
  dir=join(dir,part)
  if(!(await lstat(dir)).isDirectory())throw Error('Unsafe directory')
 }
 const name=join(root,path)
 if(!(await lstat(name)).isFile())throw Error('Unsafe file')
 return readFile(name)
}
const hash=b=>createHash('sha256').update(b).digest('hex')
export async function inventory(root=base,records=snapshot.records){
 const paths=new Map(),good=new Map(),damaged=[]
 if(!(await lstat(root)).isDirectory())throw Error('Expected checkout')
 for(const r of records)for(const f of r.files){
  if(!/^\/files\/[a-z0-9._/-]+$/i.test(f.path)||f.path.split('/').slice(1).some(p=>!p||p==='.'||p==='..')||
     !Number.isSafeInteger(f.size)||f.size<=0||!/^[a-f0-9]{64}$/.test(f.sha256))throw Error('Invalid manifest')
  const path='public'+f.path,key=f.sha256+':'+f.size
  const declaration=JSON.stringify([key,f.sourceCopy===true])
  if(paths.has(path)){
   if(paths.get(path)!==declaration)throw Error('Conflicting manifest '+path)
   continue
  }
  paths.set(path,declaration)
  let bytes
  try{bytes=await read(root,path)}catch(e){if(e.code!=='ENOENT')throw e}
  if(bytes)try{
   const sha=verifyFile(f,bytes)
   if(f.sourceCopy===true&&!good.has(key))good.set(key,{from:path,sha})
   continue
  }catch{ /* report every bad file, even when the first one blocks release */ }
  damaged.push({path,expected:f.size,sha256:f.sha256,actual:bytes?.length??null,
   observed:bytes?hash(bytes):null,original:f.sourceCopy===true})
 }
 if(!paths.size)throw Error('Empty manifest')
 const repairs=[],blocked=[]
 for(const d of damaged){
  const source=d.original&&good.get(d.sha256+':'+d.expected)
  if(!source){blocked.push(d);continue}
  const bytes=await read(root,source.from)
  const sha=verifyFile({path:d.path.slice(6),size:d.expected,sha256:d.sha256},bytes)
  if(sha!==source.sha)throw Error('Source changed')
  repairs.push({path:d.path,...source})
 }
 return {checked:paths.size,repairs,blocked}
}
// Only a strict decrease of damage, with every available repair applied.
// Metadata, unresolved bytes and every previously sound attachment must
// remain intact. Separately inspect Git paths and modes before any CAS.
export async function proveRepair(candidate,root=base,records=snapshot.records){
 if(resolve(candidate)===resolve(root))throw Error('Separate checkout required')
 const before=await inventory(root,records)
 if(!before.repairs.length)throw Error('No exact repairs')
 for(const p of ['src/updates.json','src/snapshot.json']){
  if(!(await read(root,p)).equals(await read(candidate,p)))throw Error('Changed metadata')
 }
 const after=await inventory(candidate,records)
 if(after.repairs.length||JSON.stringify(after.blocked)!==JSON.stringify(before.blocked))throw Error('Unexpected damage or incomplete repair')
 for(const {path,from} of before.repairs){
  if(!(await read(candidate,path)).equals(await read(root,from)))throw Error('Different bytes')
 }
 return {restored:before.repairs,stillBlocked:after.blocked}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const candidate=process.argv[2]
 const result=candidate?await proveRepair(candidate):await inventory()
 console.log(JSON.stringify(result,null,2))
 if((result.stillBlocked||result.blocked).length||result.repairs?.length)process.exitCode=1
}
