import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {parseBoard} from '../src/boards.js'
import {verifyRotation} from '../scripts/rotation.mjs'

const b=slots.find(x=>x.key==='county06071')
function sample(total){
 const n=Math.min(25,total)
 const pager='<span class="ui-paginator-current">1-'+n+' of '+total+'</span>'
 const labels=['Bid Solicitation #','Bid Solicitation #','Organization Name','Blanket #',
  'Blanket #','Buyer','Description','Bid Opening Date','Awarded Vendor(s)','Status','Alternate Id']
 const rows=Array.from({length:n},(_,i)=>{
  const id='AGENCY27-PURC-'+(6600+i)
  const link='<a href="/bso/external/bidDetail.sda?docId='+id+'&amp;external=true&amp;parentUrl=close" target="_new">'+id+'</a>'
  const fields=[link,id,'Purchasing Department ','','','Private buyer',i?'Road work':'Plastic bags',
   '01/19/2027 4:00 PM','','Sent','']
  return '<tr data-ri="'+i+'" class="ui-widget-content ui-datatable-'+(i%2?'odd':'even')+'">'+
   fields.map((v,j)=>'<td role="gridcell"'+(j===1||j===4?' style="display:none"':'')+'>'+v+'</td>').join('')+'</tr>'
 }).join('')
 return '<title>ePro - /view/search/external/advancedSearchBid.xhtml - openBids=true </title>'+
  pager+labels.map(x=>'<span class="ui-column-title">'+x+'</span>').join('')+
  '<tbody id="bidSearchResultsForm:bidResultId_data" class="ui-datatable-data ui-widget-content">'+
  rows+'</tbody>'+pager+'<span>NOCODE_SBCOUNTY_AWS_PROD </span></html>'
}
test('San Bernardino ePro samples only the first public page, no inferred due date or buyer details',()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('06071'),[b.key])
 for(const patch of [{url:b.url+'#other'},{state:'CO'},{key:'other'},{format:'bso'},{limited:false},{referral:null}]){
  assert.equal(countyCode({...b,...patch}),undefined)
 }
 assert.equal(boardSeed[b.key].rows.length,23)
 assert.ok(boardSeed[b.key].rows.every(r=>!r[3]&&!r[8]&&r[1].startsWith('Opening ')))
 const all=parseBoard(b,sample(40),true)
 assert.equal(all.read,25)
 assert.equal(all.items[0].due,null)
 assert.equal(all.items[0].opening,'01/19/2027 4:00 PM')
 assert.equal(all.items[0].href,'https://epro.sbcounty.gov/bso/external/bidDetail.sda?docId=AGENCY27-PURC-6600&external=true&parentUrl=close')
 assert.doesNotMatch(JSON.stringify(all),/Private buyer/)
 assert.equal(parseBoard(b,sample(2)).items.length,1)
})
test('ePro scope, status, row and count failures retain the prior snapshot',async()=>{
 const page=sample(2)
 const run=(body,prev,at)=>refresh(b,prev,at,async(url,opts)=>{
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  return new Response(body)
 })
 const saved=await run(page,null,'2026-12-22T00:47:00Z')
 assert.equal(saved.confirmedUrl,b.url)
 for(const bad of [page.replace('Sent','Closed'),page.replace('Description','Buyer'),page.replace('1-2','1-1'),
  page.replaceAll('of 2','of 3'),page.replace('01/19/2027','02/29/2027'),page.replace('SBCOUNTY','OTHER'),
  page.replace('Plastic bags','Withdrawn supplies'),page.replace('6600','6601'),page.replaceAll('6601','6600'),
  page.replace('href="/','href="//example.org/'),page.replace('data-ri="1"','data-ri="3"'),
  page.replace('</html>',''),sample(0)]){
  const held=await run(bad,saved,'2026-12-22T08:47:00Z')
  assert.equal(held.failure,'layout')
  assert.equal(held.checked,saved.checked)
  assert.deepEqual(held.items,saved.items)
 }
})
