import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {refresh,slots} from '../src/network.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {noticeCSV} from '../public/directory.js'
import {register} from '../src/register.js'
import {indianaClock} from '../public/indiana.js'

const at='2026-12-31T15:00:00.000Z'
const board=slots.find(b=>b.key==='in')
const id='000900000001234',label='00090 DOR PAPER BAGS'
const title='<a href="/idoa/proc/solicitations/files/'+id+'.zip">Bid Documents</a>'
const row='<tr><td>'+label+'<br>'+title+'</td><td>Revenue</td><td>'+id+
 '</td><td>Inquiry 10:00AM EST</td><td>12/31/2026  10:15:35AM EST</td><td>secret@example.org</td></tr>'
const page=rows=>'<table>'+row.replace(id,'000900000001235')+'</table><table id="events-table"><thead><tr>'+
 '<th>Event Name</th><th>Agency</th><th>Event ID</th><th>Event Description</th><th>Response Due By</th><th>Contact</th></tr></thead>'+rows+'</table>'
const parse=html=>parseBoard(board,html,false,null,at)
const [item]=parse(page(row)).items
const source=(items,patch={})=>({key:'in',status:'updated',checked:at,items,pages:1,refreshed:1,health:{condition:'current',stale:false,failures:0,lastSuccess:at,lastAttempt:at},...patch})
const run=(feeds,records=[],when=at,receipts={})=>plan(feeds,{records:[]},[],records,when,receipts)
const project={id:'ES-999',code:id,due:'2026-12-31T10:15:35',links:[{url:board.url}],agency:'Indiana DOR',stage:'Research hold'}

test('IDOA binds one response to its own event and rejects malformed or truncated tables atomically',async()=>{
 assert.equal(item.label,label)
 assert.equal(item.close,'10:15:35 AM EST')
 assert.doesNotMatch(JSON.stringify(item),/secret|zip|Inquiry/)
 assert.equal(parse(page(row.replace(title,''))).read,1)
 const other=row.replaceAll(id,'000900000001235')
 assert.equal(parse(page(row+row)).read,1)
 for(const body of [page(row+row.replace(title,'')),page(row+other.replace('10:15','13:15')),page(row+other.replace('12/31','02/31')),
  page(row+other.replace('EST</td><td>secret','CST</td><td>secret')),page(row+other.replace('.zip','2.zip')),
  page(row+other.replace('<td>Revenue</td>','')),page(row+other.replace('10:15:35AM','10:15:60AM')),
  page(row).replace('Response Due By','Opening Date'),page(row).slice(0,-8),page(row).repeat(2)]){
  assert.throws(()=>parse(body),/layout/)
 }
 const prior={items:[item],read:1,checked:at,attempted:at,filterVersion:1,etag:'"date"',downloaded:at}
 const observe=(before,html)=>refresh(board,before,'2026-12-31T15:05:00.000Z',async(url,opt)=>{
  assert.equal(url,board.url)
  assert.deepEqual(opt.headers,{})
  return new Response(html)
 })
 const failed=await observe(prior,page(row+other.replace('10:15','13:15')))
 assert.equal(failed.failure,'layout')
 assert.deepEqual(failed.items,[item])
 const changed=await observe(prior,page(row.replace('10:15','11:15')))
 assert.equal(changed.filterVersion,4)
 assert.deepEqual(changed.changes[0].revised,[id])
})

test('Indiana response seconds, DST validation and screen receipts agree across directory and plan',async()=>{
 const end='2026-12-31T15:15:35.000Z'
 assert.equal(indianaClock(item).utc,end)
 const clock=(due,close)=>indianaClock({...item,due,close}).utc
 assert.equal(clock('2027-06-04','12:00:00 PM EDT'),'2027-06-04T16:00:00.000Z')
 assert.equal(clock('2027-01-04','12:00:00 AM EST'),'2027-01-04T05:00:00.000Z')
 for(const pair of [['2027-06-04','2:00:00 PM EST'],['2027-03-14','2:00:00 AM EST'],['2027-11-07','1:00:00 AM EDT']])
  assert.equal(clock(...pair),null)
 const data={blocks:[{key:'in',state:'IN',name:board.name,checked:at,initial:false,stale:false,...register([item],null,at)}],tracker:[]}
 const before='2026-12-31T15:15:34.999Z'
 const cards=prepare(data,new Date(before))
 assert.equal(cards[0].phase,'Due today')
 assert.match(noticeCSV(cards),/10:15:35 AM EST/)
 assert.equal(prepare(data,new Date(end))[0].phase,'Expired')
 const feeds=[source([item])]
 const [j]=(await run(feeds,[],before)).jobs
 assert.equal(j.clock.utc,end)
 assert.equal(j.type,'screen')
 assert.equal((await run(feeds,[],end)).total,0)
 const moved={...item,close:'10:16:35 AM EST'}
 const next=await run([source([moved])],[],end,{[j.key]:'2027-01-01T00:00:00Z'})
 assert.equal(next.total,1)
 assert.notEqual(next.jobs[0].key,j.key)
 const wrong={...item,close:'10:15:35 AM EDT'}
 assert.equal((await run([source([wrong])])).jobs[0].type,'verify date')
 data.blocks[0].stale=true
 assert.equal(prepare(data,new Date(end))[0].responseTime,undefined)
})

test('An Indiana clock correction retains both dated index claims once and never reopens a parked project',async()=>{
 const href=n=>'https://www.governmentcontracts.us/government-contracts/opportunity-details/'+n+'.htm'
 const mirror={...item,close:undefined,label:label+' ('+id+')',href:href(12),state:'IN',buyer:'Indiana · verify issuer'}
 const old={...mirror,label:'PAPER BAGS ('+id+')',due:'2026-12-30',href:href(13)}
 const changed={changes:[{added:[],revised:[id],at}]}
 const a=source([item],changed),b=source([mirror,old],{key:'gc',...changed})
 const earlier='2026-12-29T15:00:00.000Z'
 const check=async feeds=>(await run(feeds,[project],earlier)).jobs.filter(j=>j.project===project.id&&j.type==='recheck')
 const result=await check([a,b])
 assert.equal(result.length,1)
 assert.equal(result[0].feed,'in')
 assert.deepEqual(result[0].indexChecks.map(i=>i.href).sort(),[href(12),href(13)])
 assert.deepEqual(await check([{...b,items:[old,mirror]},a]),result)
 assert.equal((await check([a,{...b,items:[{...mirror,label:'Other lot'},old]}])).length,3)
 assert.equal((await run([a,b],[{...project,parked:true}],earlier)).total,0)
 const drift=await run([a],[{...project,due:'2026-12-31T10:16'}])
 assert.equal(drift.jobs.filter(j=>j.clockChecks).length,1)
 const neighbor=await run([a],[{...project,code:'000900000009999'}])
 assert.ok(!neighbor.jobs.some(j=>j.clockChecks))
})

test('Idaho retains post changes and local calendar days strictly as estimates, even on the last day',async()=>{
 const b=slots.find(x=>x.key==='iddop')
 const when='2027-01-01T06:15:00.000Z'
 const parse=(post,close='12/31/2026',t=when)=>{
  const entry={name:'ITB 1234 - Paper towels',agency:'Sample',status:'On track',project_completed_date:'',
   project_description:'/Anticipated\u00a0Post Date: '+post+'\r\nAnticipated Close Date: '+close+'\nAnticipated Award Date: 02/01/2027'}
  const body=JSON.stringify({count:1,generated_at:at,data:[entry]})
  return parseBoard(b,body,false,null,t).items
 }
 const items=parse('12/04/2026')
 assert.equal(items[0].posted,null)
 assert.equal(items[0].due,null)
 assert.equal(items[0].rev,'Estimated post 2026-12-04 · Tentative close 2026-12-31')
 const jobs=async items=>(await run([source(items,{key:'iddop'})],[],when)).jobs
 const [j]=await jobs(items)
 assert.equal(j.type,'verify date')
 assert.match(j.note,/Estimated post 2026-12-04.*Forecast only/)
 assert.notEqual((await jobs(parse('12/05/2026')))[0].key,j.key)
 for(const stamp of ['02/31/2026','01/01/2027','12/04/2026\nPost Date: 12/05/2026'])
  assert.throws(()=>parse(stamp),/layout/)
 assert.throws(()=>parse('12/04/2026','12/31/2026','2027-01-01T07:00:00.000Z'),/layout/)
})

test('IDOA retained bytes cannot create a screen, validate a cutoff or combine tracked index warnings',async()=>{
 const mirror={...item,close:undefined,label:label+' ('+id+')',href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/12.htm',state:'IN',buyer:'Indiana · verify issuer'}
 const changed={changes:[{added:[],revised:[id],at}]}
 const direct=source([item],changed),gc=source([mirror],{key:'gc',...changed})
 for(const patch of [{status:'failed'},{refreshed:0},{originVerified:false},{health:null},
  ...[{stale:true},{condition:'initial'},{lastAttempt:null},{lastSuccess:null},{manualHold:true},{failures:1},{retryAt:at}]
   .map(h=>({health:{...direct.health,...h}}))]){
  const held={...direct,...patch,freshForScreening:true}
  assert.equal((await run([held])).total,0)
  assert.equal((await run([{...held,items:[{...item,due:null}]}])).total,0)
  for(const feeds of [[held,gc],[gc,held]]){
   const warnings=(await run(feeds,[{...project,due:'2026-12-31T10:16'}])).jobs
   assert.ok(warnings.every(j=>!j.clockChecks))
   assert.deepEqual(warnings.filter(j=>j.feed).map(j=>j.feed).sort(),['gc','in'])
   assert.ok(warnings.filter(j=>j.feed).every(j=>j.type==='recheck'&&!j.indexChecks&&!j.clock&&!j.clockChecks))
  }
 }
})
