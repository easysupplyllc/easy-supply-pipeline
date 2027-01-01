import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed,dueAt} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {prepare} from '../public/trades.js'
const b=slots.find(x=>x.key==='epri'),at='2027-01-01T22:47:54.000Z'
const clock='2027-01-05T11:00:00-05:00',cut='2027-01-05T16:00:00.000Z'
function row(num='012',title='Printed Tote Bags',old=false){
 const slug=title.toLowerCase().replaceAll(' ','-')
 const date=old?'2026-12-29T11:00:00-05:00':clock
 const file='bid_ep2526-'+num+'.pdf'
 return '<tr class=""> <td class="views-field views-field-title" > <a href="/rfp/2026/'+slug+'">'+title+'</a> - '+
 '<div class="field field-name-field-solicitation-no field-type-text field-label-hidden"> <div class="field-items"> <div class="field-item even">EP25/26-'+num+'</div> </div> </div> </td> '+
 '<td class="" > <ul class="field field-name-field-file-document field-type-file field-label-hidden"> <li> <a href="https://eastprovidenceri.gov/sites/default/files/field/files-docs/rfp/'+file+'" type="application/pdf; length=2500" title="'+file+'">Documents Enclosed</a> </li> </ul> </td> '+
 '<td class="" > <span class="date-display-single" property="dc:date" datatype="xsd:dateTime" content="'+date+'">Tue, '+(old?'12/29/2026':'01/05/2027')+' - 11:00am</span> </td> '+
 '<td class="views-field views-field-created" > 12/21/2026 </td> <td class="" > </td> <td class="" > </td> </tr>'
}
const old=Array.from({length:18},(_,n)=>row(String(100+n),'CLOSED Plastic Cups '+n,true))
const page=(rows=[row(),row('013','Pump Repairs'),...old])=>
 '<html><title>Solicitations | City of East Providence, RI</title><form action="/rfp" method="get" id="views-exposed-form-rfps-panel-pane-all-rfp"></form>'+
 '<table class="table table-striped table-bordered table-hover" > <caption>A listing of current RFPs available for bidding</caption> '+
 '<thead>Title - Solicitation # Documents Closing Date Post Date Bid Tabulation Awardee</thead> <tbody> '+rows.join(' ')+' </tbody> </table>'+
 '<li class="pager-current">Page 1</li></html>'
async function load(html,prior,t=at){
 let block
 const result=await refresh(b,prior,t,async(url,o)=>{
  assert.equal(url,b.url)
  assert.equal(o.redirect,'manual')
  assert.equal(o.method||'GET','GET')
  assert.deepEqual(o.headers,{})
  return new Response(html,{headers:{etag:'"fixture"'}})
 },rows=>block={...register(rows,null,t),key:b.key,state:b.state,name:b.name,initial:false,stale:false})
 return {result,block,source:combine([{...b,...result}],Date.parse(t))[0]}
}
const jobs=async(s,t=at,r={})=>(await plan(s,{records:[]},[],[],t,r)).jobs
const cards=(blocks,t=at)=>prepare({blocks,tracker:[],decisions:[]},new Date(t))
test('East Providence alternates with Lincoln, credits neither the state nor a seed',async()=>{
 const town=slots.find(x=>x.key==='uslincolnri')
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,town.shard)
 for(let t=0;t<64;t++)assert.equal(+dueAt(b,t)+ +dueAt(town,t),+(t%8===6))
 assert.equal(countyCode(b),undefined)
 assert.deepEqual(boardSeed.epri.rows.map(r=>[r[0],r[3],r[5],r[8]]),[['EP25/26-019','2027-01-05',0,'11:00 AM']])
 const {source,result}=await load(page())
 assert.equal(jurisdictionReport([source]).totals.currentStatePortals,0)
 assert.deepEqual(await jobs(combine([{...b,items:result.items}],Date.parse(at))),[])
})
test('only future listings reach discovery, one screen through reordering, edited files renew it',async()=>{
 const {block,source,result}=await load(page())
 assert.equal(result.read,2)
 assert.equal(result.items.length,1)
 assert.doesNotMatch(JSON.stringify(result),/\.pdf|Documents Enclosed/)
 const found=await jobs([source])
 assert.deepEqual(found.map(j=>[j.feed,j.type,j.id]),[['epri','screen','EP25/26-012']])
 const receipts={[found[0].key]:'2027-01-08T00:00:00.000Z'},later='2027-01-01T22:55:00.000Z'
 const again=await load(page([...old,row('013','Pump Repairs'),row()]),result,later)
 assert.deepEqual(await jobs([again.source],later,receipts),[])
 assert.equal((await jobs([(await load(page().replace('2500','2501'),result,later)).source],later,receipts)).length,1)
 assert.equal((await jobs([source],'2027-01-05T15:59:59.999Z')).length,1)
 assert.deepEqual(await jobs([source],cut),[])
 assert.ok(cards([block],cut).every(r=>r.phase==='Expired'))
 const held=await load(page().replace('11:00am','11:01am'),result,later)
 assert.equal(held.result.failure,'layout')
 assert.deepEqual(held.result.items,result.items)
 assert.deepEqual(await jobs([held.source],later),[])
 assert.equal(held.block,undefined)
 assert.equal((await load(page(),held.result,'2027-01-02T14:47:00.000Z')).source.read,2)
})
test('only exact current city and deadline pairs collapse in both projections',async()=>{
 const {block,source}=await load(page())
 const alias=(i,n)=>({...i,id:'BA-'+n,href:'https://bidauthor.com/bid/city-of-east-providence-ri-'+i.href.split('/').at(-1)+'-'+n})
 const index={...source,key:'deadlineRI',items:[alias(source.items[0],'abcdefabcdef')]}
 const copy={...block,key:'deadlineRI',rows:block.rows.map((r,i)=>{
  const a=alias({href:r[4]},i?'123456123456':'abcdefabcdef')
  return [a.id,...r.slice(1,4),a.href,r[5],'','','','RI']
 })}
 for(const pair of [[source,index],[index,source]])assert.deepEqual((await jobs(pair)).map(j=>j.feed),['epri'])
 for(const pair of [[block,copy],[copy,block]])assert.equal(cards(pair).length,2)
 for(const variant of [{initial:true},{stale:true},{omitted:1},{historyGap:true}])
  assert.equal(cards([{...block,...variant},copy]).length,4)
 for(const [field,value] of [[3,'2027-01-06'],[2,'City of Providence'],[5,0],[4,'https://example.org/other']]){
  const changed=structuredClone(copy)
  changed.rows[0][field]=value
  assert.equal(cards([block,changed]).length,3)
 }
 const ambiguous={...index,items:[...index.items,alias(source.items[0],'000012340000')]}
 assert.equal((await jobs([source,ambiguous])).length,3)
})
test('fail closed on missing or conflicting date, origin, documents, duplicate identity and unverified empty',()=>{
 for(const changes of [{state:'MA'},{url:b.url+'/'},{key:'other'},{limited:false},{name:'Other'},{site:b.url},{fips:'44007'}])
  assert.throws(()=>parseBoard({...b,...changes},page()))
 for(const [a,z] of [['Tue,','Thu,'],['01/05/2027','02/30/2027'],['-05:00','-04:00'],['11:00am','11:00pm'],
  ['12/21/2026','12/21/2027'],['printed-tote-bags','different'],['EP25/26-013','EP25/26-012'],
  ['Printed Tote Bags','CLOSED Printed Tote Bags'],['Documents Enclosed','Cancellation'],['/rfp/2026/','//evil.test/'],
  ['eastprovidenceri.gov','elsewhere.test'],['Page 1','Page 2'],['<tbody>','<base><tbody>'],['</html>',''],[old[0],'']])
  assert.throws(()=>parseBoard(b,page().replace(a,z)),/layout/,a)
 assert.throws(()=>parseBoard(b,page(),false,null,cut),/layout/)
})
