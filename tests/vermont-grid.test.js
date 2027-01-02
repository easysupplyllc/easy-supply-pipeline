import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {classify} from '../src/markets.js'
import {supplyLead} from '../public/directory.js'
import {prepare} from '../public/trades.js'

const board=slots.find(s=>s.key==='vt'),at='2026-12-31T22:00:00.000Z'
const heading='<span id="lblTitle">Search Results - All Open Bids</span>'+
 '<select id="ddlSortBy"><option selected="selected" value="BidAddDate">Bid Add Date</option></select>'
const page=body=>'<option>All Open Bids</option>'+heading+'<div><table id="gvResults">'+body+'</table></div>'
const shoes='Safety Shoes and Services'
const card=(id=123,title=shoes,date='12/14/2026')=>'<table>'+
 (date?'<span id="lblRowBreakTitle">'+date+'</span>':'')+
 '<a href="javascript:openPrintView(\'BidPreview.aspx?BidID='+id+'\', \'Window'+id+'\');">'+title+'</a>'+
 '<span id="lblOrganization">Test Agency</span><span id="lblCloseDate">1/12/2027 4:30:00 PM</span></table>'
const read=html=>{
 let block
 const data=parseBoard(board,html,false,rows=>{block=register(rows,null,at)},at)
 return {block,data}
}
const tasks=async(data,receipts={})=>(await plan(combine([{...board,...data,checked:at,attempted:at,status:'updated'}],Date.parse(at)),{records:[]},[],[],at,receipts)).jobs.filter(j=>j.feed==='vt')

test('Vermont attaches grouped post dates to the same cards and screens a mixed footwear order once',async()=>{
 const {data,block}=read(page(card()+card(123,shoes,'')+card(124,'Road repairs','')+card(125,'Bridge engineering','12/10/2026')))
 assert.equal(data.read,3)
 assert.deepEqual(block.rows.map(r=>[r[0],r[5],r[7]]),[['VT-123',1,'2026-12-14'],['VT-124',0,'2026-12-14'],['VT-125',0,'2026-12-10']])
 assert.equal(block.rows[0][8],'4:30 PM')
 assert.equal(data.items.length,1)
 const list=await tasks(data)
 assert.equal(list.length,1)
 const [job]=list
 assert.equal(job.type,'screen')
 assert.equal(job.href,'https://www.vermontbusinessregistry.com/BidPreview.aspx?BidID=123')
 assert.equal(job.due,'2027-01-12')
 assert.match(job.note,/fitting locations.*separately.*4:30 PM.*time zone/)
 const defer={[job.key]:'2027-01-01T06:00:00Z'}
 assert.equal((await tasks(data,defer)).length,0)
 for(const changed of [card().replace('4:30:00','4:30:15'),card().replace('Test Agency','New Agency'),card().replace('12/14','12/15')]){
  const [fresh]=await tasks(read(page(changed)).data,defer)
  assert.notEqual(fresh.key,job.key)
 }
})
test('Vermont refuses ambiguous searches, broken cards and conflicting copies in either order',()=>{
 const html=page(card())
 for(const bad of [page(''),html.replace('Search Results - All Open Bids','Awards'),html.replace('BidAddDate','BidOpenDate'),
  html.replace('Window123','Window122'),html.replace('lblRowBreakTitle','unknown'),html.replace('12/14/2026','1/13/2027'),
  html.replace('1/12','2/29'),html.replace('4:30','4:60'),html.replace(' PM',''),html.replace('lblOrganization','other'),
  html.replace('Test Agency','private@example.org'),html.replace('</table>',''),html+html,
  page(card()+card(124,shoes,'12/15/2026')),page(card()+card(124).replace('openPrintView','otherLink'))])
  assert.throws(()=>read(bad),/layout/)
 for(const other of [card().replace('4:30','4:31'),card().replace('Test Agency','Another'),card(123,'Construction')])
  for(const rows of [card()+other,other+card()])assert.throws(()=>read(page(rows)),/layout/)
})
test('Vermont replaces old filter once without extra calls and keeps evidence on failed refresh',async()=>{
 const before='2026-12-31T14:00:00.000Z'
 const prior={filterVersion:2,checked:before,attempted:before,downloaded:before,items:[],etag:'"old"'}
 let calls=0
 const data=await refresh(board,prior,at,async(url,{headers})=>{
  calls++
  assert.deepEqual(headers,{})
  return new Response(page(card()),{headers:{etag:'"new"'}})
 })
 assert.equal(calls,1)
 assert.equal(data.items.length,1)
 assert.equal(data.filterVersion,3)
 const bad=await refresh(board,data,'2027-01-01T06:00:00.000Z',async()=>new Response(page(card().replace('lblCloseDate','unknown'))))
 assert.equal(bad.failure,'layout')
 assert.equal(bad.checked,at)
 assert.deepEqual(bad.items,data.items)
})
test('named shoes surface on older directory flags without admitting service-only work',()=>{
 for(const label of [shoes,'Safety shoes','Supply and delivery of safety shoes','Safety Shoes & Services']){
  assert.deepEqual(classify(label),['Workwear & safety'])
  assert.equal(supplyLead({label,status:'Other trade'}),true)
 }
 for(const label of ['Safety shoe repair','Safety shoes cleaning services','Safety shoes and services cancelled','Sale of safety shoes','Safety shoes fitting','Safety shoes and services software']){
  assert.deepEqual(classify(label),[])
  assert.equal(supplyLead({label,status:'Other trade'}),false)
 }
})

test('the unzoned Vermont close is advisory on the fresh issuer card and cannot expire a screen early',()=>{
 const checked='2027-01-12T20:47:00.000Z'
 const {block}=read(page(card()))
 const show=(change={},when='2027-01-12T23:30:00.000Z')=>prepare({tracker:[],decisions:[],
  blocks:[{...board,...block,stale:false,initial:false,checked,...change}]},new Date(when))[0]
 assert.equal(show().phase,'Due today')
 assert.equal(show().responseTime,'4:30 PM (verify zone)')
 const wrong=block.rows[0].slice()
 wrong[4]=wrong[4]+'1'
 for(const change of [{initial:true},{stale:true},{omitted:1},{historyGap:true},{checked:at},{rows:[wrong]}])
  assert.equal(show(change).responseTime,undefined)
 assert.equal(show({},'2027-01-13T05:01:00.000Z').phase,'Expired')
})
test('VT must not carry the prior date across an orphan date heading or count hidden duplicate cards',()=>{
 const first=card(),other=card(124,shoes,'')
 assert.throws(()=>read(page(first+'<span id="lblRowBreakTitle">12/12/2026</span>'+other)),/layout/)
 const {data}=read(page(first+first+'<!--'+other+'-->'))
 assert.deepEqual(data.eventGrid,{uniqueEvents:1,repeatedEvents:1})
 assert.equal(data.read,1)
})
test('VT requires a visible results grid and ignores template copies without advancing grouped dates',()=>{
 const body=page(card())
 for(const damaged of ['<template>'+body+'</template>',body.replace('id="gvResults"','hidden id="gvResults"'),
  body.replace('id="lblCloseDate"','id="lblCloseDate" style="display:none"'),
  body.replace('<table>','<table aria-hidden="true">'),body.replace('</div>',''),
  body.replace('<a href','<a hidden href')])assert.throws(()=>read(damaged),/layout/)
 const {block}=read(page(card()+'<template>'+card(127,shoes,'12/10/2026')+'</template>'+card(124,shoes,'')))
 assert.deepEqual(block.rows.map(r=>[r[0],r[7]]),[['VT-123','2026-12-14'],['VT-124','2026-12-14']])
})
