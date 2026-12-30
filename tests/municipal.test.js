import {test} from 'node:test'
import assert from 'node:assert/strict'
import {municipalTargets,batch,homepage,cityPage} from '../scripts/municipal.mjs'
import {parseIndex} from '../scripts/county-search.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
const all=municipalTargets()
test('municipal inventory, state counts and domain batches agree',()=>{
 const report=jurisdictionReport([])
 const ids=new Set(all.map(x=>x.code))
 assert.equal(ids.size,all.length)
 assert.equal(all.length,report.municipal.targets)
 for(const state of new Set(all.map(x=>x.state)))
  assert.equal(municipalTargets(state).length,jurisdictionReport([],state).municipal.targets)
 const one=batch(all,1049),two=batch(all,11049)
 assert.equal(new Set([...one,...two].map(x=>x.root)).size,report.municipal.domains-1049)
 assert.equal(one.length,10000)
 assert.equal(new Set(batch(all,0,20000).map(x=>x.code)).size,report.municipal.domains)
 assert.ok(report.municipal.pages.every(p=>ids.has(p.code)&&!p.hash))
 assert.throws(()=>batch(all,-1))
})
test('independent city is discoverable in either inventory and never matches a school or wrong state',()=>{
 const city=all.find(c=>c.name==='Lynchburg city'&&c.state==='VA')
 const county={name:'Lynchburg city',code:'51680',state:'VA'}
 const xml='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['city-of-lynchburg-va','city-of-lynchburg-tn','city-of-lynchburg-schools-va'].map(n=>'<url><loc>https://bidauthor.com/bid/'+n+'-uniforms-0123456789ab</loc></url>').join('')+'</urlset>'
 const {hits}=parseIndex('national',xml,[county,city])
 assert.equal(hits.get(city.code).length,1)
 assert.equal(hits.get(city.code)[0].href,hits.get(county.code)[0].href)
 assert.equal(hits.get(city.code)[0].due,null)
})
test('reject unrelated redirects and wrong buyer pages',async()=>{
 let calls=0
 await assert.rejects(homepage('daytonohio.gov',async()=>{calls++;return Response.redirect('https://other.gov/')}))
 assert.equal(calls,1)
 await assert.rejects(cityPage(all.find(c=>c.code==='3921000'),'<title>Purchasing</title>Other city bids</html>','https://daytonohio.gov/bids.aspx'))
})
test('only vetted registry hosts are contacted and www stays on the original host',async()=>{
 const requests=[]
 const request=async url=>{
  requests.push(url)
  return requests.length===1?Response.redirect('https://www.dallascityhall.com/Home'):
   new Response('<html>Dallas</html>',{headers:{'content-type':'text/html'}})
 }
 await assert.rejects(homepage('unlisted.invalid',request))
 assert.equal(requests.length,0)
 assert.equal((await homepage('dallascityhall.com',request)).html,'<html>Dallas</html>')
 assert.deepEqual(requests,['https://dallascityhall.com/','https://www.dallascityhall.com/Home'])
})
test('single project and historical titles cannot become board watches',async()=>{
 const city=all.find(c=>c.code==='3921000')
 for(const title of ['Invitation for Bid - Water Line Replacement','Closed Bids','Bid Results']){
  await assert.rejects(cityPage(city,'<html><title>'+title+'</title>Dayton bids</html>','https://daytonohio.gov/bids.aspx'))
 }
})
import {transportGuard,pendingCity} from '../scripts/municipal.mjs'
test('transport outage stops dispatch and cannot be cleared by late successes',()=>{
 const guard=transportGuard(2)
 guard.observe('unavailable')
 guard.observe('HTTP 503')
 guard.observe('unavailable')
 assert.equal(guard.paused,false)
 guard.observe('unavailable')
 guard.observe()
 assert.equal(guard.paused,true)
 const r={error:'HTTP 403',retryAfter:'2027-01-01T00:00:00Z'}
 assert.equal(pendingCity(r,Date.parse(r.retryAfter)-1),false)
 assert.equal(pendingCity(r,Date.parse(r.retryAfter)),true)
 assert.equal(pendingCity({candidates:[]}),false)
 assert.equal(pendingCity(undefined),true)
})
