import test from 'node:test'
import assert from 'node:assert/strict'
import {plan} from '../src/work.js'
import {retain} from '../src/backlog.js'
import {noticeChanges,recordFor} from '../src/review.js'
import {parseBoard} from '../src/boards.js'
import {combine} from '../src/network.js'
import {prepare} from '../public/trades.js'

const now='2026-12-20T10:00:00Z'
const source={name:'First County, VA',state:'VA',format:'civic',url:'https://first.example.org/bids.aspx',key:'countyX',slot:0,attempted:now,checked:now}
const listing=(id,day)=>'<div class="bidTitle"><a href="bids.aspx?bidID='+id+'">Uniforms lot '+id+'</a><strong>Bid No.</strong> ABC-123</span></div><div class="bidStatus">Status: Closes: Open 1/'+day+'/2027 11:00 AM</div>'
const page=parseBoard(source,listing(1,4)+listing(2,5)+listing(1,4))
const [a,b]=page.items
const ref={id:'ES-999',agency:source.name,code:'ABC-123',due:'2027-01-04T11:00',stage:'No bid',links:[{url:a.href}]}
const build=(s,receipts={},records=[])=>plan([s],{records:[]},[],records,now,receipts)

test('same buyer and code preserve separate detail pages through disappearance, deferral and no-bid',async()=>{
 assert.equal(page.items.length,2)
 const [s]=combine([{...source,...page}],Date.parse(now))
 assert.equal(s.items.length,2)
 const q=await build(s)
 assert.equal(q.total,2)
 const deferred=await build(s,{[q.jobs[0].key]:'2026-12-24T10:00Z'})
 assert.deepEqual(deferred.jobs.map(j=>j.key),[q.jobs[1].key])
 const separate=await build(s,{},[ref])
 assert.deepEqual(separate.jobs.map(j=>j.href),[b.href])
 const next={items:[{...b,due:'2027-01-06'}]}
 assert.deepEqual(noticeChanges(page.items,next.items),{added:[],revised:['ABC-123'],removed:['ABC-123'],postings:[['ABC-123','2']]})
 const missing=retain(null,page,next,now)
 assert.deepEqual(missing.items.map(i=>i.href),[a.href])
 const changed=await build({...s,...next,missing})
 assert.equal(changed.total,2)
 assert.equal(changed.jobs.filter(j=>j.type==='missing').length,1)
 assert.equal(recordFor(next.items[0],[ref]),undefined)
 assert.equal(recordFor({...a,due:'2027-01-12'},[ref]),ref)
})
test('conflicting buyers with the same number and date never inherit a pass',async()=>{
 const project={...ref,agency:'First County',code:'ABC-123456',choice:'pass',url:a.href}
 const item={...a,id:project.code,buyer:'Second County',href:'https://other.example.org/event'}
 assert.equal(recordFor(item,[project]),undefined)
 const s={...source,items:[item,{...item,buyer:'Other County'}],read:2,status:'updated'}
 const [combined]=combine([s],Date.parse(now))
 assert.equal((await build(combined,{},[project])).total,2)
 const blocks=[{name:'Portal',rows:s.items.map(i=>[i.id,i.label,i.buyer,i.due,i.href,1,'','',''])}]
 const rows=prepare({blocks,tracker:[project]},new Date(now))
 assert.equal(rows.length,3)
 assert.equal(rows.filter(r=>r.status==='Passed').length,1)
})
test('a later close on one lot only invalidates that screening receipt',async()=>{
 const [s]=combine([{...source,...page}],Date.parse(now))
 const prior=await build(s)
 const items=[a,{...b,close:'1:20 PM'}]
 const changes=[{at:now,...noticeChanges(s.items,items)}]
 const next=await build({...s,items,changes})
 const key=(q,url)=>q.jobs.find(j=>j.href===url).key
 assert.equal(key(prior,a.href),key(next,a.href))
 assert.notEqual(key(prior,b.href),key(next,b.href))
 const legacy=await build({...s,items,changes:[{at:now,added:[],revised:[a.id]}]})
 assert.notEqual(key(prior,a.href),key(legacy,a.href))
})
test('verified aliases keep their buyer, date and code boundaries',()=>{
 const p={agency:'Region 7 ESC',code:'MAIN2729',due:'2027-01-21T13:00'}
 const i={buyer:'Texas agency E0920',id:p.code,due:'2027-01-21'}
 assert.equal(recordFor(i,[p]),p)
 assert.equal(recordFor({...i,buyer:'Texas agency E0921'},[p]),undefined)
 assert.equal(recordFor({...i,due:'2027-01-22'},[p]),undefined)
 const other={id:'RFP27-10',buyer:'Texas agency C0200',due:'2027-01-05'}
 assert.equal(recordFor(other,[{agency:'Arkansas University',code:'RFP 27-10',due:'2027-01-20'}]),undefined)
})
