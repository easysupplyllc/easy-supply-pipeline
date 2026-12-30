import test from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync,gunzipSync} from 'node:zlib'
import {boardObject,slots,secondaryHash,combine} from '../src/network.js'
import {register,registerSecondary,unpackSecondary,ArchiveUnavailable} from '../src/register.js'
import {officeLeads} from '../scripts/office-leads.mjs'

const at='2026-12-26T02:00:00.000Z'
const next='2026-12-26T03:00:00.000Z'
const stamp='2026-12-26'
const make=i=>{
 const suffix=i.toString(16).padStart(12,'0')
 return {id:'BA-'+suffix,kind:'Solicitation',label:'County paper towels and printed items – long public notice '+suffix,
  buyer:'COUNTY OF EXAMPLE',state:'NY',posted:stamp,due:'2027-01-12',groups:[],
  href:'https://bidauthor.com/bid/county-of-example-ny-paper-towels-and-printed-items-'+suffix}
}
const history=Array.from({length:750},(_,i)=>register([make(i)],null,at).rows[0])
const current=Array.from({length:40},(_,i)=>make(1000+i))
const old={checked:at,rows:history,omitted:0}
const entries=rows=>({checked:next,initial:false,stale:false,key:'syndication',platform:'BidAuthor',state:'US',...rows})
const decode=async value=>{
 const shard=slots.find(b=>b.key==='syndication').shard
 const result=await boardObject(new Request('https://boards.internal/'+shard+'?directory'),{
  list:({prefix})=>new Map([[prefix+'syndication',structuredClone(value)]])
 })
 return (await result.json()).updates['dir:syndication']
}
test('only removed secondary history is packed and the same shard returns complete rows',async()=>{
 const normal=register(current,old,next)
 assert.ok(normal.omitted>0)
 const stored=await registerSecondary(current,old,next)
 assert.ok(stored.removedGzip instanceof Uint8Array)
 assert.ok(stored.removedGzip.length+Buffer.byteLength(JSON.stringify(stored.rows))<=114000)
 assert.deepEqual(stored.rows,register(current,null,next).rows)
 assert.equal(stored.omitted,history.length)
 const expanded=await decode(stored)
 assert.equal(expanded.omitted,0)
 assert.deepEqual(expanded.rows,stored.rows.concat(history.map(r=>{const x=r.slice();x[6]=stamp;return x})))
 assert.deepEqual(await unpackSecondary(await registerSecondary(current,stored,next)),expanded)
 const again=await unpackSecondary(await registerSecondary([...current,make(4)],stored,next))
 assert.equal(again.rows.length,expanded.rows.length)
 assert.equal(again.rows.filter(r=>!r[6]).length,41)
 assert.equal(again.rows.find(r=>r[0]===make(4).id)[6],'')
 assert.equal((await registerSecondary([],stored,'2027-01-27T03:00:00.000Z')).rows.length,40)
})
test('prior omissions remain visible after packing and reassigned IDs stay independently checkable',async()=>{
 const store=await registerSecondary(current,{...old,omitted:33},next)
 const data=await decode(store)
 assert.equal(data.historyGap,stamp)
 assert.equal(data.omitted,0)
 assert.deepEqual(officeLeads({blocks:[entries(data)]},next).excluded,['syndication'])
 const again=await registerSecondary(current,store,'2026-12-27T00:00:00.000Z')
 assert.equal(again.historyGap,stamp)
 assert.equal((await registerSecondary([],again,'2027-01-27T00:00:00.000Z')).historyGap,undefined)
 const alias={...make(5),buyer:'COUNTY OF ALBANY'}
 const merged=await decode(await registerSecondary([...current,alias],old,next))
 assert.deepEqual(officeLeads({blocks:[entries(merged)]},next).conflicts,['syndication/'+alias.id])
})
test('corrupt archive, mismatched count and oversized expansion retain ordinary rows with explicit gaps',async()=>{
 const stored=await registerSecondary(current,old,next)
 const corrupt=stored.removedGzip.slice()
 corrupt[3]=255
 for(const patch of [{removedGzip:corrupt},{removedCount:32},{removedGzip:gzipSync('x'.repeat(300001))},
  {removedCount:1,removedGzip:gzipSync(JSON.stringify([['bad']]))},{removedGzip:'bad'}]){
  const damaged={...stored,...patch}
  const result=await decode(damaged)
  assert.equal(result.failed,true)
  assert.deepEqual(result.rows,stored.rows)
  assert.equal(result.omitted,history.length)
  assert.equal((await registerSecondary(current,damaged,next)).historyGap,stamp)
 }
 const many=await decode(await registerSecondary(current,{...old,rows:Array.from({length:2400},(_,i)=>
  register([make(i+3000)],null,at).rows[0])},next))
 assert.ok(many.omitted>0)
 assert.equal(many.omitted+many.rows.length,2440)
 assert.equal(many.rows.filter(r=>!r[6]).length,current.length)
 assert.deepEqual(await registerSecondary(current,null,next),register(current,null,next))
})
test('an unchanged capture cannot erase a known pre-upgrade gap before retention ends',async()=>{
 const {directory}=await import('../src/directory.js')
 const shard=slots.find(b=>b.key==='syndication').shard
 const capture=async checked=>{
  const env={REVIEW_LOG:{getByName(name){
   return {fetch:async()=>name==='notice-batches-v2-'+shard?
    Response.json({shard,updates:{'dir:syndication':{...old,rows:history.slice(0,2),checked}}}):
    new Response(null,{status:503})}
  }}}
  const data=await (await directory(env)).json()
  return data.blocks.find(x=>x.key==='syndication')
 }
 assert.equal((await capture('2026-12-26T01:47:58.176Z')).historyGap,undefined)
 assert.equal((await capture(next)).historyGap,stamp)
 assert.equal((await capture('2027-01-25T23:59:59.000Z')).historyGap,stamp)
 assert.equal((await capture('2027-01-26T00:00:00.000Z')).historyGap,undefined)
})

test('at the expanded ceiling, smaller rows cannot jump earlier removals and churn cannot clear a gap',async()=>{
 const prior={checked:at,rows:[],omitted:0}
 // Fill to within one long record. The tail would fit after skipping
 // its predecessor. Preserve source order, not the shortest title.
 let size=2
 for(let i=0;i<1800;i++){
  const r=register([{...make(5000+i),label:'Large '+('x'.repeat(160))}],null,at).rows[0]
  r[6]=stamp
  const bytes=Buffer.byteLength(JSON.stringify(r))+1
  if(size+bytes>300000){
   const tail=register([{...make(9999),label:'Short'}],null,at).rows[0]
   tail[6]=stamp
   const adjustment=300000-size-Buffer.byteLength(JSON.stringify(tail))-2
   // Change the preceding payload to leave only enough room for the short row.
   const last=prior.rows.at(-1)
   if(adjustment<0)last[1]=last[1].slice(0,adjustment)
   prior.rows.push(r,tail)
   break
  }
  size+=bytes
  prior.rows.push(r)
 }
 assert.ok(Buffer.byteLength(JSON.stringify([...prior.rows.slice(0,-2),prior.rows.at(-1)]))<=300000)
 assert.ok(Buffer.byteLength(JSON.stringify(prior.rows.slice(0,-1)))>300000)
 // Fill the additional plain prefix with identically sized rows.
 // The original long/short pair now straddles the compressed tail.
 const count=Math.floor(24000/(Buffer.byteLength(JSON.stringify(prior.rows[0]))+1))
 prior.rows.unshift(...Array.from({length:count},(_,n)=>{
  const item=make(7000+n)
  return prior.rows[0].with(0,item.id).with(4,item.href)
 }))
 const packed=await registerSecondary(current,prior,next)
 assert.equal(packed.rows.length,current.length+count)
 const full=await unpackSecondary(packed)
 assert.equal(full.omitted,2)
 assert.deepEqual(full.rows.slice(current.length),prior.rows.slice(0,-2))
 let saved=packed
 for(let i=1;i<=30;i++){
  const when=new Date(Date.parse(next)+86400000*i).toISOString()
  const live=Array.from({length:40},(_,j)=>({...make(20000+40*i+j),due:'2027-03-01'}))
  saved=await registerSecondary(live,saved,when)
  const view=await unpackSecondary(saved)
  assert.deepEqual(view.rows.filter(r=>!r[6]),register(live,null,when).rows)
  assert.ok(view.historyGap>=stamp)
  assert.equal(view.failed,undefined)
  assert.ok(new Set(view.rows.map(r=>r[0])).size===view.rows.length)
  assert.ok(Buffer.byteLength(JSON.stringify(view.rows.filter(r=>r[6])))<=324000)
  if(saved.removedGzip)assert.ok(gunzipSync(saved.removedGzip).length<=300000)
  assert.ok((saved.removedGzip?.length||0)+Buffer.byteLength(JSON.stringify(saved.rows))<=115000)
 }
})

test('a noisy archive retains a larger stable prefix than plain fallback within both budgets',async()=>{
 const {createHash}=await import('node:crypto')
 const noise=i=>createHash('sha512').update(String(i)).digest('base64url')
 const prior={checked:at,rows:Array.from({length:750},(_,i)=>{
  const row=register([make(3000+i)],null,at).rows[0]
  row[1]=noise(3*i)+noise(3*i+1).slice(0,70)
  row[4]='https://bidauthor.com/bid/'+noise(3*i+2)+'-'+row[0].slice(3)
  row[6]=i%2?'2026-12-25':stamp
  return row
 }),omitted:0}
 const ordered=prior.rows.slice().sort((a,b)=>b[6].localeCompare(a[6]))
 assert.ok(Buffer.byteLength(JSON.stringify(ordered))<300000)
 assert.ok(gzipSync(JSON.stringify(ordered)).length>115000)
 const plain=register(current,{...prior,rows:ordered},next)
 const packed=await registerSecondary(current,prior,next)
 const expanded=await decode(packed)
 assert.ok(expanded.rows.length>plain.rows.length)
 assert.ok(packed.removedGzip.length+Buffer.byteLength(JSON.stringify(packed.rows))<=114000)
 assert.deepEqual(packed.rows,register(current,null,next).rows)
 assert.ok(expanded.omitted>0)
 assert.equal(expanded.omitted+packed.removedCount,ordered.length)
 assert.deepEqual(expanded.rows.slice(current.length),ordered.slice(0,packed.removedCount))
 const saved=await registerSecondary(current,packed,next)
 assert.equal(saved.historyGap,stamp)
 assert.deepEqual((await decode(saved)).rows,expanded.rows)
 const bad=await decode({...packed,removedGzip:packed.removedGzip.slice(0,-1)})
 assert.ok(bad.failed&&bad.historyGap)
 assert.equal(bad.omitted,ordered.length)
 assert.deepEqual(bad.rows,packed.rows)
})

test('a codec interruption after a useful prefix cannot turn into a capacity omission',async()=>{
 const {createHash}=await import('node:crypto')
 const noise=i=>createHash('sha512').update(String(i)).digest('base64url')
 const rows=Array.from({length:415},(_,i)=>({...make(4000+i),
  label:noise(3*i)+noise(3*i+1).slice(0,70),
  href:'https://bidauthor.com/bid/'+noise(3*i+2)+'-'+make(4000+i).id.slice(3)}))
 // Store a real bounded first register, then replace every noisy
 // live row. The second register needs several prefix attempts.
 const prior=await registerSecondary(rows.slice(0,235),{...old,rows:history.slice(0,300)},next)
 assert.equal(prior.removedCount,300)
 const replacement=rows.slice(235)
 const refresh=protect=>registerSecondary(replacement,prior,'2026-12-27T04:00:00.000Z',protect)
 const expected=await refresh(true)
 assert.ok(expected.removedCount>235&&expected.removedCount<535)
 assert.equal((await decode(expected)).omitted,535-expected.removedCount)
 const codec=globalThis.CompressionStream
 for(const message of ['offline','archive size']){
  let calls=0
  try{
   globalThis.CompressionStream=class extends codec {
    constructor(method){
     if(++calls===4)throw Error(message)
     super(method)
    }
   }
   const partial=await refresh(false)
   assert.ok(partial.removedCount>0)
   calls=0
   await assert.rejects(refresh(true),ArchiveUnavailable)
   assert.equal(calls,4)
  }finally{globalThis.CompressionStream=codec}
  assert.deepEqual(await refresh(true),expected)
 }
})

test('retiring a sealed secondary prefix preserves other gaps and never retires an unsealed capture',async()=>{
 const stored=await registerSecondary(current,old,next)
 const {removedThrough,...legacy}=stored
 assert.equal(removedThrough,stamp)
 assert.deepEqual(await decode(legacy),await decode(stored))
 const stale={...stored,removedThrough:'2026-12-25'}
 assert.equal((await decode(stale)).historyGap,true)
 assert.equal((await decode(stale)).rows.length,current.length)
 const checked='2027-01-21T13:00:00.000Z'
 const retry='2027-01-26T00:00:00.000Z'
 const codec=globalThis.DecompressionStream
 try{
  globalThis.DecompressionStream=class {constructor(){throw Error('archive size')}}
  await assert.rejects(registerSecondary(current,{...legacy,checked},retry,true),ArchiveUnavailable)
  await assert.rejects(registerSecondary(current,{...stored,checked},'2027-01-25T23:59:59.999Z',true),ArchiveUnavailable)
  for(const [missing,expected] of [[0,'2027-01-02'],[1,'2027-01-21']]){
   const prior={...stored,checked,historyGap:'2027-01-02',omitted:stored.removedCount+missing}
   const result=await registerSecondary(current,prior,retry,true)
   assert.equal(result.historyGap,expected)
   assert.equal(result.omitted,0)
   assert.deepEqual(result.rows,stored.rows)
  }
 }finally{globalThis.DecompressionStream=codec}
})

test('loss of archive bytes cannot look complete even if the old omission counter also resets',async()=>{
 const packed=await registerSecondary(current,old,next)
 const {removedGzip,...truncated}=packed
 assert.ok(removedGzip.length>0)
 for(const omitted of [0,packed.omitted]){
  const lost={...truncated,omitted}
  const view=await decode(lost)
  assert.equal(view.failed,true)
  assert.equal(view.historyGap,true)
  assert.deepEqual(view.rows,packed.rows)
  const recovered=await registerSecondary(current,lost,'2026-12-28T00:00:00.000Z')
  assert.equal(recovered.historyGap,'2026-12-28')
  assert.equal(recovered.omitted,0)
  assert.deepEqual(recovered.rows,packed.rows)
 }
})

test('changing entropy and codec outages preserve the live prefix and age only the latest gap',async()=>{
 const {createHash}=await import('node:crypto')
 const noise=i=>createHash('sha512').update(String(i)).digest('base64url')
 const day=n=>new Date(Date.parse(next)+n*86400000).toISOString()
 const batch=(first,noisy=false)=>Array.from({length:250},(_,i)=>{
  const row=make(first+i)
  row.due='2027-04-15'
  if(noisy){
   row.label=noise(first+i)+noise(90000+first+i).slice(0,65)
   row.href='https://bidauthor.com/bid/'+noise(first+50000+i)+'-'+row.id.slice(3)
  }
  return row
 })
 let saved=null,firstLoss
 for(let i=0;i<6;i++){
  const rows=batch(i*250,i%2===0)
  const previous=await unpackSecondary(saved)
  saved=await registerSecondary(rows,saved,day(i))
  const view=await decode(saved)
  const live=register(rows,null,day(i)).rows
  const removed=(previous?.rows||[]).map(r=>{const x=r.slice();x[6]||=day(i).slice(0,10);return x})
  assert.deepEqual(view.rows,live.concat(removed.slice(0,removed.length-view.omitted)))
  assert.equal(view.rows.length+view.omitted,live.length+removed.length)
  if(view.omitted&&!firstLoss)firstLoss=i
  if(i>firstLoss)assert.ok(view.historyGap)
 }
 assert.ok(firstLoss&&saved.removedGzip)
 const disabled=async(name,fn)=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,name)
  try{Object.defineProperty(globalThis,name,{value:undefined,configurable:true});return await fn()}
  finally{Object.defineProperty(globalThis,name,original)}
 }
 const rows=batch(5000)
 const fallback=await disabled('CompressionStream',()=>registerSecondary(rows,saved,day(6)))
 assert.ok(fallback.omitted>0&&!fallback.removedGzip)
 assert.deepEqual(fallback.rows.slice(0,250),register(rows,null,day(6)).rows)
 const repacked=await registerSecondary(batch(6000),fallback,day(7))
 assert.ok(repacked.removedGzip)
 assert.equal((await decode(repacked)).historyGap,day(6).slice(0,10))
 const lost=await disabled('DecompressionStream',()=>registerSecondary(rows,repacked,day(8)))
 const latest=day(8).slice(0,10)
 assert.equal(lost.historyGap,latest)
 const view=await decode(lost)
 assert.deepEqual(view.rows.filter(r=>!r[6]),register(rows,null,day(8)).rows)
 assert.equal(view.rows.length,500)
 assert.equal(view.omitted,0)
 const edge=await registerSecondary(rows,lost,day(38))
 assert.equal((await decode(edge)).historyGap,latest)
 const aged=await registerSecondary(rows,edge,day(39))
 assert.equal(aged.historyGap,undefined)
 assert.deepEqual(aged,register(rows,null,day(39)))
})

test('conditional reads age removals but never renew a different or failed directory',async t=>{
 const b=slots.find(b=>b.key==='syndication')
 const board='board:'+b.key,dir='dir:'+b.key
 const saved=await registerSecondary(current,{...old,omitted:9},next)
 const previous='2027-01-25T20:47:00.000Z'
 const body=JSON.stringify({items:current.map(i=>({tags:['open_bid','NY'],url:i.href,title:i.label,
  date_published:i.posted,summary:i.buyer+' · Due Feb 12, 2027'}))})
 const headers=[]
 let now,reply
 const db=new Map()
 t.mock.method(Date,'now',()=>now)
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(url,b.url)
  headers.push(opts.headers)
  return reply
 })
 const store={
  get:k=>Array.isArray(k)?new Map(k.map(key=>[key,key.startsWith('board:')&&key!==board?
   {attempted:new Date(now).toISOString()}:db.get(key)])):db.get(k),
  put:entries=>{for(const [key,v] of Object.entries(entries))db.set(key,structuredClone(v))}
 }
 async function run(step,status=304,etag='"old"'){
  now=Date.parse(previous)+step*b.every*3600000
  reply=new Response(status===200?body:null,{status,headers:{etag}})
  const count=headers.length
  await boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
  assert.equal(headers.length,count+1)
  return decode(db.get(dir))
 }
 // Matching timestamps alone cannot authenticate the register. A
 // missed tick followed by a 304 would promote an unrelated body.
 for(const mode of ['active','board','archive','count','missing stamp','interrupted']){
  db.clear()
  db.set(dir,{...saved,checked:previous})
  await run(0,200)
  assert.ok(db.get(dir).removedGzip)
  if(mode==='active'||mode==='interrupted')db.get(dir).rows[0][0]='BA-111111111111'
  if(mode==='interrupted'){
   const failed=await run(1,503)
   assert.equal(failed.failed,true)
   assert.equal(failed.historyGap,true)
   assert.deepEqual(headers.at(-1),{})
  }
  if(mode==='board')db.get(board).read++
  if(mode==='archive')db.get(dir).removedGzip[14]^=1
  if(mode==='count')delete db.get(dir).removedCount
  if(mode==='missing stamp')delete db.get(board).secondarySha256
  const restored=await run(2,200,'"renewed"')
  assert.deepEqual(headers.at(-1),{},mode)
  assert.equal(restored.historyGap,'2027-01-26')
  assert.equal(restored.rows.filter(r=>!r[6]).length,40)
  assert.ok(!restored.rows.some(r=>r[0]==='BA-111111111111'))
  assert.equal((await run(3,304,'"renewed"')).historyGap,'2027-01-26')
  assert.deepEqual(headers.at(-1),{'If-None-Match':'"renewed"'})
 }
 db.clear()
 db.set(dir,{...saved,checked:previous})
 await run(0,200)
 const packedBytes=db.get(dir).removedGzip
 const codec=Object.getOwnPropertyDescriptor(globalThis,'DecompressionStream')
 try{
  Object.defineProperty(globalThis,'DecompressionStream',{value:undefined,configurable:true})
  const interrupted=await run(1)
  assert.equal(interrupted.historyGap,true)
  assert.equal(interrupted.failed,true)
  assert.deepEqual(db.get(dir).removedGzip,packedBytes)
 }finally{Object.defineProperty(globalThis,'DecompressionStream',codec)}
 const intact=await decode(db.get(dir))
 assert.equal(intact.rows.length,790)
 assert.equal(intact.failed,undefined)
 const delayed=await run(3)
 assert.deepEqual(headers.at(-1),{'If-None-Match':'"old"'})
 assert.equal(delayed.rows.length,40)
 assert.equal(delayed.historyGap,undefined)
 assert.deepEqual(db.get(dir).removedGzip,packedBytes)
 for(const packed of [true,false]){
  const baseline=packed?saved:{...register(current,null,next),historyGap:stamp}
  for(const mode of ['normal','missing','failed','mismatch','validator','outage']){
   db.clear()
   db.set(board,{checked:previous,attempted:previous,downloaded:previous,read:40,items:[],etag:'"old"'})
   db.get(board).secondarySha256=await secondaryHash(db.get(board),{...baseline,checked:previous})
   if(mode!=='missing')db.set(dir,{...baseline,checked:mode==='mismatch'?next:previous,failed:mode==='failed'})
   const before=await run(1,mode==='outage'?503:304,mode==='validator'?'"other"':'W/"old"')
   assert.deepEqual(headers.at(-1),['missing','failed','mismatch'].includes(mode)?{}:{'If-None-Match':'"old"'})
   if(mode==='normal'){
    assert.equal(before.historyGap,stamp)
    assert.equal(before.rows.length,packed?790:40)
    const after=await run(2)
    assert.equal(after.historyGap,undefined)
    assert.deepEqual(after.rows,baseline.rows)
    assert.deepEqual(db.get(dir).removedGzip,baseline.removedGzip)
    continue
   }
   assert.equal(before.failed,true)
   assert.notEqual(before.checked,new Date(now).toISOString())
   assert.equal(db.get(board).etag,undefined)
   if(mode!=='missing')assert.deepEqual(db.get(dir).removedGzip,baseline.removedGzip)
   // An unsolicited 304 without a validator is an HTTP failure.
   // Respect the resulting eight-hour cooldown before recovery.
   const recovered=await run(['failed','mismatch','missing'].includes(mode)?9:5,200,'"fresh"')
   assert.deepEqual(headers.at(-1),{})
   assert.equal(recovered.failed,undefined)
   assert.equal(recovered.rows.filter(r=>!r[6]).length,40)
   if(['failed','mismatch','missing'].includes(mode))assert.equal(recovered.historyGap,'2027-01-26')
   assert.equal(db.get(board).etag,'"fresh"')
  }
 }
 // The 24-hour limit only governs HTTP. A full read still needs to
 // know whether old IDs can become removals. Check the failed pair
 // again on every retry, even after losing the HTTP validator.
 const expose=()=>combine([{...b,...db.get(board)}],now,true)[0].secondaryCapture
 for(const mode of ['expired','invalid tag','unconditional','legacy time','lost seal','lost board','after failure','missing','twice']){
  db.clear()
  db.set(dir,register([],null,previous))
  await run(0,200,mode==='unconditional'?'bad':'"old"')
  const prior=db.get(board)
  if(mode==='invalid tag')prior.etag='bad'
  if(mode==='lost board')db.delete(board)
  if(mode==='lost seal')delete prior.secondarySha256
  if(mode==='legacy time'){
   delete db.get(dir).witnessed
   delete prior.secondarySha256
   delete prior.etag
   db.get(dir).checked=next
  }
  if(mode==='after failure')await run(1,503)
  if(mode==='missing')db.delete(dir)
  else db.get(dir).rows[0]=register([make(77777)],null,previous).rows[0]
  if(mode==='twice'||mode==='missing'){
   for(const hour of [24,36]){
    const stale=await run(hour,503)
    assert.deepEqual(headers.at(-1),{})
    assert.equal(stale.failed,true)
    assert.equal(stale.historyGap,true)
    assert.deepEqual(stale.rows,[])
    assert.equal(expose().retrieval,'retained')
    if(mode==='twice')assert.equal(db.get(dir).rows[0][0],make(77777).id)
   }
   const snapshot=structuredClone(db),put=store.put
   store.put=()=>{throw Error('interrupted atomic write')}
   await assert.rejects(run(60,200),e=>e instanceof AggregateError&&e.errors[0]?.message==='interrupted atomic write')
   store.put=put
   assert.deepEqual(db,snapshot)
  }
  const restored=await run(mode==='twice'||mode==='missing'?61:24,200,'"fresh"')
  assert.deepEqual(headers.at(-1),{})
  assert.equal(restored.rows.length,40,mode)
  assert.equal(restored.historyGap,new Date(now).toISOString().slice(0,10),mode)
  assert.deepEqual(expose(),{archivePending:false,retrieval:'downloaded',validatorBound:true})
  const renewed=await run(mode==='twice'||mode==='missing'?62:25,304,'"fresh"')
  assert.equal(renewed.historyGap,restored.historyGap)
  assert.deepEqual(headers.at(-1),{'If-None-Match':'"fresh"'})
  assert.deepEqual(expose(),{archivePending:false,retrieval:'revalidated',validatorBound:true})
  const details=combine([{...b,...db.get(board)}],now,true)
  assert.equal(JSON.stringify(details).includes(db.get(board).secondarySha256),false)
  assert.equal(JSON.stringify(details).includes('\\"fresh\\"'),false)
  assert.equal(combine([{...b,...db.get(board)}],now)[0].secondaryCapture,undefined)
 }
 // A full response cannot reconstruct removed rows. An interrupted
 // store, a decoder outage and a later retry must leave their dates
 // and original gap intact. Exercise both initially conditional and
 // unconditional reads. No synthetic removals from the failed write.
 for(const patch of [{removedCount:0},{removedCount:3001},{removedCount:1.5},{removedCount:'1'},
    {omitted:0},{omitted:NaN},{removedGzip:new Uint8Array(115001)},{removedGzip:new Uint8Array()},
    {removedGzip:'abc'}]){
  assert.equal(await secondaryHash({checked:previous},{...saved,checked:previous,...patch}),null)
  const corrupt=await decode({...saved,...patch})
  assert.equal(corrupt.failed,true)
  assert.equal(corrupt.historyGap,true)
 }
 for(const [tag,name] of [['"old"','DecompressionStream'],['no-tag','DecompressionStream'],['"old"','CompressionStream']]){
  const original=Object.getOwnPropertyDescriptor(globalThis,name)
  db.clear()
  const start=-720/b.every
  db.set(dir,saved)
  await run(start,200,tag)
  const first=structuredClone(db)
  const expected=await decode(db.get(dir))
  assert.equal(expected.rows.length,790)
  const put=store.put
  try{
   Object.defineProperty(globalThis,name,{value:undefined,configurable:true})
   store.put=()=>{throw Error('interrupted before both writes')}
   await assert.rejects(run(start+1,200),e=>e.errors?.[0]?.message==='interrupted before both writes')
   assert.deepEqual(first,db)
   store.put=put
   for(const h of [1,3]){
    const held=await run(start+h,200,'"substitute"')
    assert.equal(held.failed,true)
    assert.equal(db.get(board).checked,first.get(board).checked)
    assert.equal(db.get(board).diagnostic.stage,'snapshot')
    assert.equal(db.get(board).etag,undefined)
    assert.equal(db.get(dir).historyGap,stamp)
    assert.equal(db.get(dir).unpaired,undefined)
    assert.deepEqual(db.get(dir).removedGzip,first.get(dir).removedGzip)
    assert.deepEqual(headers.at(-1),h===1&&tag==='"old"'?{'If-None-Match':tag}:{})
    assert.equal(expose().retrieval,'retained')
    assert.equal(expose().archivePending,true)
   }
  }finally{
   store.put=put
   Object.defineProperty(globalThis,name,original)
  }
  const pending=structuredClone(db)
  store.put=()=>{throw Error('repair interrupted')}
  await assert.rejects(run(start+6,200),e=>e.errors?.[0]?.message==='repair interrupted')
  assert.deepEqual(db,pending)
  store.put=put
  const repaired=await run(start+6,200,'"current"')
  assert.deepEqual(headers.at(-1),{})
  assert.equal(repaired.historyGap,stamp)
  assert.equal(repaired.failed,undefined)
  assert.equal(repaired.omitted,0)
  assert.deepEqual(repaired.rows,expected.rows)
  assert.deepEqual(expose(),{archivePending:false,retrieval:'downloaded',validatorBound:true})
  assert.deepEqual((await run(start+7,304,'"current"')).rows,expected.rows)
  assert.deepEqual(headers.at(-1),{'If-None-Match':'"current"'})
 }
 // Only the sealed last removal day can release an expired
 // archive when a 304 has advanced the capture during a codec outage.
 db.clear()
 db.set(dir,saved)
 await run(0,200)
 const retained=structuredClone(db)
 try{
  Object.defineProperty(globalThis,'DecompressionStream',{value:undefined,configurable:true})
  await run(1,200)
  assert.equal(expose().archivePending,true)
  assert.equal(db.get(dir).checked,previous)
  db.clear()
  for(const pair of structuredClone(retained))db.set(...pair)
  await run(2,304)
  const expired=await run(3,200,'"latest"')
  assert.equal(expired.failed,undefined)
  assert.equal(expired.rows.length,40)
  assert.equal(expired.omitted,0)
  assert.equal(expired.historyGap,undefined)
  assert.equal(db.get(dir).removedGzip,undefined)
  assert.equal(db.get(dir).removedThrough,undefined)
  assert.deepEqual(expose(),{archivePending:false,retrieval:'downloaded',validatorBound:true})
  assert.deepEqual(headers.at(-1),{'If-None-Match':'"old"'})
 }finally{Object.defineProperty(globalThis,'DecompressionStream',codec)}
 assert.equal(retained.get(dir).removedThrough,stamp)
 for(const day of ['2026-12-25',undefined,'2026-02-29','2027-01-26']){
  db.clear()
  for(const pair of structuredClone(retained))db.set(...pair)
  if(day)db.get(dir).removedThrough=day
  else delete db.get(dir).removedThrough
  const untrusted=await run(1,200)
  assert.deepEqual(headers.at(-1),{})
  assert.equal(untrusted.historyGap,'2027-01-25')
  assert.equal(untrusted.rows.length,40)
 }
 // A legacy quarantine can outlive both the board and its witness.
 db.clear()
 db.set(dir,{...register([make(77777)],null,previous),unpaired:true})
 const fresh=await run(0,200)
 assert.equal(fresh.historyGap,previous.slice(0,10))
 assert.equal(fresh.rows.length,40)
 assert.ok(!fresh.rows.some(r=>r[0]===make(77777).id))
 // Losing HTTP support must not lose legitimate removals or prove a
 // listing was reread. A matching retained pair can still be carried.
 db.clear()
 db.set(dir,register([make(77777)],null,previous))
 await run(0,200,'no-tag')
 assert.deepEqual(expose(),{archivePending:false,retrieval:'downloaded',validatorBound:false})
 await run(1,503)
 await run(13,503)
 const restored=await run(37,200)
 assert.equal(restored.historyGap,undefined)
 assert.equal(restored.rows.length,41)
 assert.equal(restored.rows.find(r=>r[0]===make(77777).id)[6],previous.slice(0,10))
 delete db.get(board).secondarySha256
 assert.deepEqual(expose(),{archivePending:false,retrieval:'unwitnessed',validatorBound:false})
})

test('a current off-filter BidAuthor row is not a missing opportunity after a vocabulary change',async()=>{
 const {refresh}=await import('../src/network.js')
 const {parseBoard}=await import('../src/boards.js')
 const board=slots.find(b=>b.key==='syndication')
 const item={tags:['open_bid','NY'],url:make(1).href,title:'Drying Tumbler, Laundry',
  date_published:stamp,summary:'County Buyer · Due Jan 12, 2027'}
 const other={...item,url:make(2).href,title:'Travel tumblers'}
 const body=items=>JSON.stringify({items})
 const previous=parseBoard(board,body([item,other]),true)
 const [row,sibling]=previous.items
 assert.deepEqual(row.groups,[])
 row.groups=['Promotional goods']
 const saved={...previous,checked:at,attempted:at}
 const lost={...saved,items:[sibling],missing:{items:[{...row,missingSince:at}],overflow:0}}
 const read=(prev,items,records=[],cb)=>refresh(board,prev,next,async()=>
  items?new Response(body(items)):new Response('',{status:503}),cb,records)
 for(const prior of [saved,lost]){
  const original=structuredClone(prior)
  let raw
  const fresh=await read(prior,[item,other],[],rows=>raw=rows)
  assert.deepEqual(fresh.missing.items,[])
  assert.equal(fresh.read,2)
  assert.deepEqual(fresh.items,[sibling])
  assert.deepEqual(raw.map(r=>r.groups),[[],['Promotional goods']])
  assert.deepEqual((await read(prior,[item])).missing.items.map(r=>r.id),[sibling.id])
  for(const updates of [[],[{...item,title:'Withdrawn'}],[{...item,url:item.url.replace('example','different')}],
   [{...item,tags:['open_bid','CA']}],[{...item,summary:'County Buyer · Due Jan 13, 2027'}],
   [{...item,date_published:'2026-12-25'}],[{...item,summary:'Different Buyer · Due Jan 12, 2027'}],
   [item,{...item,title:'Conflicting scope'}]]){
   const result=await read(prior,[other,...updates])
   assert.deepEqual(result.missing.items,[{...row,missingSince:prior===saved?next:at}])
  }
  for(const ref of [{code:row.id.toLowerCase()},{url:row.href},{links:[{url:row.href}]}])
   assert.equal((await read(prior,[other,item],[ref])).missing.items.length,1)
  const tagged={...prior,etag:'"same"',downloaded:at}
  const unchanged=await refresh(board,tagged,next,async()=>new Response(null,{status:304}))
  assert.equal(unchanged.unchanged,true)
  assert.deepEqual(unchanged.items,prior.items)
  assert.equal(unchanged.missing.items.length,prior===saved?0:1)
  const full=await refresh(board,prior,next,async()=>new Response(body([other,item])),undefined,[],async()=>{throw Error('capacity')})
  assert.equal(full.failure,'capacity')
  assert.deepEqual(full.items,prior.items)
  assert.deepEqual(full.missing,prior.missing||null)
  const {plan}=await import('../src/work.js')
  const result=await plan(combine([{...board,...fresh}],Date.parse(next)),{records:[]},[],[],next)
  assert.deepEqual(result.jobs.map(j=>[j.type,j.id]),[['screen',sibling.id]])
  const failed=await read(prior,null)
  assert.equal(failed.checked,at)
  assert.deepEqual(failed.items,prior.items)
  assert.deepEqual(prior,original)
 }
})

test('BidAuthor recovery keeps a corrected title separate from an off-filter return on the same URL',async()=>{
 const {refresh}=await import('../src/network.js')
 const {parseBoard}=await import('../src/boards.js')
 const board=slots.find(b=>b.key==='syndication')
 const item={tags:['open_bid','NY'],url:make(1).href,title:'Drying Tumbler, Laundry',
  date_published:stamp,summary:'County Buyer · Due Jan 12, 2027'}
 const other={...item,url:make(2).href,title:'Travel tumblers'}
 const body=items=>JSON.stringify({items})
 const previous=parseBoard(board,body([item,other]),true)
 const [row,sibling]=previous.items
 assert.deepEqual(row.groups,[])
 row.groups=['Promotional goods']
 const saved={...previous,checked:at,attempted:at}
 const {plan}=await import('../src/work.js')
 const sample=(prev,n,items,fail=false)=>refresh(board,prev,new Date(Date.parse(at)+n*3600000).toISOString(),
  async()=>new Response(body(items)),undefined,[],async()=>{if(fail)throw Error('capacity')})
 const first=await sample(saved,1,[item])
 assert.deepEqual(first.missing.items.map(x=>x.id),[sibling.id])
 const corrected={...item,title:'Printed travel tumblers'}
 const fail=await sample(first,2,[corrected,other],true)
 assert.equal(fail.failure,'capacity')
 assert.equal(fail.checked,next)
 assert.deepEqual(fail.missing,first.missing)
 const later=await sample(fail,3,[corrected])
 assert.deepEqual(later.items.map(x=>x.id),[row.id])
 assert.deepEqual(later.missing.items.map(x=>[x.id,x.missingSince]),[[sibling.id,next]])
 const back=await sample(later,4,[item,other])
 assert.deepEqual(back.missing.items.map(r=>[r.id,r.label,r.missingSince]),[[row.id,corrected.title,back.checked]])
 const result=await plan(combine([{...board,...back}],Date.parse(back.checked)),{records:[]},[],[],back.checked)
 assert.deepEqual(result.jobs.map(j=>[j.type,j.id]).sort(),[['missing',row.id],['screen',sibling.id]])
 const exact=await sample(back,5,[corrected,other])
 assert.deepEqual(exact.missing.items,[])
 assert.equal(exact.items.length,2)
})

test('two BidAuthor buyers sharing a code and URL survive staggered losses without sharing a receipt or pass',async()=>{
 const {refresh}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {prepare}=await import('../public/trades.js')
 const board=slots.find(b=>b.key==='syndication'),href=make(1).href
 const entry=name=>({tags:['open_bid','NY'],url:href,title:'Travel tumblers',
  date_published:stamp,summary:name+' · Due Jan 12, 2027'})
 const a=entry('City A'),b=entry('City B'),other={...entry('Town C'),url:make(2).href,title:'Bridge maintenance'}
 const time=n=>new Date(Date.parse(at)+n*3600000).toISOString()
 const step=async(previous,n,items)=>refresh(board,previous,time(n),async(u,{headers})=>{
  if(items===304)assert.equal(headers['If-None-Match'],'"current"')
  return typeof items==='number'?new Response(null,{status:items}):
   Response.json({items:[...items,other]},{headers:{etag:'"current"'}})
 },undefined,[])
 const view=(data,receipts={},tracker=[])=>plan(combine([{...board,...data}],Date.parse(data.attempted)),
  {records:[]},[],tracker,data.attempted,receipts)
 const receipts=q=>Object.fromEntries(q.jobs.map(j=>[j.key,time(20)]))
 const describe=q=>q.jobs.map(j=>[j.buyer,j.type]).sort()
 const initial=await step(null,0,[a,b])
 assert.equal(initial.items.length,2)
 const both=await view(initial)
 assert.deepEqual(describe(both),[['City A','screen'],['City B','screen']])
 assert.deepEqual((await view(await step(null,0,[b,a]))).jobs,both.jobs)
 const old=receipts(both)
 const loss=await step(initial,1,[])
 const absent=await view(loss,old)
 assert.deepEqual(describe(absent),[['City A','missing'],['City B','missing']])
 const held={...old,...receipts(absent)}
 const failed=await step(loss,2,503)
 assert.equal(failed.failure,'HTTP 503')
 assert.equal((await view(failed,held)).total,0)
 const one=await step(failed,3,[b])
 const resumed=await view(one,held)
 assert.deepEqual(describe(resumed),[['City B','screen']])
 const seen={...held,...receipts(resumed)}
 assert.equal((await view(await step(one,4,304),seen)).total,0)
 const back=await step(one,5,[a,b])
 assert.deepEqual(describe(await view(back,seen)),[['City A','screen']])
 const owner={id:'ES-X',agency:'City A',code:initial.items[0].id,url:href,links:[{url:href}],
  due:'2027-01-12T14:00',stage:'No bid',choice:'pass'}
 assert.deepEqual(describe(await view(back,{},[owner])),[['City B','screen']])
 const cards=prepare({tracker:[owner],blocks:[{...entries(register(back.items,null,time(5))),name:'BidAuthor'}]},new Date(time(5)))
 assert.deepEqual(cards.map(c=>[c.buyer,c.project]).sort(),[['City A',owner.id],['City B',undefined]])
})

test('shared secondary receipts survive alert rollover but never reuse a mismatched buyer order',async t=>{
 const {plan}=await import('../src/work.js')
 const b=slots.find(b=>b.key==='syndication'),k='board:'+b.key,d='dir:'+b.key
 const db=new Map(),headers=[]
 let now,body,interrupt
 t.mock.method(Date,'now',()=>Date.parse(now))
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,b.url)
  headers.push(options.headers)
  return new Response(body,{status:body?200:304,headers:{etag:'"v"'}})
 })
 const store={
  get:key=>Array.isArray(key)?new Map(key.map(x=>[x,x.startsWith('board:')&&x!==k?{attempted:now}:structuredClone(db.get(x))])):structuredClone(db.get(key)),
  put:values=>{
   assert.deepEqual(Object.keys(values).sort(),[k,d])
   if(interrupt)throw Error('write interrupted')
   for(const [key,value] of Object.entries(values))db.set(key,structuredClone(value))
  }
 }
 const step=async(n,change,expected=true)=>{
  now=new Date(Date.parse(at)+n*b.every*3600000).toISOString()
  const items=['City A','City B'].map(buyer=>({tags:['open_bid','NY'],url:make(1).href,
   title:'Travel tumblers '+(buyer==='City B'?change:0),date_published:stamp,summary:buyer+' · Due Jan 12, 2027'}))
  body=change===null?null:JSON.stringify({items:n%2?items.reverse():items})
  await boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
  assert.deepEqual(headers.at(-1),expected?{'If-None-Match':'"v"'}:{})
  const saved=db.get(k)
  assert.equal(saved.secondarySha256,await secondaryHash(saved,db.get(d)))
  const q=await plan(combine([{...b,...saved}],Date.parse(now)),{records:[]},[],[],now)
  assert.doesNotMatch(JSON.stringify(q),/buyerTimes|secondarySha256/)
  return Object.fromEntries(q.jobs.map(j=>[j.buyer,j.key]))
 }
 const first=await step(0,0,false)
 assert.deepEqual(Object.keys(first),['City A','City B'])
 for(let n=1;n<=6;n++){
  const q=await step(n,n===6?0:n)
  assert.equal(q['City A'],first['City A'])
  assert.notEqual(q['City B'],first['City B'])
 }
 const stable=await step(7,null)
 const before=structuredClone(db)
 interrupt=true
 await assert.rejects(step(8,8),e=>e instanceof AggregateError&&e.errors[0].message==='write interrupted')
 assert.deepEqual(db,before)
 interrupt=false
 assert.deepEqual(await step(9,null),stable)
 db.get(k).missing.buyerTimes.reverse()
 db.get(k).missing.buyerTimes[0][0]=0
 db.get(k).missing.buyerTimes[1][0]=1
 const repair=await step(10,0,false)
 assert.notEqual(repair['City A'],stable['City A'])
 assert.notEqual(repair['City B'],stable['City B'])
 assert.deepEqual(await step(11,null),repair)
})

test('one BidAuthor buyer on a shared reference in two states requires separate verification through loss and return',async()=>{
 const {refresh}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {prepare}=await import('../public/trades.js')
 const b=slots.find(b=>b.key==='syndication'),href=make(1).href
 const entry=(state,day)=>({tags:['open_bid',state],url:href,title:'Travel tumblers',
  date_published:stamp,summary:'County Buyer · Due Jan '+day+', 2027'})
 const a=entry('NY',12),sibling={...a,summary:'Other Buyer · Due Jan 12, 2027'}
 const time=n=>new Date(Date.parse(at)+n*3600000).toISOString()
 const step=(prev,n,items)=>refresh(b,prev,time(n),async()=>typeof items==='number'?
  new Response(null,{status:items}):Response.json({items:[...items,sibling]},{headers:{etag:'"shared"'}}),undefined,[])
 const view=(data,receipts={},tracker=[])=>plan(combine([{...b,...data}],Date.parse(data.attempted)),
  {records:[]},[],tracker,data.attempted,receipts)
 const owner={id:'ES-X',agency:'County Buyer',code:make(1).id,url:href,links:[{url:href}],
  due:'2027-01-12T14:00',stage:'No bid',choice:'pass'}
 const hold=q=>Object.fromEntries(q.jobs.map(j=>[j.key,time(20)]))
 const describe=q=>q.jobs.map(j=>[j.indexState,j.type]).sort()
 for(const day of [12,14]){
  const x=entry('OR',day)
  const first=await step(null,0,[a,x])
  assert.equal(first.items.length,3)
  const q=await view(first,{},[owner])
  assert.equal(new Set(q.jobs.map(j=>j.key)).size,3)
  assert.deepEqual(q.jobs,(await view(await step(null,0,[x,a]))).jobs)
  assert.deepEqual(describe(q),[['NY','verify date'],['OR','verify date'],[undefined,'screen']].sort())
  const both=await registerSecondary(first.items,null,time(0))
  assert.equal(both.rows.length,3)
  const cards=data=>prepare({blocks:[{...entries(data),name:'BidAuthor'}],tracker:[owner]},new Date(time(6)))
  const screen=data=>cards(data).filter(c=>!c.project&&c.buyer===owner.agency)
  assert.deepEqual(screen(both).map(c=>[c.state,c.phase]).sort(),[['NY','Verify date'],['OR','Verify date']])
  assert.equal(cards(both).filter(c=>c.status==='Passed').length,1)
  const prior=hold(q)
  const absent=await step(first,1,[a])
  const lost=await view(absent,prior,[owner])
  assert.deepEqual(describe(lost),[['OR','missing']])
  const history=await registerSecondary(absent.items,both,time(1))
  assert.deepEqual(screen(history).map(c=>[c.state,c.phase]).sort(),[['NY','Verify date'],['OR','Removed']])
  const seen={...prior,...hold(lost)}
  const failed=await step(absent,2,503)
  assert.equal((await view(failed,seen,[owner])).total,0)
  const back=await step(failed,3,[x,a])
  const returned=await view(back,seen,[owner])
  assert.deepEqual(describe(returned),[['OR','verify date']])
  const deferred={...seen,...hold(returned)}
  const cached=await step(back,4,304)
  assert.equal(cached.unchanged,true)
  assert.equal((await view(cached,deferred,[owner])).total,0)
  const shift=await step(cached,5,[a,entry('OR',15)])
  assert.deepEqual(describe(await view(shift,deferred,[owner])),[['OR','verify date']])
  assert.deepEqual(shift.missing.items,[])
  assert.equal((await registerSecondary(shift.items,history,time(5))).rows.length,3)
 }
})

test('a state-only BidAuthor collision survives packing and a single date correction never replaces its neighbor',async()=>{
 const {refresh}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const b=slots.find(b=>b.key==='syndication')
 const item=state=>({tags:['open_bid',state],url:make(1001).href,title:'Travel tumblers',
  date_published:stamp,summary:'County Buyer · Due Jan 12, 2027'})
 const a=item('VA'),x=item('WA')
 const step=(prev,n,items)=>refresh(b,prev,new Date(Date.parse(at)+n*3600000).toISOString(),
  async()=>Response.json({items}),undefined,[])
 const view=async data=>{
  const q=await plan(combine([{...b,...data}],Date.parse(data.checked)),{records:[]},[],[],data.checked)
  assert.deepEqual(q.jobs.map(j=>j.indexState).sort(),['VA','WA'])
  return Object.fromEntries(q.jobs.map(j=>[j.indexState,j.key]))
 }
 const first=await step(null,0,[a,x])
 const original=await view(first)
 const base=await registerSecondary(first.items,old,at)
 assert.ok(base.removedGzip)
 const revised=await step(first,1,[{...x,summary:x.summary.replace('12','13')},a])
 const changed=await view(revised)
 assert.equal(changed.VA,original.VA)
 assert.notEqual(changed.WA,original.WA)
 const again=await view(await step(revised,2,[x,a]))
 assert.equal(again.VA,original.VA)
 assert.notEqual(again.WA,original.WA)
 const loss=await registerSecondary([first.items[0]],base,next,true)
 const pair=(await unpackSecondary(loss)).rows.filter(r=>r[0]===first.items[0].id)
 assert.deepEqual(pair.map(r=>[r[9],r[6]]),[['VA',''],['WA',stamp]])
})

test('an off-filter BidAuthor correction survives alias expiry without creating a screen or inheriting a pass',async()=>{
 const {refresh}=await import('../src/network.js')
 const {plan}=await import('../src/work.js')
 const {prepare}=await import('../public/trades.js')
 const b=slots.find(b=>b.key==='syndication'),href=make(1).href
 const entry=(state,title='Travel tumblers',day=12)=>({tags:['open_bid',state],url:href,title,
  date_published:stamp,summary:'County Buyer · Due Jan '+day+', 2027'})
 const a=entry('NY'),other={...a,summary:'Other Buyer · Due Jan 12, 2027'}
 const time=n=>new Date(Date.parse('2027-01-11T01:00Z')+n*3600000).toISOString()
 const owner={id:'ES-X',agency:'County Buyer',code:make(1).id,url:href,links:[{url:href}],
  due:'2027-01-12T14:00',stage:'No bid',choice:'pass'}
 const receipts={}
 let prior
 const step=async(n,items,expected)=>{
  const rows=[]
  prior=await refresh(b,prior,time(n),async()=>typeof items==='number'?new Response(null,{status:items}):
   Response.json({items:[other,...items]},{headers:{etag:'"sample"'}}),r=>rows.push(...r),[])
  assert.equal(prior.failure,items===503?'HTTP 503':undefined)
  assert.equal(!!prior.unchanged,items===304)
  const sources=combine([{...b,...prior}],Date.parse(time(n)))
  const view=await plan(sources,{records:[]},[],[owner],time(n),receipts)
  assert.deepEqual(view.jobs.map(j=>[j.indexState,j.type]).sort(),expected,'step '+n)
  for(const job of view.jobs)receipts[job.key]=time(48)
  assert.doesNotMatch(JSON.stringify([sources,view]),/Bridge maintenance|aliasNotices/)
  return rows
 }
 const warning=entry('OR','Bridge maintenance '+'x'.repeat(140)+' Postponed')
 const correction=entry('OR','Bridge maintenance '+'x'.repeat(140)+' Rescinded')
 // The old state expires at Eastern midnight. A direct status-only
 // replacement still needs review beside the New York match.
 await step(0,[a,entry('OR','Travel tumblers',10)],[['NY','verify date'],['OR','verify date'],[undefined,'screen']].sort())
 await step(1,[a,warning],[['OR','missing']])
 await step(2,[a,correction],[['OR','missing']])
 await step(3,[warning,a],[['OR','missing']])
 await step(4,304,[['NY','verify date']])
 assert.equal(prior.missing.items.length,0)
 await step(5,304,[])
 await step(6,503,[])
 await step(7,[a,warning],[])
 await step(8,[a,correction],[['NY','verify date']])
 const rows=await step(9,[entry('WA','Bridge maintenance — Withdrawn'),a],[['NY','verify date']])
 const block=entries(register(rows,null,time(9)))
 const cards=prepare({blocks:[block],tracker:[owner]},new Date(time(9)))
 assert.deepEqual(cards.filter(c=>c.buyer===owner.agency&&!c.project).map(c=>c.phase),['Verify date','Verify date'])
 await step(10,[a],[])
 const only=await step(11,[warning],[['NY','missing']])
 const single=prepare({blocks:[entries(register(only,null,time(11)))],tracker:[]},new Date(time(11)))
 assert.equal(single.find(c=>c.state==='OR').phase,'Verify date')
})

test('a full 300 KB secondary stream can keep fresh removals in spare ordinary storage',async()=>{
 const prior={checked:at,rows:[],omitted:0,historyGap:'2026-12-25'}
 for(let n=0;n<2000;n++){
  const r=register([make(5000+n)],null,at).rows[0]
  r[6]='2026-12-25'
  prior.rows.push(r)
  if(n%5===0&&Buffer.byteLength(JSON.stringify(prior.rows))>302000)break
 }
 const front=register(current.slice(0,5),null,at).rows
 prior.rows.unshift(...front)
 const fresh=current.slice(5)
 const saved=await registerSecondary(fresh,prior,next)
 const view=await decode(saved)
 assert.equal(view.omitted,0)
 assert.equal(view.historyGap,prior.historyGap)
 const expected=prior.rows.map(row=>row[6]?row:row.with(6,stamp))
 assert.deepEqual(view.rows,register(fresh,null,next).rows.concat(expected))
 assert.ok(saved.rows.length>fresh.length)
 assert.equal(saved.omitted,saved.removedCount)
 assert.ok(Buffer.byteLength(JSON.stringify(saved.rows))+saved.removedGzip.length<=114000)
 const hash=await secondaryHash({checked:next,items:[]},saved)
 const altered=structuredClone(saved)
 altered.rows[fresh.length][1]='Different'
 assert.notEqual(await secondaryHash({checked:next,items:[]},altered),hash)
 const repeat=await registerSecondary(fresh,saved,next,true)
 assert.deepEqual(await decode(repeat),view)
 const codec=globalThis.CompressionStream
 let attempts=0
 try{
  globalThis.CompressionStream=class extends codec{
   constructor(method){
    if(++attempts===2)throw Error('interrupted')
    super(method)
   }
  }
  await assert.rejects(registerSecondary(fresh,saved,next,true),ArchiveUnavailable)
  assert.equal(attempts,2)
 }finally{globalThis.CompressionStream=codec}
 const day='2027-01-25T03:00:00.000Z'
 const aged=await decode({...saved,checked:day})
 assert.deepEqual(aged.rows.filter(r=>r[6]),expected.slice(0,5))
 const returned=await decode(await registerSecondary(current,saved,next,true))
 assert.deepEqual(returned.rows,register(current,null,next).rows.concat(expected.slice(5)))
})
