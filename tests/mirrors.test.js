import test from 'node:test'
import assert from 'node:assert/strict'
import {plan} from '../src/work.js'
import {deadlineSources} from '../public/markets.js'
import {prepare} from '../public/trades.js'
import {parseBoard} from '../src/boards.js'
import {combine,slots} from '../src/network.js'
const at='2026-12-20T16:00:00.000Z'
const item={state:'NY',id:'ABC123',buyer:'First County',kind:'Solicitation',due:'2027-01-12',label:'Paper towels',groups:['Bulk supplies'],href:'https://first.example.org/bids.aspx?bidID=1'}
const index={...item,buyer:'New York · verify issuer',href:'https://example.org/index'}
const other={...item,buyer:'Second County',href:'https://second.example.org/bids.aspx?bidID=2'}
const feed=(key,items)=>({key,items,status:'updated'})
const jobs=async (primary,secondary,records=[])=>(await plan([feed('board',primary),feed('gc',secondary)],{records:[]},[],records,at)).jobs
const block=(items,platform)=>({platform,checked:at,state:'NY',rows:items.map(i=>[i.id,i.label,i.buyer,i.due,i.href,1,'','',''])})
const rows=(a,b)=>prepare({tracker:[],blocks:[block(b,'GovernmentContracts.us'),block(a)]},new Date(at))
test('a mirror cannot choose between two buyers, inherit a pass or hide a conflicting lot',async()=>{
 const project={agency:'First County, NY',code:item.id,id:'ES-900',stage:'No bid',links:[{url:item.href}],due:item.due}
 const list=await jobs([item,other],[index],[project])
 const conflict=list.find(j=>j.feed==='gc')
 assert.equal(conflict.type,'verify date')
 assert.equal(conflict.project,undefined)
 assert.match(conflict.note,/Conflicting/)
 assert.equal(rows([item,other],[index]).length,3)
 const lot={...item,label:'Paper towels (Lot 2)'}
 assert.equal((await jobs([lot],[{...index,label:'Paper towels (Lot 1)'}])).length,2)
 assert.equal(rows([lot],[index]).length,2)
 assert.equal((await jobs([item,{...other,label:'Paper bags'}],[index])).length,2)
 assert.equal(rows([item,{...other,label:'Paper bags'}],[index]).length,2)
})
test('cancellation and date conflicts survive, exact mirrors and year discrepancies avoid duplicate screening',async()=>{
 const moved={...index,due:'2027-01-13'}
 const cancel={...index,label:'Cancelled Paper towels'}
 assert.equal((await jobs([item],[moved])).length,2)
 assert.equal(rows([item],[cancel]).find(r=>r.url===index.href).phase,'Verify date')
 assert.equal((await jobs([item],[cancel])).find(j=>j.feed==='gc').type,'verify date')
 assert.equal((await jobs([{...item,label:'Withdrawn Paper towels'}],[index])).length,2)
 assert.equal((await jobs([item],[index])).length,1)
 const a={...item,label:'Plastic Can Liners FY2027'},b={...index,label:'Plastic Can Liners FY2025 (ABC123)'}
 const list=await jobs([a],[b])
 assert.equal(list.length,1)
 assert.equal(list[0].yearCheck.href,index.href)
 assert.equal(list[0].label,a.label)
 assert.equal(list[0].key,(await jobs([a],[]))[0].key)
})
test('keep distinct rounds, states and changed dates through index parsing, merge and work',async()=>{
 const b=slots.find(x=>x.format==='gc')
 const row=(n,lot,day,state='Texas')=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+n+'.htm">Trash Bags (Round '+lot+') (ABC123)</a><strong>'+state+'</strong>Posted:</span> 12/20/2026< Due:</span> 01/'+day+'/2027<'
 const data=parseBoard(b,row(1,1,5)+row(2,2,5)+row(3,1,6)+row(4,1,5,'Florida')+row(5,2,5))
 assert.equal(data.items.length,4)
 const [s]=combine([{...b,...data},{...b,...data}],Date.parse(at))
 assert.equal(s.items.length,4)
 assert.equal((await jobs([],s.items)).length,4)
})
test('a dated UPDATED hit supersedes only the older matching index task, leaving both directory references',()=>{
 const board=slots.find(x=>x.format==='gc')
 const a={...index,posted:'2026-11-12'}
 const b={...index,href:'https://example.org/updated',label:'Paper towels - UPDATED (ABC123)',posted:'2026-11-19'}
 const get=items=>combine([{...board,items}],Date.parse(at))[0].items
 assert.deepEqual(get([b,a]),[b])
 assert.deepEqual(get([a,b]),[b])
 assert.equal(rows([],[a,b]).length,2)
 for(const change of [{due:'2027-01-13'},{state:'TX'},{posted:'2026-11-19'},{posted:null},{label:'Paper towels Lot 2'},{label:'Paper towels cancelled'}])
  assert.equal(get([{...a,...change},b]).length,2)
})
test('numbered supplements survive same-day rotation drift and form one review with stable evidence',async()=>{
 const b=slots.find(x=>x.format==='gc')
 const row=(n,extra,subject='Trash bags',day='05')=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+n+'.htm">'+subject+' (ABC123'+extra+')</a><strong>Texas</strong>Posted:</span> 12/20/2026< Due:</span> 01/'+day+'/2027<'
 const a=row(1,''),one=row(2,' Addendum 1'),two=row(3,' Addendum 2'),alt=row(4,' Addendum 2')
 const read=(...pages)=>combine(pages.map(html=>({...b,...parseBoard(b,html)})),Date.parse(at))[0].items
 const first=read(a+one,two+one)
 assert.equal(first.length,1)
 assert.deepEqual(first,read(two,one+a))
 assert.equal(first[0].indexVersions.length,3)
 const [job]=await jobs([],first)
 assert.equal(job.type,'verify date')
 assert.equal(job.indexVersions.length,3)
 assert.equal(job.key,(await jobs([],read(two+one+a)))[0].key)
 assert.notEqual(job.key,(await jobs([],read(a+two)))[0].key)
 assert.equal(read(a+two+alt)[0].indexVersions.length,3)
 assert.equal(read(a+one+row(5,' Addendum 1','Trash bags Lot 2')+row(6,' Addendum 1','Trash bags','06')).length,3)
 const parsed=parseBoard(b,a+one+two).items
 assert.equal(rows([],parsed).length,3)
 const gone={...parsed[1],href:'https://example.org/gone'}
 const [combined]=combine([{...b,items:parsed,missing:{items:[...parsed,gone]}}],Date.parse(at))
 assert.deepEqual(combined.missing.items,[gone])
 const primary={...parsed[0],buyer:'County',label:'Trash bags',href:item.href}
 const list=await jobs([primary],parsed.slice(1,2))
 assert.equal(list.length,2)
 assert.equal(list.find(x=>x.feed==='gc').type,'verify date')
 const prior={agency:'County, TX',code:'ABC123',stage:'No bid',id:'ES-998',due:'2027-01-05'}
 assert.equal((await jobs([],first,[prior]))[0].project,undefined)
})
test('JCPS review keeps the district date and links superseded dates and addenda once',async()=>{
 const id='JCPS-1000',label=id+' Custodial supplies'
 const primary={...item,id,label,state:'KY',href:'https://example.org/bids#'+id}
 const older={...index,id,label,state:'KY',buyer:'Kentucky · verify issuer',due:'2027-01-05'}
 const extra={...older,label:'ADDENDUM #1: '+label,href:'https://example.org/add',due:item.due}
 const run=(items,status='updated',receipts={})=>plan([{...feed('kyjcps',[primary]),status},feed('gc',items)],{records:[]},[],[],at,receipts)
 const [j]= (await run([older,extra])).jobs
 assert.equal(j.feed,'kyjcps')
 assert.equal(j.due,item.due)
 assert.equal(j.indexChecks.length,2)
 assert.equal((await run([extra,older])).jobs[0].key,j.key)
 assert.equal((await run([older,extra],'updated',{[j.key]:'2026-12-21T00:00:00Z'})).total,0)
 assert.equal((await run([older,extra],'failed')).total,3)
 for(const change of [{label:label+' Lot 1'},{label:'Canceled '+label},{buyer:'Maryland · verify issuer',state:'MD'}])
  assert.equal((await run([{...older,...change},extra])).total,2)
})
test('Indiana project rechecks group only behind a unique exact state observation',async()=>{
 const id='000900000001234',label='00090 DOR PAPER BAGS'
 const primary={...item,id,label,buyer:'Revenue',href:'https://example.org/shared'}
 const project={id:'ES-999',links:[{url:primary.href}],code:id,agency:'Indiana DOR',stage:'Research hold',due:item.due+'T12:00'}
 const a={...index,id,label:label+' ('+id+')',state:'IN',buyer:'Indiana · verify issuer'}
 const b={...a,label:'PAPER BAGS ('+id+')',due:'2027-01-05',href:'https://example.org/old'}
 const current={checked:at,pages:1,refreshed:1,health:{condition:'current',lastAttempt:at,lastSuccess:at,failures:0,stale:false}}
 const run=async (items,observation=current)=>(await plan([{...feed('in',items),...observation},{...feed('gc',[a,b]),changes:[{at,revised:[id],added:[]}]}],{records:[]},[],[project],at)).jobs
 const list=await run([primary])
 assert.equal(list.length,1)
 assert.equal(list[0].project,project.id)
 assert.equal(list[0].due,item.due)
 assert.equal(list[0].indexChecks[0].due,b.due)
 assert.equal(list[0].indexChecks[0].indexEvidence.codeObservedAt,at)
 for(const observation of [{},{...current,refreshed:0},{...current,health:{...current.health,lastSuccess:null}}]){
  const independent=await run([primary],observation)
  assert.equal(independent.length,2)
  assert.ok(independent.every(j=>j.feed==='gc'&&!j.indexChecks))
 }
 assert.equal((await run([])).length,2)
})
test('separate index observation drift from content across pages without carrying receipts',async()=>{
 const b=slots.find(x=>x.format==='gc')
 const run=async (page,when,patch={},receipts={})=>{
  const changes=when?[{at:when,revised:[index.id],added:[]}]:[]
  const sources=combine([{...b,key:page,items:[{...index,...patch}],changes}],Date.parse(at))
  return (await plan(sources,{records:[]},[],[],at,receipts)).jobs
 }
 const earlier='2026-12-20T07:47:55.000Z'
 const [before]=await run('gc1',earlier)
 const [after]=await run('gc2',at,{}, {[before.key]:'2026-12-21T00:00:00Z'})
 assert.equal(after.indexEvidence.content,before.indexEvidence.content)
 assert.equal(after.indexEvidence.page,'gc2')
 assert.equal(after.indexEvidence.codeObservedAt,at)
 assert.notEqual(before.key,after.key)
 assert.equal((await run('gc9',at))[0].key,after.key)
 const [expired]=await run('gc1',null)
 assert.equal(expired.indexEvidence.content,before.indexEvidence.content)
 assert.equal(expired.indexEvidence.codeObservedAt,null)
 for(const patch of [{rev:'new'},{posted:'2026-12-08'},{due:'2027-01-15'},
    {indexVersions:[{label:'New addendum'}]},{missingSince:at},{groups:['Other']}]){
  assert.notEqual((await run('gc2',at,patch))[0].indexEvidence.content,after.indexEvidence.content)
 }
})
test('Texas code-prefixed mirrors require exact lot, date and tracked project',async()=>{
 const id='11A-999B',label='Uniforms Lot 4 ('+id+')'
 const a={...index,id,label,state:'TX',buyer:'Texas · verify issuer'}
 const b={...a,label:id+' '+label,href:'https://example.org/b'}
 const p={id:'ES-999',agency:'District, TX',links:[],stage:'Research hold',code:id,due:'2027-01-13T11:00'}
 const [j]=await jobs([],[a,b],[p])
 assert.equal(j.indexChecks[0].href,a.href)
 assert.equal(j.href,b.href)
 assert.equal(j.key,(await jobs([],[b,a],[p]))[0].key)
 assert.equal((await jobs([],[a,b])).length,2)
 for(const patch of [{label:b.label.replace('Lot 4','Lot 3')},{due:'2027-01-14'},{label:'Canceled '+b.label}])
  assert.equal((await jobs([],[a,{...b,...patch}],[p])).length,2)
})
test('TxDOT and ESBD conflicting dates keep all links in one unresolved check, never infer which wins',async()=>{
 const id='601000000000001'
 const dot={...item,state:'TX',id,buyer:'TxDOT · Bonfire',href:'https://txdot.bonfirehub.com/opportunities/77'}
 const state={...dot,buyer:'Texas agency 601',href:'https://www.txsmartbuy.gov/esbd/'+id,due:'2027-01-09'}
 const second={...index,id,label:dot.label+' ('+id+')',state:'TX',buyer:'Texas · verify issuer',due:'2027-01-06'}
 const run=(row=state,receipts={},status='updated',alt=second)=>plan([feed('gc',[alt]),{...feed('tx',[row]),status},feed('bftxdot',[dot])],{records:[]},[],[],at,receipts)
 const first=await run()
 assert.equal(first.total,1)
 const j=first.jobs[0]
 assert.equal(j.type,'verify date')
 assert.equal(j.due,null)
 assert.deepEqual(j.deadlineChecks.map(x=>[x.href,x.due]),[dot,state,second].map(x=>[x.href,x.due]))
 const receipts={[j.key]:'2026-12-24T00:00:00Z'}
 assert.equal((await run(state,receipts)).total,0)
 assert.equal((await run({...state,due:'2027-01-08'},receipts)).total,1)
 assert.equal((await run(state,{},'failed')).total,3)
 assert.equal((await run(state,{},'updated',{...second,label:'Canceled '+second.label})).total,2)
 for(const patch of [{buyer:'Texas agency 602'},{href:'https://other.example.org'},{label:item.label+' Lot 2'},{due:dot.due}])
  assert.equal((await run({...state,...patch})).total,3)
})
test('Montgomery date discrepancies retain both index links and the county listing under one fresh review',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const id='1234567',label='Printed cards and key tags Lot 1'
 const issuer={...item,id,label,state:undefined,buyer:'Example Department',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const link='https://www.governmentcontracts.us/government-contracts/opportunity-details/'
 const a={...index,state:'MD',buyer:'Maryland · verify issuer',label:label+' ('+id+')',id,href:link+'10.htm'}
 const b={...a,href:link+'20.htm',due:'2027-01-10'}
 const run=(items=[a,b],primary=[issuer],status='updated',receipts={})=>
  plan([{...feed('mdopen',primary),status},feed('gc',items)],{records:[]},[],[],at,receipts)
 const out=await run()
 assert.equal(out.total,1)
 const [j]=out.jobs
 assert.equal(j.type,'verify date')
 assert.equal(j.due,null)
 assert.equal(j.href,issuer.href)
 assert.deepEqual(j.deadlineChecks.map(x=>[x.href,x.due]),[issuer,a,b].map(x=>[x.href,x.due]))
 assert.ok(j.deadlineChecks.slice(1).every(x=>x.indexEvidence.content.length===24))
 const receipts={[j.key]:'2026-12-22T00:00:00Z'}
 assert.equal((await run([b,a],[issuer],'updated',receipts)).total,0)
 assert.equal((await run([a,{...b,rev:'changed'}],[issuer],'updated',receipts)).total,1)
 const failed=await run([a,b],[issuer],'failed',receipts)
 assert.equal(failed.total,3)
 assert.equal(new Set(failed.jobs.map(x=>x.key)).size,3)
 for(const x of failed.jobs){
  assert.equal(x.type,'verify date')
  assert.equal(x.due,null)
  assert.match(x.note,/unavailable/)
  assert.deepEqual(x.deadlineChecks,j.deadlineChecks)
  assert.notEqual(x.key,j.key)
 }
 const one={[failed.jobs[0].key]:'2026-12-22T00:00:00Z'}
 const rest=await run([b,a],[issuer],'failed',one)
 assert.deepEqual(rest.jobs.map(x=>x.key).sort(),failed.jobs.slice(1).map(x=>x.key).sort())
 assert.equal((await run([a,{...b,rev:'changed'}],[issuer],'failed',one)).total,3)
 assert.deepEqual((await run([a,b],[issuer],'updated',one)).jobs,[j])
 const unrelated=await run([a,{...b,label:b.label.replace('Lot 1','Lot 2')}],[issuer],'failed')
 assert.equal(unrelated.total,3)
 assert.ok(unrelated.jobs.every(x=>!x.deadlineChecks))
 assert.equal((await run([a,b],[issuer,{...issuer,buyer:'Other Department'}])).total,4)
 for(const patch of [{label:a.label.replace('Lot 1','Lot 2')},{label:'Canceled '+b.label},
  {buyer:'Ohio · verify issuer',state:'OH'},{href:'https://other.example.org'}])
  assert.equal((await run([a,{...b,...patch}])).total,3,JSON.stringify(patch))
 const agreed=await run([a,{...b,due:a.due}])
 assert.equal(agreed.total,2)
 assert.ok(agreed.jobs.every(x=>!x.deadlineChecks))
 assert.equal((await run([{...a,due:'2027-01-09'},b])).total,3)
 assert.equal((await run([a,b],[{...issuer,href:issuer.href+'0'}])).total,3)
})

test('one conflicting Maryland link or a stale county snapshot cannot settle a date or inherit a receipt',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const id='7654321',label='Paper towels and dispensers'
 const issuer={...item,id,label,state:undefined,buyer:'County Department',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const link='https://www.governmentcontracts.us/government-contracts/opportunity-details/'
 const a={...index,state:'MD',buyer:'Maryland · verify issuer',label:label+' ('+id+')',id,href:link+'1.htm'}
 const b={...a,href:link+'2.htm',due:'2027-01-11'}
 const run=(rows,patch={},receipts={})=>
  plan([{...feed('mdopen',[issuer]),...patch},feed('gc',rows)],{records:[]},[],[],at,receipts)
 const full=await run([a,b])
 assert.equal(full.total,1)
 const until='2026-12-22T00:00:00Z'
 const old={[full.jobs[0].key]:until}
 const pair=await run([b],{},old)
 assert.equal(pair.total,2)
 assert.equal(new Set(pair.jobs.map(x=>x.key)).size,2)
 for(const j of pair.jobs){
  assert.equal(j.type,'verify date')
  assert.equal(j.due,null)
  assert.match(j.note,/Possible index match/)
  assert.deepEqual(j.deadlineChecks.map(x=>x.href),[issuer.href,b.href])
 }
 const one={[pair.jobs[0].key]:until}
 assert.deepEqual((await run([b],{},one)).jobs,pair.jobs.slice(1))
 assert.deepEqual((await run([b,a],{},one)).jobs,full.jobs)
 for(const patch of [{health:{stale:true,condition:'current'}},{health:{condition:'initial'}},
  {originVerified:false},{status:'failed'},{status:'stale'},{status:'initial'},{pages:2,refreshed:1}]){
  const split=await run([b,a],patch,old)
  assert.equal(split.total,3)
  assert.ok(split.jobs.every(j=>j.deadlineChecks.length===3&&j.due===null&&/unavailable/.test(j.note)))
  const short=await run([b],patch,one)
  assert.equal(short.total,2)
  assert.ok(short.jobs.every(j=>j.deadlineChecks.length===2&&j.due===null&&/unavailable/.test(j.note)))
 }
 for(const row of [a,{...b,href:link+'x.htm'},{...b,label:b.label+' Lot 2'},{...b,label:'Cancelled '+b.label}]){
  assert.ok((await run([row])).jobs.every(j=>!j.deadlineChecks))
 }
})

test('missing Maryland evidence cannot corroborate a date, clear a conflict or reuse a standalone receipt',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const id='3456789',label='Reusable shopping bags Lot 1'
 const issuer={...item,id,label,state:undefined,buyer:'County Department',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const link='https://www.governmentcontracts.us/government-contracts/opportunity-details/'
 const a={...index,state:'MD',buyer:'Maryland · verify issuer',label:label+' ('+id+')',id,href:link+'1.htm'}
 const b={...a,href:link+'2.htm',due:'2027-01-11'}
 const until='2026-12-22T00:00:00Z'
 const run=(visible,missing=[],receipts={},status='updated')=>{
  const src=(key,county)=>({...feed(key,visible.filter(i=>(i===issuer)===county)),
   missing:{items:missing.filter(i=>(i===issuer)===county).map(i=>({...i,missingSince:at}))}})
  return plan([{...src('mdopen',true),status},src('gc',false)],{records:[]},[],[],at,receipts)
 }
 const full=await run([issuer,a,b])
 const solo=await run([issuer])
 const prior={[full.jobs[0].key]:until,[solo.jobs[0].key]:until}
 assert.equal((await run([issuer],[],prior)).total,0)
 for(const lost of [a,b,issuer]){
  const visible=[issuer,a,b].filter(i=>i!==lost)
  const out=await run(visible,[lost],prior)
  assert.equal(out.total,3)
  assert.equal(new Set(out.jobs.map(j=>j.key)).size,3)
  for(const j of out.jobs){
   assert.equal(j.type,j.href===lost.href?'missing':'verify date')
   assert.equal(j.due,null)
   assert.deepEqual(j.deadlineChecks.map(c=>[c.href,c.due,c.missingSince]),
    [issuer,a,b].map(r=>[r.href,r.due,r===lost?at:undefined]))
  }
  const done={[out.jobs[0].key]:until}
  assert.deepEqual((await run(visible.reverse(),[lost],done)).jobs.map(j=>j.key).sort(),out.jobs.slice(1).map(j=>j.key).sort())
  assert.deepEqual((await run([issuer,a,b],[],done)).jobs,full.jobs)
  const failed=await run(visible,[lost],done,'failed')
  assert.equal(failed.total,3)
  assert.ok(failed.jobs.every(j=>/unavailable/.test(j.note)))
 }
 const expired={...b,due:'2026-12-19'}
 for(const other of [expired,{...b,label:b.label.replace('Lot 1','Lot 2')},a]){
  const out=await run([issuer],[other])
  assert.ok(out.jobs.every(j=>!j.deadlineChecks))
 }
 assert.equal((await run([issuer],[expired])).total,1)
 assert.equal((await run([issuer],[b],prior)).total,2)
})

test('Maryland same-day URLs remain independent through parsing, disappearance and conflicting receipts',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const id='7654012',label='Reusable bags for schools Lot 1'
 const issuer={...item,id,label,state:undefined,buyer:'Example Department',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const board={...slots.find(x=>x.format==='gc'),checked:at,attempted:at}
 const row=(n,day='11',title=label)=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+n+'.htm">'+title+' ('+id+')</a><strong>Maryland</strong>Posted:</span> 12/20/2026< Due:</span> 01/'+day+'/2027<'
 const a=row(101),b=row(102),c=row(103,'12')
 const run=(visible,missing='',receipts={})=>{
  const lost=missing?parseBoard(board,missing).items.map(i=>({...i,missingSince:at})):[]
  const [gc]=combine(visible.map(html=>({...board,...parseBoard(board,html),missing:{items:lost}})),Date.parse(at))
  return plan([feed('mdopen',[issuer]),gc],{records:[]},[],[],at,receipts)
 }
 const pair=await run([a+c])
 assert.equal(pair.total,1)
 const prior={[pair.jobs[0].key]:'2026-12-22T00:00:00Z'}
 for(const [visible,missing,n] of [[[a+b+a],'',3],[[a,b,c],'',4],[[b+c],a,4],[[a],b,3],[[c],a+b,4]]){
  const out=await run(visible,missing,prior)
  assert.equal(out.total,n)
  assert.equal(new Set(out.jobs.map(j=>j.key)).size,n)
  for(const j of out.jobs){
   assert.equal(j.due,null)
   assert.equal(j.type,j.missingSince?'missing':'verify date')
   assert.equal(j.deadlineChecks.length,n)
   assert.equal(new Set(j.deadlineChecks.map(x=>x.href)).size,n)
   assert.deepEqual(j.deadlineChecks.slice(1,3).map(x=>x.due),['2027-01-11','2027-01-11'])
  }
  const receipt={[out.jobs[0].key]:'2026-12-22T00:00:00Z'}
  const rem=await run(visible.slice().reverse(),missing,receipt)
  assert.deepEqual(rem.jobs.map(x=>x.key).sort(),out.jobs.slice(1).map(x=>x.key).sort())
  assert.deepEqual((await run([c+a],'',receipt)).jobs,pair.jobs)
 }
 const many=Array.from({length:10},(_,i)=>row(200+i))
 const large=await run(many)
 assert.equal(large.total,11)
 assert.equal(new Set(large.jobs.map(x=>x.deadlineGroup.group)).size,1)
 assert.equal(new Set(large.jobs.map(x=>x.key)).size,11)
 assert.ok(large.jobs.every(j=>j.due===null&&j.type==='verify date'&&j.deadlineChecks.length===(j.feed==='gc'?2:11)))
 const done=Object.fromEntries(large.jobs.map(j=>[j.key,'2026-12-22T00:00:00Z']))
 assert.equal((await run(many.slice().reverse(),'',done)).total,0)
 assert.equal((await run(many.slice(1),'',done)).total,10)
 const lot=await run([a+row(104,'11',label.replace('Lot 1','Lot 2'))])
 assert.equal(lot.total,3)
 assert.equal(lot.jobs.filter(j=>j.deadlineChecks?.length===2&&j.due===null).length,2)
 assert.equal(lot.jobs.find(j=>j.label.includes('Lot 2')).deadlineChecks,undefined)
})

test('Maryland numbered addenda and missing links hold each conflicting date and bind separate reviews',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const id='7654012',label='Reusable bags for schools Lot 1'
 const issuer={...item,id,label,state:undefined,buyer:'Example Department',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const board={...slots.find(x=>x.format==='gc'),checked:at,attempted:at}
 const row=(n,day,extra='',title=label)=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+n+'.htm">'+title+' ('+id+extra+')</a><strong>Maryland</strong>Posted:</span> 12/20/2026< Due:</span> 01/'+day+'/2027<'
 const base=row(111,'11'),one=row(112,'11',' Addendum 1'),two=row(113,'11',' Addendum 2'),other=row(114,'12')
 const run=(html,lost='',receipts={},failed=false)=>{
  const missing=lost?parseBoard(board,lost).items.map(i=>({...i,missingSince:at})):[]
  const [gc]=combine([{...board,...parseBoard(board,html),missing:{items:missing}}],Date.parse(at))
  return plan([{...feed('mdopen',[issuer]),status:failed?'failed':'updated'},gc],{records:[]},[],[],at,receipts)
 }
 const original=await run(base+other)
 const until='2026-12-22T00:00:00Z'
 const first=await run(base+one+other,'',{[original.jobs[0].key]:until})
 assert.equal(first.total,4)
 assert.equal(new Set(first.jobs.map(j=>j.key)).size,4)
 assert.ok(first.jobs.every(j=>j.due===null&&j.type==='verify date'&&j.deadlineChecks.length===4))
 assert.deepEqual(first.jobs[0].deadlineChecks.map(c=>c.addendum),[undefined,undefined,1,undefined])
 const simple=await run(one+other)
 assert.equal(simple.total,3)
 assert.ok(simple.jobs.every(j=>j.due===null&&j.deadlineChecks.length===3))
 const done=Object.fromEntries(first.jobs.map(j=>[j.key,until]))
 assert.equal((await run(other+one+base,'',done)).total,0)
 for(const [current,missing] of [[base+one,other],[one+other,base],[other,base+one],[base+other,one],[base+two,one]]){
  const out=await run(current,missing,done)
  assert.equal(out.total,4)
  assert.equal(out.jobs.filter(j=>j.type==='missing').length,parseBoard(board,missing).items.length)
  assert.ok(out.jobs.every(j=>j.due===null&&new Set(j.deadlineChecks.map(c=>c.href)).size===4))
  const receipt={[out.jobs[0].key]:until}
  assert.equal((await run(current,missing,receipt)).total,3)
  assert.equal((await run(current,missing,receipt,true)).total,4)
 }
 const changed=await run(base+two+other,'',done)
 assert.equal(changed.total,4)
 const ordinary=await run(other+row(115,'12',' Addendum 1'))
 assert.equal(ordinary.jobs.find(j=>j.feed==='gc').indexVersions.length,2)
 assert.ok(ordinary.jobs.every(j=>!j.deadlineChecks))
 const unrelated=await run(base+row(116,'11',' Addendum 1',label+' Lot 2'))
 assert.equal(unrelated.jobs.filter(j=>j.deadlineChecks?.length===2&&j.due===null).length,2)
 assert.equal(unrelated.jobs.find(j=>j.label.includes('Lot 2')).deadlineChecks,undefined)
})

test('a reused Maryland detail path cannot overwrite a different numbered notice or lot on refresh',async()=>{
 const {retain}=await import('../src/backlog.js')
 const {noticeChanges}=await import('../src/review.js')
 const {register}=await import('../src/register.js')
 const {additions}=await import('../src/opportunities.js')
 const id='7654012',label='Reusable bags for schools Lot 1'
 const official={...item,id,label,state:undefined,buyer:'Example Department',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const board={...slots.find(x=>x.format==='gc'),checked:at,attempted:at}
 const row=(suffix='',title=label,n=111)=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+n+'.htm">'+title+' ('+id+suffix+')</a><strong>Maryland</strong>Posted:</span> 12/20/2026< Due:</span> 01/11/2027<'
 const base=row(),one=row(' Addendum 1'),two=row(' Addendum 2'),lot=row('',label.replace('Lot 1','Lot 2'))
 const parse=html=>parseBoard(board,html)
 const before=parse(base+one+lot),after=parse(two)
 assert.equal(before.items.length,3)
 const lost=retain(null,before,after,at)
 assert.equal(lost.items.length,3)
 assert.deepEqual(noticeChanges(before.items,after.items),{added:[id],removed:[id,id,id],revised:[]})
 const directory=register(after.items,register(before.items,null,at),at)
 assert.equal(directory.rows.length,4)
 const project={id:'ES-900',agency:'County, MD',code:id,name:'Known',stage:'No bid',url:after.items[0].href,due:'2027-01-11'}
 const view=prepare({tracker:[project],blocks:[{...directory,platform:'GovernmentContracts.us'}]},new Date(at))
 const secondary=view.filter(r=>r.platform==='GovernmentContracts.us')
 assert.equal(secondary.length,4)
 assert.ok(secondary.every(r=>!r.project&&r.phase===(r.removed?'Removed':'Verify date')))
 const run=(pages,receipts={},issuer=official,records=[])=>{
  const [gc]=combine(pages.map(([html,missing])=>({...board,...parse(html),missing})),Date.parse(at))
  return plan([feed('mdopen',[issuer]),gc],{records:[]},[],records,at,receipts)
 }
 const until='2026-12-22T00:00:00Z'
 const keys=out=>Object.fromEntries(out.jobs.map(j=>[j.key,until]))
 const single=await run([[two]])
 const mixed=await run([[two,lost]],keys(single))
 const gc=mixed.jobs.filter(j=>j.feed==='gc')
 assert.equal(gc.length,4)
 assert.equal(gc.filter(j=>j.type==='missing'&&j.missingSince===at).length,3)
 assert.equal(gc.find(j=>j.label.includes('Addendum 2')).type,'verify date')
 assert.ok(gc.every(j=>j.due===null&&j.note.includes('reused')))
 assert.equal(new Set(gc.map(j=>j.key)).size,4)
 const done=keys(mixed)
 assert.equal((await run([[two,lost],[two,lost]],done)).total,0)
 const partial=await run([[two,lost],[one]],done)
 assert.equal(partial.jobs.filter(j=>j.feed==='gc').length,4)
 assert.equal(partial.jobs.filter(j=>j.type==='missing').length,2)
 const reordered=await run([[one],[two,lost]],{...done,...keys(partial)})
 assert.equal(reordered.total,0)
 const sameDay=await run([[two+one+base]],done,{...official,due:'2027-01-11'},[project])
 assert.equal(sameDay.jobs.filter(j=>j.feed==='gc'&&!j.project&&j.type==='verify date'&&!j.due).length,3)
 const conflict=await run([[base+one+two]],done)
 assert.equal(conflict.total,4)
 assert.ok(conflict.jobs.every(j=>!j.due&&j.deadlineChecks.length===4))
 assert.deepEqual(conflict.jobs[0].deadlineChecks.map(x=>x.addendum).filter(Boolean).sort(),[1,2])
 const receipt={[conflict.jobs[1].key]:until}
 assert.equal((await run([[two+one+base]],receipt)).total,3)
 const moved=await run([[two],[base+one]],keys(conflict))
 assert.equal(moved.total,0)
 const gone=retain(lost,after,before,at)
 assert.equal(gone.items.length,1)
 assert.equal(gone.items[0].label,after.items[0].label)
})

test('unrelated concurrent lots cannot release an exact county conflict or borrow its receipts',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {indexAudit}=await import('../scripts/index-audit.mjs')
 const id='1234567',label='Reusable bags for schools Lot 1'
 const issuer={...item,id,label,state:undefined,buyer:'County Department',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const board={...slots.find(x=>x.format==='gc'),checked:at,attempted:at}
 const row=(n,title=label,suffix='',day='11')=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+n+'.htm">'+title+' ('+id+suffix+')</a><strong>Maryland</strong>Posted:</span> 12/20/2026< Due:</span> 01/'+day+'/2027<'
 const base=row(101),amend=row(102,label,' Addendum 1'),match=row(103,label,'','12')
 const lot=row(104,'Reusable bags for schools Lot 2'),other=row(105,'Printed paper towels')
 const run=(html,receipts={},lost='',status='updated')=>{
  const parse=s=>parseBoard(board,s)
  const missing={items:lost?parse(lost).items.map(i=>({...i,missingSince:at})):[]}
  const [gc]=combine([{...board,...parse(html),missing}],Date.parse(at))
  return plan([{...feed('mdopen',[issuer]),status},gc],{records:[]},[],[],at,receipts)
 }
 const receipts=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2026-12-22T00:00:00Z']))
 const standalone=await run(lot+other)
 const mixed=await run(base+amend+lot+other)
 const held=mixed.jobs.filter(j=>j.deadlineChecks)
 assert.equal(held.length,3)
 assert.ok(held.every(j=>j.due===null&&j.type==='verify date'&&j.deadlineChecks.length===3))
 assert.deepEqual(held[0].deadlineChecks.map(x=>x.addendum),[undefined,undefined,1])
 const reordered=await run(other+lot+amend+base)
 assert.equal(indexAudit(mixed,reordered).unchanged,5)
 assert.equal((await run(other+lot+amend+base,receipts(mixed))).total,0)
 assert.equal((await run(base+amend+lot+other,receipts(standalone))).total,3)
 const changed=await run(lot+other+base+row(102,label,' Addendum 2'),receipts(mixed))
 assert.equal(changed.total,3)
 const missing=await run(lot+other+amend,receipts(mixed),base,'failed')
 assert.equal(missing.total,3)
 assert.equal(missing.jobs.filter(j=>j.type==='missing').length,1)
 assert.ok(missing.jobs.every(j=>j.due===null&&j.note.includes('unavailable')))
 const clean=await run(match+base)
 assert.equal(clean.total,1)
 const separate=await run(match+base+lot,receipts(clean))
 assert.equal(separate.total,4)
 assert.equal(separate.jobs.filter(j=>j.deadlineChecks).length,3)
 const shared=await run(base+amend+row(101,'Reusable bags for schools Lot 2'))
 assert.equal(shared.total,4)
 assert.equal(shared.jobs.filter(j=>j.deadlineChecks?.length===3).length,3)
 assert.equal(shared.jobs.find(j=>j.label.includes('Lot 2')).deadlineChecks.length,1)
})

test('Eastern midnight ages an index date into evidence only, without settling a later county date',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {retain}=await import('../src/backlog.js')
 const {deadlineSources}=await import('../public/markets.js')
 const id='1234567',label='Custom library card sets Lot 1'
 const issuer={...item,id,label,state:undefined,buyer:'County Department',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const link='https://www.governmentcontracts.us/government-contracts/opportunity-details/'
 const a={...index,state:'MD',buyer:'Maryland · verify issuer',label:label+' ('+id+')',id,href:link+'10.htm'}
 const early={...a,href:link+'20.htm',posted:'2026-12-20',due:'2027-01-09'}
 const before='2027-01-10T04:59:59Z',after='2027-01-10T05:00:00Z'
 const run=(items,now=after,receipts={},missing={},status='updated',county=[issuer])=>
  plan([{...feed('mdopen',county),status},{...feed('gc',items),missing}],{records:[]},[],[],now,receipts)
 const defer=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-01-12T00:00:00Z']))
 const original=await run([a,early],before)
 const agreed=await run([a])
 const out=await run([a,early],after,{...defer(original),...defer(agreed)})
 assert.equal(out.total,1)
 const [j]=out.jobs
 assert.equal(j.type,'verify date')
 assert.equal(j.due,null)
 assert.deepEqual(j.deadlineChecks.map(c=>[c.href,!!c.elapsed]),[[issuer.href,false],[a.href,false],[early.href,true]])
 assert.match(deadlineSources(j),/Jan 9, 2027 · Date passed/)
 assert.notEqual(j.key,original.jobs[0].key)
 assert.equal((await run([early,a],after,defer(out))).total,0)
 assert.equal((await run([{...early,rev:'new'},a],after,defer(out))).total,1)
 assert.equal((await run([a,early],'2027-01-13T05:00:00Z')).total,0)
 const lost=retain(null,feed('gc',[a,early]),feed('gc',[a]),after)
 assert.equal(lost.items.length,1)
 assert.equal(retain(lost,feed('gc',[a]),feed('gc',[a]),'2027-02-10T05:00:00Z').items.length,0)
 const missing=await run([a],after,defer(out),lost)
 assert.equal(missing.total,2)
 assert.ok(missing.jobs.every(x=>x.due===null&&x.type==='verify date'&&x.deadlineChecks[2].missingSince===after))
 assert.equal((await run([a],after,defer(missing),lost,'failed')).total,2)
 const single=await run([early])
 assert.equal(single.total,1)
 assert.equal(single.jobs[0].deadlineChecks.length,2)
 assert.equal((await run([early],after,{}, {},'updated',[])).total,0)
 for(const patch of [{state:'OH'},{href:'https://example.org/'},{label:early.label.replace('Lot 1','Lot 2')}]){
  assert.deepEqual((await run([a,{...early,...patch}])).jobs,agreed.jobs)
 }
})

test('A passed county deadline blocks a later index date without reviving the expired solicitation',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {retain}=await import('../src/backlog.js')
 const {deadlineSources}=await import('../public/markets.js')
 const id='1234567',label='Custom library card sets Lot 1'
 const county={...item,id,label,state:undefined,buyer:'County Department',due:'2027-01-09',posted:'2026-12-19',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const later={...index,id,label:label+' ('+id+')',state:'MD',buyer:'Maryland · verify issuer',posted:'2026-12-20',
  href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/31.htm'}
 const after='2027-01-10T05:00:00Z'
 const run=(items,missing={},receipts={},now=after,rows=[later],status='updated')=>
  plan([{...feed('mdopen',items),missing,status},feed('gc',rows)],{records:[]},[],[],now,receipts)
 const defer=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
 const solo=await run([])
 const before=await run([county],{},{},'2027-01-10T04:59:59Z')
 assert.equal(before.total,2)
 const live=await run([county],{},{...defer(solo),...defer(before)})
 assert.equal(live.total,1)
 const [job]=live.jobs
 assert.equal(job.feed,'gc')
 assert.equal(job.type,'verify date')
 assert.equal(job.due,null)
 assert.match(deadlineSources(job),/Jan 9, 2027 · Date passed/)
 assert.match(job.note,/County date passed/)
 assert.equal((await run([county],{},defer(live))).total,0)
 assert.equal((await run([{...county,posted:'2026-12-18'}],{},defer(live))).total,1)
 const lost=retain(null,feed('mdopen',[county]),feed('mdopen',[]),after)
 assert.equal(lost.items.length,1)
 const removed=await run([],lost,defer(live))
 assert.equal(removed.total,1)
 assert.equal(removed.jobs[0].type,'verify date')
 assert.equal(removed.jobs[0].due,null)
 assert.match(deadlineSources(removed.jobs[0]),/Date passed · No longer listed/)
 assert.equal((await run([],lost,defer(removed),after,[later],'failed')).total,1)
 assert.equal((await run([],lost,{},after,[])).total,0)
 assert.equal((await run([],lost,{},'2027-01-13T05:00:00Z')).total,0)
 assert.equal(retain(lost,feed('mdopen',[]),feed('mdopen',[]),'2027-02-09T05:00:00Z').items.length,0)
 assert.equal(retain(lost,feed('mdopen',[]),feed('mdopen',[county]),after).items.length,0)
 for(const patch of [{posted:null},{posted:'2027-01-10'},{due:'2026-12-01',posted:'2026-11-01'},
  {href:'https://example.org/'},{label:label.replace('Lot 1','Lot 2')}]){
  assert.deepEqual((await run([{...county,...patch}])).jobs,solo.jobs)
 }
 const second={...later,href:later.href.replace('31.htm','32.htm')}
 const pair=await run([county],{},defer(live),after,[second,later])
 assert.equal(pair.total,2)
 assert.ok(pair.jobs.every(j=>j.due===null&&j.deadlineChecks.length===3&&j.feed==='gc'))
 assert.equal((await run([county],{},defer(pair),after,[later,second])).total,0)
})

test('A later same-date addendum cannot hide the only overlapping index observation after county midnight',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {indexVersions}=await import('../src/index-versions.js')
 const id='1234567',label='Custom library card sets Lot 1'
 const county={...item,id,label,state:undefined,buyer:'County Department',due:'2027-01-09',posted:'2026-12-19',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const base={...index,id,label:label+' ('+id+')',state:'MD',buyer:'Maryland · verify issuer',posted:'2027-01-09',
  href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/41.htm'}
 const extra={...base,href:base.href.replace('41.htm','42.htm'),posted:'2027-01-10',label:label+' ('+id+' Addendum 1)'}
 const lot=[base,extra].map(x=>({...x,href:x.href.replace('/4','/5'),label:x.label.replace('Lot 1','Lot 2')}))
 const run=(rows,receipts={},official=[county],now='2027-01-10T05:00:00Z')=>
  plan([feed('mdopen',official),feed('gc',indexVersions(rows))],{records:[]},[],[],now,receipts)
 const defer=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
 const solo=await run([extra,base],{},[])
 const before=await run([extra,base],{},[county],'2027-01-10T04:59:59Z')
 const held=await run([base,extra],{...defer(solo),...defer(before)})
 assert.equal(held.total,2)
 for(const j of held.jobs){
  assert.equal(j.type,'verify date')
  assert.equal(j.due,null)
  assert.equal(j.feed,'gc')
  assert.deepEqual(j.deadlineChecks.map(c=>[c.href,c.elapsed,c.addendum]),
   [[county.href,true,undefined],[base.href,undefined,undefined],[extra.href,undefined,1]])
 }
 assert.equal((await run([extra,base],defer(held))).total,0)
 assert.equal((await run([extra,{...base,rev:'new'}],defer(held))).total,2)
 const unrelated=await run(lot,{},[])
 const mixed=await run([...lot,base,extra],defer(unrelated))
 assert.equal(mixed.total,2)
 assert.ok(mixed.jobs.every(j=>j.deadlineChecks.length===3))
 for(const posted of ['2027-01-10','2027-01-00','2026-12-32']){
  const rows=[extra,{...base,posted}]
  assert.deepEqual((await run(rows)).jobs,(await run(rows,{},[])).jobs)
 }
 assert.equal((await run([base,extra],{},[county],'2027-01-13T05:00:00Z')).total,0)
})

test('A lost early link remains evidence across grouped addenda, with fresh checks on revised return',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {retain}=await import('../src/backlog.js')
 const id='1234567',label='Custom library card sets Lot 1'
 const county={...item,id,label,state:undefined,buyer:'County Department',due:'2027-01-09',posted:'2026-12-19',
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const base={...index,id,label:label+' ('+id+')',state:'MD',buyer:'Maryland · verify issuer',posted:'2027-01-09',
  href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/41.htm'}
 const extra=n=>({...base,href:base.href.replace('41.htm',(41+n)+'.htm'),posted:'2027-01-10',
  label:label+' ('+id+' Addendum '+n+')'})
 const now='2027-01-10T06:00:00.000Z'
 const page=slots.find(b=>b.format==='gc')
 const board=(items,missing)=>({...page,items,missing,checked:now,attempted:now,read:items.length,changes:[]})
 const before=board([base,extra(1),extra(2)])
 const gone=board([extra(2),extra(1)])
 gone.missing=retain(null,before,gone,now)
 const back=board([{...base,rev:'corrected'},extra(1),extra(2)])
 back.missing=retain(gone.missing,gone,back,now)
 assert.equal(back.missing.items.length,0)
 const run=(boards,receipts={},time=now)=>plan([feed('mdopen',[county]),...combine(boards,Date.parse(time))],
  {records:[]},[],[],time,receipts)
 const defer=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
 for(const [b,missing] of [[before,false],[gone,true],[back,false]]){
  const out=await run([b])
  assert.equal(out.total,3)
  assert.equal(out.jobs.filter(j=>j.type==='missing').length,Number(missing))
  for(const j of out.jobs){
   assert.equal(j.feed,'gc')
   assert.equal(j.due,null)
   assert.deepEqual(j.deadlineChecks.map(c=>[c.href,c.elapsed,c.missingSince]),
    [[county.href,true,undefined],[base.href,undefined,missing?now:undefined],
     [extra(1).href,undefined,undefined],[extra(2).href,undefined,undefined]])
  }
  assert.equal((await run([b],defer(out))).total,0)
 }
 const receipts={...defer(await run([before])),...defer(await run([gone]))}
 assert.equal((await run([back],receipts)).total,3)
 const other={...gone,key:'gc999',items:[]}
 for(const pages of [[other,back],[back,other]])assert.equal((await run(pages,defer(await run([back])))).total,0)
 assert.equal((await run([gone],{},'2027-01-13T05:00:00Z')).total,0)
})

test('missing original and missing county date survive a stale feed with two later addenda',async()=>{
 const {publicFeed}=await import('../src/market-store.js')
 const {feeds}=await import('../src/markets.js')
 const {retain}=await import('../src/backlog.js')
 const md=feeds.find(f=>f.key==='mdopen'),id='2345678',label='Custom library card sets Lot 2'
 const county={...item,id,label,state:undefined,buyer:'County Department',due:'2027-01-09',posted:'2026-12-19',
  href:md.url+'&number='+id}
 const original={...index,id,label:label+' ('+id+')',state:'MD',buyer:'Maryland · verify issuer',posted:'2027-01-09',
  href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/91.htm'}
 const add=n=>({...original,href:original.href.replace('91.htm',(91+n)+'.htm'),posted:'2027-01-10',
  label:label+' ('+id+' Addendum '+n+')'})
 const checked='2027-01-10T06:00:00.000Z',late='2027-01-10T09:00:00.001Z'
 const missing=retain(null,{items:[county]},{items:[]},checked)
 const page=slots.find(b=>b.format==='gc')
 const board={...page,items:[add(2),add(1)],checked,attempted:checked,read:2,changes:[]}
 board.missing=retain(null,{items:[original]},board,checked)
 const run=(time,receipts={},rows=board,current=checked,issuerMissing=missing)=>{
  const source=publicFeed(md,{current:{items:[],read:1,checked:current},attempted:current},time)
  return plan([{...source,missing:issuerMissing},...combine([rows],Date.parse(time))],{records:[]},[],[],time,receipts)
 }
 const defer=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-01-15T00:00:00Z']))
 const fresh=await run(checked),stale=await run(late,defer(fresh))
 for(const out of [fresh,stale]){
  assert.equal(out.total,3)
  assert.equal(out.jobs.filter(j=>j.type==='missing').length,1)
  assert.equal(new Set(out.jobs.map(j=>j.key)).size,3)
  for(const j of out.jobs){
   assert.equal(j.feed,'gc')
   assert.equal(j.due,null)
   assert.deepEqual(j.deadlineChecks.map(c=>[c.href,c.elapsed,c.missingSince,c.addendum]),
    [[county.href,true,checked,undefined],[original.href,undefined,checked,undefined],
     [add(1).href,undefined,undefined,1],[add(2).href,undefined,undefined,2]])
   if(out===stale)assert.match(j.note,/unavailable/)
  }
 }
 assert.equal((await run(late,defer(stale))).total,0)
 assert.equal((await run(late,defer(stale),board,late)).total,3)
 const revised={...board,items:[add(1),{...add(2),rev:'new edition'}]}
 assert.equal((await run(late,defer(stale),revised)).total,3)
 const changed={items:missing.items.map(i=>({...i,missingSince:late}))}
 assert.equal((await run(late,defer(stale),board,checked,changed)).total,3)
 assert.equal((await run('2027-01-13T05:00:00Z')).total,0)
})

test('only current exact index copies support county grouping and outage receipts bind the affected rows',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const id='3678901',label='Reusable tote bags Lot 1'
 const issuer={...item,id,label,buyer:'County Purchasing',state:undefined,
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const pages=slots.filter(x=>x.format==='gc')
 const make=(n,day)=>({...pages[n],checked:at,attempted:at,changes:[],
  ...parseBoard(pages[n],'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+(201+n)+'.htm">'+label+' ('+id+')</a><strong>Maryland</strong>Posted:</span> 12/20/2026< Due:</span> 01/'+day+'/2027<')})
 const a=make(0,'12'),b=make(1,'14'),unrelated={...pages[2],items:[],read:0,failure:'layout'}
 const run=(boards,receipts={},status='updated')=>plan([{...feed('mdopen',[issuer]),status},
  ...combine(boards,Date.parse(at))],{records:[]},[],[],at,receipts)
 const defer=jobs=>Object.fromEntries(jobs.map(j=>[j.key,'2026-12-21T20:00:00Z']))
 const fresh=await run([a,b])
 assert.equal(fresh.total,1)
 const old=defer(fresh.jobs)
 assert.equal((await run([b,unrelated,a],old)).total,0)
 const bad={...b,failure:'timeout'}
 const outage=await run([a,bad],old)
 assert.equal(outage.total,3)
 assert.equal(new Set(outage.jobs.map(j=>j.key)).size,3)
 for(const j of outage.jobs){
  assert.equal(j.due,null)
  assert.equal(j.type,'verify date')
  assert.match(j.note,/Index evidence unavailable/)
  assert.deepEqual(j.deadlineChecks.map(c=>!!c.indexEvidence?.unavailable),[false,false,true])
 }
 const held=defer(outage.jobs)
 assert.equal((await run([bad,a],held)).total,0)
 assert.equal((await run([bad,a],defer(outage.jobs.slice(0,1)))).total,2)
 assert.equal((await run([a,bad],held,'failed')).total,3)
 assert.equal((await run([{...a,failure:'layout'},b],held)).total,3)
 assert.equal((await run([a,b],held)).jobs[0].key,fresh.jobs[0].key)
 for(const patch of [{attempted:null},{manualHold:true},{pendingScope:true},{checked:'2026-12-18T01:00:00Z'}])
  assert.equal((await run([a,{...b,...patch}],old)).total,3)
 const copy={...b,key:pages[3].key}
 for(const rows of [[copy,bad,a],[a,bad,copy]])assert.equal((await run(rows,old)).total,0)
 const distinct={...copy,items:copy.items.map(i=>({...i,rev:'independent revision'}))}
 for(const rows of [[a,distinct,bad],[bad,a,distinct]]){
  const result=await run(rows,{...old,...held})
  assert.equal(result.total,3)
  assert.ok(result.jobs.every(j=>j.due===null&&j.deadlineChecks[2].indexEvidence.unavailable))
 }
 const missing={...bad,items:[],missing:{items:bad.items.map(i=>({...i,missingSince:at}))}}
 const absent=await run([a,missing],held)
 assert.equal(absent.total,3)
 assert.equal(absent.jobs.filter(j=>j.type==='missing').length,1)
 assert.ok(absent.jobs.every(j=>j.due===null))
 assert.equal((await run([a,{...missing,failure:null}],defer(absent.jobs))).total,3)
})

test('same Maryland link with distinct revisions has stable holds across page order, outage, recovery and aging',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {retain}=await import('../src/backlog.js')
 const id='3678902',label='Reusable shipping bags Lot 2'
 const issuer={...item,id,label,posted:'2026-12-18',buyer:'County Purchasing',state:undefined,
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const pages=slots.filter(x=>x.format==='gc')
 const entry=(n,due,rev)=>({...index,id,label:label+' ('+id+')',state:'MD',buyer:'Maryland · verify issuer',
  posted:'2026-12-20',due,rev,href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/'+n+'.htm'})
 const page=(n,row)=>({...pages[n],checked:at,attempted:at,read:1,items:[row],changes:[]})
 const a=page(0,entry(601,issuer.due,'first'))
 const b=page(1,entry(602,'2027-01-14','second'))
 const copy=rev=>page(2,entry(602,'2027-01-14',rev))
 const stale={...copy('alternate'),failure:'timeout'}
 const run=(boards,receipts={},time=at)=>plan([feed('mdopen',[issuer]),...combine(boards,Date.parse(time))],
  {records:[]},[],[],time,receipts)
 const receipts=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
 const clean=await run([a,b])
 assert.equal(clean.total,1)
 const outage=await run([a,b,stale],receipts(clean))
 assert.equal(outage.total,3)
 assert.equal((await run([stale,a,b],receipts(outage))).total,0)
 const both=await run([a,b,copy('alternate')],{...receipts(outage),...receipts(clean)})
 assert.equal(both.total,3)
 assert.ok(both.jobs.every(j=>j.due===null&&/copies disagree/i.test(j.note)&&
  j.deadlineChecks[2].indexEvidence.variants===2&&!j.deadlineChecks[2].indexEvidence.unavailable))
 assert.equal((await run([copy('alternate'),b,a],receipts(both))).total,0)
 assert.equal((await run([b,copy('third'),a],receipts(both))).total,3)
 assert.deepEqual((await run([a,b,copy('second')],receipts(both))).jobs,clean.jobs)
 const lost=x=>({...x,items:[],read:0,missing:retain(null,x,{items:[]},at)})
 const missing=await run([a,lost(b),lost(copy('alternate'))],receipts(both))
 assert.equal(missing.total,3)
 assert.equal(missing.jobs.filter(j=>j.type==='missing').length,1)
 assert.equal((await run([lost(copy('alternate')),a,lost(b)],receipts(missing))).total,0)
 assert.equal((await run([a,lost(b),lost(copy('third'))],receipts(missing))).total,3)
 // The only evidence of overlap predates the other copy. After the
 // county date passes, keep its date as evidence, never as a new job.
 const later=copy('later')
 later.items[0].posted='2027-01-13'
 const midnight='2027-01-13T05:00:00Z'
 for(const pages of [[later,b],[b,later]]){
  const rows=await run(pages,{},midnight)
  assert.equal(rows.total,1)
  assert.equal(rows.jobs[0].due,null)
  assert.equal(rows.jobs[0].deadlineChecks[0].elapsed,true)
  assert.equal(rows.jobs[0].deadlineChecks[1].indexEvidence.variants,2)
 }
 assert.equal((await run([a,b,copy('alternate')],{},'2027-01-15T05:00:00Z')).total,0)
})

test('Maryland punctuation variants retain the exact issuer observation regardless of search order',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const id='3678903',label='Reusable bags for schools Lot 2'
 const issuer={...item,id,label,posted:'2026-12-18',buyer:'County Purchasing',state:undefined,
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const pages=slots.filter(x=>x.format==='gc')
 function page(n,title,link=702,day='14',posted='20'){
  const html='<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+link+'.htm">'+title+' ('+id+')</a><strong>Maryland</strong>Posted:</span> 12/'+posted+'/2026< Due:</span> 01/'+day+'/2027<'
  return {...pages[n],checked:at,attempted:at,...parseBoard(pages[n],html),changes:[]}
 }
 const a=page(0,label,701,'12'),b=page(1,label)
 const run=(boards,receipts={},time=at)=>plan([feed('mdopen',[issuer]),...combine(boards,Date.parse(time))],
  {records:[]},[],[],time,receipts)
 const receipts=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
 const clean=await run([a,b])
 assert.equal(clean.total,1)
 assert.equal(clean.jobs[0].deadlineChecks.length,3)
 for(const title of ['Reusable bags for schools, Lot 2',label.toUpperCase(),'Reusable BAGS for schools - Lot 2']){
  const copy=page(2,title)
  const conflict=await run([a,b,copy],receipts(clean))
  assert.equal(conflict.total,3)
  assert.ok(conflict.jobs.every(j=>j.type==='verify date'&&j.due===null&&
   j.deadlineChecks?.length===3&&j.deadlineChecks[2].indexEvidence.variants===2))
  assert.ok(conflict.jobs.some(j=>j.href===b.items[0].href&&j.label===b.items[0].label))
  assert.equal((await run([copy,b,a],receipts(conflict))).total,0)
  const stale=await run([{...b,failure:'layout'},copy,a],receipts(conflict))
  assert.equal(stale.total,3)
  assert.ok(stale.jobs.every(j=>j.deadlineChecks[2].indexEvidence.unavailable))
  assert.equal((await run([copy,a,{...b,failure:'layout'}],receipts(stale))).total,0)
  assert.equal((await run([a,b],receipts(stale))).total,1)
  const lost=x=>({...x,items:[],read:0,missing:{items:x.items.map(i=>({...i,missingSince:at}))}})
  const missing=await run([a,lost(copy),lost(b)],receipts(conflict))
  assert.equal(missing.total,3)
  assert.ok(missing.jobs.every(j=>j.due===null))
  assert.equal((await run([lost(b),lost(copy),a],receipts(missing))).total,0)
  // A differently worded, still visible hit must not erase the only
  // exact observation when the original listing disappears.
  const oneLost=await run([a,lost(b),copy],receipts(conflict))
  assert.equal(oneLost.total,3)
  assert.equal(oneLost.jobs.filter(j=>j.type==='missing').length,1)
  assert.ok(oneLost.jobs.every(j=>j.due===null&&j.deadlineChecks.length===3))
  assert.equal((await run([copy,a,lost(b)],receipts(oneLost))).total,0)
  assert.equal((await run([a,b,copy],receipts(oneLost))).total,3)
  const elapsed=await run([b,copy],{},'2027-01-13T05:00:00Z')
  assert.equal(elapsed.total,1)
  assert.equal(elapsed.jobs[0].deadlineChecks[0].elapsed,true)
  assert.equal((await run([copy,b],{},'2027-01-15T05:00:00Z')).total,0)
 }
 // Posting dates belong to literal observations. A nonmatching
 // title seen earlier cannot establish overlap with the issuer.
 const late=x=>({...x,items:x.items.map(i=>({...i,posted:'2027-01-13'}))})
 const alt=page(2,label.toUpperCase())
 const after='2027-01-13T05:00:00Z'
 const disjoint=await run([late(b),alt],{},after)
 assert.equal(disjoint.total,1)
 assert.equal(disjoint.jobs[0].deadlineChecks,undefined)
 assert.equal((await run([late(alt),b],{},after)).jobs[0].deadlineChecks[0].elapsed,true)
 const lot=page(3,'Reusable bags for schools Lot 3')
 const mixed=await run([a,b,lot])
 assert.equal(mixed.total,4)
 assert.ok(mixed.jobs.every(j=>j.due===null))
 assert.ok(mixed.jobs.find(j=>j.label?.includes('Lot 3')).deadlineChecks.length===1)
 assert.equal((await run([lot,b,a],receipts(mixed))).total,0)
})

test('a single Maryland page retains exact title variants through revision, absence, addenda and reappearance',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {retain}=await import('../src/backlog.js')
 const {register}=await import('../src/register.js')
 const {noticeChanges}=await import('../src/review.js')
 const id='3650214',label='Printed tote bags for schools Lot 1',alt=label.replace(' Lot',', Lot')
 const issuer={...item,id,label,posted:'2026-12-18',buyer:'County Purchasing',state:undefined,
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const board=slots.find(x=>x.format==='gc')
 const row=(title,posted='19',suffix='',link='812',due='14')=>
  '<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+link+'.htm">'+title+' ('+id+suffix+')</a><strong>Maryland</strong>Posted:</span> 12/'+posted+'/2026< Due:</span> 01/'+due+'/2027<'
 const base=row(label),copy=row(alt),anchor=row(label,'18','','811','12')
 const page=(body,prior)=>{
  let directory
  const parsed=parseBoard(board,anchor+body,false,rows=>directory=register(rows,prior?.directory,at))
  return {...board,...parsed,checked:at,attempted:at,changes:[],directory,
   missing:retain(prior?.missing,prior||{items:[]},parsed,at)}
 }
 const run=(source,receipts={})=>plan([feed('mdopen',[issuer]),...combine([source],Date.parse(at))],
  {records:[]},[],[],at,receipts)
 const pins=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-01-05T00:00:00Z']))
 const first=page(base+copy+base),reverse=page(copy+base)
 assert.equal(first.read,4)
 assert.equal(first.items.length,3)
 assert.equal(first.directory.rows.length,3)
 assert.deepEqual(noticeChanges(first.items,reverse.items),{added:[],removed:[],revised:[]})
 const conflict=await run(first,pins(await run(page(base))))
 assert.equal(conflict.total,3)
 assert.ok(conflict.jobs.every(j=>j.type==='verify date'&&j.due===null&&j.deadlineChecks[2].indexEvidence.variants===2))
 assert.equal((await run(reverse,pins(conflict))).total,0)
 const edited=page(row(alt,'20')+base,first)
 assert.deepEqual(noticeChanges(first.items,edited.items),{added:[],removed:[],revised:[id]})
 assert.equal(edited.missing.items.length,0)
 const updated=await run(edited,pins(conflict))
 assert.equal(updated.total,3)
 const gone=page(row(alt,'20'),edited)
 assert.deepEqual(noticeChanges(edited.items,gone.items),{added:[],removed:[id],revised:[]})
 assert.deepEqual(gone.missing.items.map(i=>i.label),[label+' ('+id+')'])
 assert.deepEqual(gone.directory.rows.filter(r=>r[6]).map(r=>r[1]),[label+' ('+id+')'])
 const absent=await run(gone,pins(updated))
 assert.equal(absent.total,3)
 assert.equal(absent.jobs.filter(j=>j.type==='missing').length,1)
 assert.ok(absent.jobs.every(j=>j.due===null))
 const restored=page(base+row(alt,'20'),gone)
 assert.equal(restored.missing.items.length,0)
 assert.deepEqual(noticeChanges(gone.items,restored.items),{added:[id],removed:[],revised:[]})
 assert.equal((await run(restored,pins(absent))).total,3)
 const one=row(label,'20',' Addendum 1','813'),other=row(alt,'19',' Addendum 1','813')
 const amended=await run(page(copy+base+other+one))
 assert.equal(amended.total,4)
 assert.ok(amended.jobs.every(j=>j.due===null&&j.deadlineChecks.filter(c=>c.addendum===1).length===1))
 assert.equal((await run(page(one+other+base+copy),pins(amended))).total,0)
 const lot=await run(page(base+copy+row(label.replace('Lot 1','Lot 2'))))
 assert.equal(lot.total,4)
 assert.equal(lot.jobs.find(j=>j.label.endsWith('Lot 2 ('+id+')')).deadlineChecks.length,1)
})

test('same-title Maryland posting dates compare as sets and survive a whole-link absence',async()=>{
 const {retain}=await import('../src/backlog.js')
 const {register}=await import('../src/register.js')
 const {noticeChanges}=await import('../src/review.js')
 const b=slots.find(x=>x.format==='gc')
 const day=n=>'<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/812.htm">Printed tote bags (3680102)</a><strong>Maryland</strong>Posted:</span> 12/'+n+'/2026< Due:</span> 01/14/2027<'
 const parse=(...days)=>parseBoard(b,days.map(day).join(''))
 const a=parse(19,20),flipped=parse(20,19),edit=parse(18,20),one=parse(20),empty={items:[]}
 assert.equal(a.items.length,2)
 assert.deepEqual(noticeChanges(a.items,flipped.items),{added:[],removed:[],revised:[]})
 for(const next of [edit,one]){
  assert.deepEqual(noticeChanges(a.items,next.items),{added:[],removed:[],revised:['3680102']})
  // The partial removal keeps the earlier posting as evidence.
  // Only the combined view can determine whether the link disappeared.
  const missing=retain(null,a,next,at)
  assert.deepEqual(missing.items.map(i=>i.posted),next===one?['2026-12-19']:[])
  const [visible]=combine([{...b,...next,missing,attempted:at,checked:at}],Date.parse(at))
  assert.equal(visible.missing.items.length,0)
  assert.equal(visible.items.length,1)
  assert.equal(visible.items[0].posted,'2026-12-20')
 }
 for(const prior of [a,flipped]){
  const old=retain(null,prior,empty,at)
  assert.deepEqual(old.items.map(x=>x.posted).sort(),['2026-12-19','2026-12-20'])
  assert.equal(retain(old,empty,empty,at).items.length,2)
  const partial=retain(old,empty,one,at)
  assert.deepEqual(partial.items.map(i=>i.posted),['2026-12-19'])
  assert.deepEqual(retain(partial,one,prior,at).items,[])
  const directory=register(prior.items,null,at)
  assert.equal(directory.rows.length,2)
  assert.equal(register([],directory,at).rows.filter(r=>r[6]).length,2)
  const remaining=register(one.items,directory,at).rows
  assert.deepEqual(remaining.map(r=>[r[7],!!r[6]]),[['2026-12-20',false],['2026-12-19',true]])
 }
})

test('two literal county subjects on one number keep separate exact conflicts after one disappears',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {retain}=await import('../src/backlog.js')
 const id='3650214',label='Printed tote bags for schools Lot 1',alt=label.replace(' Lot',', Lot')
 const issuer={...item,id,label,posted:'2026-12-18',buyer:'County Purchasing',state:undefined,
  href:additions.find(x=>x.key==='mdopen').url+'&number='+id}
 const second={...issuer,label:alt,due:'2027-01-13'}
 const board={...slots.find(x=>x.format==='gc'),checked:at,attempted:at}
 const row=(title,suffix='',link='812',posted='19')=>
  '<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/'+link+'.htm">'+title+' ('+id+suffix+')</a><strong>Maryland</strong>Posted:</span> 12/'+posted+'/2026< Due:</span> 01/14/2027<'
 const run=(items,html,missing,receipts={},now=at)=>plan([{...feed('mdopen',items),missing},
  ...combine([{...board,...parseBoard(board,html)}],Date.parse(now))],{records:[]},[],[],now,receipts)
 const defer=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-01-16T05:00:00Z']))
 const a=row(label),b=row(alt),one=await run([issuer],a+b)
 const both=await run([issuer,second],a+b,undefined,defer(one))
 assert.equal(both.total,4)
 assert.equal(new Set(both.jobs.map(j=>j.key)).size,4)
 for(const j of both.jobs){
  assert.equal(j.type,'verify date')
  assert.equal(j.due,null)
  assert.deepEqual(j.deadlineChecks.map(c=>c.due),[j.label.startsWith(alt)?second.due:issuer.due,'2027-01-14'])
 }
 assert.equal((await run([second,issuer],b+a,undefined,defer(both))).total,0)
 const lost=retain(null,feed('mdopen',[issuer,second]),feed('mdopen',[issuer]),at)
 assert.deepEqual(lost.items.map(i=>i.label),[alt])
 const missing=await run([issuer],a+b,lost,defer(both))
 assert.deepEqual(missing.jobs.map(j=>j.type).sort(),['missing','verify date'])
 assert.ok(missing.jobs.every(j=>j.label.startsWith(alt)&&!j.due))
 assert.equal((await run([issuer],b+a,lost,defer(missing))).total,2)
 const amended=await run([issuer],a+b+row(alt,' Addendum 1','813'),lost)
 assert.equal(amended.total,5)
 assert.ok(amended.jobs.every(j=>!j.due&&j.deadlineChecks.length===(j.label.startsWith(alt)?3:2)))
 const lot=label.replace('Lot 1','Lot 2')
 const other=await run([issuer,{...second,label:lot}],a+row(lot))
 assert.equal(other.total,4)
 assert.ok(other.jobs.every(j=>!j.due&&j.deadlineChecks.length===2))
 const elapsed=await run([issuer],a+b,lost,{},'2027-01-14T05:00:00Z')
 assert.equal(elapsed.total,2)
 assert.ok(elapsed.jobs.every(j=>!j.due&&j.deadlineChecks[0].elapsed))
 assert.equal((await run([issuer],a+b,lost,{},'2027-01-15T05:00:00Z')).total,0)
 assert.equal(retain(lost,feed('mdopen',[issuer]),feed('mdopen',[second,issuer]),at).items.length,0)
})

test('county directory and review retain sibling subjects under a shared URL without a borrowed pass',async()=>{
 const {register}=await import('../src/register.js')
 const {noticeChanges}=await import('../src/review.js')
 const {additions}=await import('../src/opportunities.js')
 const id='3412345',href=additions.find(x=>x.key==='mdopen').url+'&number='+id
 const a={...item,id,href,label:'School supplies Lot A',state:undefined}
 const b={...a,label:'School supplies Lot B'}
 const p={agency:a.buyer,code:id,id:'ES-900',stage:'No bid',url:href,links:[{url:href}],due:a.due}
 const prior=register([a,b],null,at),after=register([a],prior,at)
 assert.equal(after.rows.length,2)
 assert.equal(after.rows.find(r=>r[1]===b.label)[6],at.slice(0,10))
 assert.deepEqual(noticeChanges([a,b],[b,a]),{added:[],removed:[],revised:[]})
 assert.deepEqual(noticeChanges([a,b],[a]).removed,[id])
 const directory=prepare({tracker:[p],blocks:[{...after,state:'MD',key:'mdopen'}]},new Date(at))
 assert.equal(directory.filter(r=>!r.project).length,2)
 assert.equal(directory.find(r=>r.label===a.label).phase,'Verify date')
 const out=await plan([feed('mdopen',[a,b])],{records:[]},[],[p],at)
 assert.equal(out.total,2)
 assert.ok(out.jobs.every(j=>!j.project))
})

test('directory holds the live county date when an overlapping earlier mirror disappears',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const id='3671234',label='Reusable library card sets Lot 1'
 const href=additions.find(x=>x.key==='mdopen').url+'&number='+id
 const link='https://www.governmentcontracts.us/government-contracts/opportunity-details/412.htm'
 const county=[id,label,'Libraries','2027-01-12',href,1,'','2026-12-01']
 const earlier=[id,label+' ('+id+')','Maryland · verify issuer','2026-12-19',link,1,'2026-12-20','2026-12-05','','MD']
 const current=[...earlier]
 current[3]=county[3];current[4]=link.replace('412','413');current[6]=''
 const view=(a,b,time=at)=>prepare({tracker:[],blocks:[
  {key:'mdopen',state:'MD',rows:[a]},{platform:'GovernmentContracts.us',rows:[current,b]}]},new Date(time))
 const held=view(county,earlier)
 assert.equal(held.find(r=>r.url===href).phase,'Verify date')
 assert.equal(held.find(r=>r.url===link).phase,'Removed')
 for(const [i,value] of [[1,earlier[1].replace('Lot 1','Lot 2')],[9,'VA'],[7,'2026-12-21'],[4,href]])
  assert.equal(view(county,earlier.with(i,value)).find(r=>r.url===href).phase,'Open')
 assert.equal(view(county.with(7,'2026-12-20'),earlier).find(r=>r.url===href).phase,'Open')
 assert.equal(view(county,earlier,'2027-01-13T05:00:00Z').find(r=>r.url===href).phase,'Expired')
})

test('a matching Orangeburg public notice and SCBO ad do not create a spurious third date alert',()=>{
 const id='FY27-0106',state='SC',posted='2026-12-14',due='2027-01-06'
 const label='Printed totes – School outreach'
 const direct={key:'county45075',state,checked:at,initial:true,stale:true,omitted:0,
  rows:[[id,label,'Orangeburg County, SC',due,'https://sc-orangeburgcounty.civicplus.com/bids.aspx?bidID=218',0,'','','2:00 PM']]}
 const ad={key:'sc',state,checked:at,initial:false,stale:false,omitted:0,
  rows:[[id,label,'Orangeburg County',due,'https://scbo.sc.gov/printad?a=12345',0,'',posted]]}
 const gc={key:'gc1',platform:'GovernmentContracts.us',checked:at,rows:[
  [id,'Printed totes - School outreach ('+id+')','South Carolina · verify issuer',due,
    'https://www.governmentcontracts.us/government-contracts/opportunity-details/123.htm',0,'',posted,'',state]]}
 const view=blocks=>prepare({tracker:[],blocks},new Date(at))
 for(const blocks of [[direct,ad,gc],[gc,ad,direct],[gc,{...direct,initial:false,stale:false},ad]]){
  const rows=view(blocks)
  assert.deepEqual(rows.map(r=>r.url).sort(),[ad.rows[0][4],direct.rows[0][4]].sort())
 }
 // A second county lot must survive. The original mirror still
 // resolves to the single matching state advertisement.
 const another=structuredClone(direct)
 another.rows[0][1]+=' lot 2'
 assert.deepEqual(view([another,ad,gc]).map(r=>r.label).sort(),[label,label+' lot 2'])
 for(const edit of [(a,b,c)=>c.rows[0][7]='2026-12-15',(a,b)=>b.rows[0][2]='School District',
   (a,b)=>b.rows[0][4]+='&a=1',a=>a.rows[0][4]+='0#other',a=>a.initial=false,
   (a,b)=>b.stale=true,(a,b,c)=>c.rows[0][1]+=' Addendum 1',
   (a,b,c)=>c.rows[0][0]='FY270106',a=>a.rows.push([...a.rows[0]])&& (a.rows[1][4]+='1')]){
  const copy=structuredClone([direct,ad,gc])
  edit(...copy)
  assert.ok(view(copy).some(r=>r.platform===gc.platform),String(edit))
 }
})

test('an aged-out Maryland detail URL cannot transfer a decision to another code',async()=>{
 const {register}=await import('../src/register.js')
 const href='https://www.governmentcontracts.us/government-contracts/opportunity-details/44444.htm'
 const copy={...item,state:'MD',buyer:'Maryland · verify issuer',id:'7391002',label:'Paper towels (7391002)',href,posted:'2026-12-18'}
 const older={...copy,id:'7391001',label:'Paper towels (7391001)',posted:'2026-10-14',due:'2026-11-01'}
 const prior=register([older],null,'2026-10-18T12:00:00.000Z')
 const gc={platform:'GovernmentContracts.us',...register([copy],prior,at)}
 assert.equal(gc.rows.length,1)
 const old={id:'ES-900',agency:'First County, MD',code:older.id,url:href,links:[{url:href}],stage:'No bid',name:'Former purchase'}
 const current={...old,id:'ES-901',code:copy.id,due:copy.due,name:'Current purchase'}
 const view=(tracker,block=gc)=>prepare({tracker,blocks:[block]},new Date(at))
 for(const due of [undefined,copy.due,'2027-01-20']){
  const tracker=[{...old,due}]
  const [j]=await jobs([],[copy],tracker)
  assert.deepEqual([j.id,j.project,j.type],[copy.id,undefined,'screen'])
  const rows=view(tracker)
  assert.equal(rows.length,2)
  assert.deepEqual(rows.filter(r=>r.project).map(r=>r.id),[old.code])
  assert.equal(rows.find(r=>r.id===copy.id).status,'Import match')
 }
 for(const tracker of [[current],[old,current],[current,old]]){
  assert.equal((await jobs([],[copy],tracker)).length,0)
  const hit=view(tracker).find(r=>r.id===copy.id)
  assert.equal(hit.project,current.id)
  assert.equal(hit.platform,gc.platform)
 }
 const other={...current,agency:'Other County, MD',url:item.href,links:[{url:item.href}]}
 assert.equal((await jobs([],[copy],[old,other])).length,1)
 assert.equal(view([old,other]).find(r=>r.platform===gc.platform)?.project,undefined)
 const changed={...current,stage:'Active review',due:'2027-01-10'}
 const recheck=await jobs([],[copy],[old,changed])
 assert.deepEqual(recheck.map(j=>[j.project,j.type]),[[changed.id,'check source'],[changed.id,'recheck']])
 const sameCode={...current,id:'ES-902'}
 assert.equal(view([sameCode,current]).find(r=>r.platform===gc.platform).project,undefined)
 assert.equal((await jobs([],[copy],[sameCode,current]))[0].project,undefined)
 const retained={...older,due:'2026-12-19'}
 const live={...gc,...register([copy],register([retained],null,at),at)}
 assert.equal(live.rows.length,2)
 assert.equal(view([old],live).find(r=>r.id===copy.id).phase,'Verify date')
})

test('a shared county query keeps elapsed lot evidence without reopening it or lending a vote',async()=>{
 const {additions}=await import('../src/opportunities.js')
 const {register}=await import('../src/register.js')
 const {retain}=await import('../src/backlog.js')
 const id='3650214',href=additions.find(x=>x.key==='mdopen').url+'&number='+id
 const early={...item,id,href,buyer:'County Purchasing',state:undefined,posted:'2026-12-18',label:'Printed tote bags Lot A'}
 const current={...early,label:'Printed tote bags Lot B',due:'2027-01-18'}
 const mirror={...early,buyer:'Maryland · verify issuer',label:early.label+' ('+id+')',state:'MD',
  posted:'2026-12-20',due:'2027-01-15',href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/812.htm'}
 const record={id:'ES-999',agency:early.buyer,code:id,name:early.label,url:href,links:[{url:href}],stage:'No bid',due:early.due}
 const before='2027-01-13T04:59:59Z',after='2027-01-13T05:00:00Z'
 const both=[early,current],prior=register(both,null,at)
 const secondary={...register([mirror],null,at),key:'gc',platform:'GovernmentContracts.us',state:'MD'}
 for(const list of [both,[current,early],[current]]){
  const county={...register(list,prior,after),key:'mdopen',state:'MD'}
  const primary={...feed('mdopen',list),missing:retain(null,feed('mdopen',both),feed('mdopen',list),after)}
  const work=now=>plan([primary,feed('gc',[mirror])],{records:[]},[],[record],now)
  const cards=now=>prepare({tracker:[record],blocks:[secondary,county]},new Date(now)).filter(r=>r.project!==record.id)
  const previous=cards(before),live=cards(after)
  const phase=(rows,label)=>rows.find(r=>r.label===label)?.phase
  const result=await work(after)
  assert.deepEqual(result.jobs.map(j=>j.label).sort(),[current.label,mirror.label].sort())
  assert.ok(result.jobs.every(j=>!j.project))
  assert.ok(result.jobs.find(j=>j.label===mirror.label).deadlineChecks.some(c=>c.elapsed&&c.due===early.due))
  assert.equal(live.length,3)
  assert.equal(phase(previous,early.label),list.length===1?'Removed':'Verify date')
  assert.equal(phase(live,early.label),list.length===1?'Removed':'Expired')
  for(const row of [current,mirror])assert.equal(phase(live,row.label),'Verify date')
 }
})

test('a same-day county repost keeps live and missing addenda on one lot, independently of a sibling vote',async()=>{
 const {montgomeryUrl}=await import('../public/notice-key.js')
 const {register}=await import('../src/register.js')
 const now='2027-01-13T05:00:00Z',id='3650214',href=montgomeryUrl+'&number='+id
 const old={...item,id,href,buyer:'County Purchasing',state:undefined,posted:'2026-12-20',label:'Printed tote bags Lot A'}
 const again={...old,posted:old.due,due:'2027-01-16'}
 const sibling={...old,label:'Printed tote bags Lot B',due:'2027-01-20'}
 const index=(i,n)=>({...i,href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/90'+n+'.htm',
  state:'MD',buyer:'Maryland · verify issuer',label:i.label+' ('+id+' Addendum '+n+')'})
 const current=index(again,2),missing={...index(again,1),due:'2027-01-14',missingSince:now}
 const other=index(sibling,3)
 const owner=(i,n)=>({id:'ES-99'+n,name:i.label,agency:'County Purchasing',stage:'Preparing',code:id,
  revision:'one',links:[{url:i.href}],url:i.href,due:i.due+'T13:00'})
 const linked=owner(current,1),separate=owner(other,2)
 const records=[linked,separate]
 const choices=records.map((p,i)=>({choice:'produce',id:p.id,revision:'one',sequence:i+1}))
 const run=(absent,reverse=false,receipts={})=>{
  const issuer=feed('mdopen',[again,sibling,old])
  const gc={...feed('gc',[current,other]),missing:{items:[absent]}}
  if(reverse){issuer.items.reverse();gc.items.reverse()}
  return plan([issuer,gc],{records:[]},choices,records,now,receipts)
 }
 const initial=await run(missing)
 const deferred=Object.fromEntries(initial.jobs.filter(j=>j.key).map(j=>[j.key,'2027-01-14T00:00:00Z']))
 for(const result of [initial,await run(missing,true)]){
  assert.equal(result.jobs.find(j=>j.project===linked.id).type,'check source')
  assert.equal(result.jobs.find(j=>j.project===separate.id).type,'prepare')
  const group=result.jobs.filter(j=>j.label?.startsWith(old.label))
  assert.equal(group.length,3)
  assert.equal(group.find(j=>j.href===missing.href).type,'missing')
  assert.equal(new Set(group.map(j=>j.key)).size,3)
  assert.ok(group.every(j=>j.due===null&&j.deadlineChecks.length===4&&
   j.deadlineChecks.some(d=>d.due===old.due&&d.elapsed)&&!j.deadlineChecks.some(d=>d.href===other.href)))
 }
 assert.equal((await run(missing,true,deferred)).jobs.filter(j=>j.key).length,0)
 const renewed=await run({...missing,rev:'changed'},true,deferred)
 assert.equal(renewed.jobs.filter(j=>j.key).length,3)
 const blocks=[{key:'mdopen',state:'MD',...register([sibling,again,old],null,now)},
  {key:'gc',platform:'GovernmentContracts.us',...register([other,current],register([missing],null,now),now)}]
 const cards=prepare({tracker:records,blocks},new Date(now))
 assert.equal(cards.find(r=>r.url===href&&r.due===old.due).phase,'Expired')
 assert.equal(cards.find(r=>r.url===current.href).phase,'Verify date')
 assert.equal(cards.find(r=>r.url===missing.href).phase,'Removed')
})

test('an index recrawl cannot move the missing date back to an older copy',async()=>{
 const {noticeCSV}=await import('../public/directory.js')
 const {register}=await import('../src/register.js')
 const board=(items,missing,checked=at)=>{
  const previous=register(items,null,'2026-12-15T12:00:00Z')
  const absent=register([],previous,missing+'T14:00:00Z')
  return {platform:'GovernmentContracts.us',state:'NY',...register([],absent,checked)}
 }
 const a={...index,posted:'2026-12-12',groups:[],href:index.href+'/older'}
 const b={...index,posted:'2026-12-13',href:index.href+'/later'}
 const early=board([a],'2026-12-17'),late=board([b],'2026-12-18','2026-12-19T15:00:00Z')
 const view=blocks=>prepare({tracker:[],blocks},new Date(at))
 const expected=view([late])
 assert.equal(expected[0].removed,'2026-12-18')
 for(const blocks of [[early,late],[late,early]]){
  assert.deepEqual(view(blocks),expected)
  const csv=noticeCSV(view(blocks))
  assert.match(csv,/later/)
  assert.doesNotMatch(csv,/older|2026-12-17/)
 }
 // A single page can retain two paths. Keep its whole winning
 // observation as priority-preserving input order changes.
 const together={...early,rows:[...early.rows,...late.rows]}
 for(const list of [together.rows,together.rows.toReversed()]){
  const copy={...together,rows:list}
  assert.deepEqual(view([copy]),view([{...early,rows:late.rows}]))
  const returned=block([a],'GovernmentContracts.us')
  assert.deepEqual(view([copy,returned]),view([returned]))
  assert.deepEqual(view([returned,copy]),view([returned]))
 }
 const tied=board([a,b],'2026-12-18')
 const winner=view([tied])
 assert.deepEqual(view([{...tied,rows:tied.rows.toReversed()}]),winner)
 assert.ok(tied.rows.some(r=>JSON.stringify(view([{...tied,rows:[r]}]))===JSON.stringify(winner)))
 const lot=board([{...a,label:'Paper towels (Lot 2)'}],'2026-12-19')
 assert.equal(view([tied,lot]).length,2)
})

test('equivalent live index copies keep a stable whole route through recrawl and sibling loss',async()=>{
 const {noticeCSV}=await import('../public/directory.js')
 const {register}=await import('../src/register.js')
 const title='Printed tote bags (ABC123)'
 const make=(path,posted,label=title)=>({...index,label,posted,href:index.href+'/'+path})
 const a=make('a','2026-12-14'),b=make('b','2026-12-15'),c=make('c',b.posted)
 const prefix=make('0',b.posted,index.id+' '+title)
 const extra=make('extra',b.posted,'Printed tote bags (ABC123 Addendum 1)')
 const project={id:'ES-100',code:index.id,agency:index.buyer,due:index.due,stage:'Preparing',url:item.href}
 const page=(items,prior,order=0)=>({key:'gc'+order,order,platform:'GovernmentContracts.us',state:'NY',
  ...register(items,prior,at)})
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,url:c.href}]]){
  const view=blocks=>prepare({tracker,blocks},new Date(at))
  const pinned=tracker[0]?.url===c.href
  const copies=tracker.length?[prefix,a,c,b]:[a,c,b]
  const prior=page(copies)
  for(const order of [copies,copies.toReversed(),[b,...copies.slice(0,-1)]]){
   const expected=view([page([pinned?c:b])])
   const current=page(order,prior)
   assert.deepEqual(view([current]),expected)
   assert.equal(noticeCSV(view([current])),noticeCSV(expected))
   const survivor=page([a],current)
   assert.deepEqual(view([survivor]),view([page([a])]))
   assert.deepEqual(view([page(order,survivor)]),expected)
   // Another configured board still has its original priority.
   const sibling=page([a],null,0),other={...current,order:1,key:'gc1'}
   for(const blocks of [[sibling,other],[other,sibling]])assert.deepEqual(view(blocks),view([sibling]))
  }
 }
 const distinct=prepare({tracker:[],blocks:[page([a,b,extra])]},new Date(at))
 assert.deepEqual(distinct.map(r=>r.url).sort(),[b.href,extra.href].sort())
})

test('lost JCPS verification keeps exact amendment evidence on separate checks until recovery',async()=>{
 const id='JCPS-1234',label=id+' Printed supplies'
 const primary={...item,id,label,state:'KY',href:'https://example.org/bids#'+id}
 const older={...index,id,label,state:'KY',buyer:'Kentucky · verify issuer',due:'2027-01-05'}
 const extra={...older,label:'ADDENDUM #1: '+label,href:'https://example.org/add',due:item.due}
 const run=(items,patch={},receipts={})=>plan([{...feed('kyjcps',[primary]),...patch},feed('gc',items)],{records:[]},[],[],at,receipts)
 const current=await run([older,extra])
 const until='2026-12-22T00:00:00Z'
 const prior={[current.jobs[0].key]:until,[(await run([])).jobs[0].key]:until}
 const down={status:'failed'}
 const checks=await run([older,extra],down,prior)
 assert.equal(checks.total,3)
 assert.equal(new Set(checks.jobs.map(j=>j.key)).size,3)
 for(const j of checks.jobs){
  assert.equal(j.type,'verify date')
  assert.equal(j.due,null)
  assert.match(j.note,/district.*unavailable/i)
  assert.deepEqual(j.deadlineChecks.map(c=>[c.href,c.due]),
   [primary,extra,older].map(i=>[i.href,i.due]))
  const markup=deadlineSources(j)
  assert.match(markup,/JCPS listing \(last saved copy\)/)
  assert.match(markup,/Secondary index · Addendum 1/)
  assert.match(markup,/Jan 5, 2027/)
  assert.equal((markup.match(/Jan 12, 2027/g)||[]).length,2)
  assert.ok(j.deadlineChecks.slice(1).every(x=>x.indexEvidence.content.length===24))
 }
 const one={[checks.jobs[0].key]:until}
 for(const patch of [down,{status:'stale'},{health:{condition:'transient',stale:false}},
   {health:{condition:'current',manualHold:true}},{originVerified:false},{pages:2,refreshed:1}]){
  const data=await run([extra,older],patch,one)
  assert.deepEqual(data.jobs.map(j=>j.key).sort(),checks.jobs.slice(1).map(j=>j.key).sort())
  assert.equal(data.deferred,1)
 }
 assert.deepEqual((await run([extra,older],{},one)).jobs,current.jobs)
 const many=Array.from({length:9},(_,i)=>({...extra,href:extra.href+i,label:'ADDENDUM #'+(i+1)+': '+label}))
 const large=await run(many,down)
 assert.equal(large.total,10)
 assert.equal(new Set(large.jobs.map(j=>j.deadlineGroup.group)).size,1)
 for(const j of large.jobs){
  assert.equal(j.deadlineGroup.observations,10)
  assert.equal(j.deadlineChecks.length,j.feed==='gc'?2:10)
  assert.ok(j.deadlineChecks.some(c=>c.href===j.href))
  if(j.feed==='gc')assert.match(deadlineSources(j),/2 of 10 shown/)
 }
 const revised=await run([older,{...extra,label:'ADDENDUM #2: '+label}],down,one)
 assert.equal(revised.total,3)
 assert.ok(revised.jobs.every(j=>checks.jobs.every(old=>old.key!==j.key)))
 for(const change of [{label:label+' Lot 1'},{label:'Cancelled '+label},{buyer:'Ohio · verify issuer',state:'OH'}]){
  assert.ok((await run([{...older,...change}],down)).jobs.every(j=>!j.deadlineChecks))
 }
})

test('tracked index history keeps the last disappearance and the exact route on equal days',async()=>{
 const {noticeCSV}=await import('../public/directory.js')
 const {register}=await import('../src/register.js')
 const title='Printed tote bags (ABC123)'
 const make=(path,label=title)=>({...index,label,posted:'2026-12-14',href:index.href+'/'+path})
 const prefix=make('0',index.id+' '+title),a=make('a'),b=make('b')
 const lot={...make('lot','Printed tote bags Lot 2 (XYZ789)'),id:'XYZ789'}
 const page=(items,prior,day=20)=>({key:'gc',order:0,platform:'GovernmentContracts.us',state:'NY',
  ...register(items,prior,'2026-12-'+day+'T12:00:00Z')})
 for(const url of [item.href,b.href])for(const choice of ['pass','produce']){
  const tracker=[{id:'ES-100',code:index.id,agency:index.buyer,due:index.due,stage:'Preparing',url,choice}]
  const view=(board,when=at)=>prepare({tracker,blocks:[board]},new Date(when))
  const winner=url===b.href?b:a
  const expected=view(page([],page([winner],null,17)))
  assert.equal(expected[0].removed,'2026-12-20')
  assert.equal(expected[0].project,'ES-100')
  for(const order of [[a,prefix,b],[b,prefix,a],[prefix,b,a]]){
   const prior=page(order,null,17)
   const lost=page([],prior)
   assert.deepEqual(view(lost),expected)
   assert.deepEqual(view(page(order,lost)),view(page([winner])))
   const staggered=page([],page([prefix],prior,19))
   const last=view(page([],page([prefix],null,17)))
   for(const rows of [staggered.rows,staggered.rows.toReversed()]){
    const copy={...staggered,rows}
    assert.deepEqual(view(copy),last)
    assert.equal(noticeCSV(view(copy)),noticeCSV(last))
    assert.deepEqual(view(page([b],copy)),view(page([b])))
    assert.deepEqual(view(copy,'2027-01-22T12:00:00Z'),view(page([]),'2027-01-22T12:00:00Z'))
   }
   const separate=view(page([lot],lost))
   assert.equal(separate.length,2)
   assert.equal(separate.find(x=>x.url===lot.href).project,undefined)
   assert.deepEqual(separate.filter(x=>x.project),expected)
  }
 }
})

test('a numbered secondary lot cannot take a same-day decision from a different link',async()=>{
 const project={id:'ES-901',agency:'District, NY',stage:'No bid',code:index.id,due:index.due+'T14:00'}
 const title='Printed tote bags (ABC123)'
 const prior={...index,label:title,posted:'2026-12-14',href:index.href+'/prior'}
 const lost={...prior,missingSince:at}
 for(const marker of ['Lot 2','Lot #3','LOT No. 4a','LOT: A','(Lot 5)']){
  const lot={...prior,label:'Printed tote bags '+marker+' (ABC123)',href:index.href+'/lot'}
  const tracker={...project,url:prior.href,choice:'pass'}
  const old=block([prior],'GovernmentContracts.us')
  old.rows[0][6]='2026-12-19'
  const board=block([lot],'GovernmentContracts.us')
  for(const blocks of [[old,board],[board,old],[board]]){
   const result=prepare({blocks,tracker:[tracker]},new Date(at))
   const next=result.find(r=>r.url===lot.href)
   assert.deepEqual([next?.phase,next?.project,next?.status],['Verify date',undefined,'Import match'])
   assert.equal(result.filter(r=>r.status==='Passed').length,1)
  }
  const record={...project,links:[{url:prior.href}]}
  const check=async (items,missing,receipts={})=>plan([{...feed('gc',items),missing:{items:missing}}],
   {records:[]},[],[record],at,receipts)
  const [fresh]=(await check([lot],[])).jobs
  assert.equal(fresh?.type,'verify date')
  assert.equal(fresh.project,undefined)
  assert.match(fresh.note,/lot/)
  const data=await check([lot],[lost])
  assert.equal(data.total,1)
  assert.equal(data.jobs[0].key,fresh.key)
  const receipts={[fresh.key]:'2026-12-22T00:00:00Z'}
  assert.equal((await check([lot],[lost],receipts)).total,0)
  assert.equal((await check([{...lot,label:lot.label+' Revised'}],[lost],receipts)).total,1)
  assert.equal((await jobs([],[lot],[{...record,links:[{url:lot.href}]}])).length,0)
  const exact=prepare({blocks:[board],tracker:[{...tracker,url:lot.href}]},new Date(at))
  assert.equal(exact.length,1)
  assert.equal(exact[0].status,'Passed')
 }
})

test('a reused index detail cannot transfer a decision between numbered lots',async()=>{
 const href='https://www.governmentcontracts.us/government-contracts/opportunity-details/1234.htm'
 const lot=n=>({...index,label:'Printed bags Lot '+n+' (ABC123)',href})
 const holder={id:'ES-901',name:'Printed bags (LOT No. 4a)',code:index.id,agency:'District, NY',
  due:index.due+'T14:00',stage:'No bid',links:[{url:href}]}
 const first=lot('#4A'),second=lot('4B')
 const view=(items,records)=>prepare({blocks:[block(items,'GovernmentContracts.us')],
  tracker:records.map(p=>({...p,url:p.links[0].url,choice:'pass'}))},new Date(at))
 for(const due of [holder.due,'2027-01-10T15:00']){
  const owner={...holder,due}
  for(const items of [[second],[second,first],[first,second]]){
   const rows=view(items,[owner])
   const fresh=rows.find(r=>r.label===second.label)
   assert.deepEqual([fresh?.project,fresh?.phase,fresh?.status],[undefined,'Verify date','Import match'])
   assert.equal(rows.filter(r=>r.status==='Passed').length,1)
   const work=await jobs([],items,[owner])
   const pending=due===holder.due?[second]:items
   assert.deepEqual(work.map(j=>j.label).sort(),pending.map(j=>j.label).sort())
   assert.ok(work.every(j=>j.type==='verify date'&&!j.project))
  }
 }
 const active={...holder,stage:'Preparing',due:'2027-01-11T15:00'}
 const recheck=(await jobs([],[first],[active])).find(j=>j.feed==='gc')
 assert.deepEqual([recheck?.project,recheck?.type],[active.id,'recheck'])
 const sibling={...holder,name:'Bags LOT 4B',id:'ES-902'}
 for(const records of [[holder,sibling],[sibling,holder]]){
  for(const items of [[first,second],[second,first]]){
   const rows=view(items,records)
   assert.equal(rows.length,2)
   assert.equal(rows.find(r=>r.label===first.label).project,holder.id)
   assert.equal(rows.find(r=>r.label===second.label).project,sibling.id)
   assert.deepEqual(await jobs([],items,records),[])
  }
  const ambiguous=records.map(p=>({...p,name:holder.name}))
  assert.equal(view([first],ambiguous).find(r=>r.label===first.label)?.phase,'Verify date')
  assert.equal((await jobs([],[first],ambiguous))[0]?.type,'verify date')
 }
})

test('a non-primary public lot detail identifies only the reviewed lot on the directory and work queue',async()=>{
 const {directoryProject}=await import('../src/directory.js')
 const href='https://www.governmentcontracts.us/government-contracts/opportunity-details/1234.htm'
 const first={...index,href,label:'Paper towels Lot 7'}
 const other={...first,label:'Paper towels Lot 8'}
 const main='https://example.org/issuer'
 const p={id:'ES-902',code:index.id,name:'Towels lot 7',agency:'District, NY',stage:'No bid',due:index.due+'T14:00',
  links:[main,href,href,href+'?x=1',href.replace('1234','9999'),'https://example.org/hidden'].map(url=>({url,name:'hidden'}))}
 const shown=new Set([href,href+'?x=1','https://example.org/hidden'])
 const reviewed=directoryProject(p,{choice:'pass'},new Set(),shown)
 assert.doesNotMatch(JSON.stringify(reviewed),/hidden|9999|\?x=/)
 assert.equal(JSON.stringify(reviewed).split(href).length,2)
 const rows=prepare({blocks:[block([first,other],'GovernmentContracts.us')],tracker:[reviewed]},new Date(at))
 assert.equal(rows.find(r=>r.label===first.label)?.status,'Passed')
 assert.equal(rows.find(r=>r.label===other.label)?.phase,'Verify date')
 assert.deepEqual((await jobs([],[first,other],[p])).map(j=>j.label),[other.label])
})

test('a generic reviewed detail cannot choose a numbered sibling by row order or lend a pass to a new day',async()=>{
 const a={...index,label:'Tote bags Lot 1'},b={...index,label:'Tote bags Lot 2'}
 const owner={id:'ES-905',name:'Tote bags',code:index.id,agency:'District, NY',stage:'No bid',
  due:index.due+'T14:00',links:[{url:index.href}]}
 const view=(items,records)=>prepare({blocks:[block(items,'GovernmentContracts.us')],
  tracker:records.map(p=>({...p,url:index.href,choice:'pass'}))},new Date(at))
 for(const items of [[a,b],[b,a]]){
  const rows=view(items,[owner])
  assert.equal(rows.filter(r=>r.phase==='Verify date').length,2)
  assert.equal(rows.find(r=>r.project)?.label,owner.name)
  const work=await jobs([],items,[owner])
  assert.equal(work.length,2)
  assert.ok(work.every(j=>j.type==='verify date'&&!j.project))
  assert.equal(new Set(work.map(j=>j.key)).size,2)
 }
 const prior={...owner,name:'Tote bags Lot 1',due:'2027-01-11T14:00'}
 const current={...owner,name:'Tote bags Lot 1',id:'ES-906'}
 assert.equal(view([a],[prior]).find(r=>!r.project)?.phase,'Verify date')
 assert.equal((await jobs([],[a],[prior]))[0]?.type,'verify date')
 for(const records of [[prior,current],[current,prior]]){
  assert.equal(view([a],records).find(r=>r.project===current.id)?.label,a.label)
  assert.equal(view([a],records).find(r=>r.project===prior.id)?.source,'Easy Supply')
  assert.deepEqual(await jobs([],[a],records),[])
 }
})

test('a missing index original or addendum cannot clear the JCPS outage warning',async()=>{
 const id='JCPS-1234',label=id+' Printed supplies'
 const primary={...item,id,label,state:'KY',href:'https://example.org/bids#'+id}
 const original={...index,id,label,state:'KY',buyer:'Kentucky · verify issuer',due:'2027-01-05'}
 const extra={...original,label:'ADDENDUM #1: '+label,href:'https://example.org/add',due:item.due}
 const all=[original,extra],until='2026-12-22T00:00:00Z'
 const run=(missing,status='failed',receipts={},since=at)=>plan([
  {...feed('kyjcps',[primary]),status},
  {...feed('gc',all.filter(i=>!missing.includes(i))),missing:{items:missing.map(i=>({...i,missingSince:since}))}}
 ],{records:[]},[],[],at,receipts)
 const defer=jobs=>Object.fromEntries(jobs.map(j=>[j.key,until]))
 const down=await run([]),fresh=await run([],'updated')
 for(const missing of [[original],[extra],all]){
  const result=await run(missing,'failed',defer(down.jobs))
  assert.equal(result.total,3)
  assert.equal(result.deferred,0)
  for(const j of result.jobs){
   const lost=missing.some(i=>i.href===j.href)
   assert.equal(j.type,lost?'missing':'verify date')
   assert.equal(j.due,null)
   assert.equal(j.missingSince,lost?at:undefined)
   assert.deepEqual(j.deadlineChecks.map(r=>[r.href,r.due,r.missingSince]),
    [primary,extra,original].map(i=>[i.href,i.due,missing.includes(i)?at:undefined]))
   assert.equal((deadlineSources(j).match(/No longer listed/g)||[]).length,missing.length)
  }
  const receipt=defer(result.jobs.filter(j=>j.type==='missing'))
  const replay=await run(missing,'failed',receipt)
  assert.equal(replay.deferred,missing.length)
  assert.deepEqual(replay.jobs,result.jobs.filter(j=>j.type!=='missing'))
  const previous=defer(result.jobs)
  assert.equal((await run(missing,'failed',previous,'2026-12-19T15:00:00Z')).total,3)
  const healthy=await run(missing,'updated',previous)
  assert.equal(healthy.total,1+missing.length)
  assert.equal(healthy.jobs.filter(j=>j.type==='missing').length,missing.length)
  assert.equal(healthy.jobs.find(j=>j.feed==='kyjcps').indexChecks?.length||0,2-missing.length)
  assert.deepEqual((await run([],'updated',previous)).jobs,fresh.jobs)
  assert.deepEqual((await run([],'failed',previous)).jobs,down.jobs)
 }
})

test('hyphenated index lot suffixes keep independent votes and receipts after a sibling disappears',async()=>{
 const a={...index,label:'Uniforms Lot 4-A'},b={...index,label:'Uniforms Lot 4-B'}
 const record={id:'ES-906',name:a.label,code:index.id,agency:'District, NY',
  stage:'No bid',due:index.due+'T14:00',links:[{url:a.href}]}
 const run=(items,missing=[],receipts={})=>plan([{...feed('gc',items),missing:{items:missing}}],
  {records:[]},[],[record],at,receipts)
 const prefix='District uniforms and accessories for all campuses '
 assert.equal((await jobs([{...item,label:prefix+a.label}],[{...b,label:prefix+b.label}])).length,2)
 const [fresh]=(await run([b])).jobs
 assert.equal(fresh?.type,'verify date')
 const prior={[fresh.key]:'2026-12-22T00:00:00Z'}
 const lost={...a,missingSince:at}
 assert.deepEqual((await run([b],[lost])).jobs,[fresh])
 assert.equal((await run([b],[lost],prior)).deferred,1)
 assert.equal((await run([{...b,label:'Uniforms Lot 4-C'}],[lost],prior)).total,1)
 const board=block([a,b],'GovernmentContracts.us')
 board.rows[0][6]='2026-12-19'
 const rows=prepare({blocks:[board],tracker:[{...record,choice:'pass',url:a.href}]},new Date(at))
 assert.equal(rows.find(r=>r.project===record.id)?.phase,'Removed')
 assert.equal(rows.find(r=>!r.project)?.phase,'Verify date')
})

test('JCPS outage binds a suppressed agreeing mirror without adding a screening task',async()=>{
 const id='JCPS-1234',label=id+' Printed supplies'
 const primary={...item,id,label,state:'KY',href:'https://example.org/district#'+id}
 const twin={...index,id,label,state:'KY',buyer:'Kentucky · verify issuer',href:'https://example.org/twin',rev:'one'}
 const earlier={...twin,due:'2027-01-05',href:'https://example.org/old'}
 const lost={...earlier,missingSince:at}
 const board=slots.find(x=>x.format==='gc')
 const run=(copy,receipts={},reappear=false,status='failed',reverse=false)=>{
  const pages=[{...board,key:'gc1',items:copy?[copy]:[],missing:{items:[lost]}},
   {...board,key:'gc2',items:reappear?[earlier]:[]}]
  return plan([{...feed('kyjcps',[primary]),status},...combine(reverse?pages.reverse():pages,Date.parse(at))],
   {records:[]},[],[],at,receipts)
 }
 const defer=jobs=>Object.fromEntries(jobs.map(j=>[j.key,'2026-12-22T00:00:00Z']))
 const down=await run(twin)
 assert.deepEqual(down.jobs.map(j=>j.type),['missing','verify date'])
 for(const j of down.jobs){
  assert.equal(j.due,null)
  assert.deepEqual(j.deadlineChecks.map(x=>x.href),[primary.href,earlier.href,twin.href])
  assert.equal(j.deadlineChecks[1].missingSince,at)
  assert.equal(j.deadlineChecks[2].indexEvidence.content.length,24)
  assert.equal((deadlineSources(j).match(/No longer listed/g)||[]).length,1)
 }
 const receipts=defer(down.jobs)
 assert.equal((await run(twin,receipts,false,'failed',true)).deferred,2)
 assert.deepEqual((await run(twin,defer([down.jobs[0]]))).jobs,down.jobs.slice(1))
 for(const copy of [null,{...twin,rev:'two'},{...twin,href:twin.href+'-2'},{...twin,posted:'2026-12-19'}]){
  const changed=await run(copy,receipts)
  assert.equal(changed.total,2)
  assert.equal(changed.deferred,0)
 }
 const returned=await run(twin,receipts,true)
 assert.equal(returned.total,2)
 assert.ok(returned.jobs.every(j=>j.type==='verify date'&&j.deadlineChecks.length===3&&
  j.deadlineChecks.every(x=>!x.missingSince)))
 assert.deepEqual((await run(twin,{},true,'failed',true)).jobs,returned.jobs)
 const healthy=await run(twin,receipts,true,'updated')
 assert.equal(healthy.total,1)
 assert.deepEqual(healthy.jobs[0].indexChecks.map(c=>c.href),[earlier.href])
 const quiet=await plan([{...feed('kyjcps',[primary]),status:'failed'},feed('gc',[twin])],{records:[]},[],[],at)
 assert.equal(quiet.total,1)
 assert.equal(quiet.jobs[0].type,'screen')
 assert.equal(quiet.jobs[0].deadlineChecks,undefined)
})
