import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ReviewLog} from '../src/worker.js'

function fixture(key,env={}){
 const data=new Map([['recovery',{key,pending:true,attempted:'initial'}]])
 const storage={get:async k=>data.get(k),put:async(k,v)=>data.set(k,v)}
 return {data,obj:new ReviewLog({storage},env)}
}
const post=()=>new Request('https://market.internal/sc',{method:'POST'})
for(const first of ['alarm','cron'])test(first+' in flight excludes a second core fetch and retains Retry-After',async()=>{
 const {obj,data}=fixture('sc')
 const original=globalThis.fetch
 const started=Promise.withResolvers(),finish=Promise.withResolvers()
 let requests=0
 try{
  globalThis.fetch=async()=>{
   requests++
   started.resolve()
   await finish.promise
   return new Response(null,{status:429,headers:{'retry-after':'90000'}})
  }
  const alarm=()=>obj.alarm(),cron=()=>obj.fetch(post())
  const one=first==='alarm'?alarm():cron()
  await started.promise
  const two=first==='alarm'?cron():alarm()
  const read=await obj.fetch(new Request('https://market.internal/sc'))
  assert.equal(read.status,200)
  finish.resolve()
  await Promise.all([one,two])
  assert.equal(requests,1)
  const state=data.get('market')
  assert.equal(state.reason,'HTTP 429')
  assert.equal(Date.parse(state.retryAt)-Date.parse(state.attempted),90000000)
  assert.equal(data.get('recovery').pending,false)
 }finally{finish.resolve();globalThis.fetch=original}
})

test('a stalled document recovery cannot overwrite a later scheduled check',async()=>{
 const start=Promise.withResolvers(),release=Promise.withResolvers()
 const {obj,data}=fixture('docs',{REVIEW_LOG:{getByName:()=>({fetch:async()=>{
  start.resolve()
  await release.promise
  return Response.json({choices:[]})
 }})}})
 const original=globalThis.fetch
 // Exercise object ordering without contacting an issuer or assuming a live packet count.
 globalThis.fetch=async()=>new Response(null,{status:503})
 try{
  const recovery=obj.alarm()
  await start.promise
  const check=obj.fetch(new Request('https://watch.internal/check',{method:'POST',body:'[]'}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(data.has('watches'),false)
  release.resolve()
  await recovery
  assert.equal((await check).status,204)
  assert.equal(data.get('watches').format,2)
  assert.equal(data.get('recovery').pending,false)
 }finally{release.resolve();globalThis.fetch=original}
})

test('a rejected alarm propagates its error without poisoning queued updates',async()=>{
 const {obj}=fixture('docs',{REVIEW_LOG:{getByName:()=>({fetch:async()=>new Response(null,{status:503})})}})
 const order=[]
 const fail=assert.rejects(obj.alarm(),/Decision log unavailable/)
 const follow=obj.serializeRefresh(()=>order.push(1))
 await Promise.all([fail,follow,obj.serializeRefresh(()=>order.push(2))])
 assert.deepEqual(order,[1,2])
 assert.equal(obj.refreshTail,null)
})
