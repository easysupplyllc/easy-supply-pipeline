import assert from 'node:assert/strict'
import test from 'node:test'
import {slots,dueAt,boardSeed,combine} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {output} from '../src/output.js'
import updates from '../src/updates.json' with {type:'json'}
import {snapshot} from '../src/pipeline.js'
import {prepare} from '../public/trades.js'
import {directory} from '../src/directory.js'
import {plan} from '../src/work.js'
import {classify} from '../src/markets.js'
const now='2026-12-19T21:50:00Z'
test('bounded shared-host schedules with independent buyer coverage',()=>{
 for(let h=0;h<64;h++){
  const due=slots.filter(b=>dueAt(b,h))
  // Empty or overlapping national queries alternate with public issuer listings.
  const searches=[5,4,4,4,3,5,4,3,4,5,4,5,6,4,4,4]
  assert.equal(due.filter(b=>b.key==='bcha').length,Number(h%16===10))
  assert.equal(due.filter(b=>b.key==='gc148').length,Number(h%16===2))
  assert.equal(due.filter(b=>b.key==='uofl').length,Number(h%16===9))
  assert.equal(due.filter(b=>b.format==='gc').length,searches[h%16])
  assert.ok(due.filter(b=>b.format==='jaggaer').length<=2)
  assert.equal(due.filter(b=>b.format==='syndication').length,h%2===0?1:0)
 }
 const meta=JSON.stringify([slots,boardSeed])
 assert.doesNotMatch(meta,/AuthToken|PrivateProjectID|X-Amz-Signature|X-Amz-Credential/i)
 assert.deepEqual(classify('Bedding plants purchase'),[])
})
test('Bonfire stores the public URL, numeric id and local closing date only',()=>{
 const b=slots.find(b=>b.key==='bfmetra')
 const html=JSON.stringify({success:1,payload:{projects:{1:{ProjectID:'123',ProjectName:'Promotional items',PrivateProjectID:'redacted',ReferenceID:'IFB 1234',ProjectVisibilityID:1,DateClose:'2027-01-02 01:00:00'}}}})
 const x=parseBoard(b,html).items[0]
 assert.equal(x.due,'2027-01-01')
 assert.equal(x.close,'7:00 PM')
 assert.equal(x.href,'https://metra.bonfirehub.com/opportunities/123')
 assert.ok(!JSON.stringify(x).includes('redacted'))
 assert.throws(()=>parseBoard(b,'{}'))
})
test('catalog mirrors remain discoverable without competing with original events',async()=>{
 const data=await (await directory({})).json()
 const rows=prepare(data,new Date(now))
 assert.equal(data.sources,combine(slots,Date.parse(now)).length+4)
 assert.equal(rows.filter(x=>x.id==='IFB 219991').length,1)
 assert.equal(rows.find(x=>x.id==='IFB 219991').platform,'Bonfire')
 // Exercise both sides of intake independently of the current tracker stage.
 const sources=combine(slots,Date.parse(now))
 const q=await plan(sources,{records:[]},[],[],now,{})
 assert.equal(q.jobs.filter(j=>j.id==='IFB 219991').length,1)
 assert.equal(q.jobs.find(j=>j.id==='IFB 219991').feed,'bfmetra')
 assert.deepEqual(q.jobs.filter(j=>j.id==='7133.13').map(j=>j.feed),['mdmcps'])
 const tracked=await plan(sources,{records:[]},[],snapshot.records,now,{})
 for(const code of ['7133.13','IFB 219991']){
  assert.ok(snapshot.records.some(p=>p.code===code))
  assert.ok(!tracked.jobs.some(j=>j.id===code))
 }
})
test('count first deliveries once, reject missing evidence and exclude today from streak',()=>{
 const d='2026-12-19',ids=updates.deliveries[d],docs=snapshot.records
 assert.deepEqual(output(d,docs,updates.deliveries).ids,ids.map(e=>e.id))
 assert.ok(ids.length>=6)
 assert.equal(output(d,docs,updates.deliveries).streak,0)
 assert.equal(output('2026-12-20',docs,{[d]:ids,'2026-12-20':ids}).ids.length,0)
 assert.equal(output('2026-12-20',docs,{[d]:ids}).streak,1)
 assert.equal(output('2026-12-21',docs,{[d]:ids}).streak,0)
 assert.equal(output(d,docs,{[d]:[ids[0],ids[0],{...ids[1],revision:'bad'}]}).shortfall,2)
})
test('shared Bonfire rate limit stops this batch and preserves last successful evidence',async()=>{
 const {boardObject}=await import('../src/network.js')
 const original=globalThis.fetch,clock=Date.now
 // Shard 21 also rotates independent county hosts. A rate limit on
 // one Bonfire tenant must defer its peers, never another platform.
 try{
  for(let h=0;h<8;h++){
   const stored=new Map(),attempts=[]
   Date.now=()=>Date.UTC(2026,11,26,h,47)
   const due=slots.filter(b=>b.shard===21&&dueAt(b,h))
   const tenants=due.filter(b=>b.format==='bonfire')
   const independent=due.filter(b=>b.format!=='bonfire')
   assert.ok(tenants.length>=2)
   globalThis.fetch=async url=>{attempts.push(url);return new Response(null,{status:429})}
   await boardObject(new Request('https://boards.internal/21',{method:'POST'}),{
    get:async k=>Array.isArray(k)?new Map():stored.get(k),
    put:async data=>Object.entries(data).forEach(([k,v])=>stored.set(k,v))
   })
   assert.deepEqual(attempts.sort(),[tenants[0],...independent].map(b=>b.url).sort())
   for(const b of due){
    const blocked=tenants.includes(b)&&b!==tenants[0]
    const record=stored.get('board:'+b.key)
    assert.equal(record.failure,blocked?'host cooldown':'HTTP 429')
    assert.equal(record.attempted,blocked?null:new Date(Date.now()).toISOString())
    assert.deepEqual(stored.get('dir:'+b.key),{...boardSeed[b.key],failed:true})
   }
  }
 }finally{globalThis.fetch=original;Date.now=clock}
})

test('matching document changes include replaced Word specifications and exclude neighboring events',async()=>{
 const {eventEvidence}=await import('../src/issuer.js')
 const card=(code,url)=>'<tr><td>'+code+'</td><td><a href="'+url+'">Packet</a></td></tr>'
 const a=card('B27-0301','/art.pdf')
 const signature=s=>eventEvidence('ES-053',s).signature
 assert.equal(signature(a),signature(a+card('B27-0101','/paper.pdf')))
 assert.notEqual(signature(a),signature(a.replace('art','updated')))
 assert.throws(()=>signature(''))
 const ph=ids=>'Header Information B2728648 '+ids.map(n=>`<a href="javascript:downloadFile('${n}');">Form</a>`).join('')+' Copyright'
 const sig=ids=>eventEvidence('ES-055',ph(ids)).signature
 assert.notEqual(sig([1,2,3,4,5]),sig([6,2,3,4,5]))
 assert.throws(()=>sig([1]))
})

test('IonWave follows only public current bids and treats amendments as revisions',async()=>{
 const {refresh}=await import('../src/network.js')
 const b=slots.find(b=>b.key==='iwaliefisd')
 const root='<a href="SourcingEvents.aspx?e=first" aria-label="Awarded Bids"><a href="SourcingEvents.aspx?e=current~1" aria-label="Current Bids">'
 const page='"BidID":"123"<tr>'+['1234 Addendum 2','Plastic bags','ITB','Purchasing','12/11/2026','1/19/2027 02:30:00 PM (ET)'].map(x=>'<td width="25%">'+x+'</td>').join('')+'</tr>'
 const hits=[]
 const r=await refresh(b,null,now,async url=>{hits.push(url);return new Response(url===b.url?root:page,{headers:{etag:'"wrong"'}})})
 assert.deepEqual(hits,[b.url,new URL('SourcingEvents.aspx?e=current~1',b.url).href])
 assert.equal(r.items[0].id,'1234')
 assert.match(r.items[0].rev,/Addendum 2/)
 assert.equal(r.etag,undefined)
 assert.throws(()=>parseBoard(b,page.replace('"123"','null')))
})
test('prefer bulk product listings and reject misleading procurement phrases',async()=>{
 const {fitScore}=await import('../public/trades.js')
 const score=label=>fitScore({label,due:'2027-01-21'},'2026-12-19')
 assert.ok(score('100,000 plastic bags')>score('Plastic bags'))
 assert.ok(score('Plastic bags')>score('Plastic bags mandatory site visit'))
 for(const title of ['Seed blanket purchase agreement','Water bottle filler stations','Uniform formulary'])assert.deepEqual(classify(title),[])
 assert.ok(classify('Plastic drawstring bags').length)
 const q=await plan(combine(slots,Date.parse(now)),{records:[]},[],snapshot.records,now,{})
 assert.ok(!q.jobs.some(j=>/^PA002-27|^B2728648/.test(j.id)))
 // The district event now has a parked screen. Replay the discovery
 // and the subsequent decision independently on the same seed.
 const district=snapshot.records.filter(p=>p.code==='JCPS-8603')
 assert.ok(district.some(p=>p.parked&&p.stage==='Screened out'))
 assert.equal(q.jobs.filter(j=>j.id==='JCPS-8603').length,0)
 const fresh=await plan(combine(slots,Date.parse(now)),{records:[]},[],snapshot.records.filter(p=>!district.includes(p)),now,{})
 assert.deepEqual(fresh.jobs.filter(j=>j.id==='JCPS-8603').map(j=>j.type),['screen'])
})

test('short codes require matching titles and missing issuer rows keep mirror evidence',async()=>{
 const {noticeKey}=await import('../public/notice-key.js')
 const key=t=>noticeKey('2632','TX','2027-01-08',t)
 assert.equal(key('Art and Miscellaneous Supplies'),key('Art and Miscellaneous Supplies (2632)'))
 assert.notEqual(key('Art and Miscellaneous Supplies'),key('Miscellaneous packaging supplies'))
 const item={id:'IW274575',buyer:'Texas agency 696',due:'2026-12-30',label:'Blanket material',kind:'Solicitation',groups:['Institutional textiles'],href:'https://example.org/issuer'}
 const tx={key:'tx',items:[],missing:{items:[{...item,missingSince:now}]},status:'updated'}
 const gc={key:'gc',items:[{...item,state:'TX',href:'https://example.org/mirror'}],status:'updated'}
 const q=await plan([tx,gc],{records:[]},[],[],now,{})
 const jobs=q.jobs.filter(j=>j.id===item.id)
 assert.equal(jobs.length,1)
 assert.equal(jobs[0].type,'missing')
 assert.equal(jobs[0].mirror,gc.items[0].href)
})
test('state listings retain stable issuer links and no per-session download data',()=>{
 const mt=slots.find(b=>b.key==='jgStateOfMontana')
 const sample='<title>StateOfMontana Public Bid Opportunities</title><tr><span>Open</span><a class="btn-link-header" href="https://example.org/?AuthToken=private">Broom Fillers</a><div id="SourcingPublicSite_LABEL_NUMBER"><div class="phx data-row-content">MDT-1</div><div id="SourcingPublicSite_LABEL_CLOSE"><div class="phx data-row-content">1/5/2027, 2:00 PM MST</div></tr>'
 const row=parseBoard(mt,sample).items[0]
 assert.equal(row.href,mt.url)
 assert.equal(row.due,'2027-01-05')
 assert.doesNotMatch(JSON.stringify(row),/AuthToken/)
 assert.throws(()=>parseBoard(mt,sample.replace('1/5/2027','unknown')))
})

test('Arkansas OSP separates response deadlines from awards, contact data and other opening dates',async()=>{
 const {jurisdictionReport}=await import('../src/jurisdictions.js')
 const b=slots.find(x=>x.key==='arosp')
 const url='https://portal.us.bn.cloud.ariba.com/dashboard/public/appext/comsapsbncdiscoveryui#/RfxEvent/preview/1234567890?anId=ANONYMOUS'
 const cells=['publish','SP-27-007-IFB Disposable paper products','private@example.org','12/10/2026','01/14/2027','State of Arkansas','<a href="'+url+'">View</a>','unrelated']
 const html='<table><thead>Successful Bid</thead><tbody>Other</tbody></table><table><thead>Status RFP Name Description Posting Date Response Deadline Department Details</thead><tbody><tr>'+cells.map(x=>'<td>'+x+'</td>').join('')+'</tr></tbody></table>'
 const data=parseBoard(b,html)
 assert.equal(data.read,1)
 assert.equal(data.items[0].due,'2027-01-14')
 assert.equal(data.items[0].href,url)
 assert.equal(data.items[0].id,'SP-27-007-IFB')
 assert.doesNotMatch(JSON.stringify(data),/private|unrelated/)
 for(const change of ['https://example.org/',url+'&session=1',url.replace('ANONYMOUS','user'),url.replace('ariba.com','ariba.com.invalid')])
  assert.throws(()=>parseBoard(b,html.replace(url,change)),/layout/)
 assert.throws(()=>parseBoard(b,html.replace('Response Deadline','Opening Date')))
 assert.throws(()=>parseBoard(b,html.replace('01/14','02/31')))
 assert.equal(boardSeed.arosp.rows.length,8)
 assert.equal(new Set(boardSeed.arosp.rows.map(r=>r[4])).size,8)
 assert.equal(jurisdictionReport([{key:b.key,pages:1,refreshed:0,status:'updated',checked:b.checked}],'AR').states[0].portal.status,'check')
})
test('NY OGS calendar preserves buyer links and distinguishes openings from deadlines',async()=>{
 const b=slots.find(x=>x.key==='nyogs')
 const {jurisdictionReport}=await import('../src/jurisdictions.js')
 const row='<tr><td><a href="/procurement/biddocument/12345BID">Work uniforms</a></td><td>2027-02-01</td><td>12345</td><td>01010</td></tr>'
 const table=body=>'<table><caption>Bid Calendar</caption><tbody><tr><td>Description</td><td>Bid Opening Date</td><td>Bid #</td><td>Group #</td></tr>'+body+'</tbody></table>'
 const extra='<tr><td><a href="https://ogs.ny.gov/ifb-1234">Other services</a></td><td>*Continuous Recruitment*</td><td>1234</td><td>&nbsp;</td></tr>'
 let rows
 const next=parseBoard(b,table(row+extra),false,data=>{rows=data})
 assert.equal(next.read,2)
 assert.equal(next.items.length,1)
 assert.equal(next.items[0].due,null)
 assert.equal(next.items[0].rev,'Bid opening 2027-02-01')
 assert.equal(rows[1].due,null)
 assert.equal(rows[1].rev,'Continuous recruitment')
 assert.equal(rows[0].href,'https://ogs.ny.gov/procurement/biddocument/12345BID')
 for(const bad of [row+row,row.replace('02-01','02-30'),row.replace('12345BID','44444BID'),
    row.replace('/procurement','//example.org/procurement'),row.replace('BID','BID?session=x'),row.replace('2027-02-01','TBD')]){
  assert.throws(()=>parseBoard(b,table(bad)),/layout/)
 }
 assert.throws(()=>parseBoard(b,table(row).replace('Opening','Award')))
 assert.equal(b.limited,true)
 assert.equal(boardSeed.nyogs.rows.length,b.read)
 assert.ok(boardSeed.nyogs.rows.every(r=>!r[3]&&r[4].startsWith('https://ogs.ny.gov/')))
 const [s]=combine([b],Date.parse(b.checked))
 assert.equal(jurisdictionReport([s],'NY').states[0].portal.feeds[0].status,'initial')
})
