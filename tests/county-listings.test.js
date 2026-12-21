import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {plan} from '../src/work.js'
import {classify} from '../src/markets.js'
const d=slots.find(b=>b.key==='county48113'),s=slots.find(b=>b.key==='bfsussex')
const at='2026-12-21T11:47:00.000Z'
const row=(id='2027-001-1234',title='Kitchen Supplies, Paper and Plastic')=>{
 const root='/Assets/uploads/docs/purchasing/Annual-Quotes-Bids-RFPs/IFB-RFP-RFQ/2027/'
 return `<tr><td><p>${id}</p><a href="${root}${id}.pdf">IFB ${title}</a>
 <a href="${root}Addendum%20-1%20${id}.pdf">Addendum #1</a></td>
 <td>${title}</td><td>1/4/2027</td><td>Sample buyer</td><td>test@example.org</td></tr>`
}
const page=body=>`<title>Purchasing Department | View and Download Current Formal Business Opportunities</title>
 view and download only to Dallas County formal solicitations <a href="https://www.bidnetdirect.com/texas/dallas-county"></a>
 <table class="table table-striped table-condensed table-responsive"><tbody>
 <tr><td>Solicitation Number Title Anticipated Closing Date Buyer Name Buyer E-mail Address</td></tr>
 ${body}</tbody></table>`
const load=(b,html,prev,time=at)=>refresh(b,prev,time,(url,opts)=>{
 assert.equal(url,b.url)
 assert.equal(opts.redirect,'manual')
 assert.equal(opts.method,undefined)
 return new Response(html)
})
const jobs=async(b,data)=>(await plan([{...b,...data,status:'updated'}],{records:[]},[],[],at)).jobs
test('two exact official scopes and one dedicated shared rate gate',()=>{
 for(const b of [d,s]){
  assert.deepEqual(countyFeeds.get(b.fips),[b.key])
  for(const bad of [{name:'School'},{limited:false},{url:b.url+'/'},{fips:'48101'},{state:'LA'}])
   assert.equal(countyCode({...b,...bad}),undefined)
 }
 assert.equal(countyCode({...s,referral:d.url}),undefined)
 assert.ok(slots.filter(b=>b.format==='bonfire').every(b=>b.shard===21))
 assert.equal(boardSeed[d.key].rows.length,2)
 assert.equal(boardSeed[s.key].rows.length,0)
 assert.ok(boardSeed[d.key].rows.every(r=>!r[3]&&!r[8]))
})
test('Dallas keeps mixed fit, anticipated dates and addenda separate from deadlines and contacts',async()=>{
 let directory
 const data=parseBoard(d,page(row()+row('2027-002-1222','Concrete')),false,rows=>directory=register(rows,null,at))
 assert.equal(data.read,2)
 assert.deepEqual(directory.rows.map(r=>r[5]),[1,0])
 assert.doesNotMatch(JSON.stringify([data,directory]),/Sample buyer|example.org/)
 assert.equal(register([{...data.items[0],href:s.url}],null,at).rows.length,0)
 assert.deepEqual(data.items[0].groups,['Foodservice disposables'])
 assert.deepEqual(classify('Kitchen Supplies, Paper and Plastic Recycling'),[])
 const [job]=await jobs(d,data)
 assert.equal(job.type,'verify date')
 assert.equal(job.addenda,1)
 assert.equal(job.anticipated,'2027-01-04')
 assert.equal(job.due,null)
 assert.match(job.note,/BidNet/)
})
test('Dallas validates the full table and preserves prior evidence on ambiguous changes',async()=>{
 const x=page(row())
 for(const bad of [page(''),page(row()+row()),x.replace('Dallas County','Another County'),x.replace('1/4','2/29'),
  x.replace('Addendum #1','Addendum #2'),x.replace('-1%20','-2%20'),x.replace('/Assets','//evil.example/Assets'),
  x.replace('href="','href="../'),x.replace('IFB Kitchen','RFP Different'),x.replace('1234.pdf','1235.pdf'),
  x.replace('2027-001-1234','555-111-2222'),x.replaceAll('Kitchen','cancelled'),x+'<table>',x+'<base href="/">'])
  assert.throws(()=>parseBoard(d,bad),/layout/)
 const first=await load(d,x)
 const next=await load(d,x.replace('1234.pdf','1234-v2.pdf'),first,'2026-12-21T19:47:00Z')
 assert.deepEqual(next.changes[0].revised,['2027-001-1234'])
 const failed=await load(d,page(''),next,'2026-12-22T03:47:00Z')
 assert.equal(failed.failure,'layout')
 assert.equal(failed.checked,next.checked)
 assert.deepEqual(failed.items,next.items)
})
const envelope=projects=>JSON.stringify({success:1,message:'Success',payload:{projects,departments:[]}})
const project={ProjectID:'9',ReferenceID:'R-17',ProjectName:'Paper towels',ProjectVisibilityID:'1',
 ProjectStatusID:'2',ProjectSubStatusID:'1',DateClose:'2027-02-02 10:30:00'}
test('Sussex requires explicit empty evidence, bound identifiers and public status. Unzoned times stay unresolved',async()=>{
 const empty=await load(s,envelope([]))
 assert.equal(empty.read,0)
 assert.equal(empty.confirmedUrl,s.url)
 const next=await load(s,envelope({9:project}),empty,'2026-12-21T19:47:00Z')
 const [job]=await jobs(s,next)
 assert.equal(job.href,'https://sussex.bonfirehub.com/opportunities/9')
 assert.equal(job.type,'verify date')
 assert.equal(job.due,null)
 assert.equal(job.clock,undefined)
 for(const bad of [{},[project],{8:project},{9:{...project,ProjectStatusID:'3'}},{9:{...project,ProjectVisibilityID:'2'}},
  {9:{...project,DateClose:'2027-02-29 12:30:00'}}])assert.throws(()=>parseBoard(s,envelope(bad)),/layout/)
 assert.throws(()=>parseBoard(s,envelope([]).replace('[]','null')),/layout/)
})
