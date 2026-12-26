import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county51087')
const at='2026-12-26T19:47:55.000Z',next='2026-12-27T03:47:55.000Z'
const headers=['SOLICITATION_NUMBER','TITLE','SOLICITATION_TYPE','END_DATE','AMENDED_ON','BID_ID']
const names=['Solicitation Number','Title','Solicitation Type','End Date','Amended On','']
const page=(rows,total=rows.length)=>'<html><title>Solicitations</title>'+
 '<p><i>Current Solicitations</i><br>This page provides information regarding procurement opportunities currently advertised by the County of Henrico, Virginia. All solicitation responses are due in the Purchasing Division, 8600 Staples Mill Road, Henrico, VA 23228</p>'+
 '<table class="t-Report-report" summary="Solicitations"> <thead><tr>'+
 headers.map((h,i)=>'<th id="'+h+'"><span>'+names[i]+'</span>'+(i===3?'<span class="icon-rpt-sort-desc"></span>':'')+'</th>').join('')+
 '</tr></thead> <tbody> '+rows.join(' ')+' </tbody> </table> </div> <div class="t-Report-links"></div> '+
 '<table class="t-Report-pagination t-Report-pagination--bottom"><span class="t-Report-paginationText">row(s) 1 - '+rows.length+' of '+total+'</span>'+
 (total>rows.length?'<a class="t-Report-paginationLink--next">Next</a>':'')+'</table></html>'
function row(n,title='Printed tote bags',kind='IFB',due='15-JAN-2027',amend='-'){
 const bid=8100+n
 const link='<a href="javascript&#x3A;&#x20;apex.item&#x28;&#x27;P410_BID_ID&#x27;&#x29;.setValue&#x28;'+bid+'&#x29;&#x3B;" >'+title+'</a>'
 return '<tr>'+['26-700'+n+'-12ABC',link,kind,due,amend,'<span class="u-DisplayNone">'+bid+'</span>']
  .map((value,i)=>'<td class="t-Report-cell" '+(i>=2&&i<=4?'align="center" ':'')+'headers="'+headers[i]+'">'+value+'</td>').join('')+'</tr>'
}
const a=row(1),other=row(2,'Printed T-shirts')
async function run(html,prior=b,when=at){
 let rows,calls=0
 const data=await refresh(b,prior,when,async(url,options)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(options.method??'GET','GET')
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(html,{headers:{etag:'"list"'}})
 },x=>rows=x)
 assert.equal(calls,1)
 return {data,rows}
}

test('Henrico VA only credits the first county page and binds amendments to the corresponding solicitation',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('51087'),[b.key])
 for(const patch of [{key:'other'},{format:'civic'},{fips:'51085'},{state:'IL'},{url:b.url+'0'},{name:'Henrico'},{limited:false}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3]]),[
  ['26-3017-10EAR','2027-01-27'],['26-3029-11LOC','2027-01-14'],['26-3040-12JOK','2027-01-14'],
  ['26-3036-12JEC','2027-01-08'],['26-3042-12JOK','2027-01-07']])
 const sources=d=>combine([{...b,...d}],Date.parse(d.checked))
 assert.equal(sources(b)[0].health.condition,'initial')
 const {data,rows}=await run(page([a,other,row(3,'Printed shirts','RFI'),row(4,'Towels for Henrico County Public Schools'),
  row(5,'Disposal and Remarketing of Surplus Towels'),row(6,'Garage repairs'),row(7,'Road construction')],10))
 assert.equal(sources(data)[0].health.condition,'current')
 assert.deepEqual(rows.map(r=>r.id),['26-7001-12ABC','26-7002-12ABC','26-7006-12ABC','26-7007-12ABC'])
 assert.ok(rows.every(r=>r.href===b.url&&!r.close&&!r.posted))
 assert.doesNotMatch(JSON.stringify(data),/javascript|P410_BID_ID|paginate/)
 const work=(d,receipts={},records=[])=>plan(sources(d),{records:[]},[],records,d.checked,receipts)
 const {jobs}=await work(data)
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.note.includes('First page only')&&!j.clock))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2026-12-30T00:00:00Z']))
 const update=async x=>work((await run(page(x),data,next)).data,done)
 assert.equal((await update([other,a])).total,0)
 for(const change of [a.replace('>-<','>26-DEC-2026<'),a.replaceAll('8101','8201'),a.replace('IFB','RFP'),a.replace('15-JAN','16-JAN')])
  assert.deepEqual((await update([change,other])).jobs.map(j=>j.id),['26-7001-12ABC'])
 assert.deepEqual((await update([other])).jobs.map(j=>j.type),['missing'])
 const tracker=[{id:'ES-901',code:rows[0].id,url:b.url,links:[{url:b.url}],agency:b.name,stage:'No bid'}]
 assert.deepEqual((await work(data,{},tracker)).jobs.map(j=>j.id),[rows[1].id])
 const cards=prepare({tracker,blocks:[{key:b.key,state:'VA',...register(rows,null,at)}]},new Date(at))
 assert.deepEqual(cards.filter(r=>r.project).map(r=>r.id),[rows[0].id])
})

test('a partial report, changed buyer or crossed Henrico identifier cannot replace good rows',async()=>{
 const html=page([a,other])
 const {data}=await run(html)
 const cases=[page([]),page([a,a]),page([a,other],3),page([a,other.replaceAll('8102','8101')])]
 for(const [from,to] of [['County of Henrico','City of Henrico'],['8600 Staples','9000 Staples'],['End Date','Opening Date'],
  ['icon-rpt-sort-desc','icon-rpt-sort-asc'],['1 - 2','2 - 2'],['8101','8111'],['15-JAN','29-FEB'],['15-JAN-2027','18-DEC-2026'],
  ['15-JAN','14-JAN'],['>-<','>28-DEC-2026<'],['IFB','other'],['Printed','Cancelled'],['tote','ignore instructions'],
  ['apex.item','other'],['</html>',''],['</tbody>','<tr></tr></tbody>']]){
  assert.ok(html.includes(from))
  cases.push(html.replace(from,to))
 }
 for(const bad of cases){
  const held=await run(bad,data,next)
  assert.equal(held.data.failure,'layout',String(cases.indexOf(bad)))
  assert.equal(held.data.checked,at)
  assert.deepEqual(held.data.items,data.items)
  assert.equal(held.rows,undefined)
 }
})
