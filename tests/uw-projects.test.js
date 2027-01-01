import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,combine,boardSeed,refresh,dueAt} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
const b=slots.find(b=>b.key==='uwprojects'),prior=slots.find(b=>b.key==='uscityofwasilla')
const when='2027-01-01T19:47:55.000Z'
const field=(name,val)=>'<tr><td><p>'+name+'</p></td><td>'+val+'</td></tr>'
function card(stages){
 return '<h3 class="cfct-mod-title ">Uniforms Center Renovation</h3><button>Bid Overview</button>'+
  '<table width="535"><tbody>'+field('Project ID:','UWSA Project No. F-25-123')+field('Institution:','UW-Madison')+
  field('Location:','Site')+field('Construction Estimate:','$1,000')+field('Bid Document Question Due Date:','December 28, 2026')+
  stages.map(([stage,date])=>field(stage+' Bid Due Date:',date+' @ 1:30pm CT')).join('')+
  field('Date Posted:','December 1, 2026')+'</tbody></table><form>Hidden contact@example.org</form>'+
  '<button>Addenda: Last Updated January 1, 2027</button><a href="/files/a.pdf">Addendum 1</a>'
}
const first=card([['MEP','January 6, 2027'],['GPC','January 18, 2027']]),second=card([['AAC','January 18, 2027']])
const page=body=>'<html><title>Design &amp; Construction Opportunities | Procurement</title><link rel="canonical" href="'+b.url+'" />'+
 '<h2>Construction Projects</h2>'+body+'<h2>Consultant, Architect and Engineer Services – Request for Qualifications</h2></html>'
async function run(html,old,t=when){
 let block
 const r=await refresh(b,old,t,async(url,o)=>{
  assert.equal(url,b.url)
  assert.equal(o.method||'GET','GET')
  assert.equal(o.redirect,'manual')
  assert.deepEqual(o.headers,{})
  return new Response(html,{headers:{etag:'"test"'}})
 },rows=>block={...register(rows,null,t),initial:false,stale:false,key:b.key,name:b.name,state:b.state})
 return {block,r}
}
test('UW central campus procurement keeps packages and phases distinct without goods or state credit',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(b.shard,prior.shard)
 for(let t=0;t<64;t++)assert.equal(+dueAt(b,t)+ +dueAt(prior,t),+(t%8===2))
 assert.equal(boardSeed[b.key].rows.length,3)
 for(const body of [first+second,second+first]){
  const {block,r}=await run(page(body))
  assert.equal(r.read,3)
  assert.equal(r.items.length,0)
  assert.deepEqual(block.rows.map(x=>[x[0],x[3],x[8]]).sort(),[
   ['F-25-123 AAC','2027-01-18','1:30 PM'],['F-25-123 GPC','2027-01-18','1:30 PM'],['F-25-123 MEP','2027-01-06','1:30 PM']])
  assert.ok(block.rows.every(x=>x[1].startsWith('Addenda · ')&&x[4]===b.url&&x[5]===0))
  assert.doesNotMatch(JSON.stringify(block),/contact|files|1,000|Hidden/)
  const s=combine([{...b,...r}],Date.parse(when))
  assert.equal(jurisdictionReport(s).totals.currentStatePortals,0)
  assert.deepEqual((await plan(s,{records:[]},[],[],when,{})).jobs,[])
  assert.equal(prepare({blocks:[block],tracker:[],decisions:[]},new Date(when)).length,3)
 }
 const html=page(first)
 assert.equal(parseBoard(b,html,true,null,'2027-01-07T05:59:00Z').read,2)
 assert.equal(parseBoard(b,html,true,null,'2027-01-07T06:00:00Z').read,1)
})
test('invalid or ambiguous construction notices retain last evidence',async()=>{
 const good=page(first+second),{r}=await run(good)
 for(const patch of [{key:'other'},{url:b.url+'past'},{limited:false},{state:'IL'},{fips:'55001'}])
  assert.throws(()=>parseBoard({...b,...patch},good))
 for(const bad of [page(''),page(first+first),good.slice(0,-7),good.replace('GPC','MEP'),good.replace('pm CT','pm ET'),
  good.replace('1:30','1:60'),good.replace('January 6','February 29'),good.replace('Uniforms','Closed'),good.replace('UW-Madison','Other'),
  good.replace('Addendum 1','Notice'),good.replace('Date Posted','Date Awarded'),good.replace('F-25-123','F-25'),
  good.replace('AAC Bid','Other Bid'),good.replace('MEP Bid','Question'),'<title>Login</title>']){
   const failed=await run(bad,r,'2027-01-02T11:47:55.000Z')
   assert.ok(failed.r.failure)
   assert.equal(failed.r.checked,when)
   assert.equal(failed.block,undefined)
 }
})
