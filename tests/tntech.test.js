import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,dueAt,refresh,boardSeed,combine} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {prepare} from '../public/trades.js'
const b=slots.find(x=>x.key==='tntech')
const at='2027-01-01T10:47:54.000Z',later='2027-01-02T02:47:54.000Z'
const head='<html><title>Purchasing and Contracts - Current Bid Opportunities</title><link rel="canonical" href="'+b.url+'">'+
 '<h2 style="text-align: center;">Current Bid Opportunities</h2><p>Below is a list of current bid opportunities with Tennessee Technological University.</p>'+
 ['terms','forms/privacy','data','po'].map(t=>'<a href="/purchasing/pdf/'+t+'.pdf">Terms</a>').join('')+
 '<table><thead><tr><td><strong>Due Date</strong></td><td><strong>Description</strong></td><td><strong>Purchasing Contact</strong></td></tr></thead><tbody>'
const foot='</tbody></table></html>'
const row=(text,file,date)=>'<tr>'+[date,'<p><a href="/purchasing/pdf/bid_opportunities/'+file+'.pdf" target="_blank" rel="noopener">'+text+'</a></p>',
 '<a href="mailto:staff@example.org">Private contact</a>'].map(s=>'<td style="text-align: center;">'+s+'</td>').join('')+'</tr>'
const goods=row('&nbsp;27-101 Printed tote bags','Bags','1/12/2027')
const building=row('27-102 - Roof work','Roof','2/1/2027')
const past=row('26-123 - Hats','Hats','12/31/2026')
const html=head+goods+past+building+foot
async function scan(body,prior,t=at,source=b){
 let block,calls=0
 const data=await refresh(source,prior,t,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(body,{headers:{etag:'"sample"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:b.state,initial:false,stale:false})
 assert.equal(calls,1)
 return {data,block}
}
async function jobs(data){
 return (await plan(combine([{...b,...data}],Date.parse(data.checked)),{records:[]},[],[],data.checked)).jobs
}
test('Tennessee Tech is a local university only and alternates with Greenacres within budget',async()=>{
 const city=slots.find(x=>x.key==='usgreenacresfl')
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,city.shard)
 for(let i=0;i<64;i++){
  assert.equal(dueAt(city,i),i%16===2)
  assert.equal(dueAt(b,i),i%16===10)
 }
 assert.equal(boardSeed.tntech.rows.length,3)
 const {data}=await scan(html)
 const report=jurisdictionReport(combine([{...b,...data}],Date.parse(at)),'TN')
 assert.equal(report.universities.find(x=>x.key===b.key).status,'current')
 assert.equal(report.totals.currentStatePortals+report.totals.currentDirect,0)
})
test('dates, terms and files are bound to one screen without contact data or sibling decisions',async()=>{
 const {data,block}=await scan(html)
 assert.doesNotMatch(JSON.stringify([data,block]),/staff|Private|example|Hats|pdf/)
 const tasks=await jobs(data)
 assert.deepEqual(tasks.map(t=>[t.id,t.type,t.href,t.due]),[['27-101','screen',b.url,'2027-01-12']])
 assert.match(tasks[0].note,/terms/)
 const key=async body=>(await jobs((await scan(body,data,later)).data))[0].key
 for(const change of [head+building+goods+foot,html.replaceAll('staff','other'),html.replace('Roof.pdf','RoofNew.pdf')])
  assert.equal(await key(change),tasks[0].key)
 for(const change of [['Bags.pdf','Bags2.pdf'],['privacy.pdf','privacy2.pdf'],['Printed','Custom'],['1/12/2027','1/18/2027']])
  assert.notEqual(await key(html.replace(...change)),tasks[0].key)
 const tracker=[{id:'ES-901',code:'27-101',agency:b.name,url:b.url,stage:'No bid'}]
 const midnight='2027-01-13T06:00:00.000Z',before='2027-01-13T05:59:59.000Z'
 for(const rows of [block.rows,block.rows.toReversed()]){
  const cards=prepare({blocks:[{...block,rows}],tracker,decisions:[]},new Date(before))
  assert.deepEqual(cards.map(c=>[c.id,c.project]).sort(),[['27-101','ES-901'],['27-102',undefined]])
  assert.equal(cards.find(c=>c.id==='27-101').phase,'Due today')
 }
 assert.equal((await scan(html,data,before)).data.read,2)
 assert.equal((await scan(html,data,midnight)).data.read,1)
})
test('malformed and ambiguous university rows cannot replace current listings',async()=>{
 const {data}=await scan(html)
 for(const [from,to] of [['Due Date','Posted'],['27-102','27-101'],['Bags.pdf','Roof.pdf'],['1/12/2027','2/29/2027'],
  ['Bags.pdf','../Bags.pdf'],['Printed','Cancelled'],['Printed','private@example.org'],['terms.pdf','po.pdf'],
  [goods+past+building,past],['</html>',''],['<table>','<table hidden>'],['<table>','<base href="/"><table>'],
  ['<p><a href="/purchasing/pdf/bid_opportunities','<p><a href="https://example.org'],[b.url,'https://example.org']]){
  const failed=await scan(html.replace(from,to),data,later)
  assert.equal(failed.data.failure,'layout',from)
  assert.deepEqual(failed.data.items,data.items)
  assert.equal(failed.data.checked,at)
  assert.equal(failed.block,undefined)
 }
 for(const patch of [{state:'VA'},{fips:'47001'},{limited:false},{name:'Other'}])
  assert.equal((await scan(html,data,later,{...b,...patch})).data.failure,'layout')
})
