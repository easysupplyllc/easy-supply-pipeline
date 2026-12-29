// Offline release check. Run on each revision with the same unmodified
// /api/directory and /api/index captures and the same ISO UTC instant.
// Compare the digests only for identical inputs. A match says nothing
// about source freshness, decision authorization or packet availability.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {slots} from '../src/network.js'
import {feeds} from '../src/markets.js'
import {directoryProject} from '../src/directory.js'
import {snapshot,index} from '../src/pipeline.js'
import {prepare} from '../public/trades.js'

const wire=x=>JSON.parse(JSON.stringify(x))
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
function check(ok,why){
 if(!ok)throw Error(why)
}
export function replayDirectory(data,release,at){
 const now=new Date(at)
 check(Number.isFinite(+now)&&now.toISOString()===at,'UTC capture instant required')
 check(equal(wire(index),release)&&data?.version===snapshot.version,'Release mismatch')
 check(data.decisions===true&&Array.isArray(data.tracker),'Decision snapshot unavailable')
 const planned=new Map(slots.map(({key},order)=>[key,order]))
 feeds.forEach((f,i)=>{
  if(f.hourly||f.key==='ny'||f.key==='sc')planned.set(f.key,slots.length+i)
 })
 const routes=new Set(),groups=new Set()
 let rows=0,seeds=0,stale=0
 check(Array.isArray(data.blocks)&&data.blocks.length===planned.size,'Incomplete directory')
 for(const b of data.blocks){
  check(planned.has(b.key)&&planned.get(b.key)===b.order&&planned.delete(b.key),'Wrong or repeated block')
  check(Array.isArray(b.rows)&&typeof b.initial==='boolean'&&typeof b.stale==='boolean','Invalid block')
  groups.add(b.platform==='GovernmentContracts.us'?'gc':b.key==='nywide'?'ny':
   /^sc\d+$/.test(b.key)?'sc':/^tx\d+$/.test(b.key)?'tx':b.key)
  seeds+=Number(b.initial)
  stale+=Number(b.stale)
  rows+=b.rows.length
  for(const row of b.rows){
   check(Array.isArray(row)&&row.length>=9&&row.length<=10,'Invalid directory row')
   if(b.state==='TX'&&/^tx(?:[1-9]\d*)?$/.test(b.key)&&!row[6])routes.add(row[4])
  }
 }
 check(groups.size===data.sources,'Source count mismatch')
 const projects=new Map(snapshot.records.map(p=>[p.id,p]))
 for(const r of data.tracker){
  const p=projects.get(r.id)
  check(p&&projects.delete(r.id),'Unknown or repeated project')
  if(Object.hasOwn(r,'choice')||Object.hasOwn(r,'at'))
   check(['pass','produce','draft','reset'].includes(r.choice)&&typeof r.at==='string'&&
    Number.isFinite(Date.parse(r.at))&&Date.parse(r.at)<=+now,'Invalid decision metadata')
  check(equal(wire(directoryProject(p,r,routes)),r),'Project projection mismatch')
 }
 check(!projects.size,'Missing project')
 const cards=prepare(data,now)
 check(equal(cards,prepare({...data,blocks:data.blocks.toReversed()},now)),'Shard order changed cards')
 const visible=new Map(data.tracker.map(r=>[r.id,r]))
 for(const row of cards)if(row.project){
  const record=visible.get(row.project)
  check(record&&visible.delete(row.project),'Unknown or repeated project card')
  const status=record.choice==='pass'?'Passed':['No bid','Screened out'].includes(record.stage)?record.stage:'Tracked'
  check(row.status===status,'Decision display mismatch')
 }
 check(!visible.size,'Missing project card')
 return {at,version:data.version,blocks:data.blocks.length,sources:data.sources,rows,seeds,stale,
  cards:cards.length,projects:data.tracker.length,reverseOrder:true,
  inputDigest:digest([data,release,at]),cardDigest:digest(cards)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [file,release,at]=process.argv.slice(2)
  const read=p=>JSON.parse(readFileSync(p,'utf8'))
  console.log(JSON.stringify(replayDirectory(read(file),read(release),at)))
 }catch{
  console.error('Directory verification failed. Check captures, revision and UTC instant.')
  process.exitCode=1
 }
}
