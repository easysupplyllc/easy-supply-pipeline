import {indianaEvent} from '../public/indiana.js'
// Compact per-listing rows, separate from the import queue. Ordinary removal history lasts 30 days.
import {easternCutoff} from '../public/cutoff.js'
import {bostonDue,preserveIndexDates,preserveCounty,countyListing,marylandSubject} from '../public/notice-key.js'
function key([id,label,buyer,due,href,,,posted,,state],versions=false){
 if(indianaEvent({id,href}))return JSON.stringify([id,href])
 if(href?.startsWith('https://bidauthor.com/bid/'))return JSON.stringify([id,buyer,href,state||'US'])
 if(!countyListing({id,href})&&!marylandSubject({id,label,buyer,href,state}))return JSON.stringify([id,buyer,href])
 return JSON.stringify(versions?[id,buyer,href,label,due,posted]:[id,buyer,href,label])
}
const plain=v=>String(v||'').replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim().slice(0,170)
const safe=v=>/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|[<>]/i.test(v)?'':plain(v)
export const listingTitle=(label,groups)=>safe(label)||groups?.join(', ')||'Title unavailable'
const validDay=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
const historyCut=at=>new Date(Date.parse(at)-30*86400000).toISOString().slice(0,10)
// A Texas 304 confirms only the current rows. Retire removals at the
// same UTC boundaries as collect, never rediscover or redate a row.
export function revalidatedTexasRows(rows,at){
 const cut=historyCut(at)
 return rows.filter(r=>!r[6]||r[6]>=cut&&(!r[3]||r[3]>=cut))
}
function collect(rows,prior,at){
 const today=at.slice(0,10),cut=historyCut(at)
 const localDay=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 // A Maryland close is a calendar day in Eastern time. Keep the same
 // last day as retain() and prepare(), even after the UTC date rolls.
 // Removal stamps and unrelated directory policies remain UTC.
 const localCut=new Date(Date.parse(localDay)-30*86400000).toISOString().slice(0,10)
 const expired=row=>row.due&&row.due<cut&&
  (row.due<localCut||!(countyListing(row)||marylandSubject(row)))
 const map=new Map(),live=new Set()
 for(const row of rows){
  if(row.kind!=='Solicitation'||expired(row)||!row.href?.startsWith('https://'))continue
  const title=listingTitle(row.directoryTitle||row.label,row.groups)
  // Dallas solicitation numbers resemble phone numbers. Preserve only
  // the exact public code at the verified county listing.
  const code=row.buyer==='Dallas County, TX'&&row.href==='https://dallascounty.org/departments/purchasing/current-business-ops.php'&&
   typeof row.id==='string'&&/^20\d\d-\d{3}-\d{4}$/.test(row.id)?row.id:safe(row.id)
  const r=[code,title,safe(row.buyer),row.due||'',row.href,row.groups?.length?1:0,'',row.posted||'',row.close||bostonDue(row)]
  if(row.state)r.push(row.state)
  if(r[0]){live.add(key(r));map.set(key(r,true),r)}
 }
 const county=rows=>new Map(rows.filter(r=>countyListing({id:r[0],href:r[4]})).map(r=>{
  const [id,label,buyer,due,href,,,posted]=r
  return [r,{id,label,buyer,due,href,posted}]
 }))
 const previous=county(prior?.rows||[])
 const index=([id,label,buyer,due,href,,missingSince,posted,,state])=>({id,label,buyer,due,href,posted,state,missingSince})
 const keep=previous.size&&preserveCounty([...previous.values()],[...county([...map.values()]).values()],localDay)
 // An expired undated absence cannot turn a live correction into
 // parallel closes. Match retain() before grouping, not just on output.
 const witnesses=(prior?.rows||[]).filter(r=>r[3]||!r[6]||r[6]>=cut)
 const parallel=preserveIndexDates(witnesses.map(index),rows,localDay)
 for(const r of prior?.rows||[]){
  if(map.has(key(r,true)))continue
  const item=index(r)
  if(expired(item))continue
  // A page can lose a listing weeks before it closes. Keep dated
  // Maryland conflict evidence on the same clock as retain(), without
  // resetting the removal stamp or returning it to live results.
  if(r[6]&&r[6]<cut&&!(
   (countyListing(item)||marylandSubject(item))&&item.posted<=item.due&&
   validDay(item.due)&&validDay(item.posted)
  ))continue
  if(live.has(key(r))&&!parallel(item)&&!(previous.has(r)&&keep(previous.get(r))))continue
  const old=r.slice()
  old[6]||=today
  map.set(key(old,true),old)
 }
 // Extra evidence must not displace ordinary history at the byte cap.
 const priority=r=>r[6]&&r[6]<cut?2:Number(!!r[6]||!!r[3]&&r[3]<today)
 return [...map.values()].sort((a,b)=>priority(a)-priority(b))
}

export function register(rows,prior,at){
 const list=collect(rows,prior,at),result=bounded(list,at,115000)
 if(rows.some(r=>r.webs)){
  const evidence=new Map(rows.filter(r=>r.webs).map(r=>[r.id,r.webs]))
  result.webs=result.rows.filter(r=>!r[6]&&evidence.has(r[0])).map(([id,title,,due])=>[id,due,title,evidence.get(id)])
  if(encoded(result).length>120000)throw Error('capacity')
 }
 if(!result.omitted&&!prior?.mdPaths)return result
 // The directory can lose a different row than the work backlog.
 // Keep only the observed path and the last time it can still matter.
 // An omission cannot tell us the subject or supply a tracker match.
 const gaps=new Map(),now=Date.parse(at)
 function warn(path,until){
  if(typeof path==='string'&&/^\d+$/.test(path)&&Number.isSafeInteger(until)&&until>now)
   gaps.set(path,Math.max(until,gaps.get(path)||0))
 }
 for(const [path,until] of prior?.mdPaths||[])warn(path,until)
 const kept=new Set(result.rows)
 for(const row of list){
  if(kept.has(row))continue
  const [id,label,buyer,due,href,,removed,,,state]=row
  if(!marylandSubject({id,label,buyer,href,state}))continue
  const day=validDay(due)?due:removed||at.slice(0,10)
  if(!validDay(day))continue
  const end=Date.parse(day)+31*86400000
  warn(href.split('/').at(-1).slice(0,-4),validDay(due)?
   easternCutoff(new Date(end).toISOString().slice(0,10)+'T00:00'):end)
 }
 if(gaps.size){
  result.mdPaths=[...gaps].sort(([a],[b])=>a.localeCompare(b))
  // Do not displace current listings or truncate warnings. Leave the
  // earlier atomic snapshot intact if even the metadata reserve is full.
  if(encoded(result).length>120000)throw Error('capacity')
 }
 return result
}
function bounded(list,at,limit,prefix=false){
 let size=0
 const kept=list.filter(r=>{
  const bytes=encoder.encode(JSON.stringify(r)).length+1
  if(size>=limit)return false
  if(size+bytes>limit){
   if(prefix)size=limit
   return false
  }
  size+=bytes
  return true
 })
 return {checked:at,rows:kept,omitted:list.length-kept.length}
}

// The hourly secondary feed turns over rapidly. Keep every still-listed
// row in the ordinary format, then pack only removed history in the same
// storage key. A reader that predates this encoding still sees the current
// rows and a conservative omission count. No new requests or storage keys.
const encoder=new TextEncoder()
const ceiling=300000
const encoded=x=>encoder.encode(JSON.stringify(x))
const archived=r=>Array.isArray(r)&&r.length===10&&r.every((v,i)=>i===5?v===1||v===0:typeof v==='string')&&
 /^BA-[a-f0-9]{12}$/.test(r[0])&&/^https:\/\/bidauthor\.com\/bid\/[a-zA-Z0-9_-]+$/.test(r[4])&&
 r[4].endsWith('-'+r[0].slice(3))&&/^20\d\d-\d\d-\d\d$/.test(r[6])
class ArchiveCapacity extends Error{}
async function transform(bytes,stream,limit){
 const reader=new Response(bytes).body.pipeThrough(stream).getReader()
 const chunks=[]
 let length=0
 for(;;){
  const {done,value}=await reader.read()
  if(done)break
  length+=value.length
  if(length>limit){await reader.cancel();throw new ArchiveCapacity()}
  chunks.push(value)
 }
 const out=new Uint8Array(length)
 let offset=0
 for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length}
 return out
}
// The index has two independent warning lists, each bounded by its
// own original snapshot. Never compress a prefix or accept a partial
// decode. The caller checks the page and capture proof before reuse.
const warningLimit=115000+120000
// A work warning may include the exact seven-digit notice code while
// the directory records just the path and expiry. Use this representation
// only when the entire ordered directory matches exactly. A grouped
// copy keeps every work code and its own expiry. The directory can
// share that representation only if each path expires at the latest
// observed work expiry for that path. Never infer a code from a path.
// Mixed snapshots have a path-only warning followed by one or more
// exact codes on that same path. Keep each original tuple verbatim.
// If that warning expires, a separate legacy path can still remain.
// Derive the format from the complete work list on both write and
// read. No legacy entry may change meaning under an older format.
function pairedPaths(gaps){
 if(!Array.isArray(gaps)||gaps.length<2)return
 const paths=[]
 let last='',lastCode='',sharedLegacy=false,hasLegacy=false
 for(const row of gaps){
  if(!Array.isArray(row))return
  const legacy=row.length===2
  if(legacy)hasLegacy=true
  if(!legacy&&(row.length!==3||typeof row[2]!=='string'||!/^\d{7}$/.test(row[2])))return
  const [path,until,code='']=row
  if(typeof path!=='string'||!/^\d+$/.test(path)||path<last||
     !Number.isSafeInteger(until)||until<=0)return
  if(path===last){
   if(code<=lastCode)return
   if(!lastCode)sharedLegacy=true
   paths.at(-1)[1]=Math.max(paths.at(-1)[1],until)
  }else paths.push([path,until])
  last=path
  lastCode=code
 }
 const grouped=paths.length<gaps.length
 if(paths.length<2||hasLegacy&&!grouped&&!gaps.some(row=>row.length===3))return
 const format=sharedLegacy?'mixed-codes-v1':
  hasLegacy?(grouped?'split-codes-v1':'distinct-codes-v1'):
  grouped?'grouped-codes-v1':'paired-codes-v1'
 return {paths,format}
}
export async function warningReserve(lists,archive){
 const base=encoded(archive).length
 if(encoded({...archive,indexWarnings:lists}).length<=120000)return structuredClone(lists)
 const room=120000-base-128
 if(room<1)return
 try{
  const raw=encoded(lists)
  if(raw.length>warningLimit)return
  let literal
  try{literal=await transform(raw,new CompressionStream('gzip'),room)}
  catch(error){
   // Only a size overflow warrants a second encoding. An interrupted
   // stream never supplies a fallback or evidence of a capacity limit.
   if(!(error instanceof ArchiveCapacity))return
  }
  if(literal&&room-literal.length>=256)return literal
  // Two sorted lists can share many identical omissions, farther
  // apart than gzip's history. Only try another encoding when the
  // original reserve overflows or leaves little room for its seal.
  const [paths,gaps]=lists
  let n=0
  while(n<paths.length&&n<gaps.length&&JSON.stringify(paths[n])===JSON.stringify(gaps[n]))n++
  let joint
  // After a sibling expires, a path-only row may still coexist with
  // one code per other path. Only compact that transition against
  // the complete directory being saved, not a detached path list.
  const mixed=paths.length<=gaps.length&&gaps.some(row=>row?.length===2)&&gaps.some(row=>row?.length===3)
  if(mixed||!n&&paths.length<=gaps.length){
   const paired=pairedPaths(gaps)
   if(paired&&JSON.stringify(paths)===JSON.stringify(paired.paths)&&
      (paired.format!=='distinct-codes-v1'||JSON.stringify(paths)===JSON.stringify(archive.mdPaths)))
    joint=encoded([paired.format,gaps])
  }
  if(!joint&&n>=2)joint=encoded(['prefix-v1',paths,n,gaps.slice(n)])
  if(!joint)return literal
  if(joint.length<raw.length){
   try{return await transform(joint,new CompressionStream('gzip'),literal?literal.length-1:room)}
   catch{} // Fall back only if the first copy fit in full.
  }
  return literal
 }catch{} // Optional copy. Both originals still take precedence.
}
export async function warningLists(copy){
 if(Array.isArray(copy))return copy
 if(!(copy instanceof Uint8Array)||copy.length>120000)return
 try{
  const raw=await transform(copy,new DecompressionStream('gzip'),warningLimit)
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))
  if(Array.isArray(value)&&['paired-codes-v1','grouped-codes-v1','mixed-codes-v1','split-codes-v1','distinct-codes-v1'].includes(value[0])){
   const pair=value.length===2&&pairedPaths(value[1])
   if(pair&&pair.format===value[0]&&encoded([pair.paths,value[1]]).length<=warningLimit)return [pair.paths,value[1]]
   return
  }
  if(!Array.isArray(value)||value[0]!=='prefix-v1')return value
  const [,paths,n,tail]=value
  if(value.length!==4||!Array.isArray(paths)||!Number.isSafeInteger(n)||n<2||
     n>paths.length||!Array.isArray(tail))return
  const lists=[paths,paths.slice(0,n).concat(tail)]
  if(encoded(lists).length<=warningLimit)return [paths,structuredClone(lists[1])]
 }catch{} // A damaged or unsupported copy is never a source of warnings.
}

export function validPackedHistory(data){
 const {removedGzip,removedCount,omitted}=data
 return removedGzip instanceof Uint8Array&&removedGzip.length>0&&removedGzip.length<=115000&&
  Number.isSafeInteger(removedCount)&&removedCount>=1&&removedCount<=3000&&
  Number.isSafeInteger(omitted)&&omitted>=removedCount&&
  (!Object.hasOwn(data,'removedThrough')||typeof data.removedThrough==='string'&&
   validDay(data.removedThrough)&&typeof data.checked==='string'&&data.removedThrough<=data.checked.slice(0,10))
}
export class ArchiveUnavailable extends Error{}
export async function unpackSecondary(data,protect=false,cut){
 // A count without its payload is a broken archive, even if a later
 // writer reset omitted. Only a record with neither field is plain.
 if(!data||!['removedGzip','removedCount','removedThrough'].some(k=>Object.hasOwn(data,k)))return data
 const {removedGzip,removedCount,removedThrough,...base}=data
 try{
  if(!validPackedHistory(data))throw Error()
  // Only a verified pair can vouch for the newest packed removal.
  // A 304 moves checked, never the removal day. Keep the boundary
  // day and any genuine omissions outside this compressed prefix.
  if(protect&&removedThrough&&removedThrough<cut)
   return {...base,omitted:base.omitted-removedCount}
  let bytes
  try{bytes=await transform(removedGzip,new DecompressionStream('gzip'),ceiling)}
  catch(error){
   // Only a previously witnessed pair can hold a full replacement.
   // An unverified or oversized archive is a gap, never a retry gate.
   if(protect&&!(error instanceof ArchiveCapacity))throw new ArchiveUnavailable()
   throw error
  }
  const old=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  if(!Array.isArray(old)||old.length!==removedCount||!old.every(archived))throw Error()
  if(removedThrough&&(!old.some(r=>r[6]===removedThrough)||old.some(r=>r[6]>removedThrough)))throw Error()
  return {...base,rows:base.rows.concat(old),omitted:base.omitted-removedCount}
 }catch(error){
  if(error instanceof ArchiveUnavailable)throw error
  // Never label a damaged archive as a complete directory capture.
  return {...base,failed:true,historyGap:true}
 }
}
// A conditional hit can cross midnight without rebuilding the register.
// Apply retention only to the decoded view. A failed read or missing codec
// must never destroy a packed archive that could still be recovered.
export async function secondaryView(data){
 // Keep suspect bytes at rest for recovery, never present them as
 // observed listings while waiting for the next full response.
 if(data?.unpaired)return {checked:data.checked,rows:[],omitted:0,failed:true,historyGap:true}
 const view=await unpackSecondary(data)
 if(!Array.isArray(view?.rows)||!Number.isFinite(Date.parse(view.checked)))return view
 const cut=new Date(Date.parse(view.checked)-30*86400000).toISOString().slice(0,10)
 const copy={...view,rows:view.rows.filter(r=>!r[6]||r[6]>=cut)}
 if(typeof copy.historyGap==='string'&&/^20\d\d-\d\d-\d\d$/.test(copy.historyGap)&&copy.historyGap<cut)
  delete copy.historyGap
 return copy
}

export async function registerSecondary(rows,prior,at,protect=false){
 const cut=new Date(Date.parse(at)-30*86400000).toISOString().slice(0,10)
 const previous=await unpackSecondary(prior,protect,cut)
 const list=collect(rows,previous,at)
 // Disclose a prior gap throughout the retention period, even if every
 // row still present fits after compression. Never reconstruct lost IDs.
 const gap=previous?.historyGap===true?at.slice(0,10):previous?.omitted?
  previous.checked.slice(0,10):previous?.historyGap
 const flag=gap&&gap>=cut?{historyGap:gap}:{}
 // Listed records always precede history. Within a removal day keep
 // source order even at the limit: never leapfrog a long title with a
 // shorter one. Apply the same priority if compression is unavailable.
 const current=list.filter(r=>!r[6]),old=list.filter(r=>r[6])
 old.sort((a,b)=>b[6].localeCompare(a[6]))
 const fallback={...bounded(current.concat(old),at,115000,true),...flag}
 if(!fallback.omitted)return fallback
 const budget=114000-encoded(current).length
 if(budget<1000||!old.length)return fallback
 // Bound both compressed storage and expanded output. Prefer recent
 // removals when the history cannot fit. A partial archive stays partial.
 const archive=bounded(old,at,ceiling-2,true).rows.slice(0,3000)
 if(!archive.length||!archive.every(archived))return fallback
 // A high-entropy suffix can exceed the stored limit long before
 // reaching the expanded ceiling. Search only prefixes that improve
 // on plain storage. Cap CPU at one full attempt and three bisections.
 let low=fallback.rows.length-current.length,high=archive.length
 let best=fallback
 for(let attempt=0;attempt<4&&low<high;attempt++){
  const n=attempt===0?high:Math.ceil((low+high)/2)
  try{
   const removedGzip=await transform(encoded(archive.slice(0,n)),new CompressionStream('gzip'),budget)
   best={checked:at,rows:current,omitted:old.length,removedGzip,removedCount:n,removedThrough:archive[0][6],...flag}
   low=n
  }catch(error){
   if(!(error instanceof ArchiveCapacity)){
    // A prior successful prefix is only a lower bound. An outage
    // during a later attempt cannot prove the next rows won't fit.
    if(protect)throw new ArchiveUnavailable()
    break
   }
   high=n-1
  }
 }
 // A well-compressed history can fill the decoder before filling
 // storage. Keep a bounded prefix in front of the gzip stream, after
 // all listed rows. Old readers already concatenate in this order and
 // the existing pair witness covers both parts. Never displace a row
 // that fit the original representation, even on codec failure.
 if(best.removedCount===archive.length&&archive.length<old.length&&archive.length<3000){
  const spare=Math.min(24000,budget-best.removedGzip.length-1024)
  if(spare>0){
   const head=bounded(archive,at,spare,true).rows
   const tail=bounded(old.slice(head.length),at,ceiling-2,true).rows.slice(0,3000-head.length)
   if(head.length&&tail.length&&head.length+tail.length>archive.length&&tail.every(archived)){
    const rows=current.concat(head)
    try{
     const removedGzip=await transform(encoded(tail),new CompressionStream('gzip'),114000-encoded(rows).length)
     return {checked:at,rows,omitted:old.length-head.length,removedGzip,
      removedCount:tail.length,removedThrough:tail[0][6],...flag}
    }catch(error){
     if(protect&&!(error instanceof ArchiveCapacity))throw new ArchiveUnavailable()
    }
   }
  }
 }
 return best
}
