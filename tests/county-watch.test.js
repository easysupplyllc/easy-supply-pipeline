import test from 'node:test'
import assert from 'node:assert/strict'
import {countyBuyerCode,countyFields} from '../src/county-watch.js'
import counties from '../src/counties.json' with {type:'json'}
import {directoryRows,matchesStatus} from '../public/directory.js'
import {countyBatch} from '../scripts/county-capacity.mjs'
import {slots} from '../src/network.js'
import {countyCode} from '../src/jurisdictions.js'
test('nationwide exact buyers, same names, conflicting states and statistical areas',()=>{
 let count=0
 for(const [state,areas] of Object.entries(counties))for(const [code,name] of areas){
  const match=countyBuyerCode(state,name)
  if(match){assert.equal(match,code);count++}
 }
 assert.equal(count,3112)
 assert.equal(countyBuyerCode('SC','COUNTY OF BEAUFORT'),'45013')
 assert.equal(countyBuyerCode('NC','Beaufort County'),'37013')
 assert.equal(countyBuyerCode('LA','Parish of Orleans'),'22071')
 for(const [s,n] of [['NC','Beaufort County, SC'],['SC','Beaufort County Schools'],['MA','Essex County'],['AK','Nome Census Area'],['US','Beaufort County']])assert.ok(!countyBuyerCode(s,n))
})
const at='2026-12-30T21:10:00.000Z'
test('exact matches stay with their own open row and do not elevate index evidence',()=>{
 const b={key:'sc',name:'SCBO',state:'SC',initial:false,stale:false,checked:at,
 rows:['Beaufort County','District','Beaufort County','Beaufort County'].map((n,i)=>['A'+i,'Paper towels',n,'2027-01-10','https://example.gov/'+i,1,i===2?'2026-12-30':'','','',i===3?'NC':'SC'])}
 for(const patch of [{stale:true},{initial:true},{platform:'GovernmentContracts.us'}])assert.deepEqual(countyFields({...b,...patch}),{})
 Object.assign(b,countyFields(b))
 assert.deepEqual(b.countyMatches,[[0,'45013','gap']])
 const rows=directoryRows({blocks:[b],tracker:[]},new Date(at))
 for(const filter of ['County gaps','County notices','County supplies'])assert.deepEqual(rows.filter(r=>matchesStatus(r,filter)).map(r=>r.id),['A0'])
})
test('pair only empty verified boards and preserve deployment inventory',()=>{
 const old=slots.find(b=>b.format==='civic'&&b.read===0&&!b.every&&countyCode(b))
 const block={key:old.key,name:old.name,state:old.state,initial:false,stale:false,checked:at,rows:[],omitted:0}
 const input={state:'SC',fips:'45013',verifiedCounty:true,url:'https://www.example.gov/bids.aspx',checked:at,
 bytes:Buffer.from('<title>Bid Postings • Beaufort County, SC • CivicEngage</title><div class="bidTitle"><a href="bids.aspx?bidID=7">Interior painting</a></div><div class="bidStatus">Status: Closes: Open 1/4/2027 11:00 AM</div>')}
 const plan=countyBatch({blocks:[block]},at,[input],[old])
 assert.equal(plan.boards[0].slot,plan.pairs[0].slot+8)
 assert.equal(plan.boards[0].shard,old.shard)
 assert.ok(!old.every)
 for(const patch of [{initial:true},{stale:true},{historyGap:true},{omitted:1},{rows:[[]]}])assert.throws(()=>countyBatch({blocks:[{...block,...patch}]},at,[input],[old]))
})
test('screen once with geographic context; honor existing receipts',async()=>{
 const {plan}=await import('../src/work.js')
 const item={kind:'Solicitation',id:'SALE1234',buyer:'Beaufort County',due:'2027-01-04',label:'Promotional goods',groups:['Promotional goods'],href:'https://example.org/bid'}
 const build=receipts=>plan([{items:[item],key:'sc',read:10,status:'updated'}],{records:[]},[],[],at,receipts)
 const {jobs}=await build({})
 assert.equal(jobs.length,1)
 assert.deepEqual(jobs[0].countyWatch,{fips:'45013',route:'gap'})
 assert.equal((await build({[jobs[0].key]:'2027-01-01T00:00:00Z'})).total,0)
})
