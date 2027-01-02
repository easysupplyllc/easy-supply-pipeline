import {classify} from '../src/markets.js'
import {supplyLead} from '../public/directory.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,dueAt,refresh,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'

const b=slots.find(x=>x.key==='hcpsmd'),town=slots.find(x=>x.key==='usbrentwoodmd')
const at='2027-01-01T15:47:58.000Z',later='2027-01-02T07:47:58.000Z'
const page=(...rows)=>'<html><title> Harford County Public Schools </title><a name="bids"></a>'+
 '<div class="textcolorwhitebold"> Invitation to Bid </div><br /></div><div class="card-body">'+
 '<table width="100%" border="1" cellpadding="1"><th><strong>Bid Number</strong></th><th><strong>Due Date & Time</strong></th>'+
 '<th>Bid Documents </th><th>Name of Bid </th><th>Contact Person </th><th>Additional Information </th>'+
 rows.map((r,i)=>r.replaceAll('ctlXX','ctl0'+(i+1))).join('')+'</table><center><table width="50%" border="1" cell padding="1">'+
 '<tr><td>Prior Award: Uniforms</td></tr></table></center></div></html>'
function row(id,file,title){
 const prefix='ctl00_ContentPlaceHolder1_rpInvite_ctlXX_'
 const field=(key,text)=>'<span id="'+prefix+key+'">'+text+'</span>'
 const cell='<td class="itemalign">'
 return '<tr>'+cell+field('lblName',id)+'</td>'+cell+field('lblDate2','1/19/2027')+'<br />'+
  field('lblTime','2:30 P.M. Local Time')+'</td><td><a id="'+prefix+'HLNumber" href="/webfiles/WebFilesHandler.ashx?id='+file+
  '" target="_blank">'+title+'</a><br /><br /><br /><table></table><br /></td><td>'+field('NameLabel',title)+
  '</td>'+cell+'contact@example.org</td>'+cell+field('lblAdditionalInfo','Questions due 1/4/2027 by 9 AM test@example.org')+'</td></tr>'
}
const a=row('27-ABC-001','11111','Promotional Pens'),other=row('27-ABC-002 ','22222','Tree service')
const html=page(a,other)
async function read(text,prev,t=at){
 let block,calls=0
 const r=await refresh(b,prev,t,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.method||'GET','GET')
  assert.equal(opts.redirect,'manual')
  assert.deepEqual(opts.headers,{})
  return new Response(text,{headers:{etag:'"one"'}})
 },rows=>block={...register(rows,null,t),key:b.key,name:b.name,state:b.state,initial:false,stale:false})
 assert.equal(calls,1)
 assert.doesNotMatch(JSON.stringify([r,block]),/example.org|11111|22222|Prior Award|9 AM/)
 return {r,block}
}
async function jobs(r,receipts={}){
 const src=combine([{...b,...r}],Date.parse(r.checked))
 return (await plan(src,{records:[]},[],[],r.checked,receipts)).jobs.filter(j=>j.feed===b.key)
}
test('school invitations share a slot and never count as Maryland or county purchasing',async()=>{
 assert.equal(verifyRotation(slots).daily,2688)
 assert.equal(town.shard,b.shard)
 for(let tick=0;tick<64;tick++){
  assert.equal(dueAt(b,tick),tick%16===7)
  assert.equal(dueAt(town,tick),tick%16===15)
 }
 assert.equal(boardSeed.hcpsmd.rows.length,2)
 const {r}=await read(html)
 const j=jurisdictionReport(combine([{...b,...r}],Date.parse(at)),'MD')
 assert.equal(j.totals.currentStatePortals+j.totals.currentDirect,0)
 for(const patch of [{name:'Other'},{url:'https://example.org/'},{site:b.url},{fips:'24025'},{state:'VA'},{limited:false}])
  assert.throws(()=>parseBoard({...b,...patch},html))
})
test('Harford public rows have a single screen per relevant revision, independent of contact and ordering',async()=>{
 const {r,block}=await read(html)
 assert.equal(r.read,2)
 assert.deepEqual(block.rows.map(x=>[x[0],x[3],x[4],x[5],x[8]]),[
  ['27-ABC-001','2027-01-19',b.url,1,'2:30 PM local time'],['27-ABC-002','2027-01-19',b.url,0,'2:30 PM local time']])
 const cards=prepare({blocks:[block],tracker:[],decisions:[]},new Date(at))
 assert.equal(cards.length,2)
 assert.equal(cards.filter(c=>c.status==='Import match').length,1)
 const q=await jobs(r)
 assert.deepEqual(q.map(j=>[j.id,j.type]),[['27-ABC-001','screen']])
 assert.match(q[0].note,/Invitation to Bid/)
 const receipts={[q[0].key]:'2027-01-09T00:00:00.000Z'}
 for(const same of [page(other,a),html.replace('contact@','other@'),html.replace('22222','33333')])
  assert.deepEqual(await jobs((await read(same,r,later)).r,receipts),[])
 for(const edit of [html.replace('11111','33333'),html.replace('1/4/','1/6/'),html.replace('2:30','3:30'),
  html.replace('<table></table>','<table><tr><td>Addendum 1</td></tr></table>')])
  assert.deepEqual((await jobs((await read(edit,r,later)).r,receipts)).map(j=>j.id),['27-ABC-001'])
})
test('ambiguous controls, changed status or failed grids retain the prior school sample',async()=>{
 const {r}=await read(html)
 for(const bad of [page(),page(a,a),page(a,other.replace('22222','11111')),html.replace('ctl02_lblTime','ctl01_lblTime'),
  html.replace('Name of Bid','Pre-Bid'),html.replace('1/19/2027','2/29/2027'),html.replace('2:30','13:30'),
  html.replace('Questions due','Cancelled'),html.replace('Questions due','<span id="ctl00_ContentPlaceHolder1_rpInvite_ctl01_lblTime">8 AM</span>'),
  html.replace('1/19/2027','1/19/2097'),html.replace('Tree','River'),html.replaceAll('Tree','test@example.org'),
  html.replace('Invitation to Bid','Awards'),html.replace('<html>','<html><base href="/">'),html.slice(0,-8),
  html.replaceAll('1/19/2027','12/19/2026'),html.replace('/webfiles/','https://example.org/webfiles/')]){
  const failed=await read(bad,r,later)
  assert.equal(failed.r.failure,'layout')
  assert.equal(failed.block,undefined)
  assert.equal(failed.r.checked,at)
  assert.deepEqual(failed.r.items,r.items)
 }
 assert.equal(parseBoard(b,html.replace('1/19/2027','12/19/2026')).read,1)
})

test('only explicitly decorated pens reach both the public title filter and import screening',()=>{
 for(const label of ['Printed Pens','Screen printed retractable pens','Purchase of printed gel pens','Promotional Pens','Imprinted Ballpoint Pen','Custom-printed pens','Purchase of branded gel pens','Logo stylus pens']){
  assert.deepEqual(classify(label),['Promotional goods'])
  assert.equal(supplyLead({label,status:'Other trade'}),true)
 }
 for(const label of ['Printed pens and holders','Printed pen refills','Printed pen cases','3D printed pens','Printed insulin pens','Pen','Pig pens','Pens and refills','Promotional Pen Printing','Custom insulin pens','Branded pen holders',
  'Promotional exam for corrections','Repair imprinted pens','Cancelled: Promotional Pens','Promotional Pens - Award Notice']){
  assert.deepEqual(classify(label),[])
  assert.equal(supplyLead({label,status:'Other trade'}),false)
 }
})
