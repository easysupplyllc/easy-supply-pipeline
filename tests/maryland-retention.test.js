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
