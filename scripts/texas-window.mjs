// Offline only. node scripts/texas-window.mjs coverage.json directory.json [prior.json]
// Save only window privately. A field change is page-local evidence, never an
// amendment, a unique opportunity count, or a replacement for the full audit.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import {slots,dueAt} from '../src/network.js'
import {partialTexas,texasFrame} from './texas-audit.mjs'

const boards=slots.filter(b=>b.format==='tx')
const number=b=>Number(new URL(b.url).searchParams.get('page')||1)
const hour=3600000,offset=47*60000
const fields={title:1,due:3,link:4,fit:5,posted:7,clock:8,state:9}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('base64url')
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function check(ok){if(!ok)throw Error('Invalid Texas register checkpoint')}
function fingerprint(r){
 check(r.length>=7&&r.length<=10&&r.every((v,i)=>i===5?v===0||v===1:typeof v==='string'))
 return [digest([r[0],r[2]]),...Object.entries(fields).map(([key,index])=>digest([key,r[index]]))]
}
function unpack(w){
 const tick=(Date.parse(w.through)-offset)/hour
 check(Number.isSafeInteger(tick)&&tick>0&&new Date(tick*hour+offset).toISOString()===w.through)
 const data=JSON.parse(gunzipSync(Buffer.from(w.gzip,'base64'),{maxOutputLength:48000000}))
 const proof=w.origin?['tx-fields-v2',w.through,data,w.origin]:['tx-fields-v1',w.through,data]
 check(Array.isArray(data)&&data.length===boards.length&&digest(proof)===w.digest)
 for(const board of boards){
  const page=data[number(board)-1]
  if(page===null)continue
  const time=Date.parse(page.checked),due=Math.floor((time-offset)/hour)
  check(Number.isFinite(time)&&new Date(time).toISOString()===page.checked&&dueAt(board,due)&&
   due<=tick&&tick-due<8&&['downloaded','revalidated'].includes(page.retrieval)&&
   Array.isArray(page.rows)&&page.rows.length<=3000)
  let previous=''
  for(const row of page.rows){
   check(Array.isArray(row)&&row.length===Object.keys(fields).length+1&&
    row.every(x=>typeof x==='string'&&/^[\w-]{43}$/.test(x))&&row[0]>previous)
   previous=row[0]
  }
 }
 if(!w.origin)return {tick,data}
 check(!w.origin.origin&&data.every(Boolean))
 const origin=unpack(w.origin)
 check(origin.tick<tick&&tick-origin.tick<8&&origin.data.every(Boolean))
 for(const [i,page] of data.entries()){
  const old=origin.data[i]
  const age=Math.floor((Date.parse(page.checked)-offset)/hour)-Math.floor((Date.parse(old.checked)-offset)/hour)
  check(age===0?same(page,old):age===8&&(page.retrieval!=='revalidated'||same(page.rows,old.rows)))
 }
 return {tick,data,origin}
}
// Legacy checkpoints already contain the field digest. A missing
// clock or an empty clock means no time was observed. Keep the raw
// fingerprints unchanged for the strict 304 and off-slot checks.
const untimed=new Set([digest(['clock',undefined]),digest(['clock',''])])
function clockState(values){
 let known=false,unknown=false
 for(const value of values)if(untimed.has(value))unknown=true
 else known=true
 return !known?'none':unknown?'partial':'timed'
}
function compare(page,before,after){
 if(after.retrieval==='revalidated'&&!same(before.rows,after.rows))
  throw Error('Changed Texas register on 304 page '+page)
 const prior=new Map(before.rows.map(row=>[row[0],row]))
 let shared=0,changed=0
 const changes={},clockCoverage={gained:0,lost:0}
 for(const row of after.rows){
  const old=prior.get(row[0])
  if(!old)continue
  shared++
  let edited=false
  for(const [i,key] of Object.keys(fields).entries())if(old[i+1]!==row[i+1]){
   if(key==='clock'&&(untimed.has(old[i+1])||untimed.has(row[i+1]))){
    if(!untimed.has(old[i+1]))clockCoverage.lost++
    if(!untimed.has(row[i+1]))clockCoverage.gained++
    continue
   }
   changes[key]=(changes[key]??0)+1
   edited=true
  }
  if(edited)changed++
 }
 return {page,retrieval:after.retrieval,entered:after.rows.length-shared,left:before.rows.length-shared,
  shared,changed,changes,...(clockCoverage.gained||clockCoverage.lost?{clockCoverage}:{})}
}
// A rolling sample can contain both sides of a move. Only classify it
// after all eight cohorts have supplied new, witnessed observations.
// Keep one fixed origin, without nesting or carrying it through a gap.
function pack(through,data,origin){
 const gzip=gzipSync(JSON.stringify(data)).toString('base64')
 return origin?{through,gzip,origin,digest:digest(['tx-fields-v2',through,data,origin])}:
  {through,gzip,digest:digest(['tx-fields-v1',through,data])}
}
function locations(data){
 const map=new Map()
 for(const [index,page] of data.entries())for(const [id,...values] of page.rows){
  if(!map.has(id))map.set(id,{pages:[],byPage:new Map(),values:values.map(()=>new Set())})
  const copies=map.get(id)
  copies.pages.push(index+1)
  copies.byPage.set(index+1,values)
  values.forEach((value,n)=>copies.values[n].add(value))
 }
 return map
}
// Time comparisons require the same day, even if every page is timed.
// Keep a separate count of positive disputes within a day. A third,
// untimed copy cannot erase two observed times. Losing that copy or
// the day itself is never proof of a resolution.
const dayIndex=Object.keys(fields).indexOf('due')
const timeIndex=Object.keys(fields).indexOf('clock')
const absentDay=new Set([digest(['due','']),digest(['due',undefined])])
function singleDay(copies){
 const days=copies.values[dayIndex]
 if(days.size===1&&!absentDay.has([...days][0]))return [...days][0]
}
function datedDisputes(map){
 const disputes=new Map()
 for(const [id,copies] of map){
  if(copies.pages.length<2)continue
  const days=new Map()
  for(const [page,values] of copies.byPage){
   const day=values[dayIndex],time=values[timeIndex]
   if(absentDay.has(day))continue
   if(!days.has(day))days.set(day,{id,pages:[],times:new Set(),partial:false,timed:[]})
   const row=days.get(day)
   row.pages.push(page)
   if(untimed.has(time))row.partial=true
   else{row.times.add(time);row.timed.push(values)}
  }
  for(const [day,row] of days)if(row.times.size>1)disputes.set(id+':'+day,row)
 }
 return disputes
}
// Count only disputes where the fit pages agree on a known time and
// exactly one timed off-filter copy supplies the dissent. Follow its
// literal link across the whole next rotation, not just the old page.
// Missing data or a different filter never establishes a resolution.
const fitIndex=Object.keys(fields).indexOf('fit')
const linkIndex=Object.keys(fields).indexOf('link')
const inside=digest(['fit',1]),outside=digest(['fit',0])
const noLink=new Set([digest(['link','']),digest(['link',undefined])])
function soleRoute(row){
 const times=new Set(),other=[]
 for(const values of row.timed){
  if(values[fitIndex]===inside)times.add(values[timeIndex])
  else if(values[fitIndex]===outside)other.push(values)
  else return
 }
 if(times.size===1&&other.length===1&&!times.has(other[0][timeIndex])&&
    !noLink.has(other[0][linkIndex]))return other[0]
}
function routeEvidence(left,right,after){
 const counts={before:0,after:0,retained:0,changedTime:0,nowFitOnly:0,
  untimed:0,routeAbsent:0,dayAbsent:0,identityAbsent:0}
 for(const row of right.values())if(soleRoute(row))counts.after++
 for(const row of left.values()){
  const prior=soleRoute(row)
  if(!prior)continue
  counts.before++
  const next=after.get(row.id)
  if(!next){counts.identityAbsent++;continue}
  const day=[...next.byPage.values()].filter(v=>v[dayIndex]===prior[dayIndex])
  if(!day.length){counts.dayAbsent++;continue}
  const route=day.filter(v=>v[linkIndex]===prior[linkIndex])
  if(!route.length){counts.routeAbsent++;continue}
  const timed=route.filter(v=>!untimed.has(v[timeIndex]))
  if(!timed.length){counts.untimed++;continue}
  const off=timed.filter(v=>v[fitIndex]===outside)
  if(!off.length){counts.nowFitOnly++;continue}
  if(off.some(v=>v[timeIndex]===prior[timeIndex]))counts.retained++
  else counts.changedTime++
 }
 return counts
}
function sharedDisputes(before,after){
 const left=datedDisputes(before),right=datedDisputes(after)
 const counts={before:left.size,after:right.size,shared:0,moved:0,partial:0}
 for(const [id,row] of left){
  const next=right.get(id)
  if(!next)continue
  counts.shared++
  if(!next.pages.some(n=>row.pages.includes(n)))counts.moved++
  if(row.partial||next.partial)counts.partial++
 }
 return {datedClockConflicts:counts,nonFitClockRoutes:routeEvidence(left,right,after)}
}
function crossPage(old,data,report){
 const before=locations(old),after=locations(data)
 const bucket=()=>({identities:0,changed:0,conflicted:0,changes:{},conflicts:{}})
 const totals={moved:bucket(),overlap:bucket(),stable:bucket()}
 // A revised field on a surviving page can still disagree with
 // another copy, even when the set of observed values did not change.
 // Count each field once per identity, independently of page churn.
 const clockCoverage={gained:0,lost:0,partial:0,paired:0}
 const editedCopies={agreed:{},disputed:{},resolved:{}}
 const conflictTransitions={entered:{},left:{},stable:{},overlap:{},moved:{}}
 let entered=0,shared=0,movedRepeated=0,becameRepeated=0,becameSingle=0,repeatedBoth=0
 const increment=(obj,key)=>obj[key]=(obj[key]??0)+1
 const keys=Object.keys(fields)
 function unpaired(copies,counts){
  copies.values.forEach((values,i)=>{
   if(keys[i]==='clock'&&(!singleDay(copies)||clockState(values)!=='timed'))return
   if(values.size>1)increment(counts,keys[i])
  })
 }
 for(const [id,copies] of before)if(!after.has(id))unpaired(copies,conflictTransitions.left)
 for(const [id,right] of after){
  const left=before.get(id)
  if(!left){entered++;unpaired(right,conflictTransitions.entered);continue}
  shared++
  const kind=same(left.pages,right.pages)?'stable':
   left.pages.some(page=>right.pages.includes(page))?'overlap':'moved'
  const group=totals[kind],changes=conflictTransitions[kind]
  if(right.pages.length>1&&left.pages.length>1)repeatedBoth++
  else if(right.pages.length>1)becameRepeated++
  else if(left.pages.length>1)becameSingle++
  group.identities++
  if(group===totals.moved&&(left.pages.length>1||right.pages.length>1))movedRepeated++
  let changed=false,conflicted=false
  // Never select a display copy. Count a field edit only when each
  // side agrees internally. Other fields can still be compared.
  for(const [index,key] of Object.keys(fields).entries()){
   const a=left.values[index],b=right.values[index]
   if(key==='clock'){
    // Never infer opening or resolution from losing one clock, or
    // compare a partial set as though every copy had been timed.
    const from=clockState(a),to=clockState(b)
    if(from==='none'&&to==='none')continue
    if(!singleDay(left)||singleDay(left)!==singleDay(right)){
     increment(clockCoverage,'unpairedDay')
     continue
    }
    if(from==='partial'||to==='partial'){clockCoverage.partial++;continue}
    if(from==='none'||to==='none'){
     if(from!==to)clockCoverage[from==='none'?'gained':'lost']++
     continue
    }
    clockCoverage.paired++
   }
   if(right.pages.some(page=>left.byPage.has(page)&&
      left.byPage.get(page)[index]!==right.byPage.get(page)[index])){
    increment(b.size>1?editedCopies.disputed:a.size>1?editedCopies.resolved:editedCopies.agreed,key)
   }
   if(a.size>1||b.size>1){
    // Compare sets, independent of which page carries a value. Loss
    // of a dissenting copy is not confirmation of the remaining one.
    const state=a.size===1?'opened':b.size===1?'cleared':
     a.size===b.size&&[...a].every(v=>b.has(v))?'persistent':'revised'
    increment(changes[state]??={},key)
    increment(group.conflicts,key)
    conflicted=true
   }else if(!a.has(b.values().next().value)){
    increment(group.changes,key)
    changed=true
   }
  }
  if(changed)group.changed++
  if(conflicted)group.conflicted++
 }
 const left=before.size-shared
 if(report?.comparable===true)check(report.entered===entered&&report.left===left&&
  report.moved===totals.moved.identities&&report.changedMembership===totals.overlap.identities&&
  report.movedRepeated===movedRepeated&&report.becameRepeated===becameRepeated&&
  report.becameSingle===becameSingle&&report.repeatedBoth===repeatedBoth)
 return {entered,left,movedRepeated,becameRepeated,becameSingle,repeatedBoth,...totals,conflictTransitions,editedCopies,clockCoverage,
  ...sharedDisputes(before,after)}
}
export function texasWindow(coverage,directory,prior){
 const audit=partialTexas(coverage,directory)
 const tx=coverage.find(s=>s.key==='tx'),{through,registerPages}=tx.sampleWindow
 const witnessed=audit.verified.filter(n=>!audit.pending?.includes(n)&&!audit.unwitnessed.includes(n))
 check(same(registerPages,witnessed))
 const previous=prior?unpack(prior):null,tick=(Date.parse(through)-offset)/hour
 if(previous)check(tick>=previous.tick)
 // Keep the last complete frame through a split read. A later gap
 // starts a new baseline with no comparison, even if counts still agree.
 const incomplete=audit.settledSample.pages!==boards.length
 const held={status:'incomplete',through,window:prior??null,compared:[]}
 if(incomplete){
  if(!previous||tick===previous.tick||tick-previous.tick>8)return held
 }else texasFrame(coverage,directory)
 const data=Array(boards.length).fill(null)
 for(const o of tx.observations){
  if(!witnessed.includes(o.page))continue
  const d=directory.blocks.find(b=>b.key===o.key)
  const rows=d.rows.filter(r=>r[6]==='').map(fingerprint).sort((a,b)=>a[0]<b[0]?-1:1)
  data[o.page-1]={checked:d.checked,retrieval:o.retrieval,rows}
 }
 const byPage=(a,b)=>a.page-b.page
 // During a multi-hour outage, the last complete frame may still
 // contain the exact previous observation for this tick's five pages.
 // Compare just those pairs, without crediting any intervening tick
 // or changing the full checkpoint. Never compare a carried page.
 if(incomplete&&tick>previous.tick+1){
  const slotPairs=[]
  const slot=p=>Math.floor((Date.parse(p.checked)-offset)/hour)
  for(const b of boards.filter(b=>dueAt(b,tick))){
   const page=number(b),before=previous.data[page-1],after=data[page-1]
   if(before&&after&&slot(before)===tick-8&&slot(after)===tick)
    slotPairs.push(compare(page,before,after))
  }
  return {...held,slotPairs:slotPairs.sort(byPage)}
 }
 const compared=[],seeded=[]
 const status=!previous?'baseline':tick===previous.tick?'same interval':
  tick===previous.tick+1?'adjacent':'skipped interval'
 for(const b of boards){
  const page=number(b),before=previous?.data[page-1],after=data[page-1]
  if(incomplete&&!after)continue
  if(status==='same interval'||status==='adjacent'&&!dueAt(b,tick)){
   if(!same(before,after))throw Error('Unscheduled register change page '+page)
   continue
  }
  if(!after)continue
  if(status==='adjacent'&&!before&&after.retrieval==='revalidated')
   throw Error('No prior Texas register on 304 page '+page)
  if(status==='adjacent'&&before)compared.push(compare(page,before,after))
  else seeded.push(page)
 }
 // A failed sibling cannot invalidate independently witnessed pages.
 // Keep diagnostics outside rotation accounting and preserve the old
 // checkpoint so a subsequent gap cannot earn continuity.
 if(incomplete)return {...held,isolated:compared.sort(byPage)}
 let origin,rotation
 if(status==='same interval')origin=prior.origin
 if(status==='adjacent'&&compared.length===boards.filter(b=>dueAt(b,tick)).length&&
    previous.data.every(Boolean)&&data.every(Boolean)){
  if(previous.origin&&tick-previous.origin.tick===8){
   rotation={from:prior.origin.through,through,...crossPage(previous.origin.data,data,tx.sampleWindow.drift)}
  }else origin=prior.origin??pack(prior.through,previous.data)
 }
 const window=pack(through,data,origin)
 return {status,through,witnessed:witnessed.length,seeded:seeded.sort((a,b)=>a-b),
  compared:compared.sort(byPage),rotation,window}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [coverage,directory,prior]=process.argv.slice(2)
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 console.log(JSON.stringify(texasWindow(read(coverage),read(directory),prior?read(prior):undefined)))
}
