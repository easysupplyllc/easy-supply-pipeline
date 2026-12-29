import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {slots,dueAt,detailedCoverage,texasRegisterHash} from '../src/network.js'
import {texasWindow} from '../scripts/texas-window.mjs'

const hour=3600000,tick=Date.UTC(2026,11,27,14)/hour
const boards=slots.filter(b=>b.format==='tx')
const due=boards.filter(b=>dueAt(b,tick))
const page=b=>Number(new URL(b.url).searchParams.get('page')||1)
const [a,b,c,d,e]=due
async function capture(end,{legacy,late,hold,edit,validated=[]}={}){
 const blocks=[]
 const data=await Promise.all(boards.map(async board=>{
  const slot=end-(end-board.slot%8+8)%8-(late===board?8:0)
  const checked=new Date(slot*hour+47*60000+53000).toISOString()
  const rows=['shared',board.key].map(id=>[id,'private label','buyer','2027-01-01','https://example.org/'+id,0,'','2026-12-01',''])
  rows.push(['old','prior','buyer','','',0,'2026-12-25'])
  edit?.(board,rows)
  const block={key:board.key,state:'TX',checked,initial:false,stale:false,omitted:0,rows}
  blocks.push(block)
  const listingKeys=rows.filter(r=>!r[6]).map(r=>[r[0],r[2]])
  return {...board,checked,attempted:checked,read:listingKeys.length,listed:12,listingKeys,items:[],
   manualHold:hold===board,unchanged:validated.includes(board),pageLinks:{confirmed:page(board),highest:41},
   registerSha256:board===legacy?undefined:await texasRegisterHash(board.key,block)}
 }))
 return [await detailedCoverage(data.reverse(),(end+1)*hour),{blocks:blocks.reverse()}]
}
test('only the due cohort earns metadata changes, scoped to the same page, code and agency',async()=>{
 const prior=texasWindow(...await capture(tick-1,{legacy:e,edit:(board,rows)=>{
  if(board===a)rows[0][8]='09:00'
 }})).window
 const args=await capture(tick,{validated:[b],edit:(board,rows)=>{
  if(board===a){
   Object.assign(rows[0],{1:'revised',3:'2027-02-01',4:'https://example.org/new',5:1,7:'2026-12-15',8:'10:00'})
   rows[1][3]='2027-02-02'
  }
  if(board===c)rows[0][2]='other buyer'
  if(board===d){rows[1][6]='2026-12-26';rows[2][6]=''}
  rows[2][1]='removed title'
  rows.reverse()
 }})
 const result=texasWindow(...args,prior)
 assert.equal(result.status,'adjacent')
 assert.equal(result.witnessed,40)
 assert.deepEqual(result.seeded,[page(e)])
 assert.equal(result.compared.length,4)
 const find=board=>result.compared.find(r=>r.page===page(board))
 assert.deepEqual(find(a),{page:page(a),retrieval:'downloaded',shared:2,entered:0,left:0,changed:2,
  changes:{title:1,due:2,link:1,fit:1,posted:1,clock:1}})
 assert.deepEqual(find(b),{page:page(b),retrieval:'revalidated',shared:2,entered:0,left:0,changed:0,changes:{}})
 for(const x of [c,d])assert.deepEqual(find(x),{page:page(x),retrieval:'downloaded',shared:1,entered:1,left:1,changed:0,changes:{}})
 assert.doesNotMatch(gunzipSync(Buffer.from(result.window.gzip,'base64')).toString(),/buyer|example.org|private label|revised|2027-02/)
 assert.deepEqual(texasWindow(...args,result.window).compared,[])
 const gap=texasWindow(...await capture(tick+2),result.window)
 assert.equal(gap.status,'skipped interval')
 assert.equal(gap.compared.length,0)
})
test('Texas metadata needs a settled full sample, exact registers and consistent 304s',async()=>{
 const prior=texasWindow(...await capture(tick-1)).window
 for(const issue of [{late:a},{hold:a}]){
  const args=await capture(tick,issue)
  const registered=args[0][0].sampleWindow.registerPages
  assert.equal(registered.includes(page(a)),false)
  assert.equal(registered.length,39)
  const result=texasWindow(...args,prior)
  assert.deepEqual(result.window,prior)
  assert.deepEqual(result.compared,[])
 }
 const change=target=>(board,rows)=>{if(board===target)rows[0][3]='2027-01-09'}
 for(const [issue,error] of [[{validated:[a],edit:change(a)},/304/],
  [{edit:change(boards.find(x=>!due.includes(x)))},/Unscheduled/]]){
  const args=await capture(tick,issue)
  assert.throws(()=>texasWindow(...args,prior),error)
 }
 const args=await capture(tick)
 assert.throws(()=>texasWindow(...args,{...prior,digest:'bad'}),/checkpoint/)
 args[0][0].sampleWindow.registerPages.pop()
 assert.throws(()=>texasWindow(...args,prior),/checkpoint/)
 args[1].blocks[0].rows[0][4]='https://example.org/stale'
 assert.throws(()=>texasWindow(...args,prior),/metadata/)
})

test('all eight cohorts compare once per rotation and never reuse an unwitnessed download',async()=>{
 const legacy=texasWindow(...await capture(tick-1,{legacy:a})).window
 const bad=await capture(tick,{validated:[a]})
 assert.throws(()=>texasWindow(...bad,legacy),/No prior/)
 let prior=legacy
 const counts=new Map()
 for(let end=tick;end<tick+16;end++){
  const args=await capture(end)
  const result=texasWindow(...args,prior)
  for(const item of result.compared){
   assert.equal(item.changed,0)
   assert.equal(item.shared,2)
   counts.set(item.page,(counts.get(item.page)||0)+1)
  }
  prior=result.window
 }
 for(const board of boards)assert.equal(counts.get(page(board)),board===a?1:2)
})

test('one complete witnessed rotation distinguishes disjoint moves, overlap, and conflicting copies',async()=>{
 const moved='private moved',overlap='private overlap'
 const old=[1,2],next=[20,40]
 const frame=end=>capture(end,{edit:(board,rows)=>{
  const n=page(board),fresh=end-(end-board.slot%8+8)%8>=tick
  const append=(id,date,buyer='agency')=>rows.push([id,fresh?'changed':'prior',buyer,date,'',0,''])
  if((fresh?next:old).includes(n))append(moved,n===2?'2027-02-02':fresh?'2027-02-04':'2027-02-01')
  if((fresh?[2,3]:old).includes(n))append(overlap,fresh?'2027-03-01':'2027-02-01')
  if(n===4)append(moved,'2027-02-15','other buyer')
  if(n===5)append(fresh?'arrived':'gone','')
  if(n===6&&fresh)rows[0][3]='2027-01-15'
  rows.reverse()
 }})
 let prior=texasWindow(...await frame(tick-1)).window
 const from=prior.through
 for(let end=tick;end<tick+8;end++){
  const args=await frame(end)
  const result=texasWindow(...args,prior)
  const replay=texasWindow(...args,result.window)
  assert.equal(replay.rotation,undefined)
  assert.deepEqual(replay.window,result.window)
  if(end<tick+7){
   assert.equal(result.rotation,undefined)
   assert.equal(result.window.origin.through,from)
   assert.equal(result.window.origin.origin,undefined)
  }else{
   const {rotation:r}=result
   assert.equal(r.from,from)
   assert.equal(r.through,result.through)
   assert.deepEqual([r.entered,r.left,r.movedRepeated],[1,1,1])
   assert.deepEqual(r.moved,{identities:1,changed:1,conflicted:1,changes:{title:1},conflicts:{due:1}})
   assert.deepEqual(r.overlap,{identities:1,changed:1,conflicted:0,changes:{title:1,due:1},conflicts:{}})
   assert.deepEqual(r.stable,{identities:42,changed:1,conflicted:1,changes:{title:1},conflicts:{due:1}})
   assert.doesNotMatch(JSON.stringify(r),/private|agency|2027-/)
   assert.equal(result.window.origin,undefined)
   const drift={comparable:true,entered:1,left:1,moved:1,movedRepeated:1,changedMembership:1,becameRepeated:0,becameSingle:0,repeatedBoth:3}
   args[0][0].sampleWindow.drift=drift
   assert.deepEqual(texasWindow(...args,prior).rotation,r)
   drift.movedRepeated=0
   assert.throws(()=>texasWindow(...args,prior),/checkpoint/)
  }
  prior=result.window
 }
})

test('a held, missed or legacy cohort cannot complete an earlier movement comparison',async()=>{
 const start=texasWindow(...await capture(tick-1)).window
 const seeded=texasWindow(...await capture(tick),start).window
 const next=boards.filter(b=>dueAt(b,tick+1))
 const held=texasWindow(...await capture(tick+1,{hold:next[0]}),seeded)
 assert.equal(held.status,'incomplete')
 assert.equal(held.rotation,undefined)
 const skipped=texasWindow(...await capture(tick+2),held.window)
 assert.equal(skipped.window.origin,undefined)
 const legacy=texasWindow(...await capture(tick+1,{legacy:next[0]}),seeded)
 assert.equal(legacy.window.origin,undefined)
 let prior=legacy.window
 for(let end=tick+2;end<=tick+9;end++){
  const out=texasWindow(...await capture(end,{legacy:end<tick+9?next[0]:undefined}),prior)
  assert.equal(out.rotation,undefined)
  assert.equal(out.window.origin,undefined)
  prior=out.window
 }
 const tampered=structuredClone(seeded)
 tampered.origin.through=seeded.through
 const args=await capture(tick+1)
 assert.throws(()=>texasWindow(...args,tampered),/checkpoint/)
})

test('mixed 304s distinguish new, persistent, changed and cleared disagreements over two rotations',async()=>{
 const frame=end=>capture(end,{validated:boards.filter(board=>page(board)===1),edit:(board,rows)=>{
  const n=page(board),slot=end-(end-board.slot%8+8)%8
  const phase=Math.floor((slot-tick+8)/8)
  // Page 1 is revalidated throughout. Removed copies remain in the
  // directory but cannot sustain a conflict or imply a field edit.
  const add=(id,value,removed=false)=>rows.push([id,'label','office',value,'',0,removed?'2026-12-26':''])
  if(n<=2){
   add('clear',n===1?'A':'B',n===2&&phase>0)
   add('new',n===1||!phase?'A':'B')
   add('sets',n===1?'A':['B','C','A'][phase])
  }
  if(n===3||n===4)add('swap',(n===3)!==!!phase?'X':'Y')
  if(([5,6,7][phase]===n)||([8,9,10][phase]===n))add('move',n<8?'A':['B','B','C'][phase])
  if(n===11||n===12)add('drop',n===11?'A':'B',phase>0)
  if(n===13||n===14)add('appear',n===13?'A':'B',phase===0)
 }})
 let prior=texasWindow(...await frame(tick-1)).window
 const rotations=[]
 let conditional=0
 for(let end=tick;end<tick+16;end++){
  const result=texasWindow(...await frame(end),prior)
  conditional+=result.compared.filter(row=>row.retrieval==='revalidated').length
  if(result.rotation)rotations.push(result.rotation)
  prior=result.window
 }
 assert.equal(conditional,2)
 assert.equal(rotations.length,2)
 const [first,second]=rotations
 assert.equal(first.through,second.from)
 assert.deepEqual(first.conflictTransitions,{
  entered:{due:1},left:{due:1},moved:{persistent:{due:1}},overlap:{cleared:{due:1}},
  stable:{opened:{due:1},revised:{due:1},persistent:{due:1}}})
 assert.deepEqual(second.conflictTransitions,{
  entered:{},left:{},moved:{revised:{due:1}},overlap:{},
  stable:{persistent:{due:3},cleared:{due:1}}})
 for(const r of rotations){
  for(const bucket of [r.stable,r.moved,r.overlap])assert.equal(bucket.changed,0)
  assert.doesNotMatch(JSON.stringify(r),/office|appear|2026-12-26/)
 }
})

test('a complete capture gap resets field credit before restored mixed cohorts and buyer changes',async()=>{
 const restore=tick+9
 const frame=end=>capture(end,{validated:boards.filter(board=>page(board)%2===0),edit:(board,rows)=>{
  const refreshed=end-(end-board.slot%8+8)%8>=restore
  const n=page(board)
  if(n<=2){
   if(n===1&&refreshed)rows[0][3]='2027-01-03'
   rows.push(['private swap','same',n===1&&refreshed?'new buyer':'old buyer','2027-01-05','',0,''])
   rows.push(['settle','same','agency',n===1&&!refreshed?'2027-02-01':'2027-02-02','',0,''])
  }
  if(n===3&&refreshed)rows[1][1]='edited'
 }})
 const first=texasWindow(...await frame(tick-1)).window
 const started=texasWindow(...await frame(tick),first).window
 const gap=texasWindow(...await frame(restore-1),started)
 assert.equal(gap.status,'skipped interval')
 assert.equal(gap.compared.length,0)
 assert.equal(gap.window.origin,undefined)
 let prior=gap.window,total=0,conditional=0
 for(let end=restore;end<restore+8;end++){
  const result=texasWindow(...await frame(end),prior)
  total+=result.compared.length
  conditional+=result.compared.filter(r=>r.retrieval==='revalidated').length
  if(end<restore+7)assert.equal(result.rotation,undefined)
  else{
   const r=result.rotation
   assert.equal(r.from,gap.window.through)
   assert.deepEqual([r.entered,r.left,r.becameSingle],[1,0,1])
   assert.deepEqual(r.editedCopies,{agreed:{title:1},disputed:{due:1},resolved:{due:1}})
   assert.equal(r.stable.changed,1)
   assert.equal(r.stable.conflicted,2)
   assert.doesNotMatch(JSON.stringify(r),/buyer|private|agency|2027-/)
  }
  prior=result.window
 }
 assert.deepEqual([total,conditional],[40,20])
})

test('newly visible Texas times are evidence gains, never edits or disagreement with an untimed copy',async()=>{
 const frame=end=>capture(end,{edit:(board,rows)=>{
  const n=page(board),slot=end-(end-board.slot%8+8)%8
  const phase=Math.floor((slot-tick+8)/8)
  const add=(id,clock)=>rows.push([id,'sample','owner','2027-01-03','',0,'','2026-12-18',clock])
  if(n===1){
   add('gains',['','00:00','14:00'][phase])
   add('loses',['14:00','','12:00'][phase])
   add('partial','12:00')
   add('dispute','11:00')
  }
  if(n===2){
   add('partial',phase?'13:00':'')
   if(!phase)rows.at(-1).pop()
   add('dispute',['11:00','14:00',''][phase])
  }
  if(n===3)add('partial','')
  if([4,5,6][phase]===n)add('moves',['','09:00','10:00'][phase])
  if(n===7||n===8)add(phase?'new':'old',n===7?'12:00':'')
 }})
 let previous=texasWindow(...await frame(tick-1)).window
 const rotations=[],paired=[]
 for(let end=tick;end<tick+16;end++){
  const result=texasWindow(...await frame(end),previous)
  previous=result.window
  paired.push(...result.compared.filter(r=>r.page===1))
  if(result.rotation)rotations.push(result.rotation)
 }
 assert.equal(paired[0].changed,0)
 assert.deepEqual(paired[0].clockCoverage,{gained:1,lost:1})
 assert.equal(paired[1].changed,1)
 assert.deepEqual(paired[1].changes,{clock:1})
 assert.deepEqual(paired[1].clockCoverage,{gained:1,lost:0})
 const [first,second]=rotations
 assert.deepEqual(first.stable.changes,{})
 assert.deepEqual(first.moved.changes,{})
 assert.deepEqual(first.conflictTransitions.stable,{opened:{clock:1}})
 assert.deepEqual(first.editedCopies,{agreed:{},disputed:{clock:1},resolved:{}})
 assert.deepEqual(first.clockCoverage,{gained:2,lost:1,partial:1,paired:1})
 assert.deepEqual(first.conflictTransitions.entered,{})
 assert.deepEqual(first.conflictTransitions.left,{})
 assert.deepEqual(second.clockCoverage,{gained:1,lost:0,partial:3,paired:2})
 assert.deepEqual(second.stable.changes,{clock:1})
 assert.deepEqual(second.moved.changes,{clock:1})
 assert.deepEqual(second.conflictTransitions.stable,{})
 assert.deepEqual(second.editedCopies,{agreed:{clock:1},disputed:{},resolved:{}})
 assert.doesNotMatch(JSON.stringify(rotations),/owner|partial copy|14:00|11:00/)
})

test('a changed day never creates a clock conflict or clears a timed disagreement across routes',async()=>{
 const frame=end=>capture(end,{edit:(board,rows)=>{
  const fresh=end-(end-board.slot%8+8)%8>=tick,n=page(board)
  const add=(id,day,time,fit=0)=>rows.push([id,'sample','office',day,'',fit,'','',time])
  const day='2027-01-03',later='2027-01-04'
  if(n<=2){
   add('split',n===1?day:later,n===1?'00:00':'13:00')
   add('revision',fresh?later:day,n===1||fresh?'00:00':'13:00',n===1?1:0)
   add('no date','',n===1?'09:00':'12:00')
   if(fresh)add('entered',n===1?day:later,n===1?'00:00':'13:00')
  }
  if(n===(fresh?4:3))add('new day',fresh?later:day,fresh?'12:00':'00:00')
  if((fresh?[8,9,10]:[5,6,7]).includes(n))
   add('partial move',day,n%3===2?'00:00':n%3===0?'13:00':'',Number(n%3===2))
 }})
 let previous=texasWindow(...await frame(tick-1)).window,r
 for(let end=tick;end<tick+8;end++){
  const out=texasWindow(...await frame(end),previous)
  previous=out.window
  r=out.rotation
 }
 assert.deepEqual(r.conflictTransitions.stable,{persistent:{due:1,fit:1}})
 assert.deepEqual(r.conflictTransitions.entered,{due:1})
 assert.deepEqual(r.moved.changes,{due:1})
 assert.deepEqual(r.editedCopies,{agreed:{due:1},disputed:{},resolved:{}})
 assert.deepEqual(r.clockCoverage,{gained:0,lost:0,partial:1,paired:0,unpairedDay:4})
 assert.deepEqual(r.datedClockConflicts,{before:2,after:1,shared:1,moved:1,partial:1})
 assert.doesNotMatch(JSON.stringify(r),/office|sample|00:00|2027-/)
})

function editClockRoutes(n,fresh,rows){
 const day='2027-01-03',other='2027-01-04',href='https://example.org/detail'
 const add=(id,fit,time,date=day,link=href)=>rows.push([id,'sample','office',date,link,fit,'','',time])
 for(const id of ['move','screen','time','legacy','url','date','gone']){
  if(n===1&&!(fresh&&id==='gone'))
   add(id,1,'11:00',fresh&&id==='date'?other:day,href+'-match')
  if(!fresh&&n===2)add(id,0,'00:00')
  if(fresh&&n===3&&id!=='gone'){
   add(id,Number(id==='screen'),id==='time'?'09:00':id==='legacy'?'':'00:00',
    id==='date'?other:day,id==='url'?'':href)
   if(id==='legacy')rows.at(-1).pop()
  }
 }
 // A second copy on the old page can change screens while the
 // original off-filter observation moves intact to another page.
 if(fresh&&n===2)add('move',1,'11:00')
 if(n===4)add('move',0,'')
 if(n===5||n===6||n===7){
  add('multiple',Number(n===5),n===5?'11:00':'00:00')
  add('competing fits',Number(n!==7),n===5?'11:00':'00:00')
  add('no link',Number(n===5),n===5?'11:00':n===6?'00:00':'',day,'')
 }
}
test('a full Texas rotation distinguishes lost links from changed screening on the only timed off-filter copy',async()=>{
 const frame=(end,hold)=>capture(end,{hold,validated:boards.filter(board=>page(board)>=4),edit:(board,rows)=>{
  const fresh=end-(end-board.slot%8+8)%8>=tick
  editClockRoutes(page(board),fresh,rows)
 }})
 let prior=texasWindow(...await frame(tick-1)).window
 for(let end=tick;end<tick+8;end++){
  if(end===tick+7){
   const failed=texasWindow(...await frame(end,boards.find(b=>dueAt(b,end))),prior)
   assert.equal(failed.status,'incomplete')
   assert.equal(failed.rotation,undefined)
   assert.deepEqual(failed.window,prior)
  }
  const result=texasWindow(...await frame(end),prior)
  prior=result.window
  if(end<tick+7){assert.equal(result.rotation,undefined);continue}
  assert.deepEqual(result.rotation.nonFitClockRoutes,{before:7,after:3,retained:1,
   changedTime:1,nowFitOnly:1,untimed:1,routeAbsent:1,dayAbsent:1,identityAbsent:1})
  assert.doesNotMatch(JSON.stringify(result.rotation),/office|sample|example\.org|00:00|2027-/)
 }
})

test('a failed Texas page isolates adjacent page checks without advancing a full checkpoint',async()=>{
 const prior=texasWindow(...await capture(tick-1)).window
 const edit=target=>(board,rows)=>{if(board===target)rows[0][1]='new private title'}
 const args=await capture(tick,{hold:a,validated:[c],edit:edit(b)})
 const r=texasWindow(...args,prior)
 assert.deepEqual(r.window,prior)
 assert.deepEqual(r.compared,[])
 assert.equal(r.rotation,undefined)
 assert.deepEqual(r.isolated.map(x=>x.page),[b,c,d,e].map(page).sort((x,y)=>x-y))
 assert.deepEqual(r.isolated.find(x=>x.page===page(b)).changes,{title:1})
 assert.equal(r.isolated.find(x=>x.page===page(c)).retrieval,'revalidated')
 assert.doesNotMatch(JSON.stringify(r.isolated),/buyer|private|example/)
 assert.equal(texasWindow(...args).isolated,undefined)
 assert.equal(texasWindow(...args,texasWindow(...await capture(tick-2)).window).isolated,undefined)
 const broken=await capture(tick,{late:a,validated:[c],edit:edit(c)})
 assert.throws(()=>texasWindow(...broken,prior),/304/)
 const restored=texasWindow(...await capture(tick),r.window)
 assert.equal(restored.compared.length,5)
 assert.equal(restored.isolated,undefined)
})

test('a prolonged outage compares only the current cohort with their preceding verified slot, never bridging rotation credit',async()=>{
 const prior=texasWindow(...await capture(tick-3,{legacy:b})).window
 const held=boards.find(board=>dueAt(board,tick-1))
 const edit=target=>(board,rows)=>{if(board===target)rows[0][1]='private change'}
 const args=await capture(tick,{hold:held,validated:[c],edit:edit(a)})
 const result=texasWindow(...args,prior)
 assert.equal(result.status,'incomplete')
 assert.deepEqual(result.window,prior)
 assert.deepEqual(result.compared,[])
 assert.equal(result.isolated,undefined)
 assert.equal(result.rotation,undefined)
 assert.deepEqual(result.slotPairs.map(r=>r.page),[a,c,d,e].map(page).sort((x,y)=>x-y))
 assert.deepEqual(result.slotPairs.find(r=>r.page===page(a)).changes,{title:1})
 assert.doesNotMatch(JSON.stringify(result.slotPairs),/private|buyer|example/)
 const last=texasWindow(...args,texasWindow(...await capture(tick-8)).window)
 assert.equal(last.slotPairs.length,5)
 assert.equal(texasWindow(...args,texasWindow(...await capture(tick-9)).window).slotPairs,undefined)
 const missing=texasWindow(...await capture(tick,{late:a}),prior)
 assert.ok(missing.slotPairs.every(r=>r.page!==page(a)))
 const broken=await capture(tick,{hold:held,validated:[c],edit:edit(c)})
 assert.throws(()=>texasWindow(...broken,prior),/304/)
 const back=texasWindow(...await capture(tick+1),result.window)
 assert.equal(back.status,'skipped interval')
 assert.equal(back.window.origin,undefined)
 assert.equal(back.rotation,undefined)
})
