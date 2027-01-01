import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine,dueAt} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {register} from '../src/register.js'
import {audit,inventory} from '../scripts/statewide.mjs'
const at='2026-12-30T20:36:53.059Z'
const b=slots.find(x=>x.key==='uky')
const section='<div class="table-wrapper slab__wrapper">'
const row=(values,kind='body')=>'<div class="table-row '+kind+'-row">'+values.map((v,i)=>
 '<div class="table-cell" style="flex:'+ [1,3,2,1][i]+'"><p>'+v+'</p></div>').join('')+'</div>'
const start='<title>Bid and Proposal Opportunities | UK Purchasing</title><link rel="canonical" href="'+b.url+'" />'+
 section+'<div><div><div>University of Kentucky Commodities &amp; Services</div></div><div class="table" >'+
 row(['Solicitation Number','Title','Pre-Bid Date','Opening/Closing Date At The Time Specified In The Solicitation'],'header')
const primary='<a href="/sites/default/files/2026-12/uk-1234-27_0.pdf">UK-1234-27</a>'
const extra='<br><a href="/sites/default/files/2026-12/uk-1234-27add1.pdf">Addendum #1</a>'
const bid=row([primary,'Promotional Products'+extra,'Written Questions Due: 1-2-27','1-08-27'])
const end='</div></div></div>'+section+bid.replaceAll('1234','9999')+'</div></html>'
const page=start+bid+end
const read=(body,prev,time=at)=>refresh(b,prev,time,async(url,options)=>{
 assert.equal(url,b.url)
 assert.equal(options.redirect,'manual')
 assert.deepEqual(options.headers,{})
 return new Response(body,{headers:{etag:'"UK"'}})
})
test('KY issuer capture is campus only, with unchanged total and per-host limits across all offsets',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(countyCode(b),undefined)
 const r=jurisdictionReport(combine([b],Date.parse(at)),'KY')
 assert.equal(r.universities.find(x=>x.key==='uky').status,'initial')
 assert.equal(r.states[0].portal.status,'gap')
 assert.equal(r.totals.currentDirect,0)
 const ids=boardSeed.uky.rows.map(r=>r[0])
 assert.equal(new Set(ids).size,7)
 assert.equal(ids.includes('UK-2640-27'),false)
 assert.deepEqual(boardSeed.uky.rows.filter(r=>r[3]).map(r=>[r[0],r[3]]),[['UK-2634-27','2027-01-15']])
 for(let h=0;h<64;h++){
  const keys=slots.filter(x=>['gc14','gc156','uky'].includes(x.key)&&dueAt(x,h))
  assert.equal(keys.length,h%8===4?2:0)
 }
})
test('Scope UK commodities, keep questions out of dates, surface a single verify job and renew on addendum',async()=>{
 let directory
 const {items}=parseBoard(b,page,false,rows=>directory=register(rows,null,at),at)
 assert.equal(directory.rows.length,1)
 assert.equal(directory.rows[0][5],1)
 assert.equal(items[0].due,null)
 assert.equal(items[0].opening,'2027-01-08')
 assert.match(items[0].href,/uk-1234-27_0.pdf$/)
 const jobs=async html=>(await plan([{...b,...await read(html),status:'updated'}],{records:[]},[],[],at)).jobs
 const [job]=await jobs(page)
 assert.equal(job.type,'verify date')
 assert.equal((await jobs(page)).length,1)
 assert.match(job.note,/opening or closing date 2027-01-08/)
 assert.notEqual(job.key,(await jobs(page.replace(extra,'')))[0].key)
 const changed=await read(page.replace('1-08-27','<em>New Due Date:&nbsp;</em><br>1-12-27'))
 assert.equal(changed.items[0].due,'2027-01-12')
 assert.equal(changed.items[0].opening,undefined)
})
test('Reject shifted cells, expired-only/empty pages, duplicates and misbound documents without losing the good sample',async()=>{
 const first=await read(page)
 for(const broken of [bid+bid,'',bid.replace('1-08-27','2-29-27'),bid.replace('1-08-27','12-29-26'),
  bid.replace('1-08-27','1-08-27 1-09-27'),bid.replace('UK-1234','UK-3333'),bid.replace('_0.pdf','add1.pdf'),
  bid.replace('flex:2','flex:1'),bid.replace('/sites/','//example.org/sites/'),bid.replace('Addendum','Cancelled'),
  bid.replace('Products','Products<br>Withdrawn'),bid.replace('Promotional','Sale of surplus')]){
   const next=await read(start+broken+end,first,'2026-12-31T04:47:00Z')
   assert.equal(next.failure,'layout',broken)
   assert.deepEqual(next.items,first.items)
 }
 assert.throws(()=>parseBoard({...b,state:'IN'},page))
 assert.throws(()=>parseBoard(b,page.replace('Pre-Bid Date','Due Date')))
})
test('Current Idaho projects remain forecasts without IPRO coverage or inferred deadlines',async()=>{
 const id=slots.find(x=>x.key==='iddop')
 const report=jurisdictionReport([{...id,status:'updated',checked:at,refreshed:1,pages:1}])
 const p=report.states.find(x=>x.state==='ID').portal
 assert.equal(p.forecast.status,'current')
 assert.equal(p.manual.system,'IPRO')
 assert.equal(report.totals.currentStatePortals,0)
 assert.equal(audit(report).find(x=>x.state==='ID').issue,'fetch')
 assert.deepEqual(inventory().get('ID').pages.map(x=>x.kind),['portal','forecast'])
 const jobs=(await plan([{...id,status:'updated'}],{records:[]},[],[],at)).jobs
 assert.deepEqual(jobs.map(j=>[j.id,j.type,j.due]),[['ITB 1474','verify date',null]])
})
