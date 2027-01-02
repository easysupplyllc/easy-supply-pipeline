import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed,dueAt,combine} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='hcsky'),now='2027-01-02T02:47:54.000Z',next='2027-01-02T18:47:54.000Z'
const button=(title,code)=>({title,link:'https://aptg.co/'+code,mailto:false})
const index=button('Current Bid List','index1'),bags=button('Printed Tote Bags','offer1'),other=button('Network Services','offer2')
function page(buttons,modify=()=>{}){
 const column=(type,content)=>({type:'LAYOUT_NODE_SINGLE_COLUMN',nodes:[{type:'BASE_COLUMN',nodes:[{type,content}]}]})
 const view={host:new URL(b.url).host,secondaryOrgId:11444,page:{id:1616737,parent_id:699692,status:'published',name:'Current Bids',slug:'current-bids'}}
 const structure={id:'root',type:'BASE_COLUMN',nodes:[
  column('CONTENT_NODE_HEADING',{html:'<h1>Current Bid Opportunities</h1>'}),column('CONTENT_NODE_BUTTON',{buttons})]}
 const full={...view,org:11444,page:{...view.page,password_protected:null,secOrgId:11444,content:{structure}}}
 modify(full,view)
 const encode=x=>JSON.stringify(JSON.stringify(x))
 return '<html><title>Current Bids | Henderson County Schools</title><script type="text/javascript">window.clientWorkStateTemp = JSON.parse('+
  encode(full)+'); window.clientWorkState = JSON.parse('+encode(view)+')</script></html>'
}
async function load(html,prior=b,at=now){
 let block
 const data=await refresh(b,prior,at,async(url,options)=>{
  assert.equal(url,b.url)
  assert.equal(options.method||'GET','GET')
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(html,{headers:{etag:'"hcs"'}})
 },rows=>block=register(rows,null,at))
 return {data,block,source:combine([{...b,...data}],Date.parse(at))[0]}
}
const jobs=async(s,at=now,r={})=>(await plan([s],{records:[]},[],[],at,r)).jobs
test('Henderson district stays local and shares a phase with an empty municipal board',async()=>{
 const city=slots.find(x=>x.key==='city298')
 assert.equal(city.shard,b.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(city,i)+ +dueAt(b,i),+(i%8===2))
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(countyCode(b),undefined)
 const seed=boardSeed.hcsky
 assert.equal(seed.rows.length,3)
 assert.ok(seed.rows.every(r=>r[4]===b.url&&!r[3]&&!r[5]&&r[9]==='KY'))
 const {data,source}=await load(page([index,bags]))
 assert.equal(jurisdictionReport([source]).totals.currentStatePortals,0)
 assert.deepEqual(await jobs(combine([{...b,items:data.items}],Date.parse(now))[0]),[])
})
test('one verification per product and revision, no dates inferred or short URLs exposed',async()=>{
 const a=await load(page([index,bags,other,bags]))
 assert.equal(a.data.read,2)
 assert.equal(a.block.rows.length,2)
 assert.deepEqual(a.block.rows.map(r=>r[5]),[1,0])
 const found=await jobs(a.source)
 assert.deepEqual(found.map(j=>j.type),['verify date'])
 assert.match(found[0].note,/Current Bid List/)
 assert.doesNotMatch(JSON.stringify([a,found]),/aptg|offer1|index1/)
 const held={[found[0].key]:'2027-01-12T00:00:00Z'}
 const reordered=await load(page([index,other,bags]),a.data,next)
 assert.deepEqual(await jobs(reordered.source,next,held),[])
 for(const code of ['offer1','index1']){
  const changed=await load(page([index,bags,other]).replace(code,'update'),a.data,next)
  assert.equal((await jobs(changed.source,next,held)).length,1)
 }
 const two=await load(page([index,bags,button('Custom Water Bottles','offer3')]))
 assert.equal((await jobs(two.source)).length,2)
})
test('empty, ambiguous, truncated or private pages cannot overwrite prior notices or start work',async()=>{
 const a=await load(page([index,bags]))
 for(const html of [page([index]),page([other,bags]),page([index,bags,button('Other','offer1')]),
   page([index,bags,button('Printed Tote Bags','offer3')]),page([index,bags,button('Printed Tote Bags!','offer1')]),
   page([index,button('Closed RFP','offer3')]),page([index,button('Tote Bags user@example.org','offer3')]),
   page([index,bags]).replace('aptg.co','example.org'),page([index,bags]).slice(0,-7),
   page([index,bags],x=>x.page.password_protected=true),page([index,bags],(_,v)=>v.page.id++),
   page([index,bags],x=>x.page.content.structure.nodes.push({})),page([index,bags]).replace('window.clientWorkState =','window.unrelated =')]){
  const bad=await load(html,a.data,next)
  assert.equal(bad.data.failure,'layout')
  assert.equal(bad.data.checked,now)
  assert.deepEqual(bad.data.items,a.data.items)
  assert.equal(bad.block,undefined)
  assert.deepEqual(await jobs(bad.source,next),[])
 }
})
