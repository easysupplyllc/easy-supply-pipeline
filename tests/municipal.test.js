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
 const one=batch(all),two=batch(all,1000)
 assert.equal(new Set([...one,...two].map(x=>x.root)).size,2000)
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
