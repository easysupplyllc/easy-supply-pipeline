import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,slots,combine,texasRegisterHash} from '../src/network.js'

const board=slots.find(b=>b.key==='tx40')
const at=n=>new Date(Date.UTC(2026,11,20,board.slot%8+n*8,47,55)).toISOString()
function prior(){
 return {checked:at(0),attempted:at(0),downloaded:at(0),etag:'"tail"',
  read:1,listed:12,previousListed:9,listingKeys:[['A','Agency']],items:[],
  pageLinks:{confirmed:40,highest:43}}
}
async function check(previous,n,etag,expected='"tail"'){
 const requests=[]
 const result=await refresh(board,previous,at(n),async (url,options)=>{
  requests.push([url,options.headers['If-None-Match']??null,options.redirect])
  return new Response(null,{status:304,headers:etag===null?{}:{etag}})
 })
 assert.deepEqual(requests,[[board.url,expected,'manual']])
 return result
}

test('Texas 304 advances the immediate prior tail count without extending validator lifetime',async()=>{
 const start=prior()
 const next=await check(start,1,'W/"tail"')
 assert.equal(next.unchanged,true)
 assert.equal(next.previousListed,12)
 assert.equal(start.previousListed,9)
 const again=await check(next,2,null)
 assert.equal(again.downloaded,at(0))
 assert.equal(again.priorSample.checked,at(1))
 assert.equal(again.priorSample.listed,12)
 const [source]=combine([{...board,...again}],Date.parse(at(2)),true)
 assert.deepEqual(source.sampleWindow.tail,{listed:12,eligible:1,previousListed:12})
 const expired=await check(again,3,'"tail"',null)
 assert.equal(expired.failure,'HTTP 304')
})

test('Texas 304 with a conflicting validator preserves the last success without confirming a page',async()=>{
 for(const tag of ['"other"','W/"other"','"TAIL"','invalid']){
  const result=await check(prior(),1,tag)
  assert.equal(result.failure,'layout')
  assert.equal(result.checked,at(0))
  assert.equal(result.attempted,at(1))
  assert.deepEqual(result.listingKeys,prior().listingKeys)
  assert.equal(result.etag,undefined)
  assert.equal(result.priorSample,undefined)
  const [source]=combine([{...board,...result}],Date.parse(at(1)),true)
  assert.deepEqual(source.sampleWindow.unavailable,[40])
  assert.equal(source.sampleWindow.tail,null)
  assert.equal(source.observations[0].confirmed,false)
  const retry=await check(result,2,null,null)
  assert.equal(retry.failure,'HTTP 304')
 }
})

test('Texas cannot revalidate an inconsistent previous listing count or a different page',async()=>{
 for(const patch of [{listed:0},{read:2,listed:1,listingKeys:[['A','Agency'],['B','Agency']]},
  {pageLinks:{confirmed:39}},{listingKeys:[]}]){
  const result=await check({...prior(),...patch},1,'"tail"',null)
  assert.equal(result.failure,'HTTP 304')
  assert.equal(result.checked,at(0))
 }
})

test('validator reuse requires a paired successful observation and a single stored tag',async()=>{
 for(const patch of [{attempted:null},{attempted:at(1)},{checked:at(1)},{manualHold:true},{retryAt:at(2)},{failures:2},
  {etag:'*'},{etag:'"one", "two"'},{etag:7},{downloaded:at(1)}]){
  const result=await check({...prior(),...patch},1,null,null)
  assert.equal(result.failure,'HTTP 304')
 }
})

test('a changed validator cannot advance county freshness or expose the tag',async()=>{
 const civic=slots.find(b=>b.format==='civic'&&!b.referral)
 const previous={...prior(),etag:'W/"county"'}
 const received=[]
 for(const tag of ['"county"','"different"','W/"county", "other"']){
  const result=await refresh(civic,previous,at(1),async (url,options)=>{
   received.push(options.headers)
   return new Response(null,{status:304,headers:{etag:tag}})
  })
  if(tag==='"county"')assert.equal(result.unchanged,true)
  else{
   assert.equal(result.failure,'layout')
   assert.equal(result.checked,previous.checked)
   assert.equal(result.etag,undefined)
   assert.doesNotMatch(JSON.stringify(result),/different|other|county/)
  }
 }
 assert.deepEqual(received,Array(3).fill({'If-None-Match':'W/"county"'}))
})

test('Texas checks the paired directory before sending a validator and repairs it in one scheduled read',async t=>{
 const {boardObject}=await import('../src/network.js')
 const k='board:'+board.key,d='dir:'+board.key
 const saved={checked:at(0),omitted:0,rows:[
  ['A','Paper','Agency','2027-01-04','https://www.txsmartbuy.gov/esbd/A',0,'','2026-12-10',''],
  ['B','Prior','Agency','2027-01-03','https://www.txsmartbuy.gov/esbd/B',0,'2026-12-19','2026-12-09','']]}
 const html='<html><body><p class="global-views-pagination-count">Page 40 of 200 Pages</p>'+
  '<div data-view="ESBD.CollectionView"><div class="esbd-result-row"><div class="esbd-result-title">'+
  '<a href="/esbd/C">School supplies</a> Solicitation ID: C Due Date: 01/12/2027 Due Time: 12:00 PM '+
  'Agency/Texas SmartBuy Member Number: X Status: Posted Posting Date: 12/10/2026</div></div></div></body></html>'
 const db=new Map(),requests=[]
 let now
 t.mock.method(Date,'now',()=>Date.parse(now))
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  requests.push([url,headers])
  return headers['If-None-Match']?new Response(null,{status:304,headers:{etag:'W/"tail"'}}):
   new Response(html,{headers:{etag:'"tail"'}})
 })
 const store={
  get:key=>Array.isArray(key)?new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?
    {attempted:now}:db.get(x)])):db.get(key),
  put:entries=>{assert.deepEqual(Object.keys(entries).sort(),[k,d])
   for(const [key,v] of Object.entries(entries))db.set(key,structuredClone(v))}
 }
 async function run(n,conditional){
  now=at(n)
  await boardObject(new Request('https://boards.internal/'+board.shard,{method:'POST'}),store)
  assert.deepEqual(requests.splice(0),[[board.url,conditional?{'If-None-Match':'"tail"'}:{}]])
  const current=db.get(k)
  assert.equal(current.checked,now)
  assert.deepEqual(current.listingDays,current.listingKeys[0][0]==='A'?['2027-01-04']:['2027-01-12'])
  assert.equal(db.get(d).checked,now)
  const [view]=combine([{...board,...current}],Date.parse(now),true)
  assert.deepEqual(view.sampleWindow.deadlineSample,{pages:[40],conflicts:0})
  assert.equal(view.observations[0].retrieval,conditional?'revalidated':'downloaded')
  assert.doesNotMatch(JSON.stringify(view.observations),/tail|listingKeys|etag|Paper/)
 }
 const other=[...saved.rows[0]]
 other[2]='Other agency'
 for(const patch of [null,{rows:[saved.rows[0],[...saved.rows[1].slice(0,6),'2026-02-31']]},{failed:true},{checked:at(1)},{omitted:1},{rows:[other,saved.rows[1]]},
  {rows:[saved.rows[1]]},{rows:[saved.rows[0],saved.rows[0]]}]){
  db.clear()
  db.set(k,prior())
  if(patch)db.set(d,{...saved,...patch})
  await run(1,false)
  assert.deepEqual(db.get(d).rows.filter(r=>!r[6]).map(r=>r[0]),['C'])
  assert.equal(db.get(k).priorSample,undefined)
  assert.equal(db.get(k).previousListed,undefined)
  await run(2,true)
  assert.deepEqual(db.get(k).priorSample.listingKeys,[['C','Texas agency X']])
 }
 // A legacy directory has no proof of its metadata. Refresh once.
 db.set(k,prior())
 db.set(d,saved)
 await run(1,false)
 assert.ok(db.get(k).priorSample)
 const signed={...prior(),registerSha256:await texasRegisterHash(board.key,saved)}
 for(const [i,v] of [[1,'New title'],[3,'2027-01-05'],[4,saved.rows[0][4]+'2'],[5,1],[7,'2026-12-11'],[8,'10 AM']]){
  db.set(k,signed)
  const changed=structuredClone(saved)
  changed.rows[0][i]=v
  db.set(d,changed)
  await run(1,false)
  assert.equal(db.get(k).priorSample,undefined)
  await run(2,true)
  assert.equal(db.get(k).registerSha256,await texasRegisterHash(board.key,db.get(d)))
 }
 // A matching archive digest cannot attest to a corrupted projection
 // on the board. The next scheduled request must repair both halves.
 const projected={...signed,listingDays:[saved.rows[0][3]],listingLinks:[saved.rows[0][4]]}
 for(const patch of [{listingDays:['2027-01-03']},{listingLinks:[saved.rows[1][4]]},
                     {listingLinks:[]},{listingDays:undefined},{listingLinks:['']}]){
  db.set(k,{...projected,...patch})
  db.set(d,saved)
  await run(1,false)
  assert.equal(db.get(k).priorSample,undefined)
  assert.deepEqual(db.get(k).listingLinks,['https://www.txsmartbuy.gov/esbd/C'])
  await run(2,true)
 }
 // A full repair can return the same code and URL. Do not
 // carry an old recovery from the unpaired deadline projection.
 const priorC=db.get(k),archiveC=db.get(d)
 // An unchanged register is not enough to validate an altered fit
 // projection. Repair from the issuer in one scheduled request.
 const [fit]=priorC.items
 assert.ok(fit)
 for(const items of [[],[fit,fit],[{...fit,buyer:'Other'}],[{...fit,href:fit.href+'2'}],
                     [{...fit,due:'2027-01-05'}],[{...fit,label:'Postponed school supplies'}],
                     [{...fit,kind:'Contract'}],[{...fit,groups:[]}],[{...fit,label:undefined}]]){
  db.set(k,{...priorC,items})
  db.set(d,archiveC)
  await run(3,false)
  assert.deepEqual(db.get(k).items,[fit])
  assert.equal(db.get(k).priorSample,undefined)
  await run(4,true)
 }
 db.set(k,{...priorC,listingDays:['2027-01-03'],returnAll:priorC.checked})
 db.set(d,archiveC)
 await run(3,false)
 assert.equal(db.get(k).returned,undefined)
 assert.equal(db.get(k).returnAll,undefined)
 await run(4,true)
 for(const entry of [signed,{...signed,listingDays:projected.listingDays},projected]){
  db.set(k,entry)
  db.set(d,{...saved,rows:[...saved.rows].reverse()})
  await run(1,true)
 }
 assert.deepEqual(db.get(d).rows,[...saved.rows].reverse())
 const held={...board,...db.get(k),failure:'HTTP 403'}
 assert.equal(combine([held],Date.parse(now),true)[0].observations[0].retrieval,undefined)
})

test('a county snapshot with an unpaired register gets a full listing without an extra request',async t=>{
 const {boardObject}=await import('../src/network.js')
 const b=slots.find(x=>x.format==='civic'&&!x.referral)
 const k='board:'+b.key,d='dir:'+b.key
 const now=new Date(Date.UTC(2026,11,20,b.slot%8+8,47,55)).toISOString()
 const earlier=new Date(Date.parse(now)-8*3600000).toISOString()
 const html='<div class="bidTitle"><a href="bids.aspx?bidID=77">Bedding Items</a></div>'+
  '<div class="bidStatus">Status: Closes: Open 1/4/2027 11:00 AM</div>'
 const requests=[]
 t.mock.method(Date,'now',()=>Date.parse(now))
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  requests.push([url,headers])
  return headers['If-None-Match']?new Response(null,{status:304}):new Response(html)
 })
 const saved={checked:earlier,attempted:earlier,downloaded:earlier,read:0,items:[],etag:'"county"'}
 const base={checked:earlier,omitted:0,rows:[]}
 for(const archive of [base,undefined,{...base,failed:true},{...base,checked:now}]){
  let pair
  const store={
   get:key=>Array.isArray(key)?new Map(key.map(x=>[x,x===k?saved:x.startsWith('board:')?{attempted:now}:undefined])):archive,
   put:entries=>{pair=entries}
  }
  await boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
  assert.deepEqual(requests.splice(0),[[b.url,archive===base?{'If-None-Match':'"county"'}:{}]])
  assert.equal(pair[d].checked,now)
  assert.equal(pair[k].checked,now)
  const active=pair[d].rows.filter(row=>!row[6])
  assert.equal(active.length,archive===base?0:1)
  assert.equal(pair[k].read,active.length)
 }
})

test('duplicate active Texas cards cannot displace a paired snapshot, even with different links',async()=>{
 const card=(url,agency)=>'<div class="esbd-result-row"><div class="esbd-result-title">'+
  '<a href="/esbd/'+url+'">School supplies</a> Solicitation ID: X Due Date: 01/12/2027 Due Time: 12:00 PM '+
  'Agency/Texas SmartBuy Member Number: '+agency+' Status: Posted Posting Date: 12/10/2026</div></div>'
 const html=rows=>'<html><body><p class="global-views-pagination-count">Page 40 of 200 Pages</p>'+
  '<div data-view="ESBD.CollectionView">'+rows+'</div></body></html>'
 for(const other of [card('X','1'),card('Y','1')]){
  for(const pair of [[card('X','1'),other],[other,card('X','1')]]){
   const result=await refresh(board,prior(),at(1),async()=>new Response(html(pair.join(''))),()=>assert.fail('partial register'))
   assert.equal(result.failure,'layout')
   assert.equal(result.checked,at(0))
   assert.deepEqual(result.listingKeys,prior().listingKeys)
   assert.equal(result.etag,undefined)
  }
 }
 const next=await refresh(board,prior(),at(1),async()=>new Response(html(card('X','1')+card('Y','2'))))
 assert.deepEqual(next.listingKeys,[['X','Texas agency 1'],['X','Texas agency 2']])
})

test('a paired off-filter Texas postponement holds only its buyer through revalidation and outage',async t=>{
 const {boardObject}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {prepare}=await import('../public/trades.js')
 const k='board:'+board.key,d='dir:'+board.key
 const db=new Map([[k,{read:0,items:[]}]])
 let time,body
 const calls=[]
 const store={
  get:key=>Array.isArray(key)?new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?
   {attempted:time}:db.get(x)])):structuredClone(db.get(key)),
  put:batch=>{
   assert.deepEqual(Object.keys(batch).sort(),[k,d])
   for(const [key,value] of Object.entries(batch))db.set(key,structuredClone(value))
  }
 }
 const html=label=>'<html><body><p class="global-views-pagination-count">Page 40 of 200 Pages</p>'+
  '<div data-view="ESBD.CollectionView"><div class="esbd-result-row"><div class="esbd-result-title">'+
  '<a href="/esbd/C">'+label+'</a> Solicitation ID: C Due Date: 01/12/2027 Due Time: TBD '+
  'Agency/Texas SmartBuy Member Number: X Status: Posted Posting Date: 12/10/2026</div></div></div></body></html>'
 t.mock.method(Date,'now',()=>Date.parse(time))
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  calls.push([url,headers])
  return typeof body==='number'?new Response(null,{status:body}):new Response(html(body),{headers:{etag:'"tail"'}})
 })
 const href='https://www.txsmartbuy.gov/esbd/C',buyer='Texas agency X',due='2027-01-12'
 const p={id:'ES-X',code:'C',agency:buyer,stage:'Preparing',due:due+'T14:00',revision:'r1',url:href,links:[]}
 const vote={id:p.id,revision:p.revision,sequence:1,choice:'produce'}
 const check=async(n,response,conditional,held=true)=>{
  body=response
  time=at(n)
  await boardObject(new Request('https://boards.internal/'+board.shard,{method:'POST'}),store)
  assert.deepEqual(calls.splice(0),[[board.url,conditional?{'If-None-Match':'"tail"'}:{}]])
  const saved=db.get(k),archive=db.get(d)
  assert.equal(saved.failure,response===503?'HTTP 503':undefined)
  assert.equal(saved.items.length,0)
  assert.equal(!!saved.listingNotices,held)
  const pages=[{...board,...saved}]
  const run=async(tracked=false)=>plan(combine(pages,Date.parse(time)),{records:[]},tracked?[vote]:[],tracked?[p]:[],time)
  assert.equal((await run()).total,0)
  const [job]=(await run(true)).jobs
  assert.equal(job.type,held?'check source':'prepare')
  if(held){
   assert.equal(job.esbdReview[0].statusNotice,true)
   assert.equal(job.esbdReview[0].outsideFilter,true)
   assert.equal(!!job.esbdReview[0].retained,response===503)
   assert.equal(job.esbdReview[0].esbdTime,undefined)
  }
  const blocks=[{...board,...archive,stale:!!saved.failure,initial:false}]
  const [card]=prepare({blocks,tracker:[{...p,choice:'produce'}]},new Date(time))
  assert.equal(card.phase,held?'Verify date':'Open')
  const item={id:'C',buyer,href,label:'Printed bags',groups:['Bags'],due,kind:'Solicitation',close:'09:00'}
  const peer={...slots.find(x=>x.key==='tx'),checked:time,attempted:time}
  pages.push({...peer,items:[],read:0,missing:{items:[{...item,missingSince:at(0)}]}})
  const [loss]=(await run()).jobs
  assert.equal(loss.type,'missing')
  assert.equal(!!loss.esbdHistory.find(r=>r.outsideFilter)?.statusNotice,held)
  pages.pop()
  pages.push({...peer,read:1,items:[item]})
  const [screen]=(await run()).jobs
  assert.equal(screen.type,held?'verify date':'screen')
  assert.equal(screen.esbdTime,held?undefined:'09:00')
  if(held)assert.ok(screen.esbdLinks.some(r=>r.outsideFilter&&r.statusNotice&&!r.esbdTime))
  return screen.key
 }
 const alert='Postponed bridge inspection'
 const key=await check(0,alert,false)
 assert.equal(await check(1,304,true),key)
 await check(2,503,true)
 assert.notEqual(await check(3,alert,false),key)
 db.get(k).listingNotices=[[0,'Reopened bridge inspection']]
 await check(4,alert,false)
 await check(5,'Bridge inspection',true,false)
 await check(6,304,true,false)
})
