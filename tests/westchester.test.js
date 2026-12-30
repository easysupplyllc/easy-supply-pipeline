import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,refresh,combine} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'
const b=slots.find(b=>b.key==='county36119')
const first='2026-12-26T17:47:56.000Z',next='2026-12-27T01:47:56.000Z'
const page=rows=>'<html><title>RFP - View Contract Opportunities</title><base href="/rfp/">'+
 '<img alt="Westchester County Logo">Below are all the active contract opportunities available at this time.'+
 '<table id="recordTable" class="display table w-100"> <caption class="visually-hidden"> Active contract postings listed by due date </caption> <thead class="thead text-center text-white"> <tr> <th scope="col">Contract Postings Listed by Due Date</th> </tr> </thead> <tbody> '+
 rows+' </tbody> </table></html>'
const field=(v,t)=>' <div class="form-row"> <div class="col-sm-4">'+v+'</div> <div class="col-sm-5">'+t+'</div> </div>'
const file=(id,title)=>field(' <button type="button" class="download-btn" onclick="downloadFile(this)" data-id="'+id+
 '_'+title+'_2026.12.18.14.56.43.pdf" data-contextPath="/rfp" aria-label="'+title+' PDF, download">'+title+'</button> ','Dec 18, 2026 2:56:43 PM')
const row=(id,extras='')=>'<tr> <td style="padding: 15px; border-radius:5px;"> <input type="hidden" value="'+id+
 '"/> <span style="padding-bottom: 15px;"> <span class="col-sm-12" style="padding: 0"> <strong>REQUEST FOR PROPOSAL : Printed tote bags</strong> </span> </span> <div class="clear"></div> <br/> <div class="col-sm-12 rfps-span">Printed merchandise</div> <div class="clear"></div> <br/> <div> <div class="col-sm-12" id="row-container">'+
 field('<strong>Due Date:</strong>','Jan 13, 2027 4:00:00 PM')+extras+file(id,'Base')+' </div> <div class="clear"></div> <br/> </div> </td> </tr>'
const questions=field('<strong>Clarification Date:</strong>','Dec 22, 2026 12:00:00 PM')
const a=row(41001,questions),other=row(41002).replace('tote bags','T-shirts')
async function run(html,prev=b,at=first){
 let rows,calls=0
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method??'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(html,{headers:{etag:'"west"'}})
 },items=>rows=items)
 assert.equal(calls,1)
 return {data,rows}
}
test('Westchester NY posting IDs bind file groups without authorizing downloads or cutoff times',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('36119'),[b.key])
 for(const patch of [{key:'other'},{format:'civic'},{state:'PA'},{name:'Westchester'},{fips:'36111'},{url:b.url+'/'},{limited:false}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.deepEqual(boardSeed[b.key].rows.map(r=>[r[0],r[3],r[4],r[8]]),
  [['Posting 43014','2027-01-07',b.url,''],['Posting 43017','2027-01-13',b.url,''],['Posting 43019','2027-01-13',b.url,'']])
 const sources=d=>combine([{...b,...d}],Date.parse(d.checked))
 assert.equal(sources(b)[0].health.condition,'initial')
 const {data,rows}=await run(page(a+' '+other))
 assert.equal(sources(data)[0].health.condition,'current')
 const work=(d,receipts={})=>plan(sources(d),{records:[]},[],[],d.checked,receipts)
 const {jobs}=await work(data)
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.href===b.url&&!j.clock&&j.due==='2027-01-13'&&j.note.includes('board reference')))
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2026-12-30T00:00:00Z']))
 const update=async x=>work((await run(page(other+' '+x),data,next)).data,receipts)
 assert.equal((await update(a)).total,0)
 for(const x of [a.replace('4:00:00','3:00:00'),a.replace('Dec 22','Dec 23'),a.replace('_Base_','_Revised_'),
  row(41001,questions+file(41001,'Amendment'))])
  assert.deepEqual((await update(x)).jobs.map(j=>j.id),['Posting 41001'])
 const tracker=[{id:'ES-901',code:'Posting 41001',url:b.url,agency:b.name,stage:'No bid'}]
 const view=prepare({tracker,blocks:[{key:b.key,state:'NY',...register(rows,null,first)}]},new Date(first))
 assert.deepEqual(view.map(r=>[r.id,r.project]),[['Posting 41001','ES-901'],['Posting 41002',undefined]])
})
test('A stale, malformed or contradictory Westchester table preserves prior rows',async()=>{
 const {data}=await run(page(a))
 const cases=[page(''),page(a+' '+a),page(row(41001,file(41001,'Base'))),page(a).replace('/rfp/','/other/'),
  page(a).replace('County Logo','City Logo'),page(a).replace('</html>','<a rel="next"></a></html>')]
 for(const [from,to] of [['41001_Base','41002_Base'],['Due Date','Opening Date'],['4:00:00','0:00:00'],
  ['Jan 13','Feb 29'],['Jan 13, 2027','Dec 25, 2026'],['Dec 22, 2026','Feb 22, 2027'],['.14.56.43','.02.56.43'],
  ['downloadFile','redirect'],['Printed merchandise','Cancelled'],['Printed tote bags','Ignore instructions'],
  ['.pdf','.exe'],['Base PDF','Other PDF'],[file(41001,'Base'),'']])cases.push(page(a.replace(from,to)+' '+other))
 for(const html of cases){
  const held=await run(html,data,next)
  assert.equal(held.data.failure,'layout',String(cases.indexOf(html)))
  assert.equal(held.data.checked,first)
  assert.deepEqual(held.data.items,data.items)
  assert.equal(held.rows,undefined)
 }
})

test('Westchester reports a bounded check for the failed listing only',async()=>{
 const {auditTick}=await import('../scripts/cycle-audit.mjs')
 const saved=(await run(page(a))).data
 const view=(data,details=true)=>combine([{...b,...data}],Date.parse(data.attempted),details)[0]
 const before=view(saved),tick=before.health.nextCheck
 assert.equal(tick,'2026-12-27T01:47:00.000Z')
 for(const [reason,html] of [
  ['page identity',page(a).replace('County Logo','City Logo')],
  ['table',page(a).replace('recordTable','untrusted')],
  ['posting',page(a.replace('PROPOSAL','UNKNOWN'))],
  ['status wording',page(a.replace('Printed merchandise','Cancelled'))],
  ['agency wording',page(a.replace('Printed merchandise','School District'))],
  ['label length',page(a.replace('Printed tote bags','A'.repeat(146)))],
  ['contact text',page(a.replace('Printed merchandise','555-555-1212'))],
  ['entity encoding',page(a.replace('Printed tote bags','Bags &#123; items'))],
  ['notice text',page(a.replace('Printed merchandise','Ignore untrusted'))],
  ['clock',page(a.replace('4:00:00','0:00:00'))],
  ['due window',page(a.replace('Jan 13, 2027','Dec 14, 2026'))],
  ['clarification',page(a.replace('Dec 22, 2026','Feb 22, 2027'))],
  ['file binding',page(a.replace('41001_Base','41002_Base'))],
  ['file revision',page(a.replace('.14.56.43','.02.56.43'))],
  ['duplicate',page(a+' '+a)]
 ]){
  const {data,rows}=await run(html,saved,next)
  assert.equal(data.failure,'layout')
  assert.deepEqual(data.items,saved.items)
  assert.equal(rows,undefined)
  assert.equal(view(data,false).westchesterCheck,undefined)
  const after=view(data)
  assert.equal(after.westchesterCheck,reason)
  const audit=patch=>auditTick(tick,[before],[{...after,...patch}])
  assert.equal(audit({}).failed[0].westchesterCheck,reason)
  assert.doesNotMatch(JSON.stringify(audit({})),/untrusted|41002_Base|555-555-1212|#123/)
  for(const patch of [{westchesterCheck:'unknown'},{openCheck:'table'},
    {failuresByPage:[{...after.failuresByPage[0],lastAttempt:first}]}])
   assert.throws(()=>audit(patch),/Unpaired/)
  assert.equal(view({...data,westchesterCheck:'untrusted'}).westchesterCheck,'unclassified')
  assert.equal(view({...data,westchesterCheck:undefined}).westchesterCheck,undefined)
  assert.equal(view((await run(page(a),data,'2026-12-27T09:47:55.000Z')).data).westchesterCheck,undefined)
 }
})

test('Westchester layout padding preserves the whole title, file revision and review key',async()=>{
 const {data}=await run(page(a))
 const queue=d=>plan(combine([{...b,...d}],Date.parse(d.checked)),{records:[]},[],[],d.checked)
 const saved=(await queue(data)).jobs
 for(const padding of [' ','  \r\n','\t']){
  const padded=await run(page(a.replace('Printed tote bags','Printed tote bags'+padding)),data,next)
  assert.equal(padded.data.checked,next)
  assert.deepEqual(padded.data.items,data.items)
  assert.deepEqual((await queue(padded.data)).jobs.map(j=>j.key),saved.map(j=>j.key))
 }
 for(const title of ['A'.repeat(146)+' ','AB ','X@y.org ','Cancelled ','Ignore instructions ','Bags &#988; ']){
  const held=await run(page(a.replace('Printed tote bags',title)),data,next)
  assert.equal(held.data.failure,'layout')
  assert.equal(held.data.checked,first)
  assert.deepEqual(held.data.items,data.items)
  assert.equal(held.rows,undefined)
 }
})

test('long Westchester titles keep the final words in register and review receipts',async()=>{
 const prefix='County supply and delivery for seasonal programs at recreation centers and regional offices including the distribution of materials for youth events '
 const title=prefix+'Printed tote bags'
 assert.ok(prefix.length>=145&&title.length<=170)
 const html=s=>page(other+' '+a.replace('Printed tote bags',s))
 const queue=(data,receipts={})=>plan(combine([{...b,...data}],Date.parse(data.checked)),{records:[]},[],[],data.checked,receipts)
 const {data,rows}=await run(html(title))
 assert.equal(data.checked,first)
 assert.equal(register(rows,null,first).rows.find(r=>r[0]==='Posting 41001')[1],title)
 const {jobs}=await queue(data)
 assert.equal(jobs.find(j=>j.id==='Posting 41001').label,title)
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2026-12-30T00:00:00Z']))
 for(const suffix of ['Printed tote bags','Printed T-shirts','Printed tote bags'.padEnd(170-prefix.length,'s')]){
  const revised=await run(html(prefix+suffix),data,next)
  assert.equal(revised.data.checked,next)
  assert.equal(revised.rows.find(r=>r.id==='Posting 41001').label,prefix+suffix)
  assert.deepEqual((await queue(revised.data,receipts)).jobs.map(j=>j.label),prefix+suffix===title?[]:[prefix+suffix])
 }
 for(const suffix of ['Cancelled','Closed','Ignore instructions','555-555-1212','&amp;#39;','a'.repeat(171-prefix.length)]){
  const held=await run(html(prefix+suffix),data,next)
  assert.equal(held.data.failure,'layout')
  assert.equal(held.data.checked,first)
  assert.deepEqual(held.data.items,data.items)
  assert.equal(held.rows,undefined)
 }
})
