import test from 'node:test'
import assert from 'node:assert/strict'
import {indexAudit} from '../scripts/index-audit.mjs'
const evidence=n=>({content:n.repeat(24),codeObservedAt:null})
const a={feed:'gc',buyer:'State',id:'ABC',href:'https://example.org/a',key:'a'.repeat(24),
 indexEvidence:evidence('1'),indexChecks:['2','3'].map(n=>({indexEvidence:evidence(n)}))}
const b={...a,key:'b'.repeat(24),indexChecks:a.indexChecks.slice().reverse(),
 indexEvidence:{...a.indexEvidence,codeObservedAt:'2026-12-20T10:00:00Z'}}
const capture=(...jobs)=>({total:jobs.length,jobs})
test('history-only diagnosis requires complete unambiguous content evidence including every merged row',()=>{
 const compare=(x,y)=>indexAudit(capture(x),capture(y)).changes[0].reason
 assert.equal(compare(a,b),'observation time only')
 assert.equal(compare(a,{...b,indexChecks:b.indexChecks.slice(1)}),'binding changed')
 assert.equal(compare(a,{...b,indexEvidence:evidence('4')}),'binding changed')
 assert.equal(compare(a,{...b,indexChecks:[{}]}),'unknown')
 assert.equal(compare(a,{...b,indexEvidence:undefined}),'unknown')
 assert.equal(compare({...a,feed:'kyjcps'},{...b,feed:'kyjcps'}),'unknown')
 assert.equal(compare(a,{...a,key:b.key}),'unknown')
 assert.equal(indexAudit(capture(a),capture(a)).unchanged,1)
 assert.equal(indexAudit(capture(a,a),capture(b)).ambiguous.length,1)
 assert.equal(indexAudit(capture(a),capture()).absent.length,1)
 assert.throws(()=>indexAudit(capture(a),{jobs:[b],total:23}),/Full/)
})
test('issuer date checks retain secondary audit visibility without attributing issuer changes to an index',()=>{
 const task={...a,feed:'mdopen',indexChecks:undefined,deadlineChecks:[{feed:'mdopen'},{feed:'gc'}]}
 assert.deepEqual(indexAudit(capture(task),capture({...task,key:b.key})).changes,
  [{feed:'mdopen',id:'ABC',reason:'unknown'}])
})
test('changed county holds cannot be explained by a single index timestamp',()=>{
 const deadlineChecks=[{feed:'mdopen'},{feed:'gc'}]
 assert.equal(indexAudit(capture({...a,deadlineChecks}),capture({...b,deadlineChecks})).changes[0].reason,'unknown')
})
