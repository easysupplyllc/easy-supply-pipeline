import {test} from 'node:test'
import assert from 'node:assert/strict'
import {eventEvidence,inspectPage,pages} from '../src/issuer.js'
import {targets,requiresReview} from '../src/market-watch.js'
import {snapshot} from '../src/pipeline.js'
import {noticeChanges,review} from '../src/review.js'
import {extract,feeds} from '../src/markets.js'
import {virginia,vaLink} from '../src/opportunities.js'
import seed from '../src/market-start.json' with {type:'json'}
const when='2026-12-19T19:00:00.000Z'
const now=Date.parse(when)
const issuer='ES-017'
const doc={id:issuer,kind:'listing',url:pages[issuer],revision:'reviewed'}
const orig='<li><a href="/ITB27018Branded.pdf">Branded Promotional Products and Services</a></li>'
const qa='<li><a href="/QAITB27018.pdf"><em>Q&amp;A Response</em></a></li>'
const next='<li><a href="/QAITB27017.pdf">Q&amp;A Response</a></li>'
const mock=body=>async()=>new Response(body)
test('new sibling Q&A is sticky, unrelated event is ignored, lost listing holds',async()=>{
 const a=await inspectPage(doc,null,when,mock(orig))
 const b=await inspectPage(doc,a,when,mock(orig+qa+next))
 assert.equal(a.failed,false)
 assert.deepEqual(b.added,['/QAITB27018.pdf'])
 assert.equal(b.changed,when)
 const c=await inspectPage(doc,b,when,mock(orig+qa))
 assert.equal(c.hash,b.hash)
 assert.ok(requiresReview(c,now))
 const d=await inspectPage(doc,c,when,mock(next))
 assert.equal(d.failed,true);assert.equal(d.hash,b.hash)
 assert.ok(requiresReview(d,now));assert.equal(requiresReview(a,now),false)
 assert.ok(requiresReview(a,now+4*3600000))
 assert.ok(requiresReview(null,now))
})
test('an unrelated MATA addendum cannot reopen the uniform case',()=>{
 const a='<p><a href="/RFP_010827AB_Uniform.pdf">Uniforms</a></p>'
 const b='<p><a href="/Addendum_010427AF.pdf">Addendum trolley</a></p>'
 assert.deepEqual(eventEvidence('ES-026',a+b),eventEvidence('ES-026',a))
})
test('exclude old Q&A and include the current amended schedule',()=>{
 const active=targets(snapshot.records,[],when.slice(0,10))
 assert.ok(active.some(r=>r.url.endsWith('/QAITB27018.pdf')))
 assert.ok(!active.some(r=>r.url.includes('/2021/')))
 assert.ok(!active.some(r=>r.id==='ES-011'))
})
test('VA prices require matching totals, bounded prices and ordered status. Free text omitted',()=>{
 const good={'NIGP_#':'03778','Order_#':'P1',Order_Line_Number:'7',Entity_Description:'Example University',Item_Description:'Tote bags. Freight additional. contact@example.org',Quantity_Ordered:'2000',Unit_Price:'6',Unit_of_Measure:'EA',Line_Total:'12000',Order_Status:'Ordered',Ordered_Date:'2026-10-01'}
 const records=[good,{...good,Line_Total:'11999'},{...good,Order_Status:'Amended'},{...good,Unit_Price:'30380',Line_Total:'60760000'}]
 const result=virginia(JSON.stringify({result:{records}}))
 assert.equal(result.qualified,1);assert.equal(result.items[0].freight,'Extra freight')
 assert.equal(result.items[0].label,'Tote bags')
 assert.doesNotMatch(JSON.stringify(result),/@/)
 assert.deepEqual(JSON.parse(new URL(vaLink(result.items[0])).searchParams.get('filters')),{'Order_#':'P1',Order_Line_Number:'7'})
})
test('classify active notices, ignore industrial totes, retain amended events',()=>{
 const r={rampid:'123',title:'Fiberglass tote',stagename:'Open',bidpost:'2026-12-18T22:00:00.000',closedate:'2027-01-03T01:00:00.000',department:'Example',url:{url:'https://www.rampla.org/s/opportunity-details?id=ABC'}}
 const a=extract(feeds.find(f=>f.key==='la'),JSON.stringify([r,{...r,rampid:'124',stagename:'Amended',title:'Tote bags'}]))
 assert.equal(a.items.length,1);assert.equal(a.items[0].due,'2027-01-02')
 assert.equal(seed.ia.items[0].due,'2026-12-29')
})
test('separate duplicates, past dates, unavailable feeds and repeat order days',()=>{
 const i={id:'X123',buyer:'A',kind:'Solicitation',groups:['Promotional goods'],due:'2026-12-30'}
 const j={...i,id:'X124',due:'2026-10-01'}
 const k={...i,id:'X125'}
 const p={kind:'Purchase',buyer:'VA',label:'Totes',id:'1',posted:'2026-09-01'}
 const data=[{key:'ia',status:'updated',read:4,items:[i,i,j,k]},{key:'ny',status:'failed',items:[k]},{key:'va',status:'updated',items:[p,{...p,id:'2'}]}]
 const get=()=>review(data,[{id:'ES-501',code:'X123',stage:'Screened out'}],when,'2026-12-19','2027-06-17',[])
 const a=get()
 assert.equal(a.past,1);assert.equal(a.screened,1);assert.equal(a.queue.length,1)
 assert.equal(a.known.length,1);assert.equal(a.unavailable,1);assert.equal(a.repeated.length,0)
 data[2].items.push({...p,id:'3',posted:'2026-09-02'})
 assert.equal(get().repeated[0].days,2)
 assert.deepEqual(noticeChanges([i,j],[{...i,due:'2027-01-01'},k]),{added:['X125'],revised:['X123'],removed:['X124']})
})
