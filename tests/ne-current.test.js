import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'

const board=slots.find(b=>b.key==='neb')
const at='2026-12-31T21:00:00Z'
const tr=(values,tag='td')=>'<tr>'+values.map(v=>'<'+tag+'>'+v+'</'+tag+'>').join('')+'</tr>'
const header=tr(['Posted','Description','Category - NIGP Code','Opening','Type','PCO/Buyer','Solicitation Number','Agency','Updated'],'th')
const row=(id='A1',stamp='01/05/27',type='Invitation to Bid')=>tr([
 '11/23/26','<a href="/materiel/purchasing/'+id+'/'+id+'.html">Printed tote bags</a>',
 '',stamp,type,'private@example.org',id,'Test Agency','12/17/26'])
const page=rows=>'<h3>Current Bid Opportunities</h3><table>'+header+rows+
 '</table><h3>In Process of Being Awarded (No Longer Available For Bidding)</h3><table>'+
 header.replace('Opening','Opening Date')+row('OLD')+'</table><h3>Awarded Bids</h3><table>'+row('OLDER')+'</table>'
function read(html){
 let block
 const result=parseBoard(board,html,false,rows=>{block=register(rows,null,at)},at)
 return {block,source:{...board,...result,status:'updated',checked:at}}
}

test('NE isolates current opportunities and preserves opening separately from receipt',()=>{
 const {source,block}=read(page(row()+row()+row('B2','Continuous','Request for Qualifications')+row('C3','01/15/27','Request for Information')))
 assert.equal(source.read,2)
 assert.deepEqual(source.items.map(i=>i.id),['A1','B2'])
 assert.equal(source.items[0].due,null)
 assert.equal(source.items[0].opening,'2027-01-05')
 assert.equal(source.items[0].posted,'2026-11-23')
 assert.equal(source.items[1].opening,undefined)
 assert.equal(block.rows.length,2)
 assert.equal(block.rows.find(r=>r[0]==='A1')[1],'Bid opening 2027-01-05 · Printed tote bags')
 assert.equal(block.rows.find(r=>r[0]==='B2')[1],'Continuous · Printed tote bags')
 assert.doesNotMatch(JSON.stringify({source,block}),/private@|OLD/)
})
test('NE fails closed on archive-only content, changed boundaries and conflicting duplicates',()=>{
 for(const bad of [page(''),page(row()).replace('Current Bid Opportunities','Awards'),
  page(row()).replace('No Longer Available','Available'),page(row()).replace('Opening','Due'),
  page(row()+row('B2','02/30/27')),page(row()).replace('/materiel/','//other.test/materiel/'),
  page(row()).replace('/purchasing/','/purchasing/../'),page(row()).replace('12/17/26',''),
  page(row()).replace('</td>',''),page(row())+page(row())])assert.throws(()=>read(bad),/layout/)
 for(const alt of [row('A1','01/07/27'),row().replace('Test Agency','Another Agency'),
  row().replace('Invitation to Bid','Request for Information'),row().replace('12/17/26','12/18/26')]){
  for(const rows of [row()+alt,alt+row()])assert.throws(()=>read(page(rows)),/layout/)
 }
})
test('NE date check is unique and an opening change invalidates a deferral',async()=>{
 const raw=read(page(row())).source
 assert.deepEqual((await plan([raw],{records:[]},[],[],at,{})).jobs,[])
 const jobs=async(rows,receipts={})=>{
  const feeds=combine([{...read(page(rows)).source,attempted:at}],Date.parse(at))
  return (await plan(feeds,{records:[]},[],[],at,receipts)).jobs
 }
 const list=await jobs(row()+row())
 assert.equal(list.length,1)
 assert.equal(list[0].type,'verify date')
 assert.match(list[0].note,/opening 2027-01-05.*response deadline/)
 const receipts={[list[0].key]:'2027-01-03T00:00:00Z'}
 assert.equal((await jobs(row(),receipts)).length,0)
 assert.equal((await jobs(row('A1','01/07/27'),receipts)).length,1)
})
test('NE migrates the mixed register without an extra request and retains evidence on drift',async()=>{
 const old={items:[],attempted:'2026-12-31T14:47:00Z',checked:'2026-12-31T14:47:00Z',downloaded:'2026-12-31T14:47:00Z',etag:'"old"'}
 let calls=0,headers
 const data=await refresh(board,old,at,async(url,options)=>{
  calls++
  headers=options.headers
  return new Response(page(row()))
 })
 assert.equal(calls,1)
 assert.deepEqual(headers,{})
 assert.equal(data.read,1)
 const failed=await refresh(board,data,'2027-01-01T05:00:00Z',async()=>new Response(page('')))
 assert.equal(failed.failure,'layout')
 assert.equal(failed.checked,at)
 assert.deepEqual(failed.items,data.items)
})
test('NE never drops orphan cells, merges two issuer routes or counts invisible rows',()=>{
 const other=row('B2')
 const html=page(row()+other)
 for(const damaged of [html.replace(other,other.slice(4)),html.replace(other,other.replaceAll('/B2/B2','/A1/A1')),
  html.replace(other,other.replace('B2</td>','a1</td>')),html.replace(other,'<!--'+other+'-->').replace(row(),row().replace('<a ','<a href="/materiel/purchasing/different.html" '))])
  assert.throws(()=>read(damaged),/layout/)
 const {source}=read(page(row()+row()+'<!--'+other+'-->'+row('C3','01/15/27','Request for Information')))
 assert.deepEqual(source.eventGrid,{uniqueEvents:2,repeatedEvents:1})
 assert.equal(source.read,1)
})
test('NE does not certify a template, struck notice or hidden opening as current',()=>{
 const body=page(row())
 for(const damaged of ['<template>'+body+'</template>',body.replace('<table>','<table hidden>'),
  body.replace('01/05/27','<s>01/05/27</s>'),body.replace('Printed','<span aria-hidden="true">Printed</span>'),
  body.replace('<td>A1','<td style="visibility: hidden">A1')])assert.throws(()=>read(damaged),/layout/)
 const {source}=read(page(row()+'<template>'+row('B2')+'</template>'))
 assert.deepEqual(source.items.map(r=>r.id),['A1'])
})
