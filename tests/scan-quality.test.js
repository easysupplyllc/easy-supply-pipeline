import test from 'node:test'
import assert from 'node:assert/strict'
import {advance,scanRequest,listings,mergeLeads,researchLinks} from '../src/nationwide.js'
const board={county:'Lake County',url:'https://example.gov/bids'}
const parse=body=>listings(board,'<html>Lake County Procurement '+body+'</html>').map(r=>r.due)
test('explicit cutoff labels, calendar validation and conservative table mapping',()=>{
 assert.deepEqual(parse(`<p>Trash bags due Tuesday, January 12, 2027 at noon</p>
 <li>Uniforms deadline 2027-01-13</li><p>Paper towels questions due Jan 14, 2027</p>
 <p>T-shirts opening 1/5/2027</p><p>T-shirts closes February 29, 2027</p>
 <p>Trash bags due Jan 3, 2027 or Jan 6, 2027</p>
 <table><tr><th>Title</th><th>Posted</th><th>Bid Due Date</th></tr>
 <tr><td>Paper towels</td><td>12/1/2026</td><td>Jan. 21, 2027</td></tr>
 <tr><td colspan="2">Trash bags</td><td>1/9/2027</td></tr></table>
 <table><tr><th>Item</th><th>Question Deadline</th></tr>
 <tr><td>Trash bags</td><td>1/5/2027</td></tr></table>`),['2027-01-12','2027-01-13','2027-01-21'])
})
const item={title:'Cooling Towels',href:board.url,id:'RFQ 27-321213',buyer:'Lake County, FL',state:'FL',due:'2027-01-12',source:'Buyer board',stale:false}
test('changed links, distinct lots, conflicting dates, shared boards and irrelevant products',()=>{
 const rows=mergeLeads([item,{...item,due:'2027-01-05',title:'Cooling Towels (RFQ 27-321213)',source:'Index'},
 {...item,id:'27455'},{...item,id:'',title:'Lead Wool Blankets'}],[{...item,href:item.href+'/old'}],'2026-12-30',[])
 assert.equal(rows.length,3)
 assert.equal(rows.filter(r=>r.dateConflict).length,2)
 assert.equal(rows.filter(r=>r.fresh).length,1)
 assert.equal(mergeLeads([{...item,id:'',title:'Paper towels'}],[{...item,id:''}],'2026-12-30',[])[0].fresh,true)
})
test('research is deduplicated, link checked and kept separate from dated leads',()=>{
 const r={...item,buyer:{name:'Lake County',state:'FL'}}
 assert.equal(researchLinks([r,r,{...r,href:'javascript:alert(1)'}],[],[],[]).length,1)
 assert.equal(researchLinks([r],[],[],[item]).length,0)
})
test('resume final scan stage with a missed board and publish separate research without inflating new',async()=>{
 const map=new Map()
 const store={get:k=>Array.isArray(k)?new Map(k.map(x=>[x,map.get(x)])):structuredClone(map.get(k)),
 put:(k,v)=>typeof k==='string'?map.set(k,v):Object.entries(k).forEach(([x,y])=>map.set(x,y))}
 const put=(k,v)=>{map.set(k,1);map.set(k+':0',JSON.stringify(v))}
 map.set('scan',{stage:5,running:true,counts:{undated:1,missed:1},issues:['local boards']})
 put('last',{leads:[{...item,due:'2099-01-01',board:board.url},{...item,id:'12345',board:board.url+'/other',due:'2099-01-01'}]})
 put('misses',[board.url])
 put('county',{products:[{...item,href:'https://example.org/undated',buyer:{name:'Lake',state:'FL'}}]})
 put('parsed',[]);put('local',[]);put('base',{leads:[],excluded:[]})
 await advance(store,{})
 const result=await (await scanRequest(store,false)).json()
 assert.equal(result.failed,false)
 assert.equal(result.counts.new,0)
 assert.equal(result.research.length,1)
 assert.equal(result.leads.length,1)
 assert.ok(result.leads[0].stale)
})
