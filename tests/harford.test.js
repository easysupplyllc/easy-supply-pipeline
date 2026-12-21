import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {harfordCheck} from '../scripts/harford.mjs'

const b=slots.find(x=>x.key==='bfharfordmd')
const project={ProjectID:'42',ReferenceID:'27-123',ProjectStatusID:'2',ProjectSubStatusID:'1',
 ProjectVisibilityID:'1',ProjectName:'Printed T-shirts',DepartmentID:'12',DateClose:'2027-01-18 22:00:00'}
const data=(projects={42:project})=>JSON.stringify({success:1,message:'Success',payload:{projects,
 departments:Array.isArray(projects)?[]:{12:{DepartmentName:'Parks'}}}})
const card='<li class="widgetItem " ><h3 class="widgetTitle"><a href="https://harfordcountymd.bonfirehub.com/opportunities/42" target=&quot;_blank&quot;>Reference #: 27-123. Name: Printed T-shirts</a></h3>'+
 '<p style="display:inline;" class="widgetDesc"> Department: Parks. Description: Shirts Project closes Jan 18, 2027 5:00 PM EST. </p></li>'
const page='<title>Contract Opportunities&#160; | Harford County, MD</title>Harford County Government has partnered with Bonfire Interactive'+
 '<h2 class="subhead1">Open Contract Opportunities</h2><div data-modulewidgettype="RSS"><ol class="semanticList ">'+card+'</ol></div><div class="widgetFooter"></div></html>'
test('Harford is one sampled county under the existing shared gate with four undated directory listings',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('24025'),[b.key])
 for(const patch of [{fips:'24027'},{state:'NJ'},{name:'Harford'},{limited:false},{shard:0},{url:b.url+'/'},
  {referral:b.referral+'/'},{format:'civic'},{key:'other'}])assert.equal(countyCode({...b,...patch}),undefined)
 const seed=boardSeed[b.key].rows
 assert.equal(seed.length,4)
 assert.ok(seed.every(r=>r[2]===b.name&&!r[3]&&!r[5]&&!r[8]&&r[9]==='MD'))
})
test('county feed checks project identity, failed status, disappearance and return without inferring a close',async()=>{
 const get=(body,prev,h=1)=>refresh(b,prev,'2026-12-22T0'+h+':00:00.000Z',async url=>{
  assert.equal(url,b.url)
  return new Response(body)
 })
 const saved=await get(data())
 assert.equal(saved.items.length,1)
 assert.equal(saved.items[0].due,null)
 assert.equal(saved.items[0].close,undefined)
 for(const change of [{ProjectStatusID:'3'},{ProjectSubStatusID:'2'},{ProjectVisibilityID:'0'},{ProjectID:'1'},
  {DepartmentID:'10'},{DateClose:'2027-02-29 12:00:00'},{ProjectName:'Cancelled shirts'},{ReferenceID:'bad'}]){
  const failed=await get(data({42:{...project,...change}}),saved,2)
  assert.equal(failed.failure,'layout')
  assert.deepEqual(failed.items,saved.items)
 }
 const both=await get(data({42:project,43:{...project,ProjectID:'43'}}),saved,3)
 assert.equal(both.items.length,2)
 const lost=await get(data([]),both,4)
 assert.equal(lost.missing.items.length,2)
 const returned=await get(data(),lost,5)
 assert.equal(returned.missing.items.length,1)
 assert.equal(returned.changes[0].added[0],project.ReferenceID)
 assert.equal(returned.items[0].due,null)
})
test('RSS must agree on every route, reference, title and department. Never use syndicated time as approval',()=>{
 const read=(html,body=data())=>harfordCheck(b,Buffer.from(body),Buffer.from(html))
 const match=read(page)
 assert.deepEqual(match.results,[{id:'42',clock:'consistent with UTC assumption'}])
 assert.equal(match.release,false)
 assert.equal(read(page.replace('5:00','6:00')).results[0].clock,'conflict')
 assert.equal(read(page.replace(/Project closes.*?EST\./,'...')).results[0].clock,'incomplete')
 for(const bad of [page.replace('/42','/43'),page.replace('27-123','27-124'),page.replace('Printed','Other'),
  page.replace('Parks','Schools'),page.replace('EST','EDT'),page.replace(card,card+card),page.slice(0,-7),
  page.replace('harfordcountymd','other')])assert.equal(read(bad).status,'verify listing')
 assert.equal(read(page,data({42:project,43:{...project,ProjectID:'43'}})).status,'verify listing')
})
