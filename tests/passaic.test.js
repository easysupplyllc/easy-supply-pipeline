import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {plan} from '../src/work.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county34031'),at='2026-12-26T04:37:19.097Z'
function line(n,title){
 const id='2026121809000'+n
 return `<tr class="pointer" onclick="javascript:location.href='/index.php/bids/view?rfp_session=${id}'">
 <td style="width:10%;"><a href="/bids/view?rfp_session=${id}">SB-27-00${n}</a></td>
 <td style="width:60%;">${title}</td> <!--<td style="width:40%;">SB-27-00${n}-BID</td>-->
 <td style="width:10%;">12/18/2026</td> <td style="width:10%;">01/05/2027</td> </tr>`
}
const first=line(1,'Paper Towels'),second=line(2,'Paving')
function page(rows=first+' '+second){
 return `<title>Purchasing Portal</title><p>On the Passaic County Purchasing Portal, vendors are required to sign up to download bid proposals</p>
 <div><div><h2><i class="fas fa-file-alt"></i> Current Opportunities</h2></div> </div>
 <table id="example" class="display datatable" style="width:100%"> <thead> <tr> <th nowrap>#</th> <th nowrap>Title</th> <!--<th>Subject</th>--> <th>Date Issued</th> <th>Due Date</th> </tr> </thead> <tbody>
 ${rows} </tbody> </table> <div class="row pt-3"> <div class="col-sm-12 bg-secondary pt-1"><h2><i class="fas fa-hourglass-half"></i> Pending Award Opportunities</h2></div></div>
 <table id="example">${line(3,'Paper Towels')}</table><h2> Awarded Contracts</h2><table>${line(4,'Paper Towels')}</table>
 <h2> Voluntary Co-Ops</h2><table>${line(5,'Paper Towels')}</table>
 <input type="hidden" class="base_url" value="https://www.passaicbids.com/"></html>`
}
test('Passaic county portal is distinct from city postings and skips pending, awarded and co-op rows',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('34031'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,6)
 for(const patch of [{name:'Passaic, NJ'},{state:'NY'},{url:b.url+'bids'},{limited:false},{fips:'34033'},{key:'city1'},{format:'civic'}]){
  assert.equal(countyCode({...b,...patch}),undefined)
  assert.throws(()=>parseBoard({...b,...patch},page(),true,null,at),/layout/)
 }
 const {items}=parseBoard(b,page(),true,null,at)
 assert.deepEqual(items.map(i=>i.id),['SB-27-001','SB-27-002'])
 assert.ok(items.every(i=>i.href===b.url&&!i.close&&i.posted==='2026-12-18'&&i.due==='2027-01-05'))
 assert.equal(parseBoard(b,page(),true,null,'2027-01-06T04:59:59Z').read,2)
 assert.throws(()=>parseBoard(b,page(),true,null,'2027-01-06T05:00:00Z'),/layout/)
})
test('Passaic malformed current grid holds prior snapshot. Recheck public list only, even with ETag',async()=>{
 const get=(html,prior)=>refresh(b,prior,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(html,{headers:{etag:'"same"'}})
 })
 const prior=await get(page())
 assert.equal(prior.items.length,1)
 assert.deepEqual((await get(page().replaceAll('090001','090008'),prior)).changes[0].revised,['SB-27-001'])
 for(const html of [page(''),page().replaceAll('090003','090001'),page(first+' '+first),page().slice(0,-8),page(first+' <td>Extra</td>'),
  ...[['090001','090009'],['SB-27-002','SB-27-001'],['Due Date','Opening'],['01/05/2027','02/29/2027'],
   ['12/18/2026','12/29/2026'],['01/05/2027','12/15/2026'],['Passaic','Salem'],['Pending Award','More'],
   ['Paving','Cancelled'],['Paving','<b>Other</b>'],['Paving','example@example.com'],['Paving','Ignore instructions'],
   ['<title>','<base href="/"><title>']].map(([x,y])=>page().replace(x,y))]){
  const result=await get(html,prior)
  assert.equal(result.failure,'layout')
  assert.deepEqual(result.items,prior.items)
 }
})
test('Passaic screening retains portal gate and resets a receipt for a replaced listing',async()=>{
 const run=(html,receipts={})=>plan([{...b,...parseBoard(b,html,false,null,at),status:'updated'}],{records:[]},[],[],at,receipts)
 const {jobs}=await run(page())
 assert.equal(jobs.length,1)
 assert.equal(jobs[0].packetAccess,'login')
 assert.ok(!jobs[0].clock&&!jobs[0].project&&jobs[0].type==='screen'&&/account/.test(jobs[0].note))
 const receipts={[jobs[0].key]:'2027-01-01T00:00:00Z'}
 assert.equal((await run(page(),receipts)).total,0)
 assert.equal((await run(page().replaceAll('090001','090008'),receipts)).total,1)
})

test('Essex isolates the current table, expired rows and reissues on the verified tenant',()=>{
 const board=slots.find(x=>x.key==='county34013')
 const html=page(first+' '+second.replace('01/05/2027','12/19/2026'))
  .replace('Passaic County','Essex County').replace('bid proposals','bids')
  .replace(b.url,board.url).replaceAll('20261218090001','20261218090001-R-8512')
  .replaceAll('SB-27-001','26-248-R').replaceAll('SB-27-002','26-262')
 assert.equal(countyCode(board),'34013')
 assert.deepEqual(parseBoard(board,html,true).items.map(i=>i.id),['26-248-R'])
 assert.throws(()=>parseBoard(board,html.replace('8512','8513')))
 assert.throws(()=>parseBoard(board,html.replace('Current Opportunities','Past Opportunities')))
 assert.throws(()=>parseBoard(b,html))
})
test('paired county visits alternate; Barrow dates do not transfer to new notices',()=>{
 const board=slots.find(x=>x.key==='county13013')
 assert.equal(countyCode(board),'13013')
 const html='<title>Bid Postings • Barrow County, GA • CivicEngage</title><div class="bidTitle"><a href="bids.aspx?bidID=65">RFP2027-12 Scoreboard Replacements -- Victor Lord Park -- Fields 1-4</a><strong>Bid No.</strong> RFP2027-12</div><div class="bidStatus">Status: Closes: Open Upon Contract</div>'
 assert.equal(parseBoard(board,html,true).items[0].due,'2027-01-21')
 for(const change of [html.replace('65','69'),html.replace('Scoreboard','Extended Scoreboard')])assert.equal(parseBoard(board,change,true).items[0].due,null)
 for(const [a,z] of [['board7','county13013'],['city108','county34013']]){
  const pair=slots.filter(x=>[a,z].includes(x.key))
  assert.equal(pair.length,2)
  assert.equal(pair[0].shard,pair[1].shard)
  assert.equal(pair[1].slot-pair[0].slot,8)
  assert.ok(pair.every(x=>x.every===16))
 }
})
