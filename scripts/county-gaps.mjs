// Offline only. node scripts/county-gaps.mjs captured-directory.json AS_OF_UTC
// Use exact issuing agency fields from known SCBO pages, never a title,
// search term, mailing address, school district or linked vendor. These
// leads confer no monitoring, opportunity, packet or issuer approval.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import counties from '../src/counties.json' with {type:'json'}
import {countyFeeds} from '../src/jurisdictions.js'
import {slots} from '../src/network.js'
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
  if(block.state!=='SC'||block.initial!==false||block.stale!==false||block.omitted!==0||
     !time(block.checked)||age<0||age>(block.key==='sc'?3:11)*3600000||
     !Array.isArray(block.rows)||block.rows.length>3000){
   excluded.push(block.key)
   continue
  }
  for(const row of block.rows){
   if(!Array.isArray(row)||row[6]!==''||typeof row[4]!=='string')continue
   const [id,title,agency,due,url,,,posted,close,state]=row
   const ad=url.match(/^https:\/\/scbo\.sc\.gov\/printad\?a=([1-9]\d{0,11})$/)?.[1]
   if(!ad)continue
   // Record incompatible joins even if one version is already closed
   // or carries a non-county agency. Do not pick a preferred deadline.
   const signature=JSON.stringify([id,title,agency,due,posted,close,state||'SC'])
   if(ads.has(ad)){
    if(ads.get(ad)?.signature!==signature)ads.set(ad,null)
    continue
   }
   ads.set(ad,{signature,id,title,agency,due,url,posted,state,close})
  }
 }
 for(const [ad,r] of ads){
  if(!r){conflicts.push(ad);continue}
  const fips=offices.get(r.agency)
  if(!fips||countyFeeds.has(fips)||r.state&&r.state!=='SC'||!date(r.due)||r.due<=today||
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
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(countyGaps(JSON.parse(readFileSync(process.argv[2],'utf8')),process.argv[3])))
