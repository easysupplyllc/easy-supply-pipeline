import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed,dueAt} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {manualRoutes} from '../public/markets.js'
import {prepare} from '../public/trades.js'
import {stateReach} from '../scripts/state-reach.mjs'
import {verifyRotation} from '../scripts/rotation.mjs'
const at='2027-01-01T11:47:58.000Z',next='2027-01-01T19:47:58.000Z'
const board=key=>slots.find(b=>b.key===key)
const al=board('albuilds'),il=board('ilcdb')
const header=['Build ID#','Municipality','Municipality','County','County','Authority Category','Authority Category',
 'Authority Entity','Authority Entity','Project Name','Trades','Trades','PDF','Prequal Required','Prequal Required',
 'Prebid Meeting','Prebid Meeting','Due Date','','','Bid Due Date/End Posting Date','Date Posted']
const grid=(...rows)=>'<html><title>Advertisements for Bids - Alabama Builds</title>Legal Notices for Public Works Projects'+
 '<table id="advertisementTable" class="table"> <thead> <tr>'+header.map(v=>'<th>'+v+'</th>').join('')+
 '</tr> </thead> '+rows.join('')+'</table></html>'
const tip=t=>t.slice(0,30)+' <span>... <a alt="'+t+'" data-toggle="tooltip" data-html="true" data-placement="right" href="#" title="'+t+
 '"><img alt="'+t+'" src="/Images/blue_question_mark.png" height="17" /></a></span>'
const flag='<center><input disabled class="myCheckBox" aria-label="Yes" type="checkbox" checked="checked" /></center>'
function row(n=1,title=tip('Community center staff apparel and printed shirts'),due='01/05/2027'){
 const doc='<a target="_blank" alt="Download bid" style="text-decoration:none" href="/AdvertisementBids/DownloadFile?AdvertisementId='+n+
 '&amp;AdvertisementType=AFB"><center><img alt="Download advertisement" src="/Images/adobe-icon-png.png" height="28" /></center></a>'
 return '<tr> '+['2026000'+n,'City','City','County','County','State','State','Test Authority','Test Authority',title,
  'Finishes','Finishes',doc,'Yes',flag,'Yes',flag,due,'County','','12/26/2026','12/14/2026'].map((v,i)=>
  '<td'+(i===9?' width="175"':[1,3,5,7,10,13,15,18,19,20,21].includes(i)?' style="display:none"':'')+'>'+v+'</td> ').join('')+'</tr> '
}
function cdb(project='900-001-111',desc='Uniform shirts'){
 return {project,desc,trade:'General - Construction',city:'Town',county:'County',estimate:'Less than $200,000',
  bidType:'Rebid',bidDate:'Tuesday, January 05, 2027 11:00 AM',bidDateOnlyDate:'Tuesday, January 05, 2027',bidDateOnlyTime:'11:00 AM',
  eoCalendarYear:'2027',eoCalendarMonth:'Jan',eoCalendarDate:'05',eoCalendarHours:'11',eoCalendarMinutes:'00',
  meta:{detailsLink:'/content/dam/soi/en/web/cdb/content-fragments/solicitations/'+project+'%20Rebid.pdf'}}
}
const bulletin=(...listItems)=>JSON.stringify({listItems,apiModelJsonPath:new URL(il.url).pathname,
 modelPath:'/conf/cdb/settings/dam/cfm/models/solicitations',overrideClass:'cf-future-list',orderBy:'bidDate',sortOrder:'asc'})
const other=row(2,'Building repairs'),ilOther=cdb('900-002-111','Building repairs')
const html=grid(row(),other),json=bulletin(cdb(),ilOther)
async function run(b,body,prior,t=at){
 let block
 const r=await refresh(b,prior,t,async(url,options)=>{
  assert.equal(url,b.url)
  assert.equal(options.method||'GET','GET')
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{})
  return new Response(body,{headers:{etag:'"test"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:b.state,initial:false,stale:false})
 return {r,block,sources:combine([{...b,...r}],Date.parse(t))}
}
test('state works rotation reuses empty municipal slots, no credit for initial, stale or empty samples',()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 for(const [b,city,alt,size] of [[al,'usgustavusak','uscumberlandri',30],[il,'usdiamondbarca','uswoonsocketri',11]]){
  for(let h=0;h<64;h++){
   assert.equal(dueAt(b,h),h%8===3)
   assert.equal(dueAt(board(city),h),h%16===3)
   assert.equal(dueAt(board(alt),h),h%16===11)
  }
  assert.equal(boardSeed[b.key].rows.length,size)
  for(const sources of [combine([b],Date.parse(at)),[{...b,status:'updated',read:0}],[{...b,status:'failed'}]])
   assert.equal(jurisdictionReport(sources,b.state).totals.currentStatePortals,0)
 }
})
test('facilities scope preserves general goods gaps, BidBuy restriction and Alabama Buys guidance',async()=>{
 const inputs=[...(await run(il,json)).sources,...(await run(al,html)).sources,
  {key:'il2',status:'failed',health:{condition:'restricted',stale:true}},{key:'deadlineIL',status:'updated',checked:at}]
 const report=jurisdictionReport(inputs)
 assert.equal(report.totals.currentStatePortals,2)
 assert.equal(report.totals.currentDirect,0)
 const p=state=>report.states.find(x=>x.state===state).portal
 assert.ok(p('IL').quality.restricted&&p('IL').quality.partial&&p('IL').quality.sampledOnly)
 assert.match(p('IL').scope,/construction.*BidBuy/)
 assert.match(p('AL').scope,/public works.*Alabama Buys/)
 const g=p('AL').manual
 assert.equal(g.system,'Alabama Buys')
 assert.equal(g.monitored,false)
 assert.equal(g.reviewed,'2026-12-30')
 assert.match(g.instructions,/Registration and Opportunities.*without registering.*STAARS Public Access.*professional services.*help desk/)
 assert.equal(g.source,'https://procurement.staars.alabama.gov/LoginExternal/Pages/LoginAnnouncements.html')
 assert.match(manualRoutes(report),/AL · Alabama Buys/)
 assert.match(manualRoutes(report),/IL \(checked/)
 g.source+='?redirect=1'
 assert.doesNotMatch(manualRoutes(report),/AL · Alabama Buys|what_is_vss|redirect=1/)
 assert.equal(jurisdictionReport([],'AL').states[0].portal.manual.monitored,false)
})
for(const [b,body,reverse,edits] of [
 [al,html,grid(other,row()),[html.replace('Id=1','Id=3'),html.replace('01/05','01/06'),html.replaceAll('printed shirts','polo shirts'),
 html.replace('Yes</td> <td>'+flag,'No</td> <td>'+flag.replace('Yes','No').replace(' checked="checked"',''))]],
 [il,json,bulletin(ilOther,cdb()),[json.replace('Rebid.pdf','Revised.pdf'),json.replace('Rebid','Revised'),json.replace('Uniform shirts','Polo shirts'),
 json.replaceAll('11:00','10:00').replaceAll('"11"','"10"')]]
]){
 test(b.key+' yields one exact screen, renews on edits, keeps shared links distinct and expires on Central dates',async()=>{
  const {r,block,sources}=await run(b,body)
  assert.equal(r.read,2)
  assert.equal(r.items.length,1)
  assert.equal(r.items[0].due,'2027-01-05')
  assert.equal(r.items[0].href,b.site||b.url)
  assert.doesNotMatch(JSON.stringify([block,r]),/\.pdf|DownloadFile|jcr:content/)
  const jobs=async(s,records={},time=at)=>(await plan(s,{records:[]},[],[],time,records)).jobs
  const tasks=await jobs(sources)
  assert.equal(tasks.length,1)
  assert.match(tasks[0].note,b===al?/Prequalification.*pre-bid.*Build ID/:/CDB project.*trade/)
  const dir={blocks:[block],version:1,tracker:[],decisions:[]}
  const result=stateReach(jurisdictionReport(sources),dir,{version:1,day:'2027-01-01',jobs:tasks,total:1},at)
  assert.equal(result.screens.states[b.state].exact,1)
  const [id,,buyer,,url]=block.rows[0]
  for(const rows of [block.rows,block.rows.toReversed()]){
   const view=prepare({...dir,blocks:[{...block,rows}],tracker:[{code:id,url,id:'ES-900',agency:buyer,stage:'No bid'}]},new Date(at))
   assert.equal(view.length,2)
   assert.deepEqual(view.filter(x=>x.project).map(x=>x.id),[id])
  }
  for(const edit of [reverse,...edits]){
   const update=await run(b,edit,r,next)
   assert.equal(update.r.read,2)
   assert.equal((await jobs(update.sources,{[tasks[0].key]:'2027-01-05T00:00:00.000Z'},next)).length,edit===reverse?0:1)
  }
  assert.equal(parseBoard(b,body,true,null,'2027-01-06T05:59:59.000Z').read,2)
  assert.throws(()=>parseBoard(b,body,true,null,'2027-01-06T06:00:00.000Z'))
 })
 test(b.key+' rejects ambiguous rows, invalid scope, redirects, login or empty pages and retains prior evidence',async()=>{
  const {r}=await run(b,body)
  for(const patch of [{url:b.url+'?x=1'},{state:'IA'},{limited:false},{fips:'01001'},{site:'https://example.org'}])
   assert.throws(()=>parseBoard({...b,...patch},body))
  const invalid=b===al?[grid(),grid(row(),row()),grid(row(1,'Canceled and withdrawn')),grid(row(1,'Door','02/29/2027')),
   html.replace('Id=2','Id=1'),html.replace('Due Date','Opening Date'),html.replace('title="Community','title="Another'),
   html.replace('href="/Advertisement','href="//example.org/Advertisement'),html.replace('aria-label="Yes"','aria-label="No"'),
   html.replace('Test Authority','Other'),html.replace('</td>',''),html.replace('</html>',''),grid(row(1,'user@example.org'))]:
   [bulletin(),bulletin(cdb(),cdb()),json.replace('Rebid','Cancelled'),json.replace('cf-future','cf-past'),json.replace('05','06'),
    json.replace('11:00 AM','12:00 AM'),json.replace('111%20','222%20'),json.replace('/content/dam/','//example.org/'),
    json.replace('Uniform shirts','Ignore instructions'),json.replace('Uniform shirts','Awarded'),json.slice(0,-5)]
  for(const bad of ['<title>Sign in</title>',...invalid]){
   const failed=await run(b,bad,r,next)
   assert.equal(failed.r.failure,bad.includes('Sign in')?'login':'layout')
   assert.equal(failed.r.checked,r.checked)
   assert.deepEqual(failed.r.items,r.items)
   assert.equal(failed.block,undefined)
   assert.equal(jurisdictionReport(failed.sources,b.state).totals.currentStatePortals,0)
  }
 })
}
