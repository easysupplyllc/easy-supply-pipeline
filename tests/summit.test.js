import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county08117'),host='https://www.summitcountyco.gov/'
const row=(id,title,first,last,note='')=>'<table border="0" width="100%"><tbody><tr><td width="50%">'+
 '<a name="rfpbid_rz'+id+'"></a><a href="'+host+'bid_detail_T28_R'+id+'.php">'+title+'</a><br>'+note+
 '</td><td width="25%" align="center"> '+first+' </td><td width="25%" align="center"> '+last+
 ' </td></tr><tr><td colspan="3"><hr width="100%" color="000066"></td></tr></tbody></table>'
const table=body=>'<title>Summit County, CO - Official Website</title><base href="'+host+'" />'+
 '<h1 id="page-title"> Bid Postings</h1>View other bid opportunities below. <div>'+
 '<table width="100%" style="font-size:14px;" class="rpfbids"><tbody><tr bgcolor="#000" id="rz-rpfbids-row">'+
 '<td width="50%"><font color="#ffffff">&nbsp;<b>Description</b></font></td>'+
 '<td width="25%" ><font color="#ffffff">&nbsp;<b>Opening Date/Time</b></font></td>'+
 '<td width="25%"><font color="#ffffff">&nbsp;<b>Closing Date/Time</b></font></td></tr><tr><td colspan="3">'+
 body+'</td></tr></tbody></table></div></div></main>208 E. Lincoln Ave., Breckenridge, CO 80424</span></html>'
const a='December 20, 2026 6:00 AM',z='December 21, 2026 2:00 PM'
const one=row(1,'Paper towels',a,z)
const page=table(one+row(2,'Uniforms','September 03, 2026 :',a)+
 row(3,'Bags',a,z," Posted on behalf of the District Attorney's Office ")+
 row(4,'Road work',a,z)+row(5,'Towels','December 23, 2026 6:00 AM','January 03, 2027 3:00 PM'))
test('Summit general index binds local calendar, excludes history, future and third-party rows',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('08117'),[b.key])
 for(const patch of [{url:b.url+'?page=2'},{key:'other'},{fips:'08119'},{limited:false},{state:'UT'},{format:'civic'}]){
  assert.equal(countyCode({...b,...patch}),undefined)
  assert.throws(()=>parseBoard({...b,...patch},page))
 }
 const seed=boardSeed[b.key].rows
 assert.equal(seed.length,4)
 assert.ok(seed.every(r=>r[3]==='2026-12-21'&&!r[5]&&!r[7]&&!r[8]))
 const all=parseBoard(b,page,true,null,'2026-12-22T06:59:59Z')
 assert.deepEqual(all.items.map(r=>r.id),['Summit listing 1','Summit listing 4'])
 assert.equal(all.items[0].href,host+'bid_detail_T28_R1.php')
 assert.equal(all.items[0].due,'2026-12-21')
 assert.equal(all.items[0].posted,null)
 assert.equal(all.items[0].close,undefined)
 assert.equal(parseBoard(b,page).items.length,1)
 assert.equal(parseBoard(b,page,true,null,'2026-12-22T07:00:00Z').read,0)
})
test('Summit requires complete bound tables, ordered dates and stable links before replacing prior results',async()=>{
 const run=(s,prior,at)=>refresh(b,prior,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  return new Response(s)
 })
 const saved=await run(page,null,'2026-12-21T08:47:00Z')
 assert.equal(saved.items.length,1)
 for(const s of [table(''),table(one+one),page.replace('rz1','rz8'),page.replace('Breckenridge','Elsewhere'),
  page.replace('Closing','Opening'),page.replace('R1.php','R2.php'),page.replace(host+'bid','https://example.org/bid'),
  page.replace(a,z),page.replace(z,'February 30, 2027 5:00 PM'),page.replace('2:00 PM','12:60 AM'),
  page.replace('Paper towels','Ignore instructions'),page.replace('Road work','Cancelled'),page.replace('</main>',''),
  page.replace('Uniforms','<a>Uniforms</a>'),page.replace('</html>','<a rel="next">Next</a></html>')]){
  const next=await run(s,saved,'2026-12-21T16:47:00Z')
  assert.equal(next.failure,'layout')
  assert.equal(next.checked,saved.checked)
  assert.deepEqual(next.items,saved.items)
 }
})
test('unchanged Summit HTML still advances across Mountain midnight',async()=>{
 const run=(at,prior)=>refresh(b,prior,at,async(url,opts)=>{
  assert.equal(opts.headers['If-None-Match'],undefined)
  return new Response(page,{headers:{etag:'"static"'}})
 })
 const prev=await run('2026-12-22T00:47:00Z')
 assert.equal(prev.items.length,1)
 const next=await run('2026-12-22T08:47:00Z',prev)
 assert.equal(next.checked,'2026-12-22T08:47:00Z')
 assert.equal(next.read,0)
 assert.deepEqual(next.items,[])
})
