import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {transitCheck} from '../scripts/cta-clock.mjs'
const b=slots.find(x=>x.key==='bftransitchicago')
const code='B123ABC',url='https://webapps1.chicago.gov/vcsearch/prtf/cta/solicitationdetails/'+code
const project={ProjectID:'123',ProjectStatusID:'2',ProjectSubStatusID:'1',ProjectVisibilityID:'1',
 ProjectName:code+' - Paper towels',ReferenceID:code,DateClose:'2027-01-05 20:00:00'}
const feed=(patch={},other={})=>JSON.stringify({success:1,message:'Success',payload:{projects:{123:{...project,...patch},...other}}})
const field=(k,v)=>'<div><label class="control-label control-label-bold">'+k+'</label></div>'+
 '<div class="col-xs-6 col-sm-8 col-md-9 col-lg-9">'+(k==='Documents'?v:'<label class="control-label">'+v+'</label>')+'</div>'
const page='<title>Solicitation Details</title>'+field('Agency','CTA')+field('Procurement Type','IFB')+
 field('Contract Name',project.ProjectName)+field('Status','OPEN')+field('Response Due Date','2027-01-05 14:00:00.0')+
 field('Documents',`<a class="detail-link" href='http://transitchicago.bonfirehub.com/opportunities/123' target="_blank">SOLICITATION DETAILS</a>`)+
 field('Questions Due Date','2026-12-28 16:30:00.0')
test('independent CTA issuer page corroborates one wall time only, never releases a clock',()=>{
 const run=(f=feed(),p=page,u=url)=>transitCheck(Buffer.from(f),Buffer.from(p),u)
 const r=run()
 assert.equal(r.status,'consistent with UTC assumption')
 assert.equal(r.issuerWall,'2027-01-05 14:00:00')
 assert.equal(r.release,false)
 assert.equal(r.utc,null)
 assert.doesNotMatch(JSON.stringify(r),/Paper|B123ABC|http/)
 assert.equal(run(feed({DateClose:'2027-01-05 20:01:00'})).status,'conflicting close')
 const check=(raw,wall)=>run(feed({DateClose:raw}),page.replace('2027-01-05 14:00:00',wall))
 assert.equal(check('2027-07-05 19:00:00','2027-07-05 14:00:00').status,r.status)
 for(const x of [check('2027-11-07 06:30:00','2027-11-07 01:30:00'),check('2027-03-14 08:30:00','2027-03-14 02:30:00'),
  run(feed({}, {124:{...project,ProjectID:'124'}})),run(feed({ProjectName:'Other'})),run(feed(),page,url+'X'),
  ...['CTA','OPEN','Response Due Date','/123','Paper towels'].map(v=>run(feed(),page.replace(v,'x'))),
  run(feed(),page+field('Response Due Date','2027-01-05 14:00:00.0'))])
  assert.deepEqual(x,{reviewRequired:true,release:false,utc:null,status:'verify issuer'})
})
test('contradictory CTA status, identity and impossible Bonfire dates retain previous data',async()=>{
 const run=(prev,body,at)=>refresh(b,prev,at,async()=>new Response(body))
 const prior=await run(null,feed(),'2026-12-21T03:47:00Z')
 assert.equal(prior.items.length,1)
 for(const patch of [{ProjectStatusID:'3'},{ProjectSubStatusID:'0'},{ProjectVisibilityID:'2'},{ProjectID:'124'},
  {DateClose:'2027-02-29 20:00:00'},{DateClose:'2027-02-28 24:00:00'}]){
  const next=await run(prior,feed(patch),'2026-12-21T11:47:00Z')
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,prior.checked)
  assert.deepEqual(next.items,prior.items)
 }
 const metra=slots.find(x=>x.key==='bfmetra')
 for(const DateClose of ['2027-04-31 20:00:00','2027-02-01 24:00:00','2027-01-01 01:00:00Z'])
  assert.throws(()=>parseBoard(metra,feed({DateClose})),/layout/)
})

test('a matching wall time cannot corroborate a re-opened or rescheduled CTA notice',()=>{
 for(const prefix of ['Rescheduled','Re-scheduled','Re-opened','Re opened','Reopened','Rescinded']){
  const title=project.ProjectName+' '+prefix
  const result=transitCheck(Buffer.from(feed({ProjectName:title})),Buffer.from(page.replace(project.ProjectName,title)),url)
  assert.deepEqual(result,{reviewRequired:true,release:false,utc:null,status:'verify issuer'})
 }
})
