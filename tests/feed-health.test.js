import test from 'node:test'
import assert from 'node:assert/strict'
import {boardHealth,category,cooldown,paused} from '../src/feed-health.js'
import {boardObject,combine,refresh,slots} from '../src/network.js'
import {runFeed,publicFeed} from '../src/market-store.js'
import {feeds} from '../src/markets.js'
const b=slots.find(x=>x.format==='civic')
const at='2026-12-20T00:47:00.000Z',start=Date.parse(at)
const later=h=>new Date(start+h*3600000).toISOString()
test('honor numeric and HTTP-date holds, bound fallback, never retry unbounded durations',()=>{
 for(const retry of ['90000',new Date(later(25)).toUTCString()]){
  const state=cooldown('HTTP 429',null,at,retry)
  assert.equal(state.retryAt,later(25))
  assert.ok(paused(state,start+24*3600000))
  assert.ok(!paused(state,start+25*3600000))
 }
 assert.equal(cooldown('HTTP 403',{failures:30},at,'bad').retryAt,later(168))
 assert.equal(cooldown('HTTP 503',null,at,'bogus').retryAt,later(0.5))
 assert.ok(cooldown('HTTP 429',null,at,'99999999999999').manualHold)
})
test('challenge, restricted, invalid layout and empty are distinct, preserve last success and clear after recovery',async()=>{
 const empty='There are no open bid postings at this time.'
 const ok=await refresh(b,null,at,async()=>new Response(empty))
 assert.equal(boardHealth({...b,...ok},start).condition,'empty')
 const first=await refresh(b,ok,later(8),async()=>new Response('<title>Just a moment...</title>'+empty))
 assert.equal(first.failure,'challenge')
 assert.equal(first.checked,at)
 assert.equal(first.retryAt,later(32))
 const denied=await refresh(b,first,later(32),async()=>new Response(null,{status:403}))
 assert.equal(denied.retryAt,later(80))
 const health=boardHealth({...b,...denied},Date.parse(later(33)))
 assert.equal(health.condition,'restricted')
 assert.equal(health.stale,true)
 assert.equal(health.lastSuccess,at)
 assert.ok(health.nextCheck>=later(80)&&health.nextCheck<later(88))
 const recovered=await refresh(b,denied,later(88),async()=>new Response(empty))
 assert.equal(recovered.failure,undefined)
 assert.equal(recovered.retryAt,undefined)
 assert.equal(boardHealth({...b,...recovered},Date.parse(later(88))).failures,0)
 assert.equal(category('layout'),'layout')
 assert.equal(category('HTTP 503'),'transient')
})
test('multiple page failures remain attributable with original timestamps',()=>{
 const pair=slots.filter(x=>x.format==='tx').slice(0,2)
 const [s]=combine(pair.map((v,i)=>({...v,checked:later(i),failure:i?'layout':'HTTP 429'})),start)
 assert.deepEqual(s.failuresByPage.map(p=>p.condition),['rate_limit','layout'])
 assert.equal(s.health.condition,'mixed')
 assert.equal(s.failuresByPage[0].lastSuccess,at)
})
test('durable host hold survives next rotation without synthetic attempts',async()=>{
 const db=new Map(),old=globalThis.fetch,clock=Date.now
 const store={get:k=>Array.isArray(k)?new Map(k.map(key=>[key,db.get(key)])):db.get(k),put:data=>Object.entries(data).forEach(([k,v])=>db.set(k,v))}
 const run=()=>boardObject(new Request('https://boards.internal/21',{method:'POST'}),store)
 const calls=[]
 try{
  Date.now=()=>start
  globalThis.fetch=async url=>{calls.push(new URL(url).hostname);return new Response(null,{status:429,headers:{'Retry-After':'90000'}})}
  await run()
  Date.now=()=>start+3600000
  await run()
  assert.equal(calls.length,1)
  assert.match(calls[0],/\.bonfirehub\.com$/)
  const deferred=[...db.values()].find(r=>r.failure==='host cooldown')
  assert.equal(deferred.attempted,null)
  assert.equal(deferred.retryAt,later(25))
  Date.now=()=>start+26*3600000
  await run()
  // Slot two also serves Tarrant. Its independent 429 must not
  // count against Bonfire or share the platform's durable hold.
  assert.equal(calls.filter(host=>host.endsWith('.bonfirehub.com')).length,2)
  assert.deepEqual(calls.filter(host=>!host.endsWith('.bonfirehub.com')),['tarrantcountytx.ionwave.net'])
  for(const host of ['bonfirehub.com','tarrantcountytx.ionwave.net'])
   assert.equal(db.get('pause:'+host).retryAt,later(51))
 }finally{Date.now=clock;globalThis.fetch=old}
})
test('core delayed retries and scheduled retries respect the same hold and then recover',async()=>{
 const f=feeds.find(x=>x.key==='fed'),db=new Map()
 db.set('market',{current:{read:1,matched:1,items:[],hash:'old',checked:later(-12)}})
 const store={get:k=>db.get(k),put:(k,v)=>db.set(k,v)}
 let calls=0
 const fetcher=async()=>++calls===1?new Response(null,{status:429,headers:{'Retry-After':'86400'}}):
  Response.json({results:[{'Award ID':'ABCD','Start Date':'2026-12-15',Description:'Promotional items'}]})
 const state=await runFeed(store,f,at,fetcher)
 assert.equal(publicFeed(f,state,at).health.nextCheck,'2026-12-21T10:47:00.000Z')
 await runFeed(store,f,later(1),fetcher,true)
 await runFeed(store,f,later(12),fetcher)
 assert.equal(calls,1)
 const good=await runFeed(store,f,later(34),fetcher)
 assert.equal(calls,2)
 assert.equal(publicFeed(f,good,later(34)).health.condition,'current')
 assert.equal(good.failures,0)
})
test('shared origin denial pauses a separate scheduled object, never shortens hold, unrelated hosts proceed',async()=>{
 const {ReviewLog}=await import('../src/worker.js')
 const {hostGate}=await import('../src/feed-health.js')
 const objects=new Map()
 const env={REVIEW_LOG:{getByName(name){
  if(!objects.has(name)){
   const db=new Map(),storage={get:k=>db.get(k),put:d=>Object.entries(d).forEach(([k,v])=>db.set(k,v))}
   const obj=new ReviewLog({storage},env)
   objects.set(name,{fetch:(url,opts)=>obj.fetch(new Request(url,opts))})
  }
  return objects.get(name)
 }}}
 const f=feeds.find(f=>f.key==='sc')
 const sibling=slots.find(x=>x.format==='scmore')
 const now=Date.now(),pause=new Date(now+36000000).toISOString()
 const gate=hostGate(env,sibling.url)
 assert.equal(await gate(),null)
 await gate({retryAt:pause})
 await gate({retryAt:new Date(now+60000).toISOString()})
 const db=new Map(),storage={get:k=>db.get(k),put:(k,v)=>db.set(k,v)}
 let calls=0
 const held=await runFeed(storage,f,new Date(now).toISOString(),async()=>{calls++},false,env)
 assert.equal(calls,0)
 assert.equal(held.reason,'host cooldown')
 assert.equal(held.retryAt,pause)
 assert.equal(await hostGate(env,'https://www.txsmartbuy.gov/')(),null)
})
test('only fixed diagnostics survive a bad listing, with page and stage attribution',async()=>{
 const ion=slots.find(x=>x.format==='ion')
 const text='<title>Login confidential</title> confidential'
 const next=await refresh(ion,null,at,async url=>url===ion.url?
  new Response('<a href="SourcingEvents.aspx?e=confidential" aria-label="Current Bids">'):
  new Response(text,{headers:{'content-type':'text/html; confidential'}}))
 const [s]=combine([{...ion,...next}],start)
 assert.deepEqual(s.failuresByPage[0].diagnostic,{status:200,page:2,stage:'listing',media:'html',title:'login',bytes:Buffer.byteLength(text)})
 assert.doesNotMatch(JSON.stringify(next),/confidential/)
 assert.equal(next.failure,'login')
 assert.equal(category(next.failure),'restricted')
 assert.equal(next.retryAt,later(24))
 const ok=await refresh(b,next,later(8),async()=>new Response('There are no open bid postings at this time.'))
 assert.equal(ok.diagnostic,undefined)
 assert.equal(ok.failure,undefined)
})
test('chunked oversized or partial listings never advance a successful check',async()=>{
 let cancelled=false
 const data=new ReadableStream({pull(c){c.enqueue(new Uint8Array(500000))},cancel(){cancelled=true}})
 const bad=await refresh(b,null,at,async()=>new Response(data))
 assert.equal(bad.failure,'large')
 assert.equal(bad.diagnostic.bytes,2000000)
 assert.equal(bad.diagnostic.overLimit,true)
 assert.ok(cancelled)
 const partial=await refresh(b,null,at,async()=>new Response('There are no open bid postings at this time.',{status:206}))
 assert.equal(partial.failure,'HTTP 206')
 assert.equal(partial.checked,b.checked)
 assert.equal(partial.diagnostic.stage,'headers')
 const redirect=await refresh(b,null,at,async()=>new Response(null,{status:302,headers:{location:'https://example.org/private'}}))
 assert.equal(redirect.diagnostic.status,302)
 assert.doesNotMatch(JSON.stringify(redirect),/example.org/)
})
test('rotating shards bound fanout, serialize shared origins and drain after a shard failure',async()=>{
 const {dispatchShards,dueAt}=await import('../src/network.js')
 for(let h=0;h<8;h++){
  const due=slots.filter(b=>dueAt(b,h))
  const hosts=new Set(),seen=new Set()
  let running=0,peak=0
  await assert.rejects(dispatchShards(h,async id=>{
   assert.ok(!seen.has(id))
   seen.add(id)
   const group=new Set(due.filter(b=>b.shard===id).map(b=>new URL(b.url).hostname))
   for(const host of group){assert.ok(!hosts.has(host));hosts.add(host)}
   peak=Math.max(peak,++running)
   await new Promise(resolve=>setTimeout(resolve,1))
   running--
   for(const host of group)hosts.delete(host)
   if(id===due[0].shard)throw Error('outage')
  }),e=>e.errors?.length===1&&e.errors[0].message==='outage')
  assert.deepEqual(seen,new Set(due.map(b=>b.shard)))
  assert.ok(peak>1&&peak<=6)
 }
})
test('scheduled markets and shards share the same six lanes, including NYC, SC, and historical feeds',async()=>{
 const {dispatchShards,dueAt}=await import('../src/network.js')
 const {scheduledFeeds}=await import('../src/market-store.js')
 const core=scheduledFeeds(Date.parse(later(10)))
 assert.equal(core.length,feeds.length)
 for(let tick=0;tick<8;tick++){
  const active=new Set(),seen=new Set()
  let running=0
  await dispatchShards(tick,async job=>{
   const tasks=typeof job==='number'?slots.filter(b=>b.shard===job&&dueAt(b,tick)):[job]
   const origins=new Set(tasks.map(x=>new URL(x.url).hostname))
   for(const host of origins){assert.ok(!active.has(host),host);active.add(host)}
   for(const task of tasks){assert.ok(!seen.has(task.key));seen.add(task.key)}
   assert.ok(++running<=6)
   await new Promise(resolve=>setTimeout(resolve,1))
   for(const host of origins)active.delete(host)
   running--
  },core)
  assert.equal(seen.size,core.length+slots.filter(b=>dueAt(b,tick)).length)
 }
})
test('a core 429 stops all scheduled sibling pages even on local write failure',async()=>{
 const {ReviewLog}=await import('../src/worker.js')
 const {scheduleBoards,dueAt}=await import('../src/network.js')
 const {refreshMarket}=await import('../src/market-store.js')
 const f=feeds.find(f=>f.key==='sc')
 const objects=new Map(),clock=Date.now,original=globalThis.fetch
 const env={REVIEW_LOG:{getByName(name){
  if(!objects.has(name)){
   const db=new Map(),storage={
    get:k=>Array.isArray(k)?new Map(k.map(x=>[x,db.get(x)])):db.get(k),
    put:(k,v)=>{
     if(k==='market')throw Error('local outage')
     for(const [key,value] of Object.entries(k))db.set(key,value)
    }}
   const obj=new ReviewLog({storage},env)
   objects.set(name,{db,fetch:(url,opts)=>obj.fetch(new Request(url,opts))})
  }
  return objects.get(name)
 }}}
 const calls=[]
 try{
  Date.now=()=>start
  globalThis.fetch=async url=>{
   calls.push(url)
   return new Response(null,{status:url.includes('scbo.sc.gov')?429:503,headers:url.includes('scbo.sc.gov')?{'retry-after':'86400'}:{}})
  }
  await assert.rejects(scheduleBoards(env,[f],refreshMarket),e=>e.errors?.[0].message==='local outage')
  assert.equal(calls.filter(u=>u.includes('scbo.sc.gov')).length,1)
  assert.ok(calls.some(u=>u.includes('txsmartbuy')))
  const siblings=slots.filter(b=>b.format==='scmore'&&dueAt(b,Math.floor(start/3600000)))
  assert.equal(siblings.length,2)
  for(const b of siblings){
   const value=objects.get('notice-batches-v2-'+b.shard).db.get('board:'+b.key)
   assert.equal(value.retryAt,later(24))
   assert.equal(value.attempted,null)
   assert.equal(value.failure,'host cooldown')
   assert.equal(value.checked,b.checked)
  }
 }finally{globalThis.fetch=original;Date.now=clock}
})
test('core rejects partial and oversized listings without replacing the prior directory or data',async()=>{
 const f=feeds.find(f=>f.key==='ny')
 const db=new Map([['market',{current:{hash:'prior',checked:at}}],['directory',{checked:at}]])
 const storage={get:k=>db.get(k),put:(k,v)=>db.set(k,v)}
 let cancelled=false
 for(const [body,status,reason,h] of [['[]',206,'HTTP 206',1],[new ReadableStream({
  pull(c){c.enqueue(new Uint8Array(750000))},cancel(){cancelled=true}
 }),200,'large',3]]){
  const result=await runFeed(storage,f,later(h),async()=>new Response(body,{status}))
  assert.equal(result.reason,reason)
  assert.equal(result.current.hash,'prior')
  assert.equal(db.get('directory').checked,at)
 }
 assert.ok(cancelled)
})
test('page freshness is independent of listing counts and initial or stale pages remain visible',()=>{
 const pair=slots.filter(b=>b.format==='tx').slice(0,2).map((b,i)=>({...b,read:i,checked:at,attempted:at}))
 const [fresh]=combine(pair,start)
 assert.deepEqual(fresh.pageConditions,{current:1,empty:1})
 assert.equal(fresh.health.condition,'current')
 delete pair[1].attempted
 const [mixed]=combine(pair,start)
 assert.equal(mixed.health.condition,'mixed')
 assert.equal(mixed.refreshed,1)
 assert.deepEqual(mixed.pageConditions,{empty:1,initial:1})
 pair[1].checked=later(-12)
 assert.equal(combine(pair,start)[0].pageConditions.stale,1)
})
test('coverage page detail is opt-in and cannot credit a retained listing after failure',()=>{
 const pair=slots.filter(b=>b.format==='tx').slice(0,2).map((b,i)=>({...b,read:1,checked:at,attempted:at,
  failure:i?'HTTP 403':undefined,listingKeys:[['private test','agency']],listed:4,pageLinks:{highest:null},etag:'private test'}))
 assert.equal(combine(pair,start)[0].observations,undefined)
 const [a,b]=combine(pair,start,true)[0].observations
 assert.ok(a.page>0&&a.identified&&a.measured&&a.navigation)
 assert.equal(b.health.condition,'restricted')
 assert.ok(!b.identified&&!b.measured&&!b.navigation)
 assert.doesNotMatch(JSON.stringify([a,b]),/private test|listingKeys|etag|items|https:/)
})
test('delayed public listing failures preserve data and distinguish request and body timeouts without logging messages',async()=>{
 const board=slots.find(x=>x.format==='gc')
 const clock=Date.now
 let now=start
 Date.now=()=>now
 try{
  for(const stage of ['request','body']){
   for(const [name,transport] of [['TimeoutError','timeout'],['AbortError','aborted'],['TypeError','unknown']]){
    let calls=0
    const next=await refresh(board,board,at,async()=>{
     calls++
     now+=16000
     const error=Object.assign(Error('private detail'),{name})
     if(stage==='request')throw error
     return new Response(new ReadableStream({start(controller){controller.error(error)}}))
    })
    assert.equal(calls,1)
    assert.equal(next.failure,'unavailable')
    assert.equal(next.diagnostic.stage,stage)
    assert.equal(next.diagnostic.duration,'15s+')
    assert.equal(next.diagnostic.transport,transport)
    assert.equal(next.retryAt,later(.5))
    assert.deepEqual(next.items,board.items)
    assert.doesNotMatch(JSON.stringify(next.diagnostic),/private detail/)
   }
  }
 }finally{Date.now=clock}
})
test('HTTP 200 bot interstitial preserves last success and respects longer issuer holds',async()=>{
 const empty='There are no open bid postings at this time.'
 for(const mark of ['&#39;',"'","’",'&apos;','&#x27;']){
  const title='Making sure you'+mark+'re not a bot!'
  const r=await refresh(b,null,at,async()=>new Response('<title>'+title+'</title>PRIVATE'+empty,
   {headers:{'retry-after':'172800'}}))
  assert.equal(r.failure,'challenge')
  assert.equal(r.retryAt,later(48))
  assert.equal(r.checked,b.checked)
  assert.deepEqual(r.items,b.items)
  assert.equal(r.diagnostic.stage,'listing')
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE|Making sure/)
  const ok=await refresh(b,null,at,async()=>new Response('<title>Bid Postings</title>'+title+empty))
  assert.equal(ok.failure,undefined)
 }
})
test('Civic parser peers use distinct recent hosts and exact diagnostics only on detailed reads',()=>{
 const diagnostic={page:1,stage:'parser',status:200,bytes:1072,title:'other',media:'html'}
 const row=(key,patch={})=>({...b,key,url:'https://'+key+'.example.org/bids.aspx',
  attempted:at,diagnostic,failure:'layout',...patch})
 const boards=[row('a'),row('b'),row('c',{url:row('a').url}),row('d',{attempted:later(-1)}),
  row('e',{failure:'challenge'}),row('f',{format:'howard'}),row('g',{attempted:later(49)}),
  ...[{title:'postings'},{bytes:1071},{status:403},{stage:'listing'},{media:'text'},{page:2}]
   .map((patch,i)=>row('p'+i,{diagnostic:{...diagnostic,...patch}}))]
 const now=Date.parse(later(48))
 const normal=combine(boards,now)
 const result=combine(boards,now,true)
 assert.deepEqual(result.map(x=>x.parserPeers?.otherHosts||0),boards.map((_,i)=>i<3?1:0))
 assert.deepEqual(result.map(({parserPeers,...r})=>r),normal)
 assert.equal(result[0].health.condition,'layout')
 assert.equal(result[4].health.condition,'challenge')
 assert.ok(combine(boards.slice(0,3),now+1,true).every(x=>!x.parserPeers))
 assert.ok(!('parserPeers' in diagnostic))
})
test('redirect scope is bounded to a category, never followed, and retains previous data and holds',async()=>{
 for(const [status,location,expected] of [[301,'/private?token=x','same origin'],[302,'//other.example.org/private','other origin'],
  [303,'http://other.example.org/','invalid'],[307,'https://private@other.example.org','invalid'],
  [308,'http:////[','invalid'],[302,'','absent']]){
  let calls=0
  const next=await refresh(b,null,at,async(url,options)=>{
   assert.equal(++calls,1)
   assert.equal(options.redirect,'manual')
   return new Response(null,{status,headers:{location,'retry-after':'86400'}})
  })
  assert.equal(next.failure,'HTTP '+status)
  assert.equal(next.diagnostic.redirect,expected)
  assert.equal(next.retryAt,later(24))
  assert.equal(next.checked,b.checked)
  assert.deepEqual(next.items,b.items)
  assert.doesNotMatch(JSON.stringify(next.diagnostic),/private|token|example/)
 }
})
