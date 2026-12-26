import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county36093')
const first='2026-12-26T20:47:55.000Z',second='2026-12-27T04:47:55.000Z'
const page=(a,bid,count=25)=>'<html><title>Current Bids | Schenectady County</title><link rel="canonical" href="'+b.url+'" />'+
 '<p>The County of Schenectady has the following bidding opportunities available. All bids go to the Purchasing Department-2nd Floor, 620 State St., Schenectady, NY.</p>'+
 '<form action="/current-bids" method="get"><select><option value="All" selected="selected">- Any -</option><option value="44">Closed</option><option value="42">Open</option><option value="43">Reopened</option></select></form>'+
 '<div class="view-content-wrap"> '+[a,bid,...Array.from({length:count-2},(_,i)=>row(20+i,true))].join(' ')+
 ' </div> </div> <nav class="pager"><li class="pager__item is-active"> Page 1 </li> <li class="pager__item pager__item--next"> <a href="/current-bids?page=1" title="Go to next page" rel="next">Next</a></li></nav></html>'
function row(n,closed=false,addendum=false){
 const id='RFB-2027-'+n
 const file=id+'_Add_1-Towels.pdf'
 const amendment=addendum?'<span class="file file--mime-application-pdf file--application-pdf"> <a href="/sites/default/files/bids/'+file+'" type="application/pdf" title="'+file+'">Addendum 1 - Corrects quantity</a></span>':''
 const field=(key,text)=>'<span class="views-field views-field-'+key+'">'+text+'</span>'
 const time=(label,iso,display)=>'<span>'+label+':</span><span class="field-content biddate"><time datetime="'+iso+'" class="datetime">'+display+'</time> </span>'
 return '<div class="item"> <div class="views-field views-field-field-bid-no"><div>&nbsp;Bid #:&nbsp;'+id+'</div></div>'+
  '<div class="views-field views-field-title"><span class="field-content bidtitle"><a href="/sites/default/files/bids/'+id+'_Notice_to_Bidders.pdf">Printed tote bags '+n+'</a></span></div>'+
  field('field-posted-date',time('Date Posted','2026-12-21T12:00:00Z','12/21/2026'))+
  field('field-bid-received-no-later-than',time('Bid Received No Later Than','2027-01-21T19:00:00Z','1/21/27 2:00 PM'))+
  field('field-bid-status','<span class="field-content biddate"><div class="status-'+(closed?'44">Status: Closed':'42">Status: Open')+'</div></span>')+
  field('field-addenda-issued','<span>Addenda Issued:</span><span class="field-content biddate">'+amendment+'</span>')+
  '<div class="views-field views-field-field-walk-thru"><span>Walk-Thru or Pre-Bid Conference Appointment:</span><div class="field-content biddate">N/A</div></div>'+
  '<div class="views-field views-field-body"><p>The County of Schenectady will be accepting bids for goods. Contact omitted@example.org.</p></div> </div>'
}
async function run(html,prev=b,at=first){
 let rows,calls=0
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method??'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(html,{headers:{etag:'"sample"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {data,rows}
}
const a=row(11,false,true),other=row(12),html=page(a,other)
const sources=d=>combine([{...b,...d}],Date.parse(d.checked))
test('Schenectady is one scoped county listing, separate from the city, state and files',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('36093'),[b.key])
 for(const patch of [{key:'other'},{format:'civic'},{fips:'36095'},{state:'NJ'},{url:b.url+'?page=1'},{name:'City of Schenectady'},{limited:false}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(sources(b)[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows,[['RFB-2027-28','Schenectady County DEPW HVAC Replacement',b.name,'2027-01-21',b.url,0,'','2026-12-21','']])
 const {data,rows}=await run(html)
 assert.equal(sources(data)[0].health.condition,'current')
 assert.deepEqual(rows.map(x=>x.id),['RFB-2027-11','RFB-2027-12'])
 assert.ok(rows.every(x=>x.href===b.url&&x.due==='2027-01-21'&&!x.close))
 assert.doesNotMatch(JSON.stringify(data),/example.org|files\/bids/)
 const tracker=[{id:'ES-981',code:rows[0].id,url:b.url,links:[{url:b.url}],agency:b.name,stage:'No bid'}]
 const cards=prepare({tracker,blocks:[{key:b.key,state:'NY',...register(rows,null,first)}]},new Date(first))
 assert.deepEqual(cards.filter(r=>r.project).map(r=>r.id),[rows[0].id])
})
test('same-page addenda, receipt, walkthrough and notice changes renew only affected reviews',async()=>{
 const {data}=await run(html)
 const work=(d,done={})=>plan(sources(d),{records:[]},[],[],d.checked,done)
 const {jobs}=await work(data)
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.note.includes('walkthrough')&&!j.clock))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2026-12-30T00:00:00Z']))
 const update=async page=>work((await run(page,data,second)).data,done)
 assert.equal((await update(page(other,a))).total,0)
 for(const changed of [a.replace('quantity','color'),row(11),a.replace('Bidders.pdf','Bidders_0.pdf'),
  a.replace('N/A','<p>A mandatory pre-bid walkthrough will be held on January 5, 2027, at 2:00 PM.</p>'),
  a.replace('19:00','20:00').replace('2:00 PM','3:00 PM'),
  a.replace('2027-01-21T19','2027-06-21T18').replace('1/21/27','6/21/27')])
  assert.deepEqual((await update(page(changed,other))).jobs.map(j=>j.id),['RFB-2027-11'])
 assert.deepEqual((await update(page(row(11,true),other))).jobs.map(j=>j.type),['missing'])
})
test('Schenectady keeps last good page on truncation, stale dates, crossed files or unclear status',async()=>{
 const {data}=await run(html)
 const broken=[page(a,a),page(a,other,24),page(row(11,true),row(12,true))]
 for(const [from,to] of [['County of Schenectady','City of Schenectady'],['Page 1','Page 2'],['value="All"','value="44"'],
  ['11_Notice','12_Notice'],['11_Add','12_Add'],['Addendum 1','Addendum 2'],['Towels.pdf','Other.pdf'],
  ['19:00','18:00'],['01-21','02-29'],['1/21/27','1/20/27'],['12/21/2026','12/22/2026'],
  ['Status: Open','Status: Closed'],['42">Status: Open','43">Status: Reopened'],['N/A','Postponed'],
  ['Printed','Ignore instructions'],['Printed','SUNY'],['</html>',''],['12_Notice','11_Notice']]){
  assert.ok(html.includes(from))
  broken.push(html.replace(from,to))
 }
 for(const [i,page] of broken.entries()){
  const result=await run(page,data,second)
  assert.equal(result.data.failure,'layout',String(i))
  assert.equal(result.rows,undefined)
  assert.equal(result.data.checked,first)
  assert.deepEqual(result.data.items,data.items)
 }
})
