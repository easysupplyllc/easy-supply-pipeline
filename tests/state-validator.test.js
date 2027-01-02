import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardObject,combine} from '../src/network.js'
import {plan} from '../src/work.js'
const grid='<title>StateOfMontana Public Bid Opportunities</title><tr><span>Open</span><a class="btn-link-header">Printed Tote Bags</a>'+
 '<div id="SourcingPublicSite_LABEL_NUMBER"><div class="phx data-row-content">TEST-1</div>'+
 '<div id="SourcingPublicSite_LABEL_CLOSE"><div class="phx data-row-content">1/15/2027, 2:00 PM MST</div></tr>'
const calendar='<table id="DataGrid1"><tr><td>Solicitation Close Date/ Amendment Date</td></tr>'+
 '<tr class="grid_item"><td><div>01/15/27<br /><span id="DataGrid1__ctl3_lblAmendmentDate">12/20/26</span>'+
 '<span id="DataGrid1__ctl3_lblSelective"></span></div></td>'+
 '<td><a id="DataGrid1__ctl3_DetailsHyperlink" href="Search_BidDetails.aspx?ID=10101">Blankets</a>'+
 '<br />Ref#:WSS #1234567<br />Description<div id="DataGrid1__ctl3_SolicitationsUpdatePanel">'+
 '<table><tr><td><span id="DataGrid1__ctl3_InclusionPlanCaptionLabel">Includes an Inclusion Plan: </span>'+
 '<span id="DataGrid1__ctl3_InclusionPlanLabel">N</span></td></tr></table></div></td></tr></table>Washington State Department of Enterprise Services'
function fixture(t,key,body){
 const b=slots.find(x=>x.key===key),k='board:'+key,d='dir:'+key
 let db=new Map([[k,{read:0,items:[]}],[d,{rows:[]}]]),stamp,reply,interrupt=false
 const calls=[]
 const store={
  get:id=>structuredClone(Array.isArray(id)?new Map(id.map(x=>[x,x.startsWith('board:')&&x!==k?{attempted:stamp}:db.get(x)])):db.get(id)),
  put:batch=>{
   assert.deepEqual(Object.keys(batch).sort(),[k,d])
   assert.equal(batch[k].checked,batch[d].checked)
   if(interrupt)throw Error('interrupted')
   db=new Map(Object.entries(structuredClone(batch)))
  }
 }
 t.mock.method(Date,'now',()=>Date.parse(stamp))
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  assert.equal(url,b.url)
  calls.push(headers['If-None-Match'])
  return reply()
 })
 return {
  get db(){return structuredClone(db)},
  restore:snapshot=>{db=structuredClone(snapshot)},
  get header(){return calls.at(-1)},
  async run(n,mode='auto'){
   stamp=new Date(Date.parse(key==='bfutah'?'2027-01-02T01:47:54Z':key==='vt'?'2027-01-02T07:47:54Z':key==='neb'||key==='in'||key==='pa'?'2027-01-02T06:47:54Z':key==='az'?'2027-01-02T00:47:54Z':key==='wa'?'2027-01-01T15:47:54Z':'2027-01-01T13:47:54Z')+n*28800000).toISOString()
   interrupt=mode==='interrupt'
   reply=()=>mode==='error'?new Response(null,{status:503}):
    calls.at(-1)||mode==='unexpected'?new Response(null,{status:304}):new Response(body,{headers:{etag:'"issuer"'}})
   const size=calls.length
   const req=boardObject(new Request('https://boards.internal/'+b.shard,{method:'POST'}),store)
   if(interrupt)await assert.rejects(req,/Board batch incomplete/)
   else assert.equal((await req).status,204)
   assert.equal(calls.length,size+1)
   const board=db.get(k),archive=db.get(d)
   return {board,archive,source:combine([{...b,...board}],Date.parse(stamp),true)[0]}
  }
 }
}
test('a substituted Montana register cannot inherit a 304 even at equal timestamp and count',async t=>{
 const f=fixture(t,'jgStateOfMontana',grid)
 const initial=await f.run(0)
 assert.equal(initial.board.items.length,1)
 const good=f.db
 for(const mutate of [
  (b,d)=>d.rows[0][1]='Other supply',
  (b,d)=>d.rows[0][5]=0,
  (b,d)=>d.rows[0][3]='2027-01-18',
  (b,d)=>d.omitted++,
  (b,d)=>d.historyGap=true,
  b=>b.eventGrid.repeatedEvents++,
  b=>delete b.eventGrid,
  b=>b.items[0].label='Different title',
  b=>b.items[0].groups=[],
  b=>b.changes=[],
  b=>b.read++,
  b=>delete b.portalPairSha256
 ]){
  const copy=structuredClone(good)
  mutate(copy.get('board:jgStateOfMontana'),copy.get('dir:jgStateOfMontana'))
  f.restore(copy)
  const repaired=await f.run(1)
  assert.equal(f.header,undefined)
  assert.equal(repaired.board.failure,undefined)
  assert.equal(repaired.archive.rows[0][1],'Printed Tote Bags')
  assert.equal(repaired.archive.rows[0][5],1)
  assert.equal(repaired.board.items[0].label,'Printed Tote Bags')
 }
})
test('intact pairs renew on 304, preserve one screening receipt and survive a failed atomic write',async t=>{
 const f=fixture(t,'jgStateOfMontana',grid)
 const a=await f.run(0)
 const review=(s,r={})=>plan([s],{records:[]},[],[],s.checked,r)
 const {jobs}=await review(a.source)
 assert.equal(jobs.length,1)
 const snapshot=f.db
 await f.run(1,'interrupt')
 assert.deepEqual(f.db,snapshot)
 const b=await f.run(1)
 assert.equal(f.header,'"issuer"')
 assert.equal(b.board.unchanged,true)
 assert.notEqual(b.board.portalPairSha256,a.board.portalPairSha256)
 assert.deepEqual(b.archive.rows,a.archive.rows)
 assert.equal(b.source.portalCapture.validatorBound,true)
 assert.equal(b.source.portalCapture.uniqueEvents,1)
 assert.equal(b.source.portalCapture.repeatedEvents,0)
 assert.doesNotMatch(JSON.stringify(b.source),/portalPairSha256|"issuer"/)
 const c=await f.run(2)
 assert.equal(c.board.unchanged,true)
 assert.equal((await review(c.source,{[jobs[0].key]:'2027-01-11T00:00:00.000Z'})).jobs.length,0)
 const d=await f.run(3)
 assert.equal(f.header,undefined)
 assert.equal(d.source.portalCapture.retrieval,'downloaded')
})
test('WEBS evidence and Pacific date participate in validator eligibility, unsolicited 304 retains the old check',async t=>{
 const f=fixture(t,'wa',calendar)
 const a=await f.run(0)
 const copy=f.db
 const good=await f.run(1)
 assert.equal(good.board.unchanged,true)
 const evening=await f.run(2)
 assert.equal(evening.board.unchanged,true)
 const tomorrow=await f.run(3)
 assert.equal(f.header,undefined)
 assert.equal(tomorrow.board.failure,undefined)
 copy.get('dir:wa').webs[0][3][0]='Changed'
 f.restore(copy)
 const broken=await f.run(1,'unexpected')
 assert.equal(f.header,undefined)
 assert.ok(broken.board.failure&&broken.archive.failed)
 assert.equal(broken.board.checked,a.board.checked)
 assert.equal(broken.source.portalCapture.validatorBound,false)
 assert.equal(broken.source.portalCapture.retrieval,'retained')
 f.restore(copy)
 const repaired=await f.run(1)
 assert.equal(f.header,undefined)
 assert.deepEqual(repaired.archive.webs,a.archive.webs)
})
test('legacy and held captures need fresh bytes before advertising a stored validator',async t=>{
 const f=fixture(t,'jgStateOfMontana',grid)
 const a=await f.run(0)
 const old=f.db
 delete old.get('board:jgStateOfMontana').portalPairSha256
 old.get('board:jgStateOfMontana').unchanged=true
 f.restore(old)
 const failed=await f.run(1,'error')
 assert.equal(f.header,undefined)
 assert.equal(failed.archive.checked,a.archive.checked)
 assert.equal(failed.archive.failed,true)
 assert.equal(failed.source.portalCapture.retrieval,'retained')
 const next=await f.run(2)
 assert.equal(f.header,undefined)
 assert.equal(next.source.portalCapture.retrieval,'downloaded')
 assert.equal(next.source.portalCapture.validatorBound,true)
 assert.deepEqual(next.archive.rows,a.archive.rows)
})
test('Arizona event proof and detail route belong to the same full read before a conditional renewal',async t=>{
 const cells=['<a href="/page.aspx/en/bpm/process_manage_extranet/34">View</a>','BPM000111','Printed Tote Bags',
  '12/30/2026','','','','Open for Bidding','','','','01/20/2027 2:00 PM']
 const f=fixture(t,'az','<tr>'+cells.map(x=>'<td>'+x+'</td>').join('')+'</tr>')
 const initial=await f.run(0),good=f.db
 assert.equal(initial.board.eventGrid.uniqueEvents,1)
 const next=await f.run(1)
 assert.equal(next.source.portalCapture.retrieval,'revalidated')
 assert.deepEqual(next.archive.rows,initial.archive.rows)
 for(const mutate of [(b,d)=>d.rows[0][4]+='0',b=>b.eventGrid.uniqueEvents++,b=>b.filterVersion=1,b=>delete b.filterVersion]){
  const copy=structuredClone(good)
  mutate(copy.get('board:az'),copy.get('dir:az'))
  f.restore(copy)
  const fresh=await f.run(1)
  assert.equal(f.header,undefined)
  assert.equal(fresh.source.portalCapture.retrieval,'downloaded')
  assert.deepEqual(fresh.archive.rows.filter(r=>!r[6]),initial.archive.rows)
 }
})
test('IDOA validator binds screen description evidence, event count and register to the same read',async t=>{
 const f=fixture(t,'in','<table id="events-table"><thead><tr><th>Event Name</th><th>Agency</th><th>Event ID</th>'+
  '<th>Event Description</th><th>Response Due By</th><th>Contact</th></tr></thead>'+
  '<tr><td>Trash bags</td><td>Admin</td><td>000123000123456</td><td>100 per case</td>'+
  '<td>1/29/2027 2:00:00 PM EST</td><td></td></tr></table>')
 const a=await f.run(0),snapshot=f.db
 assert.match(a.board.items[0].idoaDigest,/^[a-f0-9]{64}$/)
 const b=await f.run(1)
 assert.equal(b.source.portalCapture.retrieval,'revalidated')
 assert.equal(b.source.portalCapture.uniqueEvents,1)
 assert.deepEqual(b.board.items,a.board.items)
 for(const mutate of [(b,d)=>d.rows[0][2]='Other',b=>delete b.items[0].idoaDigest,
  b=>b.eventGrid.repeatedEvents++,b=>b.filterVersion=3]){
  const copy=structuredClone(snapshot)
  mutate(copy.get('board:in'),copy.get('dir:in'))
  f.restore(copy)
  const repaired=await f.run(1)
  assert.equal(f.header,undefined)
  assert.equal(repaired.source.portalCapture.retrieval,'downloaded')
  assert.deepEqual(repaired.archive.rows.filter(r=>!r[6]),a.archive.rows)
 }
})
test('Utah renews only a complete register and count on the same tenant',async t=>{
 const payload={projects:{123:{ProjectID:'123',ProjectName:'Printed Tote Bags',ReferenceID:'UT-123',
  ProjectVisibilityID:1,DateClose:'2027-01-14 22:00:00'}}}
 const f=fixture(t,'bfutah',JSON.stringify({success:1,payload}))
 const first=await f.run(0),good=f.db
 assert.equal(first.source.portalCapture.uniqueEvents,1)
 const next=await f.run(1)
 assert.equal(f.header,'"issuer"')
 assert.equal(next.source.portalCapture.retrieval,'revalidated')
 for(const mutate of [(b,d)=>d.rows[0][4]+='4',b=>b.eventGrid.uniqueEvents++,b=>delete b.filterVersion,
  b=>b.items[0].label='Other',b=>delete b.portalPairSha256]){
  const copy=structuredClone(good)
  mutate(copy.get('board:bfutah'),copy.get('dir:bfutah'))
  f.restore(copy)
  const fixed=await f.run(1)
  assert.equal(f.header,undefined)
  assert.equal(fixed.source.portalCapture.retrieval,'downloaded')
  assert.equal(fixed.archive.rows[0][4],first.archive.rows[0][4])
 }
})
test('PA counts closed rows without advertising them and binds all repeated SIDs to the register',async t=>{
 const row='<tr>'+['<a href="Solicitations.aspx?SID=PA123">PA123</a>','IFB','Printed Tote Bags','','Agency','',
  '','12/02/2026','1/12/2027 1:00 PM','','Open'].map(x=>'<td>'+x+'</td>').join('')+'</tr>'
 const f=fixture(t,'pa',row+row+row.replaceAll('PA123','PA124').replace('Open','Closed'))
 const {source,archive}=await f.run(0),good=f.db
 assert.equal(archive.rows.filter(r=>!r[6]).length,1)
 assert.deepEqual(source.portalCapture,{validatorBound:true,retrieval:'downloaded',uniqueEvents:2,repeatedEvents:1})
 const next=await f.run(1)
 assert.equal(next.source.portalCapture.retrieval,'revalidated')
 assert.equal(next.source.portalCapture.repeatedEvents,1)
 for(const mutate of [(b,d)=>d.rows[0][4]+='4',b=>b.eventGrid.uniqueEvents++,b=>b.filterVersion=2,b=>b.filterVersion=1,
  b=>delete b.eventGrid,b=>b.items[0].close='Due 3:00 PM']){
  const copy=structuredClone(good)
  mutate(copy.get('board:pa'),copy.get('dir:pa'))
  f.restore(copy)
  assert.equal((await f.run(1)).source.portalCapture.retrieval,'downloaded')
  assert.equal(f.header,undefined)
 }
})
for(const key of ['neb','vt'])test(key+' full evidence after migration, bound repeat count and one screenable row per event',async t=>{
 const vt=key==='vt'
 const tr=(cells,tag)=>'<tr>'+cells.map(v=>'<'+tag+'>'+v+'</'+tag+'>').join('')+'</tr>'
 const row=vt?'<table><span id="lblRowBreakTitle">12/14/2026</span>'+
  '<a href="javascript:openPrintView(\'BidPreview.aspx?BidID=123\', \'Window123\');">Printed Tote Bags</a>'+
  '<span id="lblOrganization">Test Agency</span><span id="lblCloseDate">1/12/2027 4:30:00 PM</span></table>':
  tr(['12/01/26','<a href="/materiel/purchasing/example.html">Printed Tote Bags</a>','','01/12/27','Invitation to Bid','','TEST','Sample Agency','12/02/26'],'td')
 const page=vt?'<span id="lblTitle">Search Results - All Open Bids</span>'+
  '<select id="ddlSortBy"><option selected="selected" value="BidAddDate">Bid Add Date</option></select>'+
  '<div><table id="gvResults">'+row+row+'</table></div>':
  '<h3>Current Bid Opportunities</h3><table>'+tr(['Posted','Description','Category - NIGP Code','Opening','Type','PCO/Buyer','Solicitation Number','Agency','Updated'],'th')+
  row+row+'</table><h3>In Process of Being Awarded (No Longer Available For Bidding)</h3>'
 const f=fixture(t,key,page),{source,archive}=await f.run(0),good=f.db
 assert.equal(archive.rows.length,1)
 assert.equal(source.matches??source.items.length,1)
 assert.deepEqual(source.portalCapture,{validatorBound:true,retrieval:'downloaded',uniqueEvents:1,repeatedEvents:1})
 assert.equal((await f.run(1)).source.portalCapture.retrieval,'revalidated')
 for(const mutate of [(b,d)=>d.rows[0][4]+='4',b=>b.eventGrid.repeatedEvents++,b=>b.filterVersion=2,b=>b.filterVersion=1,b=>delete b.eventGrid]){
  const copy=structuredClone(good)
  mutate(copy.get('board:'+key),copy.get('dir:'+key))
  f.restore(copy)
  assert.equal((await f.run(1)).source.portalCapture.retrieval,'downloaded')
  assert.equal(f.header,undefined)
 }
 // A failed refresh preserves the register, but cannot start new work.
 f.restore(good)
 const jobs=async s=>(await plan([s],{records:[]},[],[],s.health.lastAttempt,{})).jobs
 const first=await jobs(source)
 assert.equal(first.length,1)
 const held=await f.run(1,'error')
 assert.equal(held.source.portalCapture.retrieval,'retained')
 assert.deepEqual(held.archive.rows,archive.rows)
 assert.deepEqual(await jobs(held.source),[])
 const restored=await f.run(2)
 assert.deepEqual((await jobs(restored.source)).map(x=>x.key),first.map(x=>x.key))
 for(const health of [{manualHold:true},{stale:true},{lastSuccess:held.board.attempted}])
  assert.deepEqual(await jobs({...source,health:{...source.health,...health}}),[])
})
