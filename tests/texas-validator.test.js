import test from 'node:test'
import assert from 'node:assert/strict'
import {refresh,slots,combine} from '../src/network.js'

const board=slots.find(b=>b.key==='tx40')
const at=n=>new Date(Date.UTC(2026,11,20,board.slot%8+n*8,47,55)).toISOString()
function prior(){
 return {checked:at(0),attempted:at(0),downloaded:at(0),etag:'"tail"',
  read:1,listed:12,previousListed:9,listingKeys:[['A','Agency']],items:[],
  pageLinks:{confirmed:40,highest:43}}
}
async function check(previous,n,etag,expected='"tail"'){
 const requests=[]
 const result=await refresh(board,previous,at(n),async (url,options)=>{
  requests.push([url,options.headers['If-None-Match']??null,options.redirect])
  return new Response(null,{status:304,headers:etag===null?{}:{etag}})
 })
 assert.deepEqual(requests,[[board.url,expected,'manual']])
 return result
}

test('Texas 304 advances the immediate prior tail count without extending validator lifetime',async()=>{
 const start=prior()
 const next=await check(start,1,'W/"tail"')
 assert.equal(next.unchanged,true)
 assert.equal(next.previousListed,12)
 assert.equal(start.previousListed,9)
 const again=await check(next,2,null)
 assert.equal(again.downloaded,at(0))
 assert.equal(again.priorSample.checked,at(1))
 assert.equal(again.priorSample.listed,12)
 const [source]=combine([{...board,...again}],Date.parse(at(2)),true)
 assert.deepEqual(source.sampleWindow.tail,{listed:12,eligible:1,previousListed:12})
 const expired=await check(again,3,'"tail"',null)
 assert.equal(expired.failure,'HTTP 304')
})

test('Texas 304 with a conflicting validator preserves the last success without confirming a page',async()=>{
 for(const tag of ['"other"','W/"other"','"TAIL"','invalid']){
  const result=await check(prior(),1,tag)
  assert.equal(result.failure,'layout')
  assert.equal(result.checked,at(0))
  assert.equal(result.attempted,at(1))
  assert.deepEqual(result.listingKeys,prior().listingKeys)
  assert.equal(result.etag,undefined)
  assert.equal(result.priorSample,undefined)
  const [source]=combine([{...board,...result}],Date.parse(at(1)),true)
  assert.deepEqual(source.sampleWindow.unavailable,[40])
  assert.equal(source.sampleWindow.tail,null)
  assert.equal(source.observations[0].confirmed,false)
  const retry=await check(result,2,null,null)
  assert.equal(retry.failure,'HTTP 304')
 }
})

test('Texas cannot revalidate an inconsistent previous listing count or a different page',async()=>{
 for(const patch of [{listed:0},{read:2,listed:1,listingKeys:[['A','Agency'],['B','Agency']]},
  {pageLinks:{confirmed:39}},{listingKeys:[]}]){
  const result=await check({...prior(),...patch},1,'"tail"',null)
  assert.equal(result.failure,'HTTP 304')
  assert.equal(result.checked,at(0))
 }
})
