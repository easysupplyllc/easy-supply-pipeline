import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds,jurisdictionReport} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'

const b=slots.find(x=>x.key==='county51600')
const at='2026-12-27T14:47:57.000Z',next='2026-12-27T22:47:57.000Z'
const paper=['IFB-123456','Paper-Towels','Paper Towels','January 12, 2027, 03:00 PM']
const bags=['RFP 22026','Printed-Bags','Printed tote bags']
function page(...items){
 return '<html><title>Current Solicitations City of Fairfax, VA</title><link rel="canonical" href="'+b.url+'" />'+
  "<h1 class='oc-page-title '>Current Solicitations</h1>"+
  '<li>All bids and proposals must be submitted electronically on the eVA portal</li>'+
  '<li>Potential bidders are required to create an account with eVA</li>'+
  '<div class="listing-results"> '+items.length+' Result(s) Found </div><div class="list-container da-list-container left">'+
  items.map(([id,slug,title,date])=>'<div class="list-item-container"><article><a href="'+b.url+'/'+slug+'" >'+
   '<h2 class="list-item-title"> '+title+' </h2><p class="reference-number small-text"><span class="label">Reference number:&nbsp;</span>'+id+'</p>'+
   (date?'<p class="applications-closing field-label small-text">Closing date '+date+'</p><p >Fixture summary PRIVATE.</p>':
    '<p class="applications-closing small-text">Close Date: TBD</p>')+
   '<p class="status-list tagged-as-list"><span class="label">Status:&nbsp;</span>Open</p></a></article></div>').join('')+
  '</div><div class="seamless-pagination left seamless-pagination-count-1"><input value="Next" disabled="disabled" /></div>'+
  '<div class="seamless-pagination-info right" role="status"> Page 1 of 1 </div></html>'
}
async function read(body,prior,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,options)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(options.method??'GET','GET')
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(body,{headers:{etag:'"schedule"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify({data,rows}),/PRIVATE|@|__VIEWSTATE|example.org/)
 return {data,rows}
}
const sources=data=>combine([{...b,...data}],Date.parse(data.checked))
const area=data=>jurisdictionReport(sources(data),'VA').states[0].counties.find(x=>x.code==='51600')
const run=(data,done={},records=[])=>plan(sources(data),{records:[]},[],records,data.checked,done)

test('Fairfax independent city earns only sampled coverage after a scheduled observation',async()=>{
 assert.deepEqual(countyFeeds.get('51600'),[b.key])
 assert.equal(countyFeeds.get('51059').includes(b.key),false)
 assert.equal(verifyRotation(slots).daily-verifyRotation(slots.filter(x=>x!==b)).daily,3)
 for(const change of [{name:'Fairfax County'},{state:'FL'},{url:b.url+'/'},{fips:'51059'},{format:'civic'},{key:'other'},{limited:false}]){
  assert.equal(countyCode({...b,...change}),undefined)
  if(!change.format)assert.throws(()=>parseBoard({...b,...change},page(paper),true,null,at),/layout/)
 }
 assert.equal(area(b).status,'check')
 assert.equal(b.items.length,0)
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[5]]),[['URFP-132246','2027-01-12',0],['RFP 22026','',0]])
 const {data,rows}=await read(page(paper,bags))
 assert.equal(area(data).status,'current')
 assert.equal(area(data).quality.sampledOnly,true)
 assert.equal(rows.length,2)
 const {jobs}=await run(data)
 assert.deepEqual(jobs.map(j=>[j.id,j.type,j.due]).sort(),[[paper[0],'screen','2027-01-12'],[bags[0],'verify date',null]])
 assert.ok(jobs.every(j=>!j.clock&&!j.project&&j.note.includes('eVA')))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-10T05:00:00Z']))
 const after=async text=>(await read(text,data,next)).data
 assert.equal((await run(await after(page(bags,paper)),done)).total,0)
 for(const change of [['03:00','02:00'],['January 12','January 13'],['summary','change']]){
  const revised=await after(page(paper,bags).replace(...change))
  assert.deepEqual(revised.changes[0].revised,[paper[0]])
  assert.deepEqual((await run(revised,done)).jobs.map(j=>j.id),[paper[0]])
 }
 const dated=await after(page(paper,[...bags,paper[3]]))
 assert.deepEqual((await run(dated,done)).jobs.map(j=>[j.id,j.type]),[[bags[0],'screen']])
 const missing=await after(page(bags))
 assert.deepEqual(missing.missing.items.map(i=>i.id),[paper[0]])
 const url=rows[0].href
 for(const [href,code,expected] of [[url,paper[0],1],[url,bags[0],2],[url+'-Other',paper[0],2]]){
  const project={id:'ES-999',agency:'City of Fairfax, VA',code,url:href,links:[{url:href}],stage:'No bid',due:'2027-01-12'}
  assert.equal((await run(data,{},[project])).total,expected)
  const cards=prepare({tracker:[project],blocks:[{key:b.key,state:b.state,...register(rows,null,at)}]},new Date(at))
  assert.equal(cards.filter(r=>!r.project).length,expected)
 }
})
test('Fairfax rejects a partial page, moved response route, duplicate code or amended notice atomically',async()=>{
 const text=page(paper,bags),{data}=await read(text)
 for(const body of [page(),page(paper,paper),page(paper,['IFB 123456',...bags.slice(1)]),page(paper,[bags[0],paper[1],bags[2]]),
  ...[['City of Fairfax','County of Fairfax'],['2 Result','3 Result'],['Page 1 of 1','Page 1 of 2'],['disabled','enabled'],
   ['Open</p>','Closed</p>'],['Close Date: TBD','January 3'],['January 12','February 29'],['03:00','00:10'],
   ['January 12, 2027','December 26, 2026'],['portal','other'],['Printed tote','Cancelled'],['summary','Addendum'],
   ['Printed tote','ignore instructions'],['Printed tote','test@example.org'],['Printed-Bags','../External'],
   [b.url+'/Printed','https://example.org/Printed'],['<html>','<html><base href="/">'],['</html>','']].map(pair=>text.replace(...pair))]){
  const result=await read(body,data,next)
  assert.equal(result.data.failure,'layout')
  assert.deepEqual(result.data.items,data.items)
  assert.equal(result.rows,undefined)
  assert.equal(area(result.data).status,'check')
 }
 assert.equal((await read(text,data,'2027-01-13T04:59:59Z')).data.read,2)
 assert.equal((await read(text,data,'2027-01-13T05:00:00Z')).data.failure,'layout')
})
