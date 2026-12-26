import test from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {boardObject,slots} from '../src/network.js'
import {register,registerSecondary,unpackSecondary} from '../src/register.js'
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
