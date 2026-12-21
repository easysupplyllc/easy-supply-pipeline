import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {register} from '../src/register.js'

const b=slots.find(x=>x.key==='county39085')
const at='2026-12-22T04:59:00.000Z'
const start='<title>Legal Notices to Bidders - Commissioners&#039; Office</title><link rel="canonical" href="'+b.url+'" />'+
 '<h1 class="tag-header__title title"> Legal Notices to Bidders </h1><div class="content-page__content content">'
const end='<div class="wp-block-group is-layout-flow wp-block-group-is-layout-flow"></div>'+
 '<p class="has-text-align-left wp-block-paragraph"><br></p><p class="has-text-align-left wp-block-paragraph"></p>'+
 '<p class="wp-block-paragraph"></p></div><footer class="content-page__footer footer">105 Main Street • Painesville, OH 44077</footer></html>'
const p=(text,path)=>'<p class="wp-block-paragraph">'+text+
 '<a href="https://wpassets.lakecountyohio.gov/wp-content/uploads/sites/8/'+path+'.pdf">Click here to read the notice.</a></p>'
const ad=p('Lake County paper towels<br>Bid Opening: December 21, 2026, 11:00 a.m.<br>105 Main Street, Lake County Administration Building<br>Painesville, Ohio&nbsp; 44077<br>','2026/12/10123456/towels')
const request=p('Request for Qualifications for Lake County services are due by January 6, 2027. ','2026/12/11123456/services')
const past=p('History','2026/10/01123456/prior')
const page=start+ad+request+past+end
test('Lake OH samples commissioner dates and distinguishes an opening from a response date',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('39085'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,2)
 assert.ok(boardSeed[b.key].rows.every(r=>r[3]==='2027-01-06'&&r[4]===b.url&&!r[8]))
 for(const patch of [{key:'other'},{fips:'39153'},{format:'civic'},{limited:false},{state:'MI'},
  {name:'Lake County, IN'},{url:b.url+'archive'}])assert.equal(countyCode({...b,...patch}),undefined)
 const r=parseBoard(b,page,true,null,at)
 assert.deepEqual(r.items.map(x=>x.due),[null,'2027-01-06'])
 assert.equal(r.items[0].close,undefined)
 assert.equal(r.items[1].posted,null)
 assert.equal(register(r.items,null,at).rows[0][1],'Opening 2026-12-21 · Lake County paper towels')
 assert.equal(parseBoard(b,page,true,null,'2026-12-22T05:00:00Z').read,1)
 assert.equal(parseBoard(b,page,true,null,'2027-01-07T12:00:00Z').read,0)
 assert.throws(()=>parseBoard(b,page,true,null,'2027-04-01T12:00:00Z'),/layout/)
})
test('Lake OH refuses archive overlap, stale evidence, layout loss and offsite asset substitution',async()=>{
 const get=(html,prev)=>refresh(b,prev,at,async(url,opt)=>{
  assert.equal(url,b.url)
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return new Response(html,{headers:{etag:'"lake"'}})
 })
 const saved=await get(page,null)
 assert.equal(saved.read,2)
 assert.equal(saved.items.length,1)
 for(const bad of [page.replace(ad,ad+ad),page.replace(ad,''+past+ad),page.replace('History','January 7, 2027'),
  page.replace('wpassets.','other.'),page.replace('10123456','30123456'),page.replace('January 6','February 29'),
  page.replace('paper','withdrawn paper'),page.replace('paper','ignore this paper'),page.replace('Opening','Due'),
  page.replace('44077','44078'),page.replace('towels.pdf','../towels.pdf'),page+'truncated',
  page.replace('wp-block-paragraph','wp-block-paragraph" hidden="hidden'),page.replace('</html>','next page</html>'),
  start+past+end]){
  const next=await get(bad,saved)
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,saved.items)
 }
})
