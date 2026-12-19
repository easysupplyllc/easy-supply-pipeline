import test from 'node:test'
import assert from 'node:assert/strict'
import {register} from '../src/register.js'
import {directory} from '../src/directory.js'
import {trades,fitScore,prepare} from '../public/trades.js'
import {slots,refresh} from '../src/network.js'
const at='2026-12-19T21:00:00Z'
const row={id:'123',label:'Painting and alarm repairs',buyer:'Buyer',href:'https://example.org',kind:'Solicitation',due:'2027-01-01'}
test('preserve screened notices separately, drop unsafe links and limit retention',()=>{
 const a=register([row,{...row,id:'bad',href:'javascript:void(0)'},{...row,id:'award',kind:'Award'}],null,at)
 assert.equal(a.rows.length,1)
 assert.equal(a.rows[0][5],0)
 assert.deepEqual(trades(row.label),['Painting','Alarms & security','Building & construction'])
 const b=register([],a,at)
 assert.equal(b.rows[0][6],at.slice(0,10))
 assert.equal(register([row],b,at).rows[0][6],'')
 assert.equal(register([],b,'2027-01-22T00:00:00Z').rows.length,0)
 assert.ok(fitScore({...row,label:'annual promotional items'},at)>fitScore({...row,label:'installation services'},at))
})
test('separate IDs on shared links and expire known local closing times',()=>{
 const rows=['2:00 PM','5:00 PM'].map((close,id)=>({...row,id:String(id),due:'2026-12-19',close}))
 const b={...register([...rows,{...row,due:''}],null,at),state:'IL'}
 assert.deepEqual(prepare({blocks:[b,b],tracker:[]},new Date(at)).map(r=>r.phase),['Expired','Due today','Verify date'])
})
test('directory fallback uses read-only snapshots and tags passed revisions',async()=>{
 const data=await (await directory({})).json()
 assert.equal(data.blocks.length,slots.length+6)
 assert.equal(data.sources,slots.length-39-8-(slots.filter(b=>b.format==='gc').length-1)-2+6)
 assert.equal(new Set(data.blocks.map(b=>b.state).filter(st=>st&&st!=='US')).size,50)
 assert.equal(data.decisions,false)
 assert.ok(prepare(data,new Date(at)).some(r=>r.tags.includes('Painting')))
 assert.ok(prepare(data,new Date(at)).some(r=>r.tags.includes('Alarms & security')))
 const p=data.tracker[0]
 assert.equal(prepare({blocks:[],tracker:[{...p,choice:'pass'}]},new Date(at))[0].status,'Passed')
 for(let i=0;i<24;i++)for(let j=0;j<8;j++)assert.ok(slots.filter(b=>b.shard===i&&b.slot%(b.every||8)===j%(b.every||8)).length<=4)
})
test('capture trade notice from same request without adding import job',async()=>{
 const board=slots.find(b=>b.format==='civic')
 let logged
 const next=await refresh(board,null,at,async()=>new Response('<div class="bidTitle"><a href="bids.aspx?bidID=77">Interior painting</a><strong>Bid No.</strong> ABC-123</span></div><div class="bidStatus">Status: Closes: Open 1/4/2027 11:00 AM</div>'),r=>{logged=r})
 assert.equal(next.items.length,0)
 assert.equal(logged[0].label,'Interior painting')
})
test('distinguish trade work from traffic products and unrelated surveillance',()=>{
 assert.deepEqual(trades('Waterborne Traffic Paint'),['Roads & utilities','Supplies & equipment'])
 for(const s of ['Sewer CCTV inspection','OSHA medical surveillance services','Wildland fire detection'])assert.ok(!trades(s).includes('Alarms & security'))
 assert.ok(trades('Fire alarm inspections').includes('Alarms & security'))
 assert.ok(trades('Interior painting').includes('Painting'))
})
test('match a unique long solicitation number with the same date across agency aliases',()=>{
 const tracker=[{id:'ES-034',code:'MAIN2729',agency:'Region 7 ESC',due:'2027-01-21T14:30',stage:'Research hold'}]
 const block={...register([{...row,id:'MAIN2729',buyer:'Texas agency E0920',due:'2027-01-21'}],null,at),state:'TX'}
 const result=prepare({blocks:[block,block],tracker},new Date(at))
 assert.equal(result.length,1)
 assert.equal(result[0].project,'ES-034')
 assert.equal(result[0].status,'Tracked')
 tracker[0].due='2027-01-22'
 assert.equal(prepare({blocks:[block],tracker},new Date(at)).length,2)
})
