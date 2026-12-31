import {noticeCSV,texasSummary,noticeSearch,texasReviewHTML} from '../public/directory.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {combine,slots} from '../src/network.js'
import {statusExcerpt} from '../public/notice-key.js'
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
  list:({prefix})=>new Map([...db].filter(([key])=>key.startsWith(prefix))),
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
 const revalidated=await run(3,null,304,true)
 assert.equal(revalidated.key,restored.key)
 assert.equal(revalidated.deadlineChecks[1].recovered,true)
 assert.match(deadlineSources(revalidated),/12:00 .*Outside product filter.*Listing rechecked after an interruption/)
 assert.equal((await run(4,row(id)+row('TEST456','003'),200,true)).key,restored.key)
 assert.deepEqual(db.get(k).returned,[at(2),null])
 const shifted=row(id).replace('-alt','-moved')
 const moved=await run(5,shifted,200,true)
 assert.equal(db.get(k).returned,undefined)
 assert.notEqual(moved.key,restored.key)
 assert.equal(moved.deadlineChecks[1].recovered,undefined)
 assert.doesNotMatch(deadlineSources(moved),/rechecked/)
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
 assert.equal((await batch([{...back,returned:[now]}],false,seen)).jobs.length,0)
 const again=(await batch([{...back,checked:now,attempted:now,returned:[now]}],false,seen)).jobs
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

const tx40=slots.find(b=>b.key==='tx40')
const stamp=n=>new Date(Date.parse(now)-(8-n)*3600000).toISOString()
async function read40(prior,n,rows){
 const {refresh}=await import('../src/network.js')
 const html='<html><body><p class="global-views-pagination-count">Page 40 of 200 Pages</p>'+
  '<div data-view="ESBD.CollectionView">'+rows.map(([agency,link,title='Drawstring bags',code=id])=>
   '<div class="esbd-result-row"><div class="esbd-result-title">'+
   '<a href="/esbd/'+link+'">'+title+'</a> Solicitation ID: '+code+' Due Date: 01/09/2027 Due Time: 12:00 PM '+
   'Agency/Texas SmartBuy Member Number: '+agency+' Status: Posted Posting Date: 12/08/2026</div></div>').join('')+
  '</div></body></html>'
 const result=await refresh(tx40,prior,stamp(n),async()=>new Response(html,{headers:{etag:'"forty"'}}))
 assert.equal(result.failure,undefined)
 return {...tx40,...result}
}
test('a Texas revision survives unrelated page turnover, a conditional read and migration from code-only alerts',async()=>{
 const {refresh}=await import('../src/network.js')
 const rows=n=>[['001',id],['002',id+'-other','Drawstring bags '+n]]
 const start=await read40(null,0,rows(0))
 for(const legacy of [true,false]){
  let board=legacy?{...start,changes:[{at:stamp(0),added:[id],revised:[],removed:[]}]}:start
  const key=async b=>(await batch([b])).jobs.find(j=>j.buyer===item.buyer).key
  const first=await key(board)
  for(let n=1;n<=6;n++){
   board=await read40(board,n,rows(n).reverse())
   assert.equal(await key(board),first,'unrelated change '+n)
   assert.equal((await batch([board],true)).jobs.find(j=>j.project===project.id&&j.feed==='tx')?.type,'recheck')
  }
  const cached=await refresh(tx40,board,stamp(7),async()=>new Response(null,{status:304}))
  assert.equal(cached.unchanged,true)
  assert.equal(await key({...tx40,...cached}),first)
  const update=await read40(cached,8,[['001',id,'New drawstring bags'],rows(6)[1]])
  assert.notEqual(await key(update),first)
 }
})

test('a quiet route revision and reversion renew one grouped screen regardless of which page wins display',async()=>{
 const a=page(1),other=id+'-other',quiet=await read40(null,0,[['001',other]])
 const first=(await batch([a,quiet])).jobs[0]
 const seen={[first.key]:'2027-01-20T00:00:00Z'}
 const changed=await read40(quiet,1,[['001',other,'Revised drawstring bags']])
 const back=await read40(changed,2,[['001',other]])
 const q=await batch([a,back],false,seen)
 assert.equal(q.jobs.length,1)
 const refreshed=q.jobs[0]
 assert.equal(refreshed.type,'screen')
 assert.notEqual(refreshed.key,first.key)
 const newer={...back,checked:now,attempted:now,unchanged:true}
 assert.equal((await batch([newer,a])).jobs[0].key,refreshed.key)
 const sibling=await read40(null,3,[['002',other]])
 assert.equal((await batch([sibling,newer,a])).jobs.find(j=>j.buyer===item.buyer).key,refreshed.key)
 const moving=await read40(back,4,[['001',other+'-moved']])
 assert.notEqual((await batch([moving,a])).jobs[0].key,refreshed.key)
 assert.equal((await batch([a,moving],true)).jobs.find(j=>j.feed==='tx')?.type,'recheck')
})

test('Texas capacity pruning preserves attribution and counts legacy evidence separately',async()=>{
 const {detailedCoverage}=await import('../src/network.js')
 const start=await read40(null,0,[['001',id]])
 const legacy={at:stamp(0),added:[id],revised:[],removed:[]}
 const huge={at:stamp(1),added:['old'],revised:[],removed:[],routes:[['old','Texas agency 777','x'.repeat(115000)]]}
 const board=await read40({...start,changes:[huge,legacy]},2,[['001',id],['002',id+'-other']])
 assert.equal(board.changes.length,2)
 assert.ok(Buffer.byteLength(JSON.stringify(board))<115000)
 assert.deepEqual(board.changes[0].routes,[[id,'Texas agency 002',href+'-other']])
 assert.deepEqual(board.changes[1],legacy)
 const [s]=await detailedCoverage([board],Date.parse(now))
 assert.deepEqual(s.observations[0].changeEvidence,{routes:1,legacyCodes:1})
 assert.doesNotMatch(JSON.stringify(s.observations),/TEST123|Texas agency|forty/)
 const before=await batch([{...start,changes:[legacy]}])
 const q=await batch([board],false,{[before.jobs[0].key]:'2027-01-20T00:00:00Z'})
 assert.deepEqual(q.jobs.map(j=>j.buyer),['Texas agency 002'])
})

test('large Texas revisions keep the last exact buyer through a reversion and revalidation',async()=>{
 const {refresh}=await import('../src/network.js')
 const rows=n=>Array.from({length:54},(_,i)=>[String(i+1).padStart(3,'0'),id+'-'+i,'Drawstring bags '+n])
 const initial=await read40(null,0,rows(0))
 const last=async board=>(await batch([board])).jobs.find(j=>j.buyer==='Texas agency 054')
 const key=(await last(initial)).key
 const revised=await read40(initial,1,rows(1))
 const back=await read40(revised,2,rows(0))
 assert.notEqual((await last(back)).key,key)
 assert.equal(back.changes[0].routes.length,54)
 const cached=await refresh(tx40,back,stamp(3),async()=>new Response(null,{status:304}))
 assert.equal((await last({...tx40,...cached})).key,(await last(back)).key)
})

async function texasShard(t){
 const {boardObject,detailedCoverage,texasRegisterHash}=await import('../src/network.js')
 const k='board:tx40',d='dir:tx40',db=new Map()
 const at=n=>new Date(Date.UTC(2026,11,20,tx40.slot%8+n*8,47,55)).toISOString()
 let time,status,body
 const row=(agency,link)=>'<div class="esbd-result-row"><div class="esbd-result-title">'+
  '<a href="/esbd/'+link+'">Drawstring bags</a> Solicitation ID: '+id+' Due Date: 01/09/2027 Due Time: 12:00 PM '+
  'Agency/Texas SmartBuy Member Number: '+agency+' Status: Posted Posting Date: 12/08/2026</div></div>'
 const html=rows=>'<html><body><p class="global-views-pagination-count">Page 40 of 200 Pages</p>'+
  '<div data-view="ESBD.CollectionView">'+rows+'</div></body></html>'
 const store={
  list:({prefix})=>new Map([...db].filter(([key])=>key.startsWith(prefix))),
  get:key=>Array.isArray(key)?new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?{attempted:time}:db.get(x)])):db.get(key),
  put:values=>{for(const [key,value] of Object.entries(values))db.set(key,structuredClone(value))}
 }
 t.mock.method(Date,'now',()=>Date.parse(time))
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  assert.equal(url,tx40.url)
  if(status===304)assert.equal(headers['If-None-Match'],db.get(k).etag)
  return new Response(body,{status,headers:{etag:status===304?db.get(k).etag:'"forty"'}})
 })
 const read=async()=>{
  const response=await boardObject(new Request('https://boards.internal/'+tx40.shard),store)
  return (await response.json()).updates[k]
 }
 const jobs=async()=>{
  const boards=[{...tx40,...await read()}]
  const q=await plan(combine(boards,Date.parse(time)),{records:[]},[],[],time)
  return Object.fromEntries(q.jobs.map(j=>[j.buyer,j.key]))
 }
 async function run(n,rows,failed=false){
  time=at(n);status=rows?200:304;body=rows?html(rows):null
  await boardObject(new Request('https://boards.internal/'+tx40.shard,{method:'POST'}),store)
  if(failed){assert.ok(db.get(k).failure);return}
  assert.equal(db.get(k).checked,time)
  assert.ok(Buffer.byteLength(JSON.stringify(db.get(k)))<=115000)
  return jobs()
 }
 return {db,k,d,at,row,jobs,run,read,detailedCoverage,texasRegisterHash,get time(){return time},set time(value){time=value}}
}
test('stale Texas aliases renew once on a witnessed return even without a failed request',async t=>{
 const shard=await texasShard(t)
 const {db,k,d,at,row,jobs,run,detailedCoverage,texasRegisterHash}=shard
 for(const pressure of [false,true]){
  db.clear()
  const both=row('001',id)+row('002',id+'-other')
  await run(0,both)
  const page=db.get(k)
  const legacy={at:at(0),added:[id],revised:[],removed:[]}
  page.changes=[legacy]
  if(pressure){
   const old=['OLD','Texas agency 999','']
   page.changes.unshift({at:at(0),added:['OLD'],revised:[],removed:[],routes:[old]})
   old[2]='x'.repeat(114990-Buffer.byteLength(JSON.stringify(page)))
  }
  const first=await jobs()
  shard.time=at(2)
  const stale=await jobs()
  const back=await run(2)
  for(const buyer of Object.keys(first))assert.equal(new Set([first[buyer],stale[buyer],back[buyer]]).size,3)
  assert.deepEqual(db.get(k).returned,[at(2),at(2)])
  assert.ok(db.get(k).changes.some(c=>!c.routes&&c.at===legacy.at))
  const moved=await run(3,row('003',id+'-other')+row('001',id))
  assert.equal(moved[item.buyer],back[item.buyer])
  assert.deepEqual(db.get(k).returned,[null,at(2)])
  assert.deepEqual(await run(4),moved)
  const [view]=await detailedCoverage([{...tx40,...db.get(k)}],Date.parse(shard.time))
  assert.equal(view.observations[0].recoveredLinks,1)
  assert.doesNotMatch(JSON.stringify(view.observations),/TEST123|Texas agency|forty/)
 }
 // Size a real paired revalidation to the byte immediately on either
 // side of the return boundary, including multibyte text and legacy
 // code-only evidence. A later rotation must keep that same receipt.
 const size=obj=>Buffer.byteLength(JSON.stringify(obj))
 for(const extra of [0,1]){
  db.clear()
  await run(0,row('001',id)+row('002',id+'-other'))
  const page=db.get(k),legacy={at:at(0),added:[id],revised:[],removed:[]}
  // Pad board-only revision text so the registered title stays paired.
  page.changes=[legacy]
  const boundary={...page,unchanged:true,previousListed:page.listed,returned:[at(2),at(2)]}
  const room=115000+extra-size(boundary)
  page.items[0].rev+='é'.repeat(Math.floor(room/2))+'x'.repeat(room%2)
  assert.equal(size(boundary),115000+extra)
  const first=await jobs()
  const renewed=await run(2)
  assert.deepEqual(db.get(k).returned,[at(2),at(2)])
  assert.deepEqual(db.get(k).changes,[legacy])
  for(const buyer of Object.keys(first))assert.notEqual(renewed[buyer],first[buyer])
  assert.equal(db.get(k).registerSha256,await texasRegisterHash(tx40.key,db.get(d)))
  assert.equal(db.get(k).listingLinks.length,2)
  if(!extra)assert.equal(size(db.get(k)),115000)
  const [view]=await detailedCoverage([{...tx40,...db.get(k)}],Date.parse(shard.time))
  assert.equal(view.observations[0].linkedRows,2)
  assert.equal(view.observations[0].recoveredLinks,2)
  assert.equal(view.observations[0].changeEvidence.legacyCodes,1)
  // The next full response changes the synthetic padding only. A
  // different buyer on the same link cannot inherit a recovery.
  await run(3,row('001',id)+row('003',id+'-other'))
  assert.deepEqual(db.get(k).returned,[at(2),null])
  const [stale]=await detailedCoverage([{...tx40,...db.get(k)}],Date.parse(at(5)))
  assert.equal(stale.observations[0].recoveredLinks,undefined)
 }
 // A consecutive revalidation can squeeze the already-witnessed
 // return out even though the previous-rotation diagnostic itself fits.
 db.clear()
 await run(0,row('001',id)+row('002',id+'-other'))
 const full=db.get(k)
 full.returned=[at(0),null]
 const rotation={...full,unchanged:true,previousListed:full.listed,priorSample:{
  confirmed:40,listingKeys:full.listingKeys,read:2,listed:full.listed,checked:at(0)}}
 full.items[0].rev+='y'.repeat(115036-size(rotation))
 const same=await jobs()
 assert.deepEqual(await run(1),same)
 assert.deepEqual(db.get(k).returned,full.returned)
 assert.equal(db.get(k).priorSample,undefined)
 assert.equal(db.get(k).etag,full.etag)
 // Many simultaneous recoveries can exceed even the space reclaimed
 // from both diagnostics and the validator. Bind once to this exact
 // page, expand before the next join and do not transfer to a new URL.
 db.clear()
 const many=Array.from({length:9},(_,i)=>row('00'+(i+1),id+'-'+i))
 const initial=await run(0,many.join(''))
 const previous=db.get(k)
 previous.changes=[{at:at(0),added:[id],revised:[],removed:[]}]
 previous.items[0].rev+='x'.repeat(114990-size(previous))
 const priorJobs=await jobs()
 const restored=await run(2)
 const compact=db.get(k)
 assert.equal(size(compact)<=115000,true)
 assert.equal(compact.returnAll,at(2))
 assert.equal(compact.returned,undefined)
 const [report]=await detailedCoverage([{...tx40,...compact}],Date.parse(shard.time))
 assert.equal(report.observations[0].recoveredLinks,9)
 assert.equal(Object.keys(initial).length,9)
 for(const buyer of Object.keys(initial))assert.notEqual(restored[buyer],priorJobs[buyer])
 many[0]=row('001',id+'-new')
 const changed=await run(3,many.reverse().join(''))
 assert.equal(db.get(k).returnAll,undefined)
 assert.deepEqual(db.get(k).returned,[...Array(8).fill(at(2)),null])
 for(const buyer of Object.keys(initial).filter(b=>b!==item.buyer))assert.equal(changed[buyer],restored[buyer])
 // A paired legacy register can contain a date without a detail URL.
 // Preserve the other eight recoveries without crediting that row.
 db.clear()
 await run(0,many.join(''))
 const partial=db.get(k),archive=db.get(d)
 const [code,owner]=partial.listingKeys[1]
 archive.rows.find(r=>r[0]===code&&r[2]===owner)[4]=''
 partial.listingLinks[1]=''
 partial.registerSha256=await texasRegisterHash(tx40.key,archive)
 partial.changes=[{at:at(0),added:[id],revised:[],removed:[]}]
 partial.items.find(i=>i.buyer===owner).rev+='y'.repeat(114980-size(partial))
 const original=await jobs()
 const sparse=await run(2)
 const snapshot=db.get(k)
 const [evidence]=await detailedCoverage([{...tx40,...snapshot}],Date.parse(shard.time))
 assert.equal(evidence.observations[0].linkedRows,8)
 assert.equal(evidence.observations[0].recoveredLinks,8)
 assert.equal(evidence.observations[0].changeEvidence.legacyCodes,1)
 for(const buyer of Object.keys(original))assert.equal(original[buyer]===sparse[buyer],buyer===owner)
 assert.equal(snapshot.returnAll,undefined)
 assert.equal(snapshot.returned,undefined)
 assert.deepEqual(snapshot.returnSome,[at(2),'101111111'])
 assert.doesNotMatch(JSON.stringify(evidence.observations),/101111111|returnSome|TEST123/)
 for(const returnSome of [[at(2),'11'],[at(3),'101111111'],[at(2),'111111111'],[at(2),'10x111111']]){
  const [invalid]=await detailedCoverage([{...tx40,...snapshot,returnSome}],Date.parse(shard.time))
  assert.equal(invalid.observations[0].recoveredLinks,0)
 }
 const reordered=await run(3,many.toReversed().join(''))
 assert.deepEqual(db.get(k).returned,many.map((_,i)=>i===1?null:at(2)).reverse())
 assert.equal(db.get(k).returnSome,undefined)
 for(const buyer of Object.keys(original))if(buyer!==owner)
  assert.equal(reordered[buyer],sparse[buyer])
})
test('a full legacy page preserves linked recoveries at the last byte across sparse 304 and reorder',async t=>{
 const shard=await texasShard(t)
 const {db,k,d,at,row,jobs,run,detailedCoverage,texasRegisterHash}=shard
 const many=Array.from({length:9},(_,i)=>row('00'+(i+1),id+'-'+i))
 const size=obj=>Buffer.byteLength(JSON.stringify(obj))
 // No rotation history or obsolete alerts remain to reclaim. Even
 // the shortest accepted validator must fund a sparse paired recovery.
 for(const hole of [false,true]){
  db.clear()
  await run(0,many.join(''))
  const page=db.get(k),directory=db.get(d)
  page.etag='"a"'
  const legacy={at:at(0),added:[],revised:[id],removed:[]}
  page.changes=[legacy]
  if(hole){
   const [code,buyer]=page.listingKeys[1]
   directory.rows.find(r=>r[0]===code&&r[2]===buyer)[4]=''
   page.listingLinks[1]=''
   page.registerSha256=await texasRegisterHash(tx40.key,directory)
  }
  page.items[0].rev+='x'.repeat(115000-size(page))
  assert.equal(size(page),115000)
  const before=await jobs(),after=await run(2)
  const stored=db.get(k)
  assert.equal(stored.unchanged,true)
  assert.deepEqual(stored.changes,[legacy])
  assert.deepEqual(stored.listingLinks,page.listingLinks)
  assert.equal(stored.registerSha256,await texasRegisterHash(tx40.key,db.get(d)))
  for(const [i,[,buyer]] of page.listingKeys.entries())
   assert.equal(before[buyer]!==after[buyer],!hole||i!==1)
  const inspect=async patch=>(await detailedCoverage([{...tx40,...stored,...patch}],Date.parse(shard.time)))[0].observations[0]
  const confirmed=await inspect({})
  assert.equal(confirmed.recoveredLinks,hole?8:9)
  assert.equal(confirmed.changeEvidence.legacyCodes,1)
  assert.doesNotMatch(JSON.stringify(confirmed),/TEST123|Texas agency|forty|linkedAt/)
  assert.equal(stored.linkedAt,Date.parse(at(2)))
  assert.equal(confirmed.returnStorage,'linked')
  for(const linkedAt of [Date.parse(at(3)),0,'bad',1.5])
   assert.equal((await inspect({linkedAt})).recoveredLinks,0)
  for(const patch of [{returnAll:at(0)},{returnSome:[at(0),'111111111']},{returned:[]}])
   assert.equal((await inspect(patch)).recoveredLinks,0)
  const rotated=await run(3,many.toReversed().join(''))
  assert.equal(db.get(k).linkedAt,undefined)
  assert.deepEqual(db.get(k).returned,many.map((_,i)=>hole&&i===1?null:at(2)).reverse())
  for(const [i,[,buyer]] of page.listingKeys.entries())
   if(page.items[0].buyer!==buyer)assert.equal(rotated[buyer]!==after[buyer],hole&&i===1)
  assert.deepEqual(await run(4),rotated)
 }
})
test('sparse Texas returns survive two full responses under pressure without transferring across pages',async t=>{
 const shard=await texasShard(t)
 const {db,k,d,at,row,run,texasRegisterHash,detailedCoverage}=shard
 const many=Array.from({length:9},(_,i)=>row('00'+(i+1),id+'-'+i))
 const legacy={at:at(0),added:[],revised:[id],removed:[]}
 const size=obj=>Buffer.byteLength(JSON.stringify(obj))
 const seed=async()=>{
  db.clear()
  await run(0,many.join(''))
  const first=db.get(k),dir=db.get(d)
  dir.rows.find(r=>r[2]===first.listingKeys[1][1])[4]=''
  first.listingLinks[1]=''
  first.registerSha256=await texasRegisterHash(tx40.key,dir)
  first.changes=[legacy]
  first.etag='"a"'
  first.items[0].rev+='x'.repeat(115000-size(first))
  await run(2)
  assert.equal(db.get(k).linkedAt,Date.parse(at(2)))
 }
 const moved=n=>[row('001',id+'-new'+'x'.repeat(n)),...many.slice(1)].reverse().join('')
 await seed()
 await run(3,moved(0))
 const probe={...db.get(k)}
 for(const field of ['previousListed','priorSample','etag','downloaded','returned'])delete probe[field]
 // The new URL occurs in the item, exact alert and link projection.
 const padding=Math.floor((115000-size(probe))/3)
 await seed()
 const receipts=await run(3,moved(padding))
 const stored=db.get(k)
 assert.ok(stored.changes.some(c=>!c.routes&&c.revised.includes(id)))
 assert.ok(stored.changes.some(c=>c.routes?.some(r=>r[1]===item.buyer)))
 const view=async()=>{
  const [result]=await detailedCoverage([{...tx40,...await shard.read()}],Date.parse(shard.time))
  return result.observations[0]
 }
 const check=async()=>{
  const result=await view()
  assert.equal(result.recoveredLinks,7)
  assert.equal(result.linkedFit,9)
  assert.equal(result.recoveredFit,7)
  assert.equal(result.changeEvidence.legacyCodes,1)
  const active=await shard.read()
  assert.equal(active.esbdPaths,undefined)
  assert.equal(active.registerSha256,await texasRegisterHash(tx40.key,db.get(d)))
  assert.deepEqual(active.listingLinks,active.listingKeys.map(([code,buyer])=>
   db.get(d).rows.find(r=>!r[6]&&r[0]===code&&r[2]===buyer)[4]))
  const other={...page(1,{href:href+'-0'}),listingLinks:[href+'-0'],
   checked:shard.time,attempted:shard.time}
  for(const pages of [[other,{...tx40,...active}],[{...tx40,...active},other]]){
   const rows=combine(pages,Date.parse(shard.time)).find(r=>r.key==='tx').items
   assert.equal(rows.length,9)
   assert.deepEqual(rows.find(r=>r.buyer===item.buyer).esbdCopies.map(c=>c[4]),[null,null])
   for(const row of rows.filter(r=>r.buyer!==item.buyer&&r.buyer!=='Texas agency 002'))
    assert.deepEqual(row.esbdCopies.map(c=>c[4]),[at(2)])
  }
 }
 assert.equal(stored.esbdPaths.length,9)
 await check()
 const saved=structuredClone(stored)
 for(const corrupt of [{esbdPaths:[null]},{esbdPaths:stored.esbdPaths.map(()=>false)},
   {listingLinks:(await shard.read()).listingLinks}]){
  db.set(k,{...stored,...corrupt})
  assert.equal((await view()).linkedRows,null)
  assert.equal((await view()).recoveredLinks,0)
 }
 db.set(k,saved)
 assert.deepEqual(await run(4,moved(padding)),receipts)
 await check()
 // The same link returns to its original page after an absence.
 // Neither the new route nor a peer can supply its earlier stamp.
 await run(5,many.join(''))
 assert.deepEqual(db.get(k).returned,[null,null,...Array(7).fill(at(2))])
 assert.equal((await view()).recoveredFit,7)
 const next=await shard.jobs()
 assert.deepEqual(await run(6),next)
 assert.equal((await view()).recoveredFit,7)
})

test('an outage cannot turn an unpaired register into recovered Texas routes',async t=>{
 const shard=await texasShard(t)
 const {db,k,d,at,row,run,read,detailedCoverage}=shard
 const both=row('001',id)+row('002',id+'-other')
 const reverse=row('002',id+'-other')+row('001',id)
 for(const corrupt of ['none','before','during','substitute','no proof','wrong page','reordered']){
  db.clear()
  await run(0,both)
  if(corrupt==='before')db.get(k).listingDays[0]='2027-02-14'
  // A failed full read, followed by another failure, must keep the
  // original pairing requirement. Failed pages have no live credit.
  for(const n of [1,2]){
   await run(n,'malformed',true)
   const previous=await read()
   assert.equal(previous.failure,'layout')
   assert.equal(previous.checked,at(0))
   assert.equal(db.get(d).failed,true)
   const [held]=await detailedCoverage([{...tx40,...previous}],Date.parse(at(n)))
   assert.equal(held.observations[0].identified,false)
   assert.equal(held.observations[0].recoveredLinks,undefined)
  }
  if(corrupt==='during')db.get(k).listingDays[1]='2027-02-15'
  if(corrupt==='substitute')db.get(d).rows[0][1]='Replacement'
  if(corrupt==='no proof')delete db.get(k).retainedRegisterSha256
  if(corrupt==='wrong page')
   db.get(k).retainedRegisterSha256=await shard.texasRegisterHash('tx2',db.get(d))
  if(corrupt==='reordered')db.get(d).rows.reverse()
  const resumed=await run(3,reverse)
  const eligible=['none','reordered'].includes(corrupt)
  const current=await read()
  assert.deepEqual(current.returned,eligible?[at(3),at(3)]:undefined,corrupt)
  assert.equal(current.retainedRegisterSha256,undefined)
  assert.equal(current.priorSample,undefined)
  assert.equal(current.registerSha256,await shard.texasRegisterHash(tx40.key,db.get(d)))
  assert.deepEqual(await run(4),resumed)
  assert.deepEqual(db.get(k).returned,current.returned)
 }
})
test('a recovered Texas link cannot stamp a different fitted route for the same buyer',async()=>{
 const projected=href+'-other',base=page(1)
 const b={...base,listingLinks:[projected],returnAll:base.checked}
 const [source]=combine([b],Date.parse(now))
 const copies=source.items[0].esbdCopies
 assert.equal(copies.find(c=>c[1]===href)[4],null)
 assert.equal(copies.find(c=>c[1]===projected)[4],base.checked)
})

test('a host hold on a compressed Texas page preserves the scheduled proof through a later failure',async t=>{
 const shard=await texasShard(t)
 const {db,k,d,at,row,run,read,texasRegisterHash,detailedCoverage}=shard
 const many=Array.from({length:9},(_,i)=>row('00'+(i+1),id+'-'+i))
 many[1]=many[1].replace('Drawstring bags','Road resurfacing')
 const size=p=>Buffer.byteLength(JSON.stringify(p))
 const host='pause:www.txsmartbuy.gov'
 await run(0,many.join(''))
 const base=db.get(k)
 base.esbdPaths=base.listingLinks.map(link=>link.slice('https://www.txsmartbuy.gov/esbd/'.length))
 delete base.listingLinks
 delete base.etag
 delete base.downloaded
 base.changes=[{at:at(0),added:[],revised:[id],removed:[]}]
 base.items[0].rev+='x'.repeat(115000-size(base))
 const hash=await texasRegisterHash(tx40.key,db.get(d))
 db.set(host,{manualHold:false,retryAt:at(2)})
 await run(1,null,true)
 assert.equal(fetch.mock.callCount(),1)
 const held=db.get(k)
 assert.equal(held.heldRows.filter(Array.isArray).length,1)
 {
  const {listingKeys,listingDays,listingLinks}=await read()
  assert.deepEqual(listingKeys,base.listingKeys)
  assert.deepEqual(listingDays,base.listingDays)
  assert.deepEqual(listingLinks,base.esbdPaths.map(path=>'https://www.txsmartbuy.gov/esbd/'+path))
 }
 for(const patch of [{heldRows:[]},{heldRows:held.heldRows.with(0,999)},
                     {heldRows:held.heldRows.with(0,['x'])},{listingDays:base.listingDays}]){
  db.set(k,{...held,...patch})
  assert.equal((await read()).listingKeys,null)
 }
 db.set(k,held)
 assert.equal(held.failure,'host cooldown')
 assert.equal(held.attempted,at(0))
 assert.equal(held.retryAt,at(2))
 assert.equal(held.retainedRegisterSha256,hash)
 assert.equal(size(held)<=115000,true,'hold '+size(held))
 await run(2,'malformed',true)
 const failed=db.get(k)
 assert.equal(failed.failure,'layout')
 assert.equal(failed.retainedRegisterSha256,hash)
 assert.equal(size(failed)<=115000,true,'failure '+size(failed))
 const moved=many.slice()
 moved[2]=row('003',id+'-new')
 const recovered=await run(3,moved.reverse().join(''))
 const current=await read()
 assert.deepEqual(current.returned,many.map((_,i)=>i===2?null:at(3)).reverse())
 const [view]=await detailedCoverage([{...tx40,...current}],Date.parse(at(3)))
 assert.equal(view.observations[0].recoveredFit,7)
 assert.equal(view.observations[0].recoveredLinks,8)
 assert.equal(fetch.mock.callCount(),3)
 assert.deepEqual(await run(4),recovered)
 const rebound=await run(5,moved.join(''))
 assert.deepEqual(rebound,recovered)
 const stale=await run(7)
 assert.ok(Object.keys(stale).every(buyer=>stale[buyer]!==rebound[buyer]))
 assert.deepEqual((await read()).returned,Array(9).fill(at(7)))
})

test('mixed Texas pages keep independent agency codes, deadlines and literal routes at the failure limit',async t=>{
 const {db,k,d,at,row,run,read,texasRegisterHash,detailedCoverage}=await texasShard(t)
 const size=p=>Buffer.byteLength(JSON.stringify(p))
 const host='pause:www.txsmartbuy.gov'
 for(const [count,fits] of [[9,1],[19,2],[53,0]]){
  db.clear()
  const many=Array.from({length:count},(_,i)=>row(String(i+1).padStart(3,'0'),'literal-'+(900-i))
   .replace('ID: '+id,'ID: RFQ-'+i)
   .replace('01/09/2027',i===3?'TBD':'0'+(1+Math.floor(i/28))+'/'+String(i%28+1).padStart(2,'0')+'/2027')
   .replace('Drawstring bags',i<fits?'Drawstring bags':'Road resurfacing'))
  await run(0,many.join(''))
  const base=db.get(k)
  assert.equal(base.items.length,fits)
  assert.equal(base.read,count)
  const {listingKeys,listingDays,listingLinks}=await read()
  assert.equal(listingDays[3],'')
  base.esbdPaths=base.listingLinks.map(link=>link.slice('https://www.txsmartbuy.gov/esbd/'.length))
  delete base.listingLinks
  delete base.etag
  delete base.downloaded
  // Preserve pending removals even if the entire live page is non-fit.
  base.missing={items:[{...item,label:'é'}],overflow:0}
  base.missing.items[0].label+='x'.repeat(115000-size(base))
  assert.equal(size(base),115000)
  const calls=fetch.mock.callCount(),hash=await texasRegisterHash(tx40.key,db.get(d))
  db.set(host,{manualHold:false,retryAt:at(2)})
  await run(1,null,true)
  assert.equal(fetch.mock.callCount(),calls)
  assert.equal(db.get(k).attempted,at(0))
  assert.equal(db.get(k).retryAt,at(2))
  await run(2,'malformed',true)
  const failed=db.get(k)
  assert.equal(failed.failure,'layout')
  assert.equal(failed.diagnostic.stage,'parser')
  assert.equal(failed.attempted,at(2))
  assert.equal(failed.retainedRegisterSha256,hash)
  assert.equal(failed.checked,at(0))
  assert.ok(size(failed)<=115000,'failed '+count+': '+size(failed))
  const view=await read()
  assert.deepEqual(view.listingKeys,listingKeys)
  assert.deepEqual(view.listingDays,listingDays)
  assert.deepEqual(view.listingLinks,listingLinks)
  assert.deepEqual(view.missing,base.missing)
  assert.equal(view.agencyRows,undefined)
  const i=fits,entry=failed.agencyRows[i]
  for(const patch of [{heldRows:failed.agencyRows},{listingKeys},{listingDays},
    {agencyRows:failed.agencyRows.with(i,entry.with(2,'123'))},
    {agencyRows:failed.agencyRows.with(i,entry.with(1,42))},{agencyRows:[]}]){
   db.set(k,{...failed,...patch})
   assert.equal((await read()).listingKeys,null)
  }
  // A well-formed but substituted non-fit identity breaks the entire pair.
  db.set(k,{...failed,agencyRows:failed.agencyRows.with(i,entry.with(1,'900'))})
  await run(3,many.join(''))
  assert.equal((await read()).returned,undefined)
  db.set(k,failed)
  db.set(d,{...db.get(d),checked:at(0),failed:true})
  const moved=many.with(count-1,many.at(-1).replace('literal-','replaced-')).reverse()
  await run(3,moved.join(''))
  const current=await read()
  assert.deepEqual(current.returned,[null,...Array(count-1).fill(at(3))])
  const [source]=await detailedCoverage([{...tx40,...current}],Date.parse(at(3)))
  assert.equal(source.observations[0].recoveredFit,fits)
  assert.equal(source.observations[0].recoveredLinks,count-1)
 }
})

test('a time-only Texas revision reopens just that screening and survives a packed server hold',async t=>{
 const {db,k,d,at,row,run,read,detailedCoverage}=await texasShard(t)
 const a=row('001',id),b=row('002',id+'-2').replace('12:00 PM','09:07 am')
 const first=await run(0,a+b)
 const changed=a.replace('12:00 PM','12:00 AM')
 const next=await run(1,changed+b)
 assert.notEqual(first[item.buyer],next[item.buyer])
 assert.equal(first['Texas agency 002'],next['Texas agency 002'])
 assert.deepEqual((await read()).listingClocks,['00:00','09:07'])
 assert.deepEqual(db.get(d).rows.filter(r=>!r[6]).map(r=>r[8]),['00:00','09:07'])
 assert.deepEqual(await run(2),next)
 const base=db.get(k)
 for(const field of ['previousListed','priorSample','etag','downloaded'])delete base[field]
 base.esbdPaths=base.listingLinks.map(link=>link.slice('https://www.txsmartbuy.gov/esbd/'.length))
 delete base.listingLinks
 base.missing={items:[{...item,id:'ABSENT',missingSince:at(0)}],overflow:0}
 const size=p=>Buffer.byteLength(JSON.stringify(p))
 base.missing.items[0].label+='x'.repeat(115000-size(base))
 const archive=db.get(d)
 const calls=fetch.mock.callCount()
 fetch.mock.mockImplementationOnce(async()=>new Response(null,{status:503,headers:{'retry-after':'115200'}}))
 await run(3,null,true)
 const failed=db.get(k)
 assert.equal(failed.failure,'HTTP 503')
 assert.equal(failed.retryAt,at(7))
 assert.equal(failed.serverHold,true)
 assert.equal(failed.diagnostic.status,503)
 assert.ok(size(failed)<=115000,'sparse failed '+size(failed))
 assert.equal(failed.heldTimes,'00000907')
 for(const heldTimes of ['0000097','24000907','00000960',10000000,'0000x907']){
  db.set(k,{...failed,heldTimes})
  assert.equal((await read()).listingClocks,null)
 }
 db.set(k,failed)
 assert.deepEqual((await read()).missing,base.missing)
 assert.deepEqual((await read()).listingClocks,base.listingClocks)
 for(const n of [4,5,6])await run(n,null,true)
 assert.equal(fetch.mock.callCount(),calls+1)
 assert.deepEqual(db.get(k),failed)
 const saved=db.get(d)
 for(const patch of [{heldTimes:'09070000'},{heldTimes:'----0907'},{listingClocks:['09:07','00:00']},{listingClocks:['25:00','09:07']},
  {items:failed.items.with(0,{...failed.items[0],posted:'2026-12-01'})},
  {items:failed.items.with(0,{...failed.items[0],close:'01:00'})},
  {agencyRows:[0,[id,'002','270109','extra']]},{agencyRows:[0,[id,'002','270230']]},
  {agencyRows:[0,[id,'002','270108']]}]){
  db.set(k,{...failed,...patch})
  db.set(d,saved)
  await run(7,b+changed)
  assert.equal((await read()).returned,undefined,JSON.stringify(Object.keys(patch)))
  assert.deepEqual((await read()).listingClocks,['09:07','00:00'])
 }
 db.set(k,failed)
 db.set(d,{...archive,failed:true})
 const restored=await run(7,b+changed.replace('12:00 AM','1:01 PM').replace('Posted','Addendum Posted'))
 const current=await read()
 assert.deepEqual(current.returned,[at(7),at(7)])
 assert.deepEqual(current.listingClocks,['09:07','13:01'])
 const [report]=await detailedCoverage([{...tx40,...current}],Date.parse(at(7)))
 assert.deepEqual(report.sampleWindow.clockSample,{pages:[40],timed:2,conflicts:0})
 assert.match(report.observations[0].clockSha256,/^[a-f0-9]{64}$/)
 assert.doesNotMatch(JSON.stringify(report.observations),/13:01|09:07/)
 assert.deepEqual(await run(8),restored)
})

test('Texas same-day clock disagreements keep the tracker and directory on review across page order',async()=>{
 const a={...page(1,{close:'13:15'}),listingLinks:[href],listingClocks:['13:15']}
 const b={...page(2,{},false),listingLinks:[href],listingClocks:['10:00']}
 const normal=(await batch([a])).jobs[0]
 assert.equal(normal.esbdTime,'13:15')
 const receipt={[normal.key]:'2027-01-15T00:00:00Z'}
 const after=(await batch([{...a,items:[{...a.items[0],close:'13:16'}],listingClocks:['13:16']}],false,receipt)).jobs
 assert.equal(after.length,1)
 const cards=pages=>prepare({tracker:[{...project,choice:'pass'}],blocks:pages.map(p=>({...p,
  ...register([{...item,groups:p.items.length?item.groups:[],close:p.listingClocks[0]}],null,p.checked)}))},new Date(now))
 let key
 for(const rows of [[a,b],[b,a],[a,{...b,failure:'layout'}]]){
  const job=(await batch(rows,false,receipt)).jobs[0]
  assert.equal(job.type,'verify date')
  assert.equal(job.due,null)
  if(!rows[1].failure)assert.equal(job.key,key??=job.key)
  assert.deepEqual(job.deadlineChecks.map(c=>c.esbdTime).sort(),['10:00','13:15'])
  assert.match(deadlineSources(job),/10:00/)
  assert.match(deadlineSources(job),/13:15/)
  const tracked=await batch(rows,true,{[job.key]:'2027-01-15T00:00:00Z'})
  assert.deepEqual(tracked.jobs.map(x=>x.type),['check source'])
  const card=cards(rows).find(r=>r.reportedDates)
  assert.equal(card.phase,'Verify date')
  assert.equal(card.project,undefined)
  assert.deepEqual(card.reportedTimes,['10:00','13:15'])
 }
 const legacy={...b}
 delete legacy.listingClocks
 for(const other of [legacy,{...b,listingClocks:['13:15']}]){
  assert.equal((await batch([a,other])).jobs[0].type,'screen')
 }
 const nonfit={...a,items:[]}
 assert.deepEqual((await batch([nonfit,b],true)).jobs.map(j=>j.type),['check source'])
 assert.deepEqual((await batch([nonfit,b])).jobs,[])
})

test('Texas clocks require a single unambiguous time and a matched projected date',async t=>{
 const {row,run,read,db,k,d}=await texasShard(t)
 for(const clock of ['13:77 PM','TBD','12:30 PM or 1 PM','9:00 AM PST','test@example.com']){
  db.clear()
  await run(0,row('001',id).replace('12:00 PM',clock))
  assert.equal(db.get(d).rows[0][8],'')
  assert.equal((await read()).items[0].close,undefined)
 }
 db.clear()
 const a=row('001',id)
 await run(0,a)
 db.get(k).listingClocks=['11:59']
 await run(1,a)
 assert.deepEqual(fetch.mock.calls.at(-1).arguments[1].headers,{})
 assert.equal((await read()).priorSample,undefined)
 assert.equal((await read()).items[0].close,'12:00')
})

test('a full Texas repair keeps competing non-fit times and exact returns at the path packing limit',async t=>{
 const {db,k,d,at,row,run,read,detailedCoverage,texasRegisterHash}=await texasShard(t)
 const size=v=>Buffer.byteLength(JSON.stringify(v))
 const rows=Array.from({length:53},(_,i)=>row(String(i+1).padStart(3,'0'),'route-'+i+'-reference-'.repeat(4))
  .replace('Drawstring bags',i%4?'Drawstring bags':'Road resurfacing')
  .replace('12:00 PM',i%5?'12:00 PM':i?'TBD':'12:00 AM'))
 const next=rows.with(1,rows[1].replace('route-1','moved-1')).reverse().join('')
 await run(0,rows.join(''))
 const seed=structuredClone(db)
 const repair=async padding=>{
  db.clear()
  for(const [key,value] of structuredClone(seed))db.set(key,value)
  db.get(k).missing={items:[{...item,id:'ABSENT',buyer:'Texas agency 999',missingSince:at(0),
   label:'é'+'x'.repeat(padding)}],overflow:0}
  await run(1,'layout',true)
  await run(2,next)
 }
 await repair(0)
 const probe=await read()
 const {listingLinks,listingClocks,returned,etag,downloaded,previousListed,priorSample,...rest}=probe
 const paths=listingLinks.map(link=>link.slice('https://www.txsmartbuy.gov/esbd/'.length))
 // Leave a few bytes after path packing, without room for either
 // the clock array or a sparse return mask in the original format.
 const padding=114998-size({...rest,esbdPaths:paths})
 assert.ok(padding>0&&padding<95000,padding)
 await repair(padding)
 const restored=await read()
 assert.equal(db.get(d).omitted,0)
 assert.equal(restored.registerSha256,await texasRegisterHash(tx40.key,db.get(d)))
 assert.deepEqual(restored.listingLinks,listingLinks)
 assert.deepEqual(restored.listingClocks,listingClocks)
 assert.equal(restored.listingClocks.at(-1),'00:00')
 assert.equal(restored.listingClocks.at(-6),'')
 assert.equal(restored.missing.items[0].label.length,padding+1)
 const report=async board=>(await detailedCoverage([{...tx40,...board}],Date.parse(board.checked)))[0]
 const summary=await report(restored)
 assert.deepEqual(summary.sampleWindow.clockSample,{pages:[40],timed:43,conflicts:0})
 const [o]=summary.observations
 assert.equal(o.timedFit,31)
 assert.equal(o.recoveredLinks,52)
 assert.equal(o.recoveredFit,38)
 assert.equal(o.clockSha256,(await report(probe)).observations[0].clockSha256)
 const peer={...page(1,{close:'13:00'}),listingClocks:['13:00'],listingLinks:[href]}
 const check=async board=>{
  const pages=[peer,{...tx40,...board}]
  const q=await batch(pages,true)
  assert.equal(q.jobs[0].type,'check source')
  const job=q.jobs.find(j=>j.buyer===item.buyer)
  assert.equal(job.type,'verify date')
  assert.deepEqual(job.deadlineChecks.map(r=>r.esbdTime).sort(),['00:00','13:00'])
  return job.key
 }
 const key=await check(restored)
 const saved=structuredClone(db),packed=db.get(k)
 assert.ok(packed.agencyRows.every(Array.isArray))
 assert.equal(packed.etag,undefined)
 assert.equal(restored.agencyRows,undefined)
 assert.equal(restored.esbdPaths,undefined)
 assert.equal(packed.returnSome[1],'1'.repeat(51)+'01')
 assert.doesNotMatch(JSON.stringify(o),/route-|moved-|agencyRows|returnSome|00:00"/)
 // Failed pages may reference fitted triples. Successful captures
 // must remain literal, and malformed forms cannot renew evidence.
 for(const patch of [{agencyRows:packed.agencyRows.with(1,0)},{registerSha256:null},
   {attempted:at(1)},{listingDays:restored.listingDays},{heldRows:packed.agencyRows},
   {agencyRows:packed.agencyRows.with(0,[id,'053','270230'])}]){
  db.set(k,{...packed,...patch})
  assert.equal((await read()).listingKeys,null)
 }
 for(const patch of [{listingClocks:listingClocks.with(-1,'')},
   {agencyRows:packed.agencyRows.with(-1,[id,'001','270110'])},
   {esbdPaths:paths.with(-1,'other')}]){
  db.set(k,{...packed,...patch})
  db.set(d,saved.get(d))
  await run(3,next)
  const repaired=await read()
  assert.equal((await report(repaired)).observations[0].recoveredLinks,0)
  assert.deepEqual(repaired.listingClocks,listingClocks)
 }
 for(const [name,value] of saved)db.set(name,value)
 await run(3,next)
 const again=await read()
 assert.equal(await check(again),key)
 assert.equal((await report(again)).observations[0].recoveredLinks,52)
 assert.equal((await report(again)).observations[0].recoveredFit,38)
})

test('oversize Texas repairs retain exact clocks, partial returns and review through a later outage',async t=>{
 const {db,k,d,at,row,run,read,detailedCoverage}=await texasShard(t)
 const size=v=>Buffer.byteLength(JSON.stringify(v))
 for(const count of [8,47,4,53,3]){
  db.clear()
  const root=count===3?'notice-'+('long-path-'.repeat(440)):''
  const both=count===8,sparse=count===47||both,tail=count===4
  // No common stem. Long unrelated routes and just one timed non-fit
  // listing, or distinct roots with a long literal common ending.
  const path=i=>both?'p'.repeat(256)+String.fromCharCode(65+i).repeat(1850)+'ref-'+i+'-'+'z'.repeat(256):
   String.fromCharCode(65+i%26).repeat(sparse?410:3300)+'ref-'+i+
   (tail?'-public-notice'.repeat(20):'-'+String.fromCharCode(65+i%26).repeat(56))
  const alert='Postponed road resurfacing '+('é'.repeat(115))
  const rows=Array.from({length:count},(_,i)=>row(String(i+1).padStart(3,'0'),
   sparse||tail?path(i):root+'ref-'+i+'-reference-'.repeat(9))
   .replace('Drawstring bags',i%3?'Drawstring bags':both?alert:'Road resurfacing')
   .replace('12:00 PM',sparse&&i?'TBD':i%3===0?'12:00 AM':i%3===1?'TBD':'11:59 PM'))
  const next=rows.with(1,rows[1].replace('ref-1','new-1')).reverse().join('')
  await run(0,rows.join(''))
  const seed=structuredClone(db)
  const repair=async n=>{
   db.clear()
   for(const pair of structuredClone(seed))db.set(...pair)
   db.get(k).missing={items:[{...item,id:'ABSENT',buyer:'Texas agency 999',missingSince:at(0),
    label:'é'+'x'.repeat(n)}],overflow:0}
   await run(1,'malformed',true)
   await run(2,next)
   return read()
  }
  const normal=await repair(0)
  const {listingLinks,listingDays,listingKeys,listingClocks,previousListed,priorSample,
   etag,downloaded,returned,...rest}=normal
  const esbdPaths=listingLinks.map(link=>link.slice('https://www.txsmartbuy.gov/esbd/'.length))
  const agencyRows=listingKeys.map(([code,buyer])=>[code,buyer.slice(13),'270109'])
  const returnSome=[at(2),'1'.repeat(count-2)+'01']
  const literal={...rest,esbdPaths,agencyRows,listingClocks,returnSome}
  delete literal.listingNotices
  // Allow the retired route to be pruned from the change log.
  // Even without clocks or returns, the short page would lose every link.
  const old=rest.changes.flatMap(c=>c.routes).find(r=>r[2].includes('ref-1-'))
  const padding=115000-size(literal)+size(old)+1+(both?3350:sparse?65:count===3||tail?100:120)
  assert.ok(padding<95000,padding)
  const fixed=await repair(padding)
  const packed=db.get(k)
  assert.deepEqual(fixed.listingClocks,listingClocks)
  assert.deepEqual(fixed.listingLinks,listingLinks)
  assert.deepEqual(fixed.listingDays,listingDays)
  assert.deepEqual(fixed.listingKeys,listingKeys)
  assert.equal(fixed.missing.items[0].label.length,padding+1)
  assert.ok(size(packed)<=115000)
  const peer={...page(1,{close:'13:00'}),listingClocks:['13:00'],listingLinks:[href]}
  const verify=async board=>{
   if(both)assert.deepEqual(board.listingNotices,[[1,alert],[4,alert],[7,alert]])
   for(const pages of [[peer,{...tx40,...board}],[{...tx40,...board},peer]]){
    const q=await batch(pages,true)
    const job=q.jobs.find(j=>j.buyer===item.buyer)
    assert.equal(job.type,'verify date')
    assert.deepEqual(job.deadlineChecks.map(r=>r.esbdTime).sort(),['00:00','13:00'])
    if(both)assert.equal(job.deadlineChecks.find(r=>r.outsideFilter).statusNotice,true)
   }
  }
  await verify(fixed)
  const report=async board=>(await detailedCoverage([{...tx40,...board}],Date.parse(board.checked)))[0].observations[0]
  assert.equal((await report(fixed)).clockSha256,(await report(normal)).clockSha256)
  assert.equal((await report(fixed)).recoveredLinks,count-1)
  assert.equal((await report(fixed)).recoveredFit,fixed.items.length-1)
  const archive=db.get(d)
  const extra='board:status:tx40',evidence=db.get(extra)
  if(both){
   assert.ok(packed.noticeSha)
   assert.equal(packed.listingNotices,undefined)
   assert.equal((await report(fixed)).offFilterNotices,3)
   for(const bad of [null,{...evidence,listingNotices:[[0,alert]]},{...evidence,statusEpoch:[[0,1]]}]){
    db.set(extra,bad)
    assert.equal((await read()).listingNotices,null)
   }
   db.set(extra,evidence)
  }
  assert.ok(packed.heldTimes)
  assert.doesNotMatch(JSON.stringify(await report(fixed)),/long-path|heldTimes|agencyRows|esbdPaths/)
  if(sparse){
   assert.equal(packed.heldTimes,'0'.repeat(count-1)+'1|0000')
   assert.equal((await report(fixed)).timedFit,0)
   for(const heldTimes of ['1|0000','0'.repeat(count)+'|0000','1'.repeat(count)+'|0000',
     packed.heldTimes+'0000',packed.heldTimes.replace('|','2'),packed.heldTimes.replace('|0000','|2400')]){
    db.set(k,{...packed,heldTimes})
    assert.equal((await read()).listingClocks,null)
   }
  }
  if(both){
   const {stem,middles,suffix}=packed.esbdPaths
   assert.equal(stem,'p'.repeat(256))
   assert.equal(suffix,'z'.repeat(256))
   assert.deepEqual(middles.map(p=>stem+p+suffix),esbdPaths)
   for(const esbdPaths of [{stem,middles},{middles,suffix},{stem,suffix},{stem,middles,suffix,heads:middles},
      {stem,middles,suffix:'../'.repeat(15)},{stem:stem+'a',middles,suffix},
      {stem,middles:middles.slice(1),suffix},{stem,middles:middles.with(-1,null),suffix}]){
    db.set(k,{...packed,esbdPaths})
    const bad=await read()
    assert.equal(bad.listingLinks,null)
    assert.equal(bad.listingClocks,null)
   }
  }
  if(tail){
   const {heads,suffix}=packed.esbdPaths
   assert.equal(suffix.length,256)
   for(const esbdPaths of [{heads},{suffix},{heads,suffix,stem:suffix,tails:heads},{heads,suffix:'../'.repeat(20)},
      {heads:heads.slice(1),suffix},{heads:heads.with(0,null),suffix}]){
    db.set(k,{...packed,esbdPaths})
    assert.equal((await read()).listingLinks,null)
   }
  }
  if(root){
   const {stem,tails}=packed.esbdPaths
   assert.equal(stem.length,256)
   for(const esbdPaths of [{tails},{stem},{stem:stem+'a',tails},{stem:'../'.repeat(12),tails},
     {stem,tails:tails.slice(1)},{stem,tails:tails.with(0,null)}]){
    db.set(k,{...packed,esbdPaths})
    const bad=await read()
    assert.equal(bad.listingLinks,null)
    assert.equal(bad.listingClocks,null)
   }
  }
  for(const patch of [{heldTimes:'----'.repeat(count)},{heldTimes:'2460'.repeat(count)},
    {listingClocks},{heldTimes:packed.heldTimes.slice(4)},{registerSha256:null},
    {attempted:at(1)},{agencyRows:packed.agencyRows.with(0,0)}]){
   db.set(k,{...packed,...patch})
   assert.equal((await read()).listingClocks,null)
  }
  const changedPaths=both?{...packed.esbdPaths,middles:packed.esbdPaths.middles.toReversed()}:tail?{...packed.esbdPaths,suffix:'X'.repeat(64)}:
   root?{...packed.esbdPaths,stem:'T'.repeat(60)}:packed.esbdPaths.with(-1,'changed')
  for(const patch of [{heldTimes:packed.heldTimes.slice(0,-4)+'0130'},{esbdPaths:changedPaths},
    ...(sparse?[{heldTimes:'1'+'0'.repeat(count-1)+'|0000'}]:[])]){
   db.set(k,{...packed,...patch})
   db.set(d,archive)
   if(both)db.set(extra,evidence)
   await run(3,next)
   assert.equal((await report(await read())).recoveredLinks,0)
  }
  db.set(k,packed)
  db.set(d,archive)
  if(both){
   db.set(extra,evidence)
   await run(3,next.replaceAll('Postponed','Rescinded'))
   const revised=await read()
   assert.deepEqual(revised.statusEpoch,[1,4,7].map(i=>[i,Date.parse(at(3))]))
   assert.ok(db.get(k).noticeSha)
   assert.equal((await report(revised)).recoveredLinks,count-1)
   assert.equal((await report(revised)).offFilterNotices,3)
   assert.equal((await report(revised)).clockSha256,(await report({...revised,statusEpoch:null})).clockSha256)
   const changed=db.get(extra)
   db.set(extra,evidence)
   assert.equal((await read()).listingNotices,null)
   db.set(extra,changed)
   await run(4,next)
   assert.deepEqual((await read()).statusEpoch,[1,4,7].map(i=>[i,Date.parse(at(4))]))
   // Move only a warning route. Keep its previous link private across
   // split storage and a failed download, then restore the original.
   const moved=next.replace('ref-0','alt-0')
   await run(5,moved)
   const departed=await read()
   assert.deepEqual(departed.statusDepartures,[[id,item.buyer,listingLinks[7],Date.parse(at(5))]])
   assert.ok(db.get(k).noticeSha)
   const split=db.get(extra)
   assert.ok(size(split)<=115000)
   db.set(extra,{...split,statusDepartures:[]})
   assert.equal((await read()).listingNotices,null)
   db.set(extra,split)
   await run(6,'malformed',true)
   assert.deepEqual((await read()).statusDepartures,departed.statusDepartures)
   await run(7,next)
   const returned=await read()
   assert.equal(returned.statusEpoch.find(([i])=>i===7)[1],Date.parse(at(7)))
   assert.deepEqual(returned.statusDepartures,[[id,item.buyer,departed.listingLinks[7],Date.parse(at(7))]])
   assert.equal((await report(returned)).offFilterNotices,3)
   assert.doesNotMatch(JSON.stringify(await report(returned)),/alt-0|statusDepartures/)
   db.set(k,packed)
   db.set(d,archive)
   db.set(extra,evidence)
  }
  await run(3,next)
  assert.equal((await report(await read())).recoveredLinks,count-1)
  fetch.mock.mockImplementationOnce(async()=>new Response(null,{status:503,headers:{'retry-after':'86400'}}))
  await run(4,null,true)
  const failed=await read(),calls=fetch.mock.callCount()
  assert.equal(failed.diagnostic.status,503)
  assert.equal(failed.retryAt,at(7))
  assert.deepEqual(failed.listingClocks,listingClocks)
  assert.deepEqual(failed.listingLinks,listingLinks)
  await run(5,null,true)
  assert.equal(fetch.mock.callCount(),calls)
  await verify(await read())
  await run(7,next)
  assert.equal((await report(await read())).recoveredLinks,count)
  await verify(await read())
  if(both){
   // The oversized board discarded its ETag. After the pressure lifts,
   // re-establish a validator, then revalidate the non-fit midnight.
   db.get(k).missing=null
   await run(8,next)
   assert.equal(db.get(k).etag,'"forty"')
   await run(9,null)
   assert.equal(db.get(k).unchanged,true)
   assert.deepEqual((await read()).listingClocks,listingClocks)
   await verify(await read())
   assert.equal((await report(await read())).recoveredLinks,count)
  }
 }
})

test('Texas verification keeps the conflicting off-filter clock attached to its own evidence',async()=>{
 const a={...page(1,{close:'13:15'}),listingLinks:[href],listingClocks:['13:15']}
 const b={...page(2,{},false),listingClocks:['00:00']}
 const unknown={...page(3,{},false),listingLinks:[href+'-unknown']}
 for(const route of [undefined,'',href+'-other']){
  const copy=route===undefined?b:{...b,listingLinks:[route],failure:'layout'}
  const rows=[a,copy,unknown]
  const [job]=(await batch(rows)).jobs
  assert.equal(job.due,null)
  assert.equal(job.key,(await batch(rows.reverse())).jobs[0].key)
  assert.deepEqual(job.deadlineChecks.filter(x=>x.outsideFilter).map(x=>[x.href,x.esbdTime]).sort(),
   [[route||'','00:00'],[href+'-unknown',undefined]].sort())
  const html=deadlineSources(job)
  assert.equal((html.match(/Outside product filter/g)||[]).length,2)
  assert.equal((html.match(/Detail link unavailable/g)||[]).length,route?0:1)
  assert.match(html,/00:00 \(verify zone\)/)
  assert.equal((html.match(/Last saved copy/g)||[]).length,route===undefined?0:1)
  assert.deepEqual((await batch(rows,true)).jobs.map(j=>j.type),['check source','verify date'])
 }
})

test('a failed off-filter Texas page keeps its only time when the detail disappears',async()=>{
 const fit=page(1)
 const link=href+'-quiet'
 const other={...page(2,{},false),listingLinks:[link],listingClocks:['00:00']}
 const recovered={...other,returned:[other.checked],unchanged:true}
 const [first]=(await batch([fit,recovered])).jobs
 assert.equal(first.type,'screen')
 assert.equal(first.esbdTime,undefined)
 assert.equal(first.deadlineChecks,undefined)
 assert.deepEqual(first.esbdLinks.find(r=>r.href===link),
  {href:link,esbdTime:'00:00',outsideFilter:true,recovered:true})
 const seen={[first.key]:'2027-01-20T00:00:00Z'}
 assert.equal((await batch([recovered,fit],false,seen)).jobs.length,0)
 const held={...recovered,failure:'layout'}
 const [outage]=(await batch([held,fit],false,seen)).jobs
 const details=job=>deadlineSources(job).split('<li>').slice(1).map(s=>s.split('</li>')[0])
 const saved=details(outage)
 assert.equal(saved.length,2)
 assert.match(saved.find(s=>s.includes('-quiet')),/00:00 \(verify zone\).*Outside product filter.*Previously rechecked.*Last saved copy/)
 assert.doesNotMatch(saved.find(s=>!s.includes('-quiet')),/00:00|rechecked|Last saved copy/)
 seen[outage.key]='2027-01-20T00:00:00Z'
 // An old or pressure-limited register may preserve a time without a
 // route. Even a leftover positional stamp cannot restore the link.
 const missing={...held,listingLinks:['']}
 const [lost]=(await batch([fit,missing],false,seen)).jobs
 assert.equal(lost.esbdTime,undefined)
 assert.deepEqual(lost.esbdLinks,[{href}])
 assert.deepEqual(lost.esbdUnlinked,[{outsideFilter:true,esbdTime:'00:00',retained:true}])
 const row=details(lost).find(s=>s.includes('00:00'))
 assert.match(row,/Detail link unavailable.*Outside product filter.*Last saved copy/)
 assert.doesNotMatch(row,/href=|rechecked/)
 assert.equal(lost.key,(await batch([missing,fit])).jobs[0].key)
 const changed=page(1,{rev:'Updated item description'})
 assert.notEqual((await batch([missing,changed])).jobs[0].key,lost.key)
 const [restored]=(await batch([changed,recovered])).jobs
 assert.match(details(restored).find(s=>s.includes('-quiet')),/00:00.*Listing rechecked after an interruption/)
 assert.doesNotMatch(deadlineSources(restored),/Last saved copy|unavailable/)
 assert.equal((await batch([missing])).jobs.length,0)
})

test('one Texas URL can have a retained off-filter time and a different current screen',async()=>{
 const current={...page(1),listingLinks:[href],unchanged:true}
 const older={...page(2,{},false),listingLinks:[href],listingClocks:['14:30'],failure:'layout'}
 const [job]=(await batch([current,older])).jobs
 assert.equal(job.esbdTime,undefined)
 const rows=deadlineSources(job).split('<li>').slice(1)
 assert.equal(rows.length,2)
 assert.match(rows.find(s=>s.includes('14:30')),/Outside product filter.*Last saved copy/)
 assert.doesNotMatch(rows.find(s=>!s.includes('14:30')),/Outside product filter|Last saved copy/)
 const timed={...current,items:[{...item,close:'10:00'}],listingClocks:['10:00'],returned:[current.checked]}
 const [dispute]=(await batch([older,timed])).jobs
 assert.equal(dispute.due,null)
 assert.equal(dispute.type,'verify date')
 const checks=deadlineSources(dispute).split('<li>').slice(1)
 assert.match(checks.find(s=>s.includes('10:00')),/Listing rechecked after an interruption/)
 assert.doesNotMatch(checks.find(s=>s.includes('14:30')),/rechecked/)
 assert.deepEqual((await batch([older,timed],true)).jobs.map(j=>j.type),['check source','verify date'])
})

test('Texas route annotations never render other origins, raw fields or unverified times',()=>{
 const bad={esbdTime:'17:60<img>',recovered:'yes',outsideFilter:true}
 const html=deadlineSources({feed:'tx',esbdLinks:[{href},{...bad,href:'https://other.test/invalid'}],
  esbdUnlinked:[{...bad,href:'https://other.test/injected'}]})
 assert.doesNotMatch(html,/other\.test|17:60|<img>|rechecked/)
 assert.match(html,/Detail link unavailable.*Outside product filter/)
 assert.equal(html.match(/href=/g).length,1)
})

test('a retained Texas fit cannot lend its time to a current untimed copy',async()=>{
 const stale={...page(1,{close:'16:00'}),listingLinks:[href],listingClocks:['16:00'],failure:'layout'}
 const plain=page(2)
 for(const rows of [[stale],[plain,stale],[stale,plain]]){
  const [job]=(await batch(rows)).jobs
  assert.equal(job.esbdTime,undefined)
  assert.match(deadlineSources(job),/16:00 \(verify zone\).*Last saved copy/)
 }
 const exact={...page(2,{close:'16:00'}),listingLinks:[href],listingClocks:['16:00']}
 const [confirmed]=(await batch([stale,exact])).jobs
 assert.equal(confirmed.esbdTime,'16:00')
 assert.equal((await batch([stale,{...exact,items:[]}])).jobs[0].esbdTime,undefined)
 const other={...exact,items:[{...item,href:href+'-different',close:'16:00'}],listingLinks:[href+'-different']}
 assert.equal((await batch([stale,other])).jobs[0].esbdTime,undefined)
})

test('a current Texas clock on the same route must match the displayed screen revision',async()=>{
 const timed=(n,patch={})=>({...page(n,{close:'16:00',...patch}),listingLinks:[href],listingClocks:['16:00']})
 const retained={...timed(1),failure:'layout'}
 for(const patch of [{label:'Paper bags'},{groups:['Other']},{posted:'2026-12-09'},{rev:'Updated'}]){
  const other=timed(2,patch)
  other.returned=[other.checked]
  for(const pages of [[retained,other],[other,retained]]){
   const [job]=(await batch(pages)).jobs
   assert.equal(job.esbdTime,undefined)
   assert.equal(job.type,'screen')
   assert.equal(job.esbdVariation,'details')
   const parts=deadlineSources(job).split('<li>').slice(1)
   assert.equal(parts.length,2)
   assert.match(parts.find(s=>s.includes('Listing rechecked')),/16:00 .*Different listing details/)
   assert.doesNotMatch(parts.find(s=>s.includes('Last saved copy')),/Different listing details|rechecked/)
  }
  const [exact]=(await batch([retained,other,timed(3)])).jobs
  assert.equal(exact.esbdTime,'16:00')
 }
})

test('different Texas screens keep separate refresh notes without clocks or detail links',async()=>{
 const stale={...page(1),failure:'layout'}
 const changed=page(2,{rev:'Updated'})
 const lost={...page(3,{},false),failure:'layout',listingLinks:[''],listingClocks:['00:00']}
 for(const pages of [[stale,changed],[changed,stale],[lost,stale,changed]]){
  const [job]=(await batch(pages)).jobs
  const parts=deadlineSources(job).split('<li>').slice(1)
  assert.equal(parts.length,pages.length)
  assert.match(parts.find(s=>s.includes('Different listing details')),/href=/)
  assert.doesNotMatch(parts.find(s=>s.includes('Different listing details')),/Last saved copy|00:00/)
  assert.match(parts.find(s=>s.includes('href=')&&!s.includes('Different listing details')),/Last saved copy/)
  if(pages.includes(lost))assert.match(parts.find(s=>s.includes('unavailable')),/00:00 .*Outside product filter.*Last saved copy/)
 }
})

test('Texas date review identifies the changed screen without exposing revision text',async()=>{
 const a={...page(1),failure:'layout'}
 const b=page(2,{due:'2027-01-10',rev:'internal <revision>'})
 const recovered={...b,listingLinks:[href],returnAll:b.checked}
 const [job]=(await batch([recovered,a])).jobs
 assert.equal(job.due,null)
 assert.equal(job.type,'verify date')
 const html=deadlineSources(job)
 assert.match(html,/Jan 10, 2027.*Different listing details.*Listing rechecked/)
 assert.doesNotMatch(html,/internal|revision/)
 assert.equal(job.deadlineChecks.filter(r=>r.differentDetails).length,1)
 assert.equal(job.deadlineChecks.find(r=>r.retained).differentDetails,undefined)
})

test('a Texas decision retains its own evidence after all matches and review receipts leave the queue',async()=>{
 const a={...page(1,{close:'10:00'},false),listingLinks:[href],listingClocks:['10:00'],unchanged:true}
 const b={...page(2,{},false),listingLinks:[''],listingClocks:['00:00'],failure:'layout'}
 const unrelated={...page(3,{buyer:'Texas agency 002'},false),listingLinks:[href+'-other'],listingClocks:['16:00']}
 const returned={...a,returnAll:a.checked}
 const lost={...b,returned:[b.checked]}
 const first=await batch([returned,lost,unrelated],true)
 assert.deepEqual(first.jobs.map(j=>j.type),['check source'])
 const job=first.jobs[0]
 assert.equal(job.due,project.due)
 assert.equal(job.project,project.id)
 assert.equal(job.esbdReview.length,2)
 const html=deadlineSources(job)
 assert.match(html,/Verify Texas agency and deadline/)
 const parts=html.split('<li>').slice(1).map(s=>s.split('</li>')[0])
 assert.match(parts.find(s=>s.includes('10:00')),/TEST123.*Texas agency 001.*10:00 .*Outside product filter.*Listing rechecked/)
 assert.match(parts.find(s=>s.includes('00:00')),/00:00 .*Outside product filter.*Last saved copy.*Detail link unavailable/)
 assert.doesNotMatch(parts.find(s=>s.includes('00:00')),/href=|rechecked/)
 assert.doesNotMatch(html,/16:00|agency 002|other/)
 assert.deepEqual((await batch([unrelated,lost,returned],true)).jobs[0],job)
 const [cleared]=(await batch([returned,{...lost,listingClocks:['10:00']}],true)).jobs
 assert.equal(cleared.type,'prepare')
 assert.equal(cleared.esbdReview,undefined)
 assert.equal(deadlineSources(cleared),'')
 assert.equal((await batch([returned,lost])).jobs.length,0)
 assert.doesNotMatch(JSON.stringify(combine([returned,lost],Date.parse(now),true)),/TEST123|Texas agency 001/)
})

test('a dismissed Texas screening does not hide the decision evidence or expose raw revisions',async()=>{
 const a=page(1,{rev:'unpublished revision',close:'16:00'})
 const b={...page(2,{},false),listingLinks:[href],listingClocks:['10:00'],failure:'layout'}
 const [screen]=(await batch([a,b])).jobs
 const {jobs}=await batch([a,b],true,{[screen.key]:'2027-01-02T00:00:00Z'})
 assert.deepEqual(jobs.map(j=>j.type),['check source'])
 assert.doesNotMatch(JSON.stringify(jobs[0]),/unpublished revision|Drawstring bags|Institutional bags/)
 assert.equal(jobs[0].esbdReview.length,2)
 const rows=deadlineSources(jobs[0]).split('<li>').slice(1)
 assert.match(rows.find(r=>r.includes('10:00')),/Outside product filter.*Last saved copy/)
 assert.doesNotMatch(rows.find(r=>r.includes('16:00')),/Outside product filter|Last saved copy/)
 const bad={id:'<img>',buyer:'<tag>',href:'https://other.test/',esbdTime:'18:66',recovered:true,feed:'gc'}
 const review=deadlineSources({...jobs[0],esbdReview:[bad]})
 assert.match(review,/&lt;img&gt;.*&lt;tag&gt;.*Detail link unavailable/)
 assert.doesNotMatch(review,/other\.test|href=|<img>|<tag>|18:66|rechecked/)
})

const removedPage=(n,patch={})=>({
 ...page(n),read:0,listingKeys:[],listingDays:[],items:[],
 missing:{items:[{...item,close:'10:00',missingSince:now,...patch}]}
})
test('a missing Texas time is historical even when a project takes the heading link',async()=>{
 for(const tracked of [false,true]){
  const gone=removedPage(1)
  const job=(await batch([gone],tracked)).jobs.find(j=>j.type==='missing')
  assert.equal(job.esbdTime,undefined)
  assert.equal(job.project,tracked?project.id:undefined)
  const html=deadlineSources(job)
  assert.match(html,/Check prior Texas listing/)
  assert.match(html,/TEST123.*Jan 9, 2027.*10:00 .*Prior listing/)
  assert.doesNotMatch(html,/rechecked|Outside product filter/)
  const seen={[job.key]:'2027-01-20T00:00:00Z'}
  assert.ok(!(await batch([gone],tracked,seen)).jobs.some(j=>j.type==='missing'))
  const next=(await batch([removedPage(1,{close:'00:00'})],tracked,seen)).jobs.find(j=>j.type==='missing')
  assert.match(deadlineSources(next),/00:00 .*Prior listing/)
  assert.doesNotMatch(deadlineSources(next),/10:00/)
 }
})

test('a missing fit keeps off-filter returns separate through link loss, revalidation and a new screen',async()=>{
 const gone=removedPage(1,{rev:'private revision'})
 const other={...page(2,{due:'2027-01-12'},false),listingLinks:[href+'-quiet'],listingClocks:['00:00']}
 const restored={...other,returnAll:other.checked,unchanged:true}
 const unrelated={...page(3,{buyer:'Texas agency 002'},false),listingLinks:[href],listingClocks:['19:30']}
 const seen={},until='2027-01-20T00:00:00Z'
 const [initial]=(await batch([gone])).jobs
 seen[initial.key]=until
 for(const copy of [other,restored,{...restored,failure:'layout'},{...restored,listingLinks:[''],failure:'layout'}]){
  const pages=[copy,unrelated,gone]
  const out=await batch(pages,false,seen)
  assert.equal(out.jobs.length,1)
  const [job]=out.jobs
  assert.equal(job.type,'missing')
  assert.equal(job.esbdTime,undefined)
  assert.deepEqual((await batch(pages.reverse())).jobs,[job])
  const html=deadlineSources(job)
  const rows=html.split('<li>').slice(1).map(r=>r.split('</li>')[0])
  assert.equal(rows.length,2)
  assert.match(rows[0],/Jan 9, 2027.*10:00 .*Prior listing/)
  assert.doesNotMatch(rows[0],/Outside product filter|rechecked|Last saved copy/)
  assert.match(rows[1],/Jan 12, 2027.*00:00 .*Outside product filter/)
  assert.equal(rows[1].includes('Last saved copy'),!!copy.failure)
  assert.equal(rows[1].includes('rechecked'),!!(copy.returnAll&&copy.listingLinks[0]))
  assert.equal(rows[1].includes('Detail link unavailable'),!copy.listingLinks[0])
  assert.doesNotMatch(JSON.stringify(job),/19:30|agency 002|private revision/)
  seen[job.key]=until
  assert.equal((await batch([gone,copy],false,seen)).jobs.length,0)
 }
 const {jobs}=await batch([gone,restored],true,seen)
 assert.deepEqual(jobs.map(j=>j.type),['check source'])
 assert.doesNotMatch(deadlineSources(jobs[0]),/10:00|Prior listing/)
 const current=page(4,{rev:'New description',close:'15:00'})
 const [active]=(await batch([gone,restored,current],false,seen)).jobs
 assert.equal(active.type,'verify date')
 assert.equal(active.due,null)
 assert.doesNotMatch(deadlineSources(active),/10:00|Prior listing/)
 assert.match(deadlineSources(active),/15:00/)
})

test('several historic Texas pages yield a single order-independent review with no current deadline inference',async()=>{
 const a=removedPage(1),b=removedPage(2,{missingSince:'2026-12-27T12:00:00.000Z',href:href+'-old',close:'12:00'})
 const [first]=(await batch([a,b])).jobs
 assert.deepEqual((await batch([b,a,a])).jobs,[first])
 assert.equal(first.esbdTime,undefined)
 assert.equal(deadlineSources(first).match(/Prior listing/g).length,2)
 assert.match(deadlineSources(first),/TEST123-old.*12:00/)
 const seen={[first.key]:'2027-01-20T00:00:00Z'}
 assert.equal((await batch([a,b],false,seen)).jobs.length,0)
 assert.equal((await batch([a,removedPage(2,{...b.missing.items[0],rev:'Updated'})],false,seen)).jobs.length,1)
})

test('an elapsed Texas fit supersedes its own absence without dismissing a decision or a different buyer',async()=>{
 const gone=removedPage(1),ended=page(2,{due:'2026-12-26',close:'11:00',href:href+'-final'})
 const sibling=removedPage(3,{buyer:'Texas agency 002'})
 const [other]=(await batch([sibling])).jobs
 const [prior]=(await batch([gone])).jobs
 assert.equal(prior.key,'1e0591580ad3379acb737ac3')
 for(const pages of [[gone,ended],[ended,gone]]){
  const result=await batch(pages)
  assert.equal(result.past,1)
  assert.deepEqual(result.jobs,[])
  assert.deepEqual((await batch([...pages,sibling])).jobs,[other])
  const held=await batch(pages,true)
  assert.deepEqual(held.jobs.map(j=>j.type),['check source'])
  assert.equal(held.jobs[0].due,project.due)
  assert.match(deadlineSources(held.jobs[0]),/Dec 26, 2026.*11:00.*Date passed/)
  assert.doesNotMatch(deadlineSources(held.jobs[0]),/10:00|Prior listing/)
  const passed=await plan(combine(pages,Date.parse(now)),{records:[]},[{...decision,choice:'pass'}],[project],now)
  assert.deepEqual(passed.jobs,[])
 }
 // Removing the current page from this projection must not destroy history.
 assert.deepEqual((await batch([gone])).jobs,[prior])
})

test('failed elapsed Texas pages keep independent fit and off-filter evidence until a fit refreshes',async()=>{
 const gone=removedPage(1)
 const due='2026-12-26'
 const current=page(2,{due,close:'12:00',rev:'private revision'})
 const quiet={...page(3,{due},false),listingLinks:[''],listingClocks:['00:00'],failure:'layout'}
 const saved={...current,failure:'transient'}
 const later={...page(4,{due},false),listingLinks:[href+'-quiet'],listingClocks:['19:00']}
 const pages=[gone,saved,quiet,later]
 const [old]=(await batch([gone,quiet,later])).jobs
 const seen={[old.key]:'2027-01-20T00:00:00Z'}
 const out=await batch(pages,false,seen)
 assert.equal(out.jobs.length,1)
 const [job]=out.jobs
 assert.equal(job.type,'missing')
 assert.equal(job.esbdTime,undefined)
 assert.deepEqual((await batch([...pages].reverse())).jobs,[job])
 assert.doesNotMatch(JSON.stringify(job),/private revision/)
 const rows=deadlineSources(job).split('<li>').slice(1).map(r=>r.split('</li>')[0])
 assert.equal(rows.length,4)
 assert.match(rows[0],/10:00 .*Prior listing/)
 assert.doesNotMatch(rows[0],/Date passed|Last saved copy/)
 const match=t=>rows.find(row=>row.includes(t))
 assert.match(match('12:00'),/Last saved copy.*Date passed/)
 assert.doesNotMatch(match('12:00'),/Outside product filter/)
 assert.match(match('00:00'),/Outside product filter.*Last saved copy.*Detail link unavailable.*Date passed/)
 assert.match(match('19:00'),/Outside product filter.*Date passed/)
 assert.doesNotMatch(match('19:00'),/Last saved copy/)
 seen[job.key]=seen[old.key]
 assert.equal((await batch(pages,false,seen)).jobs.length,0)
 const changed={...saved,items:[{...saved.items[0],rev:'new revision'}]}
 assert.equal((await batch([gone,changed,quiet,later],false,seen)).jobs.length,1)
 assert.deepEqual((await batch(pages,true,seen)).jobs.map(j=>j.type),['check source'])
 assert.equal((await batch([gone,quiet,current,later,saved])).jobs.length,0)
 // A nonelapsed or unknown observation still belongs to the active dispute.
 for(const date of [item.due,'']){
  const active={...later,listingDays:[date]}
  for(const fit of [current,saved]){
   const result=await batch([gone,quiet,fit,active],false,seen)
   assert.deepEqual(result.jobs.map(j=>j.type),['verify date'])
   assert.equal(result.jobs[0].due,null)
   assert.doesNotMatch(deadlineSources(result.jobs[0]),/Prior listing|10:00/)
  }
 }
})

test('Texas work and the directory keep the same closing day through Eastern midnight',async()=>{
 for(const [due,end] of [['2026-12-27','2026-12-28T06:00:00.000Z'],['2027-07-09','2027-07-10T05:00:00.000Z']]){
  const instant=Date.parse(end),before=new Date(instant-1).toISOString()
  const active={...page(1,{due,close:'00:00'}),checked:before,attempted:before}
  const quiet={...page(2,{due},false),listingLinks:[href+'-other'],listingClocks:['23:59'],checked:before,attempted:before}
  const gone=removedPage(3,{due,missingSince:before})
  const run=(list,at)=>plan(combine(list,Date.parse(at)),{records:[]},[],[],at)
  const cards=at=>prepare({tracker:[],blocks:[{...active,...register(active.items,null,before)}]},new Date(at))
  assert.equal(cards(before)[0].phase,'Due today')
  assert.equal(cards(end)[0].phase,'Expired')
  for(const [list,type] of [[[active],'screen'],[[gone],'missing'],[[active,quiet,gone],'verify date']]){
   const result=await run(list,before)
   assert.equal(result.day,end.slice(0,10))
   assert.deepEqual(result.jobs.map(j=>j.type),[type])
   assert.doesNotMatch(deadlineSources(result.jobs[0]),/Date passed/)
   assert.deepEqual((await run(list,end)).jobs,[])
  }
  const tracked={...project,due:due+'T23:59'}
  assert.deepEqual((await plan(combine([active],instant-1),{records:[]},[decision],[tracked],before)).jobs,[])
 }
})

test('a conditional Texas refresh cannot drop a missing listing an hour ahead of the directory',async()=>{
 const {refresh}=await import('../src/network.js')
 const {retain}=await import('../src/backlog.js')
 const due='2026-12-27',checked='2026-12-28T04:59:00.000Z'
 const prior={...removedPage(1,{due,missingSince:checked}),checked,attempted:checked,downloaded:checked,etag:'"one"'}
 const cached=async(prev,at)=>{
  const next=await refresh(slots.find(b=>b.key==='tx'),prev,at,async(url,{headers})=>{
   assert.equal(headers['If-None-Match'],prior.etag)
   return new Response(null,{status:304})
  })
  assert.equal(next.unchanged,true)
  return next
 }
 const at='2026-12-28T05:47:00.000Z'
 // The default calendar remains Eastern on other sources.
 assert.deepEqual(retain(prior.missing,prior,prior,at).items,[])
 const stillDue=await cached(prior,at)
 assert.deepEqual(stillDue.missing.items,prior.missing.items)
 const expired=await cached(stillDue,'2026-12-28T06:47:00.000Z')
 assert.deepEqual(expired.missing.items,[])
})

test('tied Texas agencies keep their queue order and digest as search pages move',async()=>{
 const gone=removedPage(1)
 const saved={...page(2,{due:'2026-12-25',close:'01:15'}),failure:'layout'}
 const quiet={...page(3,{due:'2026-12-25'},false),listingLinks:[''],listingClocks:['00:00']}
 const other={buyer:'Texas agency 002'}
 for(const pages of [[gone,saved,quiet,removedPage(4,other)],[page(1),page(2,other)]]){
  const original=await batch(pages)
  assert.equal(original.total,2)
  const [first,second]=original.jobs
  assert.equal(first.buyer,item.buyer)
  assert.equal(second.buyer,other.buyer)
  const seen={[first.key]:'2027-01-20T00:00:00Z'}
  for(const order of [[...pages].reverse(),[pages.at(-1),...pages.slice(0,-1)]]){
   const moved=await batch(order)
   assert.deepEqual(moved.jobs,original.jobs)
   assert.equal(moved.digest,original.digest)
   assert.deepEqual((await batch(order,false,seen)).jobs,[second])
  }
 }
})

test('simultaneous Texas postings use the newer whole screen without carrying its predecessor time',async()=>{
 const checked='2026-12-27T16:50:00.000Z'
 const version=(n,patch)=>({...page(n,patch),checked,attempted:checked,initial:false,stale:false,
  listingClocks:[patch.close||''],listingLinks:[href]})
 const earlier=version(1,{label:'Bags',close:'09:30'})
 const latest=version(2,{label:'Printed bags',posted:'2026-12-13'})
 const intermediate=version(3,{label:'Mail bags',posted:'2026-12-12',close:'09:30'})
 const previous=(await batch([earlier,intermediate])).jobs[0]
 const seen={[previous.key]:'2027-01-11T00:00:00Z'}
 for(const copy of [latest,version(2,{posted:'2026-12-13',label:'Bags'})]){
  let key
  for(const rows of [[earlier,copy,intermediate],[intermediate,earlier,copy],[copy,intermediate,earlier]]){
   const q=await batch(rows,false,seen)
   assert.equal(q.total,1)
   const [job]=q.jobs
   assert.equal(job.label,copy.items[0].label)
   assert.equal(job.esbdTime,undefined)
   assert.equal(job.type,'screen')
   assert.equal(job.esbdLinks.filter(x=>x.esbdTime==='09:30'&&x.differentDetails).length,2)
   key??=job.key
   assert.equal(job.key,key)
   const cards=directory(rows)
   assert.equal(cards.length,1)
   assert.equal(cards[0].label,job.label)
   assert.equal(cards[0].posted,'2026-12-13')
   assert.equal(cards[0].esbdTime,undefined)
   assert.equal((await batch(rows,false,{[key]:seen[previous.key]})).total,0)
  }
 }
 const timed=version(3,{posted:'2026-12-13',label:'Printed bags',close:'09:30'})
 for(const rows of [[latest,timed],[timed,latest]]){
  assert.equal((await batch(rows)).jobs[0].esbdTime,'09:30')
  assert.equal(directory(rows)[0].esbdTime,'09:30')
 }
 for(const posted of ['','2026-11-31','2026-12-28','2027-01-10']){
  const rows=[version(1,{posted,label:'A',close:'09:30'}),latest]
  assert.equal((await batch(rows)).jobs[0].label,'Printed bags')
  assert.equal(directory(rows)[0].label,'Printed bags')
 }
 const conflict=[earlier,latest,version(3,{posted:'2026-12-15',close:'12:00'})]
 assert.equal((await batch(conflict)).jobs[0].type,'verify date')
 assert.deepEqual(directory(conflict)[0].reportedTimes,['09:30','12:00'])
})

test('a returned regional alias cannot restore a moved Texas decision until its dates agree',async()=>{
 const code='MAIN2729',buyer='Texas agency E0920',url='https://www.txsmartbuy.gov/esbd/'+code
 const owner={...project,code,agency:'Region 7 ESC',url:'https://example.org/esc',links:[{url}]}
 const make=(n,due,returned=false)=>{
  const r=page(n,{id:code,buyer,due,href:url,close:n===1?'':'09:30'})
  return {...r,listingKeys:[[code,buyer]],listingLinks:[url],initial:false,stale:false,
   ...(returned?{returned:[r.checked]}:{})}
 }
 const moved=make(1,'2027-01-12'),back=make(2,item.due,true)
 const view=(pages,receipts={})=>plan(combine(pages,Date.parse(now)),{records:[]},[decision],[owner],now,receipts)
 for(const pages of [[moved,back],[back,moved]]){
  const q=await view(pages)
  const job=q.jobs.find(j=>j.type==='verify date')
  assert.equal(job.due,null)
  assert.equal(job.project,undefined)
  assert.deepEqual(q.jobs.map(j=>j.type),['check source','verify date'])
  const seen=await view(pages,{[job.key]:'2027-01-20T00:00:00Z'})
  assert.deepEqual(seen.jobs.map(j=>j.type),['check source'])
  assert.deepEqual(seen.jobs[0],q.jobs[0])
  for(const choice of ['produce','pass']){
   const rows=directory(pages,[{...owner,choice}])
   const tracked=rows.find(r=>r.project)
   assert.equal(tracked.due,item.due)
   assert.equal(tracked.phase,choice==='pass'?'Open':'Verify date')
   const copy=rows.find(r=>!r.project)
   assert.equal(copy.esbdTime,undefined)
   assert.deepEqual(copy.reportedDates,[item.due,'2027-01-12'])
  }
 }
 assert.ok((await view([moved])).jobs.every(j=>j.type!=='prepare'))
 assert.deepEqual((await view([back])).jobs.map(j=>j.type),['prepare'])
})

test('an ESBD status notice survives a newer timed screen without receiving its clock',async()=>{
 const stamp='2026-12-27T16:50:00.000Z'
 const make=(n,patch,checked=stamp)=>{
  const b=page(n,patch)
  return {...b,checked,attempted:checked,initial:false,stale:false,
   listingLinks:[b.items[0].href],listingClocks:[patch.close||'']}
 }
 const timed=make(1,{close:'09:30',posted:'2026-12-13'})
 const blank=make(3,{posted:'2026-12-12'})
 const ordinary=await batch([timed,blank])
 assert.equal(ordinary.jobs[0].esbdTime,'09:30')
 const receipt=key=>({[key]:'2027-01-11T00:00:00Z'})
 for(const link of [href,href+'-B']){
  for(const at of [stamp,'2026-12-27T15:50:00.000Z']){
   const notice=make(2,{label:'Postponed bags',href:link},at)
   let key
   for(const rows of [[timed,notice,blank],[notice,blank,timed],[blank,timed,notice]]){
    const q=await batch(rows,false,receipt(ordinary.jobs[0].key))
    assert.equal(q.total,1)
    const [job]=q.jobs
    assert.equal(job.type,'verify date')
    assert.equal(job.esbdTime,undefined)
    assert.match(job.note,/issuer status/)
    assert.deepEqual(job.esbdLinks.filter(r=>r.statusNotice).map(r=>[r.href,r.esbdTime]),[[link,undefined]])
    assert.match(deadlineSources(job),/Verify issuer status/)
    key??=job.key
    assert.equal(job.key,key)
    assert.equal((await batch(rows,false,receipt(key))).total,0)
    const cards=directory(rows)
    assert.equal(cards.length,link===href?1:2)
    for(const card of cards){
     assert.equal(card.phase,'Verify date')
     assert.equal(card.esbdTime,undefined)
     assert.match(texasSummary(card),/ESBD p\. 2[^/]*Verify issuer status[^/]*Time unavailable/)
     assert.equal(card.texasReview.filter(r=>r.statusNotice).length,1)
    }
    assert.doesNotMatch(noticeCSV(cards),/esbdTime/)
    const tracked=await batch(rows,true,receipt(key))
    assert.deepEqual(tracked.jobs.map(j=>j.type),['check source'])
    assert.match(deadlineSources(tracked.jobs[0]),/Verify issuer status/)
    const linked=directory(rows,[{...project,choice:'produce'}])
    assert.equal(linked.length,1)
    assert.equal(linked[0].project,project.id)
    assert.equal(linked[0].phase,'Verify date')
    assert.equal(linked[0].due,item.due)
    assert.match(texasSummary(linked[0]),/Verify issuer status/)
    assert.equal(directory(rows,[{...project,choice:'pass'}])[0].status,'Passed')
    assert.equal(directory(rows,[{...project,stage:'Canceled'}])[0].phase,'Removed')
   }
   assert.equal((await batch([timed,blank],false,receipt(key))).jobs[0].esbdTime,'09:30')
  }
 }
 assert.equal((await batch([timed,blank],true)).jobs[0].type,'prepare')
})

test('Texas status holds stay on the exact buyer, preserve clock disputes and never follow a removal',async()=>{
 const url=href+'-B'
 const alert=page(2,{label:'Change Order Notice - Withdrawn bags',href:url,close:'09:00'})
 const current=page(1,{close:'12:00'})
 const other=page(3,{buyer:'Texas agency 002',close:'13:00'})
 const rows=[current,other,alert]
 const result=await batch(rows)
 const clean=result.jobs.find(j=>j.buyer===other.items[0].buyer)
 assert.equal(clean.type,'screen')
 assert.equal(clean.esbdTime,'13:00')
 const held=result.jobs.find(j=>j.buyer===item.buyer)
 assert.equal(held.due,null)
 assert.equal(held.deadlineChecks.find(r=>r.statusNotice).esbdTime,'09:00')
 for(const tracker of [[],[{...project,choice:'produce'}]]){
  const cards=directory(rows,tracker)
  for(const card of cards.filter(r=>r.buyer===item.buyer)){
   assert.equal(card.phase,'Verify date')
   assert.equal(card.texasReview.filter(r=>r.statusNotice).length,1)
   assert.ok(noticeSearch(url+' withdrawn')(card))
   assert.match(texasReviewHTML(card),/Verify issuer status/)
  }
  assert.equal(cards.find(r=>r.buyer===other.items[0].buyer).texasReview,undefined)
 }
 const solo=page(2,{label:'Rescheduled bags',href:url,close:'09:00'})
 const only=(await batch([solo])).jobs[0]
 assert.equal(only.type,'verify date')
 assert.equal(only.esbdTime,undefined)
 const owner={...project,choice:'produce'}
 const card=directory([solo,page(1)],[owner])[0]
 assert.equal(card.texasReview.filter(r=>r.statusNotice).length,1)
 const gone=register([],register(solo.items,null,solo.checked),now)
 const active={...current,...register(current.items,null,now)}
 const back=prepare({blocks:[active,{...solo,...gone}],tracker:[owner]},new Date(now))
 assert.equal(back.find(r=>r.project).phase,'Open')
})

test('an off-filter status round trip cannot inherit the prior screen or missing receipt',async t=>{
 const {db,k,at,row,run,read}=await texasShard(t)
 const original=row('001',id).replace('Drawstring bags','Road resurfacing').replace('12:00 PM','TBD')
 const other=row('002',id+'-other').replace('Drawstring bags','Road resurfacing')
 const seen=new Set(),priorKeys=[]
 const step=async(n,label,changed=true)=>{
  const body=original.replace('Road resurfacing',label||'Road resurfacing')
  await run(n,label===null?null:n%2?other+body:body+other)
  const b={...tx40,...await read()}
  const timed={...page(1,{close:'09:00'}),checked:at(n),attempted:at(n)}
  const missing={...timed,items:[],read:0,listingKeys:[],listingDays:[],
   missing:{items:[{...item,missingSince:at(0)}]}}
  const held=!!b.listingNotices
  const check=async(peer,receipts={})=>plan(combine([b,peer],Date.parse(at(n))),{records:[]},[],[],at(n),receipts)
  const keys=[]
  for(const peer of [timed,missing]){
   const [job]=(await check(peer)).jobs
   assert.equal(job.type,peer===missing?'missing':held?'verify date':'screen')
   assert.doesNotMatch(JSON.stringify(job),/resurfacing|noticeSha|statusEpoch/)
   keys.push(job.key)
   if(changed){
    assert.ok(!seen.has(job.key),'stale '+job.type+' receipt at step '+n)
    assert.equal((await check(peer,Object.fromEntries([...seen].map(key=>[key,'2027-01-10T00:00:00Z'])))).total,1)
   }
   seen.add(job.key)
  }
  if(!changed)assert.deepEqual(keys,priorKeys.at(-1))
  priorKeys.push(keys)
  assert.equal(db.get(k).items.length,0)
 }
 await step(0,'Road resurfacing')
 await step(1,'Postponed road resurfacing')
 await step(2,'Postponed road resurfacing again')
 await step(3,'Postponed road resurfacing')
 await step(4,null,false)
 await step(5,'Road resurfacing')
 await step(6,'Road resurfacing',false)
 await step(7,null,false)
})

test('two overlapping off-filter warnings cannot revive receipts when the later page drops and relists the same title',async t=>{
 const {at,row,run,read}=await texasShard(t)
 const off=(code,agency='001')=>row(agency,code).replace('Drawstring bags','Road resurfacing').replace('12:00 PM','TBD')
 const other=off('unrelated','002')
 const alert='Postponed road resurfacing'
 const seen=new Map()
 const observe=async(n,title,repeat=false)=>{
  await run(n,title===null?null:other+(title?off(id).replace('Road resurfacing',title):''))
  const time=at(n),later={...tx40,...await read()}
  const older={...page(2,{},false),listingLinks:[href],listingNotices:[[0,alert]],
   statusEpoch:[[0,Date.parse(at(0))]],checked:time,attempted:time}
  const timed={...page(1,{close:'09:00'}),checked:time,attempted:time}
  const missing={...timed,items:[],read:0,listingKeys:[],listingDays:[],
   missing:{items:[{...item,missingSince:at(0)}]}}
  for(const peer of [timed,missing]){
   const type=peer===timed?'verify date':'missing'
   const pages=[older,later,peer]
   const check=async(boards,receipts={})=>plan(combine(boards,Date.parse(time)),{records:[]},[],[],time,receipts)
   const {jobs:[job],total}=await check(pages)
   assert.equal(total,1)
   assert.equal(job.type,type)
   assert.equal((await check(pages.toReversed())).jobs[0].key,job.key)
   assert.doesNotMatch(JSON.stringify(job),/resurfacing|statusEpoch|statusDepartures/)
   const keys=seen.get(type)||[]
   const receipts=Object.fromEntries(keys.map(k=>[k,'2027-01-10T00:00:00Z']))
   if(repeat)assert.equal(job.key,keys.at(-1))
   else assert.ok(!keys.includes(job.key),'obsolete '+type+' receipt at '+n)
   assert.equal((await check(pages,receipts)).total,repeat?0:1)
   keys.push(job.key)
   seen.set(type,keys)
  }
  assert.equal((await plan(combine([older,later],Date.parse(time)),{records:[]},[],[],time)).total,0)
 }
 await observe(0,'')
 await observe(1,'Road resurfacing')
 await observe(2,alert)
 await observe(3,'')
 await observe(4,null,true)
 await observe(5,alert)
 await observe(6,null,true)
 await observe(7,'')
 await observe(8,alert)
})

test('a newer same-route stamp cannot mask an independent earlier change or cross agency boundaries',async()=>{
 const warning=(n,hours,buyer=item.buyer)=>({...page(n,{buyer},false),listingLinks:[href],
  listingNotices:[[0,'Withdrawn bridge work']],statusEpoch:[[0,Date.parse(now)-hours*3600000]]})
 const current=page(1),newer=warning(2,3)
 const loss={...current,read:0,listingKeys:[],listingDays:[],items:[],missing:{items:[{...item,missingSince:current.checked}]}}
 for(const peer of [current,loss]){
  const boards=[peer,newer,warning(3,8)]
  const [old]=(await batch(boards)).jobs
  const receipts={[old.key]:'2027-01-01T00:00:00Z'}
  assert.equal((await batch(boards.toReversed(),false,receipts)).total,0)
  assert.equal((await batch([...boards,warning(4,7,'Texas agency 002')],false,receipts)).total,0)
  const [changed]=(await batch([peer,newer,warning(3,7)],false,receipts)).jobs
  assert.notEqual(changed.key,old.key)
  assert.deepEqual({...changed,key:old.key},old)
 }
})

test('an off-filter warning that leaves and returns as a fit renews only the original route',async t=>{
 const {at,row,run,read,db,k}=await texasShard(t)
 const fit=row('001',id),other=row('002','unchanged')
 const warning=fit.replace('Drawstring bags','Withdrawn road resurfacing')
 const initial=await run(0,fit+other)
 await run(1,warning+other)
 await run(2,other)
 const lost=await read()
 assert.deepEqual(lost.statusDepartures,[[id,item.buyer,href,Date.parse(at(2))]])
 const state=structuredClone([...db])
 const restored=await run(3,fit+other)
 assert.equal(restored['Texas agency 002'],initial['Texas agency 002'])
 assert.notEqual(restored[item.buyer],initial[item.buyer])
 assert.deepEqual(await run(4,null),restored)
 assert.equal((await read()).statusDepartures,undefined)
 assert.deepEqual((await read()).statusEpoch,[[0,Date.parse(at(3))]])
 db.clear()
 for(const [key,value] of state)db.set(key,value)
 db.get(k).statusDepartures[0][1]='Texas agency 002'
 await run(5,fit+other)
 assert.equal((await read()).statusEpoch,undefined)
})

test('bounded Texas status excerpts keep distinct cues without manufacturing another at the new cut',()=>{
 const cues=['Canceled','Cancelled','Cancellation','Withdrawn','Rescinded','Postponed','Re opened','Re-scheduled']
 const tail=' '+cues.join(' ')+' reopened re-opened RESCHEDULED'
 const title='Bags '+'x'.repeat(150)+tail
 const shown=statusExcerpt(title,145)
 assert.ok(shown.length<=145)
 assert.ok(shown.endsWith('“'+cues.join(', ')+'”)'))
 const suffix='… (title mentions “Postponed, Rescinded”)'
 const prefix='Postponed '+'x'.repeat(145-suffix.length-20)+' Withdrawn'
 assert.equal(prefix.length+suffix.length,145)
 assert.equal(statusExcerpt(prefix+'XYZ '+'x'.repeat(80)+' Rescinded',145),prefix.slice(0,-10)+suffix)
 assert.equal(statusExcerpt('x'.repeat(144)+'🚚 supplies',145),'x'.repeat(144))
})

test('a Texas title cutoff cannot create or conceal a status warning on the same route',async t=>{
 const {at,row,run,read,db,d,detailedCoverage}=await texasShard(t)
 const off='Road resurfacing '+ 'x'.repeat(124)+' '
 const fit='Drawstring bags '+ 'x'.repeat(125)+' '
 const card=title=>row('001',id).replace('Drawstring bags',title).replace('12:00 PM','TBD')
 const base=page(1,{close:'09:00'})
 const seen={}
 const step=async(n,title,warning,match,repeat)=>{
  await run(n,title===null?null:card(title))
  const saved={...tx40,...await read()},time=at(n)
  const peer={...base,checked:time,attempted:time}
  const listing=db.get(d).rows[0]
  assert.ok(listing[1].length<=145)
  assert.equal(saved.items.length,Number(match))
  assert.equal(listing[5],Number(match))
  const obs=(await detailedCoverage([saved],Date.parse(time)))[0].observations[0]
  assert.equal(obs.offFilterNotices,Number(!!warning&&!match))
  if(warning)assert.ok(listing[1].includes(warning))
  assert.doesNotMatch(JSON.stringify([saved,listing,obs]),/secret@example|instructions/)
  const jobs=async(rows,receipts={},tracked=false)=>plan(combine(rows,Date.parse(time)),{records:[]},
   tracked?[decision]:[],tracked?[project]:[],time,receipts)
  const pages=[peer,saved]
  const [job]=(await jobs(pages)).jobs
  assert.equal(job.type,warning?'verify date':'screen')
  assert.equal((await jobs(pages.toReversed())).jobs[0].key,job.key)
  assert.equal((await jobs(pages,seen)).total,repeat?0:1)
  assert.equal((await jobs(pages,seen,true)).jobs[0].type,warning?'check source':'prepare')
  const blocks=[{...peer,...register(peer.items,null,time)},{...saved,...db.get(d)}]
  const cards=prepare({blocks,tracker:[]},new Date(time)).filter(r=>r.id===id)
  assert.equal(cards.length,1)
  assert.equal(cards[0].phase,warning?'Verify date':'Open')
  if(warning){
   assert.equal(job.esbdTime,undefined)
   assert.ok(cards[0].search.includes(warning.toLowerCase()))
   assert.equal(cards[0].texasReview.find(c=>c.statusNotice).esbdTime,undefined)
  }
  seen[job.key]='2027-01-10T00:00:00Z'
 }
 await step(0,off+'District work',null,false)
 await step(1,off+'Postponed until further notice','Postponed',false)
 await step(2,null,'Postponed',false,true)
 await step(3,off+'District work',null,false)
 await step(4,fit+'District work — Rescinded','Rescinded',true)
 await step(5,null,'Rescinded',true,true)
 await step(6,fit.slice(0,135)+' WithdrawnXYZ materials',null,true)
 await step(7,off+'District work — Re-opened','Re-opened',false)
 await step(8,'Road resurfacing secret@example.org instructions',null,false)
 // An unchanged first cue must not let yesterday's deferral hide a second one.
 for(const [n,prefix,match] of [[9,'Postponed '+off,false],[14,fit+'Postponed ',true]]){
  await step(n,prefix+'Rescinded','Postponed',match)
  await step(n+1,prefix+'Re-opened','Postponed',match)
  const label=db.get(d).rows[0][1]
  assert.match(label,/Re-opened/)
  assert.doesNotMatch(label,/Rescinded/)
  await step(n+2,null,'Re-opened',match,true)
  await step(n+3,prefix+'Re-opened','Re-opened',match,true)
 }
})

test('Texas revalidation expires an older departure on the same UTC day as a download without losing the surviving change',async t=>{
 const {at,row,run,read,db,k,d}=await texasShard(t)
 const off=(path,title)=>row('001',path).replace('Drawstring bags',title)
  .replace('01/09/2027','02/19/2027').replace('12:00 PM','TBD')
 const other=off(id+'-old','Withdrawn bridge inspection')
 const current=off(id,'Postponed bridge inspection')
 await run(0,other)
 await run(1,off(id,'Bridge inspection'))
 await run(2,current)
 const stamp=[[0,Date.parse(at(2))]]
 const departure=[[id,item.buyer,href+'-old',Date.parse(at(1))]]
 const keys=async n=>{
  const time=at(n),b={...tx40,...await read()}
  const peer={...page(1,{due:'2027-02-19',close:'09:00'}),checked:time,attempted:time}
  const loss={...peer,items:[],read:0,listingDays:[],listingKeys:[],
   missing:{items:[{...peer.items[0],missingSince:at(1)}]}}
  const keys=[]
  for(const copy of [peer,loss]){
   const q=await plan(combine([copy,b],Date.parse(time)),{records:[]},[],[],time)
   assert.deepEqual(q.jobs.map(j=>j.type),[copy===peer?'verify date':'missing'])
   assert.doesNotMatch(JSON.stringify(q.jobs),/TEST123-old|statusEpoch|statusDepartures/)
   keys.push(q.jobs[0].key)
  }
  return keys
 }
 // Keep the same title through day 30. The next slot crosses UTC
 // midnight here while the Texas calendar is still on the prior day.
 await run(91,current)
 await run(92,current)
 assert.deepEqual(db.get(k).statusEpoch,stamp)
 assert.deepEqual(db.get(k).statusDepartures,departure)
 const before=await keys(92),snapshot=structuredClone(db)
 let snapshotKeys
 for(const mode of ['download','conditional','broken']){
  db.clear()
  for(const [key,value] of structuredClone(snapshot))db.set(key,value)
  if(mode==='broken')db.get(d).rows[0][1]='Other title'
  await run(93,mode==='conditional'?null:current)
  assert.equal(!!db.get(k).unchanged,mode==='conditional')
  assert.equal(db.get(k).statusDepartures,undefined)
  assert.deepEqual(db.get(k).statusEpoch,mode==='broken'?undefined:stamp)
  assert.deepEqual(db.get(d).rows.map(r=>r[4]),[href])
  const after=await keys(93)
  assert.ok(after.every((key,i)=>key!==before[i]))
  if(mode==='download')snapshotKeys=after
  if(mode==='conditional')assert.deepEqual(after,snapshotKeys)
  await run(94,null)
  assert.deepEqual(await keys(94),after)
 }
})

test('a reversed second Texas cue renews the exact review even with a conflicting off-filter route',async t=>{
 const {at,row,run,read}=await texasShard(t)
 const suffix=' '+ 'x'.repeat(130)+' Postponed '
 const other=row('002','independent')
 const receipts={}
 let previous,independent
 for(const [n,term] of ['Rescinded','Re-opened','Rescinded',null,'Rescinded'].entries()){
  const time=at(n)
  const fit=row('001',id).replace('Drawstring bags','Drawstring bags'+suffix+term).replace('12:00 PM','TBD')
  const keys=await run(n,term===null?null:n%2?other+fit:fit+other)
  const b={...tx40,...await read()}
  assert.equal(b.listingNotices,undefined)
  assert.equal(!!b.unchanged,term===null)
  const off={...page(2,{},false),listingLinks:[href+'-B'],checked:time,attempted:time,
   listingNotices:[[0,'Withdrawn road work']]}
  const timed={...page(1,{close:'09:00'}),checked:time,attempted:time}
  const missing={...timed,items:[],read:0,listingKeys:[],listingDays:[],
   missing:{items:[{...item,missingSince:at(0)}]}}
  const bound=[]
  for(const peer of [timed,missing]){
   const stages=[b,off,peer]
   const check=async(pages,seen={})=>plan(combine(pages,Date.parse(time)),{records:[]},[],[],time,seen)
   const job=(await check(stages)).jobs.find(j=>j.buyer===item.buyer)
   assert.equal(job.type,'verify date')
   assert.equal(job.esbdTime,undefined)
   assert.doesNotMatch(JSON.stringify(job),/road work|statusEpoch/)
   assert.equal((await check(stages.toReversed())).jobs.find(j=>j.buyer===item.buyer).key,job.key)
   assert.equal((await check(stages,receipts)).jobs.some(j=>j.buyer===item.buyer),n<3,'receipt at '+n)
   bound.push(job.key)
  }
  if(n>=3)assert.deepEqual(bound,previous)
  independent??=keys['Texas agency 002']
  assert.ok(independent)
  assert.equal(keys['Texas agency 002'],independent)
  previous=bound
  for(const key of bound)receipts[key]='2027-01-10T00:00:00Z'
 }
})

test('a departing Texas fit warning cannot revive an earlier deferral on a surviving same-route warning',async t=>{
 const {row,run,at,read}=await texasShard(t)
 const other=row('002','other')
 const fit=row('001',id).replace('Drawstring bags','Drawstring bags Postponed').replace('12:00 PM','TBD')
 const seen={}
 let previous,independent
 for(const [n,body] of [other,fit+other,other,null,other+fit,null,other].entries()){
  const time=at(n)
  const keys=await run(n,body)
  independent??=keys['Texas agency 002']
  assert.ok(independent)
  assert.equal(keys['Texas agency 002'],independent)
  const saved={...tx40,...await read()}
  const off={...page(2,{},false),listingLinks:[href],checked:time,attempted:time,
   listingNotices:[[0,'Re-opened road work']]}
  const timed={...page(1,{close:'09:00'}),checked:time,attempted:time}
  const pages=[timed,off,saved]
  const check=async(boards,receipts={})=>plan(combine(boards,Date.parse(time)),{records:[]},[],[],time,receipts)
  const job=(await check(pages)).jobs.find(j=>j.buyer===item.buyer)
  assert.equal(job.type,'verify date')
  assert.equal(job.esbdTime,undefined)
  assert.equal((await check(pages.toReversed())).jobs.find(j=>j.buyer===item.buyer).key,job.key)
  if(body===null)assert.equal(job.key,previous)
  assert.equal((await check(pages,seen)).jobs.some(j=>j.buyer===item.buyer),body!==null,'deferral at step '+n)
  seen[job.key]='2027-01-10T00:00:00Z'
  previous=job.key
 }
})

test('a Texas off-filter reversal after the first fit leaves stays bound through 304 and a second agency',async t=>{
 const {row,run,at,read}=await texasShard(t)
 const other=row('002','other')
 const off=term=>row('001',id).replace('Drawstring bags','Road work '+'x'.repeat(148)+' Postponed '+term)
  .replace('12:00 PM','TBD')
 const seen={}
 let previous,independent
 for(const [n,term] of ['Rescinded','Rescinded','Re-opened',null,'Rescinded',null].entries()){
  const time=at(n)
  const keys=await run(n,term===null?null:n%2?off(term)+other:other+off(term))
  independent??=keys['Texas agency 002']
  assert.ok(independent)
  assert.equal(keys['Texas agency 002'],independent)
  const saved={...tx40,...await read()}
  assert.equal(!!saved.unchanged,term===null)
  const first={...page(1,{close:'09:00'}),checked:time,attempted:time}
  const lost={...first,items:[],listingKeys:[],listingDays:[],read:0,
   missing:{items:[{...item,missingSince:at(1)}]}}
  const pages=[n?lost:first,saved]
  const check=async(boards,receipts={})=>plan(combine(boards,Date.parse(time)),{records:[]},[],[],time,receipts)
  const job=(await check(pages)).jobs.find(j=>j.buyer===item.buyer)
  assert.equal(job.type,n?'missing':'verify date')
  assert.equal(job.esbdTime,undefined)
  assert.doesNotMatch(JSON.stringify(job),/Road work|statusEpoch/)
  assert.equal((await check(pages.toReversed())).jobs.find(j=>j.buyer===item.buyer).key,job.key)
  if(term===null)assert.equal(job.key,previous)
  assert.equal((await check(pages,seen)).jobs.some(j=>j.buyer===item.buyer),term!==null,'deferral at step '+n)
  seen[job.key]='2027-01-10T00:00:00Z'
  previous=job.key
 }
})

test('a second fit returning during separate Texas outages cannot reuse the earlier failed review',async t=>{
 const {at,row,run,read}=await texasShard(t)
 const warn=term=>row('001',id).replace('Drawstring bags','Postponed road work '+term).replace('12:00 PM','TBD')
 const other=row('002','independent')
 const seen={},prior=new Map()
 // A real page failure retains the warning but clears validator and
 // recovery flags. After a full repair, failing again is a new review.
 for(const [n,term] of ['Rescinded','Re-opened','bad','bad','Re-opened',null,'bad','Re-opened',null].entries()){
  const time=at(n),failed=term==='bad'
  await run(n,failed?'malformed':term===null?null:other+warn(term),failed)
  const saved={...tx40,...await read()}
  assert.equal(!!saved.failure,failed)
  assert.equal(!!saved.unchanged,term===null)
  const first={...page(1,{close:'09:00'}),checked:time,attempted:time}
  const lost={...first,items:[],listingKeys:[],listingDays:[],read:0,
   missing:{items:[{...item,missingSince:at(0)}]}}
  const back={...page(3,{close:'09:00'}),checked:time,attempted:time}
  const repeat=term===null||n===3
  for(const [kind,peers] of [['absent',[lost]],['returned',[lost,back]]]){
   const boards=[saved,...peers]
   const check=(pages,receipts={},tracked=false)=>plan(combine(pages,Date.parse(time)),{records:[]},
    tracked?[decision]:[],tracked?[project]:[],time,receipts)
   const get=q=>q.jobs.find(j=>j.buyer===item.buyer)
   const job=get(await check(boards))
   assert.equal(job.type,kind==='absent'?'missing':'verify date')
   assert.equal(job.esbdTime,undefined)
   const warning=(job.esbdHistory||job.esbdLinks).find(r=>r.outsideFilter)
   assert.equal(warning.statusNotice,true)
   assert.equal(!!warning.retained,failed)
   assert.equal(!!warning.recovered,n>=4&&!failed)
   assert.equal(warning.esbdTime,undefined)
   assert.doesNotMatch(JSON.stringify(job),/road work|statusEpoch|retainedAt/)
   assert.equal(get(await check(boards.toReversed())).key,job.key)
   if(repeat)assert.equal(job.key,prior.get(kind))
   assert.equal(!!get(await check(boards,seen)),!repeat,kind+' step '+n)
   prior.set(kind,job.key)
   seen[job.key]='2027-01-10T00:00:00Z'
   const tracked=await check(boards,seen,true)
   assert.equal(tracked.jobs[0].type,'check source')
   assert.ok(tracked.jobs[0].esbdReview.some(r=>r.statusNotice&&r.outsideFilter))
   assert.ok(!tracked.jobs.some(j=>j.type==='prepare'))
  }
 }
})

test('overlapping failed Texas copies bind each paired success without refreshing on retry',async()=>{
 const warning=(n,hours,buyer=item.buyer)=>({...page(n,{buyer},false),failure:'HTTP 503',attempted:now,
  checked:new Date(Date.parse(now)-hours*3600000).toISOString(),listingLinks:[href],
  registerSha256:undefined,retainedRegisterSha256:'b'.repeat(64),listingNotices:[[0,'Postponed road work']]})
 const current=page(1,{close:'09:00'})
 const saved=warning(2,8),peer=warning(3,6)
 const key=async pages=>(await batch([current,...pages])).jobs[0].key
 const first=await key([saved,peer])
 assert.equal(await key([peer,saved,warning(4,8)]),first)
 assert.equal(await key([{...saved,attempted:peer.checked},peer]),first)
 assert.equal(await key([peer,warning(4,3,'Texas agency 002'),saved]),first)
 assert.notEqual(await key([warning(2,7),peer]),first)
 const held=await batch([saved,peer],true)
 const changed=await batch([warning(2,7),peer],true)
 assert.deepEqual(held.jobs,changed.jobs)
 assert.notEqual(held.digest,changed.digest)
 assert.equal(held.digest,(await batch([peer,saved],true)).digest)
 assert.doesNotMatch(JSON.stringify(changed),/retainedAt|road work/)
})

test('Texas warning route changes remain separate across staggered outages and shared buyer links',async t=>{
 const {row,run,at,read}=await texasShard(t)
 const moved=id+'-B',other=row('002',id)
 const warning=(link,term)=>row('001',link).replace('Drawstring bags',term+' road work').replace('12:00 PM','TBD')
 const original=warning(id,'Postponed'),changed=warning(moved,'Withdrawn')
 const seen={},previous=new Map()
 const sequence=[original,'bad',changed,null,'bad','bad',changed,null,original,null]
 for(const [n,body] of sequence.entries()){
  const time=at(n),failed=body==='bad'
  await run(n,failed?body:body===null?null:body+other,failed)
  const saved={...tx40,...await read()}
  const first={...page(1,{close:'09:00'}),checked:time,attempted:time}
  const lost={...first,items:[],listingKeys:[],listingDays:[],read:0,
   missing:{items:[{...item,missingSince:at(0)}]}}
  const off={...page(2,{},false),listingLinks:[href],checked:time,attempted:time,
   listingNotices:[[0,'Postponed road work']]}
  if(n>=3&&n<=6)Object.assign(off,{failure:'layout',checked:at(2),
   registerSha256:undefined,retainedRegisterSha256:'b'.repeat(64)})
  if(n>=7)off.returned=[at(7)]
  const check=(boards,receipts={},tracked=false)=>plan(combine(boards,Date.parse(time)),{records:[]},
   tracked?[decision]:[],tracked?[project]:[],time,receipts)
  const get=q=>q.jobs.find(j=>j.buyer===item.buyer)
  for(const peer of [first,lost]){
   const boards=[peer,saved,off],job=get(await check(boards))
   assert.equal(job.type,peer===first?'verify date':'missing')
   const routes=(job.esbdLinks||job.esbdHistory).filter(r=>r.outsideFilter)
   assert.ok(routes.every(r=>r.statusNotice&&!r.esbdTime))
   const distinct=n>=2&&n<8
   assert.deepEqual([...new Set(routes.map(r=>r.href))].sort(),distinct?[href,href+'-B']:[href])
   if(distinct){
    assert.equal(!!routes.find(r=>r.href===href).retained,n>=3&&n<=6)
    assert.equal(!!routes.find(r=>r.href!==href).retained,failed)
   }
   assert.equal(get(await check(boards.toReversed())).key,job.key)
   // Remove the unrelated buyer entirely. Keep only the warning route.
   const isolated={...saved,items:[],read:1,listed:1}
   for(const field of ['listingKeys','listingLinks','listingDays','listingClocks','returned'])
    if(saved[field])isolated[field]=saved[field].slice(0,1)
   assert.equal(get(await check([peer,isolated,off])).key,job.key)
   const repeat=n===5||n===9
   if(repeat)assert.equal(job.key,previous.get(job.type))
   assert.equal(!!get(await check(boards,seen)),!repeat,job.type+' '+n)
   previous.set(job.type,job.key)
   seen[job.key]='2027-01-10T00:00:00Z'
   const q=await check(boards,seen,true)
   const hold=q.jobs.find(j=>j.type==='check source')
   assert.ok(hold.esbdReview.some(r=>r.buyer===item.buyer&&r.statusNotice))
   assert.ok(hold.esbdReview.some(r=>r.buyer==='Texas agency 002'&&!r.statusNotice))
   assert.ok(!q.jobs.some(j=>j.type==='prepare'))
   assert.doesNotMatch(JSON.stringify([job,hold]),/road work|statusEpoch|retainedAt/)
  }
 }
})

test('staggered Texas returns on a replacement route preserve each agency clock through 304',async t=>{
 const {at,row,run,read}=await texasShard(t)
 const moved=id+'-R',link=href+'-R',agencies=['001','002']
 const warning=a=>row(a,id).replace('Drawstring bags','Postponed road work')
 const live=a=>row(a,moved).replace('12:00 PM',a==='001'?'10:00 AM':'11:00 AM')
 const other=row('003','OTHER').replace(id,'OTHER')
 const bodies=[agencies.map(warning).join(''),other,live('001'),null,'bad',live('002')+live('001'),null,
  live('001')+live('002'),null]
 const receipts={},last=new Map()
 for(const [n,body] of bodies.entries()){
  await run(n,body,body==='bad')
  const time=at(n),saved={...tx40,...await read()}
  assert.equal(!!saved.unchanged,body===null)
  const peers=agencies.map((a,i)=>({...page(i+1,{buyer:'Texas agency '+a,close:'09:00'}),
   checked:time,attempted:time}))
  const boards=[...peers,saved]
  const view=(pages,seen={},track=false)=>plan(combine(pages,Date.parse(time)),{records:[]},
   track?[decision]:[],track?[{...project,url:link,links:[]}]:[],time,seen)
  const jobs=q=>q.jobs.filter(j=>peers.some(p=>p.items[0].buyer===j.buyer))
  const all=jobs(await view(boards)),fresh=jobs(await view(boards,receipts))
  assert.deepEqual(jobs(await view(boards.toReversed())),all)
  assert.equal(all.length,2)
  for(const [i,p] of peers.entries()){
   const buyer=p.items[0].buyer,job=all.find(j=>j.buyer===buyer)
   const returned=n>=(i?5:2)
   if(returned){
    assert.equal(job.type,'verify date')
    assert.equal(job.due,null)
    assert.deepEqual(job.deadlineChecks.map(c=>[c.href,c.esbdTime]).sort(),[[href,'09:00'],[link,i?'11:00':'10:00']].sort())
    assert.ok(job.deadlineChecks.every(c=>c.buyer===buyer&&!c.statusNotice))
    assert.equal(!!job.deadlineChecks.find(c=>c.href===link).retained,n===4)
   }
   const repeat=body===null||n===7||i===1&&n>=2&&n<5
   assert.equal(job.key===last.get(buyer),repeat,buyer+' step '+n)
   assert.equal(fresh.some(j=>j.buyer===buyer),!repeat)
   last.set(buyer,job.key)
   receipts[job.key]='2027-01-08T00:00:00Z'
  }
  const q=await view(boards,receipts,true)
  if(n===1)assert.ok(q.jobs.some(j=>j.type==='prepare'))
  else{
   const hold=q.jobs.find(j=>j.type==='check source')
   assert.ok(hold&&!q.jobs.some(j=>j.type==='prepare'))
   if(n>=2)assert.deepEqual(hold.esbdReview.filter(r=>r.href===link).map(r=>r.esbdTime).sort(),
    n<5?['10:00']:['10:00','11:00'])
   assert.doesNotMatch(JSON.stringify(hold),/road work|retainedAt|statusEpoch/)
  }
 }
})

test('a rotating ESBD filter update cannot resurrect a raw chemical screen',async()=>{
 const input={label:'Chemicals for Janitorial and Laundry Product Manufacturing',close:'13:30'}
 const old={...page(2,input),listingLinks:[href],listingClocks:['13:30']}
 const current={...page(1,input,false),listingLinks:[href],listingClocks:['13:30']}
 const jobs=async pages=>(await batch(pages)).jobs.filter(r=>r.id===id)
 for(const pages of [[old,current],[current,old],[current],[old]])
  assert.deepEqual(await jobs(pages),[])
 for(const patch of [{listingDays:['2027-01-12']},{listingClocks:['13:31']},
  {listingNotices:[[0,'Bid cancelled']]}])
  assert.equal((await jobs([old,{...current,...patch}]))[0].type,'verify date')
 for(const patch of [{listingLinks:[href+'-2']},{listingLinks:['']},{listingClocks:['']},
  {failure:'layout'},{items:[{...item,close:'13:30'}]}])
  assert.equal((await jobs([old,{...current,...patch}]))[0].type,'screen')
 const alerts=await batch([current,old],true)
 assert.ok(alerts.jobs.some(j=>j.project===project.id))
})
