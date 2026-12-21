// Read-only release check. Use local files as the trust anchor, never live metadata alone.
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {snapshot} from '../src/pipeline.js'
import {eventView} from '../src/event-view.js'
import changes from '../src/updates.json' with {type:'json'}

const hash=(algo,b)=>createHash(algo).update(b).digest('hex')
export function verifyFile(f,bytes){
 if(!/^\/files\/[a-z0-9._/-]+$/i.test(f.path)||f.path.split('/').includes('..'))throw Error('Bad path')
 if(f.size!==bytes.length||hash('sha256',bytes)!==f.sha256)throw Error('Corrupt or incomplete file '+f.path)
 if(/\.pdf$/i.test(f.path)&&(!bytes.subarray(0,5).equals(Buffer.from('%PDF-'))||!bytes.subarray(-4096).includes('%%EOF')))throw Error('Invalid PDF '+f.path)
 return hash('sha1',Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes]))
}
export async function audit({records=snapshot.records,ids=[],read=async path=>readFile(new URL('../public'+path,import.meta.url)),remote}={}){
 const selected=ids.length?new Set(ids):new Set(records.map(r=>r.id))
 if(!selected.size||[...selected].some(id=>!records.some(r=>r.id===id)))throw Error('Unknown or empty selection')
 const blobs=new Map()
 // Resolve verified archive navigation from the entire input before selection.
 // Unresolved relative URLs still fail absolute source validation.
 for(const p of eventView({records}).records){
  if(!selected.has(p.id))continue
  for(const link of p.links){
   const url=new URL(link.url)
   if(url.protocol!=='https:'||url.username||url.password)throw Error('Invalid source '+p.id)
  }
  if(remote){
   const deployed=JSON.parse(await remote('/api/projects/'+p.id)).record
   if(deployed?.id!==p.id||deployed.revision!==p.revision||deployed.files.length!==p.files.length||
      p.files.some(f=>!deployed.files.some(g=>g.path===f.path&&g.size===f.size&&g.sha256===f.sha256&&g.revision===f.revision)))
     throw Error('Live release differs for '+p.id)
  }
  for(const f of p.files){
   if(!f.path.startsWith('/files/')||f.path.split('/').includes('..'))throw Error('Unexpected location')
   const sha=verifyFile(f,await read(f.path))
   if(remote&&!blobs.has(f.path))verifyFile(f,await remote(f.path))
   blobs.set(f.path,sha)
  }
 }
 return blobs
}
// Before creating a tree, pipe actual create_blob receipts [{path,sha},...]
// into node scripts/verify-release.mjs --staged ES-... for all selected files.
// A successful upload can contain only a prefix of a large base64 payload.
export function verifyStaged(blobs,receipts){
 if(!Array.isArray(receipts)||!blobs.size)throw Error('Expected attachment receipts')
 const remaining=new Map([...blobs].map(([path,sha])=>['public'+path,sha]))
 for(const {path,sha} of receipts){
  if(!remaining.has(path))throw Error('Unexpected or repeated attachment')
  if(remaining.get(path)!==sha)throw Error('Staged blob differs for '+path+' — re-read with node scripts/stage-attachment.mjs ID '+path+' then append SHA INDEX for each part')
  remaining.delete(path)
 }
 if(remaining.size)throw Error('Missing staged attachment '+remaining.keys().next().value)
}
async function site(path){
 const r=await fetch('https://easysupply.win'+path+'?audit='+Date.now(),{redirect:'error',signal:AbortSignal.timeout(25000)})
 if(!r.ok)throw Error(path+' HTTP '+r.status)
 return Buffer.from(await r.arrayBuffer())
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2),ids=args.filter(x=>x!=='--live'&&x!=='--blobs'&&x!=='--staged')
 for(const [day,entries] of Object.entries(changes.deliveries||{}))for(const e of entries){
  const p=snapshot.records.find(x=>x.id===e.id)
  const files=p?.files.filter(f=>f.revision===e.revision&&/\.pdf$/i.test(f.path))
  if(!e.revision||!files?.some(f=>/decision/i.test(f.path))||!files.some(f=>/rfq/i.test(f.path)))
   throw Error('Missing delivery evidence '+day+' '+e.id)
 }
 const blobs=await audit({ids,remote:args.includes('--live')?site:undefined})
 if(args.includes('--staged'))verifyStaged(blobs,JSON.parse((await import('node:fs')).readFileSync(0,'utf8')))
 if(args.includes('--blobs'))console.log(JSON.stringify(Object.fromEntries(blobs)))
 else console.log('Verified',blobs.size,'unique attachments',args.includes('--live')?'locally and on easysupply.win':'locally')
}
