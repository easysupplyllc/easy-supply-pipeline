// Offline only. node scripts/texas-audit.mjs coverage.json directory.json [previous.json]
// Retain "frame" privately for the matching slot eight hours later. A rolling
// sample is not a contiguous listing, even if every page passed inspection.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {statusAlert} from '../public/notice-key.js'
import {slots,dueAt} from '../src/network.js'
const pages=slots.filter(b=>b.format==='tx').sort((a,b)=>number(a)-number(b))
function number(b){return Number(new URL(b.url).searchParams.get('page')||1)}
function requireThat(ok,msg){if(!ok)throw Error(msg)}
const natural=n=>Number.isSafeInteger(n)&&n>=0
const valid=s=>typeof s==='string'&&s.trim()!==''&&s.length<=170
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const hour=3600000,offset=47*60000
function inspect(frame){
 const {ticks,rows,listed}=frame
 requireThat(frame.confirmedPages===pages.length&&ticks?.length===pages.length&&Array.isArray(rows)&&rows.length===pages.length&&
  natural(listed)&&listed>0,'Incomplete frame')
 const end=Math.max(...ticks)
 const locations=new Map(),overlap=[],full=[]
 let count=0
 for(const [i,b] of pages.entries()){
  const tick=ticks[i],page=i+1
  requireThat(number(b)===page&&natural(tick)&&dueAt(b,tick)&&end-tick<8,'Wrong slot or gap')
  requireThat(Array.isArray(rows[i])&&rows[i].length<=3000,'Invalid page')
  const keys=new Set()
  let repeated=0
  for(const pair of rows[i]){
   requireThat(Array.isArray(pair)&&pair.length===2&&pair.every(valid),'Invalid identity')
   const key=JSON.stringify(pair)
   requireThat(!keys.has(key),'Duplicate directory identity')
   keys.add(key)
   if(locations.has(key))repeated++
   else locations.set(key,[])
   locations.get(key).push(page)
  }
  count+=keys.size
  if(repeated)overlap.push({page,repeated,distinct:keys.size})
  if(repeated&&repeated===keys.size)full.push(page)
 }
 const eligible=rows.at(-1).length
 requireThat(eligible<=listed,'Tail mismatch')
 return {locations,summary:{end:new Date(end*hour+offset).toISOString(),count,unique:locations.size,
  full,overlap,tail:{listed,eligible}}}
}
function retentionDate(day){
 if(typeof day!=='string')return false
 if(day==='')return true
 if(!/^20\d\d-\d\d-\d\d$/.test(day))return false
 const time=Date.parse(day+'T00:00:00Z')
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===day
}
function directoryPage(directory,b,o){
 const blocks=directory.blocks.filter(r=>r.key===b.key)
 const h=o?.health,d=blocks[0]
 requireThat(blocks.length===1&&o.page===number(b)&&o.identified===true&&
  h?.host===new URL(b.url).hostname&&h.stale===false&&h.manualHold===false&&h.lastAttempt===h.lastSuccess&&
  h.condition===(o.read?'current':'empty')&&d.state==='TX'&&d.initial===false&&d.stale===false&&d.omitted===0&&
  d.checked===h.lastAttempt&&Number.isFinite(Date.parse(d.checked))&&new Date(d.checked).toISOString()===d.checked&&
  Array.isArray(d.rows),'Mismatched or stale page '+b.key)
 const current=[]
 for(const r of d.rows){
  requireThat(Array.isArray(r)&&retentionDate(r[6]),'Invalid retention')
  if(!r[6])current.push([r[0],r[2]])
 }
 requireThat(current.length===o.read,'Directory count mismatch')
 return {current,d}
}

// A link outside the sample is a discovery lead, never a page count.
// The aggregate retains individual targets only for out-of-window links.
function checkNavigation(s){
 const nav=s.sampleWindow.navigation,seen=new Map(),error='Invalid Texas navigation'
 for(const o of s.observations){
  requireThat(typeof o.navigation==='boolean',error)
  if(!o.navigation)continue
  const h=o.health
  requireThat(h.manualHold===false&&h.stale===false&&['current','empty'].includes(h.condition)&&
   h.lastAttempt===h.lastSuccess&&Number.isFinite(Date.parse(h.lastSuccess))&&
   new Date(h.lastSuccess).toISOString()===h.lastSuccess,error)
  seen.set(o.page,h.lastSuccess)
 }
 requireThat(nav?.inspected===seen.size&&natural(nav.withLinks)&&nav.withLinks<=seen.size&&
  Array.isArray(nav.beyondSample)&&nav.beyondSample.length<=nav.withLinks,error)
 const high=nav.highestLinked
 requireThat(nav.withLinks?natural(high)&&high>0&&high<100000:high===null,error)
 let max=0
 for(const link of nav.beyondSample){
  requireThat(seen.has(link?.page)&&seen.get(link.page)===link.checked&&
   natural(link.linked)&&link.linked>s.sampleWindow.end,error)
  seen.delete(link.page)
  max=Math.max(max,link.linked)
 }
 requireThat(max===(high>s.sampleWindow.end?high:0),error)
}

// Independently reconcile the worker clock with the next dispatch of
// each healthy page. Missing observations need matching directory absence.
// A retained page inside the grace period remains useful for discovery.
function unavailablePage(h){
 return h.manualHold!==false||h.retryAt!==null||h.failures!==0||!['current','empty'].includes(h.condition)
}
function dispatch(s,directory){
 const w=s.sampleWindow,missing=[],pending=[]
 const at=Date.parse(w.through),end=(at-offset)/hour
 requireThat(natural(end)&&new Date(at).toISOString()===w.through,'Invalid dispatch')
 for(const b of pages){
  const obs=s.observations.filter(o=>o.key===b.key),page=number(b)
  if(!obs.length){
   requireThat(!directory.blocks.some(d=>d.key===b.key),'Missing page still in directory')
   missing.push(page)
   continue
  }
  const h=obs[0].health
  requireThat(obs.length===1&&obs[0].page===page&&h,'Invalid page')
  if(unavailablePage(h))continue
  requireThat(h.stale===false&&h.lastSuccess===h.lastAttempt,'Stale page '+b.key)
  const tick=Math.floor((Date.parse(h.lastSuccess)-offset)/hour)
  const due=end-(end-b.slot%8+8)%8
  requireThat(natural(tick)&&dueAt(b,tick)&&tick<=due,'Invalid page '+b.key)
  if(tick!==due)pending.push(page)
  requireThat(Date.parse(h.nextCheck)===(due+8)*hour+offset||
   tick!==due&&due===end&&h.nextCheck===w.through,'Wrong next dispatch')
 }
 requireThat(equal(w.missing,missing)&&equal(w.pending,pending)&&s.pages===pages.length-missing.length&&
  s.observations.length===s.pages,'Dispatch disagreement')
 if(missing.length||pending.length||w.unavailable?.length)
  requireThat(w.drift?.comparable===false,'Incomplete drift')
 return {missing,pending}
}

// --partial reconciles current identities while page bindings roll in.
// Never emits a frame or authorizes comparison between rotations. Validate
// unbound counts independently so retained pages cannot grow either total.
export function partialTexas(coverage,directory){
 const samples=coverage.filter(r=>r.key==='tx'),s=samples[0],w=s?.sampleWindow,n=pages.length
 requireThat(samples.length===1&&s.url===pages[0].url&&w?.end===n&&
  Array.isArray(s.observations)&&Array.isArray(directory?.blocks),'Incomplete observations')
 const {missing,pending}=dispatch(s,directory)
 const dates=new Map(),datePages=[],linkedDates=[],verifiedDates=[]
 const returns={pages:0,linkedRows:0,recoveredLinks:0}
 const fitPages=[],wrongFit=[],statusRows={pages:0,notices:0}
 const clockSample={pages:[],timed:0,conflicts:0},times=new Map()
 const clockFits={pages:0,timed:0,timedFit:0}
 const clockRows={pages:0,untimed:0,partial:0,complete:0,timed:0,unknown:0}
 const copies=new Map(),screening=new Map(),routes=new Map(),undated=new Map()
 const fitReturns={pages:0,linkedFit:0,recoveredFit:0}
 const settled=new Set(),mismatches=[],unwitnessed=[],changed=[]
 let settledPages=0,settledRows=0,downloaded=0,revalidated=0
 const all=new Set(),bound=new Set(),verified=[],unbound=[],unavailable=[],unmeasured=[]
 const overlap=[]
 let tailRead=null
 let confirmedPages=0,identifiedPages=0,rows=0
 for(const b of pages){
  const obs=s.observations.filter(o=>o.key===b.key),o=obs[0],page=number(b)
  if(missing.includes(page))continue
  requireThat(obs.length===1&&o.page===page&&o.health?.host==='www.txsmartbuy.gov'&&natural(o.read)&&
   [o.confirmed,o.identified,o.measured].every(x=>typeof x==='boolean'),'Invalid observation '+b.key)
  // Old captures have no denominator. Never count their return
  // diagnostics, or accept claimed recoveries on a pending page.
  const clockProof=Object.hasOwn(o,'clockSha256')
  if(clockProof)requireThat(o.identified&&o.confirmed&&o.measured&&!pending.includes(page)&&
   w.deadlineSample?.pages.includes(page)&&o.deadlineSha256&&w.clockSample,'Unpaired Texas clock on page '+page)
  const measuredClocks=Object.hasOwn(o,'timedRows')
  if(measuredClocks)requireThat(o.identified&&o.confirmed&&o.measured&&!pending.includes(page)&&
   w.deadlineSample?.pages.includes(page)&&o.deadlineSha256&&w.clockSample,'Unpaired Texas clock rows on page '+page)
  const fitProof=Object.hasOwn(o,'fitSha256')
  const timedFit=Object.hasOwn(o,'timedFit')
  if(timedFit)requireThat(clockProof&&fitProof,'Unpaired Texas timed fit on page '+page)
  if(fitProof)requireThat(o.identified&&o.confirmed&&o.measured&&!pending.includes(page)&&
   w.deadlineSample?.pages.includes(page)&&o.deadlineSha256,'Unpaired Texas fit identity on page '+page)
  const measuredLinks=Object.hasOwn(o,'linkedRows')
  if(measuredLinks&&(!o.identified||!o.confirmed||!o.measured||pending.includes(page)||
     !w.deadlineSample?.pages.includes(page)||o.deadlineLinks!==true))
   requireThat(o.linkedRows===null&&o.recoveredLinks===0,'Unpaired Texas returns on page '+page)
  const fitCounts=Object.hasOwn(o,'linkedFit')||Object.hasOwn(o,'recoveredFit')
  if(fitCounts)requireThat(measuredLinks&&natural(o.linkedRows)&&o.deadlineLinks===true&&
   !!o.deadlineSha256,'Unpaired Texas fit returns on page '+page)
  const statusCount=Object.hasOwn(o,'offFilterNotices')
  if(statusCount)requireThat(o.identified&&o.confirmed&&o.measured&&!pending.includes(page)&&
   w.deadlineSample?.pages.includes(page)&&o.deadlineLinks===true&&o.deadlineSha256&&natural(o.offFilterNotices),'Unpaired Texas status count on page '+page)
  if(unavailablePage(o.health)){
   requireThat(!o.confirmed&&!o.identified&&!o.measured,'Unavailable page claimed')
   unavailable.push(page)
   continue
  }
  if(page===n&&o.measured)tailRead=o.read
  if(o.confirmed){
   requireThat(['downloaded','revalidated'].includes(o.retrieval),'Unknown page retrieval')
   confirmedPages++
  }
  if(!o.measured)unmeasured.push(page)
  if(!o.identified){unbound.push(page);continue}
  identifiedPages++
  const {current,d}=directoryPage(directory,b,o)
  if(statusCount){
   const notices=d.rows.filter(r=>r[6]===''&&r[5]===0&&statusAlert(r[1])).length
   requireThat(o.offFilterNotices===notices,'Texas status count mismatch on page '+page)
   statusRows.pages++
   statusRows.notices+=notices
  }
  const tick=Math.floor((Date.parse(d.checked)-offset)/hour)
  requireThat(dueAt(b,tick)&&current.length<=3000&&current.every(pair=>pair.every(valid)),'Invalid page '+b.key)
  const keys=new Set(current.map(pair=>JSON.stringify(pair)))
  requireThat(keys.size===current.length,'Duplicate identity '+b.key)
  // Reconstruct from the independently fetched active rows. This also
  // catches valid-looking swaps between fresh and grace-period blocks.
  const data=JSON.stringify(['esbd-v2',d.key,page,d.checked,o.retrieval??null,[...keys].sort(),o.registerSha256])
  if(createHash('sha256').update(data).digest('hex')!==o.identitySha256)mismatches.push(page)
  if(o.registerSha256===null&&o.retrieval!=='revalidated')unwitnessed.push(page)
  else{
   const rows=d.rows.filter(r=>r[6]==='').map(r=>JSON.stringify(r)).sort()
   const payload=JSON.stringify(['esbd-register-v1',d.key,d.checked,rows])
   if(createHash('sha256').update(payload).digest('hex')!==o.registerSha256)changed.push(page)
  }
  // The worker's overlap includes identified but unconfirmed pages.
  // Reconcile before narrowing to the verified subset. Aggregate counts
  // alone cannot detect identities exchanged between directory blocks.
  const before=all.size
  for(const key of keys)all.add(key)
  const repeated=keys.size-(all.size-before)
  if(repeated)overlap.push({page,repeated,distinct:keys.size})
  if(!o.confirmed||!o.measured){unbound.push(page);continue}
  verified.push(page)
  rows+=keys.size
  for(const key of keys)bound.add(key)
  if(!pending.includes(page)){
   if(w.deadlineSample?.pages?.includes(page)){
    requireThat(!unwitnessed.includes(page),'Unwitnessed Texas dates')
    datePages.push(page)
    if(Object.hasOwn(o,'deadlineSha256')||Object.hasOwn(o,'deadlineLinks')){
     const links=o.deadlineLinks
     const rows=d.rows.filter(r=>r[6]==='').map(r=>JSON.stringify([r[0],r[2],r[3],links?r[4]:null])).sort()
     const proof=JSON.stringify(['esbd-dates-v1',d.key,d.checked,links,rows])
     requireThat(typeof links==='boolean'&&createHash('sha256').update(proof).digest('hex')===o.deadlineSha256,
      'Texas deadline binding mismatch on page '+page)
     verifiedDates.push(page)
     if(w.clockOverlap!==undefined||w.mixedClocks!==undefined){
      for(const [id,,buyer,day,,fit,removed,,time] of d.rows){
       if(removed||!day)continue
       const key=JSON.stringify([id,buyer,day])
       if(!copies.has(key))copies.set(key,[])
       copies.get(key).push(time||'')
       if(w.mixedClocks!==undefined){
        requireThat(fit===0||fit===1,'Invalid Texas mixed clock fit')
        if(!screening.has(key))screening.set(key,[])
        screening.get(key).push({fit,time})
       }
      }
     }
     // A capacity loss can erase every projected time, including
     // the digest. Check the other half even when no clock is claimed.
     if(w.clockSample&&!clockProof)requireThat(!d.rows.some(r=>!r[6]&&r[8]),
      'Missing Texas clock on page '+page)
     if(measuredClocks){
      const count=d.rows.filter(r=>r[6]===''&&r[8]).length
      requireThat(o.timedRows===count&&clockProof===(count>0),'Texas clock rows disagreement on page '+page)
      if(rows.length){
       clockRows.pages++
       clockRows[count===0?'untimed':count===rows.length?'complete':'partial']++
       clockRows.timed+=count
       clockRows.unknown+=rows.length-count
      }
     }
     if(clockProof){
      const timed=d.rows.filter(r=>r[6]==='').map(([id,,buyer,due,href,,,,time=''])=>{
       if(time){
        requireThat(typeof time==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time),'Invalid Texas clock')
        const key=JSON.stringify([id,buyer,due])
        if(due){
         if(!times.has(key))times.set(key,new Set())
         times.get(key).add(time)
         if(!routes.has(key))routes.set(key,[])
         routes.get(key).push(links?href:'')
        }else if(w.clockRoutes===undefined){
         // Earlier snapshots also counted disagreements with no day.
         // Check their original totals without awarding dated credit.
         if(!undated.has(key))undated.set(key,new Set())
         undated.get(key).add(time)
        }
        clockSample.timed++
       }
       return JSON.stringify([id,buyer,due,time])
      }).sort()
      const payload=JSON.stringify(['esbd-clock-v1',d.key,d.checked,timed])
      requireThat(createHash('sha256').update(payload).digest('hex')===o.clockSha256,
       'Texas clock binding mismatch on page '+page)
      clockSample.pages.push(page)
      if(timedFit){
       const observed=d.rows.filter(r=>r[6]===''&&r[8])
       requireThat(observed.length>0&&o.timedFit===observed.filter(r=>r[5]===1).length,
        'Texas timed fit disagreement on page '+page)
       clockFits.pages++
       clockFits.timed+=observed.length
       clockFits.timedFit+=o.timedFit
      }
     }
     if(fitProof){
      const fits=d.rows.filter(r=>r[6]===''&&r[5]===1).map(r=>JSON.stringify([r[0],r[2]])).sort()
      const payload=JSON.stringify(['esbd-fit-v1',d.key,d.checked,fits])
      if(createHash('sha256').update(payload).digest('hex')!==o.fitSha256)wrongFit.push(page)
      else fitPages.push(page)
     }
     if(links)linkedDates.push(page)
     if(links&&measuredLinks){
      const count=d.rows.filter(r=>r[6]===''&&r[4]).length
      requireThat(o.linkedRows===count&&natural(o.recoveredLinks)&&o.recoveredLinks<=count,
       'Texas return count mismatch on page '+page)
      // Old captures lack the encoding. A shared linked stamp must
      // account for every active URL, including on sparse pages.
      if(Object.hasOwn(o,'returnStorage')){
       const mode=o.returnStorage,n=o.recoveredLinks
       requireThat(n===0?mode==='none':mode==='rows'||mode==='mask'||
        (mode==='linked'||mode==='all'&&count===o.read)&&n===count,
        'Texas return storage mismatch on page '+page)
      }
      if(fitCounts){
       const fit=d.rows.filter(r=>r[6]===''&&r[4]&&r[5]===1).length
       // Neither partition can contain more returns than live links.
       requireThat(o.linkedFit===fit&&natural(o.recoveredFit)&&o.recoveredFit<=fit&&
        o.recoveredFit<=o.recoveredLinks&&o.recoveredLinks-o.recoveredFit<=count-fit,
        'Texas fit return mismatch on page '+page)
       fitReturns.pages++
       fitReturns.linkedFit+=fit
       fitReturns.recoveredFit+=o.recoveredFit
      }
      returns.pages++
      returns.linkedRows+=count
      returns.recoveredLinks+=o.recoveredLinks
     }
    }
    for(const [id,,buyer,due,,,removed] of d.rows)if(!removed){
     const key=JSON.stringify([id,buyer])
     if(!dates.has(key))dates.set(key,new Set())
     dates.get(key).add(due)
    }
   }
   if(o.retrieval==='downloaded')downloaded++
   else revalidated++
   settledPages++
   settledRows+=keys.size
   for(const key of keys)settled.add(key)
  }
 }
 requireThat(equal(overlap,w.overlap),'Partial overlap disagreement')
 requireThat(tailRead===null?w.tail===null:
  w.tail?.eligible===tailRead&&natural(w.tail.listed)&&w.tail.listed>=Math.max(1,tailRead),
  'Partial tail disagreement')
 requireThat(equal(unavailable,w.unavailable)&&equal(unmeasured,w.unmeasured)&&
  n-missing.length-unavailable.length-unmeasured.length===w.measured&&
  confirmedPages===w.current?.confirmedPages&&identifiedPages===w.current.identifiedPages&&all.size===w.current.uniqueRows&&
  equal(verified,w.verified?.pages)&&equal(unbound,w.verified.unbound)&&bound.size===w.verified.uniqueRows,
  'Partial coverage disagreement')
 requireThat(!mismatches.length,'Directory identity mismatch on Texas pages '+mismatches.join(','))
 requireThat(!changed.length,'Directory metadata mismatch on Texas pages '+changed.join(','))
 requireThat(!wrongFit.length,'Texas fit identity mismatch on pages '+wrongFit.join(','))
 clockSample.conflicts=[...times.values()].filter(v=>v.size>1).length
 if(w.clockSample!==undefined)requireThat(equal(w.clockSample?.pages,clockSample.pages)&&
  w.clockSample.timed===clockSample.timed&&
  (w.clockSample.conflicts===clockSample.conflicts||
   w.clockSample.conflicts===clockSample.conflicts+[...undated.values()].filter(v=>v.size>1).length),
  'Texas clock sample disagreement')
 let clockRoutes
 if(w.clockRoutes!==undefined){
  const counts={same:0,different:0,missing:0}
  for(const [key,values] of times){
   if(values.size<2)continue
   const links=routes.get(key)
   if(!links.every(Boolean))counts.missing++
   else if(new Set(links).size>1)counts.different++
   else counts.same++
  }
  requireThat(w.clockSample&&verifiedDates.length&&verifiedDates.length===datePages.length&&
   Object.keys(counts).every(k=>counts[k]===w.clockRoutes?.[k]),'Texas clock routes disagreement')
  clockRoutes=counts
 }
 let clockOverlap
 if(w.clockOverlap!==undefined){
  const repeats=[...copies.values()].filter(group=>group.length>1)
  const complete=repeats.filter(group=>group.every(Boolean))
  const partial=repeats.filter(group=>group.some(Boolean)&&group.includes(''))
  const conflicts=groups=>groups.filter(group=>new Set(group.filter(Boolean)).size>1).length
  clockOverlap={untimed:repeats.length-partial.length-complete.length,partial:partial.length,
   complete:complete.length,partialConflicts:conflicts(partial),completeConflicts:conflicts(complete)}
  requireThat(w.clockSample&&verifiedDates.length&&verifiedDates.length===datePages.length&&
   Object.keys(clockOverlap).every(k=>clockOverlap[k]===w.clockOverlap?.[k]),'Texas clock overlap disagreement')
 }
 let mixedClocks
 if(w.mixedClocks!==undefined){
  const mixed=[...screening.values()].filter(g=>g.some(r=>r.fit)&&g.some(r=>!r.fit))
  const disagrees=g=>new Set(g.map(r=>r.time).filter(Boolean)).size>1
  const disputes=mixed.filter(disagrees)
  const counts={groups:mixed.length,incomplete:mixed.filter(g=>g.some(r=>!r.time)).length,
   conflicts:disputes.length,nonFitRequired:disputes.filter(g=>!disagrees(g.filter(r=>r.fit))).length}
  requireThat(w.clockSample&&verifiedDates.length&&verifiedDates.length===datePages.length&&
   Object.keys(counts).every(k=>counts[k]===w.mixedClocks?.[k]),'Texas mixed clock disagreement')
  // Older captures without a complete fit witness can still be
  // checked against the register but get no mixed-group credit.
  if(fitPages.length===datePages.length)mixedClocks=counts
 }
 if(w.deadlineSample!==undefined)requireThat(equal(w.deadlineSample?.pages,datePages)&&
  w.deadlineSample.conflicts===[...dates.values()].filter(days=>days.size>1).length,
  'Texas deadline sample disagreement')
 checkNavigation(s)
 const settledSample={pages:settledPages,downloaded,revalidated,eligible:settledRows,
  unique:settled.size,repeated:settledRows-settled.size}
 requireThat(Object.keys(settledSample).every(k=>settledSample[k]===w.settled?.[k]),'Settled sample disagreement')
 return {comparable:false,unwitnessed,settledSample,...(statusRows.pages?{statusRows}:{}),...(clockRoutes?{clockRoutes}:{}),...(clockRows.pages?{clockRows}:{}),...(clockOverlap?{clockOverlap}:{}),...(mixedClocks?{mixedClocks}:{}),...(clockFits.pages?{clockFits}:{}),
  ...(clockSample.pages.length?{clockSample}:{}),...(fitPages.length?{fitPages}:{}),...(returns.pages?{returns}:{}),...(fitReturns.pages?{fitReturns}:{}),...(verifiedDates.length?{verifiedDates,linkedDates}:{}),verified,unbound,unavailable,unmeasured,rows,uniqueRows:bound.size,
  repeated:rows-bound.size,onlyUnbound:all.size-bound.size,
  ...(pending.length||missing.length?{missing,pending,settled:{pages:settledPages,rows:settledRows,
   uniqueRows:settled.size,repeated:settledRows-settled.size}}:{})}
}
export function texasFrame(coverage,directory){
 const samples=coverage.filter(r=>r.key==='tx'),s=samples[0],w=s?.sampleWindow,n=pages.length
 requireThat(samples.length===1&&s.url===pages[0].url&&s.pages===n&&s.refreshed===n&&
  s.status==='updated'&&w?.end===n&&w.measured===n&&s.identifiedPages===n&&
  [w.missing,w.unavailable,w.unmeasured].every(a=>equal(a,[]))&&
  s.observations?.length===n&&Array.isArray(directory?.blocks),'Incomplete sample')
 requireThat(w.current?.confirmedPages===n&&w.current.identifiedPages===n&&
  w.current.uniqueRows===s.uniqueRows&&w.verified?.uniqueRows===s.uniqueRows&&
  equal(w.verified.pages,pages.map(number))&&equal(w.verified.unbound,[]),'Unconfirmed sample')
 const frame={ticks:[],rows:[],listed:w.tail?.listed,confirmedPages:n}
 for(const b of pages){
  const obs=s.observations.filter(o=>o.key===b.key)
  requireThat(obs.length===1&&obs[0].confirmed===true&&obs[0].measured===true,'Mismatched page '+b.key)
  const {current,d}=directoryPage(directory,b,obs[0])
  frame.ticks.push(Math.floor((Date.parse(d.checked)-offset)/hour))
  frame.rows.push(current)
 }
 const {summary}=inspect(frame)
 requireThat(!dispatch(s,directory).pending.length&&summary.end===w.through,'Unsettled sample')
 requireThat(summary.count===s.pageRows&&summary.unique===s.uniqueRows&&s.read===summary.unique&&
  summary.tail.eligible===w.tail.eligible&&equal(summary.overlap,w.overlap),'Coverage disagreement')
 partialTexas(coverage,directory)
 return frame
}
// When the live worker has retained every prior page, verify its drift
// against two independent directory captures. Missing worker history is
// allowed: the directory comparison has its own consecutive-slot gate.
export function compareTexas(previous,frame,reported){
 const a=inspect(previous),b=inspect(frame)
 requireThat(frame.ticks.every((t,i)=>t-previous.ticks[i]===8),'Need consecutive full rotations')
 const persistent=[],changed=[],newFull=[],cleared=[]
 for(const page of b.summary.full){
  if(!a.summary.full.includes(page))newFull.push(page)
  else{
   const identities=f=>f.rows[page-1].map(pair=>JSON.stringify(pair)).sort()
   ;(equal(identities(previous),identities(frame))?persistent:changed).push(page)
  }
 }
 for(const page of a.summary.full)if(!b.summary.full.includes(page))cleared.push(page)
 let appeared=0,absent=0,relocated=0,changedMembership=0
 for(const [id,now] of b.locations){
  const old=a.locations.get(id)
  if(!old)appeared++
  else if(!old.some(page=>now.includes(page)))relocated++
  else if(!equal(old,now))changedMembership++
 }
 for(const id of a.locations.keys())if(!b.locations.has(id))absent++
 if(reported!==undefined)requireThat(typeof reported?.comparable==='boolean','Invalid Texas drift flag')
 if(reported?.comparable===true){
  // Start from per-page sets rather than the worker's identity map.
  // Tail entries/exits include moves within the sample, and repeat
  // membership on both rotations need not involve the same two pages.
  const sets=f=>f.rows.map(rows=>new Set(rows.map(pair=>JSON.stringify(pair))))
  const old=sets(previous),now=sets(frame)
  const difference=(x,y)=>[...x].filter(id=>!y.has(id)).length
  const shared=now.map((page,i)=>[...page].filter(id=>old[i].has(id)))
  const repeated=ids=>{
   const seen=new Set(),duplicates=new Set()
   for(const page of ids)for(const id of page){
    if(seen.has(id))duplicates.add(id)
    seen.add(id)
   }
   return duplicates
  }
  const common=repeated(shared),oldRepeats=repeated(old)
  const nowRepeats=repeated(now)
  const movedRepeated=[...b.locations].filter(([id,locations])=>{
   const prior=a.locations.get(id)
   return prior&&(nowRepeats.has(id)||oldRepeats.has(id))&&!locations.some(n=>prior.includes(n))
  }).length
  const expected={entered:appeared,left:absent,moved:relocated,changedMembership,movedRepeated,
   repeatedBoth:[...nowRepeats].filter(id=>oldRepeats.has(id)).length,
   becameRepeated:[...nowRepeats].filter(id=>a.locations.get(id)?.length===1).length,
   becameSingle:[...oldRepeats].filter(id=>b.locations.get(id)?.length===1).length,
   recurringPages:shared.flatMap((page,i)=>page.some(id=>common.has(id))?[i+1]:[]),
   tailIn:difference(now.at(-1),old.at(-1)),tailOut:difference(old.at(-1),now.at(-1)),
   tailListedDelta:frame.listed-previous.listed}
  for(const [field,value] of Object.entries(expected))
   requireThat(equal(reported[field],value),'Texas drift disagreement: '+field)
 }
 return {persistent,changed,newFull,cleared,appeared,absent,relocated,changedMembership,
  tailDelta:{listed:frame.listed-previous.listed,eligible:b.summary.tail.eligible-a.summary.tail.eligible}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 const [coverage,directory,prior]=process.argv.slice(2)
 if(coverage==='--partial'){
  requireThat(process.argv.length===5,'Expected coverage and directory only')
  console.log(JSON.stringify(partialTexas(read(directory),read(prior))))
 }else{
  const data=read(coverage),frame=texasFrame(data,read(directory))
  const drift=data.find(r=>r.key==='tx').sampleWindow.drift
  const delta=prior?compareTexas(read(prior).frame,frame,drift):undefined
  console.log(JSON.stringify({frame,summary:inspect(frame).summary,delta}))
 }
}
