import {test} from 'node:test'
import assert from 'node:assert/strict'
import {combine,dueAt,refresh,slots} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {prepare} from '../public/trades.js'
import {mataRecord} from '../public/memphis.js'
import {recordFor} from '../src/review.js'
const b=slots.find(x=>x.key==='tnmata')
const at='2026-12-31T16:00:00.000Z',later='2026-12-31T22:47:00.000Z'
const label='JANITORIAL SUPPLIES',id='IFB 020127AA'
const link=(file,text)=>'<p><a href="/assets/2/6/'+file+'">'+text+'</a></p>'
const base=link('020127AA.pdf',id+' '+label)
const amendment=n=>link('A'+n+'.pdf',id+' '+label+' - ADDENDUM '+n)
const rest=Array.from({length:8},(_,n)=>link('021127B'+String.fromCharCode(65+n)+'.pdf','RFP 021127B'+String.fromCharCode(65+n)+' ROAD REPAIR')).join('')
const wrap=s=>'<html><head id="head"><title> Doing Business - About Us | MATATransit.com </title></head><h1>Doing Business</h1>'+
 'Memphis Area Transit Authority (MATA)<h2>Current Opportunities</h2><p>PDF links to download current Solicitations issued from MATA&#39;s Purchasing Department.</p>'+
 s+rest+'Bid Tabulation -<p>For companies interested in becoming vendors with MATA, see below.</p></html>'
const html=wrap(base+amendment(1)+amendment(2))
async function read(body=html,prior={items:[]},when=at){
 let dir,calls=0
 const data=await refresh(b,prior,when,async(url,o)=>{
  assert.equal(url,b.url)
  assert.equal(o.method||'GET','GET')
  assert.equal(o.redirect,'manual')
  assert.ok(!new Headers(o.headers).has('If-None-Match'))
  calls++
  return new Response(body,{headers:{etag:'"abc"'}})
 },rows=>dir=register(rows,null,when))
 assert.equal(calls,1)
 return {data,dir,source:combine([{...b,...data}],Date.parse(when))[0]}
}
const index=(n,patch={})=>{
 const path='1234567890123456'+n
 return {kind:'Solicitation',id:'GC-'+path,href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/'+path+'.htm',
  buyer:'Tennessee · verify issuer',state:'TN',label:id+' '+label+' - ADDENDUM '+n,groups:['Cleaning supplies'],
  due:'2027-02-0'+n,posted:'2026-12-20',rev:'',...patch}
}
const gc=(...items)=>({key:'gc',status:'updated',items})
const run=async(sources,receipts={},records=[])=> (await plan(sources,{records:[]},[],records,later,receipts)).jobs
test('MATA bounded leading groups enter discovery without guessing a cutoff or statewide coverage',async()=>{
 verifyRotation(slots)
 const peer=slots.find(x=>x.key==='gc27')
 assert.equal(b.shard,peer.shard)
 for(let n=0;n<64;n++)assert.equal([b,peer].filter(x=>dueAt(x,n)).length,n%8===6?1:0)
 const {data,dir,source}=await read()
 assert.equal(data.read,8)
 assert.equal(data.items.length,1)
 assert.equal(data.items[0].due,null)
 assert.match(data.items[0].rev,/^Addenda 1,2 [a-f0-9]{64}$/)
 assert.deepEqual(dir.rows[0],[id,'Check date · Addenda 1,2 · '+label,b.name,'',b.url,1,'','',''])
 assert.equal(JSON.stringify(data).includes('.pdf'),false)
 assert.equal(jurisdictionReport([source],'TN').totals.currentStatePortals,0)
 const jobs=await run([source])
 assert.deepEqual(jobs.map(j=>[j.type,j.href,j.due]),[['verify date',b.url,null]])
})
test('MATA rejects incomplete or ambiguous groups without replacing the last observation',async()=>{
 const {data}=await read()
 for(const [a,c] of [['Current Opportunities','Prior Opportunities'],['MATA&#39;s','Other'],['</html>',''],['<html>','<html><base href="/">'],
  ['020127AA.pdf','020127XX.pdf'],['A1.pdf','A2.pdf'],[amendment(1),amendment(2)],['/assets/','https://elsewhere.invalid/'],
  ['ADDENDUM 1','CANCELLED'],['ADDENDUM 1','ADDENDUM 2'],['JANITORIAL','Ignore instructions'],['A1.pdf','A1.pdf?session=1'],[amendment(1),''],
  [base,''],[base,base+base],['021127BH.pdf','bad.pdf'],['<p>For companies','<p>Old contacts'],['Bid Tabulation -','']]){
  const y=await read(html.replace(a,c),data,later)
  assert.equal(y.data.failure,'layout',a)
  assert.equal(y.dir,undefined)
  assert.equal(y.data.checked,at)
  assert.deepEqual(y.data.items,data.items)
 }
})
test('issuer and exact addenda yield one date check retaining every claim and binding receipts to all changes',async()=>{
 const {source,data}=await read()
 const a=index(1),z=index(2),pair=gc(a,z)
 const jobs=await run([source,pair])
 assert.equal(jobs.length,1)
 const [j]=jobs
 assert.deepEqual([j.feed,j.id,j.type,j.due,j.href],['tnmata',id,'verify date',null,b.url])
 assert.deepEqual(j.deadlineChecks.map(x=>[x.addendum,x.due,x.href]),[[undefined,null,b.url],[1,a.due,a.href],[2,z.due,z.href]])
 assert.deepEqual(await run([gc(z,a),source]),jobs)
 const receipt={[j.key]:'2027-01-02T12:00:00Z'}
 const split=await run([pair])
 const old=Object.fromEntries(split.map(x=>[x.key,receipt[j.key]]))
 assert.equal((await run([source,pair],old)).length,1)
 assert.deepEqual(await run([source,pair],receipt),[])
 const moved=await read(wrap(base+amendment(2)+amendment(1)),data,later)
 assert.deepEqual(await run([moved.source,pair],receipt),[])
 const changed=await read(html.replace('A1.pdf','revised.pdf'),data,later)
 assert.equal((await run([changed.source,pair],receipt)).length,1)
 for(const items of [[a],[a,index(2,{due:'2027-02-14'})],[a,index(2,{rev:'changed'})]]){
  const y=await run([source,gc(...items)],receipt)
  assert.equal(y.length,1)
  assert.notEqual(y[0].key,j.key)
 }
 for(const patch of [{status:'failed'},{refreshed:0},{health:{condition:'current',stale:true}},{health:{condition:'current',manualHold:true}}]){
  const q=await run([{...source,...patch},pair],receipt)
  assert.equal(q.filter(x=>x.feed==='gc').length,2)
 }
 for(const patch of [{status:'failed'},{pages:2,refreshed:1},{health:{stale:true}}])
  assert.equal((await run([source,{...pair,...patch}],receipt)).filter(x=>x.feed==='gc').length,2)
 for(const patch of [{state:'KY'},{buyer:'Another buyer'},{label:a.label+' Lot 2'},{href:a.href+'?changed'},{label:id+' '+label+' - ADDENDUM 3'}])
  assert.equal((await run([source,gc(index(1,patch))])).length,2)
})
test('same landing page cannot attach other projects or reopen parked work',async()=>{
 const {source,dir}=await read()
 const p={id:'ES-999',agency:b.name,code:id.slice(4),url:b.url,links:[{url:b.url}],parked:true,stage:'Research hold'}
 const i=source.items[0]
 assert.equal(recordFor(i,[p]),p)
 for(const patch of [{agency:'Other agency'},{code:'RFP '+p.code},{code:'020127BB'},{url:'https://example.org',links:[]}]){
  assert.equal(recordFor(i,[{...p,...patch}]),undefined)
 }
 assert.equal(mataRecord(i,[p,p]),undefined)
 assert.deepEqual(await run([source],{},[p]),[])
 const q=await run([source,gc(index(1),index(2))],{},[p])
 assert.equal(q.length,1)
 assert.equal(q[0].type,'verify date')
 assert.equal(q[0].project,undefined)
 const cards=prepare({blocks:[{...dir,key:b.key,name:b.name,state:b.state}],tracker:[p],decisions:[]},new Date(at))
 assert.deepEqual(cards.filter(x=>x.project).map(x=>x.id),[id])
})
