// Offline only. Input: fresh /api/directory capture and reviewed onboard.mjs
// inputs. Plan alternating visits without touching deployed intervals or holds.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {slots} from '../src/network.js'
import {countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from './rotation.mjs'
import {onboard} from './onboard.mjs'

export function countyBatch(directory,at,inputs=[],pool=slots){
 const now=Date.parse(at)
 if(!Number.isFinite(now)||!Array.isArray(directory?.blocks))throw Error('Dated capture required')
 const observations=new Map()
 for(const b of directory.blocks){
  if(observations.has(b.key))throw Error('Duplicate observation')
  observations.set(b.key,b)
 }
 const idle=pool.filter(b=>{
  if(b.format!=='civic'||b.every||b.read!==0||!countyCode(b))return false
  const o=observations.get(b.key)
  const age=now-Date.parse(o?.checked)
  return age>=0&&age<11*3600000&&o.state===b.state&&o.name===b.name&&o.initial===false&&o.stale===false&&
   !o.historyGap&&o.omitted===0&&Array.isArray(o.rows)&&!o.rows.length
 })
 if(inputs.length>idle.length)throw Error('Insufficient idle boards')
 const hosts=new Set(pool.map(b=>new URL(b.url).hostname.replace(/^www\./,'')))
 const pairs=[],boards=[],seed={}
 for(const input of inputs){
  const host=new URL(input.url).hostname.replace(/^www\./,'')
  if(hosts.has(host))throw Error('Duplicate portal')
  hosts.add(host)
  const next=onboard([input],[])
  const b=next.boards[0],old=idle[boards.length]
  if(seed[b.key]||pool.some(x=>x.key===b.key))throw Error('Duplicate county')
  if(!b.read||!next.seed[b.key].rows.some(r=>r[3]>at.slice(0,10)))throw Error('Check open listing')
  Object.assign(b,{shard:old.shard,slot:old.slot%8+8,every:16})
  boards.push(b)
  pairs.push({key:old.key,slot:old.slot%8,every:16,partner:b.key})
  Object.assign(seed,next.seed)
 }
 const changes=new Map(pairs.map(p=>[p.key,p]))
 const result=pool.map(b=>changes.has(b.key)?{...b,...changes.get(b.key)}:b)
 verifyRotation([...result,...boards])
 return {available:idle.length,remaining:idle.length-boards.length,pairs,boards,seed}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,at,list]=process.argv.slice(2)
 const inputs=list?JSON.parse(readFileSync(list)).map(r=>({...r,bytes:readFileSync(r.path)})):[]
 console.log(JSON.stringify(countyBatch(JSON.parse(readFileSync(file)),at,inputs),null,2))
}
