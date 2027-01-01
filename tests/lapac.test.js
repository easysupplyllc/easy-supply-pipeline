import assert from 'node:assert/strict'
import test from 'node:test'
import {slots,boardSeed,refresh} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const b=slots.find(x=>x.key==='lapac')
const at='2026-12-21T15:45:31.000Z'
const sort=(key,name)=>'<th><a href="/osp/lapac/dspBid.cfm?search=department&amp;term=1&amp;order=ascending&amp;sort='+key+'">'+name+'</a></th>'
const header=sort('bidno','Bid Number')+'<th>Description</th><th>Date Issued</th>'+sort('opendate','Bid Open Date/Time')+'<th>Help</th>'
const start='<title>LaPAC Solicitations</title>Louisiana Procurement and Contract Network (LaPAC)'+
 '<h3>*** State Procurement ***</h3><table class="bid"><tr>'+header+'</tr>'
const end='</table></body></html>'
const rows='<tr class="oddRow"><td rowspan="2">3000011111</td><td class="txt">Bedding Items <br />'+
 '<strong>Original:</strong><a href="/osp/lapac/agency/pdf/9000000.pdf">3000011111</a></td>'+
 '<td>12/01/2026</td><td rowspan="2">12/22/2026 <br />10:00:00 AM CT</td><td rowspan="2">Help</td></tr>'+
 '<tr class="oddRow"><td class="txt">Schedule Change<br /><strong>Addendum 1:</strong>'+
 '<a href="/osp/lapac/agency/pdf/9000001-00.docx">3000011111-1</a></td><td>12/10/2026</td></tr>'
const page=start+rows+end
test('State procurement openings have no response clock and do not follow document links',()=>{
 verifyRotation(slots)
 const seed=boardSeed.lapac
 assert.equal(seed.rows.length,32)
 assert.equal(seed.rows.length,b.read)
 assert.ok(seed.rows.every(r=>!r[3]&&r[4]===b.url&&r[1].startsWith('Opening ')))
 assert.ok(!seed.rows.some(r=>r[0]==='3000026956'))
 const item=parseBoard(b,page).items[0]
 assert.equal(item.due,null)
 assert.equal(item.href,b.url)
 assert.equal(item.rev,'Opening 2026-12-22 · Addenda 1')
 const cancelled=rows.replaceAll('3000011111','3000011112').replaceAll('900000','900001').replace('Schedule Change','Cancel &amp; Rebid')
 assert.equal(parseBoard(b,start+rows+cancelled+end).read,1)
})
test('Department changes, malformed addenda, stale lists and ambiguous removals retain the register',async()=>{
 const old=await refresh(b,null,at,async()=>new Response(page,{headers:{etag:'"old"'}}))
 assert.equal(old.read,1)
 for(const damaged of [page.replace('term=1','term=9'),page.replace('State Procurement','Other'),
  page.replace('3000011111-1','3000011111-2'),page.replace('Addendum 1','Addendum 2'),
  page.replace('rowspan="2"','rowspan="3"'),page.replace('Schedule Change','Cancelled'),
  page.replace('12/10/2026','11/30/2026'),page.replace('12/22/2026','12/32/2026'),
  page.replace('12/22/2026','12/20/2026'),page.replace('/osp/lapac/agency','https://example.org'),
  page.replace('</html>',''),start+rows+rows+end]){
  let requests=0
  const next=await refresh(b,old,at,async(url,opt)=>{
   requests++
   assert.equal(url,b.url)
   assert.equal(opt.headers['If-None-Match'],undefined)
   return new Response(damaged)
  })
  assert.equal(requests,1)
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,old.items)
 }
 assert.throws(()=>parseBoard({...b,url:b.url+'0'},page))
})

import {countyCode,countyFeeds} from '../src/jurisdictions.js'
const st=slots.find(x=>x.key==='county22103')
const east=slots.find(x=>x.key==='county22033'),jeff=slots.find(x=>x.key==='county22051')
test('LaPAC parish offices use separate rotations, jurisdiction keys and scoped, opening-only registers',()=>{
 assert.equal(countyCode(b),undefined)
 assert.equal(new Set([b,east,jeff,st].map(r=>r.slot%8)).size,4)
 for(const [source,n] of [[east,8],[jeff,16],[st,4]]){
  assert.equal(source.shard,b.shard)
  assert.deepEqual(countyFeeds.get(source.fips),[source.key])
  for(const patch of [{state:'MS'},{name:b.name},{url:b.url},{format:'civic'},{limited:false},{fips:'22001'}])
   assert.equal(countyCode({...source,...patch}),undefined)
  const list=boardSeed[source.key].rows
  assert.equal(list.length,n)
  assert.ok(list.every(row=>row[2]===source.name&&row[4]===source.url&&!row[3]&&row[1].startsWith('Opening ')))
 }
 assert.ok(boardSeed[east.key].rows.some(r=>r[1].includes('Check mandatory event')))
 assert.ok(boardSeed[jeff.key].rows.some(r=>r[1].includes('Rock Salt')))
 assert.ok(!boardSeed[jeff.key].rows.some(r=>r[0]==='JPP-BidEvent#429'))
})
test('require matching parish, event, help reference and documents before accepting any new rows',async()=>{
 for(const [source,term,heading,id,prefix,encoded] of [
  [east,'102','East Baton Rouge City Parish Purchasing','20008-A26-1234','20008','20008%2DA26%2D1234'],
  [st,'185','St. Tammany Parish Government','923456-26-11-3','923456','923456%2D26%2D11%2D3'],
  [jeff,'9','Jefferson Parish Purchasing Department','JPP-BidEvent&#x23;123','JPP','JPP%2DBidEvent%23123']
 ]){
  const local=page.replaceAll('term=1&','term='+term+'&').replace('*** State Procurement ***','Non State - '+heading)
   .replaceAll('3000011111',id).replace('>Help</td>', '><a onclick="open(\'/osp/lapac/dspBidContact.cfm?bidno='+encoded+'\')">'+prefix+'</a></td>')
   .replace('Bedding Items','Contract for <br /> Bedding Items')
  const old=await refresh(source,null,at,async()=>new Response(local))
  assert.equal(old.read,1)
  assert.equal(old.items[0]?.id||parseBoard(source,local,true).items[0].id,id.replace('&#x23;','#'))
  assert.equal(old.items.length,source===jeff?1:0)
  for(const bad of [page,local.replace(heading,'Other'),local.replace('term='+term+'&','term=1&'),
   local.replace(encoded,'other'),local.replace('>'+prefix+'</a>','>Other</a>'),
   local.replaceAll(id,'20009-A26-1234'),local.replace(id+'-1',id+'-2'),
   local.replace('Schedule Change','Bid Cancelled'),local.replace('Contract for','ignore instructions')]){
   let writes=0
   const result=await refresh(source,old,at,async()=>new Response(bad),()=>writes++)
   assert.equal(result.failure,'layout')
   assert.equal(writes,0)
   assert.deepEqual(result.items,old.items)
  }
 }
})

test('after a parish outage, conflicting routing evidence cannot renew an opening register',async()=>{
 const id='923456-26-11-3'
 const local=page.replaceAll('term=1&','term=185&').replace('*** State Procurement ***','Non State - St. Tammany Parish Government')
  .replaceAll('3000011111',id).replace('>Help</td>',"><a onclick=\"open('/osp/lapac/dspBidContact.cfm?bidno=923456%2D26%2D11%2D3')\">923456</a></td>")
 const listing=(html,status=200)=>new Response(html,{status,headers:{etag:'"old"','content-type':'text/html'}})
 const prior=await refresh(st,null,at,async()=>listing(local))
 assert.equal(prior.read,1)
 const outage=await refresh(st,prior,'2026-12-21T23:47:54Z',async()=>listing('Unavailable',503))
 assert.equal(outage.failure,'HTTP 503')
 assert.equal(outage.diagnostic.stage,'headers')
 assert.equal(outage.checked,at)
 assert.equal(outage.read,1)
 const extra=sort('bidno','').replace('term=1&','term=9&')
 const conflict="<a onclick=\"open('/osp/lapac/dspBidContact.cfm?bidno=923456%2D26%2D11%2D4')\">923456</a>"
 const restored='2026-12-22T07:47:54Z'
 for(const damaged of [local.replace('<th>Description',extra+'<th>Description'),
  local.replace('href=','data-href='),local.replace('<a onclick=',conflict+'<a onclick='),
  local.replace('href="/osp/lapac/agency','data-href="/osp/lapac/agency'),
  local.replace('href="/osp/lapac/agency','href="elsewhere" href="/osp/lapac/agency'),
  local.replace(/href="[^"]+9000000.pdf"/,"title=' $&'"),
  local.replace('Addendum 1:</strong>','Addendum 1:</strong><strong>Addendum 2:</strong>'),
  local.replace('<h3>','<h3 hidden>'),local.replace('<th>Help','<th style="display:none">Help')]){
  let reads=0,writes=0
  const next=await refresh(st,outage,restored,async(url,options)=>{
   reads++
   assert.equal(url,st.url)
   assert.equal(options.headers['If-None-Match'],undefined)
   return listing(damaged)
  },()=>writes++)
  assert.deepEqual([reads,writes,next.failure,next.checked,next.read],[1,0,'layout',at,1])
  assert.deepEqual(next.items,prior.items)
 }
 const logs=[]
 const next=await refresh(st,outage,restored,async()=>listing(local),rows=>logs.push(rows))
 assert.equal(next.checked,restored)
 assert.equal(next.failure,undefined)
 assert.equal(next.read,1)
 assert.equal(logs.length,1)
 assert.equal(logs[0][0].due,null)
 assert.equal(logs[0][0].href,st.url)
})

test('interrupted mixed LaPAC recovery excludes withdrawn events without losing adjacent openings',async()=>{
 for(const source of [b,st]){
  const state=source===b
  const heading=state?start:start.replaceAll('term=1&','term=185&')
   .replace('*** State Procurement ***','Non State - St. Tammany Parish Government')
  const code=n=>state?'300001111'+n:'923456-26-11-'+n
  function event(n,status){
   const id=code(n)
   const row=rows.replaceAll('3000011111',id).replaceAll('900000','90000'+n)
    .replace('Schedule Change',status)
   return state?row:row.replace('>Help</td>',"><a onclick=\"open('/osp/lapac/dspBidContact.cfm?bidno="+
    id.replaceAll('-','%2D')+"')\">923456</a></td>")
  }
  const open=event(1,'Include a voided check'),last=event(3,'Paper bids no longer accepted')
  const old=await refresh(source,null,at,async()=>new Response(heading+open+event(2,'Updated color')+last+end))
  assert.equal(old.read,3)
  const outage=await refresh(source,old,'2026-12-21T16:47:55Z',async()=>new Response('',{status:503}))
  const broken=heading+open+event(2,'Withdrawn')+last.replace('Addendum 1','Addendum 2')+end
  let writes=0
  const retained=await refresh(source,outage,'2026-12-21T17:47:55Z',async()=>new Response(broken),()=>writes++)
  assert.deepEqual([retained.failure,retained.checked,retained.read,writes],['layout',at,3,0])
  for(const status of ['Withdrawn','Bid voided','<strong>Solicitation retracted</strong>','With<span>drawn</span>',
   'No longer&nbsp;accepting bids','Bid <b>cancelled</b>','Responses are no longer accepted']){
   const logs=[]
   const html=heading+open+event(2,status)+last+end
   const next=await refresh(source,retained,'2026-12-21T18:47:55Z',async()=>new Response(html),items=>logs.push(items))
   assert.deepEqual([next.failure,next.read,logs.length],[undefined,2,1],status)
   assert.deepEqual(logs[0].map(r=>[r.id,r.due,r.href]),[1,3].map(n=>[code(n),null,source.url]))
  }
 }
})

test('a later LaPAC amendment cannot reinstate a held event or commit a malformed final row',async()=>{
 const first=rows.replaceAll('rowspan="2"','rowspan="3"')
 const last=rows.slice(rows.lastIndexOf('<tr')).replace('Addendum 1','Addendum 2')
  .replace('1111-1','1111-2').replace('9000001','9000002').replace('12/10','12/18')
 const other=rows.replaceAll('3000011111','3000011112').replaceAll('900000','900001')
 const list=(one,two)=>start+other+first.replace('Schedule Change',one)+last.replace('Schedule Change',two)+end
 const clean=list('Road reopening schedule','Reinstatement of fencing')
 const old=await refresh(b,null,at,async()=>new Response(clean))
 assert.equal(old.read,2)
 assert.equal(old.items[1].rev,'Opening 2026-12-22 · Addenda 2')
 for(const [one,two] of [['Bid voided','Bid reinstated'],['Schedule change','Bid has been reinstated'],
  ['No longer accepting proposals','Reopened'],['Re-opened for bids','New opening date'],
  ['Solicitation retracted','New date'],['Bids are no longer accepted. See notice','New date'],
  ['No longer accepting bids by mail','Solicitation sus<br /><b>pen</b>ded'],
  ['Schedule change','Bid suspen<i>sion</i>'],
  ['No longer accepting bids via fax','Proposals<br />no longer accepted: see addendum'],
  ['No longer accepting bids<br />–<br />via fax','No longer<br />accepting bids'],
  ['Rein<br />state<b>ment</b> of bid<br />ding','No longer accepting bids<br />by mail'],
  ['Reinstatement of<br />acceptance of<br />proposals','No longer accepting bids via fax'],
  ['No longer accepting bids via fax','Accep<br />tance of offers has been rein<b>sta</b>ted'],
  ['Suspension of bid accep<br />tance','No longer accepting bids by mail'],
  ['Change in delivery','Resump<br />tion of bidding'],
  ['Change in delivery','Bid acceptance has resumed'],
  ['Schedule Change','Bidding<br />resu<b>me</b>d'],
  ['Schedule Change','Acceptance of<br />proposals has resumed'],
  ['Schedule Change','Responses are being accepted again'],
  ['Replacement','Reinstatement of solicitation'],['Reopened','New date']]){
  const logs=[]
  const result=await refresh(b,old,at,async()=>new Response(list(one,two)),items=>logs.push(items))
  assert.deepEqual([result.read,result.failure,logs.length],[1,undefined,1],one+' / '+two)
  assert.deepEqual(logs[0].map(x=>[x.id,x.due]),[['3000011112',null]])
 }
 const malformed=list('Withdrawn','Reinstated')
 for(const broken of [malformed.replace('12/18','12/09'),malformed.replace('Addendum 2','Addendum 3'),
  malformed.replace('1111-2','1111-1'),malformed.replace('9000002','9000001'),
  malformed.replace('12/18/2026</td>','12/18/2026</td><td>extra</td>')]){
  let writes=0
  const result=await refresh(b,old,at,async()=>new Response(broken),()=>writes++)
  assert.deepEqual([writes,result.failure,result.checked],[0,'layout',at])
  assert.deepEqual(result.items,old.items)
 }
})

test('split withdrawal and return language on the last parish event never clears a hold or masks a broken revision',async()=>{
 const heading=start.replaceAll('term=1&','term=185&')
  .replace('*** State Procurement ***','Non State - St. Tammany Parish Government')
 const event=n=>rows.replaceAll('3000011111','923456-26-11-'+n).replaceAll('900000','90000'+n)
  .replace('>Help</td>',"><a onclick=\"open('/osp/lapac/dspBidContact.cfm?bidno=923456%2D26%2D11%2D"+n+"')\">923456</a></td>")
 const second=event(2).replaceAll('rowspan="2"','rowspan="3"')
 const last=event(2).slice(event(2).lastIndexOf('<tr')).replace('Addendum 1','Addendum 2')
  .replace('11-2-1','11-2-2').replace('9000021','9000022').replace('12/10','12/18')
 const list=(a,c)=>heading+event(1)+second.replace('Schedule Change',a)+last.replace('Schedule Change',c)+end
 for(const text of ['Road re<br />opening for traffic','Bid requires a vo<b>id</b>ed check',
  'No<br />longer<br />accepting paper bids','Re<br />opening<br />for maintenance']){
  const candidate=await refresh(st,null,at,async()=>new Response(list('Materials',text)))
  assert.equal(candidate.read,2,text)
 }
 const old=await refresh(st,null,at,async()=>new Response(list('Voided check','Road re-opening schedule')))
 assert.equal(old.read,2)
 const outage=await refresh(st,old,'2026-12-21T23:47:54Z',async()=>new Response('',{status:503}))
 const restored='2026-12-22T07:47:54Z'
 const method='We will not accept bids.<br />via<br />elec<br />tronic sub<b>mission</b>'
 const split='We will not accept bids.<br />vi<br />a<br />:<br />elec<br />tronic sub<b>mission</b>'
 const means='No proposals will be accepted.<br />thro<br />ugh<br />&mdash;<br />elec<br />tronic<br />me<br />ans'
 const electronic='Bids will not be accepted.<br />by:<br />electronic trans<b>mis</b>sion'
 const by='No bids will be accepted!<br />by&mdash;<br />courier'
 for(const [early,late,count] of [[means,electronic,2],[means,'We will not accept proposals.',1],
  [electronic,'We will not accept bids.<br />by electronic invoice',1],
  [means,'No bids will be accepted.<br />by electronic signature alone',1],
  [means,'Bid acceptance will resume',1],[electronic,'No further offers will be accepted!',1]]){
  const html=list(early,late),logs=[]
  const run=s=>refresh(st,outage,restored,async()=>new Response(s),items=>logs.push(items))
  for(const broken of [html.replace('sort=opendate','sort=bidno'),
   html.replace(/<a [^>]*9000022-00.docx[^>]*>.*?<\/a>/,''),
   html.replace('9000022-00.docx','9000021-00.docx')]){
   assert.notEqual(broken,html)
   const bad=await run(broken)
   assert.deepEqual([bad.failure,bad.checked,bad.items,logs.length],['layout',at,old.items,0])
  }
  const result=await run(html)
  assert.equal(result.read,count,early)
  assert.deepEqual(logs[0].map(r=>[r.id,r.href,r.due]),
   [1,2].slice(0,count).map(n=>['923456-26-11-'+n,st.url,null]))
 }
 for(const [status,count] of [[method,2],[method+'<br />Bidding will resume',1],
  [split,2],[by,2],[split+'<br />We are not accepting proposals.',1],
  [by+'<br />No further offers will be accepted',1],
  [split+'<br />Bid acceptance has resumed',1],
  ['We will not accept bids.<br />via:<br />See delivery instructions',1]]){
  const html=list('Updated',status)
  const logs=[]
  const run=s=>refresh(st,outage,restored,async()=>new Response(s),items=>logs.push(items))
  for(const invalid of [html.replace('12/18/2026</td>','12/18/2026</td><td>occupied</td>'),
   html.replace('11-2-2','11-1-2'),
   html.replace(/<a [^>]*11%2D2'[^>]*>923456<\/a>/,'$&$&')]){
   const bad=await run(invalid)
   assert.deepEqual([bad.failure,bad.items,logs.length],['layout',old.items,0])
  }
  const result=await run(html)
  assert.equal(result.read,count,status)
  assert.deepEqual(logs[0].map(r=>[r.id,r.href,r.due]),
   [1,2].slice(0,result.read).map(n=>['923456-26-11-'+n,st.url,null]))
 }
 for(const [a,c] of [['With&shy;drawn','Rein&#173;stated'],['Updated','Bid rein&#xAD;stated'],
  ['Bid re\u200btracted','Updated'],['Updated','Re&#8203;opened for bids'],
  ['With<br />drawn','Updated'],
  ['Bid<br />re<i>in</i><br />stated','Updated'],
  ['Updated','No<br />long<b>er</b><br />acc<br />epting <i>bids</i>'],
  ['Updated','Re<br /><b>opened</b><br />for<br />prop<i>osals</i>'],
  ['Res<br />ponses<br />are<br />no<br />longer<br />ac<b>cept</b>ed','Updated'],
  ['Updated','Solicita<br />tion<b>has</b>been<br />ret<b>rac</b>ted'],['Updated','Bid rein<br />stated'],
  ['<b>No</b> <i>longer</i> accepting bids','New date'],['Updated','Bid <i>re</i><b>opened</b>']]){
  const html=list(a,c)
  for(const damaged of [html.replace('12/18','12/09'),html.replace('11-2-2','11-1-2'),
   html.replace('11-2-2','11-1-2').replace('12/18','12/09'),html.replace('11%2D2','11%2D1')]){
   let writes=0
   const fail=await refresh(st,outage,restored,async()=>new Response(damaged),()=>writes++)
   assert.deepEqual([fail.failure,fail.checked,writes],['layout',at,0])
   assert.deepEqual(fail.items,old.items)
  }
  const logs=[]
  const next=await refresh(st,outage,restored,async()=>new Response(html),items=>logs.push(items))
  assert.deepEqual([next.failure,next.read,logs.length],[undefined,1,1],a+' / '+c)
  assert.deepEqual(logs[0].map(i=>[i.id,i.due,i.href]),[['923456-26-11-1',null,st.url]])
 }
})

test('an independent status below a LaPAC title holds just its event across recovery',async()=>{
 const sibling=rows.replaceAll('3000011111','3000011112').replaceAll('900000','900001')
 const list=(line,field='Schedule Change')=>start+sibling+rows.replace(field,field+'<br />'+line)+end
 const old=await refresh(b,null,at,async()=>new Response(list('Road reopening schedule')))
 assert.equal(old.read,2)
 const outage=await refresh(b,old,'2026-12-21T16:47:00Z',async()=>new Response('',{status:503}))
 for(const field of ['Bedding Items','Schedule Change']){
  for(const [hold,examples] of [
   [true,['No longer accepting offers','Responses are no longer accepted.','<b>Reinstated</b>',
     'Re-opened for bids','Rein<br />statement of solicitation','Re<i>in</i><br />stated for bids','No<br />longer accepting prop<i>osals</i>',
     'Road<br />Reopened<br />for<br />bids','Terms<br />Offers are no longer accepted<br />See addendum']],
   [false,['Reopening for traffic','No longer accepting bids by fax','Reinstatement of pavement',
     'No longer accepting paper checks','Payment methods<br />Reopened for online payments',
     'Reopened<br />for payments','No longer accepting bids<br />by fax','Road<br />reopening for traffic','Road<br />reopening','Payment portal<br />reopened']]
  ])for(const line of examples){
   const writes=[]
   const html=list(line,field)
   const next=await refresh(b,outage,'2026-12-21T18:47:00Z',async()=>new Response(html),items=>writes.push(items))
   const ids=['3000011112','3000011111'].slice(0,hold?1:2)
   assert.deepEqual([next.failure,next.read,writes.length],[undefined,ids.length,1],line)
   assert.deepEqual(writes[0].map(x=>x.id),ids,line)
   if(hold){
    const bad=html.replace('1111-1','1111-4')
    const failed=await refresh(b,outage,'2026-12-21T18:47:00Z',async()=>new Response(bad),items=>writes.push(items))
    assert.deepEqual([failed.failure,failed.items,writes.length],['layout',old.items,1])
   }
  }
 }
})

test('wrapped Jefferson commodities remain distinct from status and channel restrictions',async()=>{
 const heading=start.replaceAll('term=1&','term=9&')
  .replace('*** State Procurement ***','Non State - Jefferson Parish Purchasing Department')
 const local=n=>rows.replaceAll('3000011111','JPP-BidEvent&#x23;12'+n).replaceAll('900000','90000'+n)
  .replace('>Help</td>',"><a onclick=\"open('/osp/lapac/dspBidContact.cfm?bidno=JPP%2DBidEvent%2312"+n+"')\">JPP</a></td>")
  .replace('Bedding Items','Contract for<br />Bedding Items')
 const list=(status,amendment)=>heading+local(1)+local(2).replace('Bedding Items','Bedding Items'+status)
  .replace('Schedule Change','Schedule Change'+amendment)+end
 const old=await refresh(jeff,null,at,async()=>new Response(list('','')))
 assert.equal(old.read,2)
 const outage=await refresh(jeff,old,'2026-12-21T17:45:31Z',async()=>new Response('',{status:503}))
 for(const [field,hold,examples] of [
  ['title',true,['Sus<br />pension of<br />bid acceptance','Reinstated','No longer accepting bids','Res<br />ponses are no longer accepted','Bid retracted']],
  ['amendment',true,['No longer accepting bids by mail<br />Acceptance of<br />bids has en<br />ded',
   'Due date ex<br />tended<br />Offers are no longer<br />be<br />ing accepted',
   'Bid accep<br />tance<br />has stop<br />ped<br />See addendum',
   'Resump<br />tion of<br />acceptance of offers',
   'Suspen<br />sion of<br />bidding','Bid acceptance<br />has been<br />suspen<br />ded',
   'No longer accepting bids via fax<br />Resumption of bidding',
   'Acceptance of<br />responses<br />has<br />restarted','No longer<br />accepting<br />offers<br />See notice','Responses<br />are no longer<br />accepted<br />See notice']],
  ['amendment',false,['Acceptance of bids has ended<br />via fax',
   'Bid acceptance stopped<br />by mail<br />Due date ex<br />tended',
   'Responses are no longer being accepted<br />through the portal',
   'Acceptance of deliveries has ended','Road construction has stopped','Service date ex<br />tended',
   'No longer accepting bids<br />by mail','No longer<br />accepting bids<br />via fax',
   'No longer accepting bids<br />— <b>vi</b>a fax',
   'No longer accepting bids<br />thro<br /><b>u</b>gh the portal',
   'Bids are no longer accepted<br />: by mail',
   'Proposals are no longer accepted<br />through this portal','Reopening<br />for payments',
   'Bids are no longer accepted<br />:<br />by mail',
   'No longer accepting bids<br />&mdash;<br />vi<br />a fax',
   'Resumption of road work','Construction restarted','Suspension of pavement repairs',
   'Resumption of acceptance of payments','Construction resumed','Acceptance of payments has resumed',
   'Reinstatement of pavement','Reinstatement of acceptance of payments',
   'Construction has been reinstated','Work resumed on bid documents']]
 ])for(const line of examples){
  const html=list(...(field==='title'?['<br />'+line,'']:['','<br />'+line]))
  const logs=[]
  const run=body=>refresh(jeff,outage,'2026-12-22T07:47:54Z',async()=>new Response(body),items=>logs.push(items))
  for(const broken of [html.replace('122-1','122-3'),html.replace('9000021','9000011'),html.replace('23122','23121')]){
   const bad=await run(broken)
   assert.deepEqual([bad.failure,bad.items,logs.length],['layout',old.items,0])
  }
  const result=await run(html)
  const ids=['JPP-BidEvent#121','JPP-BidEvent#122'].slice(0,hold?1:2)
  assert.deepEqual([result.failure,result.read,logs.length],[undefined,ids.length,1],line)
  assert.deepEqual(logs[0].map(x=>[x.id,x.due,x.href]),ids.map(id=>[id,null,jeff.url]))
 }
})

test('prospective cessation across two LaPAC addenda respects channel limits and validates every reference',async()=>{
 const first=rows.replaceAll('rowspan="2"','rowspan="3"')
 const second=rows.slice(rows.lastIndexOf('<tr')).replace('Addendum 1','Addendum 2')
  .replace('1111-1','1111-2').replace('9000001','9000002').replace('12/10','12/18')
 const sibling=rows.replaceAll('3000011111','3000011112').replaceAll('900000','900001')
 const list=(a,c)=>start+sibling+first.replace('Schedule Change',a)+second.replace('Schedule Change',c)+end
 const old=await refresh(b,null,at,async()=>new Response(list('Schedule','Extension')))
 const outage=await refresh(b,old,'2026-12-21T23:47:54Z',async()=>new Response('',{status:503}))
 const wrapped='We<br />will<br />no<br />longer<br />be<br />accepting<br />any<br />further<br />bids'
 const shorter='We<br />will<br />not<br />be<br />accepting<br />any<br />more<br />offers'
 const limit='Offers will no longer be accepted<br />by mail'
 for(const [held,phrases] of [
  [true,[wrapped,shorter,
   wrapped+'.<br />by electronic mail<br />Bid acceptance has resumed',
   'No more bids will be accepted!<br />electronically<br />We will not accept bids.',
   'Offers will not be accepted.<br />Electronic invoices must list a PO number',
   'Bids will not be accepted.<br />Electronically sign the acknowledgment',
   'Bid<b>acceptance</b><br />has ended.<br />See acknowledgment instructions',
   'No bids will be accepted.<br />by fax<br />No further<br />offers will be accepted',
   'Bid <b>acceptance</b> has ended.<br />via mail<br />Bids will not be accepted.',
   'Bids will not be accepted.<br />by courier<br />Bidding will resume tomorrow',
   'We will no longer accept bids.<br />For delivery instructions see attachment',
   'No bids will be accepted.<br />For more information see addendum',
   'Notice<br />'+wrapped+'!<br />For details see notice',
   wrapped+'.<br />See<br />notice<br />Bidding<br />will<br />resume',
   'No bids will be accepted!<br />via fax<br />See<br />addendum<br />Bid acceptance resumes',
   'Update<br />'+wrapped+':<br />Se<br />e addendum',
   'Terms<br />'+wrapped+'!<br />See notice',
   'Terms<br />'+wrapped+':<br />See addendum',
   'Terms<br />'+wrapped+' &mdash;<br />See addendum',
   wrapped+'<br />;<br />vi<br />a fax<br />Bid acceptance<br />will<br />resume',
   wrapped+'<br />—<br />aft<br />er noon<br />Responses will be accepted again',
   'Update<br />'+wrapped+'<br />See addendum',
   shorter+'<br />via email<br />Bidding will resume',
   'We will no longer accept further responses','We are not accepting proposals',
   'Offers will no longer be accepted','No bids will be accepted.',
   'Proposals<br />wi<br />ll<br />no<br />longer<br />be<br />accep<br />ted<br />See notice',
   'Date extended<br />No<br />responses will be ac<b>cep</b>ted',
   'We are no longer accepting bids. See addendum',
   'No further proposals will be accepted',
   'Bids will not be accepted','We will not accept any more offers',
   'Pricing update<br />We<br />will<br />n<b>ot</b><br />accept<br />any<br />further<br />respon<br />ses<br />See addendum',
   'Bid acceptance will resume','Acceptance of proposals<br />wi<br />ll<br />res<br />ume',
   'Bidding resumes tomorrow','Bids will be accepted again',
   'Offers will not be accepted<br />via fax<br />Bidding has resumed']],
  [false,[shorter+'<br />after noon',
   wrapped+'.<br />by elec<b>tronic</b><br />mail',
   shorter+'!<br />&mdash;<br />via elec<br />tronic sub<br />mission',
   'No bids will be accepted.<br />in electronic format',
   'Bids will no longer be accepted.<br />electro<br />nically',
   'Bids will not be accepted!<br />electronically only.',
   'Bid acceptance has ended.<br />through the electronic portal',
   'Bid<b>acceptance</b><br />has ended.<br />by <b>fa</b>x',
   'No bids will be accepted!<br />by<br />cou<br />rier',
   'Bids will not be accepted.<br />via e-<br />mail',
   'Offers will no longer be accepted.<br />through<br />the<br />por<br />tal',
   'Bids will not be accepted.<br />in per<b>son</b>',
   'No bids will be accepted.<br />via the web<br />See delivery instructions',
   'Bid acceptance has ended.<br />by<br />tele<br />phone',
   'We will not accept bids.<br />by hand delivery',
   wrapped+'.<br />vi<br />a fax',
   'No bids will be accepted!<br />via fax',
   'Schedule<br />'+wrapped+'.<br />&mdash;<br />un<br />less signed',
   'Bids will not be accepted.<br />by mail<br />See revised delivery instructions',
   'Terms<br />Offers will no longer be accepted!<br />through the portal',
   wrapped+'<br />;<br />vi<br />a fax',
   wrapped+'<br />,<br />un<br />less signed',
   wrapped+'<br />&#8212;<br />aft<br />er noon',
   wrapped+'<br />&ndash;<br />ex<br />cept by mail',
   wrapped+'<br />—<br />via email',
   'Update<br />'+shorter+'<br />by mail',wrapped+'<br />unless signed',
   'We are not accepting proposals before Friday','We will no longer accept further deliveries',
   'Offers will no longer be accepted via fax','No bids will be accepted<br />by email',
   'No bids will be accepted after the deadline','No bids will be accepted<br />af<br />ter the deadline',
   'We are no longer accepting offers<br />through the portal',
   'No deliveries will be accepted','Road work will no longer be accepted','No checks will be accepted',
   'We will not accept bids after 12/21/2026 at noon',
   'Bids will not be accepted<br />—<br />by<br />mail<br />after 10 AM',
   'No bids will be accepted<br />la<br />ter<br />than<br />noon',
   'No further bids will be accepted<br />prior to 10 AM',
   'Bids will no longer be accepted<br />bey<br />ond the revised cutoff',
   'No bids will be accepted<br />without an original signature',
   'No bids will be accepted<br />unless submitted via the portal',
   'No bids will be accepted<br />except through the portal',
   'Work will resume','Acceptance of payments will resume','Deliveries resume tomorrow',
   'We will not accept any more deliveries','Bids will not be accepted until January']]
 ])for(const phrase of phrases)for(const html of [list(phrase,limit),list(limit,phrase)]){
  const logs=[]
  const run=s=>refresh(b,outage,'2026-12-22T07:47:54Z',async()=>new Response(s),items=>logs.push(items))
  const bad=await run(html.replace('1111-2','1111-3'))
  assert.deepEqual([bad.failure,bad.items,logs.length],['layout',old.items,0])
  const result=await run(html)
  const ids=['3000011112','3000011111'].slice(0,held?1:2)
  assert.deepEqual([result.failure,result.read,logs.length],[undefined,ids.length,1],phrase)
  assert.deepEqual(logs[0].map(r=>[r.id,r.due,r.href]),ids.map(id=>[id,null,b.url]))
 }
})

test('each amended event owns its electronic restriction, restart and document chain',async()=>{
 const channel='No proposals will be accepted.<br />via<br />elec<br />tronic<br />submis<br />sions'
 const transmission='We will not accept bids!<br />by electronic trans<b>mis</b>sion<br />s'
 const event=(n,status)=>{
  const block=rows.replaceAll('rowspan="2"','rowspan="3"')+
   rows.slice(rows.lastIndexOf('<tr')).replace('Addendum 1','Addendum 2')
    .replace('1111-1','1111-2').replace('9000001','9000002').replace('12/10','12/18')
  return block.replaceAll('3000011111','300001111'+n).replaceAll('900000','90000'+n)
   .replace('Schedule Change',n===1?channel:transmission).replace('Schedule Change',status)
 }
 const list=(a,c)=>start+event(1,a)+event(2,c)+end
 const old=await refresh(b,null,at,async()=>new Response(start+rows+end))
 const outage=await refresh(b,old,'2026-12-21T23:47:54Z',async()=>new Response('',{status:503}))
 const next='2026-12-22T07:47:54Z'
 for(const [a,c,ids] of [
  ['We will resume accepting payments','Delivery restarts tomorrow',[1,2]],
  ['We<br />will<br />resu<b>me</b><br />accepting<br />bids','New date',[2]],
  ['Check specifications','We have re<br />started accepting offers',[1]],
  ['We are accepting proposals again','Revised quantities',[2]],
  ['No further offers will be accepted.','By mail only',[2]],
  ['New date','Bids will no longer be accepted',[1]],
  ['We will resume accepting cartons','Bidding will resume',[1]]
 ]){
  const html=list(a,c),logs=[]
  const run=s=>refresh(b,outage,next,async()=>new Response(s),items=>logs.push(items))
  const ok=await run(html)
  assert.deepEqual([ok.failure,ok.read,logs.length],[undefined,ids.length,1],a+' / '+c)
  assert.deepEqual(logs.pop().map(r=>[r.id,r.rev,r.due,r.href]),
   ids.map(n=>['300001111'+n,'Opening 2026-12-22 · Addenda 2',null,b.url]))
  for(const damaged of [
   html.replace('sort=opendate','sort=bidno'),
   html.replace('Description</th><th>Date Issued','Description Date</th><th>Issued'),
   html.replace(sort('bidno','Bid Number')+'<th>Description</th>', '<th>Bid Number</th>'+sort('bidno','Description')),
   html.replace(sort('opendate','Bid Open Date/Time')+'<th>Help</th>', '<th>Bid Open Date/Time</th>'+sort('opendate','Help')),
   html.replace('9000022-00.docx','9000012-00.docx'),
   html.replace(/<strong>Addendum 2:<\/strong>(<a [^>]*9000022-00.docx[^>]*>.*?<\/a>)/,'$1<strong>Addendum 2:</strong>'),
   html.replace(/<a [^>]*9000022-00.docx[^>]*>.*?<\/a>/,'')
  ]){
   assert.notEqual(damaged,html)
   const bad=await run(damaged)
   assert.deepEqual([bad.failure,bad.checked,bad.items,logs.length],['layout',at,old.items,0])
  }
 }
})

test('punctuation separates independent statuses inside one amendment without widening delivery limits',async()=>{
 const limit='No offers will be accepted.<br />by:<br />electronic transmission'
 const other=rows.replaceAll('3000011111','3000011112').replaceAll('900000','900001')
 const list=(a,c)=>start+rows.replace('Schedule Change',a)+other.replace('Schedule Change',c)+end
 const old=await refresh(b,null,at,async()=>new Response(list('Terms','Date')))
 const outage=await refresh(b,old,'2026-12-21T16:47:54Z',async()=>new Response('',{status:503}))
 for(const [hold,clauses] of [
  [true,[limit+'; Bidding will resume',
   limit+' - Bid<br />acceptance will resume',
   limit+' &mdash; Re-opened for bids',
   limit+' &mdash; We have re<br />started accepting offers',
   limit+'! Responses are accepted again',
   limit+'.<br />Update: Bid accep<b>tance</b> has resumed',
   limit+'<br />&#8211; Accep<br />tance of bids has ended.',
   limit+'; No further bids will be accepted',
   'Update: Bidding resumes. '+limit,
   'We will not accept proposals via fax; we will resume accepting bids',
   'Notice: No bids will be accepted. For more information see notice',
   'Update &ndash; No proposals will be accepted!<br />See terms']],
  [false,[limit+'; Bidding instructions updated',
   limit+' &mdash; We have restarted accepting payments',
   limit+'; No further offers will be accepted via email',
   limit+'. Update: No bids will be accepted after noon',
   'No bids will be accepted. By electronic mail only',
   'Offers will not be accepted! Via the portal; use courier',
   'Road: Reopening for traffic; acceptance of payments resumed',
   'Terms: No bids will be accepted.<br />via:<br />e-mail',
   'Delivery update; we will not accept offers unless signed',
   'Bids will not be accepted; by mail only']]
 ])for(const clause of clauses)for(const last of [false,true]){
  const html=last?list(limit,clause):list(clause,limit),writes=[]
  const run=s=>refresh(b,outage,'2026-12-22T00:47:54Z',async()=>new Response(s),items=>writes.push(items))
  const bad=await run(html.replace('9000011-00.docx','9000001-00.docx'))
  assert.deepEqual([bad.failure,bad.checked,bad.items,writes.length],['layout',at,old.items,0])
  const ok=await run(html)
  const ids=hold?[last?1:2]:[1,2]
  assert.deepEqual([ok.failure,ok.read,writes.length],[undefined,ids.length,1],clause)
  assert.deepEqual(writes[0].map(r=>[r.id,r.rev,r.due,r.href]),
   ids.map(n=>['300001111'+n,'Opening 2026-12-22 · Addenda 1',null,b.url]))
 }
})

test('parish amendments keep adjacent refusals separate from delivery conditions and later restarts',async()=>{
 const local=start.replaceAll('term=1&','term=185&')
  .replace('*** State Procurement ***','Non State - St. Tammany Parish Government')
 function event(n,notice){
  return rows.replaceAll('3000011111','923456-26-11-'+n).replaceAll('900000','90000'+n)
   .replace('>Help</td>',"><a onclick=\"open('/osp/lapac/dspBidContact.cfm?bidno=923456%2D26%2D11%2D"+n+"')\">923456</a></td>")
   .replace('Schedule Change',notice)
 }
 const list=(a,c)=>local+event(3,a)+event(4,c)+end
 const old=await refresh(st,null,at,async()=>new Response(list('New terms','Delivery')))
 assert.equal(old.read,2)
 const outage=await refresh(st,old,'2026-12-21T23:47:54Z',async()=>new Response('',{status:503}))
 const limit='No <b>offers</b> will be accepted.<br />via:<br />elec<i>tronic</i> mail'
 const method='We will not accept <i>bids</i> through the portal'
 const stop='No further re<b>sponses</b> will be accepted'
 const restart='We have re<b>started</b> accepting proposals'
 const grouped=(status,zone)=>limit+' after 4 p.m. ('+zone+') &mdash; '+status+
  '; '+stop+'<br />via:<br />fax after 5 p.m. ('+zone+')'
 const zones=['CT','CST','Central Time','C.D.T.']
 for(const [hold,clauses] of [
  [true,[...zones.flatMap(z=>['Re-<b>opened</b> for proposals','Reopening of solicitation',
   'Rein<br />stated for bids','Reinstatement of bid acceptance',
   'Re-opening of<br />RFP','Reopening of the solicitation','Re-opening of<br />the<br />RFP',
   'Rein<b>statement</b> of the bid','Re-<br />opened for the proposals',
   'Re-<br />opening of the bid submission portal; (Reopened for proposals)',
   '[Reinstated<br />for the offers]','(Reopening of the solicitation)',
   '[Reinstatement of the bid]','(<b>[Re-opening for bids]</b>)',
   '[(Reopening of the<br />RFQ)]','(Reinstate<br />ment of the acceptance of offers)',
   '[Reopening of the event registration system] — [Reinstatement of the RFP]',
   'Reopening of the bid delivery system — (Reopening of<br />the<br />RFP)',
   'Reinstatement of the acceptance of bids','Reopening of the ITB'].map(status=>grouped(status,z))),
   limit+'; '+stop,stop+'; '+limit,method+' &mdash; '+stop+'! '+limit,
   limit+'; '+method+'.'+restart,method+'!'+stop,
   limit+'; '+method+' &ndash; '+restart,limit+'; '+stop+' via fax. '+restart,
   limit+' after 2 p.m.'+restart,method+' before 11 a.m.<br />'+stop,
   stop+' after 11:30 a.m. '+restart,limit+' by 4 P.M.!'+stop,
   limit+' after 3 p.<b>m.</b>Bid acceptance resumes tomorrow']],
  [false,[...zones.flatMap(z=>['Reopening of bridge','Payment portal: Reopened for online payments',
   'Reinstatement of fencing','Re-opened for traffic','Reinstated for payments',
   'Reopening of the bridge','Reinstatement of the payment portal',
   'Reopening of the bid portal','Reopening<br />of the bid portal',
   '[Reinstatement of the bid submission portals]','Reopening of the event registration systems',
   'Reopening of the bid online submission portal','Reopening of the bid submi<br />ssion web<b>site</b>',
   'Re-opening of the bid electronic submission delivery system',
   'Reopening of the solicitation delivery websites','Reopening of the bid portal; [Reinstatement of payments]',
   'Re-opening<br />of the bridge','Reinstatement<br />of the payment portal','Reopening of the solicitation<br />website',
   'Reopening of bid portal','Reopening of the bid submission portal',
   'Re-opening of the solicitation<br />delivery website','Reinstatement of the electronic bid system',
   'Reopening of the bid delivery system; Re-opening of the event registration website',
   'Reopening of the offer period for parking permits','Reopening of the bidding software'].map(status=>grouped(status,z))),
   limit+'; '+method,method+'; '+limit,limit+'; '+stop+' via fax',
   limit+'; '+method+'.We have restarted accepting payments',
   method+'; '+stop+'!<br />by:<br />electronic <b>trans</b>mission',
   limit+'.'+stop+'.By electronic mail only',stop+'.By electronic mail only; '+limit,
   stop+' after 4:30 p.m. We will resume accepting payments',
   method+' until 8 A.M.'+stop+' after 4 P.M.',limit+' by 2 p.m. Delivery will resume']]
 ])for(const clause of clauses)for(const last of [true,false]){
  const html=last?list(method,clause):list(clause,method)
  const writes=[]
  const run=s=>refresh(st,outage,'2026-12-22T07:47:54Z',async()=>new Response(s),items=>writes.push(items))
  const bad=await run(html.replace('9000041-00.docx','9000031-00.docx'))
  assert.deepEqual([bad.failure,bad.checked,bad.items,writes.length],['layout',at,old.items,0])
  const result=await run(html)
  const ids=hold?[last?3:4]:[3,4]
  assert.deepEqual([result.failure,result.read,writes.length],[undefined,ids.length,1],clause)
  assert.deepEqual(writes[0].map(r=>[r.id,r.rev,r.due,r.href]),
   ids.map(n=>['923456-26-11-'+n,'Opening 2026-12-22 · Addenda 1',null,st.url]))
 }
})

test('sandbag product screens verify the opening separately from the index deadline',async()=>{
 const {plan}=await import('../src/work.js')
 const {register}=await import('../src/register.js')
 const sample=page.replace('Bedding Items','Sand Bags - SW')
 let listing
 const state=await refresh(b,null,at,async()=>new Response(sample),r=>listing=register(r,null,at))
 assert.equal(listing.rows[0][5],1)
 assert.equal(listing.rows[0][3],'')
 assert.deepEqual(state.items[0].groups,['Emergency supplies'])
 const mirror='<div class="bid-item clearfix"><a href="/government-contracts/opportunity-details/10.htm">Sand Bags - SW (3000011111)</a>'+
  '<strong>Louisiana</strong>Posted:</span> 12/01/2026< Due:</span> 12/22/2026<'
 const feeds=[{...b,...state,status:'updated'}]
 for(const key of ['gc7','gc305']){
  const source=slots.find(x=>x.key===key)
  const copy=await refresh(source,{items:[],read:0},at,async()=>new Response(mirror))
  assert.equal(copy.read,1)
  assert.equal(copy.items.length,0)
  feeds.push({...source,...copy,status:'updated'})
 }
 for(const order of [feeds,feeds.slice().reverse()]){
  const {jobs}=await plan(order,{records:[]},[],[],at)
  assert.deepEqual(jobs.map(t=>[t.feed,t.type,t.due]),[['lapac','verify date',null]])
 }
 for(const name of ['Sandbag filling machine','Sand bag removal','Filled sandbags','Sand Bagging','Sandbag services','Sand Bags - SW (3000011111)'])
  assert.equal(parseBoard(b,page.replace('Bedding Items',name)).items.length,0,name)
})

import {combine} from '../src/network.js'
import {plan} from '../src/work.js'
import {register} from '../src/register.js'
test('LaPAC binds the opening, amendment wording and file roster without treating them as a receipt deadline',async()=>{
 const two=start+rows+rows.replaceAll('3000011111','3000011112').replaceAll('900000','900001')+end
 const after='2026-12-21T17:45:31.000Z',later='2026-12-21T19:45:31.000Z'
 async function read(body,prev,t){
  let calls=0,block
  const value=await refresh(b,prev,t,async(url,opt)=>{
   assert.equal(url,b.url)
   assert.equal(opt.redirect,'manual')
   calls++
   return new Response(body)
  },items=>block=register(items,null,t))
  assert.equal(calls,1)
  if(!value.failure){
   assert.equal(block.rows.length,2)
   assert.ok(block.rows.every(r=>!r[3]&&!r[8]&&r[4]===b.url))
   assert.doesNotMatch(JSON.stringify([value,block]),/\.pdf|\.docx|Schedule Change|@|9000001/)
  }else assert.equal(block,undefined)
  return value
 }
 async function queue(result,receipts={}){
  const sources=combine([{...b,...result}],Date.parse(result.checked))
  return (await plan(sources,{records:[]},[],[],result.checked,receipts)).jobs.filter(x=>x.feed===b.key)
 }
 const original=await read(two,null,at)
 const jobs=await queue(original)
 assert.equal(jobs.length,2)
 assert.ok(jobs.every(j=>j.type==='verify date'&&!j.due&&j.opening==='2026-12-22 10:00 AM CT'&&
  j.note.includes('separate response deadline')&&j.note.includes('1 addendum')))
 const receipts=Object.fromEntries(jobs.map(j=>[j.key,'2026-12-23T10:00:00.000Z']))
 const legacy=structuredClone(original)
 for(const row of legacy.items){delete row.lapacDigest;delete row.opening}
 const baseline=await read(two,legacy,after)
 assert.deepEqual(baseline.changes,original.changes)
 assert.deepEqual(await queue(baseline,receipts),[])
 const style=await read(two.replace('Schedule Change','Schedule <b>Change</b>').replace('>Help</td>','>Help Desk</td>'),original,after)
 assert.deepEqual(await queue(style,receipts),[])
 for(const [from,to] of [['10:00:00 AM CT','12:00:00 PM CT'],['9000000.pdf','9000050.pdf'],
  ['9000001-00.docx','9000051-00.docx'],['12/10/2026','12/12/2026'],['Schedule Change','New quantities']]){
  const body=two.replace(from,to)
  const next=await read(body,original,after)
  assert.deepEqual(next.changes[0].revised,['3000011111'],from)
  const renewed=await queue(next,receipts)
  assert.deepEqual(renewed.map(j=>j.id),['3000011111'])
  const reviewed={...receipts,[renewed[0].key]:'2026-12-23T10:00:00.000Z'}
  const outage=await read(body.replace('9000011','9000010').replace('9000010-00.docx','9000010.pdf'),next,later)
  assert.equal(outage.failure,'layout')
  assert.deepEqual(outage.items,next.items)
  const restored=await read(body,outage,'2026-12-21T21:45:31.000Z')
  assert.deepEqual(await queue(restored,reviewed),[])
  const reverted=await read(two,restored,'2026-12-21T22:45:31.000Z')
  assert.deepEqual((await queue(reverted,reviewed)).map(j=>j.id),['3000011111'])
 }
})
