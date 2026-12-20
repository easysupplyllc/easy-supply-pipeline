// Offline transport for public manifest files. Return one bounded base64 part per
// invocation. Concatenate in index order and submit as ONE base64 Git blob.
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {snapshot} from '../src/pipeline.js'
import {verifyFile} from './verify-release.mjs'

const width=180000 // divisible by three, no intermediate base64 padding
export function describe(f,bytes){
 const sha=verifyFile(f,bytes)
 const parts=[]
 for(let start=0;start<bytes.length;start+=width){
  const chunk=bytes.subarray(start,start+width)
  parts.push({index:parts.length,length:4*Math.ceil(chunk.length/3),
   sha256:createHash('sha256').update(chunk).digest('hex')})
 }
 return {path:'public'+f.path,sha,size:bytes.length,parts}
}
export function part(f,bytes,sha,index){
 const plan=describe(f,bytes)
 if(plan.sha!==sha||!Number.isSafeInteger(index)||index<0||index>=plan.parts.length)
  throw Error('Changed file or invalid part')
 return bytes.subarray(index*width,(index+1)*width).toString('base64')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [id,path,...args]=process.argv.slice(2)
 const f=snapshot.records.find(r=>r.id===id)?.files.find(x=>'public'+x.path===path)
 if(!f||!/^public\/files\/[a-z0-9._/-]+$/i.test(path)||path.split('/').some(s=>s==='..'||s==='.'))
  throw Error('Expected a declared public attachment')
 const bytes=await readFile(new URL('../'+path,import.meta.url))
 if(!args.length)console.log(JSON.stringify(describe(f,bytes)))
 else if(args.length===2&&/^(0|[1-9]\d*)$/.test(args[1]))
  process.stdout.write(part(f,bytes,args[0],Number(args[1])))
 else throw Error('Expected blob SHA and zero-based part index')
}
