import {test} from 'node:test'
import assert from 'node:assert/strict'
import {jurisdictionReport,countyFeeds,countyCode} from '../src/jurisdictions.js'
import counties from '../src/counties.json' with {type:'json'}
import {slots} from '../src/network.js'
import worker from '../src/worker.js'

test('Census denominator and direct source mappings have distinct scopes',()=>{
 const states=Object.keys(counties)
 const all=Object.values(counties).flat()
 assert.equal(states.length,51)
 assert.equal(new Set(all.map(([code])=>code)).size,3144)
 assert.equal(all.length,3144)
 assert.equal(counties.CT.length,9)
 for(const b of slots){
  const id=countyCode(b)
  if(id)assert.ok(counties[b.state]?.some(([code])=>code===id),b.key)
 }
 assert.ok(countyFeeds.size>=293)
 assert.equal(countyCode({format:'civic',name:'Franklin, VA',state:'VA'}),'51620')
 assert.equal(countyCode({format:'civic',name:'Franklin County, VA',state:'VA'}),'51067')
 assert.equal(countyCode({format:'civic',name:'Orange County, NC',state:'NC'}),'37135')
 assert.equal(countyCode({format:'civic',name:'Montgomery County Schools',state:'MD'}),undefined)
 assert.equal(countyCode({format:'gc',name:'Clay County, MO',state:'MO'}),undefined)
 assert.equal(countyCode({format:'civic',name:'James City County Housing Portal, VA',state:'VA'}),undefined)
})
test('distinguish sampled scope, failed, initial, current and unconnected sources',()=>{
 const checked='2026-12-19T22:00:00Z'
 const data=jurisdictionReport([
  {key:'tx',status:'updated',pages:40,refreshed:39,limited:true,checked},
  {key:'mdopen',status:'failed',checked},
  {key:'sc',status:'updated',limited:true,checked},
  {key:'mdmcps',status:'updated',checked}
 ])
 assert.equal(data.totals.states,50)
 assert.equal(data.totals.areas,3144)
 assert.equal(data.totals.currentStatePortals,1)
 assert.equal(data.totals.currentDirect,0)
 assert.equal(data.states.find(x=>x.state==='TX').portal.status,'check')
 assert.equal(data.states.find(x=>x.state==='MD').portal.status,'gap')
 assert.equal(data.states.find(x=>x.state==='DC').portal,null)
 const md=jurisdictionReport([{key:'mdopen',status:'updated',checked}],'MD')
 assert.equal(md.states[0].counties.find(x=>x.code==='24031').status,'current')
 assert.equal(md.totals.currentDirect,1)
})
test('geography GET fails closed on storage loss and invalid state',async()=>{
 const get=query=>worker.fetch(new Request('https://example.org/api/jurisdictions'+query),{PUBLIC_READ_ONLY:'true'})
 assert.equal((await get('?state=XX')).status,400)
 assert.equal((await get('?state=__proto__')).status,400)
 const data=await (await get('?state=va')).json()
 assert.equal(data.totals.areas,133)
 assert.equal(data.totals.currentDirect,0)
 assert.ok(data.states[0].check>0)
 assert.ok(data.states[0].gaps>0)
})
