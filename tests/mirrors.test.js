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
