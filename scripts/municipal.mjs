import registry from './municipal-roots.json' with {type:'json'}
import places from './municipalities.json' with {type:'json'}
import {pageEvidence} from '../src/county-pages.js'
import {checkListing} from '../src/feed-health.js'

const roots=Object.fromEntries(registry)
const order=registry.map(([code])=>code)
export function municipalTargets(scope='ALL'){
 return Object.entries(places).filter(([st])=>scope==='ALL'||scope===st)
  .flatMap(([state,list])=>list.map(([code,name])=>({code,name,state,municipal:true})))
}
export function batch(cities,offset=0,size=1000){
 if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(size)||size<1)throw Error('batch')
 const byId=new Map(cities.map(c=>[c.code,c]))
 const eligible=order.filter(id=>byId.has(id)).map(id=>byId.get(id))
 return eligible.slice(offset,offset+size).map(c=>({...c,root:roots[c.code]}))
}
export function cityLinks(city,html,base,discover){
 checkListing(html)
 const name=city.name.replace(/ (?:city|town|village|borough|municipality)$/,'')
 const text=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').toLowerCase()
 const url=new URL(base)
 if(!roots[city.code]||url.hostname.replace(/^www\./,'')!==roots[city.code]||!text.includes(name.toLowerCase())||!/<\/html>/i.test(html))throw Error('layout')
 return discover(html,base).filter(u=>!/register|notif|help|policy|contact|surplus|manual|calendar|forms|staff|how-to|guideline/i.test(u))
}
export async function cityPage(city,html,url){
 const county=city.name.replace(/ (?:city|town|village|borough|municipality)$/,'')
 const u=new URL(url)
 if(u.hostname.replace(/^www\./,'')!==roots[city.code]||u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)throw Error('domain')
 const title=html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||''
 if(!/\b(bids?|bidding|purchasing|procurement|proposals?|solicitations?|rf[qpbs]s?|contract opportunities)\b/i.test(title))throw Error('layout')
 return pageEvidence({county,url},html)
}

// Public GETs only. Accept a single canonical www redirect, never another host.
export async function homepage(root,request=fetch){
 if(!/^[a-z0-9-]+\.gov$/.test(root))throw Error('domain')
 let url='https://'+root+'/'
 for(let i=0;i<2;i++){
  const r=await request(url,{redirect:'manual',signal:AbortSignal.timeout(12000)})
  if(!i&&[301,302,307,308].includes(r.status)&&r.headers.get('location')==='https://www.'+root+'/'){
   await r.body?.cancel()
   url=r.headers.get('location')
   continue
  }
  if(r.status!==200||!r.headers.get('content-type')?.includes('text/html')){
   await r.body?.cancel()
   throw Error('HTTP '+r.status)
  }
  const parts=[]
  let size=0
  for await(const chunk of r.body){
   if((size+=chunk.length)>1800000)throw Error('size')
   parts.push(chunk)
  }
  return {url,html:Buffer.concat(parts).toString()}
 }
}
