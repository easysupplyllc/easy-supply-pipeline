import test from 'node:test'
import assert from 'node:assert/strict'
import {officeLeads} from '../scripts/office-leads.mjs'
import {reporter} from '../src/nyscr.js'
const at='2026-12-21T13:30:00.000Z'
const ny=['2141860','Private fixture','Orleans County','2027-01-15',reporter,0,'','2026-12-18','','NY']
const ca=['BA-517260b322cc','Private fixture','COUNTY OF SAN BERNARDINO','2027-01-14',
 'https://bidauthor.com/bid/county-of-san-bernardino-ca-supplies-517260b322cc',1,'','2026-12-21','','CA']
const entry={key:'nyscr',state:'NY',rows:[ny],checked:at,initial:false,stale:false,omitted:0}
const secondary={...entry,key:'syndication',state:'US',platform:'BidAuthor',rows:[ca]}
const edit=(row,i,v)=>row.map((x,j)=>j===i?v:x)
const run=(...blocks)=>officeLeads({blocks},at,new Map([['36059',true]]))
test('unmapped offices only, separating historical references and sampled IDs without creating access',()=>{
 const old=edit(edit(ny,0,'2141861'),6,'2026-12-21')
 const result=run({...entry,rows:[ny,ny,old,edit(old,0,'2141862')]},secondary)
 assert.equal(result.issuerVerified,false)
 assert.equal(result.reviewRequired,true)
 assert.deepEqual(result.offices.map(o=>[o.fips,o.sample,o.history]),[
  ['36073',['nyscr/2141860'],['nyscr/2141861','nyscr/2141862']],
  ['06071',['syndication/BA-517260b322cc'],[]]])
 assert.doesNotMatch(JSON.stringify(result),/https|Private/)
 assert.equal(run({...entry,rows:[edit(ny,3,'2026-12-21')]}).offices[0].sample.length,0)
 for(const row of [edit(ny,2,'Nassau County'),edit(ny,2,'Orleans County Schools'),edit(ny,2,'Town of Orleans'),
   edit(ny,9,'LA'),edit(ny,4,reporter+'&skip=1'),edit(ny,6,'2026-12-22'),edit(ny,3,'2027-02-29')])
  assert.deepEqual(run({...entry,rows:[row]}).offices,[])
 for(const row of [edit(ca,9,'TX'),edit(ca,2,'COUNTY OF SAN DIEGO'),edit(ca,0,'BA-000000000000'),
   edit(ca,4,ca[4]+'?x'),edit(ca,4,ca[4].replace('.com/','.com.example/')),edit(ca,2,ca[2]+' DISTRICT')])
  assert.deepEqual(run({...secondary,rows:[row]}).offices,[])
})
test('identity changes in retained history block both versions even across different scopes',()=>{
 const other=edit(edit(ny,2,'Different agency'),6,'2026-12-20')
 for(const rows of [[other,ny],[ny,other,ny]]){
  const result=run({...entry,rows})
  assert.deepEqual(result.conflicts,['nyscr/2141860'])
  assert.deepEqual(result.offices,[])
 }
 for(const change of [{checked:'2026-12-21T10:29:59.000Z'},{platform:'Other'},{stale:true},{initial:true},
  {omitted:1},{historyGap:'2026-12-20'},{checked:'2026-12-21T13:30:00.001Z'}]){
  const r=run({...secondary,...change})
  assert.deepEqual(r.excluded,['syndication'])
  assert.deepEqual(r.offices,[])
 }
 assert.throws(()=>run(entry,entry))
 assert.deepEqual(run({...entry,checked:'2026-12-21T02:29:00.000Z'}).excluded,['nyscr'])
})
test('commissioning a verified county removes its secondary lead without suppressing other offices',()=>{
 assert.deepEqual(officeLeads({blocks:[entry,secondary]},at,new Map([['06071',true]])).offices.map(x=>x.fips),['36073'])
 assert.deepEqual(officeLeads({blocks:[secondary]},at).offices,[])
})

test('LA regional evidence requires a unique county number, RAMP ID and detail link even in history',()=>{
 const row=['123456','RFB-IS-12345678 - Private fixture','Los Angeles County','2027-01-02',
  'https://www.rampla.org/s/opportunity-details?id=006AAAAAAAAAAAAAAA',0,'','2026-12-20','']
 const b={...entry,key:'la',state:'CA',name:'Los Angeles RAMP',rows:[row,row]}
 const testRows=(...rows)=>run({...b,rows})
 const r=run(b)
 assert.deepEqual(r.offices,[{state:'CA',name:'Los Angeles County',fips:'06037',sample:['la/123456/RFB-IS-12345678'],history:[]}])
 assert.equal(r.issuerVerified,false)
 assert.doesNotMatch(JSON.stringify(r),/Private|https|006A/)
 assert.deepEqual(testRows(edit(row,6,'2026-12-21')).offices[0].history,r.offices[0].sample)
 assert.deepEqual(officeLeads({blocks:[b]},at,new Map([['06037',true]])).offices,[])
 for(const other of [edit(row,2,'Los Angeles City'),edit(row,2,'Los Angeles County Schools'),
  edit(row,4,row[4]+'&redirect'),edit(row,1,'RFB-IS-12345678X - Other'),[...row,'CA'],edit(row,0,' 123456')])
  assert.deepEqual(testRows(other).offices,[])
 const overnight='2026-12-21T06:30:00.000Z'
 assert.deepEqual(officeLeads({blocks:[{...b,checked:overnight,rows:[edit(row,7,'2026-12-21')]}]},overnight).offices,[])
 const old=edit(edit(row,6,'2026-12-20'),0,'999999')
 for(const collision of [edit(old,4,row[4].slice(0,-1)+'B'),edit(old,1,'Different subject'),edit(row,2,'Other')]){
  for(const rows of [[collision,row],[row,collision,row]]){
   assert.deepEqual(testRows(...rows).offices,[])
   assert.ok(testRows(...rows).conflicts.includes('la/123456'))
  }
 }
 for(const change of [{state:'NY'},{name:'County'},{checked:'2026-12-21T10:29:00.000Z'},{omitted:1}])
  assert.deepEqual(run({...b,...change}).excluded,['la'])
})
