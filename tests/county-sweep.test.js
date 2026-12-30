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
