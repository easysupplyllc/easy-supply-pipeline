import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {slots,refresh,combine} from '../src/network.js'
import {register} from '../src/register.js'
import {prepare} from '../public/trades.js'
import {plan} from '../src/work.js'

const board=slots.find(b=>b.key==='pa')
const at='2026-12-31T20:00:00.000Z'
const row=(status='Extended',time='1:00:00 PM',amended='12/31/2026')=>'<tr>'+[
 '<a href="Solicitations.aspx?SID=TEST123">TEST123</a>','IFB','Printed tote bags',
 'Questions by 12/15/2026','Sample Agency','Multiple',amended,'11/23/2026',
 '1/18/2027 '+time,'1/18/2027 2:00:00 PM',status,'private@example.org'
].map(x=>'<td>'+x+'</td>').join('')+'</tr>'
const read=html=>{
 let block
 const result=parseBoard(board,html,false,rows=>{
  block={...board,initial:false,stale:false,...register(rows,null,at)}
 },at)
 return {block,source:{...board,...result,status:'updated',checked:at,pages:1,refreshed:1,health:{condition:'current',stale:false,failures:0,lastSuccess:at,lastAttempt:at}}}
}
const cards=block=>prepare({blocks:[block],tracker:[],decisions:[]},new Date('2027-01-18T23:00:00Z'))
const jobs=async(source,receipts={})=>(await plan([source],{records:[]},[],[],at,receipts)).jobs

test('PA extended solicitation carries its start and receipt through discovery and screening once',async()=>{
 const {block,source}=read(row()+row())
 assert.equal(block.rows.length,1)
 const list=cards(block)
 assert.equal(list.length,1)
 assert.equal(list[0].posted,'2026-11-23')
 assert.equal(list[0].due,'2027-01-18')
 assert.equal(list[0].responseTime,'1:00:00 PM (verify zone)')
 assert.equal(list[0].phase,'Due today')
 for(const patch of [{stale:true},{initial:true}])assert.equal(cards({...block,...patch})[0].responseTime,undefined)
 const tasks=await jobs(source)
 assert.equal(tasks.length,1)
 assert.equal(tasks[0].type,'screen')
 assert.match(tasks[0].note,/Extended.*1:00:00 PM.*time zone/)
 assert.doesNotMatch(JSON.stringify([block,source,tasks]),/private@|2:00:00 PM|Questions by|undefined /)
 const until={[tasks[0].key]:'2027-01-04T00:00:00Z'}
 assert.equal((await jobs(source,until)).length,0)
 for(const html of [row('Open'),row('Extended','1:30:00 PM'),row('Extended','1:00:00 PM','12/30/2026')]){
  const renewed=await jobs(read(html).source,until)
  assert.equal(renewed.length,1)
  assert.notEqual(renewed[0].key,tasks[0].key)
 }
})

test('PA never substitutes opening, amendment or an unsupported status for receipt evidence',()=>{
 const blank=row('Created','').replace('11/23/2026','')
 const {source,block}=read(blank)
 assert.equal(source.items[0].posted,null)
 assert.equal(cards(block)[0].responseTime,undefined)
 for(const bad of [row('Closed'),row('Canceled'),row('Extended','13:00 PM'),
  row().replace('11/23/2026','2/28/2027'),row().replace('1/18/2027','2/30/2027'),
  row().replace('SID=TEST123','SID=OTHER'),row('Open'),row('Extended','1:30 PM')]){
  for(const html of [row()+bad,bad+row()])assert.throws(()=>read(html),/layout/)
 }
 const live=row('Open','1:05 PM').replaceAll('TEST123','TEST456')
 assert.deepEqual(read(live+row('Canceled')).source.items.map(i=>i.id),['TEST456'])
})

test('PA refresh replaces date-only caches on the normal request and retains good rows on conflict',async()=>{
 const old={items:[],checked:'2026-12-31T14:47:00Z',downloaded:'2026-12-31T14:47:00Z',etag:'"old"'}
 let headers,calls=0
 const data=await refresh(board,old,at,async(url,options)=>{
  calls++
  headers=options.headers
  return new Response(row()+row())
 })
 assert.equal(calls,1)
 assert.deepEqual(headers,{})
 assert.equal(data.read,1)
 const [source]=combine([{...board,...data}],Date.parse(at))
 const tasks=await jobs(source)
 assert.equal(tasks.length,1)
 assert.match(tasks[0].note,/Extended.*1:00:00 PM/)
 const failed=await refresh(board,data,'2027-01-01T04:00:00Z',async()=>new Response(row()+row('Canceled')))
 assert.equal(failed.failure,'layout')
 assert.equal(failed.checked,at)
 assert.deepEqual(failed.items,data.items)
})
