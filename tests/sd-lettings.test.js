import {test} from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,dueAt,boardSeed} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {jurisdictionReport,countyCode} from '../src/jurisdictions.js'
import {advertised} from '../src/sd-lettings.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const b=slots.find(b=>b.key==='sddot')
const at='2027-01-01T21:47:00.000Z',later='2027-01-02T13:47:00.000Z'
const route=c=>'ebslettingsdetail1.aspx?args='+c.repeat(48)
const page=(path,title,body)=>'<html><title> South Dakota Department of Transportation - </title>'+
 '<form name="aspnetForm" method="post" action="./'+path+'" id="aspnetForm" autocomplete="off">'+
 '<span id="cpSubContent_MainTitle1_MainTitle">'+title+'</span>'+body+'</form></html>'
const entry=(n,c,d)=>'<li style="text-align: left;"> <a id="ctl00_cpSubContent_repCurLettings_ctl0'+n+'_LettingId" href="'+route(c)+'"><font color="#872E2E">'+d+'</font></a> </li>'
const index=page('ebslettings1.aspx','SDEBS Lettings','<span>Anticipated Bidding Schedule:</span>'+
 '<span>Lettings Currently Advertised for Bids:</span> '+entry(0,'B','February 3, 2027')+' '+entry(1,'A','January 20, 2027')+
 ' <br /> <br /> <span id="ctl00_cpSubContent_Label3">Status of Lettings Post Bid Opening:</span>'+entry(0,'C','December 2, 2026').replace('repCur','repPostBid'))
const row=(n,code,title)=>'<tr align="left" valign="top" bgcolor="#C4C4C4"> <td valign="top" width="5%"><span>* '+n+'</span></td>'+
 '<td valign="top" width="55%"><span>TEST (1) - '+title+' - PCN - '+code+'<br /></span><span>Test Area<br /></span>'+
 '<span>0 - addendums for this contract<br /></span><span>0 - questions for this contract<br /></span>'+
 '<a href="https://apps.sd.gov/HC65C2C/EBS/lettings/specprov/'+code+'_SpecProv.pdf">Special Provisions</a>'+
 '<a>Project Q&A<br /></a><a>View Addenda<br /></a></td><td>Plans</td> </tr>'
const detail=page(route('A'),'Letting Detail','<span id="ctl00_cpSubContent_lblLettingDate" style="display:inline-block; margin-left:12px; font-size:16px;"><font color="Black">January 20, 2027</font></span>'+
 '<a id="ctl00_cpSubContent_noticetocontractors" href="https://apps.sd.gov/HC65C2C/EBS/lettings/012027Notice.pdf"><font>Advertisement of Highway Bid Letting</font></a>'+
 '<table id="ctl00_cpSubContent_itemtable" rules="all" border="1" width="728"><tr><td>Projects Available for Bidding</td></tr>'+
 '<tr><td>Item #</td><td>Contract Information</td><td>Plans</td></tr>'+row(1,'Z001','Printed Tote Bags')+row(2,'Z002','Resurfacing')+
 '</table><table>* Indicates Combo Bids. Indicates Optional Combination Bids</table>')
async function project(body=detail,prior,t=at,landing=index){
 const calls=[]
 let block
 const result=await refresh(b,prior,t,async(url,opts)=>{
  calls.push([url,opts.method||'GET',opts.redirect,opts.headers||{}])
  const html=calls.length===1?landing:body
  return typeof html==='string'?new Response(html,{headers:{etag:'"same"'}}):html
 },rows=>block={...register(rows,null,t),key:b.key,state:b.state,name:b.name,initial:false,stale:false})
 assert.deepEqual(calls,[[b.url,'GET','manual',{}],[new URL(route('A'),b.url).href,'GET','manual',{}]].slice(0,calls.length))
 return {calls,block,result,source:combine([{...b,...result}],Date.parse(t))[0]}
}
const jobs=async(s,t=at,r={})=>(await plan([s],{records:[]},[],[],t,r)).jobs
test('charge both listing requests in every phase and keep the agency sample separate from statewide reach',async()=>{
 const towns=slots.filter(x=>['ussantapaula','ushardeevillesc'].includes(x.key))
 assert.equal(towns.length,2)
 assert.ok(towns.every(x=>x.shard===b.shard))
 for(let t=0;t<64;t++)assert.equal(2*dueAt(b,t)+towns.filter(x=>dueAt(x,t)).length,t%8===5?2:0)
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(countyCode(b),undefined)
 assert.equal(boardSeed.sddot.rows.length,8)
 assert.ok(boardSeed.sddot.rows.every(r=>!r[3]&&!r[5]&&r[4]===b.url&&r[1].startsWith('Letting 2027-01-20 · ')))
 const {source}=await project()
 assert.equal(jurisdictionReport([source]).totals.currentStatePortals,0)
})
test('earliest advertised letting only, one verification per fit revision and no assumed receipt deadline',async()=>{
 const {calls,result,block,source}=await project()
 assert.equal(calls.length,2)
 assert.equal(result.read,2)
 assert.equal(result.items.length,1)
 assert.ok(!result.etag&&!JSON.stringify({block,result}).includes('args='))
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.length,2)
 assert.ok(cards.every(c=>c.phase==='Verify date'))
 const tasks=await jobs(source)
 assert.deepEqual(tasks.map(j=>[j.type,j.id,j.opening,j.due]),[['verify date','PCN-Z001','2027-01-20',null]])
 assert.match(tasks[0].note,/prequalification/)
 const receipts={[tasks[0].key]:'2027-01-10T00:00:00.000Z'}
 const again=await project(detail,result,later)
 assert.deepEqual(await jobs(again.source,later,receipts),[])
 const amended=await project(detail.replace('0 - addendums','1 - addendums'),result,later)
 assert.match(amended.block.rows[0][1],/Combo · Addenda/)
 assert.equal((await jobs(amended.source,later,receipts)).length,1)
 assert.deepEqual(await jobs(source,'2027-01-20T06:00:00.000Z'),[])
 assert.deepEqual(await jobs(combine([{...b,items:result.items}],Date.parse(at))[0]),[])
 assert.equal(advertised(b,index,'2027-01-20T05:59:59.999Z').path,route('A'))
 assert.equal(advertised(b,index,'2027-01-20T06:00:00.000Z').path,route('B'))
})
test('reject mismatched, held or truncated pairs and retain only the last good observation through recovery',async()=>{
 const {result}=await project()
 for(const changes of [{key:'other'},{url:b.url+'/'},{site:b.url},{name:'Other'},{state:'ND'},{limited:false},{fips:'46001'}])
  assert.throws(()=>advertised({...b,...changes},index,at))
 for(const bad of [index.replace(route('A'),'https://example.org/'+route('A')),index.replace('February 3','February 30'),
  index.replace(route('C'),route('A')),index.replace('Currently Advertised','Completed'),index.replace(route('B'),route('A')),
  index.replace('January 20','February 3'),index.slice(0,-20),'<html>Log in</html>']){
  const f=await project(detail,result,later,bad)
  assert.equal(f.calls.length,1)
  assert.ok(f.result.failure&&!f.block)
 }
 for(const bad of [detail.replace('January 20','January 22'),detail.replace(route('A'),route('B')),detail.replace('012027','012227'),
  detail.replaceAll('Z002','Z001'),detail.replace('Z002_Spec','Z004_Spec'),detail.replace('Resurfacing','Cancelled'),
  detail.replace('Resurfacing','user@example.org'),detail.replace('* 2','* 3'),detail.replace('Projects Available','Results'),
  detail.slice(0,-30),new Response(null,{status:302,headers:{location:'https://example.org'}}),
  new Response(null,{status:429,headers:{'retry-after':'3600'}})]){
  const f=await project(bad,result,later)
  assert.equal(f.calls.length,2)
  assert.ok(f.result.failure&&!f.block)
  assert.equal(f.result.checked,at)
  assert.deepEqual(await jobs(f.source,later),[])
 }
 const failed=await project('unavailable',result,later)
 const recovered=await project(detail,failed.result,'2027-01-03T05:47:00.000Z')
 assert.equal(recovered.result.read,2)
 assert.equal((await jobs(recovered.source,'2027-01-03T05:47:00.000Z')).length,1)
})
