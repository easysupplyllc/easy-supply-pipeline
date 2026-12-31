import test from 'node:test'
import assert from 'node:assert/strict'
import {scanRequest,advance,mergeLeads,listings} from '../src/nationwide.js'
import worker from '../src/worker.js'
test('only a same-origin explicit scan may start work; refreshes share a job',async()=>{
 const url='https://easysupply.win/api/nationwide'
 for(const headers of [{},{Origin:'https://elsewhere.org','X-Easy-Scan':'1'},{Origin:'https://easysupply.win'}])
  assert.equal((await worker.fetch(new Request(url,{method:'POST',headers}),{})).status,403)
 const map=new Map(),alarms=[]
 const store={get:k=>structuredClone(map.get(k)),put:(k,v)=>map.set(k,v),setAlarm:t=>alarms.push(t)}
 const read=async start=>(await scanRequest(store,start)).json()
 const idle=await read(false)
 assert.equal(alarms.length,0)
 assert.equal(idle.targets.states,50)
 assert.ok(idle.targets.counties>=3000&&idle.targets.cities>=19000)
 assert.ok((await read(true)).running)
 await read(true)
 assert.equal(alarms.length,1)
 await advance(store,{},()=>{throw Error()})
 assert.ok((await read(true)).failed)
 assert.equal(alarms.length,1)
})
test('explicit deadlines only; unique titles can share one board; exclude holds, repeats, tracked and expired',()=>{
 const b={county:'Smith County',url:'https://example.gov/bids'}
 const rows=listings(b,'<html>Smith County bids<ul><li>Paper towels due 1/10/2027</li><li>Trash bags due 1/10/2027</li><li>T-shirts opening 1/3/2027</li><li>Uniforms due 2/31/2027</li></ul></html>').map(r=>({...r,buyer:b.county}))
 assert.equal(rows.length,2)
 const leads=mergeLeads([...rows,...rows,{...rows[0],id:'Doc2481857578'},{...rows[1],due:'2020-01-01'},{...rows[0],title:'Bags',id:'123456'}],[],'2027-01-01',[{agency:b.county,code:'123456'}])
 assert.equal(leads.length,2)
 assert.ok(mergeLeads(rows,leads,'2027-01-01',[]).every(r=>!r.fresh))
})
test('cross-portal number prefixes merge without crossing state lines',()=>{
 const a={buyer:'Lynchburg city, VA',id:'132154',title:'2027-028 Lfd Uniforms and Online Ordering System',due:'2027-01-05',source:'Index',href:'https://example.org/bid'}
 const b={...a,buyer:'Lynchburg, VA',id:'2027-028',title:'LFD UNIFORMS AND ONLINE ORDERING SYSTEM',source:'City',href:'https://example.gov/bid'}
 assert.equal(mergeLeads([a,b,{...b,href:b.href+'2',buyer:'Lynchburg, TN'}],[],'2026-12-31',[]).length,2)
})
