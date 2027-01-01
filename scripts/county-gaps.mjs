// Offline only. node scripts/county-gaps.mjs captured-directory.json AS_OF_UTC
// Use exact issuing agency fields from known SCBO pages, never a title,
// search term, mailing address, school district or linked vendor. These
// leads confer no monitoring, opportunity, packet or issuer approval.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import counties from '../src/counties.json' with {type:'json'}
import {countyFeeds} from '../src/jurisdictions.js'
import {slots,dueAt} from '../src/network.js'
import {scTime} from '../public/notice-key.js'
import {eastern,classify} from '../src/markets.js'

const offices=new Map(counties.SC.map(([code,name])=>[name,code]))
const allowed=new Set(['sc',...slots.filter(b=>b.format==='scmore').map(b=>b.key)])
const date=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s)
const time=s=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s
export function countyGaps(directory,asOf){
 if(!time(asOf)||!Array.isArray(directory?.blocks))throw Error('Expected dated directory')
 const seen=new Set(),ads=new Map(),officesByCode=new Map()
 const today=eastern(asOf).slice(0,10)
 const excluded=[],conflicts=[]
 for(const block of directory.blocks){
  if(!allowed.has(block.key))continue
  if(seen.has(block.key))throw Error('Duplicate SCBO block')
  seen.add(block.key)
  const age=Date.parse(asOf)-Date.parse(block.checked)
  if(block.state!=='SC'||block.initial!==false||block.stale!==false||block.omitted!==0||Object.hasOwn(block,'historyGap')||
     !time(block.checked)||age<0||age>(block.key==='sc'?3:11)*3600000||
     !Array.isArray(block.rows)||block.rows.length>3000){
   excluded.push(block.key)
   continue
  }
  for(const row of block.rows){
   if(!Array.isArray(row)||typeof row[4]!=='string')continue
   const [id,title,agency,due,url,,gone,posted,close,state]=row
   const ad=url.match(/^https:\/\/scbo\.sc\.gov\/printad\?a=([1-9]\d{0,11})$/)?.[1]
   if(!ad)continue
   // Record incompatible joins even if one version is already closed
   // or carries a non-county agency. Do not pick a preferred deadline.
   const signature=JSON.stringify([id,title,agency,due,row[5],gone,posted,close,state||'SC'])
   if(ads.has(ad)){
    if(ads.get(ad)?.signature!==signature)ads.set(ad,null)
    continue
   }
   ads.set(ad,{signature,id,title,agency,due,url,posted,state,close,gone})
  }
 }
 for(const [ad,r] of ads){
  if(!r){conflicts.push(ad);continue}
  const fips=offices.get(r.agency)
  if(r.gone!==''||!fips||countyFeeds.has(fips)||r.state&&r.state!=='SC'||!date(r.due)||r.due<=today||
     !date(r.posted)||r.posted>today||typeof r.title!=='string'||r.title.length>170||
     typeof r.id!=='string'||!r.id.trim()||!r.title.trim()||
     /\b(?:cancelled|canceled|withdrawn|award notice|closed|postponed|intent to award)\b/i.test(r.title))continue
  if(!officesByCode.has(fips))officesByCode.set(fips,{fips,agency:r.agency,notices:[],fit:0})
  const office=officesByCode.get(fips)
  const fit=classify(r.title).length>0
  if(fit)office.fit++
  office.notices.push({url:r.url,due:r.due,fit})
 }
 const candidates=[...officesByCode.values()]
 for(const o of candidates)o.notices.sort((a,b)=>Number(b.fit)-Number(a.fit)||a.due.localeCompare(b.due)||a.url.localeCompare(b.url))
 candidates.sort((a,b)=>b.fit-a.fit||b.notices.length-a.notices.length||a.fips.localeCompare(b.fips))
 return {asOf,reviewRequired:true,excluded,absent:[...allowed].filter(k=>!seen.has(k)),conflicts:conflicts.sort(),candidates}
}

// --window DIRECTORY AT [PRIOR_WINDOW]. SCBO's supply page is hourly,
// its other categories rotate. A repeated directory is not another check.
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const hour=3600000,tick=at=>Math.floor((Date.parse(at)-47*60000)/hour)
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
function check(ok){if(!ok)throw Error('Expected complete scheduled SCBO samples')}
function pages({asOf,sources,sha256}){
 check(time(asOf)&&Array.isArray(sources)&&sources.length===allowed.size&&sha256===hash([asOf,sources]))
 const result=new Map()
 for(const [key,checked,body,rows] of sources){
  check(allowed.has(key)&&!result.has(key)&&time(checked)&&checked<=asOf&&digest(body)&&
   Array.isArray(rows)&&rows.length<=3000)
  const board=slots.find(b=>b.key===key)
  let due=tick(asOf)
  if(key!=='sc'){
   check(board&&checked>board.checked)
   while(!dueAt(board,due))due--
  }
  check(tick(checked)===due&&Date.parse(checked)-due*hour<52*60000)
  const ads=new Map()
  for(const [ad,fips,fit,sum] of rows){
   check(typeof ad==='string'&&/^[1-9]\d{0,11}$/.test(ad)&&!ads.has(ad)&&
    typeof fips==='string'&&/^45\d{3}$/.test(fips)&&typeof fit==='boolean'&&digest(sum))
   ads.set(ad,{fips,fit,sum})
  }
  result.set(key,{checked,body,ads})
 }
 return result
}
// A category move is not a new county and leaving the candidate list
// never proves withdrawal. Count each exact ad once, even across a
// simultaneous refresh of the supply page and several categories.
function locations(pages){
 const ads=new Map()
 for(const [key,page] of pages)for(const [ad,row] of page.ads){
  if(!ads.has(ad))ads.set(ad,{...row,keys:[]})
  const item=ads.get(ad)
  check(item.sum===row.sum&&item.fips===row.fips&&item.fit===row.fit)
  item.keys.push(key)
 }
 for(const item of ads.values())item.keys.sort()
 return ads
}
function movement(before,after,due){
 const a=locations(before),b=locations(after),changes=[]
 for(const ad of [...new Set([...a.keys(),...b.keys()])].sort()){
  const from=a.get(ad),to=b.get(ad)
  const overlap=from&&to&&from.keys.some(k=>to.keys.includes(k))
  const reason=!from?'entered':!to?(due.has(ad)?'due day':'left'):from.fips!==to.fips?'buyer':
   from.sum!==to.sum?'edited':!overlap?'moved':
   from.keys.join()!==to.keys.join()?'membership':null
  if(reason)changes.push({ad,reason,from:from?.fips??null,to:to?.fips??null,
   before:from?.keys??[],after:to?.keys??[]})
 }
 return changes
}
export function countyWindow(directory,asOf,prior){
 const {excluded,absent,conflicts,candidates}=countyGaps(directory,asOf)
 check(!excluded.length&&!absent.length&&!conflicts.length)
 const leads=new Map(candidates.flatMap(c=>c.notices.map(n=>[n.url,[c.fips,n.fit]])))
 const sources=[],dueDayAds=new Map()
 const before=prior===undefined?null:pages(prior)
 const today=eastern(asOf).slice(0,10)
 // The Eastern day can change within one dispatch interval. Only an
 // unchanged, still-listed ad can explain an exit by this date filter.
 // Never infer the issuer's closing time or count another observation.
 const rollover=before&&tick(asOf)-tick(prior.asOf)<=1&&eastern(prior.asOf).slice(0,10)<today?
  locations(before):null
 for(const key of allowed){
  const b=directory.blocks.find(b=>b.key===key),rows=[],seen=new Set()
  check(b.name==='South Carolina')
  for(const row of b.rows){
   check(Array.isArray(row)&&row.length===9)
   const [id,title,agency,due,url,flag,gone,posted,clock]=row
   const ad=typeof url==='string'&&/^https:\/\/scbo\.sc\.gov\/printad\?a=([1-9]\d{0,11})$/.exec(url)?.[1]
   check(ad&&!seen.has(ad)&&[id,title,agency].every(v=>typeof v==='string'&&v.trim())&&
    [0,1].includes(flag)&&(clock===''||scTime(clock))&&date(due)&&date(posted)&&posted<=due&&posted<=eastern(b.checked).slice(0,10)&&
    (gone===''||date(gone)&&posted<=gone&&gone<=b.checked.slice(0,10)))
   seen.add(ad)
   if(leads.has(url))rows.push([ad,...leads.get(url),hash(row)])
   if(rollover&&gone===''&&due===today&&rollover.get(ad)?.sum===hash(row)){
    if(!dueDayAds.has(ad))dueDayAds.set(ad,{ad,fips:rollover.get(ad).fips,keys:[]})
    dueDayAds.get(ad).keys.push(key)
   }
  }
  sources.push([key,b.checked,hash(b.rows),rows])
 }
 const window={asOf,sources,sha256:hash([asOf,sources])},now=pages(window)
 const paired=new Map(),refreshed=[]
 let candidateChanges=null
 if(before){
  check(prior.asOf<=asOf)
  const adjacent=tick(asOf)===tick(prior.asOf)+1
  if(adjacent)candidateChanges=movement(before,now,dueDayAds)
  for(const [key,b] of now){
   const a=before.get(key)
   if(tick(a.checked)===tick(b.checked)){
    check(a.checked===b.checked&&a.body===b.body)
    continue
   }
   if(!adjacent)continue
   refreshed.push(key)
   for(const [ad,{fips,fit,sum}] of b.ads){
    const prev=a.ads.get(ad)
    if(prev?.sum===sum&&prev.fips===fips&&prev.fit===fit)paired.set(ad,{fips,ad,fit})
   }
  }
 }
 for(const row of dueDayAds.values())row.keys.sort()
 return {reviewRequired:true,issuerVerified:false,window,candidateChanges,refreshed:refreshed.sort(),
  dueDay:[...dueDayAds.values()].sort((a,b)=>a.ad.localeCompare(b.ad)),
  paired:[...paired.values()].sort((a,b)=>a.ad.localeCompare(b.ad))}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2),rolling=args[0]==='--window'
 if(rolling)args.shift()
 check(args.length===2||rolling&&args.length===3)
 const read=path=>JSON.parse(readFileSync(path,'utf8'))
 console.log(JSON.stringify(rolling?countyWindow(read(args[0]),args[1],args[2]?read(args[2]):undefined):
  countyGaps(read(args[0]),args[1])))
}
