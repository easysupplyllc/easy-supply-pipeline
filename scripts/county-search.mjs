import {indexes} from '../src/county-search.js'
import {classify} from '../src/markets.js'
import {checkListing} from '../src/feed-health.js'

const check=ok=>{if(!ok)throw Error('layout')}
const slug=s=>s.toLowerCase().replace(/['.]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
export const stateNames={"AL":"Alabama","AK":"Alaska","AZ":"Arizona","AR":"Arkansas","CA":"California","CO":"Colorado","CT":"Connecticut","DE":"Delaware","DC":"District of Columbia","FL":"Florida","GA":"Georgia","HI":"Hawaii","ID":"Idaho","IL":"Illinois","IN":"Indiana","IA":"Iowa","KS":"Kansas","KY":"Kentucky","LA":"Louisiana","ME":"Maine","MD":"Maryland","MA":"Massachusetts","MI":"Michigan","MN":"Minnesota","MS":"Mississippi","MO":"Missouri","MT":"Montana","NE":"Nebraska","NV":"Nevada","NH":"New Hampshire","NJ":"New Jersey","NM":"New Mexico","NY":"New York","NC":"North Carolina","ND":"North Dakota","OH":"Ohio","OK":"Oklahoma","OR":"Oregon","PA":"Pennsylvania","RI":"Rhode Island","SC":"South Carolina","SD":"South Dakota","TN":"Tennessee","TX":"Texas","UT":"Utah","VT":"Vermont","VA":"Virginia","WA":"Washington","WV":"West Virginia","WI":"Wisconsin","WY":"Wyoming"}
function withState(names,state){
 const st=state.toLowerCase(),full=slug(stateNames[state]||state)
 return [...new Set([...names].flatMap(n=>[n+'-'+st,n+'-'+full+'-'+st]))]
}
function aliases({state,name,municipal,statewide}){
 if(statewide)return withState(new Set([slug(name),'state-of-'+slug(name),'state-of-'+state.toLowerCase(),'commonwealth-of-'+slug(name)]),state)
 if(municipal){
  const n=slug(name.normalize('NFD').replace(/[\u0300-\u036f]/g,''))
  const m=n.match(/^(.+)-(city|village|town|borough|municipality|corporation)$/)
  const keys=new Set([n])
  if(m&&name.endsWith(' '+m[2]))keys.add(m[2]+'-of-'+m[1])
  if(n==='new-york-city'&&state==='NY')keys.add('city-of-new-york')
  if(n==='san-francisco-city'&&state==='CA')keys.add('city-and-county-of-san-francisco')
  return withState(keys,state)
 }
 const n=slug(name),names=new Set([n])
 if(n.endsWith('-county')){
  names.add('county-of-'+n.slice(0,-7))
  for(const suffix of ['government','board-of-commissioners','board-of-supervisors','commissioners','commission','fiscal-court','purchasing-department'])names.add(n+'-'+suffix)
 }else if(n.endsWith('-parish')){
  names.add('parish-of-'+n.slice(0,-7))
  names.add(n+'-police-jury');names.add(n+'-government')
 }else if(n.endsWith('-city')&&state!=='NV')names.add('city-of-'+n.slice(0,-5))
 else if(n.endsWith('-city-and-borough'))names.add('city-and-borough-of-'+n.slice(0,-17))
 if(state==='HI'&&n==='honolulu-county')names.add('city-and-county-of-honolulu')
 if(state==='DC')names.add('government-of-the-district-of-columbia')
 return withState(names,state)
}
export function parseIndex(kind,xml,areas){
 check(Object.hasOwn(indexes,kind))
 checkListing(xml)
 check(/<urlset\s+xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/.test(xml)&&/<\/urlset>\s*$/.test(xml))
 const national=kind==='national',map=new Map(),hits=new Map(),seen=new Set()
 for(const area of areas){
  const state=area.state.toLowerCase(),name=slug(area.name)
  const keys=national?aliases(area):area.municipal||area.statewide?[]:[state+'/'+name.replace(/-county$/,'')]
  for(const key of keys){
   const entry=map.get(key)||{}
   const slot=area.municipal?'city':area.statewide?'state':'county'
   entry[slot]=Object.hasOwn(entry,slot)?null:area
   map.set(key,entry)
  }
 }
 for(const [,href] of xml.matchAll(/<loc>([^<]+)<\/loc>/g)){
  check(!seen.has(href));seen.add(href)
  let area,title
  if(national){
   const m=href.match(/^https:\/\/bidauthor\.com\/bid\/([a-z0-9-]+)-[a-f0-9]{12}$/)
   check(m)
   const parts=m[1].split('-')
   for(let i=2;i<Math.min(parts.length,16);i++){
    if(parts[i-1].length!==2)continue
    const match=map.get(parts.slice(0,i).join('-'))
    if(match){area=match;title=parts.slice(i).join(' ');break}
   }
  }else{
   const m=href.match(/^https:\/\/www\.faircounty\.com\/bids\/([a-z]{2})(?:\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?)?$/)
   check(m)
   if(!m[3])continue
   area=map.get(m[1]+'/'+m[2]);title=m[3].replaceAll('-',' ')
  }
  if(!area||!title?.trim())continue
  for(const buyer of Object.values(area)){
   if(!buyer)continue
  if(!hits.has(buyer.code))hits.set(buyer.code,[])
  hits.get(buyer.code).push({code:buyer.code,href,title,due:null,indexOnly:true,groups:buyer.municipal&&/\b(uniform rental|uniform program management|citric acid|for university athletics)\b/i.test(title)?[]:classify(title)})
  }
 }
 check(seen.size>0&&seen.size===(xml.match(/<url>/g)||[]).length&&seen.size===(xml.match(/<\/url>/g)||[]).length)
 return {read:seen.size,hits}
}

// One read per provider per sweep, including jurisdictions without a local
// feed. A failed or partial index must never clear previous observations.
export async function searchSweep({areas,load,prior={},now=Date.now()}){
 const results=[],coverage=new Map(areas.map(a=>[a.code,[]]))
 for(const [kind,url] of Object.entries(indexes)){
  const old=prior[kind]||{}
  if(Date.parse(old.retryAfter)>now){
   results.push({...old,kind,url,error:'held'});continue
  }
  try{
   const parsed=parseIndex(kind,await load(kind,url),areas)
   const minimum=kind==='national'?1000:100
   check(parsed.read>=minimum&&parsed.read>=(old.read||0)*0.5)
   const rows=[...parsed.hits.values()].flat()
   for(const row of rows)coverage.get(row.code).push(row)
   results.push({kind,url,read:parsed.read,matched:parsed.hits.size,rows,checked:new Date(now).toISOString()})
  }catch(e){
   const error=/^(HTTP \d+|layout|size)$/.test(e.message)?e.message:'unavailable'
   results.push({kind,url,error,read:old.read||0,retryAfter:new Date(now+(/HTTP (401|403|429)/.test(error)?7:1)*86400000).toISOString()})
  }
 }
 return {results,coverage}
}
