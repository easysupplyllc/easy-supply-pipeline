import test from 'node:test'
import assert from 'node:assert/strict'
import {extract,feeds} from '../src/markets.js'
import {runFeed} from '../src/market-store.js'
import {parseBoard} from '../src/boards.js'
import {slots,combine,refresh} from '../src/network.js'
import {noticeChanges} from '../src/review.js'
import {register} from '../src/register.js'
import {retain} from '../src/backlog.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {noticeCSV} from '../public/directory.js'

const now='2027-01-01T00:33:00.000Z'
const f=feeds.find(x=>x.key==='sc'),b=slots.find(x=>x.key==='sc11')
const page=(ads,n=12)=>'<html>'+('<option value="'+n+'-12-31-2026" selected>Field</option>').repeat(4)+ads+'<footer></footer></html>'
const field=(name,value)=>'<div><b>'+name+':</b></div><div class="adata_itm dta15" style="color:#FF0000;">'+value+'</div>'
const ad=(number,time='12:30pm')=>'<div class="adata_itm dta10 dblu"><b>Ad Title:</b></div>Paper bags '+
 'Purchasing Agent/Entity: Test District '+field('Ad Publish Date','December 25, 2026')+
 'Solicitation #: AB-123 Direct Inquiries To: private@example.org '+field('Bid/Submittal Due Date','January 4, 2027 - '+time)+
 'Questions due January 1, 2027 - 9:30am <a href="/printad?a='+number+'">Print Ad</a>'
const parse=ads=>extract(f,page(ads),null,now).items
const source=(items,patch={})=>({key:'sc',status:'updated',items,health:{condition:'current'},checked:now,...patch})
const jobs=async(feeds,projects=[],receipts={})=>(await plan(feeds,{records:[]},[],projects,now,receipts)).jobs
const blocks=(items,patch={})=>[{key:'sc',name:f.name,state:'SC',initial:false,stale:false,...register(items,null,now),...patch}]
const cards=(items,patch)=>prepare({blocks:blocks(items,patch),tracker:[]},new Date(now))
const storage=()=>{const m=new Map();return {get:k=>m.get(k),put:(k,v)=>m.set(k,v)}}

test('SCBO verifies the Eastern edition and rejects partial cards, duplicate routes and invalid dates atomically',async()=>{
 const html=page(ad(1)+ad(2,'2:30pm'))
 const db=storage(),run=(body,at)=>runFeed(db,f,at,async()=>new Response(body))
 const before=await run(html,now)
 assert.equal(before.current.read,2)
 assert.doesNotMatch(JSON.stringify(before.current),/private|Questions/)
 const prior=db.get('directory')
 for(const bad of [html.slice(0,-20),page(ad(1)+ad(1)),html.replace('Ad Title:', 'Headline:'),
  html.replace('12-12-31-2026','11-12-31-2026'),html.replaceAll('12-31-2026','01-01-2027'),
  html.replace('January 4','February 29'),html.replace('12:30pm','13:20pm'),
  html.replace('January 4, 2027','December 23, 2026'),html.replace('Bid/Submittal Due Date','Questions Due'),
  html.replace('href="/printad?a=2','href="https://example.org/printad?a=2')]){
  assert.throws(()=>extract(f,bad,null,now),/incomplete SCBO/)
 }
 const after=await run(html.slice(0,-20),'2027-01-01T01:33:00.000Z')
 assert.equal(after.failure,true)
 assert.deepEqual(after.current,before.current)
 assert.deepEqual(db.get('directory'),prior)
 const recovered=await run(html.replaceAll('12-31-2026','01-01-2027'),'2027-01-01T14:33:00.000Z')
 assert.equal(recovered.failures,0)
 assert.equal(recovered.current.read,2)
})

test('SCBO reused references stay independent in combined pages, retention, directory and screening',async()=>{
 const body=ad(31)+ad(32,'12:01am')
 const sample=parseBoard(b,page(body,11),false,null,now)
 assert.equal(sample.items.length,2)
 const [first,second]=sample.items
 const feed=combine([{...b,...sample,checked:now,attempted:now}],Date.parse(now))[0]
 assert.equal(feed.items.length,2)
 const jobsBoth=await jobs([feed])
 assert.equal(jobsBoth.length,2)
 assert.equal(new Set(jobsBoth.map(x=>x.key)).size,2)
 assert.match(jobsBoth.find(j=>j.href===second.href).note,/12:01 AM/)
 assert.deepEqual(retain(null,sample,{items:[second]},now,'scmore').items.map(r=>r.href),[first.href])
 const main=source(parse(ad(31)))
 for(const pair of [[main,feed],[feed,main]]){
  const visible=await jobs(pair)
  assert.deepEqual(visible.map(j=>j.href).sort(),[first.href,second.href])
  assert.equal(visible.find(j=>j.href===first.href).feed,'sc')
 }
 const merged=cards(sample.items)
 assert.equal(merged.length,2)
 assert.match(noticeCSV(merged),/12:01 AM \(verify zone\)/)
 for(const patch of [{stale:true},{initial:true},{omitted:1},{checked:'2026-12-31T20:00:00.000Z'}])
  assert.ok(cards(sample.items,patch).every(r=>!r.responseTime))
 const p={id:'ES-995',code:first.id,agency:first.buyer,links:[{url:first.href}],due:first.due+'T12:30',stage:'Research hold'}
 const [other]=await jobs([feed],[p])
 assert.equal(other.href,second.href)
 assert.equal(other.type,'screen')
})

test('SCBO time changes renew only the affected screen and never set a verified cutoff',async()=>{
 const original=parse(ad(11)+ad(12))
 const items=parse(ad(11,'1:30pm')+ad(12))
 const changes=noticeChanges(original,items)
 assert.deepEqual(changes.postings,[['AB-123','sc-11']])
 assert.deepEqual(noticeChanges(original.map(r=>({...r,close:undefined})),items).revised,[])
 const prior=await jobs([source(original)])
 const until=Object.fromEntries(prior.map(j=>[j.key,'2027-01-02T20:00:00.000Z']))
 const next=await jobs([source(items,{changes:[{...changes,at:now}]})],[],until)
 assert.equal(next.length,1)
 assert.match(next[0].note,/1:30 PM.*Verify/)
 assert.equal(next[0].clock,undefined)
 assert.equal((await jobs([source(items,{health:{condition:'stale'}})]))[0].note,undefined)
 const p={id:'ES-995',agency:items[0].buyer,code:'AB-123',due:'2027-01-04T12:30',links:[{url:items[0].href}],stage:'Research hold'}
 assert.equal((await jobs([source([original[0]])],[p])).length,0)
 assert.match((await jobs([source([items[0]])],[p]))[0].note,/Check the tracked time/)
})

test('Delaware rejects damaged exports without publishing partial removals or midnight cutoffs',async()=>{
 const de=feeds.find(x=>x.key==='de')
 const stamp=d=>'2027-01-0'+d+'T00:00:00.000'
 const rows=[1,2,3,4,5,6].map(n=>({contractnumber:'TEST-'+n,contracttitle:n===6?'Tote Bags':'Bus service',
  bidurl:{url:'https://mmp.delaware.gov/Bids/Details/'+n},agencycode:'XYZ',opendate:stamp(1),deadlinedate:stamp(4)}))
 const db=storage(),run=(items,at)=>runFeed(db,de,at,async()=>Response.json(items))
 const before=await run(rows,now)
 assert.equal(before.current.read,6)
 assert.equal(before.current.items.length,1)
 assert.equal(before.current.items[0].close,undefined)
 const prior=db.get('directory')
 for(const patch of [{agencycode:null},{contractnumber:''},{contracttitle:' '},{deadlinedate:'2027-02-29T00:00:00.000'},
  {deadlinedate:'2027-01-04T15:00:00.000'},{bidurl:rows[0].bidurl},{opendate:stamp(5)},{bidurl:{url:'https://example.org/'}}]){
  const bad=rows.with(-1,{...rows.at(-1),...patch})
  assert.throws(()=>extract(de,JSON.stringify(bad)),/shape|duplicates/)
 }
 const failed=await run(rows.with(-1,{...rows.at(-1),bidurl:null}),'2027-01-01T01:33:00.000Z')
 assert.equal(failed.failure,true)
 assert.deepEqual(failed.current,before.current)
 assert.deepEqual(db.get('directory'),prior)
})

test('SCBO project deadlines stay on their own cards and reject a mixed edition',()=>{
 const project=slots.find(x=>x.key==='sc3')
 const item='<div class="adata_itm dta10 dblu"><b>Project Name:</b></div>Roof repairs '+
  'Agency/Owner: Test District '+field('Ad Publish Date','December 25, 2026')+
  ' Project Number: ABC-123 # of Bid Copies: 1 '+field('Bid/Submittal Date & Time','January 5, 2027 - 2:15pm')+
  'Project Location: Sample <a href="/printad?a=12345">Print Ad</a>'
 const run=part=>parseBoard(project,page(part,3),true,null,now)
 const [r]=run(item).items
 assert.equal(r.close,'2:15 PM')
 assert.equal(r.id,'SCBO 12345')
 assert.equal(r.due,'2027-01-05')
 assert.throws(()=>run(item+item))
 assert.throws(()=>run(item+ad(1)))
 assert.throws(()=>run(item.replace('Bid/Submittal Date & Time','Resume Meeting')))
})

test('rotating SCBO pages report parser drift and only recover on the requested Eastern edition',async()=>{
 const body=page(ad(20)+ad(21),11)
 const initial=await refresh(b,null,now,async()=>new Response(body))
 const next='2027-01-01T08:33:00.000Z'
 const valid=body.replaceAll('12-31-2026','01-01-2027')
 for(const html of [body,valid.slice(0,-15),valid.replace('January 4','February 30'),valid.replace('a=21','a=20')]){
  let wrote=false
  const held=await refresh(b,initial,next,async()=>new Response(html),()=>{wrote=true})
  assert.equal(held.failure,'layout')
  assert.equal(held.diagnostic.stage,'parser')
  assert.equal(held.checked,now)
  assert.equal(wrote,false)
  assert.deepEqual(held.items,initial.items)
  const restored=await refresh(b,held,'2027-01-01T16:33:00.000Z',async()=>new Response(valid))
  assert.equal(restored.failure,undefined)
  assert.deepEqual(restored.items,initial.items)
 }
})
