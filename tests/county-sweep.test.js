import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inventory,discover,neRows} from '../scripts/county-sweep.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
import demand from '../src/county-demand.json' with {type:'json'}
test('national inventory separates on-demand pages from connected and candidate counties',()=>{
 const all=inventory(),extra=all.filter(b=>b.mode==='onDemand')
 assert.equal(new Set(all.map(b=>b.code)).size,3144)
 assert.equal(extra.length,demand.length)
 assert.equal(new Set(extra.map(b=>b.url)).size,extra.length)
 assert.equal(jurisdictionReport([],'NE').onDemand.length,extra.filter(b=>b.state==='NE').length)
 assert.ok(all.every(b=>!b.root||b.mode==='candidate'))
})
test('discovery rejects credentials, untrusted hosts, archive and query URLs',()=>{
 const links=['/Bids.aspx','//external.org/bids','https://user@county.gov/bids','/bids?key=value','/bids/archive','/bids.pdf']
 assert.deepEqual(discover(links.map(h=>'<a href="'+h+'">').join(''),'https://county.gov/'),['https://county.gov/Bids.aspx'])
})
test('NE distinguishes an empty board from a broken template or invalid date',()=>{
 const b=inventory().find(b=>b.code==='31073')
 const title='<title>Current Bids - Gosper County</title><link rel="canonical" href="'+b.url+'">'
 const empty='<div class="div-empty">No requests for bids at this time.</div>'
 const row='<div class="div-post"><div class="div-title"><a href="/bidding/123">Uniforms</a></div><div class="div-closing-date">Closing Date: February 15, 2027</div></div>'
 assert.deepEqual(neRows(b,title+empty),[])
 assert.equal(neRows(b,title+row)[0].due,'2027-02-15')
 for(const x of ['',row+empty,row+row,row.replace('15','31'),row.replace('/bidding/','//bad.org/')])assert.throws(()=>neRows(b,title+x))
})

import {oklahoma,iowaNotices} from '../scripts/county-grids.mjs'
test('Oklahoma opening dates are not response cutoffs and opened rows stay out',()=>{
 const b=inventory().find(b=>b.code==='40053')
 const row=s=>'<tr data-status="'+s+'">'+['Bags','Goods',s,'12/14/2026','<a href="https://grant.okcounties.org/file/bids/bags.pdf">PDF</a>','01/11/2027',''].map(x=>'<td>'+x+'</td>').join('')+'</tr>'
 const html='Grant County homepage<thead><th>Title</th><th>Type</th><th>Status</th><th>Posted</th><th>Invitation</th><th>Bid Opening</th><th>Result</th></thead><tbody>'+row('Opened')+row('Unopened')+'</tbody>'
 const rows=oklahoma(b,html)
 assert.equal(rows.length,1)
 assert.equal(rows[0].opening,'2027-01-11')
 assert.equal(rows[0].due,null)
 assert.throws(()=>oklahoma(b,html.replaceAll('grant.okcounties.org','other.example')))
 assert.throws(()=>oklahoma(b,html.replace('Unopened','Cancelled')))
})
test('Iowa notice links and deadline must agree with the card',()=>{
 const b=inventory().find(b=>b.code==='19043')
 const html='<h1>Bid Notices</h1>Active bid notices for Clayton County departments<div class="bidNotice"><h2><a href="/bid_notices/104/">Totes</a></h2>Deadline: <b>January 12, 2027</b> at <b>9:00 a.m.</b><a href="/bid_notices/104/" class="button">Bid Notice Details</a></div>'
 assert.equal(iowaNotices(b,html)[0].due,'2027-01-12')
 assert.throws(()=>iowaNotices(b,html.replace('104','105')))
 assert.throws(()=>iowaNotices(b,html.replace('January 12','February 30')))
})
