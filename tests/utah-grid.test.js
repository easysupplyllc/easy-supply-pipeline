import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {portalWindow} from '../scripts/portal-window.mjs'
import {plan} from '../src/work.js'
const b=slots.find(x=>x.key==='bfutah')
const now='2027-01-02T01:47:54.000Z',later='2027-01-02T09:47:54.000Z'
const item={ProjectID:'100',ProjectVisibilityID:'1',ReferenceID:'UT-001',ProjectName:'Printed Tote Bags',DateClose:'2027-01-14 21:00:00'}
const other={...item,ProjectID:'101',ProjectName:'Water Treatment Engineering'}
const hidden={...item,ProjectID:'102',ProjectVisibilityID:'2'}
const body=projects=>({success:1,payload:{projects}})
const grid=body({100:item,101:other,102:hidden})
async function read(json=grid,prev=b,at=now,board=b){
 let block
 const data=await refresh(board,prev,at,async()=>Response.json(json),rows=>{
  block={key:b.key,name:b.name,state:'UT',platform:'Bonfire',initial:false,stale:false,...register(rows,null,at)}
 })
 const source=combine([{...board,...data}],Date.parse(at),true)[0]
 return {data,source,block}
}
const jobs=(source,r={})=>plan([source],{records:[]},[],[],source.checked,r).then(x=>x.jobs)
test('Utah requires a public listing before retiring prior rows or screening a partial response',async()=>{
 const first=await read()
 assert.equal(first.data.read,2)
 for(const bad of [body([]),body({}),body([hidden]),body([{...item,ProjectName:'RFI Printed Tote Bags'}]),
  body({101:item}),{...grid,success:'false'},body([item,item]),body([item,{...other,ProjectVisibilityID:null}]),
  body([item,{...other,ProjectName:' '}]),body([item,{...other,ReferenceID:{}}]),body([item,{...other,DateClose:'2027-02-29 14:00:00'}])]){
  const r=await read(bad,first.data,later)
  assert.equal(r.data.failure,'layout',JSON.stringify(bad))
  assert.equal(r.block,undefined)
  assert.equal(r.data.checked,now)
  assert.deepEqual(r.data.items,first.data.items)
  assert.equal(jurisdictionReport([r.source]).totals.currentStatePortals,0)
 }
 for(const patch of [{site:'https://example.org'},{url:b.url+'2'},{state:'ID'},{zone:'America/New_York'},{name:'Other'}])
  assert.equal((await read(grid,b,now,{...b,...patch})).data.failure,'layout')
})
test('Utah project routes distinguish reused references and reconcile one public fit through reorder',async()=>{
 const {source,block}=await read()
 assert.deepEqual(source.portalCapture,{retrieval:'downloaded',validatorBound:false,uniqueEvents:3,repeatedEvents:0})
 const tasks=await jobs(source)
 assert.deepEqual(tasks.map(j=>[j.type,j.href]),[['screen','https://utah.bonfirehub.com/opportunities/100']])
 const repeat=await read(body([other,item,hidden]))
 assert.deepEqual(await jobs(repeat.source,{[tasks[0].key]:later}),[])
 const audit=(x=block,s=source)=>portalWindow(jurisdictionReport([s]),{version:1,blocks:[x]},
  [{...s,matches:s.items.length}],{sources:[]},now)
 assert.deepEqual(audit().eventGrids,[{key:'bfutah',status:'checked',retrieval:'downloaded',checked:now,
  uniqueEvents:3,repeatedEvents:0,filtered:1,listed:2,matches:1}])
 for(const [index,value] of [[4,block.rows[1][4]],[4,'https://other.bonfirehub.com/opportunities/100'],[5,0],[8,'25:00 AM'],[9,'NV']]){
  const changed=structuredClone(block)
  changed.rows[0][index]=value
  assert.throws(()=>audit(changed))
 }
 assert.throws(()=>audit(block,{...source,portalCapture:{...source.portalCapture,repeatedEvents:1}}))
})
