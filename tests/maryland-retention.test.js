import test from 'node:test'
import assert from 'node:assert/strict'
import {combine} from '../src/network.js'
import {reusedMaryland} from '../src/index-versions.js'
import {register} from '../src/register.js'
import {retain} from '../src/backlog.js'
import {prepare} from '../public/trades.js'
import {montgomeryUrl} from '../public/notice-key.js'

const id='7770001',buyer='Maryland · verify issuer'
const href='https://www.governmentcontracts.us/government-contracts/opportunity-details/701.htm'
const row=(label,posted,due)=>({id,buyer,href,kind:'Solicitation',state:'MD',label,posted,due})
const previous=row('Printed tote bags Lot 2 (7770001)','2026-12-01','2026-12-06')
const live=row('Printed tote bags Lot 1 (7770001)','2026-12-20','2027-01-13')
const before='2027-01-06T04:59:59.999Z',after='2027-01-06T05:00:00.000Z'
const start='2026-12-20T16:00:00.000Z'
const tracker=[{id:'ES-999',code:id,url:href,links:[{url:href}],agency:'Other County, MD',
 stage:'No bid',due:'2027-01-13',name:'Prior lot'}]
const cards=(blocks,now)=>prepare({tracker,blocks:blocks.map(b=>({...b,platform:'GovernmentContracts.us'}))},
 new Date(now)).filter(r=>r.platform&&!r.removed)

test('an elapsed Maryland lot on staggered pages holds the other lot through the last Eastern minute',()=>{
 const a=register([previous],null,start)
 const b=register([live,previous],null,start)
 const first=register([],a,'2026-12-21T10:00:00.000Z')
 const second=register([live],b,'2026-12-25T10:00:00.000Z')
 const near=[register([],first,before),register([live],second,before)]
 const missing=retain(null,{items:[previous]},{items:[live]},before)
 assert.equal(missing.items.length,1)
 for(const pair of [near,[...near].reverse()]){
  const visible=cards(pair,before)
  assert.deepEqual(visible.map(i=>[i.phase,i.project]),[['Verify date',undefined]])
 }
 const expired=[register([],near[0],after),register([live],near[1],after)]
 assert.equal(retain(missing,{items:[live]},{items:[live]},after).items.length,0)
 assert.deepEqual(expired.map(b=>b.rows.length),[0,1])
 assert.equal(cards(expired,after)[0].project,'ES-999')
 // A stale prior page cannot extend this hold when no refresh ran.
 assert.equal(cards(near,after)[0].project,'ES-999')
})

test('fresh and retained Montgomery rows honor summer midnight without extending unrelated history',()=>{
 const early='2027-07-06T03:59:59.999Z',late='2027-07-06T04:00:00.000Z'
 const index={...previous,posted:'2027-06-01',due:'2027-06-05'}
 const county={...index,label:'Printed tote bags Lot 2',buyer:'Printing',href:montgomeryUrl+'&number='+id}
 const unrelated={...index,buyer:'Another buyer',href:'https://example.org/listing'}
 for(const item of [county,index,unrelated]){
  const prior=register([item],null,'2027-06-04T16:00:00.000Z')
  const expected=item===unrelated?0:1
  assert.equal(register([item],null,early).rows.length,expected)
  const held=register([],prior,early)
  assert.equal(held.rows.length,expected)
  assert.equal(register([],held,late).rows.length,0)
  assert.equal(register([item],null,late).rows.length,0)
 }
})

test('lower addendum returning during a page outage binds its own review until Eastern expiry',async()=>{
 const amendment=n=>({...previous,label:'Printed tote bags Lot 2 (7770001 Addendum '+n+')'})
 const group=(key,items,lost=[],failure)=>({key,format:'gc',slot:0,url:href,
  checked:before,attempted:before,items,read:items.length,failure,missing:{items:lost,overflow:0}})
 const absent=missingSince=>({...amendment(3),missingSince})
 const one=group('gc901',[live],[absent(start)])
 const two=group('gc902',[],[absent('2026-12-24T16:00:00.000Z')])
 const lower=group('gc903',[amendment(1)])
 const binding=async(pages,day='2027-01-05')=>{
  const sources=combine(pages,Date.parse(before))
  return (await reusedMaryland(sources,day,JSON.stringify)).get(href)
 }
 const original=await binding([one,two])
 assert.ok(original)
 assert.equal(await binding([two,one]),original)
 const returned=await binding([one,two,lower])
 assert.ok(returned&&returned!==original)
 const failed={...lower,failure:'timeout'}
 const outage=await binding([failed,two,one])
 assert.ok(outage&&outage!==returned)
 assert.equal(await binding([lower,two,one]),returned)
 assert.equal(await binding([lower,two,one],'2027-01-06'),undefined)
 const prior=register([amendment(3)],null,start)
 const blocks=[register([live],prior,before),register([],prior,before),register([amendment(1)],null,before)]
 assert.equal(cards(blocks,before).find(r=>r.label===live.label).phase,'Verify date')
 assert.equal(cards(blocks,after).find(r=>r.label===live.label).project,'ES-999')
})

test('an early removal cannot retire a reused detail before the close evidence expires',async()=>{
 const older={...previous,posted:'2026-11-01'}
 const issued='2026-11-03T13:00:00.000Z',gone='2026-11-04T16:00:00.000Z'
 const missing=retain(null,{items:[older]},{items:[]},gone)
 const absent=register([],register([older],null,issued),gone)
 const old=register([],absent,before)
 const current=register([live],null,before)
 const lost=retain(missing,{items:[]},{items:[]},before)
 const page=(key,items,history)=>({key,format:'gc',slot:0,url:href,items,read:items.length,
  checked:before,attempted:before,missing:history})
 const pair=[page('gc911',[],lost),page('gc912',[live])]
 const binding=async pages=>(await reusedMaryland(combine(pages,Date.parse(before)),'2027-01-05',JSON.stringify)).get(href)
 const original=await binding(pair)
 assert.ok(original)
 assert.equal(await binding([...pair].reverse()),original)
 const outage=await binding([{...pair[0],failure:'timeout'},pair[1]])
 assert.ok(outage&&outage!==original)
 assert.equal(old.rows[0]?.[6],gone.slice(0,10))
 for(const blocks of [[old,current],[current,old]]){
  const visible=cards(blocks,before)
  assert.deepEqual(visible.map(x=>[x.phase,x.project]),[['Verify date',undefined]])
  assert.equal(cards(blocks,after)[0].project,'ES-999')
 }
 assert.equal(register([],old,after).rows.length,0)
 assert.equal(retain(lost,{items:[]},{items:[]},after).items.length,0)
 const back=register([older],old,before)
 assert.deepEqual(back.rows.map(r=>r[6]),[''])
})

test('a long absent Maryland date still overlaps the issuer without extending general history',()=>{
 const now='2027-01-03T18:00:00.000Z',gone='2026-11-21T18:00:00.000Z'
 const copy={...live,posted:'2026-11-15',due:'2026-12-06'}
 const issuer={...live,buyer:'Printing',posted:'2026-12-02',label:'Printed tote bags Lot 1',
  href:montgomeryUrl+'&number='+id}
 const lost=item=>register([],register([],register([item],null,gone),gone),now)
 const county={...register([issuer],null,now),key:'mdopen',platform:'County'}
 const mirror={...lost(copy),platform:'GovernmentContracts.us'}
 const view=blocks=>prepare({tracker:[],blocks},new Date(now)).map(x=>[x.label,x.phase])
 assert.deepEqual(view([county]),[[issuer.label,'Open']])
 for(const blocks of [[county,mirror],[mirror,county]])
  assert.deepEqual(view(blocks),[[issuer.label,'Verify date']])
 assert.equal(lost({...issuer,posted:copy.posted,due:copy.due}).rows.length,1)
 for(const item of [{...copy,state:'VA'},{...copy,due:''},{...copy,posted:'2026-12-07'},
  {...copy,href:'https://example.org/listing'},{...copy,due:'2026-11-31'}])
  assert.equal(lost(item).rows.length,0)
})

test('extended evidence yields to ordinary history and current notices at the byte cap',()=>{
 const at='2026-12-01T12:00:00.000Z'
 const current={...live,posted:'2026-11-25'}
 const prior=register([current],null,at)
 const removed=register([],prior,at)
 const rows=Array.from({length:1100},(_,n)=>({...live,id:'A'+n,buyer:'Another buyer',
  href:'https://example.org/'+n,label:'Printing supplies lot '+n}))
 const recent=register([],register(rows,null,start),start)
 const expected=register([current],recent,before)
 const mixed=register([current],{rows:[...removed.rows,...recent.rows]},before)
 // Exact return consumes the absence. A separate dated alias may only
 // fill spare space after all ordinary rows have been considered.
 assert.deepEqual(mixed,expected)
 const other={...current,label:'Large format printing (7770001 Addendum 1)'}
 const extra=register([],register([other],null,at),at)
 const full=register([current],{rows:[...extra.rows,...recent.rows]},before)
 assert.ok(recent.omitted>0)
 assert.deepEqual(full.rows.slice(0,expected.rows.length),expected.rows)
 assert.equal(full.rows.length+full.omitted,expected.rows.length+expected.omitted+1)
})

test('a retired undated copy stops freezing revised Maryland closes at its own UTC cutoff',()=>{
 const one={...live,due:'2027-02-13'}
 const two={...one,href:href.replace('701.htm','702.htm'),id:'7770002',label:'Printed towels (7770002)'}
 const initial=[one,two],revised=initial.map(i=>({...i,due:'2027-02-15'}))
 const first='2026-12-20T23:59:59.999Z',second='2026-12-21T00:00:00.000Z'
 const blank=initial.map(i=>({...i,due:null}))
 const history=[...initial,...blank],remaining=[...initial,blank[1]]
 const a=register(remaining,register(history,null,first),first)
 const b=register(initial,a,second)
 const old=retain(retain(null,{items:history},{items:remaining},first),{items:remaining},{items:initial},second)
 const retired=retain(old,{items:initial},{items:initial},'2026-12-28T00:00:00.000Z')
 assert.equal(retired.mdHistory.length,2)
 for(const [at,ids] of [['2027-01-19T23:59:59.999Z',[one.id,two.id]],
  ['2027-01-20T00:00:00.000Z',[two.id]],['2027-01-21T00:00:00.000Z',[]]]){
  for(const items of [revised,revised.toReversed()]){
   const q=retain(retired,{items:initial},{items},at)
   const next=register(items,b,at)
   const missing=next.rows.filter(r=>r[6])
   assert.deepEqual(q.items.map(i=>i.id).sort(),ids)
   assert.deepEqual(missing.filter(r=>r[3]).map(r=>r[0]).sort(),ids)
   assert.deepEqual(missing.filter(r=>!r[3]).map(r=>r[0]).sort(),ids)
   assert.deepEqual(next.rows.filter(r=>!r[6]).map(r=>r[3]),['2027-02-15','2027-02-15'])
  }
 }
})
