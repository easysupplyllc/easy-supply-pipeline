// Isolated public metadata. No supplier data or decision writes.
import updates from './updates.json' with {type:'json'}
import {snapshot} from './pipeline.js'
const ledger=Object.values(updates.deliveries).flat()
const files=[...new Map(ledger.flatMap(e=>snapshot.records.find(p=>p.id===e.id)?.files
 .filter(f=>f.revision===e.revision&&/(decision|rfq).*\.pdf$/i.test(f.path))
 .map(f=>[f.path,f])||[])).values()]
export async function checkRotation(storage,assets,now,items=files){
 const key='delivery-v1'
 const old=await storage.get(key)||{}
 const same=old.version===snapshot.version
 const results=same?{...old.results}:{}
 let cursor=same?old.cursor:0
 for(let i=0;i<Math.min(4,items.length);i++){
  const f=items[cursor]
  cursor=(cursor+1)%items.length
  let ok=false
  try{
   if(!/^\/files\/[a-z0-9._/-]+$/i.test(f.path)||f.path.includes('..')||f.size>4*1024*1024)throw Error()
   const res=await assets.fetch(new Request('https://easysupply.win'+f.path,{redirect:'manual'}))
   if(res.status!==200)throw Error()
   const bytes=await res.arrayBuffer()
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
   ok=bytes.byteLength===f.size&&hash===f.sha256
  }catch{}
  results[f.path]={ok,at:now}
 }
 const entries=Object.entries(results)
 const report={version:snapshot.version,checkedAt:now,total:items.length,checked:entries.length,
  failed:entries.filter(([,v])=>!v.ok).map(([path])=>path),oldest:entries.map(([,v])=>v.at).sort()[0]||null}
 await storage.put(key,{version:snapshot.version,cursor,results,report})
 return report
}
export async function monitor(req,storage,assets){
 if(req.method==='POST')return Response.json(await checkRotation(storage,assets,new Date().toISOString()))
 const last=(await storage.get('delivery-v1'))?.report
 return Response.json(last?.version===snapshot.version?last:{version:snapshot.version,total:files.length,checked:0,failed:[],checkedAt:null})
}
