import test from 'node:test'
import assert from 'node:assert/strict'
import {inventory,readExport,replay} from '../scripts/statewide.mjs'
const at='2026-12-30T19:55:00.000Z'
const row={agency:'Department A','Bid #':'AB123',title:'Promotional products',status:'Open','Due Date':'01/05/2027'}
test('Every state accepts equivalent public exports without conferring portal coverage',()=>{
 const states=inventory()
 assert.equal(states.size,50)
 assert.equal(states.has('DC'),false)
 assert.equal(states.get('TX').pages.length,40)
 assert.deepEqual(states.get('MO').pages.map(p=>p.kind),['portal','forecast','forecast'])
 for(const state of states.keys()){
  const csv='Agency,Bid #,Title,Status,Due Date,Contact\r\nDepartment A,AB123,"Promotional products",Open,01/05/2027,private'
  const result=readExport(state,csv,at)
  assert.deepEqual(result,readExport(state,JSON.stringify([row]),at))
  assert.equal(result[0].disposition,'screen')
  assert.ok(result[0].groups.length)
  assert.doesNotMatch(JSON.stringify(result),/private/)
 }
})
test('Keep distinct buyers, quarantine conflicting aliases and reject mixed state files',()=>{
 const rows=readExport('VA',JSON.stringify({data:[row,row,{...row,status:'Canceled'},{...row,agency:'Department B'}]}),at)
 assert.deepEqual(rows.map(x=>x.disposition),['conflict','screen'])
 assert.throws(()=>readExport('VA',JSON.stringify([{...row,'Issuer State':'NC'}]),at))
 assert.throws(()=>readExport('VA',JSON.stringify([{...row,'Closing Date':'2027-02-01'}]),at))
 assert.throws(()=>replay('VA','iddop','{}',at))
 assert.throws(()=>replay('HI','comauicounty','{}',at))
})
test('Multiline CSV, canceled, expired and opening-only rows stay out of screening',()=>{
 const r=readExport('VA','Agency,Event ID,Title,Status,Opening Date\nVA,12,"Pens, ""blue""\nand red",Open,01/15/2027',at)
 assert.equal(r[0].title,'Pens, "blue" and red')
 assert.equal(r[0].disposition,'verify')
 for(const data of [{status:'Cancelled'},{'Due Date':'2026-12-01'},{'Due Date':'02/30/2027'}])
  assert.notEqual(readExport('VA',JSON.stringify([{...row,...data}]),at)[0].disposition,'screen')
 assert.throws(()=>readExport('VA','Agency,Title,ID\nVA,"unfinished,1',at))
})

import {parseBoard} from '../src/boards.js'
import {slots} from '../src/network.js'
import {audit} from '../scripts/statewide.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
test('Audit distinguishes access, layout and missing sources, counting Texas once',()=>{
 const report=jurisdictionReport([])
 for(const [state,condition] of [['IL','restricted'],['MA','layout']])
  report.states.find(x=>x.state===state).portal.feeds[0].conditions=[condition,'stale']
 const rows=audit(report)
 assert.equal(rows.find(x=>x.state==='IL').issue,'access')
 assert.equal(rows.find(x=>x.state==='MA').issue,'parser')
 assert.equal(rows.filter(x=>x.state==='TX').length,1)
 assert.equal(rows.find(x=>x.state==='KS').issue,'missing')
})
test('Column plans recompile on header changes, including newly ambiguous fields',()=>{
 const other={'Bid #':'B',agency:'B',title:'Gloves',status:'Closed'}
 assert.deepEqual(readExport('VA',JSON.stringify([row,other]),at).map(x=>x.disposition),['screen','exclude'])
 assert.throws(()=>readExport('VA',JSON.stringify([row,{...other,bidID:'A'}]),at))
})
test('Shared table adapter preserves tenant-specific date columns and rejects empty grids',()=>{
 const link='/bso/external/bidDetail.sda?docId=123'
 const html='<tr>'+['<a href="'+link+'">123</a>','','Agency','','','','Uniforms','01/13/2027','01/14/2027'].map(x=>'<td>'+x+'</td>').join('')+'</tr>'
 for(const [state,key] of [['IL','il2'],['NJ','nj2'],['OR','or2'],['MA','ma2'],['NV','nv2']]){
  assert.equal(replay(state,key,html,at).matched,1)
  const [item]=parseBoard(slots.find(b=>b.key===key),html).items
  assert.equal(item.due,state==='NJ'?'2027-01-14':'2027-01-13')
  assert.throws(()=>replay(state,key,html.replace(link,'https://example.org/'),at))
 }
})
