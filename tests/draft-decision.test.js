import {test} from 'node:test'
import assert from 'node:assert/strict'
import worker from '../src/worker.js'
import {index,projects} from '../src/pipeline.js'
import {targets} from '../src/market-watch.js'
import {plan} from '../src/work.js'

test('issuer access denial allows explicit draft only, preserving source check and revision guard',async t=>{
 const now='2026-12-26T20:00:00Z'
 t.mock.method(Date,'now',()=>Date.parse(now))
 const p=projects.records.find(x=>x.id==='ES-055')
 const [listing]=targets([p],[],'2026-12-26')
 let source={...listing,failed:true,reason:'HTTP 403',checked:'2026-12-19T20:00:00Z',hash:'a'.repeat(64)}
 const writes=[]
 const env={PUBLIC_READ_ONLY:'true',REVIEW_LOG:{getByName:name=>({async fetch(url,opt){
  if(name==='public-original-watch-v1')return Response.json({records:[source]})
  assert.equal(url,'https://log/write')
  const body=JSON.parse(opt.body)
  if(body.previous!==writes.length)return new Response(null,{status:409})
  writes.push(body)
  return Response.json({...body,sequence:writes.length})
 }})}}
 const origin='https://unit.example'
 async function post(choice,patch={}){
  const body=JSON.stringify({choice,id:p.id,revision:p.revision,version:index.version,previous:0,...patch})
  const res=await worker.fetch(new Request(origin+'/api/decisions',{method:'POST',body,
   headers:{Origin:origin,'Content-Type':'application/json','Content-Length':String(body.length)}}),env)
  return [res.status,await res.json()]
 }
 assert.deepEqual(await post('produce'),[409,{reason:'listingDenied'}])
 assert.equal((await post('draft',{revision:'wrong'}))[0],409)
 assert.equal(writes.length,0)
 const [status,entry]=await post('draft')
 assert.equal(status,200)
 assert.equal(entry.choice,'draft')
 assert.deepEqual(await post('draft'),[409,{reason:'sequence'}])
 source={...source,changed:now}
 assert.deepEqual(await post('draft',{previous:1}),[409,{reason:'changed'}])
 source={...listing,failed:false,checked:now}
 const work=await plan([],{records:[source]},[entry],[p],now)
 assert.equal(work.jobs.find(j=>j.project===p.id).type,'check source')
 assert.equal((await post('produce',{previous:1}))[0],200)
})
