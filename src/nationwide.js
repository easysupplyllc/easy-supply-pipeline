import {deadlines} from './board-deadlines.js'
import {directory} from './directory.js'
import {prepare} from '../public/trades.js'
import {snapshot} from './pipeline.js'
import {eastern,classify} from './markets.js'
import {parseIndex,stateNames} from '../scripts/county-search.mjs'
import {civic,neRows,iowaNotices,oklahoma} from '../scripts/county-grids.mjs'
import {searchAreas,indexes} from './county-search.js'
import {detail,contracts,safe} from './notice-detail.js'
import {hostGate,checkListing} from './feed-health.js'
import counties from './counties.json' with {type:'json'}
import cities from '../scripts/municipalities.json' with {type:'json'}
import pages from './municipal-pages.json' with {type:'json'}
import demand from './county-demand.json' with {type:'json'}
import {stateFeeds} from './state-sources.js'

const states=Object.entries(stateNames).filter(([s])=>s!=='DC').map(([state,name])=>({code:state,state,name,statewide:true}))
const regions=Object.entries(counties).flatMap(([s,a])=>searchAreas(s,a))
const towns=Object.entries(cities).flatMap(([state,a])=>a.map(([code,name])=>({state,name,code,municipal:true})))
const areas=[...towns,...regions,...states]
const buyers=new Map(areas.map(a=>[a.code,a]))
const grids={page:listings,notice:listings,ne:neRows,ia:iowaNotices,ok:oklahoma,civic}
const boards=[...pages.map(p=>({...p,format:p.grid?'civic':'page',county:p.name.replace(/ (city|town|village|borough|municipality)$/,'')})),
 ...demand.filter(p=>Object.hasOwn(grids,p.format)&&buyers.has(p.code)).map(p=>({...p,state:buyers.get(p.code).state,county:buyers.get(p.code).name}))]
const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'')
const idKey=x=>norm(String(x||'').replace(/^(?:IFB|ITB|RFP|RFQ)\s+/i,'').replace(/\s+add\.?\s*\d+$/i,''))
const agency=x=>norm(x.split(/,| ·/)[0]).replace(/^(city|county)of/,'').replace(/city$/,'')
const day=()=>eastern(Date.now()).slice(0,10)
const invalid=/\b(?:converting machine|uniform summons|animal (?:food|feed)|tab sheet|bid tabulation|bid results|awarded contract|uniform rental|citric acid|uniform cleaning|uniform staff|change order notice|blanket purchasing agreement|lead wool blankets?|uniform program management)\b/i
const valid=u=>{try{const a=new URL(u);return a.protocol==='https:'&&!a.username&&!a.password&&!/token=|signature=|password=|sessionid=/i.test(u)&&u.length<640}catch{return false}}
function identity(r){
 const id=idKey(r.id),title=norm(r.title),state=r.state||r.buyer.match(/, ([A-Z]{2})$/)?.[1]||''
 const keys=[r.href+'|'+(id||title)]
 if(id&&state)keys.push(state+'|'+agency(r.buyer)+'|'+id)
 return keys
}
export function mergeLeads(rows,prior=[],today=day(),records=snapshot.records){
 const history=new Set((prior||[]).flatMap(identity))
 const found=[],seen=new Set(),titles=new Map()
 for(const r of rows){
  if(idKey(r.id)==='doc2481857578'||!/^\d{4}-\d{2}-\d{2}$/.test(r.due)||!r.title||!r.buyer||!valid(r.href)||invalid.test(r.title)||r.due&&r.due<today)continue
  const key=agency(r.buyer),id=idKey(r.id),area=r.state||r.buyer.match(/, ([A-Z]{2})$/)?.[1]||''
  if(records.some(p=>p.links?.some(l=>l.url===r.href&&(!id||idKey(p.code)===id))||
   key.length>=4&&norm(p.agency).includes(key)&&idKey(p.code).length>=4&&
   (idKey(p.code)===id||norm(r.title).startsWith(idKey(p.code)))))continue
  const keys=['u:'+r.href+'|'+(id||norm(r.title))+'|'+r.due,'t:'+area+'|'+key+'|'+norm(r.title)+'|'+r.due+'|'+id]
  if(id)keys.push('i:'+area+'|'+key+'|'+id+'|'+r.due)
  const title=norm(r.title.replace(/^\d{4}-\d{3} +/,'').replace(/ *\([^()]*\) *$/,''))
  const alias=title+'|'+r.due
  const peers=titles.get(alias)||[]
  if(title.length>=14&&peers.some(p=>p.key===key&&(!p.state||!area||p.state===area)&&
    (p.source!==r.source||p.id===id)))continue
  if(keys.some(k=>seen.has(k)))continue
  peers.push({key,id,state:area,source:r.source})
  titles.set(alias,peers)
  keys.forEach(k=>seen.add(k))
  found.push({...r,fresh:prior===null?r.fresh:!identity(r).some(k=>history.has(k))})
 }
 // Retain both dates when feeds disagree, even if one uses a state alias.
 const dates=new Map()
 const conflictKey=r=>idKey(r.id)+'|'+norm(r.title.replace(/ *\([^()]*\) *$/,''))
 for(const r of found){
  const id=idKey(r.id)
  if(id.length<5||!/[0-9]/.test(id))continue
  const key=conflictKey(r)
  if(!dates.has(key))dates.set(key,new Set())
  dates.get(key).add(r.due)
 }
 for(const r of found)r.dateConflict=dates.get(conflictKey(r))?.size>1
 return found.sort((a,b)=>Number(a.stale)-Number(b.stale)||(a.due||'9999').localeCompare(b.due||'9999'))
}
export function readDirectory(data){
 const current=new Set(data.blocks.filter(b=>!b.stale&&!b.initial).map(b=>b.key))
 const rows=prepare(data)
 const leads=rows.filter(r=>!r.project&&!r.removed&&r.status==='Import match'&&['Open','Due today'].includes(r.phase))
 .map(r=>({id:r.id,state:r.state,buyer:r.buyer,title:r.label,due:r.due,href:r.url,source:r.source,stale:!!r.stale}))
 return {leads,rows:rows.length,currentStates:Object.values(stateFeeds).filter(keys=>keys.some(k=>current.has(k))).length,
  excluded:rows.filter(r=>r.project||r.removed||r.phase==='Expired').map(r=>r.url).filter(u=>safe.test(u))}
}
// State departments, authorities and schools often publish under their own
// name. Do not attribute those notices to a city or credit a portal check.
export function agencyProducts(xml,existing){
 const products=[]
 for(const [,href,slug] of xml.matchAll(/<loc>(https:\/\/bidauthor\.com\/bid\/([a-z0-9-]+)-[a-f0-9]{12})<\/loc>/g)){
  if(existing.has(href))continue
  const parts=slug.split('-')
  const i=parts.findIndex((p,i)=>i>0&&i<16&&Object.hasOwn(stateNames,p.toUpperCase())&&!parts.slice(i+1,i+6).includes(p))
  if(i<1)continue
  const state=parts[i].toUpperCase(),name=parts.slice(0,i).join(' '),title=parts.slice(i+1).join(' ')
  if(!classify(title).length||invalid.test(title)||!/\b(?:city|county|school|district|university|college|authority|commission|agency|office|administrative|services|department|dept|police|state)\b/.test(name))continue
  products.push({href,title,buyer:{name:name.replace(/\b\w/g,x=>x.toUpperCase()),state,code:'agency:'+name+':'+state}})
 }
 return products
}
export function readIndex(kind,xml){
 const {read,hits}=parseIndex(kind,xml,kind==='national'?areas:regions)
 if(read<(kind==='national'?1000:100))throw Error('layout')
 const links=new Set(),matches=new Map(),counts={states:0,counties:0,cities:0}
 for(const a of areas){
  const rows=hits.get(a.code)
  if(!rows)continue
  counts[a.statewide?'states':a.municipal?'cities':'counties']++
  for(const r of rows){
   links.add(r.href)
   if(r.groups.length&&!invalid.test(r.title)&&!matches.has(r.href))matches.set(r.href,{buyer:a,href:r.href,title:r.title})
  }
 }
 if(kind==='national')for(const product of agencyProducts(xml,links))matches.set(product.href,product)
 return {read,links:links.size,matched:[...hits.keys()],counts,products:[...matches.values()]}
}
export function listings(b,html){
 const clean=t=>t.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
 const visible=html.replace(/<!--[\s\S]*?-->|<(script|nav|style|footer|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
 const name=b.county.replace(/ (county|parish|borough)$/i,'')
 if(!/<\/html>/i.test(visible)||!norm(clean(visible)).includes(norm(name))||!/(?:solicitations?|procurement|\bbids?\b|proposals?|\b(?:rf[pqb]|itb|ifb)s?\b)/i.test(clean(visible)))throw Error('layout')
 const rows=[]
 for(const {title,due} of deadlines(visible,clean)){
  if(title.length>280||/@|https?:|awarded|cancel|closed|results|tabulation|addendum|extended|password|\bcontact\b/i.test(title)||!classify(title).length)continue
  rows.push({title,due,href:b.url,groups:classify(title)})
 }
 return rows
}
const hour=3600000
async function read(url,store,env,limit=1800000){
 const host=new URL(url).hostname,hold='pause:'+host
 if(await store.get(hold)>Date.now())throw Error('held')
 const gate=hostGate(env,url)
 if(gate&&await gate())throw Error('held')
 const res=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(12000)})
 if(res.status!==200){
  await res.body?.cancel()
  if([401,403,429].includes(res.status))await store.put(hold,Date.now()+168*hour)
  throw Error('http '+res.status)
 }
 let bytes=0,body=''
 const decoder=new TextDecoder()
 for await(const part of res.body){
  if((bytes+=part.length)>limit)throw Error('size')
  body+=decoder.decode(part,{stream:true})
 }
 body+=decoder.decode()
 try{checkListing(body)}catch{await store.put(hold,Date.now()+168*hour);throw Error('challenge')}
 return body
}
const stages=['Reading directory','Matching national notices','Checking county notices','Checking dates and amendments','Parsing local boards','Publishing leads']
function summary(leads){
 return {new:leads.filter(r=>r.fresh&&!r.stale&&!r.dateConflict).length,
  stale:leads.filter(r=>r.stale).length,conflictingRows:leads.filter(r=>r.dateConflict).length}
}
export function researchLinks(county,events,local,leads){
 const seen=new Set(leads.map(r=>r.href)),out=[]
 function add(href,title,buyer,reason){
  if(seen.has(href)||!valid(href)||!title||invalid.test(title))return
  seen.add(href)
  out.push({href,title,buyer,reason})
 }
 for(const e of events)if(['unknown','conflict'].includes(e.status))
  add(e.links[0],e.title,e.buyer.name+', '+e.buyer.state,e.status==='conflict'?'Conflicting notices':'Deadline unknown')
 for(const r of local)if(!r.due)add(r.href,r.title,r.buyer,'Deadline unknown')
 for(const r of county)add(r.href,r.title,r.buyer.name+', '+r.buyer.state,'County index · deadline unknown')
 return out
}
export async function scanRequest(store,start){
 const now=Date.now()
 let job=await store.get('scan')
 if(job?.running&&now-job.updated>180000)job={...job,running:false,failed:true}
 if(start&&!job?.running&&(!job||now-job.started>=hour||job.failed&&now-job.started>=300000)){
  job={running:true,started:now,updated:now,stage:0,counts:{},issues:[],cursor:0}
  await store.put('scan',job)
  await store.setAlarm(now+100)
 }
 const last=await collections(store).get('last')
 const leads=mergeLeads(last?.leads||[],null)
 if(job&&!job.running&&!job.failed)Object.assign(job.counts,summary(leads))
 return Response.json({running:!!job?.running,failed:!!job?.failed,started:job?.started,updated:job?.updated,
  next:job?.started+(job?.failed?300000:hour)||0,step:job?.stage||0,steps:stages.length,stage:stages[job?.stage],
  counts:job?.counts||{},issues:job?.issues||[],finished:last?.finished,leads,research:last?.research||[],
  targets:{states:states.length,counties:regions.length,cities:towns.length,boards:boards.length}})
}
// Chunk collections so storage values stay below the individual key limit.
function collections(storage){
 return {
  async put(key,data){
   const raw=JSON.stringify(data),parts={}
   for(let i=0;i<raw.length;i+=28000)parts[key+':'+i]=raw.slice(i,i+28000)
   await storage.put({...parts,[key]:Object.keys(parts).length})
  },
  async get(key){
   const n=await storage.get(key)
   if(!n)return
   const names=Array.from({length:n},(_,i)=>key+':'+i*28000)
   const parts=await storage.get(names)
   return JSON.parse(names.map(k=>parts.get(k)).join(''))
  }
 }
}
export async function advance(store,env,loadDirectory=directory){
 const db=collections(store)
 const j=await store.get('scan')
 if(!j?.running)return
 const c=j.counts
 const issue=s=>{if(!j.issues.includes(s))j.issues.push(s)}
 const run=async()=>{
  if(j.stage===0){
   const data=await loadDirectory(env).json()
   const d=readDirectory(data)
   if(!data.decisions||!d.rows)throw Error('directory')
   c.directory=d.rows;c.statePortals=d.currentStates
   await db.put('base',d)
  }else if(j.stage===1||j.stage===2){
   const kind=j.stage===1?'national':'county'
   try{
    const r=readIndex(kind,await read(indexes[kind],store,env,12000000))
    if(!r.links)throw Error('empty')
    c[kind]=r.links;c[kind+'Read']=r.read
    await db.put(kind,{matched:r.matched,products:r.products})
   }catch{
    issue(kind+' index')
    await db.put(kind,{matched:[],products:[]})
   }
   if(j.stage===2){
    const a=await db.get('national'),b=await db.get('county'),set=new Set([...a.matched,...b.matched])
    for(const [k,list] of [['cities',towns],['counties',regions],['states',states]])c[k]=list.filter(x=>set.has(x.code)).length
    const base=await db.get('base')
    const skip=new Set([...base.excluded,...base.leads.map(r=>r.href)])
    const queue=a.products.filter(x=>!skip.has(x.href)&&safe.test(x.href))
    c.details=queue.length;c.checked=0;c.undated=b.products.length
    await db.put('queue',queue)
    await db.put('parsed',[])
    await db.put('unread',[])
    await db.put('local',[])
    await db.put('misses',[])
   }
  }else if(j.stage===3){
   const queue=await db.get('queue'),parsed=await db.get('parsed'),unread=await db.get('unread')||[]
   for(const r of queue.slice(c.checked,c.checked+3)){
    try{parsed.push({...r,...detail(await read(r.href,store,env),r.href)})}
    catch{unread.push(r.href);c.unread=(c.unread||0)+1;issue('notice details')}
    c.checked++
   }
   await db.put('parsed',parsed)
   await db.put('unread',unread)
   if(c.checked<queue.length)return
  }else if(j.stage===4){
   const local=await db.get('local'),misses=await db.get('misses')||[]
   const chunk=boards.slice(j.cursor,j.cursor+12)
   const work=async()=>{
    while(chunk.length){
     const b=chunk.shift()
     // Preserve positions in previously started scans after a promotion.
     if(b.scheduled)continue
     try{
      if(b.manualHold||Date.parse(b.retryAfter)>Date.now())throw Error('held')
      const rows=grids[b.format](b,await read(b.url,store,env))
      const metric=b.grid!=null?'municipalParsed':'countyParsed'
      c[metric]=(c[metric]||0)+1
      if(b.format==='page'||b.format==='notice')c.screenedPages=(c.screenedPages||0)+1
      c.parsed=(c.parsed||0)+1;c.listings=(c.listings||0)+rows.length
      for(const r of rows)if(r.groups?.length&&(!r.due||r.due>=day()))local.push({board:b.url,state:b.state,buyer:b.county+', '+b.state,id:r.id||'',title:r.title,href:r.href,due:r.due,source:'Buyer board',stale:false})
     }catch(err){
      const reason=/^(held|size|challenge|layout|http [0-9]{3})$/.test(err.message)?err.message:err.name==='TimeoutError'?'timeout':'other'
      c.failures??={}
      c.failures[reason]=(c.failures[reason]||0)+1
      misses.push(b.url)
      c.missed=(c.missed||0)+1;issue('local boards')
     }
    }
   }
   await Promise.all(Array.from({length:4},work))
   await db.put('local',local)
   await db.put('misses',misses)
   j.cursor=Math.min(boards.length,j.cursor+12);c.boards=j.cursor
   if(j.cursor<boards.length)return
  }else{
   const prior=(await db.get('last'))?.leads||[]
   const base=await db.get('base'),local=await db.get('local')
   const events=contracts(await db.get('parsed'),day())
   c.undated+=events.filter(e=>['unknown','conflict'].includes(e.status)).length
   const extra=events.filter(e=>e.status==='verify').map(e=>({state:e.buyer.state,buyer:e.buyer.name+', '+e.buyer.state,id:e.id,title:e.title,href:e.links[0],due:e.due,source:'BidAuthor · verify issuer',stale:false}))
   const misses=new Set(await db.get('misses')||[])
   const unread=new Set(await db.get('unread')||[])
   const resolved=new Set([...base.excluded,...events.flatMap(e=>e.links)])
   const stale=prior.filter(r=>{
    if(resolved.has(r.href))return false
    if(r.source==='Buyer board')return r.board?misses.has(r.board):!!c.missed
    return r.source==='BidAuthor · verify issuer'&&(j.issues.includes('national index')||unread.has(r.href))
   }).map(r=>({...r,stale:true}))
   const leads=mergeLeads([...local,...base.leads,...extra,...stale].sort((a,b)=>Number(a.stale)-Number(b.stale)),prior)
   const research=researchLinks((await db.get('county')).products,events,local,leads)
   Object.assign(c,summary(leads),{research:research.length})
   await db.put('last',{leads,research,finished:Date.now()})
   j.running=false
  }
  j.stage++
 }
 try{await run()}catch{j.running=false;j.failed=true;issue(stages[j.stage])}
 j.updated=Date.now()
 await store.put('scan',j)
 if(j.running)await store.setAlarm(Date.now()+250)
}
