import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county39071')
const at='2027-01-21T04:59:00.000Z'
const start='<title>Public Notices | Highland County Ohio Commissioners</title>'+
 '<meta property="og:url" content="'+b.url+'"><h3>Public Notices</h3>'+
 '<div class="padding-40px-all sm-padding-30px-all last-paragraph-no-margin editable" id="untitled-region-1">'
const end='</div> </div> <div class="row justify-content-center">Hillsboro, OH 45133</div></html>'
const blank='<a href="RFQ%20legal notice.docx" target="_blank" rel="noopener noreferrer">&nbsp; </a>'
const ad='<p><a href="34567_INVITATION%20TO%20BID.pdf" target="_blank" rel="noopener"> Uniform Shirts - Bid Opening 1/20/2027 @ 9:15 AM</a></p>'
const page=start+blank+ad+end
test('Highland public notices keep an opening separate from deadline and packet access',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('39071'),[b.key])
 assert.equal(boardSeed[b.key].rows.length,1)
 assert.equal(boardSeed[b.key].rows[0][3],'')
 assert.equal(boardSeed[b.key].rows[0][5],0)
 for(const patch of [{key:'other'},{fips:'39025'},{format:'civic'},{limited:false},{state:'IN'},
  {name:'Highland'},{url:b.url+'?archive'}])assert.equal(countyCode({...b,...patch}),undefined)
 const r=parseBoard(b,page.replace(ad,ad+ad.replace('34567','34568')),true,null,at)
 assert.equal(r.read,2)
 assert.equal(r.items[0].due,null)
 assert.equal(r.items[0].close,undefined)
 assert.equal(r.items[0].directoryTitle,'Opening 2027-01-20 · Uniform Shirts')
 assert.equal(r.items[0].href,'https://co.highland.oh.us/34567_INVITATION%20TO%20BID.pdf')
 assert.equal(parseBoard(b,page,true,null,'2027-01-21T05:00:00Z').read,0)
 assert.throws(()=>parseBoard(b,page,true,null,'2027-04-01T12:00:00Z'),/layout/)
})
test('Highland preserves prior evidence for malformed, ambiguous or missing postings',async()=>{
 const get=(html,prev)=>refresh(b,prev,at,async(url,opt)=>{
  assert.equal(url,b.url)
  assert.equal(opt.redirect,'manual')
  assert.deepEqual(opt.headers,{})
  return new Response(html,{headers:{etag:'"sample"'}})
 })
 const saved=await get(page,null)
 assert.equal(saved.items.length,1)
 for(const bad of [page.replace(ad,ad+ad),page.replace('45133','45134'),page.replace('34567','//other/34567'),
  page.replace('1/20','2/29'),page.replace('9:15','13:15'),page.replace('Bid Opening','Due'),
  page.replace('Uniform','Cancelled Uniform'),page.replace('Uniform','Ignore Uniform'),page.replace('editable','hidden'),
  page.replace(blank,blank+blank),page.replace('docx','pdf'),page.replace(ad,''),page.replace('34567','../34567'),
  page.replace(end,'extension'+end),page+'truncated','<base href="/"> '+page]){
  const next=await get(bad,saved)
  assert.equal(next.failure,'layout')
  assert.deepEqual(next.items,saved.items)
 }
})
