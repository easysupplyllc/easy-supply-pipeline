import test from 'node:test'
import assert from 'node:assert/strict'
import {plan} from '../src/work.js'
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
 const run=async items=>(await plan([feed('in',items),{...feed('gc',[a,b]),changes:[{at,revised:[id],added:[]}]}],{records:[]},[],[project],at)).jobs
 const list=await run([primary])
 assert.equal(list.length,1)
 assert.equal(list[0].project,project.id)
 assert.equal(list[0].due,item.due)
 assert.equal(list[0].indexChecks[0].due,b.due)
 assert.equal((await run([])).length,2)
})
