import test from 'node:test'
import assert from 'node:assert/strict'
import {combine,refresh,slots} from '../src/network.js'
import {jurisdictionReport,countyFeeds} from '../src/jurisdictions.js'
import {louisville} from '../src/city-record.js'

const b=slots.find(x=>x.key==='bflouisvilleky')
const tick='2026-12-27T06:47:56.000Z',later='2026-12-27T14:47:56.000Z'
const row=(ProjectID,DepartmentID)=>({ProjectID,DepartmentID,ReferenceID:'IFB27000'+ProjectID,
 ProjectVisibilityID:'1',ProjectStatusID:'2',ProjectSubStatusID:'1',
 ProjectName:'Printed tote bags',DateClose:'2027-01-22 20:00:00'})
const body=()=>({success:1,message:'Success',payload:{
 projects:{1:row('1','895'),2:row('2','903'),3:row('3','896')},
 departments:{895:{DepartmentName:'Louisville Metro Police Department'},
  903:{DepartmentName:'Louisville Zoo'},896:{DepartmentName:'Public Works'}}}})
async function read(data,prior=b,at=tick,board=b){
 let calls=0
 const result=await refresh(board,prior,at,async(url,opt)=>{
  calls++
  assert.equal(url,board.url)
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return data instanceof Response?data:new Response(JSON.stringify(data),{headers:{etag:'"test"'}})
 })
 assert.equal(calls,1)
 return result
}
const project=(r,board=b)=>combine([{...board,...r}],Date.parse(r.attempted))[0]
const ky=inputs=>jurisdictionReport(inputs,'KY')
const office=inputs=>ky(inputs).states[0].sharedAuthorities[0]
test('a scheduled Metro sample counts only matched open department rows, independently of direct and statewide gaps',async()=>{
 const data=await read(body()),full=project(data)
 assert.equal(full.read,3)
 assert.equal(full.items.length,3)
 assert.equal(office([full]).feeds[0].read,2)
 assert.equal(office([full]).status,'current')
 assert.deepEqual(ky([full]).totals,ky([]).totals)
 assert.equal(countyFeeds.has('21111'),false)
 assert.equal(ky([full]).states[0].counties.find(x=>x.code==='21111').sharedAuthority,'louisville')
 assert.deepEqual(louisville([full],[{code:'21111',name:'Jefferson Parish'}]),[])
 assert.equal(office([full,full]).status,'check')
 for(const patch of [{refreshed:0},{health:{...full.health,stale:true}},{name:'School district'},
  {url:b.site+'/'},{metroRows:undefined},{metroRows:0},{metroRows:4},{metroRows:1.1}])
  assert.equal(office([{...full,...patch}]).status,'check')
 for(const patch of [{url:b.url+'?'},{state:'IN'},{shard:0},{limited:true},{site:b.site+'/'}]){
  const moved={...b,...patch}
  assert.equal(office([project(data,moved)]).status,'check')
 }
})
test('changed departments, hidden rows and a lost audience cannot reuse a prior sample or interrupt other listings',async()=>{
 const first=await read(body())
 for(const edit of [
  d=>d.departments[895].DepartmentName='Other',d=>delete d.departments[903],
  d=>d.projects[1].ProjectStatusID='3',d=>d.projects[1].ProjectSubStatusID='2',
  d=>d.projects[1].ProjectVisibilityID='0',d=>d.projects[1].ReferenceID='IFB',
  d=>d.projects[1].ProjectID='4',d=>d.projects[1].ProjectName='Intent to award',
  d=>{delete d.projects[1];delete d.projects[2]}
 ]){
  const next=body()
  edit(next.payload)
  const result=await read(next,first,later)
  assert.equal(result.failure,undefined)
  assert.ok(result.items.some(i=>i.id==='IFB270003'))
  assert.equal(office([project(result)]).status,'check')
 }
 for(const status of [304,403,429]){
  const held=await read(new Response(null,{status}),first,later)
  assert.ok(held.failure)
  assert.deepEqual(held.items,first.items)
  assert.equal(office([project(held)]).status,'check')
 }
 const next=body()
 delete next.payload.projects[1]
 const fresh=office([project(await read(next,first,later))])
 assert.equal(fresh.feeds[0].read,1)
 assert.equal(fresh.feeds[0].checked,later)
})
