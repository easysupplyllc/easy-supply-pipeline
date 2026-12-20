// Before moving main, compare a freshly extracted, SHA-pinned candidate
// against a known-good local build. Never run code from the candidate.
// node scripts/check-candidate.mjs /path/to/extracted-candidate
import {lstat,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {audit,verifyFile} from './verify-release.mjs'
import {snapshot} from '../src/pipeline.js'

async function original(root,path,size){
 const parts=path.split('/')
 if(parts.some(s=>!s||s==='.'||s==='..'||!/^[A-Za-z0-9._-]+$/.test(s)))throw Error('Invalid candidate path')
 let dir=root
 for(const segment of parts.slice(0,-1)){
  dir=join(dir,segment)
  if(!(await lstat(dir)).isDirectory())throw Error('Bad candidate directory')
 }
 const file=join(root,path)
 const stat=await lstat(file)
 if(!stat.isFile()||stat.size!==size)throw Error('Candidate size mismatch '+path+' expected '+size+' got '+stat.size)
 return readFile(file)
}
export async function checkCandidate(root,records=snapshot.records,base=fileURLToPath(new URL('../',import.meta.url))){
 if(!root||resolve(root)===resolve(base)||!(await lstat(root)).isDirectory())throw Error('Separate candidate required')
 // Local manifest integrity is mandatory even when the candidate is intact.
 const files=await audit({records,read:p=>readFile(join(base,'public',p))})
 for(const path of ['src/updates.json','src/snapshot.json']){
  const local=await readFile(join(base,path))
  if(!local.equals(await original(root,path,local.length)))throw Error('Candidate metadata differs '+path)
 }
 const errors=[]
 const seen=new Set()
 for(const record of records)for(const file of record.files){
  if(seen.has(file.path))continue
  seen.add(file.path)
  try{
   const bytes=await original(root,'public'+file.path,file.size)
   if(verifyFile(file,bytes)!==files.get(file.path))throw Error('Candidate blob differs '+file.path)
  }catch(e){
   errors.push(e.code?'Candidate file unavailable '+file.path:e.message)
  }
 }
 if(errors.length)throw Error(errors.join('\n'))
 return files.size
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log('Matched candidate metadata and',await checkCandidate(process.argv[2]),'attachment blobs')
