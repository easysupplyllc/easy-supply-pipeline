import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county24027')
const at='2027-01-28T04:59:00.000Z'
const page='<title>Current Solicitations | Howard County</title><link rel="canonical" href="'+b.url+'" />'+
 '<div class="paragraph--accordion__container" id="current-solicitations"> <h2 class="paragraph--accordion__title"> Current Solicitations </h2> '+
 '<div class="paragraph--accordion__items"> '+
 '<div class="accordion accordion--collapsed accordion-item paragraph paragraph--type--accordion-item paragraph--view-mode--default"> '+
 '<h3 class="accordion-item__heading" id="ifb-2027-10-uniform-shirts"> '+
 '<button type="button" class="accordion-item__toggle accordion__trigger--toggle-accordion" aria-expanded="false" aria-controls="ifb-2027-10-uniform-shirts-panel" > '+
 '<span class="accordion-item__title">IFB 2027-10 UNIFORM SHIRTS</span> '+
 '<span class="accordion-item__icon" aria-hidden="true"> '+
 '<span class="icon-bar icon-bar--horizontal"></span> '+
 '<span class="icon-bar icon-bar--vertical"></span> </span> </button> </h3> '+
 '<div class="accordion-item__panel text-formatted accordion__content" id="ifb-2027-10-uniform-shirts-panel" hidden > '+
 '<div class="clearfix text-formatted field field--name-repeat-content field--type-text-long field--label-hidden field__item">'+
 '<p><strong>A Pre-Bid Meeting will be held onsite on January 11, 2027 at 2:00 P.M.&nbsp;</strong></p>'+
 '<p><em><strong>Opening Date: January 27, 2027</strong></em>'+
 '<br><em><strong>Opening Time: 11:00 A.M.</strong></em>'+
 '<br><em><strong>Deputy Administrator:&nbsp;</strong></em>'+
 '<a href="mailto:example@howardcountymd.gov"><em><strong>Example</strong></em></a></p></div> '+
 '<div class="accordion-item__button"> '+
 '<a href="https://vendors.planetbids.com/portal/27996/portal-home" class="button"> Please refer to PlanetBids </a> </div> </div> </div> </div> </div> </div> '+
 '<div class="paragraph paragraph--rich-text '+
 'test">Howard County Office of Procurement and Contract Administration</div></html>'
test('Howard County directory keeps only county anchors and opening dates',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('24027'),[b.key])
 for(const patch of [{state:'VA'},{limited:false},{fips:'24025'},{url:b.url+'/'},{key:'bad'},{name:'Howard'},{format:'civic'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 const seed=boardSeed[b.key].rows
 assert.equal(seed.length,6)
 assert.ok(seed.every(r=>!r[3]&&!r[5]&&r[4].startsWith(b.url+'#')))
 const out=parseBoard(b,page,false,null,at)
 assert.equal(out.read,1)
 const [i]=out.items
 assert.equal(i.id,'IFB 2027-10')
 assert.equal(i.directoryTitle,'Opening 2027-01-27 · UNIFORM SHIRTS')
 assert.equal(i.href,b.url+'#ifb-2027-10-uniform-shirts')
 assert.equal(i.due,null)
 assert.equal(i.close,undefined)
 assert.doesNotMatch(JSON.stringify(i),/example|mailto|planetbids/i)
 assert.equal(parseBoard(b,page,true,null,'2027-01-28T05:00:00Z').read,0)
 assert.throws(()=>parseBoard(b,page,true,null,'2027-03-28T05:00:00Z'),/layout/)
})
test('Howard verifies scope and complete panels before replacing previous listings',async()=>{
 const run=(body,prev)=>refresh(b,prev,at,async(url,opt)=>{
  assert.equal(url,b.url)
  assert.deepEqual(opt.headers,{})
  return new Response(body,{headers:{etag:'"abc"'}})
 })
 const saved=await run(page)
 assert.equal(saved.items.length,1)
 const block=page.slice(page.indexOf('<div class="accordion accordion'),page.indexOf(' </div> </div> </div> <div class="paragraph'))
 for(const bad of [page+page,page.replace(block,block+' '+block),page.replace('27996','27997'),
  page.replace('January 27','February 29'),page.replace('11:00','14:00'),page.replace('Opening Date','Deadline'),
  page.replace('SHIRTS','CANCELLED'),page.replace('shirts-panel','pants-panel'),page.replace('IFB','RFI'),
  page.replace('hidden >','hidden >Updated'),page.replace('current-solicitations','archive'),page+'cut']){
  const failed=await run(bad,saved)
  assert.equal(failed.failure,'layout')
  assert.deepEqual(failed.items,saved.items)
 }
 const changed=await run(page.replace('11:00','10:30'),saved)
 assert.notEqual(saved.items[0].rev,changed.items[0].rev)
})
test('Howard preserves comma-separated subjects only with exact unpunctuated anchors',async()=>{
 const subject=page.replace('UNIFORM SHIRTS','UNIFORM SHIRTS, SHORT SLEEVE')
  .replaceAll('uniform-shirts','uniform-shirts-short-sleeve')
 const run=(html,prev)=>refresh(b,prev,at,async()=>new Response(html))
 const saved=await run(subject)
 assert.equal(saved.failure,undefined)
 assert.equal(saved.items[0].label,'UNIFORM SHIRTS, SHORT SLEEVE')
 assert.equal(saved.items[0].href,b.url+'#ifb-2027-10-uniform-shirts-short-sleeve')
 assert.equal(saved.items[0].due,null)
 const block=subject.slice(subject.indexOf('<div class="accordion accordion'),subject.indexOf(' </div> </div> </div> <div class="paragraph'))
 const two=page.replace('<div class="accordion accordion',block.replaceAll('2027-10','2027-11')+' <div class="accordion accordion')
 assert.equal((await run(two,saved)).read,2)
 for(const bad of [subject.replace('SHIRTS,','SHIRTS,,'),subject.replace('SHIRTS, ','SHIRTS,'),
  subject.replace('SHIRTS,','SHIRTS ,'),subject.replace('SLEEVE','SLEEVE,'),
  subject.replace('shirts-short','shirts,-short'),subject.replaceAll('short-sleeve-panel','short-panel'),
  two.replace('2027-11','2027-10'),two.replace('SHORT SLEEVE','CANCELLED'),
  two.replace('SHIRTS,','SHIRTS;'),two.replace('SHIRTS,','SHIRTS<em>,</em>')]){
  const failed=await run(bad,saved)
  assert.equal(failed.failure,'layout')
  assert.deepEqual(failed.items,saved.items)
 }
})
