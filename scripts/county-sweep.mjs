import {localContracts} from './local-contracts.mjs'
// Node 22.18+; no API keys, model calls, scheduler or write access to the site.
import {civic,oklahoma,iowaNotices} from './county-grids.mjs'
import {searchAreas} from '../src/county-search.js'
import {searchSweep} from './county-search.mjs'
import {agenda,minutes} from './county-agenda.mjs'
import {fairCounty} from './county-fair.mjs'
import {buyerIndex} from './county-index.mjs'
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import {municipalTargets,batch,cityLinks,cityPage,homepage,transportGuard,pendingCity} from './municipal.mjs'
import cityPages from '../src/municipal-pages.json' with {type:'json'}
import areas from '../src/counties.json' with {type:'json'}
import wave from '../src/county-wave.json' with {type:'json'}
import demand from '../src/county-demand.json' with {type:'json'}
import roots from './county-roots.json' with {type:'json'}
import {countyFeeds} from '../src/jurisdictions.js'
import {pageEvidence} from '../src/county-pages.js'
import {classify} from '../src/markets.js'

export function inventory(){
 const pages=new Map(wave.boards.filter(b=>b.format==='countyPage').map(b=>[b.key.slice(4),b]))
 const extra=new Map(demand.map(b=>[b.code,b]))
 return Object.entries(areas).flatMap(([state,list])=>list.map(([code,county])=>{
  const feeds=countyFeeds.get(code),watch=pages.get(code),source=extra.get(code)
  const mode=feeds?'listing':watch?'page':source?'onDemand':roots[code]?'candidate':'unresolved'
  return {state,code,county,mode,feeds,url:watch?.url||source?.url,source,root:roots[code]}
 }))
}
export function discover(html,base){
 const host=new URL(base).hostname.replace(/^www\./,'')
 const links=new Set()
 for(const [,path] of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi)){
  let u
  try{u=new URL(path,base)}catch{continue}
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hostname.replace(/^www\./,'')!==host)continue
  if(!/^[/a-z0-9_.-]+$/i.test(u.pathname)||/archive|closed|result|tabulation|award|login|uploads?|20\d\d|\.pdf|\/news\//i.test(u.pathname))continue
  if(/(?:^|[-_/])(bids?|bidding|solicitations?|rf[pqbs]s?|procurement|purchasing|contract-opportunities)(?:$|[-_/.])/i.test(u.pathname))links.add(u.origin+u.pathname)
 }
 return [...links].sort((a,b)=>Number(!/\/bids\.aspx$/i.test(a))-Number(!/\/bids\.aspx$/i.test(b))||a.length-b.length)
}
export function neRows(b,html){
 const check=x=>{if(!x)throw Error('layout')}
 check(b.state==='NE'&&b.url==='https://'+b.county.toLowerCase().replaceAll(' ','')+'ne.gov/bids-contracts-rfps/'&&
  html.includes('<link rel="canonical" href="'+b.url+'"')&&html.match(/<title>([^<]+)<\/title>/i)?.[1].endsWith(' '+b.county))
 const empty=html.includes('<div class="div-empty">No requests for bids at this time.</div>')
 const rows=[...html.matchAll(/<div class="div-post">\s*<div class="div-title"><a href="(\/bidding\/[a-z0-9-]+\/?)">([^<]+)<\/a><\/div>\s*<div class="div-closing-date">Closing Date: ([A-Za-z]+) (\d{1,2}), (20\d\d)<\/div>/gi)]
 check(rows.length===(html.match(/class="div-post"/g)||[]).length&&empty===(rows.length===0))
 const seen=new Set()
 return rows.map(([,path,title,m,d,y])=>{
  const month='January February March April May June July August September October November December'.split(' ').indexOf(m)+1
  const due=y+'-'+String(month).padStart(2,'0')+'-'+d.padStart(2,'0')
  check(month&&new Date(due).toISOString().startsWith(due)&&!seen.has(path)&&title.length<=250&&!/@|https?:/i.test(title))
  seen.add(path)
  return {code:b.code,href:new URL(path,b.url).href,title,due,groups:classify(title)}
 })
}
export async function inspect(b,html,prior,at){
 if(b.source.format==='minutes')return minutes(b,html,prior)
 if(['meetingIndex','agenda'].includes(b.source.format))return agenda(b,html,prior)
 if(b.source.format==='fair')return fairCounty(b,html,prior,at)
 if(b.source.format==='index')return buyerIndex(b,html,prior)
 // Manually reviewed mixed notice boards may have generic titles. Require
 // visible bid language and a county match; retain the normal challenge checks.
 const notices=b.source.format==='notice'
 if(notices){
  const visible=html.replace(/<!--[\s\S]*?-->|<(script|style|nav|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ')
  if(!/\b(?:bids?|bidding|procurement|purchasing|solicitations?|proposals?|rf[pqb]s?|ifbs?)\b/i.test(visible))throw Error("layout")
 }
 const hash=await pageEvidence(b,html,{noticeBoard:notices})
 const parser={ne:neRows,ok:oklahoma,ia:iowaNotices,civic}[b.source.format]
 const rows=parser?.(b,html)
 return {hash,changed:hash!==(prior?.hash||b.source.hash),rows}
}
async function get(url,xml=false){
 const res=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(14000)})
 if(res.status!==200||!xml&&!res.headers.get('content-type')?.includes('text/html'))throw Error('HTTP '+res.status)
 let size=0,parts=[]
 for await(const chunk of res.body){
  if((size+=chunk.length)>(xml?12000000:1800000))throw Error('size')
  parts.push(chunk)
 }
 return Buffer.concat(parts).toString()
}
async function main(){
 const [mode,out,scope='ALL',cache]=process.argv.slice(2)
 if(!['inventory','discover','scan','replay','search','cities'].includes(mode)||!out||!/^ALL$|^[A-Z]{2}$/.test(scope))throw Error('Use inventory|discover|scan|replay|search|cities OUT [STATE|ALL] [CAPTURE_DIR]')
 fs.mkdirSync(out,{mode:0o700,recursive:true})
 const all=inventory()
 const save=(file,value)=>{
  const p=out+'/'+file+'.json'
  fs.writeFileSync(p+'.tmp',JSON.stringify(value)+'\n',{mode:0o600})
  fs.renameSync(p+'.tmp',p)
 }
 save('inventory',all)
 const counts={}
 for(const b of all)counts[b.mode]=(counts[b.mode]||0)+1
 console.log(counts)

 const providerHolds=new Map()
 const cities=municipalTargets(scope)
 save('municipal-inventory-'+scope,cities)
 if(mode==='inventory')return
 const targets=Object.entries(areas).filter(([state])=>scope==='ALL'||scope===state).flatMap(([state,list])=>searchAreas(state,list))
 if(mode==='scan'||mode==='search'||mode==='replay'&&cache&&fs.existsSync(cache+'/national.xml')){
  const prior={}
  for(const kind of ['national','county']){
   const f=out+'/index-'+kind+'.json'
   if(mode!=='replay'&&fs.existsSync(f))prior[kind]=JSON.parse(fs.readFileSync(f))
  }
  const {results,coverage}=await searchSweep({areas:targets.concat(cities),prior,load:(kind,url)=>
   mode==='replay'?fs.readFileSync(cache+'/'+kind+'.xml','utf8'):get(url,true)})
  const successful=results.filter(r=>!r.error)
  const matched=targets.filter(t=>coverage.get(t.code).length)
  const cityRows=cities.filter(t=>coverage.get(t.code).length)
  const municipal={targets:cities.length,checked:successful.some(p=>p.kind==='national')?cities.length:0,
   matched:cityRows.length,links:cityRows.reduce((n,t)=>n+coverage.get(t.code).length,0),
   products:cityRows.flatMap(t=>coverage.get(t.code).filter(r=>r.groups.length).map(r=>({...r,buyer:t.name,state:t.state})))}
  save(mode+'-municipal-'+scope,municipal)
  const summary={scope,targets:targets.length,checked:successful.length?targets.length:0,
   matched:matched.length,municipal:{...municipal,products:municipal.products.length},providers:results.map(({rows,...r})=>r),indexOnly:true}
  console.log(summary)
  save(mode+'-index-'+scope,summary)
  for(const {rows,...meta} of results){
   if(mode!=='replay')save('index-'+meta.kind,meta)
   if(meta.error){
    process.exitCode=2
    if(/held|HTTP (401|403|429)/.test(meta.error))providerHolds.set(new URL(meta.url).hostname,meta.retryAfter)
   }
  }
  const logged=new Set()
  for(const [code,rows] of coverage){
   const file=mode+'-index-'+code
   const path=out+'/'+file+'.json'
   const previous=fs.existsSync(path)?JSON.parse(fs.readFileSync(path)):{rows:[]}
   const known=new Set(previous.rows.map(x=>x.href))
   const incomplete=new Set(results.filter(r=>r.error).map(r=>new URL(r.url).hostname))
   const retained=previous.rows.filter(r=>incomplete.has(new URL(r.href).hostname))
   if(rows.length||known.size)save(file,{code,indexOnly:true,partial:incomplete.size>0,rows:rows.concat(retained),stale:retained.map(x=>x.href)})
   const links=rows.filter(r=>r.groups?.length&&!known.has(r.href)&&!logged.has(r.href)).map(r=>r.href)
   for(const href of links)logged.add(href)
   if(links.length)console.log(JSON.stringify({code,indexOnly:true,links}))
  }
  if(mode!=='replay'&&successful.some(r=>r.kind==='national')){
   const report=await localContracts({coverage,areas:cities.concat(targets),out,load:url=>get(url)})
   report.partial=successful.length!==results.length
   save(mode+'-contracts-'+scope,report)
   console.log({distinctLinks:report.distinctLinks,productLinks:report.productLinks,events:report.events.length,unverified:report.unverified.length})
   for(const event of report.events)if(event.status==='verify')console.log(JSON.stringify(event))
  }
  if(mode==='search')return
 }
 const cityDiscovery=mode==='cities'
 const offset=Number(cache??(scope==='ALL'?1049:0))
 const list=cityDiscovery?batch(cities,offset,Number.MAX_SAFE_INTEGER)
  .filter(c=>{
   const file=out+'/cities-'+c.code+'.json'
   return !fs.existsSync(file)||pendingCity(JSON.parse(fs.readFileSync(file)))
  }).slice(0,10000):all.filter(b=>(scope==='ALL'||b.state===scope)&&(mode==='discover'?!!b.root:b.mode==='onDemand'))
 if(mode==='scan')list.push(...cityPages.filter(c=>scope==='ALL'||c.state===scope).map(c=>({...c,municipal:true,source:{format:'municipal'}})))
 const results=[]
 const guard=transportGuard()
 const indexHolds=providerHolds
 async function worker(){
  while(list.length&&!guard.paused){
   const b=list.shift(),file=mode+'-'+b.code,p=out+'/'+file+'.json'
   const old=fs.existsSync(p)?JSON.parse(fs.readFileSync(p)):null
   const url=mode==='discover'||cityDiscovery?'https://'+b.root+'/':b.url
   const secondary=mode==='scan'&&['index','fair','meetingIndex','minutes'].includes(b.source.format)
   const host=secondary?new URL(url).hostname:null
   const indexHold=indexHolds.get(host)
   if(secondary&&indexHold){
    results.push({code:b.code,url,error:'held',retryAfter:indexHold})
    continue
   }
   if(mode==='scan'&&Date.parse(b.source.retryAfter)>Date.now()){
    results.push({code:b.code,url,error:'held',retryAfter:b.source.retryAfter})
    continue
   }
   if(mode!=='replay'&&old?.url===url&&Date.parse(old.retryAfter)>Date.now()){results.push(old);continue}
   const r={code:b.code,url,checked:mode==='replay'?b.source.checked:new Date().toISOString()}
   try{
    if(mode==='discover'&&!/^[a-z0-9-]+\.gov$/.test(b.root))throw Error('domain')
    if(cityDiscovery){
     const page=await homepage(b.root)
     r.candidates=cityLinks(b,page.html,page.url,discover)
     if(r.candidates.length)console.log(JSON.stringify({code:b.code,candidates:r.candidates}))
    }else{
    const html=mode==='replay'?fs.readFileSync(cache+'/'+b.code+'.html','utf8'):await get(url)
    if(mode==='discover')r.candidates=discover(html,url)
    else if(b.municipal){
     r.hash=await cityPage(b,html,url)
     r.changed=r.hash!==(old?.hash||b.hash)
     if(b.grid){
      r.rows=civic({...b,county:b.name.replace(/ (city|town|village|borough|municipality)$/,'')},html)
      for(const row of r.rows)if(row.groups?.length)console.log(JSON.stringify({code:b.code,href:row.href,groups:row.groups}))
     }
     if(r.changed)console.log(JSON.stringify({code:b.code,url,changed:true}))
    }else Object.assign(r,await inspect(b,html,old,r.checked))
    }
   }catch(e){
    r.error=/^(HTTP \d+|layout|size|domain)$/.test(e.message)?e.message:'unavailable'
    r.hash=old?.hash
    r.retryAfter=new Date(Date.now()+(/HTTP (401|403|429)/.test(r.error)?7:1)*86400000).toISOString()
   }
   if(secondary&&/^HTTP (401|403|429)$/.test(r.error))indexHolds.set(host,r.retryAfter)
   if(cityDiscovery)guard.observe(r.error)
   save(file,r);results.push(r)
  }
 }
 await Promise.all(Array.from({length:cityDiscovery?12:4},worker))
 results.sort((a,b)=>a.code.localeCompare(b.code))
 if(!cityDiscovery||results.length)save(mode+'-'+scope+(cityDiscovery?'-'+results[0].code:''),results)
 if(cityDiscovery){
  const summary={selected:results.length+list.length,attempted:results.length,validated:results.filter(r=>!r.error).length,
   withLinks:results.filter(r=>r.candidates?.length).length,pending:list.length,paused:guard.paused,errors:{}}
  for(const {error} of results)if(error)summary.errors[error]=(summary.errors[error]||0)+1
  console.log(summary)
 }else console.log({checked:results.length,errors:results.filter(r=>r.error).map(r=>r.code),rows:results.flatMap(r=>r.rows||[]).length})
 if(results.some(r=>r.error))process.exitCode=2
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main()
