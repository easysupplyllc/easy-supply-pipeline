import test from 'node:test'
import assert from 'node:assert/strict'
import {detail,contracts} from '../scripts/local-contracts.mjs'
import {localLeads} from '../public/local-leads.js'
import {parseIndex} from '../scripts/county-search.mjs'
test('expanded buyer names, valid dates, conflicting amendments and expired listings',()=>{
 const href='https://bidauthor.com/bid/erie-county-new-york-ny-blankets-123456789abc'
 const buyer={code:'36029',name:'Erie County',state:'NY'}
 const xml='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+href+'</loc></url></urlset>'
 assert.equal(parseIndex('national',xml,[buyer]).hits.get(buyer.code)[0].title,'blankets')
 const html='<html><link href="'+href+'"><h1>Blankets</h1><p><strong>Due January 2, 2027.</strong></p><dt>Solicitation number</dt><dd>RFP 123</dd></html>'
 const row={buyer,href,...detail(html,href)}
 assert.equal(row.due,'2027-01-02')
 assert.throws(()=>detail(html.replace('January 2','February 30'),href))
 const merged=contracts([row,{...row,id:'123',due:'2027-01-03'}],'2026-12-30')
 assert.equal(merged.length,1)
 assert.equal(merged[0].status,'conflict')
 assert.equal(contracts([row],'2027-01-03')[0].status,'past')
})
test('city leads omit removed, already tracked and expired events',()=>{
 const rows=['2027-001','2027-002','2027-003','2027-004'].map((id,i)=>[id,'Police uniforms','Lynchburg, VA',i===2?'2026-12-01':'2027-01-05','https://example.gov/'+id,1,i===1?'2026-12-22':'','',''])
 const data={blocks:[{key:'board32',name:'Lynchburg',state:'VA',checked:'2026-12-30T12:00:00Z',rows}],tracker:[]}
 assert.deepEqual(localLeads(data,[{agency:'Lynchburg VA',code:'2027-001 Add. 1'}],new Date('2026-12-30T14:00:00Z')).map(x=>x.id),['2027-004'])
})
