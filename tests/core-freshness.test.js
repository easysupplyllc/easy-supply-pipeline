import test from 'node:test'
import assert from 'node:assert/strict'
import {marketObject} from '../src/market-store.js'
import {portalWindow} from '../scripts/portal-window.mjs'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {indianaBoard} from '../public/indiana.js'
import {stateReach} from '../scripts/state-reach.mjs'

const at='2026-12-30T16:00:00.000Z',later='2026-12-30T17:00:00.000Z'
const row=['P-789','Paper Cups','Schools','2027-01-12','https://example.org/notice',1,'','','']
const listing={checked:at,rows:[row,row.with(0,'P-456').with(6,'2026-12-30')],omitted:0}
test('last good statewide rows remain visible but lose freshness immediately on a failed or torn poll',async()=>{
 for(const key of ['sc','ia','de']){
  const current={checked:at,read:1}
  async function read(patch={},d=listing){
   const market={current,attempted:at,failures:0,...patch}
   const storage={get(keys){
    assert.deepEqual(keys,['directory','market'])
    return new Map([['directory',d],['market',market]])
   }}
   return (await marketObject(new Request('https://market.internal/'+key+'?directory'),storage)).json()
  }
  assert.deepEqual(await read(),{...listing,failed:false,issuerChecked:at})
  for(const patch of [{attempted:later},{failure:true},{failures:1},{retryAt:later},{manualHold:true},
   {current:null},{current:{...current,read:2}},{current:{...current,checked:later}}]){
   assert.deepEqual(await read(patch),{...listing,failed:true})
  }
  assert.equal((await read({},{...listing,omitted:1})).failed,true)
  assert.equal(await read({},null),null)
  assert.equal((await read()).issuerChecked,at)
 }
})
test('a healthy next Iowa poll can prove recovery, never a repeated read of retained rows',()=>{
 const run=(time,failed,prior,checked=failed?at:time)=>{
  const health={host:'bidopportunities.iowa.gov',stale:false,manualHold:false,retryAt:null,
   lastSuccess:checked,lastAttempt:time,condition:failed?'layout':'current',failures:+failed}
  const source={key:'ia',checked,read:1,href:'https://bidopportunities.iowa.gov/',status:failed?'failed':'updated',attempted:time,health}
  const block={...listing,key:'ia',name:'Iowa DAS',state:'IA',checked,initial:false,stale:failed,...(failed?{}:{issuerChecked:time})}
  return portalWindow(jurisdictionReport([source]),{version:1,blocks:[block]},[],{sources:[source]},time,prior)
 }
 const first=run(at,false)
 const gap=run(later,true,first.window)
 const item=gap.gaps.checks.find(x=>x.key==='ia')
 assert.equal(item.condition,'layout')
 assert.equal(item.evidence,'retained')
 assert.equal(item.futureFit,1)
 assert.deepEqual(gap.confirmed,[])
 const next='2026-12-30T18:00:00.000Z'
 assert.throws(()=>run(next,false,gap.window,at))
 assert.deepEqual(run(next,false,gap.window).recovered,[{state:'IA',key:'ia',lastSuccess:at,checked:next,changed:false}])
})
test('Indiana state reach drops closed responses at the printed second without losing source health',()=>{
 const source={key:'in',checked:at,read:1,status:'updated',health:{condition:'current'}}
 const report=jurisdictionReport([source])
 const event=row.with(0,'000000000012345').with(3,'2026-12-30').with(4,indianaBoard).with(8,'11:00:01 AM EST')
 const block={...listing,key:'in',state:'IN',name:'Indiana',initial:false,stale:false,rows:[event]}
 const audit=t=>stateReach(report,{version:1,blocks:[block],tracker:[]},{version:1,total:0,jobs:[],day:'2026-12-30'},t)
 assert.equal(audit(at).totals.fit,1)
 const end=audit('2026-12-30T16:00:01.000Z')
 assert.equal(end.totals.current,1)
 assert.equal(end.totals.withRows,0)
 assert.equal(end.totals.unresolved,0)
 event[8]='11:00:01 AM EDT'
 assert.equal(audit(later).totals.fit,1)
})
