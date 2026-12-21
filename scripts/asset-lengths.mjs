// Offline diagnostics for a rejected release. Emit only reviewed candidates for
// length pins. No writes, hash changes, fallback downloads or partial results.
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {snapshot} from '../src/pipeline.js'
import {verifyFile} from './verify-release.mjs'

export async function lengths(records,read){
 const pins=[]
 for(const {id,files} of records)for(const f of files){
  if(!/^\/files\/[a-z0-9._/-]+$/i.test(f.path)||f.path.split('/').some(x=>x==='.'||x==='..'))
   throw Error('Invalid asset path')
  const bytes=await read(f.path)
  // The existing digest must authenticate the entire file, including its length.
  verifyFile({...f,size:bytes.length},bytes)
  if(f.size===bytes.length)continue
  if(!f.revision||!Number.isSafeInteger(f.size)||f.size<=0||!f.path.startsWith('/files/'+id+'/'))
   throw Error('Review asset metadata '+f.path)
  pins.push({id,path:f.path,revision:f.revision,sha256:f.sha256,declared:f.size,size:bytes.length})
 }
 return pins
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log(JSON.stringify(await lengths(snapshot.records,path=>readFile(new URL('../public'+path,import.meta.url))),null,1))
}
