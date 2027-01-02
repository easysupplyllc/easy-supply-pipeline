// Offline, private evidence only. Pair the official page's own successful
// check with its directory rows, including non-fit notices. A newer sibling
// on a paginated site is not a second check of an unchanged page.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {texasFrame} from './texas-audit.mjs'
import {paReceipt} from '../public/trades.js'
import {indianaClock} from '../public/indiana.js'
import {listingDay} from '../src/backlog.js'
import {slots} from '../src/network.js'
import marketSeed from '../src/market-start.json' with {type:'json'}
import {feeds} from '../src/markets.js'
import {sourceIndex} from '../src/state-sources.js'
import {stateDiscovery} from './state-reach.mjs'

const registry=sourceIndex(slots,feeds)
// These official registers only advertise facilities, design or public
// works. Flag this gap separately, without promoting any other sample to
// comprehensive goods coverage. A healthy sibling can have no live rows.
const facilities=new Set(['albuilds','iddpw','ilcdb','madsb','mofmdc','msdfa'])
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const stamp=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
const check=ok=>{if(!ok)throw Error('Verify statewide portal observations')}
function unique(rows){
 const map=new Map()
 for(const row of rows){
  check(typeof row.key==='string'&&row.key&&!map.has(row.key))
  map.set(row.key,row)
 }
 return map
}
function previous(prior,at){
 if(prior===undefined)return {before:new Map(),lost:new Map()}
 check(stamp(prior.at)&&prior.at<at&&Array.isArray(prior.pages)&&prior.pages.length<=2000&&
  (prior.held===undefined||Array.isArray(prior.held)&&prior.held.length<=100)&&
  prior.digest===digest(prior.held===undefined?[prior.at,prior.pages]:[prior.at,prior.pages,prior.held]))
 const held=prior.held??[]
 for(const p of [...prior.pages,...held])check(stamp(p.checked)&&p.checked<=prior.at&&/^[A-Z]{2}$/.test(p.state)&&
  /^[a-f0-9]{64}$/.test(p.source)&&/^[a-f0-9]{64}$/.test(p.rows))
 const before=unique(prior.pages),lost=unique(held)
 for(const key of lost.keys())check(!before.has(key))
 return {before,lost}
}
// Use exactly the same pre-filter fingerprint on both sides of an
// outage. This is evidence about the retained register, never a live
// check, a reason to bypass a hold or evidence of uninterrupted service.
function fingerprint(state,b,block,rows){
 return {key:b.key,state,source:digest([state,b.url,b.format]),checked:block.checked,
  rows:digest(rows.map(r=>JSON.stringify(r)).sort())}
}
// A failed first visit clears the initial flag and can leave a
// seed timestamp in lastSuccess. Keep that distinct from a lost
// scheduled observation. These are retained rows for triage only,
// never current notices or permission to retry a held origin.
function gapEvidence(state,key,portal,blocks,boards,core,at){
 const entry=portal.pages.get(key),b=entry?.board,hourly=feeds.includes(b)
 const s=(hourly?core:boards).get(key),x=blocks.get(key),h=s?.health
 const seed=hourly?marketSeed[key].checked:b?.checked
 const result={state,key,evidence:'unknown'}
 if(!b||entry.kind!=='portal'||!h||(!hourly&&s.pages!==1)||(hourly?s.href:s.url)!==(b.site||b.url)||
    h.host!==new URL(b.url).hostname||!x||x.state!==state||x.name!==b.name||
    !stamp(x.checked)||x.checked>at||s.checked!==x.checked||h.lastSuccess!==x.checked)return result
 if(stamp(h.nextCheck)&&h.nextCheck>at&&h.manualHold===false)result.nextCheck=h.nextCheck
 if(stamp(h.lastAttempt)&&h.lastAttempt<=at&&h.lastAttempt>=x.checked&&
    ['restricted','challenge','rate_limit','http','layout','capacity','transient','deferred','moved'].includes(h.condition)){
  result.condition=h.condition
  result.attempted=h.lastAttempt
 }
 if(x.checked===seed)return {...result,evidence:'seed'}
 if(!stamp(seed)||x.checked<seed||x.initial!==false||x.stale!==true||x.omitted!==0||
    Object.hasOwn(x,'historyGap')||!Array.isArray(x.rows)||!stamp(h.lastAttempt)||
    h.lastAttempt<x.checked||h.lastAttempt>at||s.status!=='failed'||(hourly?s.attempted!==h.lastAttempt:s.refreshed!==0))return result
 const today=listingDay(at,key),seen=new Set()
 let futureRows=0,futureFit=0
 for(const row of x.rows){
  if(!Array.isArray(row)||row.length<9||row.length>10||typeof row[6]!=='string')return result
  const [id,,buyer,due,url,fit,gone]=row
  if(gone)continue
  const route=JSON.stringify([id,buyer,url])
  if(![id,buyer,url].every(v=>typeof v==='string'&&v.trim())||!url.startsWith('https://')||
     ![0,1].includes(fit)||seen.has(route)||typeof due!=='string'||due&&!stamp(due+'T00:00:00.000Z'))return result
  seen.add(route)
  if(due>today){futureRows++;futureFit+=fit}
 }
 if(!seen.size||seen.size!==s.read)return result
 return {...result,evidence:'retained',checked:x.checked,futureRows,futureFit}
}
// Shared tenant URLs cannot distinguish one solicitation from another.
// Cross-check independently emitted board counts against the literal rows.
// Keep pre-upgrade downloads separate until their own scheduled full read.
function eventEvidence(board,block,ob,rows){
 const proof=ob.portalCapture
 if(proof?.uniqueEvents==null){
  check(proof?.repeatedEvents===undefined)
  return {key:board.key,status:'pending'}
 }
 const {uniqueEvents,repeatedEvents,retrieval,validatorBound}=proof
 const pa=board.format==='pa',bidBuy=board.format==='bso',vt=board.format==='vt',ne=board.format==='ne'
 const utah=board.key==='bfutah',az=board.format==='az',idoa=board.format==='in',routes=new Set()
 check(block.name===board.name&&(utah?block.platform==='Bonfire'&&repeatedEvents===0:az||idoa||pa||bidBuy||vt||ne||block.platform==='JAGGAER')&&
  typeof validatorBound==='boolean'&&(retrieval==='downloaded'||retrieval==='revalidated'&&validatorBound)&&
  Number.isSafeInteger(uniqueEvents)&&uniqueEvents>=rows.length&&
  Number.isSafeInteger(repeatedEvents)&&repeatedEvents>=0&&uniqueEvents+repeatedEvents<=(utah?1000:idoa||ne?500:vt?50:100))
 const ids=new Set()
 let matches=0
 for(const [id,title,buyer,due,url,fit,,posted,clock,state] of rows){
  const key=utah?url:id.trim().toUpperCase()
  if(utah){
   check(state==='UT'&&!posted&&id.trim()&&/^https:\/\/utah\.bonfirehub\.com\/opportunities\/[1-9]\d*$/.test(url)&&
    /^(?:[1-9]|1[012]):[0-5]\d [AP]M$/.test(clock))
  }else if(vt){
   check(!state&&buyer.trim()&&posted&&/^VT-[1-9]\d*$/.test(id)&&
    url===new URL('BidPreview.aspx?BidID='+id.slice(3),board.url).href&&
    /^(?:0?[1-9]|1[012]):[0-5]\d(?::[0-5]\d)? [AP]M$/.test(clock))
  }else if(ne){
   const u=new URL(url),opening=/^Bid opening (20\d\d-\d\d-\d\d) · ./.exec(title)?.[1]
   check(!state&&buyer.trim()&&posted&&!due&&!clock&&
    (opening?stamp(opening+'T00:00:00.000Z')&&opening>=posted:/^Continuous · ./.test(title))&&
    u.origin===new URL(board.url).origin&&!u.username&&!u.password&&!u.search&&!u.hash&&
    /^\/materiel\/purchasing\/.+/i.test(u.pathname)&&!/%(?:2e|2f|5c)/i.test(url)&&!routes.has(u.href))
   routes.add(u.href)
  }else if(pa||bidBuy){
   const u=new URL(url),q=u.searchParams,field=pa?'SID':'docId'
   const expected=new URL(pa?'Solicitations.aspx':'/bso/external/bidDetail.sda',board.url)
   check(!state&&buyer.trim()&&!routes.has(url)&&u.origin===expected.origin&&u.pathname===expected.pathname&&
    !u.username&&!u.password&&!u.hash&&q.get(field)===id&&q.getAll(field).length===1&&
    (pa?!clock||paReceipt(clock):!clock&&!posted))
   for(const [k,v] of q)if(k!==field)check(bidBuy&&q.getAll(k).length===1&&
    (k==='external'&&v==='true'||k==='parentUrl'&&v==='close'))
   routes.add(url)
  }else if(idoa){
   check(!state&&!posted&&buyer.trim()&&indianaClock({id,href:url,due,close:clock}))
  }else if(az){
   check(/^BPM\d+$/.test(id)&&!state&&!clock&&posted&&!routes.has(url)&&
    /^https:\/\/app\.az\.gov\/page\.aspx\/en\/bpm\/process_manage_extranet\/[1-9]\d*$/.test(url))
   routes.add(url)
  }else check(url===board.url&&state===board.state&&/^(?:0?[1-9]|1[012]):[0-5]\d [AP]M$/.test(clock))
  check(key&&!ids.has(key)&&(idoa||pa||bidBuy||ne||vt||buyer===board.name)&&
   (ne||stamp(due+'T00:00:00.000Z'))&&(!posted||stamp(posted+'T00:00:00.000Z')&&(ne||posted<=due))&&
   [0,1].includes(fit))
  ids.add(key)
  matches+=fit
 }
 check(matches===ob.matches)
 return {key:board.key,status:'checked',checked:block.checked,retrieval,uniqueEvents,repeatedEvents,
  filtered:uniqueEvents-rows.length,listed:rows.length,matches}
}
// Call after replay-coverage on the same revision. Keep jurisdiction totals
// distinct from sources with actual visible rows. No credit for a forecast,
// a seed, a wholly elapsed register or a portal with no active evidence.
export function portalWindow(report,directory,coverage,markets,at,prior){
 const reach=stateDiscovery(report,directory,at)
 const blocks=unique(directory.blocks),boards=unique(coverage),core=unique(markets.sources)
 const {before,lost}=previous(prior,at),held=[],recovered=[],pages=[],fresh=[],unchanged=[],newPages=[],changed=[]
 const filteredPages=[],eventGrids=[]
 const gaps={missing:[],checks:[]}
 const confirmed=[],noLiveRows=[],facilitiesOnly=[],byState={}
 for(const [state,portal] of registry){
  const status=report.states.find(x=>x.state===state).portal
  if(status.status==='gap')gaps.missing.push(state)
  for(const f of status.feeds||[])if(f.status!=='current'){
   const gap=gapEvidence(state,f.key,portal,blocks,boards,core,at)
   gaps.checks.push({...gap,partial:status.status==='current'})
   if(gap.evidence!=='retained')continue
   const block=blocks.get(f.key),b=portal.pages.get(f.key).board
   const item=fingerprint(state,b,block,block.rows.filter(row=>!row[6]))
   const prev=lost.get(f.key)??before.get(f.key)
   if(prev?.source===item.source)check(prev.state===state&&
    (item.checked>prev.checked||item.checked===prev.checked&&item.rows===prev.rows))
   held.push(item)
  }
  if(status.status!=='current')continue
  const keys=[]
  for(const f of status.feeds){
   if(f.status!=='current')continue
   const members=[...portal.pages.values()].filter(({kind,board:b})=>kind==='portal'&&
    (['tx','scmore'].includes(b.format)?b.format:b.key)===f.key)
   check(members.length)
   const isCore=feeds.includes(members[0].board)
   const group=(isCore?core:boards).get(f.key)
   check(group&&group.read===f.read&&group.checked===f.checked&&group.status==='updated')
   const board=members[0].board
   const site=f.key==='scmore'?'https://scbo.sc.gov/online-edition':
    f.key==='tx'?'https://www.txsmartbuy.gov/esbd':board.site||board.url
   check((isCore?group.href:group.url)===site&&group.originVerified!==false)
   if(!isCore)check(group.pages===members.length&&group.refreshed===members.length)
   const observations=unique(members.length===1?[group]:group.observations)
   check(observations.size===members.length)
   const count=[...observations.values()].reduce((n,o)=>n+o.read,0)
   check(count===(f.key==='tx'?f.sample?.eligible:group.read))
   // ESBD pages include closed and awarded listings. A page with no
   // Posted/Addendum Posted rows contributes no reach. Require a
   // complete independently replayed register and live siblings.
   const filtered=f.key==='tx'&&[...observations.values()].some(o=>o.read===0)
   if(filtered)texasFrame(coverage,directory)
   for(const {board:b} of members){
    const {key}=b,block=blocks.get(key),ob=observations.get(key),h=ob?.health
    if(isCore&&Object.hasOwn(block,'issuerChecked'))check(block.issuerChecked===block.checked)
    check(block.checked!==(isCore?marketSeed[key].checked:b.checked))
    const excluded=filtered&&ob?.read===0
    check(h&&h.host===new URL(b.url).hostname&&h.condition===(excluded?'empty':'current')&&h.stale===false&&
     h.lastSuccess===block.checked&&h.lastAttempt===block.checked&&h.manualHold===false&&h.retryAt===null&&h.failures===0)
    const rows=block.rows.filter(row=>!row[6])
    if(excluded){
     check(!rows.length&&ob.confirmed===true&&ob.navigation===true&&
      ob.registerSha256===digest(['esbd-register-v1',key,block.checked,[]]))
     const prev=before.get(key)
     if(prev)check(prev.checked<block.checked)
     filteredPages.push(key)
     continue
    }
    check(rows.length>0&&ob.read===rows.length)
    if(b.key==='bfutah'||['jaggaer','az','in','pa','bso','ne','vt'].includes(b.format))eventGrids.push(eventEvidence(b,block,ob,rows))
    // Hash literal register evidence before applying date filters. A local
    // midnight rollover alone must never look like an issuer edit.
    const item=fingerprint(state,b,block,rows)
    const prev=before.get(key),past=lost.get(key)
    if(past?.source===item.source){
     // A stale flag clearing without a newer observation cannot restore
     // a source. Require live rows on this feed, not a healthy sibling.
     check(past.state===state&&item.checked>prior.at)
     if(reach.states[state].liveFeeds.includes(f.key))
      recovered.push({state,key,lastSuccess:past.checked,checked:item.checked,changed:item.rows!==past.rows})
    }else if(!prev||prev.source!==item.source)newPages.push(key)
    else{
     check(prev.state===state&&prev.checked<=item.checked)
     if(prev.checked===item.checked){
      check(prev.rows===item.rows)
      unchanged.push(key)
     }else{
      fresh.push(key)
      if(prev.rows!==item.rows)changed.push(key)
     }
    }
    pages.push(item)
    keys.push(key)
   }
  }
  const result=reach.states[state]
  check(keys.length)
  const {liveFeeds}=result
  check(!!result.notices===!!liveFeeds.length)
  if(liveFeeds.length&&liveFeeds.every(key=>facilities.has(key)))facilitiesOnly.push(state)
  if(result.notices)confirmed.push(state)
  else noLiveRows.push(state)
  byState[state]={liveFeeds,pages:keys.length,newer:keys.filter(k=>fresh.includes(k)).length,
   oldest:result.oldest,notices:result.notices,buyerLabels:result.buyerLabels,fit:result.fit}
 }
 const heldOrRemoved=[...before.keys()].filter(k=>!filteredPages.includes(k)&&!pages.some(p=>p.key===k)).sort()
 const window={at,pages,held,digest:digest([at,pages,held])}
 return {reported:report.totals.currentStatePortals,confirmed,noLiveRows,facilitiesOnly,byState,gaps,
  fresh,unchanged,newPages,changed,heldOrRemoved,recovered,filteredPages,eventGrids,window}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [jur,directory,coverage,markets,at,prior]=process.argv.slice(2)
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 console.log(JSON.stringify(portalWindow(read(jur),read(directory),read(coverage),read(markets),at,prior?read(prior):undefined)))
}
