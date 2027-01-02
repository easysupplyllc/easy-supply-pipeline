import test from 'node:test'
import assert from 'node:assert/strict'
import {portalWindow} from '../scripts/portal-window.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {slots} from '../src/network.js'

const first='2026-12-30T20:47:55.000Z',second='2026-12-30T21:47:55.000Z'
const health=(at,host)=>({host,condition:'current',stale:false,manualHold:false,failures:0,retryAt:null,lastSuccess:at,lastAttempt:at})
const row=(id,due='2027-01-12')=>[id,'Printed Cups','Sample issuer',due,'https://example.org/'+id,1,'','','']
function sample(checked=first){
 const source={key:'ia',checked,read:2,href:'https://bidopportunities.iowa.gov/',status:'updated',health:health(checked,'bidopportunities.iowa.gov')}
 const b={key:'ia',state:'IA',name:'State',initial:false,stale:false,checked,omitted:0,rows:[row('A'),row('B')]}
 const directory={version:1,blocks:[b,{...b,key:'iddop',state:'ID'},{...b,key:'deadlineWI',state:'WI'}]}
 return [jurisdictionReport([source]),directory,[],{sources:[source]},checked]
}
test('actual statewide notices and independent page observations exclude forecasts, index hits and repeats',()=>{
 const a=sample(),r=portalWindow(...a)
 assert.deepEqual(r.confirmed,['IA'])
 assert.deepEqual(r.newPages,['ia'])
 assert.equal(r.byState.IA.buyerLabels,1)
 assert.doesNotMatch(JSON.stringify(r),/example.org|Printed Cups|Sample issuer/)
 a[4]=second
 a[1].blocks[0].rows.reverse()
 const again=portalWindow(...a,r.window)
 assert.deepEqual(again.unchanged,['ia'])
 assert.deepEqual(again.fresh,[])
 a[1].blocks[0].rows[0][0]='X'
 assert.throws(()=>portalWindow(...a,r.window))
 const n=sample(second)
 assert.deepEqual(portalWindow(...n,r.window).changed,[])
 n[1].blocks[0].rows[0][5]=0
 const next=portalWindow(...n,r.window)
 assert.deepEqual(next.fresh,['ia'])
 assert.deepEqual(next.changed,['ia'])
 assert.throws(()=>portalWindow(...a,next.window))
 r.window.pages[0].rows='0'.repeat(64)
 assert.throws(()=>portalWindow(...n,r.window))
})
test('no independent credit for elapsed rows, empty grids or superseded evidence',()=>{
 const a=sample()
 for(const row of a[1].blocks[0].rows)row[3]='2026-12-01'
 const prev=portalWindow(...a)
 assert.equal(prev.reported,1)
 assert.deepEqual(prev.noLiveRows,['IA'])
 assert.deepEqual(prev.confirmed,[])
 const b=sample(second)
 const s=b[3].sources[0]
 s.read=0
 s.health.condition='empty'
 b[0]=jurisdictionReport([s])
 const empty=portalWindow(...b,prev.window)
 assert.deepEqual(empty.heldOrRemoved,['ia'])
 assert.deepEqual(empty.confirmed,[])
})
test('reject hidden loss, wrong issuer and mismatched success evidence',()=>{
 for(const patch of [{lastAttempt:second},{lastSuccess:second},{stale:true},{failures:1},{manualHold:true},
  {retryAt:second},{host:'other.example.org'},{condition:'restricted'}]){
  const a=sample()
  Object.assign(a[3].sources[0].health,patch)
  assert.throws(()=>portalWindow(...a))
 }
 for(const edit of [a=>a[3].sources[0].href='https://example.org/',a=>a[3].sources.push(a[3].sources[0]),
  a=>a[1].blocks[0].rows[1][6]='2026-12-30',a=>a[1].blocks[0].initial=true,a=>a[3].sources[0].read=1]){
  const a=sample()
  edit(a)
  assert.throws(()=>portalWindow(...a))
 }
})
test('SCBO sibling clocks are independent even when the oldest timestamp is unchanged',()=>{
 const slotsSC=slots.filter(b=>b.format==='scmore')
 const obs=slotsSC.map(({key})=>({key,read:1,health:health(first,'scbo.sc.gov')}))
 const group={key:'scmore',url:'https://scbo.sc.gov/online-edition',checked:first,read:obs.length,
  status:'updated',pages:obs.length,refreshed:obs.length,observations:obs,health:health(first,'scbo.sc.gov')}
 const d={version:1,blocks:obs.map(({key})=>({key,name:'SC',state:'SC',initial:false,stale:false,
  checked:first,omitted:0,rows:[row(key)]}))}
 const run=(at,prior)=>portalWindow(jurisdictionReport([group]),d,[group],{sources:[]},at,prior)
 const baseline=run(first)
 assert.deepEqual(baseline.confirmed,['SC'])
 d.blocks[1].checked=second
 assert.throws(()=>run(second,baseline.window))
 obs[1].health=health(second,'scbo.sc.gov')
 group.observations=[...obs].reverse()
 const next=run(second,baseline.window)
 assert.deepEqual(next.fresh,[obs[1].key])
 assert.equal(next.byState.SC.newer,1)
 assert.equal(next.byState.SC.oldest,first)
 group.observations.pop()
 assert.throws(()=>run(second,baseline.window))
})
test('facility-only evidence cannot hide a missing general register, even with a successful expired sibling',()=>{
 const boards=['ma2','madsb'].map(k=>slots.find(b=>b.key===k))
 const sources=boards.map(b=>({key:b.key,status:'updated',checked:first,read:1,pages:1,refreshed:1,
  url:b.site||b.url,health:health(first,new URL(b.url).hostname)}))
 const blocks=boards.map(b=>({key:b.key,state:'MA',name:b.name,initial:false,stale:false,checked:first,
  omitted:0,rows:[['Public notice','State project','Sample issuer','2027-01-06',b.url,0,'','','']]}))
 const run=()=>portalWindow(jurisdictionReport(sources),{version:1,blocks},sources,{sources:[]},first)
 blocks[0].rows[0][3]='2026-12-29'
 const a=run()
 assert.deepEqual(a.confirmed,['MA'])
 assert.deepEqual(a.facilitiesOnly,['MA'])
 assert.deepEqual(a.byState.MA.liveFeeds,['madsb'])
 blocks[0].rows[0][3]='2027-01-15'
 const both=run()
 assert.deepEqual(both.facilitiesOnly,[])
 assert.deepEqual(both.byState.MA.liveFeeds,['ma2','madsb'])
 assert.equal(both.reported,1)
 sources[0].status='failed'
 sources[0].health.stale=true
 assert.deepEqual(run().facilitiesOnly,['MA'])
 blocks[1].rows[0][3]='2026-12-28'
 const elapsed=run()
 assert.deepEqual(elapsed.facilitiesOnly,[])
 assert.deepEqual(elapsed.noLiveRows,['MA'])
 assert.deepEqual(elapsed.byState.MA.liveFeeds,[])
})

test('a failed first visit is still seed-only even after the directory clears its initial flag',()=>{
 const b=slots.find(b=>b.key==='bfutah')
 function capture(t,patch={}){
  const h={...health(t,new URL(b.url).hostname),condition:'deferred',stale:true,nextCheck:'2026-12-31T01:47:00.000Z'}
  const s={key:b.key,status:'failed',read:2,checked:t,url:b.site,pages:1,refreshed:0,health:h}
  const block={key:b.key,state:b.state,name:b.name,initial:false,stale:true,checked:t,omitted:0,rows:[row('A'),row('B','2026-12-22')],...patch}
  const d={version:1,blocks:[block]}
  const r=portalWindow(jurisdictionReport([s]),d,[s],{sources:[]},second)
  assert.equal(r.reported,0)
  assert.equal(r.window.pages.length,0)
  assert.ok(r.gaps.missing.includes('KS'))
  assert.ok(!r.gaps.missing.includes('UT'))
  assert.doesNotMatch(JSON.stringify(r.gaps),/example.org|Printed Cups|Sample issuer/)
  return r.gaps.checks.find(x=>x.key===b.key)
 }
 assert.equal(capture(b.checked).evidence,'seed')
 const x=capture(first)
 assert.equal(x.evidence,'retained')
 assert.equal(x.futureRows,1)
 assert.equal(x.futureFit,1)
 assert.equal(x.nextCheck,'2026-12-31T01:47:00.000Z')
 for(const patch of [{initial:true},{stale:false},{omitted:1},{historyGap:true},{checked:second},
  {state:'KS'},{name:'Other'},{rows:[row('A')]},{rows:[row('A'),row('A')]},{rows:[row('A'),row('B','2027-02-31')]}]){
  const held=capture(first,patch)
  assert.equal(held.evidence,'unknown')
  assert.equal(held.futureFit,undefined)
 }
})

test('a bound ESBD page with no eligible postings cannot hide or inflate its live siblings',async()=>{
 const {detailedCoverage,texasRegisterHash}=await import('../src/network.js')
 const at=Date.UTC(2026,11,20,8),blocks=[],boards=[]
 for(const b of slots.filter(b=>b.format==='tx')){
  const checked=new Date(Date.UTC(2026,11,20,b.slot%8,47,53)).toISOString()
  const number=Number(new URL(b.url).searchParams.get('page')||1)
  const listingKeys=number===27?[]:[[b.key,'Agency']]
  const block={key:b.key,state:'TX',name:b.name,checked,stale:false,initial:false,omitted:0,
   rows:listingKeys.map(([id,buyer])=>[id,'Paving',buyer,'2027-01-11','https://www.txsmartbuy.gov/esbd/'+id,0,'','',''])}
  blocks.push(block)
  boards.push({...b,checked,attempted:checked,listingKeys,items:[],read:listingKeys.length,listed:24,
   pageLinks:{confirmed:number,highest:41},registerSha256:await texasRegisterHash(b.key,block)})
 }
 const coverage=await detailedCoverage(boards,at),report=jurisdictionReport(coverage)
 const run=()=>portalWindow(report,{version:1,blocks},coverage,{sources:[]},new Date(at).toISOString())
 const result=run()
 assert.deepEqual(result.confirmed,['TX'])
 assert.equal(result.byState.TX.notices,39)
 assert.equal(result.byState.TX.pages,39)
 assert.deepEqual(result.filteredPages,['tx27'])
 assert.ok(!result.newPages.includes('tx27'))
 const obs=coverage[0].observations.find(o=>o.page===27)
 for(const patch of [{navigation:false},{read:1},{confirmed:false},{registerSha256:null},
  {registerSha256:'0'.repeat(64)},{identitySha256:'0'.repeat(64)},{health:{...obs.health,condition:'current'}}]){
  const saved={...obs}
  Object.assign(obs,patch)
  assert.throws(run)
  Object.assign(obs,saved)
 }
})

test('separate actual reinstatements from seeds, new pages, expired samples and relabelled old data',()=>{
 const b=slots.find(s=>s.key==='wa')
 const later='2026-12-30T22:47:55.000Z',next='2026-12-30T23:47:55.000Z'
 function run(at,prior,held=false,checked=at,rows=[row('A')]){
  const h=health(checked,new URL(b.url).hostname)
  if(held)Object.assign(h,{condition:'layout',failures:1,stale:true,lastAttempt:at})
  const s={key:b.key,checked,read:rows.length,url:b.url,status:held?'failed':'updated',pages:1,refreshed:held?0:1,health:h}
  const block={key:b.key,state:b.state,name:b.name,checked,rows,initial:false,stale:held,omitted:0}
  return portalWindow(jurisdictionReport([s]),{version:1,blocks:[block]},[s],{sources:[]},at,prior)
 }
 const before=run(first)
 const stale=run(second,before.window,true,first)
 assert.deepEqual(stale.heldOrRemoved,['wa'])
 assert.equal(stale.window.pages.length,0)
 assert.equal(stale.window.held.length,1)
 assert.doesNotMatch(JSON.stringify(stale.window),/Printed Cups|example.org|Sample issuer/)
 assert.throws(()=>run(second,before.window,true,first,[row('B')]))
 assert.throws(()=>run(later,stale.window,true,first,[row('C')]))
 const again=run(later,stale.window,true,first)
 assert.deepEqual(again.confirmed,[])
 assert.deepEqual(again.recovered,[])
 assert.throws(()=>run(next,again.window,false,first))
 assert.throws(()=>run(next,again.window,false,second))
 const current=run(next,again.window)
 assert.deepEqual(current.recovered,[{state:'WA',key:'wa',lastSuccess:first,checked:next,changed:false}])
 assert.deepEqual(current.newPages,[])
 assert.deepEqual(current.fresh,[])
 assert.deepEqual(current.window.held,[])
 assert.deepEqual(current.confirmed,['WA'])
 const edited=run(next,again.window,false,next,[row('B')])
 assert.equal(edited.recovered[0].changed,true)
 const expired=run(next,again.window,false,next,[row('B','2026-12-01')])
 assert.deepEqual(expired.recovered,[])
 assert.deepEqual(expired.noLiveRows,['WA'])
 const seed=run(second,undefined,true,b.checked)
 assert.deepEqual(seed.window.held,[])
 assert.deepEqual(run(next,seed.window).newPages,['wa'])
 stale.window.held[0].checked=second
 assert.throws(()=>run(next,stale.window))
})
test('tenant evidence reconciles public event counts across both projections without crediting legacy checks',()=>{
 const b=slots.find(x=>x.key==='jgStateOfNewMexico')
 const source={key:b.key,status:'updated',checked:first,read:2,matches:1,pages:1,refreshed:1,
  url:b.url,health:health(first,new URL(b.url).hostname)}
 const rows=['NM-1','NM-2'].map((id,n)=>[id,n?'Printed Cups':'Water Pumps',b.name,'2027-01-18',b.url,n,'','2026-12-22','3:00 PM','NM'])
 const block={key:b.key,state:'NM',name:b.name,platform:'JAGGAER',initial:false,stale:false,checked:first,omitted:0,rows}
 const run=(s=source,x=block)=>portalWindow(jurisdictionReport([s]),{version:1,blocks:[x]},[s],{sources:[]},second)
 assert.deepEqual(run().eventGrids,[{key:b.key,status:'pending'}])
 const proof={uniqueEvents:3,repeatedEvents:1,retrieval:'downloaded',validatorBound:false}
 source.portalCapture=proof
 const audit=run()
 assert.deepEqual(audit.eventGrids,[{key:b.key,checked:first,status:'checked',uniqueEvents:3,repeatedEvents:1,
  filtered:1,listed:2,matches:1,retrieval:'downloaded'}])
 assert.equal(audit.byState.NM.buyerLabels,0)
 assert.doesNotMatch(JSON.stringify(audit),/NM-1|Printed Cups|sciquest/)
 for(const patch of [{uniqueEvents:1},{uniqueEvents:null},{repeatedEvents:-1},{uniqueEvents:100},
   {retrieval:'revalidated'},{retrieval:'initial'},{retrieval:'retained'}])
  assert.throws(()=>run({...source,portalCapture:{...proof,...patch}}))
 for(const [field,value] of [[0,'nm-2'],[2,'Another buyer'],[4,b.url+'&id=1'],[5,1],[8,'14:00 AM'],[9,'GA']])
  assert.throws(()=>run(source,{...block,rows:[rows[0].with(field,value),rows[1]]}))
 assert.equal(run({...source,portalCapture:{...proof,retrieval:'revalidated',validatorBound:true}}).eventGrids[0].listed,2)
})
test('state table audits bind receipt, detail reference and match counts to the correct buyer board',()=>{
 for(const key of ['pa','il2','ma2','or2','nv2','nj2']){
  const b=slots.find(x=>x.key===key),pa=key==='pa'
  const source={key,status:'updated',checked:first,read:1,matches:1,pages:1,refreshed:1,
   url:b.url,health:health(first,new URL(b.url).hostname)}
  const url=new URL(pa?'Solicitations.aspx?SID=TEST1':'/bso/external/bidDetail.sda?docId=TEST1&external=true&parentUrl=close',b.url)
  const notice=['TEST1','Printed Tote Bags','Agency','2027-01-18',url.href,1,'','',pa?'Due 1:00 PM':'']
  const run=(row=notice)=>portalWindow(jurisdictionReport([source]),{version:1,blocks:[
   {key,state:b.state,name:b.name,initial:false,stale:false,checked:first,omitted:0,rows:[row]}
  ]},[source],{sources:[]},second)
  assert.equal(run().eventGrids[0].status,'pending')
  source.portalCapture={uniqueEvents:2,repeatedEvents:1,retrieval:'downloaded',validatorBound:false}
  assert.equal(run().eventGrids[0].filtered,1)
  for(const [field,value] of [[0,'TEST2'],[2,''],[4,url.href+'&extra=1'],[4,url.href.replace(url.host,'example.org')],
    [4,url.href+'#test'],[5,0],[8,'Opening 2:00 PM']])assert.throws(()=>run(notice.with(field,value)),undefined,key)
 }
})
test('Vermont close and Nebraska opening audits bind the printed event and route separately',()=>{
 for(const key of ['vt','neb']){
  const b=slots.find(x=>x.key===key),vt=key==='vt'
  const source={key,status:'updated',checked:first,read:1,matches:1,pages:1,refreshed:1,
   url:b.url,health:health(first,new URL(b.url).hostname)}
  const url=new URL(vt?'BidPreview.aspx?BidID=123':'/materiel/purchasing/test.html',b.url).href
  const notice=[vt?'VT-123':'NE-1',(vt?'':'Bid opening 2027-01-18 · ')+'Printed Tote Bags',
   'Agency',vt?'2027-01-18':'',url,1,'','2026-12-22',vt?'1:00 PM':'']
  const run=(row=notice)=>portalWindow(jurisdictionReport([source]),{version:1,blocks:[
   {key,state:b.state,name:b.name,initial:false,stale:false,checked:first,omitted:0,rows:[row]}
  ]},[source],{sources:[]},second).eventGrids[0]
  assert.equal(run().status,'pending')
  source.portalCapture={uniqueEvents:2,repeatedEvents:1,retrieval:'downloaded',validatorBound:false}
  assert.equal(run().filtered,1)
  for(const [field,value] of [[2,''],[4,url+'?extra=1'],[4,url.replace(b.url.split('/')[2],'example.org')],
    [7,''],[8,'13:01 AM'],[3,vt?'':'2027-01-18'],vt?[0,'VT-124']:[1,'Bid opening 2027-02-29 · Test']])
   assert.throws(()=>run(notice.with(field,value)),undefined,key)
  source.portalCapture.repeatedEvents=vt?49:499
  assert.throws(()=>run())
 }
})
