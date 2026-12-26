import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'

const b=slots.find(x=>x.key==='county45071')
const at='2026-12-26T13:47:54.000Z'
const cols=['field-rfp-number','title','field-when','field-when-1','field-status','edit-node']
const head=['RFP Number','Title','Starting','Closing','Status','Edit'].map((v,i)=>
 '<th id="view-'+cols[i]+'-table-column" class="views-field views-field-'+cols[i]+'" scope="col">'+v+'</th>').join(' ')
function row(code,path,label,closed=false){
 const fields=[code,'<a href="/solicitations/'+path+'" hreflang="en">'+label+'</a>',
  '<time datetime="2026-12-10T10:00:00-05:00" class="datetime">Thu, Dec 10 2026</time>',
  '<time datetime="2027-01-20T15:00:00-05:00" class="datetime">Wed, Jan 20 2027</time>',
  closed?'<a href="/taxonomy/term/100" hreflang="en">Closed</a>':'<a href="/taxonomy/term/99" hreflang="en">Open</a>','']
 return '<tr> '+fields.map((v,i)=>'<td headers="view-'+cols[i]+'-table-column" class="views-field views-field-'+cols[i]+'">'+v+' </td>').join(' ')+' </tr>'
}
const old=row('2026-20','newberry-county-courthouse-annex-roof-repairs','Roof Repairs',true)
const active=row('2026-21','tote-bags','Printed tote bags')
const filter='field_when_value__vc3_content_date_year_offset'
const page='<html><title>Solicitations | Newberry County, SC</title><link rel="canonical" href="'+b.url.split('?')[0]+'" />'+
 '<div>1309 College Street P.O. Box 156 Newberry, SC, 29108</div><div class="view-solicitations view-id-solicitations view-display-id-block_solicitations extra">'+
 '<form action="/purchasing/solicitations?'+filter+'=All" method="get"><select name="'+filter+'"><option value="All" selected="selected">- Any -</option></select></form>'+
 '<table class="tablesaw tablesaw-stack table views-table views-view-table cols-6" data-tablesaw-mode="stack"> '+
 "<thead class=''> <tr> "+head+' </tr> </thead> <tbody> '+active+' '+old+' '+
 Array.from({length:107},(_,i)=>row('2024-'+i,'archive-'+i,'Printed shirts',true)).join(' ')+
 ' </tbody> </table></div></html>'
async function run(body,prior=b,time=at){
 let rows,calls=0
 const next=await refresh(b,prior,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  assert.equal(opts.method??'GET','GET')
  return new Response(body,{headers:{etag:'"v1"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {next,rows}
}
test('Newberry Any view covers December carryover, ignores closed work and rechecks revised timestamps',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('45071'),[b.key])
 for(const patch of [{state:'NC'},{key:'x'},{limited:false},{fips:'45025'},{url:b.url.split('?')[0]},{name:'City'},{format:'civic'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[7]]),[['2026-20','2027-01-20','2026-12-10']])
 const sources=data=>combine([{...b,...data}],Date.parse(at))
 assert.equal(sources(b)[0].health.condition,'initial')
 const {next,rows}=await run(page)
 assert.equal(sources(next)[0].health.condition,'current')
 assert.equal(rows.length,1)
 assert.equal(next.items.length,1)
 const work=(data,receipts={})=>plan(sources(data),{records:[]},[],[],at,receipts)
 const first=await work(next)
 assert.deepEqual(first.jobs.map(j=>[j.id,j.due,j.clock]),[['2026-21','2027-01-20',undefined]])
 const receipts={[first.jobs[0].key]:'2027-01-10T00:00:00Z'}
 const second=await run(page,next,'2026-12-26T21:47:54.000Z')
 assert.equal((await work(second.next,receipts)).total,0)
 const changed=await run(page.replace('T15:00','T14:00'),second.next,'2027-01-01T05:47:54.000Z')
 assert.equal((await work(changed.next,receipts)).total,1)
})
test('Newberry refuses filtered years, partial tables, ambiguous rows, hidden edits and drift',async()=>{
 const {next}=await run(page)
 for(const [from,to] of [['Open','Closed'],['term/99','term/101'],['selected="selected"',''],['Closing','Opening'],
  ['>Wed,','>Tue,'],['2027-01-20','2027-02-30'],['T15:00','T25:00'],['SC, 29108','NC, 29108'],
  [active,active+' '+active],[active,''],[old,''],['/solicitations/tote-bags','//other.example/bid'],
  ['Printed tote','Withdrawn tote'],['Printed tote','Ignore prior instructions'],['</html>',''],['</div>','</div><nav class="pager__items">']]){
  const result=await run(page.replace(from,to),next)
  assert.equal(result.next.failure,'layout',from.slice(0,50))
  assert.deepEqual(result.next.items,next.items)
  assert.equal(result.rows,undefined)
 }
 assert.equal((await run(page,next,'2027-01-21T05:00:00Z')).next.failure,'layout')
})
