import test from 'node:test'
import assert from 'node:assert/strict'
import {combine,slots} from '../src/network.js'
import {prepare} from '../public/trades.js'
import {deadlineSources} from '../public/markets.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {recordFor} from '../src/review.js'
const now='2026-12-27T17:50:00.000Z'
const id='TEST123',href='https://www.txsmartbuy.gov/esbd/'+id
const item={id,href,buyer:'Texas agency 001',due:'2027-01-09',kind:'Solicitation',label:'Drawstring bags',
 posted:'2026-12-08',groups:['Institutional bags']}
const project={id:'ES-X',code:id,agency:item.buyer,revision:'r1',stage:'Preparing',url:href,
 links:[{name:'Listing',url:href}],due:item.due+'T14:00'}
const decision={id:project.id,revision:'r1',choice:'produce',sequence:1}
const page=(n,patch={},fit=true)=>{
 const row={...item,...patch}
 const checked=new Date(Date.parse(now)-n*3600000).toISOString()
 const b=slots.find(x=>x.key===(n===1?'tx':'tx'+n))
 return {...b,checked,attempted:checked,read:1,listed:1,listingKeys:[[id,row.buyer]],listingDays:[row.due||''],
  items:fit?[row]:[],pageLinks:{confirmed:n},registerSha256:'a'.repeat(64)}
}
const batch=(pages,tracked=false,receipts={})=>plan(combine(pages,Date.parse(now)),{records:[]},
 tracked?[decision]:[],tracked?[project]:[],now,receipts)
const directory=(pages,tracker=[])=>prepare({tracker,blocks:pages.map(b=>({...b,...register(b.items,null,b.checked)}))},new Date(now))
test('the latest ESBD page cannot settle a date or inherit a pass from a different buyer',async()=>{
 const older=page(2),newer=page(1,{due:'2026-12-26'}),other=page(3,{buyer:'Texas agency 002'})
 const passed={...project,choice:'pass'}
 for(const pages of [[older,newer,other],[other,newer,older]]){
  const cards=directory(pages,[passed])
  const first=cards.find(r=>r.buyer===item.buyer)
  assert.equal(first.phase,'Verify date')
  assert.equal(first.due,null)
  assert.deepEqual(first.reportedDates,['2026-12-26',item.due])
  assert.equal(cards.filter(r=>r.status==='Passed').length,1)
  const second=cards.find(r=>r.buyer===other.items[0].buyer)
  assert.equal(second.phase,'Open')
  assert.equal(second.project,undefined)
  assert.equal(recordFor(other.items[0],[project]),undefined)
  const q=await batch(pages,true)
  assert.equal(q.jobs[0].type,'check source')
  assert.equal(q.jobs.find(j=>j.buyer===other.items[0].buyer).type,'screen')
  assert.ok(!q.jobs.some(j=>j.type==='prepare'))
  const job=q.jobs.find(j=>j.buyer===item.buyer)
  assert.equal(job.type,'verify date')
  assert.equal(job.due,null)
  assert.equal(job.deadlineChecks[0].elapsed,true)
  assert.match(deadlineSources(job),/Dec 26, 2026.*Jan 9, 2027/)
 }
 assert.equal((await batch([other],true)).jobs[0].type,'check source')
 assert.equal((await batch([older],true)).jobs[0].type,'prepare')
 assert.equal(decision.choice,'produce')
})
test('ESBD receipts bind the competing date even when the surviving fit row is unchanged',async()=>{
 const first=page(1),second=page(2,{due:'2027-01-10'},false)
 const normal=(await batch([first])).jobs[0]
 const until='2027-01-20T00:00:00Z'
 const previous={[normal.key]:until}
 const conflict=(await batch([first,second],false,previous)).jobs[0]
 assert.equal(conflict.type,'verify date')
 assert.equal(conflict.key,(await batch([second,first])).jobs[0].key)
 const receipts={...previous,[conflict.key]:until}
 const held=await batch([first,second],true,receipts)
 assert.deepEqual(held.jobs.map(j=>j.type),['check source'])
 for(const due of ['2027-01-11','']){
  const changed=await batch([first,page(2,{due},false)],false,receipts)
  assert.equal(changed.jobs.length,1)
  assert.notEqual(changed.jobs[0].key,conflict.key)
  assert.equal(changed.jobs[0].due,null)
 }
 const equal=page(2)
 assert.equal((await batch([first,equal])).jobs[0].key,normal.key)
 assert.equal((await batch([first,equal],true)).jobs[0].type,'prepare')
 const stale={...second,failure:'layout'}
 assert.equal((await batch([first,stale],true)).jobs[0].type,'check source')
 assert.equal((await batch([page(1,{due:'2026-12-20'}),page(2,{due:'2026-12-22'})])).jobs.length,0)
})
test('retired copies are not active disputes and an unknown day is never a winning date',()=>{
 const b=page(1),older=page(2,{due:null})
 assert.deepEqual(directory([b,older])[0].reportedDates,['',item.due])
 const removed={...register([],register(older.items,null,older.checked),now),key:'tx2',state:'TX'}
 const cards=prepare({tracker:[],blocks:[removed,{...b,...register(b.items,null,b.checked)}]},new Date(now))
 assert.equal(cards.length,1)
 assert.equal(cards[0].phase,'Open')
 assert.equal(cards[0].due,item.due)
})

test('retained ESBD copies keep their own link, fit and receipt through independent page losses',async()=>{
 const a=page(1),due='2027-01-14'
 const linked=(n,link,fit=false)=>({...page(n,{due,href:link},fit),listingLinks:[link]})
 const b=linked(2,href+'-second'),c=linked(3,href+'-third')
 const job=async pages=>(await batch(pages)).jobs[0]
 const original=await job([a,b,c])
 const failed={...b,failure:'layout'}
 const held=await job([c,failed,a])
 assert.notEqual(held.key,original.key)
 assert.equal(held.key,(await job([a,failed,c])).key)
 assert.deepEqual(held.deadlineChecks.map(r=>[r.href,!!r.retained]),
  [[href,false],[href+'-second',true],[href+'-third',false]])
 assert.match(deadlineSources(held),/second.*Last saved copy.*third/)
 assert.equal((await job([a,failed,{...c,failure:'layout'}])).deadlineChecks.filter(x=>x.retained).length,2)
 const receipt={[held.key]:'2027-01-20T00:00:00Z'}
 for(const peer of [linked(3,href+'-third',true),linked(3,href+'-changed'),
   {...c,listingKeys:[[id,'Texas agency 998']]}]){
  const q=await batch([a,failed,peer],true,receipt)
  assert.deepEqual(q.jobs.map(j=>j.type),['check source','verify date'])
  assert.notEqual(q.jobs[1].key,held.key)
  assert.equal(q.jobs[1].due,null)
 }
 const unrelated={...c,listingKeys:[[id,'Texas agency 998']]}
 assert.equal((await job([a,failed,unrelated])).key,(await job([a,failed])).key)
 assert.equal((await batch([a,failed,c],true,receipt)).jobs.length,1)
 const legacy=await job([a,page(2,{due},false)])
 assert.equal(legacy.deadlineChecks[1].href,'')
 assert.equal(deadlineSources(legacy).match(/href=/g).length,1)
})

test('a decision stays held after all competing copies leave the fit filter',async()=>{
 const a={...page(1,{},false),listingLinks:[href]}
 const b={...page(2,{due:'2027-02-01'},false),listingLinks:[href+'-alt']}
 assert.deepEqual((await batch([a,b],true)).jobs.map(x=>x.type),['check source'])
 assert.equal((await batch([a,b])).jobs.length,0)
 const changed={...b,listingKeys:[[id,'Texas agency 002']],listingLinks:[href]}
 assert.equal((await batch([a,changed],true)).jobs[0].type,'check source')
 assert.equal((await batch([a,{...changed,listingLinks:[href+'-other']}],true)).jobs[0].type,'prepare')
 assert.equal((await batch([a],true)).jobs[0].type,'prepare')
 const [source]=combine([a,b],Date.parse(now),true)
 assert.equal(source.items.length,0)
 assert.doesNotMatch(JSON.stringify(source),/TEST123|Texas agency 001|2027-02-01/)
})

test('a recovered non-fit deadline renews only surviving dispute receipts, once, including on 304',async t=>{
 const {boardObject}=await import('../src/network.js')
 const board=slots.find(b=>b.key==='tx40'),k='board:tx40',d='dir:tx40'
 const at=n=>new Date(Date.UTC(2026,11,20,board.slot%8+n*8,47,55)).toISOString()
 let time,body,status
 const row=(code,agency='001')=>'<div class="esbd-result-row"><div class="esbd-result-title">'+
  '<a href="/esbd/'+code+'-alt">Road resurfacing</a> Solicitation ID: '+code+' Due Date: 01/14/2027 Due Time: 12:00 PM '+
  'Agency/Texas SmartBuy Member Number: '+agency+' Status: Posted Posting Date: 12/10/2026</div></div>'
 const db=new Map(),calls=[]
 t.mock.method(Date,'now',()=>Date.parse(time))
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  calls.push([url,headers])
  return new Response(body,{status,headers:{etag:'"page"'}})
 })
 const store={
  get:key=>Array.isArray(key)?new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?
   {attempted:time}:db.get(x)])):db.get(key),
  put:values=>{for(const [key,value] of Object.entries(values))db.set(key,structuredClone(value))}
 }
 async function run(n,rows,code=200,conditional=false){
  time=at(n);status=code
  body=code===200?'<html><body><p class="global-views-pagination-count">Page 40 of 200 Pages</p>'+
   '<div data-view="ESBD.CollectionView">'+rows+'</div></body></html>':null
  await boardObject(new Request('https://boards.internal/'+board.shard,{method:'POST'}),store)
  assert.deepEqual(calls.splice(0),[[board.url,conditional?{'If-None-Match':'"page"'}:{}]])
  const current=db.get(k)
  assert.equal(current.items.length,0)
  assert.equal(!!current.failure,code===503)
  const first={...page(1),checked:time,attempted:time}
  const [s]=combine([first,{...board,...current}],Date.parse(time),true)
  return (await plan([s],{records:[]},[],[],time)).jobs[0]
 }
 const first=await run(0,row(id)+row('TEST456'))
 const failed=await run(1,null,503,true)
 assert.equal(failed.deadlineChecks[1].retained,true)
 assert.equal(failed.deadlineChecks[1].href,href+'-alt')
 const restored=await run(2,row('TEST456','003')+row(id))
 assert.deepEqual(db.get(k).returned,[null,at(2)])
 assert.equal(new Set([first.key,failed.key,restored.key]).size,3)
 assert.equal((await run(3,null,304,true)).key,restored.key)
 assert.equal((await run(4,row(id)+row('TEST456','003'),200,true)).key,restored.key)
 assert.deepEqual(db.get(k).returned,[at(2),null])
 const shifted=row(id).replace('-alt','-moved')
 const moved=await run(5,shifted,200,true)
 assert.equal(db.get(k).returned,undefined)
 assert.notEqual(moved.key,restored.key)
 assert.equal((await run(6,null,304,true)).key,moved.key)
 await run(7,null,503,true)
 const renewed=await run(8,shifted)
 assert.deepEqual(db.get(k).returned,[at(8)])
 assert.notEqual(renewed.key,moved.key)
 await run(9,null,503,true)
 assert.equal((await run(10,row(id))).key,first.key)
 assert.equal(db.get(k).returned,undefined)
 assert.equal((await run(11,row(id,'003'),200,true)).type,'screen')
 assert.equal(db.get(k).returned,undefined)
})

test('rotation of the display copy does not renew a dispute, but a quieter fit edit does',async()=>{
 const current=page(1),other=page(2,{due:'2027-01-12',href:href+'-alt'})
 const first=(await batch([current,other])).jobs[0]
 const newer={...other,attempted:now,checked:now}
 const seen={[first.key]:'2027-01-20T00:00:00Z'}
 assert.equal((await batch([newer,current],false,seen)).jobs.length,0)
 const edited={...other,items:[{...other.items[0],rev:'Addendum Posted'}]}
 assert.notEqual((await batch([current,edited],false,seen)).jobs[0].key,first.key)
 const remaining=await batch([other],true,seen)
 assert.equal(remaining.jobs[0].type,'check source')
 assert.ok(!remaining.jobs.some(j=>j.type==='prepare'))
 assert.equal((await batch([current],true,seen)).jobs[0].type,'prepare')
 assert.equal((await batch([current,other,{...page(3,{buyer:'Texas agency 900'},false),failure:'layout'}])).jobs[0].key,first.key)
})

test('same-day routes keep one screen across display changes and renew on a quiet URL change',async()=>{
 const a=page(1),b=page(2,{href:href+'-other'}),c=page(3,{buyer:'Texas agency 002'})
 const base=(await batch([a])).jobs[0]
 const until='2027-01-20T00:00:00Z'
 const q=await batch([a,b],false,{[base.key]:until})
 assert.equal(q.jobs.length,1)
 const job=q.jobs[0]
 assert.equal(job.type,'screen')
 assert.equal(job.due,item.due)
 assert.deepEqual(job.esbdLinks.map(r=>r.href),[href,href+'-other'])
 assert.match(deadlineSources(job),/Compare Texas listings.*TEST123-other/)
 assert.equal(job.deadlineChecks,undefined)
 const seen={[job.key]:until}
 const rotated={...b,attempted:now,checked:now,unchanged:true}
 const sibling={...c,changes:[{at:now,added:[id],revised:[]}]}
 assert.deepEqual((await batch([sibling,rotated,a],false,seen)).jobs.map(j=>j.buyer),[c.items[0].buyer])
 const quiet={...page(2,{},false),listingLinks:[href+'-second']}
 const changed=(await batch([quiet,a],false,seen)).jobs[0]
 assert.equal(changed.esbdLinks.length,2)
 assert.notEqual(changed.key,job.key)
 const held=(await batch([a,{...quiet,failure:'layout'}],false,{[changed.key]:until})).jobs[0]
 assert.match(deadlineSources(held),/second.*Last saved copy/)
 assert.equal((await batch([a],false,seen)).jobs[0].key,base.key)
 assert.equal((await batch([a,b],true)).jobs[0].type,'prepare')
})

test('a disappearing agency cannot reopen another buyer dispute or consume a new one',async()=>{
 const a=page(1),b=page(2,{due:'2027-01-17'})
 const buyer='Texas agency 002',second=page(3,{buyer,href:href+'-b'})
 const old=(await batch([a,b,second])).jobs
 const until='2027-01-20T00:00:00Z'
 const receipts=Object.fromEntries(old.map(j=>[j.key,until]))
 const third=page(4,{buyer:'Texas agency 003',href:href+'-c'})
 const fresh={...third,changes:[{at:now,added:[id],revised:[]}],
  missing:{items:[{...second.items[0],missingSince:now}]}}
 const other={...page(5,{buyer:third.items[0].buyer,due:'2027-01-16'},false),listingLinks:[href+'-d']}
 const q=await batch([{...a,unchanged:true},b,fresh,other],false,receipts)
 assert.deepEqual(q.jobs.map(j=>j.buyer).sort(),[buyer,third.items[0].buyer])
 assert.equal(q.jobs.find(j=>j.buyer===buyer).type,'missing')
 const conflict=q.jobs.find(j=>j.buyer!==buyer)
 assert.deepEqual(conflict.deadlineChecks.map(r=>r.href),[href+'-c',href+'-d'])
 assert.equal(conflict.due,null)
 assert.equal((await batch([a,b,fresh,other],true,receipts)).jobs[0].type,'check source')
})

test('route comparison shows only distinct state detail links and prefers current evidence',()=>{
 const links=[{href,retained:true},{href:'javascript:alert(1)'},{href:'https://www.txsmartbuy.gov.evil.test/esbd/1'}]
 const render=rows=>deadlineSources({feed:'tx',esbdLinks:rows})
 assert.equal(render(links),'')
 for(const order of [links.concat({href}),[{href},...links]]){
  const out=render([...order,{href:href+'-<img>',retained:true}])
  assert.match(out,/Compare Texas listings \(2\)/)
  assert.doesNotMatch(out,/evil|javascript|<img>/)
  assert.equal(out.match(/Last saved copy/g).length,1)
  assert.match(out,/&lt;img&gt;.*Last saved copy/)
 }
})

test('quiet changes on a shared ESBD URL remain visible across display rotation',async()=>{
 const a=page(1),b=page(2),quiet=page(2,{rev:'Addendum Posted'})
 const original=(await batch([a,b])).jobs[0]
 const receipts={[original.key]:'2027-01-20T00:00:00Z'}
 const [job]=(await batch([a,quiet],false,receipts)).jobs
 assert.ok(job)
 assert.equal(job.type,'screen')
 assert.equal(job.due,item.due)
 assert.match(deadlineSources(job),/Same Texas listing.*different details/)
 const rotated={...quiet,checked:now,attempted:now,unchanged:true}
 assert.equal((await batch([rotated,a])).jobs[0].key,job.key)
 receipts[job.key]='2027-01-20T00:00:00Z'
 const off={...rotated,items:[],listingLinks:[href]}
 const [mixed]=(await batch([off,a],false,receipts)).jobs
 assert.ok(mixed)
 assert.match(deadlineSources(mixed),/outside the product filter/)
 assert.equal((await batch([a,{...b,unchanged:true}],false,receipts)).jobs.length,0)
 assert.equal((await batch([off])).jobs.length,0)
 assert.equal((await batch([off,a],true)).jobs[0].type,'prepare')
})

test('ESBD recovery remains scoped to the last route after the comparison collapses',async()=>{
 const a={...page(1),listingLinks:[href]},alternative=page(2,{href:href+'-other'})
 const first=(await batch([a])).jobs[0],both=(await batch([a,alternative])).jobs[0]
 const seen={[first.key]:'2027-01-20T00:00:00Z',[both.key]:'2027-01-20T00:00:00Z'}
 const back={...a,returned:[a.checked]}
 const [job]=(await batch([back],false,seen)).jobs
 assert.ok(job)
 assert.equal(job.type,'screen')
 assert.match(deadlineSources(job),/Listing rechecked after an interruption/)
 seen[job.key]='2027-01-20T00:00:00Z'
 assert.equal((await batch([{...back,checked:now,attempted:now,unchanged:true}],false,seen)).jobs.length,0)
 const again=(await batch([{...back,returned:[now]}],false,seen)).jobs
 assert.equal(again.length,1)
 const lost=(await batch([{...a,failure:'layout'}],false,seen)).jobs
 assert.match(deadlineSources(lost[0]),/Last saved copy/)
 assert.equal((await batch([a],false,seen)).jobs.length,0)
})

test('same-code updates in another Texas agency do not reopen a single-route receipt',async()=>{
 const {refresh}=await import('../src/network.js')
 const a=page(1),b=page(40,{},false)
 const original=(await batch([a])).jobs[0]
 const seen={[original.key]:'2027-01-20T00:00:00Z'}
 const add=async(agency,link)=>{
  const body='<p class="global-views-pagination-count">Page 40 of 200 Pages</p>'+
   '<div data-view="ESBD.CollectionView"><div class="esbd-result-row"><div class="esbd-result-title">'+
   '<a href="/esbd/'+link+'">Drawstring bags</a> Solicitation ID: '+id+' Due Date: 01/09/2027 Due Time: 12:00 PM '+
   'Agency/Texas SmartBuy Member Number: '+agency+' Status: Posted Posting Date: 12/08/2026</div></div></div>'
  const fresh=await refresh(slots.find(v=>v.key==='tx40'),null,now,async()=>new Response('<html><body>'+body+'</body></html>'))
  assert.equal(fresh.items.length,1)
  return {...b,...fresh}
 }
 const moved=await add('002',id)
 assert.deepEqual((await batch([a,moved],false,seen)).jobs.map(j=>j.buyer),['Texas agency 002'])
 assert.equal((await batch([a,moved],true,seen)).jobs[0].type,'check source')
 const other=await add('002',id+'-other')
 assert.equal((await batch([a,other],true,seen)).jobs[0].type,'prepare')
 const same=await add('001',id)
 assert.notEqual((await batch([same],false,seen)).jobs[0].key,original.key)
 // Legacy changes lack attribution, so keep the conservative alert.
 const legacy={...moved,changes:[{at:now,added:[id],revised:[]}]}
 assert.equal((await batch([a,legacy],false,seen)).jobs.length,2)
})
