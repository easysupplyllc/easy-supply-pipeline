import test from 'node:test'
import assert from 'node:assert/strict'
import {deadlineSources} from '../public/markets.js'

test('unresolved deadlines expose every reported date without choosing a winner',()=>{
 const row={href:'https://example.org/test?a=1&b=2',due:'2027-01-01',feed:'gc'}
 const job={due:null,deadlineChecks:[{...row,feed:'mdopen'},row,{...row,addendum:3,due:'2026-12-31',missingSince:'2026-12-24'}]}
 const out=deadlineSources(job)
 assert.equal(out.match(/<li>/g).length,3)
 assert.equal(out.match(/a=1&amp;b=2/g).length,3)
 assert.equal(out.match(/Jan 1, 2027/g).length,2)
 assert.match(out,/County listing.*Secondary index.*Addendum 3.*Dec 31, 2026.*No longer listed/)
 assert.ok(out.includes('Confirm the deadline with the issuer'))
 assert.equal(deadlineSources({}), '')
 assert.equal(deadlineSources({...job,due:row.due}), '')
 assert.match(deadlineSources({...job,deadlineGroup:{observations:11}}),/3 of 11 shown/)
})
test('invalid dates, unknown sources and non-HTTPS links cannot become deadline evidence',()=>{
 const out=deadlineSources({deadlineChecks:[{href:'javascript:alert(1)',feed:'<script>',due:'2027-02-29'},
  {href:'https://example.org/"<img>',feed:'__proto__',due:null,addendum:'<img>'}]})
 assert.equal(out.match(/Unknown/g).length,2)
 assert.doesNotMatch(out,/javascript:|<script|<img/)
})
