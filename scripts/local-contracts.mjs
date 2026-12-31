import fs from 'node:fs'
import {detail,contracts,safe} from '../src/notice-detail.js'
export {detail,contracts}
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
