import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed,dueAt} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {countyCode,jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const at='2027-01-02T09:47:54.000Z',later='2027-01-03T01:47:54.000Z'
const head='<h2 class="elementor-heading-title elementor-size-default">'
const mi=head+'REQUEST FOR PROPOSAL (“RFP”)</h2><p>Printed Tote Bags</p><p>OVERVIEW</p><p>Screen printed bags</p>'+
 '<a href="https://lakecountymi.gov/wp-content/uploads/2026/12/sample.pdf"><strong>LINK TO FULL PROPOSAL</strong></a>'+
 '<strong>RFP TIMELINE</strong><p><strong>RFP Release Issued:</strong> December 14, 2026<br />'+
 '<strong>RFP Due Date:</strong> January 11 2027, by 4:00 pm EST<br />Information: private@example.org</p>'
const nh='<tr><td>Printed Tote Bags</td><td>12:00 pm on Monday, January 11, 2027</td>'+
 '<td><a href="https://www.enfieldnh.gov/media/76543">RFP</a></td><td>&nbsp;</td></tr>'
const lake=rows=>head+'Current Requests</h2>'+rows+head+'Request for Bids (RFB)</h2><footer id="end"><p>800 10th St, Baldwin, MI 49304</p></footer>'
const enfield=rows=>'<p>Active RFPs, RFQs and Invitations to Bid will be listed here.</p><table><thead><tr>'+
 '<th>Project</th><th>Proposal Due</th><th>Proposal Documents RFPs, Bids, Updates</th><th>Awarded to</th></tr>'+
 '</thead><tbody>'+rows+'</tbody></table>'
const lookup=key=>slots.find(b=>b.key===key)

test('County attribution requires the exact Michigan buyer and rotating slots retain the same cost',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 const b=lookup('county26085')
 assert.equal(countyCode(b),'26085')
 for(const patch of [{key:'lake'},{state:'OH'},{fips:'26087'},{site:'other'},{limited:false},{name:'Lake County, OH'},{url:b.url+'other'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(countyCode(lookup('enfieldnh')),undefined)
 for(const [k,c] of [['county26085','city253'],['enfieldnh','city261']]){
  assert.equal(lookup(k).shard,lookup(c).shard)
  for(let n=0;n<64;n++)assert.equal(+dueAt(lookup(k),n)+ +dueAt(lookup(c),n),+(n%8===1))
 }
})
for(const [key,title,wrap,row,file,clock,invalid] of [
 ['county26085','Projects &#038; Bids &#8211; Lake County',lake,mi,'sample.pdf','4:00',
 ['Baldwin|Other','RFP Due Date:|Opening:','2026/12/|../','lakecountymi.gov/wp|other.example/wp','OVERVIEW|Withdrawn','4:00|16:00','(RFB)</h2>|(RFB)</h2>New work']],
 ['enfieldnh','Requests for Proposals (RFPs) &amp; Qualifications (RFQs) | Enfield NH',enfield,nh,'76543','12:00',
 ['Monday|Sunday','&nbsp;|Winner','Proposal Due|Opening','<tr><td>|<tr hidden><td>','gov/media|gov.example/media','12:00|13:00','>RFP</a>|>Results</a>']]
]){
 const board=lookup(key)
 const page=rows=>'<html><title>'+title+'</title><link rel="canonical" href="'+board.url+'" />'+wrap(rows)+'</html>'
 async function read(html,prior=board,time=at){
  let block,n=0
  const data=await refresh(board,prior,time,async(url,options)=>{
   n++
   assert.equal(url,board.url)
   assert.equal(options.method||'GET','GET')
   assert.equal(options.redirect,'manual')
   assert.deepEqual(options.headers,{})
   return new Response(html,{headers:{etag:'"office"'}})
  },rows=>block={...register(rows,null,time),key,name:board.name,state:board.state,initial:false,stale:false})
  assert.equal(n,1)
  const source=combine([{...board,...data}],Date.parse(time))
  const jobs=async(receipts={})=>(await plan(source,{records:[]},[],[],time,receipts)).jobs
  return {data,block,source,jobs}
 }
 test(key+' exact repeats collapse, date and file revisions reopen, and setup is not fresh evidence',async()=>{
  assert.equal(boardSeed[key].rows.length,1)
  assert.equal(boardSeed[key].rows[0][5],0)
  const result=await read(page(row+row))
  assert.equal(result.data.read,1)
  assert.equal(jurisdictionReport(result.source).totals.currentStatePortals,0)
  assert.deepEqual(result.block.rows[0].slice(1,6),['Printed Tote Bags',board.name,'2027-01-11',board.url,1])
  const jobs=await result.jobs()
  assert.deepEqual(jobs.map(j=>j.type),['screen'])
  assert.match(jobs[0].note,/Local reference/)
  assert.doesNotMatch(JSON.stringify([result,jobs]),/sample\.pdf|media\/76543|private@/)
  const receipts={[jobs[0].key]:'2027-01-03T10:00:00Z'}
  for(const [edit,count] of [[row,0],[row.replace('private@','other@'),0],[row.replace(file,'8'+file),1],
   [row.replace(clock,'2:00'),1],[row.replace('January 11','January 18'),1]]){
   const r=await read(page(edit),result.data,later)
   assert.equal((await r.jobs(receipts)).length,count)
  }
  const seed=combine([{...board,items:result.data.items}],Date.parse(at))
  assert.deepEqual((await plan(seed,{records:[]},[],[],at,{})).jobs,[])
  const {block}=await read(page(row+row.replace(file,'8'+file).replace('Tote Bags','Pens')))
  const code=block.rows[0][0]
  const tracker=[{id:'ES-999',url:board.url,agency:board.name,code,stage:'No bid',choice:'pass',due:'2027-01-11'}]
  const cards=prepare({blocks:[block],tracker,decisions:[]},new Date(at))
  assert.equal(cards.filter(x=>x.status==='Import match').length,1)
  assert.equal(cards.filter(x=>x.project).length,1)
 })
 test(key+' layout, conflicts, redirects, awards and unverified empty responses preserve last evidence only',async()=>{
  const first=await read(page(row))
  for(const bad of [page(''),page(row+row.replace(file,'8'+file)),page(row+row.replace('Tote Bags','Pens')),
   page(row).slice(0,-7),page(row).replace(board.url,'https://example.org/'),
   ...[...invalid,'January 11|February 29','Printed|Cancelled'].map(s=>page(row).replace(...s.split('|')))]){
   const r=await read(bad,first.data,later)
   assert.equal(r.data.failure,'layout',bad)
   assert.deepEqual(r.data.items,first.data.items)
   assert.equal(r.data.checked,at)
   assert.equal(r.block,undefined)
   assert.deepEqual(await r.jobs(),[])
  }
  assert.equal((await read(page(row),first.data,'2027-01-12T05:00:00.000Z')).data.failure,'layout')
 })
}
