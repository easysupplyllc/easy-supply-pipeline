// Offline release check. Run on each revision with the same unmodified
// /api/directory and /api/index captures and the same ISO UTC instant.
// Compare the digests only for identical inputs. A match says nothing
// about source freshness, decision authorization or packet availability.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {watchWindow,validateObservation} from './watch-window.mjs'
import {targets,requiresReview,watchRecords} from '../src/market-watch.js'
import {easternCutoff} from '../public/cutoff.js'
import {slots} from '../src/network.js'
import {output} from '../src/output.js'
import {feeds,eastern} from '../src/markets.js'
import {directoryProject} from '../src/directory.js'
import {snapshot,index} from '../src/pipeline.js'
import seeds from '../src/issuer-start.json' with {type:'json'}
import updates from '../src/updates.json' with {type:'json'}
import {prepare} from '../public/trades.js'
import {supplyTerms} from '../public/supply-terms.js'
import {supplyLead} from '../public/directory.js'

const wire=x=>JSON.parse(JSON.stringify(x))
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
function check(ok,why){
 if(!ok)throw Error(why)
}
// Optional /api/work/all capture. The log exposes only the latest
// choice per project, so gaps are legal. This checks consistency of
// visible rows only. It never authenticates a vote or grants approval.
function decisionAudit(work,tracker,projects){
 const floor=updates.workSequence??2,latest=work?.decisionSequence
 check(work?.version===snapshot.version&&Number.isSafeInteger(latest)&&latest>=floor&&
  Array.isArray(work.issues)&&!work.issues.includes('decision log unavailable')&&
  Array.isArray(work.jobs)&&work.total===work.jobs.length&&Array.isArray(work.pendingChoices),
  'Missing or inconsistent full work capture')
 const display=new Map(tracker.map(r=>[r.id,r.choice]))
 const pending=new Map(),sequences=new Set()
 let highest=floor
 for(const row of work.pendingChoices){
  const {id,revision,sequence,choice}=row
  check(equal(Object.keys(row).sort(),['choice','id','revision','sequence'])&&
   Number.isSafeInteger(sequence)&&sequence>floor&&sequence<=latest&&!sequences.has(sequence)&&
   !pending.has(id)&&projects.has(id)&&typeof revision==='string'&&revision.length>0&&
   projects.get(id).revision===revision&&display.get(id)===choice&&
   ['pass','produce','draft','reset'].includes(choice),'Pending revision or choice mismatch')
  highest=Math.max(highest,sequence)
  pending.set(id,sequence)
  sequences.add(sequence)
 }
 check(highest===latest,'Missing latest decision')
 const checked=new Set()
 for(const job of work.jobs){
  if(!['prepare','check source','deadline'].includes(job.type)&&!Object.hasOwn(job,'sequence'))continue
  const {project:id,revision,sequence,type}=job
  const choice=display.get(id)
  check(projects.has(id)&&!checked.has(id)&&projects.get(id).revision===revision&&
   Number.isSafeInteger(sequence)&&sequence>=0&&sequence<=latest&&
   (pending.has(id)?pending.get(id)===sequence:sequence<=floor)&&
   (!!choice===(sequence>0))&&choice!=='pass'&&
   (type==='check source'||type==='prepare'&&choice==='produce'||type==='deadline'&&(!choice||choice==='reset')),
   'Work projection mismatch')
  if(sequence&&sequence<=floor){
   check(!sequences.has(sequence),'Reused decision sequence')
   sequences.add(sequence)
  }
  checked.add(id)
 }
 return {sequence:latest,reconciledThrough:floor,pending:pending.size,checkedJobs:checked.size}
}
// Optional fifth input: the same interval's /api/market-watch. Only
// require holds in one direction: work can have other reasons for review.
// A missing check is never a negative finding or permission to proceed.
function watchAudit(watch,work,tracker,now,prior){
 check(work&&watch?.format===2&&Array.isArray(watch.records)&&
  !work.issues.includes('monitor unavailable'),'Missing watch capture')
 const passed=new Set(tracker.filter(r=>r.choice==='pass').map(r=>r.id))
 const active=snapshot.records.filter(p=>!passed.has(p.id)&&(easternCutoff(p.due)??Infinity)>now)
 const wanted=targets(active,[],work.day)
 const holds=new Set(work.jobs.filter(j=>j.type==='check source').map(j=>j.project))
 const key=r=>JSON.stringify([r.id,r.revision,r.url])
 // The capture also includes retained baselines and passed projects.
 // Validate the entire envelope before selecting active observations.
 // Bind known slots even on inactive targets, but allow older revisions
 // to have their own slot numbering. Never use them as a live check.
 const known=new Map(targets(snapshot.records,[],'').map(d=>[key(d),d]))
 const baseline=watchRecords(seeds)
 const observed=new Map(),sharedSeeds=new Set()
 const rows=new Map(),slotsSeen=new Set(),at=new Date(now).toISOString()
 // Legacy captures may lack the last write time. When present it
 // bounds stored attempts, but never renews the per-target check.
 const stamp=watch.attempted
 if(stamp!==undefined){
  check(typeof stamp==='string','Invalid watch capture time')
  validateObservation({attempted:stamp},at)
 }
 for(const r of watch.records){
  check(r&&typeof r.id==='string'&&typeof r.revision==='string'&&typeof r.url==='string'&&
   Number.isSafeInteger(r.n)&&r.n>=0&&(r.kind===undefined||r.kind==='listing'),'Invalid watch identity')
  const identity=key(r),slot=JSON.stringify([r.id,r.revision,r.n]),d=known.get(identity)
  check(!rows.has(identity)&&!slotsSeen.has(slot),'Duplicate watch identity')
  check((!d||d.kind===r.kind&&d.n===r.n)&&typeof r.failed==='boolean'&&
   (r.failed&&r.hash==null||typeof r.hash==='string'&&/^[a-f0-9]{64}$/.test(r.hash)),'Watch evidence mismatch')
  // A display-only reindex must still have a unique original
  // position. Never count that old slot as a matching checkpoint.
  if(Object.hasOwn(r,'observedSlot'))
   check(d&&Number.isSafeInteger(r.observedSlot)&&r.observedSlot>=0&&r.observedSlot!==r.n,'Invalid watch origin')
  const origin=JSON.stringify([r.id,r.revision,r.observedSlot??r.n])
  // Only an exact bundled baseline may share an old index with
  // storage. Both must resolve independently to distinct live slots.
  const shared=Object.hasOwn(r,'deploymentSeed')
  const original=shared?{...r}:r
  if(shared){
   delete original.deploymentSeed
   check(r.deploymentSeed===true&&d&&!sharedSeeds.has(origin)&&baseline.some(seed=>equal(seed,original)),
    'Invalid watch seed')
   sharedSeeds.add(origin)
  }else{
   check(!observed.has(origin),'Duplicate watch origin')
   observed.set(origin,d)
  }
  validateObservation(r,at)
  // GET can append exact deployment seeds after the last stored
  // rotation. A matching URL alone cannot excuse a later observation.
  if(stamp&&(r.attempted??r.checked)>stamp)
   check(baseline.some(seed=>equal(seed,original)),'Observation after watch capture')
  rows.set(identity,r)
  slotsSeen.add(slot)
 }
 for(const origin of sharedSeeds)check(observed.get(origin),'Missing watch origin peer')
 let missing=0,review=0
 for(const d of wanted){
  const r=rows.get(key(d))
  if(!r)missing++
  if(requiresReview(r,now)){
   check(holds.has(d.id),'Missing watch hold')
   review++
  }
 }
 const pairs=wanted.map(d=>[d,rows.get(key(d))])
 return {targets:wanted.length,missing,review,digest:digest(watch),
  ...watchWindow(at,pairs,prior,stamp)}
}
// The WEBS parser prepends a dated amendment banner in the directory
// only. Admit precisely that presentation difference on the same route.
// The date cannot establish that a particular amendment was reviewed.
function websBanner(job,card){
 if(job.feed!=='wa'||job.buyer!=='Washington WEBS'||card.source!==job.buyer||
    !/^WA-\d+$/.test(job.id)||job.href!=='https://pr-webs-vendor.des.wa.gov/Search_BidDetails.aspx?ID='+job.id.slice(3)||
    !job.label||!Number.isFinite(Date.parse(card.checked)))return false
 const m=/^Amended (20\d\d-\d\d-\d\d) · (.+)$/.exec(card.label)
 if(!m||m[2]!==job.label||!Number.isFinite(Date.parse(m[1]))||!new Date(m[1]).toISOString().startsWith(m[1]))return false
 return m[1]<=new Date(card.checked).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'})
}
// Count directory cards, never presumed procurements. A named product
// can be visible before a scheduled full parse changes the saved flag.
// Only attribute an actual screen on the same source, ID, buyer, day
// and link. Neither a secondary code nor a shared URL joins two buyers.
export function goodsAudit(blocks,cards,jobs){
 const counts={open:0,stale:0,titleOnly:0,imported:0,linkedScreens:0,ambiguous:0}
 const raw=new Map(),screens=new Map(),uses=new Map()
 const put=(map,key,value)=>{
  if(!map.has(key))map.set(key,new Set())
  map.get(key).add(value)
 }
 const identity=(feed,id,buyer,due,href)=>JSON.stringify([feed,id,buyer,due,href])
 const screenKey=j=>identity(j.feed,j.id,j.buyer,j.due,j.href)
 for(const j of jobs)if(j.type==='screen'&&!j.project&&j.key)put(screens,screenKey(j),j)
 for(const b of blocks){
  if(b.initial||b.stale)continue
  const feed=b.platform==='GovernmentContracts.us'?'gc':b.key
  for(const [id,title,buyer,due,href,match,removed] of b.rows){
   if(removed||!href||!id||!buyer||!due)continue
   const key=identity(feed,id,buyer,due,href)
   if(!screens.has(key))continue
   put(uses,key,title)
   put(raw,JSON.stringify([b.name,b.checked,id,title,buyer,due,href,!!match]),key)
  }
 }
 const attached=new Map()
 for(const r of cards){
  if(!['Open','Due today'].includes(r.phase)||!supplyTerms(r.label).length||!supplyLead(r))continue
  counts.open++
  if(r.stale){counts.stale++;continue}
  if(r.status!=='Import match'){counts.titleOnly++;continue}
  counts.imported++
  const routes=raw.get(JSON.stringify([r.source,r.checked,r.id,r.label,r.buyer,r.due,r.url,true]))
  if(!routes)continue
  const [key]=routes
  if(routes.size!==1||uses.get(key).size!==1||screens.get(key).size!==1){counts.ambiguous++;continue}
  const [job]=screens.get(key)
  // The NYC core feed can expose only its category in work. Do not
  // apply that exception to a secondary index or a different product.
  if(job.websNotice!==r.websNotice){counts.ambiguous++;continue}
  if(job.label!==r.label&&!websBanner(job,r)&&!(job.feed==='ny'&&supplyTerms(r.label).includes(job.label))){
   counts.ambiguous++
   continue
  }
  const receipt=job.key
  attached.set(receipt,(attached.get(receipt)||0)+1)
 }
 for(const n of attached.values())if(n===1)counts.linkedScreens++
 else counts.ambiguous+=n
 return counts
}
export function replayDirectory(data,release,at,work,watch,prior){
 check(prior===undefined||watch!==undefined,'Missing current watch capture')
 const now=new Date(at)
 check(Number.isFinite(+now)&&now.toISOString()===at,'UTC capture instant required')
 check(equal(wire(index),release)&&data?.version===snapshot.version,'Release mismatch')
 check(data.decisions===true&&Array.isArray(data.tracker),'Decision snapshot unavailable')
 const planned=new Map(slots.map(({key},order)=>[key,order]))
 feeds.forEach((f,i)=>{
  if(f.hourly||f.key==='ny'||f.key==='sc')planned.set(f.key,slots.length+i)
 })
 const routes=new Set(),groups=new Set(),lots=new Set(),grid=new Set()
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
   if(b.key==='iwwashcomd'&&!b.initial)grid.add(row[4])
   if(b.platform==='GovernmentContracts.us'&&/\blot\b/i.test(row[1]))lots.add(row[4])
   if(b.state==='TX'&&/^tx(?:[1-9]\d*)?$/.test(b.key)&&!row[6])routes.add(row[4])
  }
 }
 check(groups.size===data.sources,'Source count mismatch')
 const projects=new Map(snapshot.records.map(p=>[p.id,p]))
 const decisions=work===undefined?undefined:decisionAudit(work,data.tracker,projects)
 // Capture both responses on the same Eastern operating day. Replay
 // the entire projection, including missing days versus logged zeroes.
 // Delivery counts do not establish that an offer was submitted.
 if(decisions)check(work.day===eastern(at).slice(0,10)&&
  equal(work.output,output(work.day,snapshot.records,updates.deliveries)),'Delivery pace mismatch')
 for(const r of data.tracker){
  const p=projects.get(r.id)
  check(p&&projects.delete(r.id),'Unknown or repeated project')
  if(Object.hasOwn(r,'choice')||Object.hasOwn(r,'at'))
   check(['pass','produce','draft','reset'].includes(r.choice)&&typeof r.at==='string'&&
    Number.isFinite(Date.parse(r.at))&&Date.parse(r.at)<=+now,'Invalid decision metadata')
  check(equal(wire(directoryProject(p,r,routes,lots,grid)),r),'Project projection mismatch')
 }
 check(!projects.size,'Missing project')
 const evidence=watch===undefined?undefined:watchAudit(watch,work,data.tracker,+now,prior)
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
  ...(evidence?{watch:evidence}:{}),inputDigest:digest([data,release,at]),cardDigest:digest(cards),...(decisions?{goods:goodsAudit(data.blocks,cards,work.jobs),decisions,paceVerified:true,workDigest:digest(work)}:{})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [file,release,at,work,watch,prior]=process.argv.slice(2)
  const read=p=>JSON.parse(readFileSync(p,'utf8'))
  console.log(JSON.stringify(replayDirectory(read(file),read(release),at,work?read(work):undefined,watch?read(watch):undefined,prior?read(prior):undefined)))
 }catch{
  console.error('Directory verification failed. Check captures, revision and UTC instant.')
  process.exitCode=1
 }
}
