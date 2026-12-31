import fs from 'node:fs'
import {checkListing} from '../src/feed-health.js'
const text=s=>s.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#x27;/g,"'").replace(/\s+/g,' ').trim()
const safe=/^https:\/\/bidauthor\.com\/bid\/[a-z0-9-]+-[a-f0-9]{12}$/
export function detail(html,href){
 checkListing(html)
 if(!safe.test(href)||!html.includes('href="'+href+'"')||!html.includes('</html>'))throw Error('identity')
 const body=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 const m=body.match(/<h1\b[^>]*>([^<]+)<\/h1>\s*<p[^>]*>\s*<strong[^>]*>([^<]+)<\/strong>/)
 const id=body.match(/Solicitation number<\/dt><dd[^>]*>([^<]{1,90})<\/dd>/)?.[1]?.trim()
 if(!m||!id||!/^[-A-Za-z0-9 #_./]+$/.test(id)||m[1].length>260)throw Error('layout')
 const d=m[2].match(/^(Due|Closed) ([A-Z][a-z]+) (\d{1,2}), (20\d\d)\b/)
 let due=null
 if(d){
  const month='January February March April May June July August September October November December'.split(' ').indexOf(d[2])+1
  due=d[4]+'-'+String(month).padStart(2,'0')+'-'+d[3].padStart(2,'0')
  if(!month||!Number.isFinite(Date.parse(due))||!new Date(due).toISOString().startsWith(due))throw Error('date')
 }else if(!/^Open, with no due date/.test(m[2]))throw Error('status')
 return {title:text(m[1]),id,due,closed:d?.[1]==='Closed'}
}
export function contracts(rows,today){
 const events=new Map()
 for(const r of rows){
  const key=r.buyer.code+'|'+r.id.toUpperCase().replace(/^(RFP|RFQ|IFB)\s+/,'')
  if(!events.has(key))events.set(key,[])
  events.get(key).push(r)
 }
 return [...events.values()].map(group=>{
  const dates=[...new Set(group.map(r=>r.due).filter(Boolean))]
  const due=dates.length===1?dates[0]:null
  const closed=group.filter(r=>r.closed).length
  const status=closed===group.length?'closed':closed||dates.length>1?'conflict':!due?'unknown':due<today?'past':'verify'
  const {buyer,title,id}=group[0]
  return {buyer,title,id,due,status,links:group.map(r=>r.href)}
 }).sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'))
}
export async function localContracts({coverage,areas,out,load,now=Date.now()}){
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(now)
 const products=new Map(),all=new Set(),parsed=[],unverified=[]
 for(const {name,state,code} of areas)for(const r of coverage.get(code)||[]){
  all.add(r.href)
  if(r.groups.length&&!products.has(r.href))products.set(r.href,{buyer:{code,name,state},href:r.href,title:r.title})
 }
 const cache=out+'/contract-cache'
 fs.mkdirSync(cache,{recursive:true,mode:0o700})
 const holdFile=cache+'/hold.json'
 let held=fs.existsSync(holdFile)&&JSON.parse(fs.readFileSync(holdFile)).until>now
 for(const item of products.values()){
  const {href}=item
  if(!safe.test(href)){unverified.push(item);continue}
  const path=cache+'/'+href.slice(-12)+'.json'
  let saved=fs.existsSync(path)?JSON.parse(fs.readFileSync(path)):null
  if(!saved||saved.href!==href||saved.until<=now){
   if(held){unverified.push(item);continue}
   try{
    const data=detail(await load(href),href)
    saved={href,data,until:now+6*3600000}
   }catch(e){
    held=/^HTTP (401|403|429)$/.test(e.message)
    saved={href,until:now+(held?7:1)*86400000,held}
    if(held)fs.writeFileSync(holdFile,JSON.stringify({until:saved.until}),{mode:0o600})
   }
   fs.writeFileSync(path+'.tmp',JSON.stringify(saved),{mode:0o600})
   fs.renameSync(path+'.tmp',path)
  }
  if(saved.held)held=true
  if(saved.data)parsed.push({...item,...saved.data})
  else unverified.push(item)
 }
 return {day:today,indexOnly:true,distinctLinks:all.size,productLinks:products.size,events:contracts(parsed,today),unverified}
}
