// Compare two unmodified /api/work/all captures. Only a diagnostic:
// search visibility and receipt changes are not proof of issuer amendments.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const hex=s=>typeof s==='string'&&/^[a-f0-9]{24}$/.test(s)
function byEvent(data){
 if(!Array.isArray(data?.jobs)||data.total!==data.jobs.length)throw Error('Full work capture required')
 const map=new Map()
 for(const j of data.jobs){
  if(j.feed!=='gc'&&!j.indexChecks&&!j.deadlineChecks?.some(x=>x.feed==='gc'))continue
  if(!j.feed||!j.id||!j.href||!hex(j.key))throw Error('Incomplete event')
  const key=JSON.stringify([j.feed,j.id,j.buyer,j.href])
  if(!map.has(key))map.set(key,[])
  map.get(key).push(j)
 }
 return map
}
function signals(j){
 // Merged JCPS tasks have an independent issuer binding which can
 // also change. Do not infer causality for those from the index alone.
 // A grouped deadline receipt also binds the issuer, peer links and
 // availability. A timestamp alone cannot explain a change in that key.
 if(j.feed!=='gc'||j.deadlineChecks)return
 const all=[j,...(j.indexChecks||[])].map(row=>row.indexEvidence)
 if(!all.every(e=>hex(e?.content)&&(e.codeObservedAt===null||
    typeof e.codeObservedAt==='string'&&Number.isFinite(Date.parse(e.codeObservedAt)))))return
 const [primary,...rest]=all
 rest.sort((a,b)=>a.content.localeCompare(b.content))
 if(new Set(all.map(e=>e.content)).size!==all.length)return
 return [primary,...rest]
}
export function indexAudit(before,after){
 const old=byEvent(before),next=byEvent(after)
 const out={unchanged:0,appeared:[],absent:[],ambiguous:[],changes:[]}
 for(const key of new Set([...old.keys(),...next.keys()])){
  const a=old.get(key)||[],b=next.get(key)||[]
  const {feed,id}=a[0]||b[0]
  if(a.length>1||b.length>1){out.ambiguous.push({feed,id});continue}
  if(!a.length||!b.length){out[a.length?'absent':'appeared'].push({feed,id});continue}
  if(a[0].key===b[0].key){out.unchanged++;continue}
  const x=signals(a[0]),y=signals(b[0])
  let reason='unknown'
  if(x&&y){
   if(x.length!==y.length||x.some((e,i)=>e.content!==y[i].content))reason='binding changed'
   else if(x.some((e,i)=>e.codeObservedAt!==y[i].codeObservedAt))reason='observation time only'
  }
  out.changes.push({feed,id,reason})
 }
 return out
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 console.log(JSON.stringify(indexAudit(read(process.argv[2]),read(process.argv[3]))))
}
