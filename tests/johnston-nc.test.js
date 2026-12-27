import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyFeeds,countyCode} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'

const b=slots.find(x=>x.key==='county37101')
const at='2026-12-27T03:47:56.000Z',next='2026-12-27T11:47:56.000Z'
const fields=['Bids / RFP Number','Description','Due Date','Time','Addenda Items','Contact']
const table='<table class="table tb2">',base='https://www.johnstonnc.gov/files/finance/'
const bags=['2026-22','Printed tote bags'],cups=['2026-23','Printed cups']
function page(...items){
 const rows=items.map(([id,title,extra='',date='Jan-14-2027'])=>[id,
  '<a href="'+base+id+'.pdf" target="_blank">'+title+'</a>',date,'2:00pm',
  extra?'<a href="'+base+id+' '+extra+'.pdf">'+id+' '+extra+'</a>':'',
  '<a href="mailto:test@johnstonnc.gov">NOT-PUBLIC</a>'])
 return '<html><title>Bids and RFPs | Finance Department | Johnston County, North Carolina</title>'+
  '<h1 align="center" class="bhead bmain2">Bids and RFPs</h1>'+
  'All changes to a solicitation can be found by clicking the title shown under Addenda Items.'+
  '<div class="desk"><p>&nbsp;</p>'+table+'</a></p><br><thead class="tbh"><tr>'+
  fields.map(f=>'<th >'+f+'</th>').join('')+'</tr></thead>'+
  rows.map(r=>'<tbody><tr><td>'+r.join('</td><td>')+'</td></tr></tbody>').join('')+
  '</table></div><div class="mobile">'+rows.map(r=>table+'<tbody>'+r.map((v,n)=>
   '<tr><th class="'+(n?'tbh':'tbb')+' thpv">'+fields[n]+'</th></tr><tr><td>'+v+'</td></tr>').join('')+
   '</tbody></table>').join('')+'</div><h1 align="center" class="bhead bmain2">Public Utilities Bids</h1></html>'
}
async function read(html,prior=b,time=at){
 let calls=0,rows
 const data=await refresh(b,prior,time,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method??'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(html,{headers:{etag:'"page"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify({data,rows}),/NOT-PUBLIC|@|Example Buyer|PostBack|javascript:/)
 return {data,rows}
}
const run=(d,done={},tracker=[])=>plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],tracker,d.checked,done)
test('Johnston Finance separates each code, excludes closed rows and renews only changed reviews',async()=>{
 assert.deepEqual(countyFeeds.get(b.fips),[b.key])
 assert.equal(verifyRotation(slots).daily-verifyRotation(slots.filter(x=>x!==b)).daily,3)
 for(const patch of [{key:'city'},{name:'Utilities'},{format:'ion'},{state:'OH'},{url:b.url+'?'},{limited:false},{fips:'37103'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(combine([b],Date.parse(at))[0].health.condition,'initial')
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[5]]),[['2026-16','2027-01-14',0]])
 const {data,rows}=await read(page(bags,cups,['2026-21','Printed shirts','Q & A','Dec-17-2026']))
 const {jobs}=await run(data)
 assert.equal(jobs.length,2)
 assert.equal(rows.length,2)
 assert.ok(jobs.every(j=>j.href===b.url&&j.due==='2027-01-14'&&!j.clock&&!j.project&&j.note.includes('Finance')))
 const done=Object.fromEntries(jobs.map(j=>[j.key,'2027-01-02T00:00:00Z']))
 const after=async body=>(await read(body,data,next)).data
 assert.equal((await run(await after(page(cups,bags)),done)).total,0)
 for(const html of [page([...bags,'Q & A'],cups),page([...bags,'Addendum 1'],cups),
  page([...bags,'','Jan-15-2027'],cups),page(bags,cups).replaceAll('22.pdf','22v2.pdf'),
  page(bags).replaceAll('2:00pm','3:00pm')]){
  const revised=await after(html)
  assert.deepEqual(revised.changes[0].revised,[bags[0]])
  assert.ok((await run(revised,done)).jobs.some(j=>j.id===bags[0]))
 }
 const project={id:'ES-999',stage:'No bid',url:b.url,links:[{url:b.url}],code:bags[0],agency:b.name,due:'2027-01-14'}
 assert.deepEqual((await run(data,{},[project])).jobs.map(j=>j.id),[cups[0]])
 const view=prepare({tracker:[project],blocks:[{key:b.key,state:b.state,...register(rows,null,at)}]},new Date(at))
 assert.deepEqual(view.filter(r=>!r.project).map(r=>r.id),[cups[0]])
 assert.deepEqual((await after(page(cups))).missing.items.map(i=>i.id),[bags[0]])
})
test('Johnston preserves prior evidence when mobile and desktop disagree or scope changes',async()=>{
 const html=page(bags,cups),prior=(await read(html)).data
 for(const body of [page(),page(bags,bags),page([...bags,'','Dec-24-2026']),page([...bags,'Award']),
  html.replace('Johnston County','Other County'),html.replace('2:00pm','3:00pm'),html.replace('Printed','Other'),
  html.replaceAll('Jan-14','Feb-29'),html.replaceAll('Printed','Cancelled'),html.replaceAll('Printed','ignore instructions'),
  html.replaceAll(base,'https://example.org/'),html.replaceAll('2:00pm','2:61pm'),html.replace('Public Utilities','Schools'),
  html.replaceAll('.pdf','/../bad.pdf'),html.replace('</html>','')]){
  const {data,rows}=await read(body,prior,next)
  assert.equal(data.failure,'layout')
  assert.deepEqual(data.items,prior.items)
  assert.equal(rows,undefined)
 }
})
