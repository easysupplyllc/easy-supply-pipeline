import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,combine,refresh,dueAt} from '../src/network.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const at='2027-01-01T17:47:58.000Z',later='2027-01-02T09:47:58.000Z'
const b=slots.find(x=>x.key==='okdot')
const header='Solicitation No.,Name / Description,Close Date,Bid Documents,Status:'
const csv=(...rows)=>[header,...rows,''].join('\r\n')
function row(id,title){
 const doc='<a alt="PDF Download of '+id+' Amendement 1" href="/content/dam/ok/en/odot/procurement/open/'+id+'_Test.pdf">'+id+' Amendement 1 (12/14/2026)</a>'
 return [id,title,'1/4/2027 2:00 PM',doc,'OPEN'].map(s=>/[",]/.test(s)?'"'+s.replaceAll('"','""')+'"':s).join(',')
}
const one=row('27-TE-1111','Traffic Cones'),two=row('27-TE-2222','12" Panel, metal @ 30\' Long')
const text=csv(one,two)
async function run(body,prev,t=at){
 let block,calls=0
 const data=await refresh(b,prev,t,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  calls++
  return new Response(body,{headers:{etag:'"a"','content-type':'text/csv;charset=iso-8859-1'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:b.state,initial:false,stale:false})
 assert.equal(calls,1)
 return {data,block,source:combine([{...b,...data}],Date.parse(t))[0]}
}
const jobs=async(source,receipts={},time=at)=>(await plan([source],{records:[]},[],[],time,receipts)).jobs
test('ODOT rotates opposite Jenks and earns no statewide credit or seed jobs',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 const old=slots.find(x=>x.key==='board23')
 assert.equal(b.shard,old.shard)
 for(let i=0;i<64;i++){
  assert.equal(dueAt(b,i),i%16===9)
  assert.equal(dueAt(old,i),i%16===1)
 }
 assert.equal(boardSeed.okdot.rows.length,1)
 assert.deepEqual(await jobs(combine([b],Date.parse(at))[0]),[])
 const {source}=await run(text)
 assert.equal(jurisdictionReport([source]).totals.currentStatePortals,0)
 assert.equal(source.url,b.site)
 assert.equal(source.officeScope,'ODOT open solicitations only')
 for(const change of [{state:'TX'},{key:'other'},{limited:false},{fips:'40001'},{url:b.url+'?all'},{site:b.url},{name:'Other'}])
  assert.throws(()=>parseBoard({...b,...change},text))
})
test('open CSV quotes, shared listing decisions and revision-sensitive screening',async()=>{
 const {block,source,data}=await run(text)
 assert.equal(data.read,2)
 assert.equal(block.rows[1][1],'Amendment · 12" Panel, metal at 30\' Long')
 assert.equal(block.rows[0][8],'2:00 PM')
 assert.doesNotMatch(JSON.stringify([block,data]),/Test\.pdf/)
 const tasks=await jobs(source)
 assert.deepEqual(tasks.map(t=>[t.id,t.type]),[['27-TE-1111','screen']])
 assert.match(tasks[0].note,/Amendment listed/)
 const receipts={[tasks[0].key]:'2027-01-05T00:00:00.000Z'}
 for(const body of [csv(two,one),text.replace('2:00','3:00'),text.replace('Test.pdf','New.pdf')]){
  const update=await run(body,data,later)
  assert.equal((await jobs(update.source,receipts,later)).length,body===csv(two,one)?0:1)
 }
 for(const rows of [block.rows,block.rows.toReversed()]){
  const tracker=[{code:'27-TE-1111',url:b.site,id:'ES-900',agency:b.name,stage:'No bid'}]
  const view=prepare({blocks:[{...block,rows}],tracker,decisions:[]},new Date(at))
  assert.equal(view.length,2)
  assert.deepEqual(view.filter(x=>x.project).map(x=>x.id),['27-TE-1111'])
 }
})
test('malformed exports fail closed, preserving the last verified snapshot',async()=>{
 const {data}=await run(text)
 for(const bad of [csv(),csv(one,one),text.slice(0,-2),text.replace('OPEN','CLOSED'),text.replace('Close','Opening'),
  text.replace('2:00','0:22'),text.replace('1/4','2/29'),text.replace('1111','1122'),text.replace('Traffic','Cancelled'),
  text.replace('Traffic','sales@example.com'),text.replace('"" Panel','" Panel'),text.replace('Test.pdf','../Test.pdf'),
  text.replace('/content','https://example.org/content'),text.replace('OPEN','OPEN,extra')]){
  const failure=await run(bad,data,later)
  assert.equal(failure.data.failure,'layout')
  assert.equal(failure.block,undefined)
  assert.equal(failure.data.checked,at)
  assert.deepEqual(failure.data.items,data.items)
 }
 assert.equal(parseBoard(b,text,true,null,'2027-01-05T05:59:00.000Z').read,2)
 assert.throws(()=>parseBoard(b,text,true,null,'2027-01-05T06:00:00.000Z'))
})
test('order and the 50-change public summary cannot move ODOT screening receipts',async()=>{
 const rows=Array.from({length:60},(_,i)=>row('27-TE-'+(1000+i),'Traffic Cones'))
 const first=await run(csv(...rows)),reverse=await run(csv(...rows.toReversed()))
 const q=await jobs(first.source),other=await jobs(reverse.source)
 assert.equal(first.data.changes[0].added.length,50)
 assert.equal(q.length,60)
 assert.equal(new Set(q.map(x=>x.key)).size,60)
 const receipts=Object.fromEntries(q.map(x=>[x.key,'2027-01-05T00:00:00.000Z']))
 assert.equal((await jobs(reverse.source,receipts)).length,0)
 assert.deepEqual(q.map(x=>x.key).sort(),other.map(x=>x.key).sort())
 let current=first
 for(let n=1;n<=5;n++){
  const time=new Date(Date.parse(at)+n*3600000).toISOString()
  rows[59]=rows[59].replace(/Test\d*.pdf/,'Test'+n+'.pdf')
  current=await run(csv(...rows.toReversed()),current.data,time)
  const updates=await jobs(current.source,receipts,time)
  assert.deepEqual(updates.map(x=>x.id),['27-TE-1059'])
 }
})
