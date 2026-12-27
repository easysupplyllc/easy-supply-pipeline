import test from 'node:test'
import assert from 'node:assert/strict'
import {combine,slots} from '../src/network.js'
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
