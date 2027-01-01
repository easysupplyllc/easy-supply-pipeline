// Offline, private evidence only. Pair the official page's own successful
// check with its directory rows, including non-fit notices. A newer sibling
// on a paginated site is not a second check of an unchanged page.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {slots} from '../src/network.js'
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
 if(prior===undefined)return new Map()
 check(stamp(prior.at)&&prior.at<at&&Array.isArray(prior.pages)&&prior.pages.length<=2000&&
  prior.digest===digest([prior.at,prior.pages]))
 for(const p of prior.pages)check(stamp(p.checked)&&p.checked<=prior.at&&/^[A-Z]{2}$/.test(p.state)&&
  /^[a-f0-9]{64}$/.test(p.source)&&/^[a-f0-9]{64}$/.test(p.rows))
 return unique(prior.pages)
}
// Call after replay-coverage on the same revision. Keep jurisdiction totals
// distinct from sources with actual visible rows. No credit for a forecast,
// a seed, a wholly elapsed register or a portal with no active evidence.
export function portalWindow(report,directory,coverage,markets,at,prior){
 const reach=stateDiscovery(report,directory,at)
 const blocks=unique(directory.blocks),boards=unique(coverage),core=unique(markets.sources)
 const before=previous(prior,at),pages=[],fresh=[],unchanged=[],newPages=[],changed=[]
 const confirmed=[],noLiveRows=[],facilitiesOnly=[],byState={}
 for(const [state,portal] of registry){
  const status=report.states.find(x=>x.state===state).portal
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
   for(const {board:b} of members){
    const {key}=b,block=blocks.get(key),ob=observations.get(key),h=ob?.health
    check(h&&h.host===new URL(b.url).hostname&&h.condition==='current'&&h.stale===false&&
     h.lastSuccess===block.checked&&h.lastAttempt===block.checked&&h.manualHold===false&&h.retryAt===null&&h.failures===0)
    const rows=block.rows.filter(row=>!row[6])
    check(rows.length>0&&ob.read===rows.length)
    // Hash literal register evidence before applying date filters. A local
    // midnight rollover alone must never look like an issuer edit.
    const item={key,state,source:digest([state,b.url,b.format]),checked:block.checked,
     rows:digest(rows.map(r=>JSON.stringify(r)).sort())}
    const prev=before.get(key)
    if(!prev||prev.source!==item.source)newPages.push(key)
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
 const heldOrRemoved=[...before.keys()].filter(k=>!pages.some(p=>p.key===k)).sort()
 const window={at,pages,digest:digest([at,pages])}
 return {reported:report.totals.currentStatePortals,confirmed,noLiveRows,facilitiesOnly,byState,
  fresh,unchanged,newPages,changed,heldOrRemoved,window}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [jur,directory,coverage,markets,at,prior]=process.argv.slice(2)
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 console.log(JSON.stringify(portalWindow(read(jur),read(directory),read(coverage),read(markets),at,prior?read(prior):undefined)))
}
