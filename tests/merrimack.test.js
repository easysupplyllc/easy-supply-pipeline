import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,refresh,boardSeed,dueAt} from '../src/network.js'
import {prepare} from '../public/trades.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const board=slots.find(b=>b.key==='merrimacknh')
const first='2027-01-02T11:47:00.000Z',next='2027-01-03T03:47:00.000Z'
const link=(n,text)=>'<a href="/DocumentCenter/View/'+n+'" target="_blank" rel="noopener">'+text+'</a>'
const row='<p>'+link(111,'Printed Tote Bags')+'. <strong>A mandatory field review meeting will be held at 9:00am, on Tuesday, January 5, 2027.</strong>'+
 '<span style="text-decoration: underline;">Responses are due by Friday, January 15, 2027</span>.</p>'+
 '<ul><li>'+link(112,'Drawings for Bags')+'</li><li>'+link(113,'Addendum 1')+'</li></ul>'
const page=rows=>'<!DOCTYPE html><html><title>Bid Opportunities | Merrimack, NH</title><a href="/322/Bid-Opportunities">Bid Opportunities</a>'+
 '<div><h3 class="subhead2"><abbr>Current bid opportunities</abbr></h3><p><br></p>'+rows+'<p><br></p></div></html>'
async function visit(body,prior=board,b=board){
 const at=prior===board?first:next
 let block
 const data=await refresh(b,prior,at,async(url,options)=>{
  assert.equal(url,board.url)
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(body)
 },rows=>block=register(rows,null,at))
 const sources=combine([{...b,...data}],Date.parse(at),true)
 const jobs=async(receipts={})=>(await plan(sources,{records:[]},[],[],at,receipts)).jobs
 return {block,data,sources,jobs}
}
test('Merrimack keeps field reviews separate from receipts and binds supplements to the request',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 const city=slots.find(b=>b.key==='city37')
 for(let i=0;i<16;i++)assert.equal(+dueAt(city,i)+ +dueAt(board,i),Number(i%8===3))
 assert.equal(boardSeed[board.key].rows.length,1)
 assert.equal(boardSeed[board.key].rows[0][5],0)
 const result=await visit(page(row+row))
 assert.equal(result.data.read,1)
 assert.deepEqual(result.block.rows.map(r=>r.slice(1,6)),[['Mandatory field review · Addenda · Printed Tote Bags',board.name,'2027-01-15',board.url,1]])
 assert.equal(jurisdictionReport(result.sources).totals.currentStatePortals,0)
 const jobs=await result.jobs()
 assert.deepEqual(jobs.map(j=>j.type),['screen'])
 assert.match(jobs[0].note,/mandatory visits/)
 assert.doesNotMatch(JSON.stringify([jobs,result]),/DocumentCenter|9:00am/)
 const second=row.replace('Tote Bags','Pens').replaceAll('11','22')
 const {block}=await visit(page(row+second))
 const tracker=[{id:'ES-999',url:board.url,agency:board.name,code:block.rows[0][0],stage:'No bid',choice:'pass',due:'2027-01-15'}]
 const cards=prepare({blocks:[{...block,key:board.key,state:'NH',name:board.name,initial:false,stale:false}],tracker,decisions:[]},new Date(first))
 assert.equal(cards.filter(c=>c.project).length,1)
 assert.equal(cards.filter(c=>c.status==='Import match').length,1)
 const receipts={[jobs[0].key]:'2027-01-04T00:00:00Z'}
 for(const [edit,n] of [[row,0],[row.replace('9:00','10:00'),1],[row.replace('113','114'),1],
  [row.replace('111','115'),1],[row.replace('January 15','January 22'),1]]){
  const r=await visit(page(edit),result.data)
  assert.equal((await r.jobs(receipts)).length,n)
 }
})
test('Merrimack holds conflicting, expired, missing or unbound evidence without new screens',async()=>{
 const good=await visit(page(row))
 for(const bad of ['',row.replace('Friday','Thursday'),row.replace('January 15','February 30'),
  row.replace('January 15, 2027','December 25, 2026'),row.replace('Responses','Questions'),
  row.replace('Addendum 1','Addendum 2'),row.replace('113','111'),row.replace('Printed','Cancelled'),
  row.replace('/DocumentCenter','https://example.org/DocumentCenter'),row+row.replace('113','121'),
  row+'<p>Other solicitation</p>',row.replace('Drawings','Award')]){
  const held=await visit(page(bad),good.data)
  assert.equal(held.data.failure,'layout')
  assert.equal(held.block,undefined)
  assert.equal(held.data.checked,first)
  assert.deepEqual(await held.jobs(),[])
 }
 for(const patch of [{fips:'33011'},{state:'KS'},{name:'Other town'}])
  assert.equal((await visit(page(row),good.data,{...board,...patch})).data.failure,'layout')
})
