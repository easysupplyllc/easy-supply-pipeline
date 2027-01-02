import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,slots,combine,boardSeed,dueAt} from '../src/network.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {prepare} from '../public/trades.js'
const now='2027-01-02T03:47:54.000Z',later='2027-01-02T19:47:54.000Z'
const board=k=>slots.find(b=>b.key===k)
const cass=board('cassmi'),uca=board('ucaar')
const link='https://drive.google.com/file/d/SyntheticFixtureReference01/view'
function page(b,...rows){
 const title=b===cass?'Bids &amp; Equipment For Sale - Cass County Road Commission - Michigan':'Current Bids, RFPs, and RFQs'
 const body=b===cass?'<main><h3>Sealed bids are being accepted for the following until 1:00 p.m. January 13, 2027:</h3>'+
  '<p>'+rows.join('<br />')+'</p><h3>Bids have been accepted for the 2027 season:</h3><p>Old Tote Bags</p></main>':
  '<main><article><div class="entry-content" itemprop="text">The UCA Procurement Office Competitive Sealed Bids: '+
  'No bids or proposals will be accepted by fax or email.<ul></ul>'+rows.join('')+'</div></article></main>'
 return '<html><title>'+title+'</title><link rel="canonical" href="'+b.url+'" />'+body+'</html>'
}
const road='<strong><a href="'+link+'?usp=drive_link">27-98 Printed Tote Bags</a></strong>'
const campus='<p><strong>Bid Number &amp; Description: UCA-27-998 Printed Tote Bags<br />'+
 '<a href="'+link+'">'+link+'</a><br /></strong><strong>Opening Date: January 13, 2027<br />'+
 ' Opening Time: 9:00 a.m. central time<br /> Buyer: test@example.org<br /> Status: OPEN<br />'+
 ' Notice of Award to:<br /> Date of Notice: </strong></p>'
async function run(b,html,prev=b,at=now){
 let block,calls=0
 const data=await refresh(b,prev,at,async(url,o)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(o.redirect,'manual')
  assert.equal(o.method||'GET','GET')
  assert.deepEqual(o.headers,{})
  return new Response(html,{headers:{etag:'"test"'}})
 },r=>block={key:b.key,name:b.name,state:b.state,initial:false,stale:false,...register(r,null,at)})
 assert.equal(calls,1)
 return {data,block,source:combine([{...b,...data}],Date.parse(at))[0]}
}
const jobs=async(s,at=now,done={})=>(await plan([s],{records:[]},[],[],at,done)).jobs
test('issuer samples use alternate phases and convey no county or statewide credit',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,key,n] of [[cass,'city314',2],[uca,'city316',1]]){
  const city=board(key)
  assert.equal(city.shard,b.shard)
  for(let i=0;i<64;i++)assert.equal(+dueAt(b,i)+ +dueAt(city,i),+(i%8===3))
  assert.equal(countyCode(b),undefined)
  const seed=boardSeed[b.key]
  assert.equal(seed.rows.length,n)
  assert.ok(seed.rows.every(r=>r[4]===b.url&&!r[5]))
 }
})
for(const [b,row,code,kind] of [[cass,road,'27-98','screen'],[uca,campus,'UCA-27-998','verify date']]){
 const other=row.replace(code,code.replace(/8$/,'7')).replaceAll('Reference01','Reference02')
 test(b.key+' keeps lots distinct, deduplicates repeats and reopens on printed time or file change',async()=>{
  const a=await run(b,page(b,row,row))
  assert.equal(a.data.read,1)
  assert.equal(a.block.rows.length,1)
  assert.equal(jurisdictionReport([a.source]).totals.currentStatePortals,0)
  assert.deepEqual(await jobs(combine([{...b,items:a.data.items}],Date.parse(now))[0]),[])
  const found=await jobs(a.source)
  assert.deepEqual(found.map(j=>j.type),[kind])
  assert.equal(found[0].due,b===cass?'2027-01-13':null)
  if(b===uca)assert.equal(found[0].opening,'2027-01-13')
  assert.doesNotMatch(JSON.stringify([a,found]),/drive\.google|Reference01|test@example/)
  const held={[found[0].key]:'2027-01-10T00:00:00Z'}
  const pair=await run(b,page(b,other,row),a.data,later)
  assert.equal((await jobs(pair.source,later,held)).length,1)
  const cards=prepare({blocks:[pair.block],tracker:[],decisions:[]},new Date(later))
  assert.equal(cards.length,2)
  for(const html of [page(b,row).replaceAll('Reference01','Reference03'),page(b,row).replace(':00 ',':30 ')]){
   const x=await run(b,html,a.data,later)
   assert.equal((await jobs(x.source,later,held)).length,1)
  }
  const same=await run(b,page(b,row),a.data,later)
  assert.deepEqual(await jobs(same.source,later,held),[])
  assert.deepEqual(await jobs({...a.source,health:{...a.source.health,manualHold:true}}),[])
 })
 test(b.key+' rejects partial, contradictory, expired or awarded blocks without clearing history',async()=>{
  const a=await run(b,page(b,row))
  for(const html of [page(b),page(b,row,row.replace('Printed','Blue')),page(b,row,other.replaceAll('Reference02','Reference01')),
    page(b,row).slice(0,-7),page(b,row).replace(b.url,'https://example.org/'),
    page(b,row).replace('January 13','February 29'),page(b,row).replace('January 13','January 1'),
    page(b,row).replace('Printed','user@example.org'),page(b,row).replace('Printed','Withdrawn'),
    page(b,row).replace('drive.google.com','example.org'),page(b,row).replace('OPEN','CLOSED').replace('have been accepted','archived')]){
   const bad=await run(b,html,a.data,later)
   assert.equal(bad.data.failure,'layout')
   assert.equal(bad.data.checked,now)
   assert.deepEqual(bad.data.items,a.data.items)
   assert.equal(bad.block,undefined)
   assert.deepEqual(await jobs(bad.source,later),[])
  }
 })
}
