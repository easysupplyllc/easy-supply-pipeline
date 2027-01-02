import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,combine,refresh,dueAt} from '../src/network.js'
import {jurisdictionReport,countyCode,countyFeeds} from '../src/jurisdictions.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {listingDay} from '../src/backlog.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const now='2027-01-02T02:47:54.000Z',later='2027-01-02T18:47:54.000Z'
const b=slots.find(x=>x.key==='county08031')
const posting=(id='202699999',label='Printed Tote Bags')=>'<div class="list-item-container"><article>'+
 '<a href="https://www.denvergov.org/Business/Contract-Administration/Bids/'+id+'">'+
 '<h2 class="list-item-title">'+label+'</h2><p class="reference-number small-text">'+
 '<span class="label">Reference number:&nbsp;</span>Solicitation No. '+id+'</p>'+
 '<p class="applications-closing field-label small-text">Closing date January 15, 2027, 02:00 PM</p>'+
 '<p class="status-list tagged-as-list"><span class="label">Status:&nbsp;</span>Open</p></a></article></div>'
const second=posting('202699998','City Park Design')
const page=(...list)=>'<html><title>Current Bidding Opportunities - City and County of Denver</title>'+
 '<link rel="canonical" href="'+b.url+'" /><div class="listing-results">'+list.length+' Result(s) Found</div>'+
 list.join('')+'<div class="seamless-pagination left seamless-pagination-count-1">'+
 '<input value="Next" disabled="disabled"></div><div>Page 1 of 1</div></html>'
async function load(html,prev=b,at=now){
 let block
 const data=await refresh(b,prev,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(html,{headers:{etag:'"den"'}})
 },rows=>block={key:b.key,name:b.name,state:b.state,initial:false,stale:false,...register(rows,null,at)})
 return {block,data,source:combine([{...b,...data}],Date.parse(at))[0]}
}
const jobs=async(s,at=now,receipts={})=>(await plan([s],{records:[]},[],[],at,receipts)).jobs
test('Denver contract administration maps only to 08031 and uses one existing rotation phase',async()=>{
 assert.deepEqual(countyFeeds.get('08031'),[b.key])
 for(const patch of [{fips:'08001'},{state:'KS'},{url:b.url+'x'},{limited:false},{name:'Other'},{format:'civic'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 const t=slots.find(x=>x.key==='ushinghamma')
 assert.equal(t.shard,b.shard)
 for(let i=0;i<64;i++)assert.equal(+dueAt(t,i)+ +dueAt(b,i),+(i%8===2))
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(boardSeed[b.key].rows.length,5)
 assert.ok(boardSeed[b.key].rows.every(r=>!r[5]&&r[4].endsWith('/'+r[0])&&r[9]==='CO'))
 const a=await load(page(posting()))
 const initial=combine([{...b,items:a.data.items}],Date.parse(now))[0]
 assert.deepEqual(await jobs(initial),[])
 for(const s of [initial,a.source]){
  const r=jurisdictionReport([s],'CO').states[0]
  assert.equal(r.portal.status,'gap')
  assert.equal(r.current,+(s===a.source))
 }
})
test('only one screen per current product, closing time changes reopen verification',async()=>{
 const a=await load(page(posting(),second,posting()))
 assert.equal(a.data.read,2)
 assert.equal(a.block.rows.length,2)
 const found=await jobs(a.source)
 assert.deepEqual(found.map(j=>j.type),['screen'])
 assert.match(found[0].note,/02:00 PM.*time zone/)
 const held={[found[0].key]:'2027-01-13T00:00:00Z'}
 const same=await load(page(second,posting()),a.data,later)
 assert.deepEqual(await jobs(same.source,later,held),[])
 const edited=await load(page(posting().replace('02:00','03:00'),second),a.data,later)
 assert.equal((await jobs(edited.source,later,held)).length,1)
 const day='2027-01-16T06:59:00.000Z'
 assert.equal(listingDay(day,b.key),'2027-01-15')
 assert.equal(listingDay('2027-01-16T07:00:00.000Z',b.format),'2027-01-16')
 const cards=prepare({blocks:[a.block],tracker:[],decisions:[]},new Date(day))
 assert.equal(cards.length,2)
 assert.ok(cards.every(x=>x.phase==='Due today'))
})
test('a torn Denver result or conflicting duplicate preserves the last complete observation',async()=>{
 const a=await load(page(posting(),second))
 for(const html of [page(),page(posting(),second).replace('2 Result','3 Result'),page(posting()).slice(0,-7),
  page(posting(),posting().replace('02:00','04:00')),page(posting()).replace('1 of 1','1 of 2'),
  ...['January 15|February 29','Open|Closed','02:00|14:00','No. 202699998|No. 202699999',
      'City Park|user@example.org','www.denvergov.org|example.org','Contract-Administration|Other'].map(edit=>{
   const [from,to]=edit.split('|')
   return page(posting(),second.replace(from,to))
  })]){
  const bad=await load(html,a.data,later)
  assert.equal(bad.data.failure,'layout')
  assert.equal(bad.data.checked,now)
  assert.deepEqual(bad.data.items,a.data.items)
  assert.equal(bad.block,undefined)
  assert.deepEqual(await jobs(bad.source,later),[])
 }
})
