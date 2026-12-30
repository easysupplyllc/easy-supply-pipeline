import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare} from '../public/trades.js'
import {supplyLead,noticeCSV,noticeSearch,texasSummary,texasReviewHTML} from '../public/directory.js'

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

test('county revisions sharing a Texas subject retire independently without transferring a pass or clock',()=>{
 const next=page('county3',local.rows[0][1],'01:00 PM')
 next.rows[0][7]='2026-12-09'
 const lost=b=>{
  const copy=structuredClone(b)
  copy.rows[0][6]=day
  return copy
 }
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const issuer of [[live],[live,peer,gone,unknown]]){
   for(const changes of [[local,next],[lost(local),next],[local,lost(next)],[lost(local),lost(next)],[next],[local]]){
    for(const time of ['2026-12-27T16:59:59Z','2026-12-27T17:00:00Z','2026-12-27T19:00:00Z']){
     const blocks=[...issuer,...changes]
     const rows=view(blocks,tracker,time)
     assert.deepEqual(rows,view(blocks.toReversed(),tracker,time))
     assert.deepEqual(rows.filter(r=>!r.source.startsWith('county')),view(issuer,tracker,time))
     const copies=rows.filter(noticeSearch('decals'))
     assert.equal(copies.length,changes.length)
     for(const b of changes){
      const row=copies.find(r=>r.source===b.key)
      const [,,,due,,,removed,posted,clock]=b.rows[0]
      assert.equal(row.project,undefined)
      assert.equal(row.status,'Other trade')
      assert.equal(row.phase,removed?'Removed':view([b],[],time)[0].phase)
      assert.equal(row.due,due)
      assert.equal(row.localChange,'Local notice · Posted '+posted+' · '+clock+' (verify zone)')
      assert.ok(noticeCSV([row]).includes(row.localChange))
      assert.equal(texasSummary(row),'')
     }
    }
   }
  }
 }
})

test('only equivalent county timestamps collapse, and malformed clocks never expire the change',()=>{
 const variant=(stamp,posted='2026-12-08')=>{
  const b=page('county4',local.rows[0][1],stamp)
  b.rows[0][7]=posted
  return b
 }
 for(const [copy,count] of [[variant('11:00am'),1],[variant('11:00 AM','2026-12-07'),2],
  [variant('1:00 PM'),2],[variant('00:99 AM','2026-02-30'),2]]){
  const blocks=[live,copy,local]
  const rows=view(blocks)
  assert.deepEqual(rows,view(blocks.toReversed()))
  assert.equal(rows.length,count+1)
  assert.equal(rows.filter(r=>r.phase==='Expired').length,copy.rows[0][7]==='2026-12-07'?2:1)
  if(copy.rows[0][8]==='00:99 AM'){
   assert.equal(rows.find(r=>r.source===copy.key).localChange,'Local notice · Posting date unavailable · Time unavailable')
   assert.doesNotMatch(noticeCSV(rows),/00:99|02-30/)
  }
 }
})

test('retiring an issuer change reveals the independent county subject, never a stale supply lead',()=>{
 const label=local.rows[0][1]
 const issuer=page('tx6',label,'10:00')
 const retired=page('tx6',label,'10:00',{removed:day})
 const fresh=page('county3',label,'11:00am')
 fresh.checked='2026-12-27T16:40:00Z'
 const another=page('county4',label,'12:15 PM')
 const time='2026-12-27T16:59:59Z'
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const flags of [{stale:true},{initial:true}]){
   const old={...local,...flags}
   for(const base of [[live,retired],[live],[live,peer,unknown,retired]]){
    const state=view(base,tracker,time)
    for(const copies of [[old],[fresh,old],[old,another],[old,fresh,another]]){
     const blocks=[...base,...copies]
     const rows=view(blocks,tracker,time)
     assert.deepEqual(rows,view(blocks.toReversed(),tracker,time))
     assert.deepEqual(rows.filter(r=>!r.localChange),state)
     const changes=rows.filter(noticeSearch(url+' decals')).filter(r=>r.localChange)
     assert.equal(changes.length,copies.includes(another)?2:1)
     const change=changes.find(r=>r.localChange.includes('11:00 AM'))
     const retained=!copies.includes(fresh)
     assert.equal(change.source,retained?old.name:fresh.name)
     assert.equal(change.phase,'Verify date')
     assert.equal(change.project,undefined)
     assert.equal(change.status,'Other trade')
     assert.equal(!!change.stale,retained)
     assert.equal(noticeCSV([change]).includes('Stale'),retained)
     assert.equal(supplyLead(change),!retained)
     assert.equal(view(blocks,tracker).find(r=>r.source===change.source).phase,'Expired')
     assert.deepEqual(view([...blocks,issuer],tracker,time),view([...base,issuer],tracker,time))
    }
   }
  }
 }
})

test('a retained issuer route separates county revisions even after its last current product goes stale',()=>{
 const label=local.rows[0][1]
 const issuer=page('tx6',label,'10:00')
 const retired=page('tx6',label,'10:00',{removed:day})
 const later=page('county3',label,'01:00 PM')
 later.rows[0][7]='2026-12-09'
 const time='2026-12-27T17:00:00Z'
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const flags of [{stale:true},{initial:true}]){
   const product={...live,...flags},retained={...issuer,...flags}
   for(const base of [[product],[retained],[product,retained],[product,retired],[retired]]){
    const blocks=[...base,local,later,{...missing,...flags}]
    const rows=view(blocks,tracker,time)
    assert.deepEqual(rows,view(blocks.toReversed(),tracker,time))
    assert.deepEqual(rows.filter(r=>!r.localChange),view(base,tracker,time))
    const copies=rows.filter(r=>r.localChange)
    assert.equal(copies.length,3)
    for(const change of copies){
     assert.equal(change.status,'Other trade')
     assert.equal(change.project,undefined)
     assert.equal(texasSummary(change),'')
     assert.equal(change.phase,change.source===local.name?'Expired':'Verify date')
     assert.equal(supplyLead(change),change.source!==missing.name)
     assert.ok(noticeCSV([change]).includes(change.localChange))
    }
    const active=view([...blocks,issuer],tracker,time)
    assert.deepEqual(active.filter(r=>r.localChange).map(r=>r.source),[missing.name])
   }
  }
 }
})

test('county clocks and lots survive expiry of the final SmartBuy route without inheriting its decision',()=>{
 const retired=page('tx3','Printed bags','10:00',{removed:'2026-11-26',due:'2026-11-25'})
 const later=page('county3',local.rows[0][1],'1:00 PM')
 const lot=page('county4',local.rows[0][1],'1:00 PM',{due:'2026-12-28'})
 const before='2026-12-27T00:00:00Z',after='2026-12-27T00:00:00.001Z'
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const changes of [[local,later],[local,later,lot],[local],[{...local,stale:true},later,lot]]){
   const blocks=[retired,...changes]
   const expected=view(blocks,tracker,before).filter(r=>r.localChange)
   assert.equal(expected.length,changes.length)
   for(const input of [blocks,blocks.toReversed(),changes]){
    const rows=view(input,tracker,after)
    assert.deepEqual(rows.filter(r=>r.localChange),expected)
    assert.deepEqual(rows.filter(r=>!r.localChange),view([],tracker,after))
    const noon=view(input,tracker,'2026-12-27T18:00:00Z').filter(noticeSearch('decals'))
    assert.equal(noon.length,changes.length)
    for(const r of noon){
     assert.equal(r.project,undefined)
     assert.equal(r.phase,r.source===local.key?'Expired':'Verify date')
     assert.ok(noticeCSV([r]).includes(r.localChange))
    }
   }
  }
 }
})

test('a returning issuer change only retires the matching county day and restores it on removal',()=>{
 const label=local.rows[0][1],tomorrow='2026-12-28'
 const other=page('county3',label,'1:00 PM',{due:tomorrow})
 const late=page('county4',label,'1:00 PM')
 const changes=[local,late,other]
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const due of [tomorrow,day]){
   const issuer=page('tx6',label,'10:00',{due})
   const lost=page('tx6',label,'10:00',{due,removed:day})
   for(const time of ['2026-12-27T16:59:59Z','2026-12-27T17:00:00Z','2026-12-27T19:00:00Z']){
    for(const state of [[issuer],[lost],[{...issuer,stale:true}],[live,issuer],[live,lost],[]]){
     const expected=changes.filter(b=>!state.includes(issuer)||b.rows[0][3]!==due)
     const blocks=[...state,...changes]
     const rows=view(blocks,tracker,time)
     assert.deepEqual(view(blocks.toReversed(),tracker,time),rows)
     assert.deepEqual(rows.filter(r=>!r.localChange),view(state,tracker,time))
     assert.deepEqual(rows.filter(r=>r.localChange),view(expected,[],time))
    }
   }
  }
 }
})

test('a secondary change cannot depend on which Texas subject last used a shared detail',()=>{
 const title=local.rows[0][1]
 const earlier='09:00 AM'
 const copy=(label,patch={})=>({...page('gc1',label+' ('+id+')',earlier,{
  buyer:'Texas · verify issuer',url:'https://www.governmentcontracts.us/government-contracts/opportunity-details/1234.htm',
  ...patch}),platform:'GovernmentContracts.us'})
 const issuer=page('tx5',title,'10:00')
 const withdrawn=page('tx5',title,'15:00',{removed:day})
 const lost=page('county1',title,'11:00 AM',{removed:day})
 const later=page('county2',title,'01:00 PM')
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const at of ['2026-12-27T14:59:59Z','2026-12-27T15:00:00Z','2026-12-27T17:00:00Z']){
   for(const base of [[local,live],[issuer,live],[live,later,local],[withdrawn,local,live],[lost,issuer,live]]){
    for(const mirror of [copy(title),copy(title,{removed:day}),copy(live.rows[0][1])]){
     const blocks=[...base,mirror]
     const expected=view(base,tracker,at)
     assert.deepEqual(view(blocks,tracker,at),expected)
     assert.deepEqual(view(blocks.toReversed(),tracker,at),expected)
    }
   }
  }
 }
})

test('a remaining secondary change keeps its own cutoff and never acquires a Texas decision',()=>{
 const title=local.rows[0][1]
 const mirror={...page('gc1',title,'09:00 AM',{url:url+'-alias'}),platform:'GovernmentContracts.us'}
 const lost=page('county1',title,'11:00 AM',{removed:day})
 const earlier=page('tx5',title,'15:00',{removed:day})
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const base of [[lost,earlier,live],[lost,earlier],[live],[]]){
   for(const [at,phase] of [['2026-12-27T14:59:59Z','Verify date'],['2026-12-27T15:00:00Z','Expired']]){
    const blocks=[mirror,...base]
    const rows=view(blocks,tracker,at)
    assert.deepEqual(view(blocks.toReversed(),tracker,at),rows)
    assert.deepEqual(rows.filter(r=>r.source!==mirror.name),view(base,tracker,at))
    const row=rows.find(r=>r.source===mirror.name)
    assert.equal(row.phase,phase)
    assert.equal(row.project,undefined)
    assert.equal(row.status,'Other trade')
    assert.equal(texasSummary(row),'')
    assert.equal(row.localChange,undefined)
   }
  }
 }
})

test('conflicting issuer times remain independent of a secondary change and a local removal',()=>{
 const title=local.rows[0][1]
 const state=page('tx5',title,'15:00')
 const mirror={...page('gc1',title,'09:00 AM',{url:url+'-alias'}),platform:'GovernmentContracts.us'}
 const prior=page('county1',title,'11:00 AM',{removed:day})
 const tracker=[project],instant='2026-12-27T15:00:00Z'
 const base=[state,live,prior]
 const rows=view([...base,mirror],tracker,instant)
 assert.deepEqual(rows.filter(r=>r.source!==mirror.name),view(base,tracker,instant))
 assert.equal(rows.find(r=>r.source===mirror.name).phase,'Expired')
 assert.deepEqual(rows.find(r=>r.source===state.name).reportedTimes,['10:00','15:00'])
})

test('undated secondary changes sharing a detail keep both subjects apart from the issuer hold and county loss',()=>{
 const state=page('tx5','Change Order Notice for pens','15:00')
 const prior=page('county1',local.rows[0][1],'11:00 AM',{due:'2026-12-28',removed:day})
 const copy=(key,item,patch)=>({...page(key,'Change Order Notice for '+item,'',{due:'',...patch}),platform:'GovernmentContracts.us'})
 const a=copy('gc1','ribbons'),b=copy('gc2','mugs')
 for(const tracker of [[],[project],[{...project,choice:'pass'}],[{...project,stage:'Canceled'}]]){
  for(const base of [[live,state,prior],[live,peer,prior],[live,prior],[prior],[]]){
   for(const changes of [[a,b],[a,copy('gc2','mugs',{removed:day})],[a,copy('gc2','mugs',{due:day})]]){
    const blocks=[...base,...changes]
    const rows=view(blocks,tracker)
    assert.deepEqual(view(blocks.toReversed(),tracker),rows)
    assert.deepEqual(rows.filter(r=>!r.platform),view(base,tracker))
    assert.equal(rows.length,view(base,tracker).length+2)
    for(const c of changes){
     const row=rows.find(r=>r.source===c.name)
     assert.equal(row.label,c.rows[0][1])
     assert.equal(row.phase,c.rows[0][6]?'Removed':'Verify date')
     assert.equal(row.status,'Other trade')
     assert.equal(row.project,undefined)
     assert.equal(row.reportedTimes,undefined)
     assert.equal(texasSummary(row),'')
    }
   }
  }
 }
})

test('clean Texas listings show their own reported clock without taking it as a cutoff',()=>{
 for(const time of ['00:00','15:00','23:59']){
  for(const instant of ['2026-12-26T22:00:00Z','2026-12-28T05:59:59Z']){
   const fresh={...page('tx','Printed bags',time),checked:new Date(Date.parse(instant)-3600000).toISOString(),
    initial:false,stale:false,omitted:0}
   const [r]=view([fresh],[],instant)
   assert.equal(r.esbdTime,time)
   assert.equal(r.phase,instant.includes('26T')?'Open':'Due today')
   assert.equal(r.due,day)
   assert.equal(r.reportedTimes,undefined)
   assert.equal(r.texasReview,undefined)
   const csv=noticeCSV([r])
   assert.match(csv,/reportedDates,esbdTime/)
   assert.ok(csv.includes('"'+time+' (verify zone)"'))
   const blank={...fresh,key:'tx2',rows:page('tx2','Printed bags','').rows}
   for(const blocks of [[fresh,blank],[blank,fresh]]){
    assert.deepEqual(view(blocks,[],instant),[r])
    const newer={...blank,checked:instant}
    assert.equal(view([fresh,newer],[],instant)[0].esbdTime,undefined)
   }
  }
 }
})

test('ordinary Texas times stay off changes, inactive, held, malformed and nonissuer screens',()=>{
 for(const blocks of [[live,peer],[live,unknown],[gone],[{...live,stale:true}],[{...live,initial:true}],
  [page('tx',subject,'10:00')],[page('tx','Printed bags','10:00',{url:''})],
  [page('tx','Printed bags','10:00',{due:''})],[page('tx','Printed bags','24:00')],
  [page('county1','Printed bags','10:00')],[page('tx','Printed bags','01:00 PM')],
  [page('tx','Printed bags','10:00',{due:'2026-12-25'})]]){
  const rows=view(blocks.map(b=>({initial:false,stale:false,omitted:0,...b})))
  assert.ok(rows.length)
  assert.ok(rows.every(r=>r.esbdTime===undefined))
  assert.doesNotMatch(noticeCSV(rows),/esbdTime/)
 }
 for(const choice of ['pass','produce']){
  const rows=view([{...live,initial:false,stale:false,omitted:0}],[{...project,choice}])
  assert.equal(rows.length,1)
  assert.equal(rows[0].project,project.id)
  assert.equal(rows[0].esbdTime,undefined)
 }
})

test('posted time requires a complete, current page and disappears after eleven hours',()=>{
 const exact={...live,initial:false,stale:false,omitted:0}
 const print=(patch,time)=>view([{...exact,...patch}],[],time)[0].esbdTime
 assert.equal(print({},'2026-12-28T03:00:00Z'),'10:00')
 assert.equal(print({},'2026-12-28T03:00:00.001Z'),undefined)
 for(const patch of [{historyGap:true},{omitted:1},{checked:null},{checked:'2026-12-28T00:00:00Z'},
  {stale:undefined},{initial:undefined},{omitted:undefined},{rows:page('tx','Withdrawn bags','10:00').rows}])
  assert.equal(print(patch),undefined)
})
