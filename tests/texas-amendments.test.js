import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare} from '../public/trades.js'
import {noticeCSV,noticeSearch,texasSummary,texasReviewHTML} from '../public/directory.js'

const id='TEST123',buyer='Texas agency 001',day='2026-12-27'
const url='https://www.txsmartbuy.gov/esbd/'+id
const project={id:'ES-X',code:id,name:'Bags',agency:buyer,stage:'Preparing',
 choice:'produce',url,due:day+'T14:00'}
function page(key,label,clock,patch={}){
 const r={id,buyer,url,due:day,removed:'',...patch}
 return {key,state:'TX',name:key,checked:key.startsWith('tx')?'2026-12-27T16:00:00Z':'2026-12-27T17:45:00Z',
  rows:[[r.id,label,r.buyer,r.due,r.url,1,r.removed,'2026-12-08',clock]]}
}
const live=page('tx','Printed bags','10:00')
const peer=page('tx2','Printed bags','11:00')
const gone=page('tx3','Old cartons','09:00',{removed:day})
const subject='Change Order Notice for uniforms'
const unknown=page('tx4',subject,'',{due:''})
const local=page('county1','Change Order Notice for decals','11:00 AM')
const missing=page('county2','Change Order Notice for mugs','',{due:''})
const view=(blocks,tracker=[],time='2026-12-27T17:50:00Z')=>prepare({blocks,tracker},new Date(time))
 .sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))

test('local amendments without a usable close cannot retire or replace the live issuer as clocks leave',()=>{
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const others of [[peer,unknown],[peer],[unknown],[]]){
   const base=[live,gone,...others]
   const expected=view(base,tracker)
   for(const extra of [[local],[missing],[local,missing]]){
    const blocks=[...base,...extra]
    const rows=view(blocks,tracker)
    assert.deepEqual(rows,view(blocks.toReversed(),tracker))
    const original=rows.filter(r=>!r.source.startsWith('county'))
    assert.deepEqual(original,expected)
    assert.equal(noticeCSV(original),noticeCSV(expected))
    assert.equal(rows.length,expected.length+extra.length)
    for(const b of extra){
     const r=rows.find(r=>r.source===b.key)
     assert.equal(r.phase,b===local?'Expired':'Verify date')
     assert.equal(r.project,undefined)
     assert.equal(r.status,'Other trade')
     assert.equal(texasSummary(r),'')
     assert.deepEqual(rows.filter(noticeSearch(b.rows[0][1])),[r])
    }
   }
  }
 }
})

test('an exact issuer amendment needs no duplicate and a lone local notice still uses its own cutoff',()=>{
 const twin=page('tx6',local.rows[0][1],'10:00')
 assert.deepEqual(view([twin,local]),view([twin]))
 const blank=page('county2',subject,'',{due:''})
 assert.deepEqual(view([live,unknown,blank]),view([live,unknown]))
 for(const b of [local,missing]){
  for(const patch of [{url:url+'-B'},{buyer:'Texas agency 002'},{id:'TEST124'}]){
   const other=page('tx5','Other bags','10:00',patch)
   assert.deepEqual(view([b,other]).find(r=>r.source===b.key),view([b])[0])
  }
 }
 assert.equal(view([local])[0].phase,'Expired')
 assert.equal(view([local],[],'2026-12-27T16:59:59Z')[0].phase,'Verify date')
})

test('two undated notices keep their subjects after the last dated page leaves',()=>{
 const twin=page('county3',subject,'',{due:''})
 for(const tracker of [[],[project],[{...project,choice:'pass'}]]){
  const base=[gone,unknown]
  const expected=view(base,tracker)
  for(const blocks of [[...base,missing,twin],[twin,missing,...base]]){
   const rows=view(blocks,tracker)
   assert.deepEqual(rows.filter(r=>r.source!=='county2'),expected)
   assert.equal(rows.filter(noticeSearch('mugs')).length,1)
   assert.equal(rows.find(r=>r.source==='county2')?.phase,'Verify date')
  }
 }
})

test('flag only conflicting current times on the exact day, buyer, number and link beside an undated notice',()=>{
 const conflict='Conflicting times'
 const current=[live,gone,unknown]
 const check=(blocks,count)=>{
  for(const rows of [view(blocks,[project]),view(blocks.toReversed(),[project])]){
   for(const r of rows){
    const n=r.url===url&&r.id===id&&r.buyer===buyer&&r.phase==='Verify date'?count:0
    for(const text of [texasSummary(r),texasReviewHTML(r),noticeCSV([r])]){
     assert.equal(text.split(conflict).length-1,n)
     if(n){
      assert.match(text,/p\. 1 .*10:00 .*Conflicting times.*p\. 2 .*11:00 .*Conflicting times/)
      assert.doesNotMatch(text,/09:00|p\. 4 [^/]*Conflicting times/)
     }
    }
   }
  }
 }
 check([...current,peer],2)
 check([...current,page('tx2','Change Order Notice for shirts','11:00')],2)
 check([...current,peer,page('tx5','Twin','10:00')],3)
 check([...current,peer,page('tx5','Other','15:00',{url:url+'-B'})],2)
 for(const b of [gone,{...peer,stale:true},{...peer,initial:true},
  ...['','10:00','24:30'].map(t=>page('tx2','Copy',t)),
  ...[{due:''},{due:'2026-12-28'},{url:url.toLowerCase()},{url:''},{id:'TEST124'},
    {buyer:'Texas agency 002'},{removed:day}].map(p=>page('tx2','Copy','11:00',p))]){
  check([...current,b],0)
 }
 for(const row of view([...current,peer],[project],'2026-12-28T06:00:00Z'))
  assert.ok(!texasSummary(row).includes(conflict))
})
