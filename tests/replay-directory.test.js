import test from 'node:test'
import assert from 'node:assert/strict'
import {directory} from '../src/directory.js'
import {index} from '../src/pipeline.js'
import {replayDirectory} from '../scripts/replay-directory.mjs'

const release=JSON.parse(JSON.stringify(index))
const at='2026-12-29T01:44:00.000Z'
async function fixture(){
 const data=await (await directory({})).json()
 data.decisions=true
 Object.assign(data.tracker[0],{choice:'pass',at})
 return data
}

test('replay binds each release and preserves project decisions in both shard orders without exposing rows',async()=>{
 const data=await fixture()
 const original=structuredClone(data)
 const first=replayDirectory(data,release,at)
 assert.deepEqual(data,original)
 assert.equal(first.seeds,data.blocks.length)
 assert.equal(first.stale,first.seeds)
 assert.equal(first.projects,release.records.length)
 assert.equal(first.reverseOrder,true)
 assert.match(first.cardDigest,/^[a-f0-9]{64}$/)
 assert.doesNotMatch(JSON.stringify(first),/ES-|https:|pass|produce/)
 data.blocks.reverse()
 const reverse=replayDirectory(data,release,at)
 assert.equal(first.cardDigest,reverse.cardDigest)
 assert.notEqual(first.inputDigest,reverse.inputDigest)
 data.tracker[0].choice='draft'
 const changed=replayDirectory(data,release,at)
 assert.notEqual(changed.cardDigest,first.cardDigest)
 assert.equal(changed.projects,first.projects)
})
test('equal counts cannot mask missing blocks, duplicate decisions, altered links or a mixed revision',async()=>{
 const data=await fixture()
 for(const edit of [
  d=>d.version++,d=>d.sources--,d=>d.decisions=false,d=>d.tracker.pop(),
  d=>d.tracker[1]=d.tracker[0],d=>d.tracker[0].at='2026-12-29T02:00:00Z',
  d=>d.tracker[0].choice='unknown',d=>delete d.tracker[0].choice,
  d=>d.tracker[0].links=[{url:'https://example.org/unlisted'}],
  d=>d.tracker[0].agency='private change',d=>d.tracker[0].stage='unknown',
  d=>d.blocks.pop(),d=>d.blocks[1]=d.blocks[0],d=>d.blocks[1].order=d.blocks[0].order,
  d=>d.blocks[0].rows.push([]),d=>delete d.blocks[0].initial
 ]){
  const altered=structuredClone(data)
  edit(altered)
  assert.throws(()=>replayDirectory(altered,release,at),String(edit))
 }
 const changed=structuredClone(release)
 changed.records[0].fileCount++
 assert.throws(()=>replayDirectory(data,changed,at),/Release mismatch/)
 assert.throws(()=>replayDirectory(data,release,'2026-12-28'),/UTC/)
})
