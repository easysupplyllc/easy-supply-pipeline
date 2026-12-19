import assert from 'node:assert/strict'
import test from 'node:test'
import {slots,dueAt,shards,boardSeed,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {output} from '../src/output.js'
import updates from '../src/updates.json' with {type:'json'}
import {snapshot} from '../src/pipeline.js'
import {prepare} from '../public/trades.js'
import {directory} from '../src/directory.js'
import {plan} from '../src/work.js'
import {classify} from '../src/markets.js'
const now='2026-12-19T21:50:00Z'
test('bounded shared-host schedules with independent buyer coverage',()=>{
 for(let h=0;h<8;h++){
  const due=slots.filter(b=>dueAt(b,h))
  for(let i=0;i<shards;i++)assert.ok(due.filter(b=>b.shard===i).length<=4)
  assert.equal(due.filter(b=>b.format==='gc').length,3)
  assert.equal(due.filter(b=>b.format==='syndication').length,1)
 }
 const meta=JSON.stringify([slots,boardSeed])
 assert.doesNotMatch(meta,/AuthToken|PrivateProjectID/i)
 assert.deepEqual(classify('Bedding plants purchase'),[])
})
test('Bonfire stores the public URL, numeric id and local closing date only',()=>{
 const b=slots.find(b=>b.key==='bfmetra')
 const html=JSON.stringify({success:1,payload:{projects:{1:{ProjectID:'123',ProjectName:'Promotional items',PrivateProjectID:'redacted',ReferenceID:'IFB 1234',ProjectVisibilityID:1,DateClose:'2027-01-02 01:00:00'}}}})
 const x=parseBoard(b,html).items[0]
 assert.equal(x.due,'2027-01-01')
 assert.equal(x.close,'7:00 PM')
 assert.equal(x.href,'https://metra.bonfirehub.com/opportunities/123')
 assert.ok(!JSON.stringify(x).includes('redacted'))
 assert.throws(()=>parseBoard(b,'{}'))
})
test('catalog mirrors remain discoverable without competing with original events',async()=>{
 const data=await (await directory({})).json()
 const rows=prepare(data,new Date(now))
 assert.equal(data.sources,623)
 assert.equal(rows.filter(x=>x.id==='IFB 219991').length,1)
 assert.equal(rows.find(x=>x.id==='IFB 219991').platform,'Bonfire')
 const q=await plan(combine(slots,Date.parse(now)),{records:[]},[],snapshot.records,now,{})
 assert.equal(q.jobs.filter(j=>j.id==='IFB 219991').length,1)
 assert.equal(q.jobs.find(j=>j.id==='IFB 219991').feed,'bfmetra')
 assert.ok(!q.jobs.some(j=>j.id==='7133.13'))
})
test('count first deliveries once, reject missing evidence and exclude today from streak',()=>{
 const d='2026-12-19',ids=updates.deliveries[d],docs=snapshot.records
 assert.equal(output(d,docs,updates.deliveries).ids.length,3)
 assert.equal(output(d,docs,updates.deliveries).streak,0)
 assert.equal(output('2026-12-20',docs,{[d]:ids,'2026-12-20':ids}).ids.length,0)
 assert.equal(output('2026-12-20',docs,{[d]:ids}).streak,1)
 assert.equal(output('2026-12-21',docs,{[d]:ids}).streak,0)
 assert.equal(output(d,docs,{[d]:[ids[0],ids[0],{...ids[1],revision:'bad'}]}).shortfall,2)
})
