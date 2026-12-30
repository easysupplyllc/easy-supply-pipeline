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
 assert.equal(states.get('MO').pages.every(p=>p.kind==='forecast'),true)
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
