import {boardSeed as seed,boardDirectory,slots} from './network.js'
import {coreDirectory} from './market-store.js'
import {feeds} from './markets.js'
import {snapshot} from './pipeline.js'

const states={ny:'NY',sc:'SC',ia:'IA',mdopen:'MD',la:'CA',de:'DE'}
export async function directory(env){
 const [extra,core,choices]=await Promise.all([boardDirectory(env),coreDirectory(env),
  Promise.resolve().then(async()=>{
   const res=await env.REVIEW_LOG.getByName('pipeline').fetch('https://log/read')
   return res.ok?(await res.json()).choices:null
  }).catch(()=>null)])
 const pages=new Map([...slots,...feeds].map(f=>[f.key,f]))
 const blocks=[]
 for(const [key,data,offline] of [...extra,...core]){
  const b=pages.get(key),d=data||seed[key]
  if(!d||!b)continue
  blocks.push({key,platform:({ion:'IonWave',bonfire:'Bonfire',jaggaer:'JAGGAER',gc:'GovernmentContracts.us',syndication:'BidAuthor'})[b.format],name:b.name,state:b.state||states[key],checked:d.checked,initial:!data,
   stale:!!offline||!!d.failed||Date.now()-Date.parse(d.checked)>(states[key]?3:(b.every||8)+3)*3600000,
   omitted:d.omitted,rows:d.rows})
 }
 const tracker=snapshot.records.map(p=>{
  const vote=choices?.find(c=>c.id===p.id&&c.revision===p.revision)
  return {id:p.id,stage:p.stage,choice:vote?.choice,at:vote?.at,name:p.name,agency:p.agency,code:p.code,due:p.due,
   url:p.links?.find(l=>l.url?.startsWith('https://'))?.url}
 })
 const sources=new Set(blocks.map(b=>b.platform==='GovernmentContracts.us'?'gc':b.key==='nywide'?'ny':/^sc\d+$/.test(b.key)?'sc':/^tx\d+$/.test(b.key)?'tx':b.key)).size
 return Response.json({sources,blocks,tracker,decisions:Array.isArray(choices),version:snapshot.version})
}
