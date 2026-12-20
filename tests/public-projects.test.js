import {test} from 'node:test'
import assert from 'node:assert/strict'
import {publicProjects} from '../scripts/public-projects.mjs'
const row={government:{code:'ontariocountyny'},id:1,title:'Paper towels',financialId:'B1',
 status:'open',isPrivate:false,isPaused:false,comingSoon:false,
 releaseProjectDate:'2026-12-15T05:00:00.000Z',proposalDeadline:'2027-01-05T00:30:00.000Z',
 addendums:[{id:9},{id:2}],summary:'not for export'}
function page(rows,count=rows.length){
 return '<title>County of Ontario Procurement Portal · RFP · RFQ · RFI</title>'+
  '<script>window.__data={"govProjects":'+JSON.stringify({count,rows})+
  ',"downloadFilePath":null,"onConfirm":function noop(){throw Error()}}</script>'
}
test('public embed preserves issuer date, amendments, scope and excludes ineligible rows',()=>{
 const rows=[{}, {isPaused:true},{isPrivate:true},{comingSoon:true},{status:'closed'},
  {title:'Sole Source Intent'},{financialId:'Sole Source-001'}].map((x,i)=>({...row,id:i+1,...x}))
 const out=publicProjects(page(rows))
 assert.equal(out.projects.length,1)
 assert.equal(out.projects[0].local,'2027-01-04T19:30:00')
 assert.deepEqual(out.projects[0].amendments,[2,9])
 assert.equal(out.packetVerified,false)
 assert.equal(out.limited,true)
 assert.doesNotMatch(JSON.stringify(out),/not for export|onConfirm/)
})
test('incomplete, ambiguous, unrelated and malformed public embeds fail closed',()=>{
 for(const x of [{government:{code:'other'}},{status:'unknown'},{id:0},{proposalDeadline:'2027-02-29T00:00:00.000Z'},
  {addendums:[{id:1},{id:1}]},{isPrivate:null},{title:'https://example.org'}])
  assert.throws(()=>publicProjects(page([{...row,...x}])))
 for(const html of [page([row,row]),page([row],172),page([])+page([]),page([row]).replace('Ontario','Other')])
  assert.throws(()=>publicProjects(html))
})
