import test from 'node:test'
import assert from 'node:assert/strict'
import {noticeCSV,noticeSearch,texasSummary,texasReviewHTML} from '../public/directory.js'
import {register} from '../src/register.js'
import {directory} from '../src/directory.js'
import {trades,fitScore,prepare} from '../public/trades.js'
import {slots,refresh} from '../src/network.js'
const at='2026-12-19T21:00:00Z'
const row={id:'123',label:'Painting and alarm repairs',buyer:'Buyer',href:'https://example.org',kind:'Solicitation',due:'2027-01-01'}
test('preserve screened notices separately, drop unsafe links and limit retention',()=>{
 const a=register([row,{...row,id:'bad',href:'javascript:void(0)'},{...row,id:'award',kind:'Award'}],null,at)
 assert.equal(a.rows.length,1)
 assert.equal(a.rows[0][5],0)
 assert.deepEqual(trades(row.label),['Painting','Alarms & security','Building & construction'])
 const b=register([],a,at)
 assert.equal(b.rows[0][6],at.slice(0,10))
 assert.equal(register([row],b,at).rows[0][6],'')
 assert.equal(register([],b,'2027-01-22T00:00:00Z').rows.length,0)
 assert.ok(fitScore({...row,label:'annual promotional items'},at)>fitScore({...row,label:'installation services'},at))
})
test('separate IDs on shared links and expire known local closing times',()=>{
 const rows=['2:00 PM','5:00 PM'].map((close,id)=>({...row,id:String(id),due:'2026-12-19',close}))
 const b={...register([...rows,{...row,due:''}],null,at),state:'IL'}
 assert.deepEqual(prepare({blocks:[b,b],tracker:[]},new Date(at)).map(r=>r.phase),['Expired','Due today','Verify date'])
})
test('directory fallback uses read-only snapshots and tags passed revisions',async()=>{
 const data=await (await directory({})).json()
 assert.deepEqual(data.blocks.filter(b=>b.indexPeriodHours===16).map(b=>b.key).sort(),
  slots.filter(b=>b.format==='gc'&&b.every===16).map(b=>b.key).sort())
 assert.equal(data.blocks.length,slots.length+6)
 assert.equal(data.sources,slots.length-39-8-(slots.filter(b=>b.format==='gc').length-1)-2+6)
 assert.equal(new Set(data.blocks.map(b=>b.state).filter(st=>st&&st!=='US')).size,50)
 assert.equal(data.decisions,false)
 assert.ok(prepare(data,new Date(at)).some(r=>r.tags.includes('Painting')))
 assert.ok(prepare(data,new Date(at)).some(r=>r.tags.includes('Alarms & security')))
 const p=data.tracker[0]
 assert.equal(prepare({blocks:[],tracker:[{...p,choice:'pass'}]},new Date(at))[0].status,'Passed')

})
test('capture trade notice from same request without adding import job',async()=>{
 const board=slots.find(b=>b.format==='civic')
 let logged
 const next=await refresh(board,null,at,async()=>new Response('<div class="bidTitle"><a href="bids.aspx?bidID=77">Interior painting</a><strong>Bid No.</strong> ABC-123</span></div><div class="bidStatus">Status: Closes: Open 1/4/2027 11:00 AM</div>'),r=>{logged=r})
 assert.equal(next.items.length,0)
 assert.equal(logged[0].label,'Interior painting')
})
test('distinguish trade work from traffic products and unrelated surveillance',()=>{
 assert.deepEqual(trades('Waterborne Traffic Paint'),['Roads & utilities','Supplies & equipment'])
 for(const s of ['Sewer CCTV inspection','OSHA medical surveillance services','Wildland fire detection'])assert.ok(!trades(s).includes('Alarms & security'))
 assert.ok(trades('Fire alarm inspections').includes('Alarms & security'))
 assert.ok(trades('Interior painting').includes('Painting'))
})
test('match a unique long solicitation number with the same date across agency aliases',()=>{
 const tracker=[{id:'ES-034',code:'MAIN2729',agency:'Region 7 ESC',due:'2027-01-21T14:30',stage:'Research hold'}]
 const block={...register([{...row,id:'MAIN2729',buyer:'Texas agency E0920',due:'2027-01-21'}],null,at),state:'TX'}
 const result=prepare({blocks:[block,block],tracker},new Date(at))
 assert.equal(result.length,1)
 assert.equal(result[0].project,'ES-034')
 assert.equal(result[0].status,'Tracked')
 tracker[0].due='2027-01-22'
 assert.equal(prepare({blocks:[block],tracker},new Date(at)).length,2)
})

test('identical amendment titles identify their own pages through missing dates and withdrawals',()=>{
 const href='https://www.txsmartbuy.gov/esbd/TEST123',agency='Texas agency 001'
 const project={id:'ES-X',code:'TEST123',name:'Bags',agency,stage:'Preparing',url:href,due:'2027-01-09T14:00'}
 const cards=(blocks,tracker)=>prepare({blocks,tracker},new Date(at))
 const label='Change Order Notice for decals <blue>'
 const alt=href+'-alt'
 const notice=(key,url,due,clock,removed='')=>({key,state:'TX',name:'Texas',checked:at,
  rows:[[project.code,label,agency,due,url,0,removed,'2026-12-08',clock]]})
 const other=notice('tx3',alt,'2027-01-09','')
 const timed=notice('tx2',href,'2027-01-09','00:00'),unknown=notice('tx2',href,'','')
 const withdrawn=notice('tx2',href,'','','2026-12-19')
 for(const a of [timed,unknown,withdrawn,timed]){
  const blocks=[a,other].map((b,order)=>({...b,order})),copy=structuredClone(blocks)
  for(const tracker of [[project],[{...project,due:'2027-01-10'}],[]]){
   const rows=cards(blocks,tracker)
   assert.deepEqual(rows,cards(blocks.toReversed(),tracker))
   for(const r of rows){
    if(r.phase==='Removed'){
     assert.equal(texasSummary(r),'')
     continue
    }
    assert.equal(r.phase,'Verify date')
    const merged=r.project&&tracker[0]===project&&a===timed
    const independent=!r.project&&a!==withdrawn&&(a===unknown||tracker.length>0)
    for(const [render,title] of [[texasReviewHTML,'decals &lt;blue&gt;'],[texasSummary,'decals <blue>']]){
     const lines=render(r).split(' / ')
     assert.equal(lines.length,a===withdrawn||!tracker.length&&a===timed?1:2)
     for(const line of lines){
      const first=line.startsWith('ESBD p. 2 ')
      assert.equal(line.includes('00:00'),first&&a===timed)
      assert.equal(line.includes('Unknown day'),first&&a===unknown)
      assert.equal(line.includes('Time unavailable'),!first||a!==timed)
      if(a===withdrawn)assert.ok(!first)
      assert.equal(line.includes(title),!!merged||!!independent&&r.url===(first?href:alt))
      if(render===texasReviewHTML)assert.doesNotMatch(line,/<blue>/)
      else assert.ok(line.endsWith(first?href:alt))
     }
    }
    assert.equal(r.search.includes('decals'),r.label===label)
   }
  }
  assert.deepEqual(blocks,copy)
 }
})

test('exact ESBD searches follow a reassigned amendment without borrowing its old page or title',()=>{
 const url='https://www.txsmartbuy.gov/esbd/TEST123',alt=url+'-B'
 const agency='Texas agency 001',code='TEST123',title='Change Order Notice for printed decals'
 const tracker=[{id:'ES-X',name:'Bags',agency,code,url,stage:'Preparing',due:'2027-01-09T14:00'}]
 for(const shifted of [false,true,false]){
  const blocks=[url,url,alt].map((link,i)=>({key:'tx'+(i+2),order:i,name:'Texas',state:'TX',checked:at,stale:i===1,
   rows:[[i===2&&shifted?'NEXT123':code,i===1?'Change Order Notice for obsolete gloves':title,
    agency,'2027-01-09',link,0,'','2026-12-08',i?'':'00:00']]}))
  const rows=prepare({blocks,tracker},new Date(at))
  assert.deepEqual(rows,prepare({blocks:blocks.toReversed(),tracker},new Date(at)))
  const original=rows.filter(noticeSearch(url)),next=rows.filter(noticeSearch(alt))
  assert.deepEqual(original.map(x=>x.project),['ES-X'])
  assert.deepEqual(next.map(x=>x.id),[shifted?'NEXT123':code])
  assert.equal(next[0].project,shifted?undefined:'ES-X')
  assert.equal(rows.some(noticeSearch(alt.toLowerCase())),false)
  assert.equal(rows.some(noticeSearch('obsolete gloves')),false)
  for(const r of rows){
   assert.equal(r.phase,'Verify date')
   for(const text of [texasSummary(r),texasReviewHTML(r)]){
    assert.doesNotMatch(text,/p\. 3 |gloves/)
    assert.equal(text.includes('p. 2 '),noticeSearch(url)(r))
    assert.equal(text.includes('p. 4 '),noticeSearch(alt)(r))
   }
  }
 }
})

test('only missing observations carry a UTC absence date across directory export and reappearance',()=>{
 const item={...row,id:'TEST123',label:'=Gloves, "blue"',buyer:'Texas agency 001',
  href:'https://www.txsmartbuy.gov/esbd/TEST123',due:'2027-01-11'}
 const first=register([item],null,at)
 const absent=register([],first,'2026-12-20T01:20:00Z')
 const next=register([],absent,'2026-12-22T01:20:00Z')
 const card=b=>prepare({blocks:[{...b,state:'TX',key:'tx'}],tracker:[]},new Date('2026-12-23T01:20:00Z'))[0]
 const back=card(register([item],next,'2026-12-23T01:00:00Z'))
 const missing=card(next)
 const canceled={...back,phase:'Removed'}
 const [fields,old,live,decision]=noticeCSV([missing,back,canceled]).split('\r\n')
 assert.match(fields,/,missingSinceUTC$/)
 assert.ok(old.includes(`"'=Gloves, ""blue"""`))
 assert.match(old,/"2027-01-11","Removed".*"2026-12-22T01:20:00Z".*"2026-12-20"$/)
 for(const line of [live,decision])assert.match(line,/,""$/)
 assert.doesNotMatch(noticeCSV([back,canceled]),/missingSinceUTC|2026-12-20/)
})

test('title-only directory view isolates additional leads without modifying saved flags',async()=>{
 const {matchesStatus}=await import('../public/directory.js')
 const label='Printed egg cartons'
 const rows=['Other trade','Import match','Tracked','No bid','Screened out','Passed'].map(status=>({status,label}))
 const amendment={label:'Change Order Notice',status:'Other trade',phase:'Verify date',
  texasReview:[{changeTitle:'Change Order Notice for decals'}]}
 const all=[...rows,amendment,{label:'PQL LABEL: General Construction',status:'Other trade'}]
 const before=structuredClone(all)
 const filter=status=>all.filter(r=>matchesStatus(r,status))
 assert.deepEqual(filter('Title matches only'),[rows[0],amendment])
 assert.deepEqual(filter('Supply leads'),[rows[0],rows[1],amendment])
 assert.deepEqual(filter('Import match'),[rows[1]])
 assert.deepEqual(filter('All decisions'),before)
 assert.deepEqual(filter('Other trade'),[rows[0],amendment,all.at(-1)])
 assert.deepEqual(all,before)
})

test('compare visible Bonfire and secondary days without changing ownership, clocks or saved screens',async()=>{
 const {directoryRows}=await import('../public/directory.js')
 const id='RFQ 12-345678',title='Cooling Towels',due='2027-01-12'
 const checked='2026-12-20T15:00:00.000Z',now=new Date(checked)
 const block={key:'bfexample',platform:'Bonfire',state:'FL',name:'Example',initial:false,checked,stale:false,omitted:0,
  rows:[[id,title,'Example',due,'https://office.bonfirehub.com/opportunities/12345',0,'','','10:00 AM','FL']]}
 const copy=(n,date)=>({key:'gc'+n,platform:'GovernmentContracts.us',state:'US',name:'Index',
  checked,stale:false,initial:false,omitted:0,rows:[[id,title+' ('+id+')','Florida · verify issuer',date,
   'https://www.governmentcontracts.us/government-contracts/opportunity-details/'+n+'.htm',0,'','2026-12-17','','FL']]})
 const anchor=copy(1,due),early=copy(2,'2027-01-05'),other=copy(3,'2027-01-10')
 const input=[block,anchor,early,other]
 const original=structuredClone(input)
 const comparison=(blocks,tracker=[],time=now)=>{
  const data={blocks,tracker}
  const rows=directoryRows(data,time)
  assert.deepEqual(rows.map(({dateComparison,...rest})=>rest),prepare(data,time))
  return rows.filter(r=>r.dateComparison)
 }
 const cards=comparison(input)
 assert.equal(cards.length,3)
 assert.deepEqual(cards.map(r=>r.due).sort(),['2027-01-05','2027-01-10',due])
 assert.ok(cards.every(r=>r.status==='Other trade'&&r.phase==='Open'&&!r.project))
 for(const r of [...cards,...comparison(input.toReversed())]){
  assert.match(r.dateComparison,/Bonfire lists 2027-01-12.*2027-01-05, 2027-01-10/)
  assert.ok(noticeCSV([r]).includes(r.dateComparison))
 }
 assert.deepEqual(input,original)
 assert.deepEqual(comparison([block,early]),[])
 assert.deepEqual(comparison([block,anchor]),[])
 assert.deepEqual(comparison(input,[{id:'ES-X',name:title,agency:'Example',code:id,url:block.rows[0][4],due,choice:'pass'}]),[])
 assert.deepEqual(comparison(input,[],new Date(+now+11*3600000+1)),[])
 for(const n of [0,1,2]){
  for(const patch of [{stale:true},{initial:true},{omitted:1},{historyGap:true},{checked:'invalid'}]){
   const blocks=[block,anchor,early]
   blocks[n]={...blocks[n],...patch}
   assert.deepEqual(comparison(blocks),[])
  }
 }
 const edit=(b,i,v)=>{
  const value=structuredClone(b)
  value.rows[0][i]=v
  return value
 }
 for(const [field,value] of [[0,'RFQ 12-345679'],[1,early.rows[0][1]+'!'],[2,'Other · verify issuer'],
  [4,anchor.rows[0][4]],[4,'https://example.org/2.htm'],[6,'2026-12-19'],[7,'2026-12-21'],[9,'GA']])
  assert.deepEqual(comparison([block,anchor,edit(early,field,value)]),[])
 assert.deepEqual(comparison([...input,edit(block,4,'https://second.bonfirehub.com/opportunities/12345')]),[])
 // The advisory retires at the listing's own midnight, with no extra day granted.
 const overnight=[block,anchor,early].map(b=>({...b,checked:'2027-01-06T04:00:00.000Z'}))
 assert.equal(comparison(overnight,[],new Date('2027-01-06T04:59:59Z')).length,2)
 assert.equal(comparison(overnight,[],new Date('2027-01-06T05:00:00Z')).length,0)
})

test('index dates need two visible current details and never stand in for a board',async()=>{
 const {directoryRows}=await import('../public/directory.js')
 const checked='2027-01-06T04:00:00.000Z',now=new Date(checked)
 const id='GH12345',title='Custodial Supplies ('+id+')'
 const copy=(n,due)=>({key:'gc'+n,platform:'GovernmentContracts.us',state:'US',name:'Index',
  checked,stale:false,initial:false,omitted:0,rows:[[id,title,'Pennsylvania · verify issuer',due,
   'https://www.governmentcontracts.us/government-contracts/opportunity-details/'+n+'.htm',1,'','2026-12-17','','PA']]})
 const a=copy(11,'2027-01-05'),b=copy(12,'2027-01-12'),c=copy(13,'2027-01-19')
 const compare=(blocks,time=now)=>{
  const data={blocks,tracker:[]}
  const rows=directoryRows(data,time)
  assert.deepEqual(rows.map(({dateComparison,...r})=>r),prepare(data,time))
  return rows.filter(r=>r.dateComparison)
 }
 for(const blocks of [[a,b,c],[b,c,a],[b,c,a,copy(14,'2027-01-19')]]){
  const hit=compare(blocks)
  assert.equal(hit.length,3)
  for(const row of hit){
   assert.match(row.dateComparison,/Index listings.*2027-01-05, 2027-01-12, 2027-01-19/)
   assert.ok(noticeCSV([row]).includes(row.dateComparison))
   assert.doesNotMatch(row.dateComparison,/Bonfire/)
  }
  const later=compare(blocks,new Date('2027-01-06T05:00:00Z'))
  assert.equal(later.length,2)
  assert.ok(later.every(r=>!r.dateComparison.includes('2027-01-05')))
 }
 assert.deepEqual(compare([a,b],new Date('2027-01-06T05:00:00Z')),[])
 assert.deepEqual(compare([a,b],new Date(+now+11*3600000+1)),[])
 for(const patch of [{stale:true},{initial:true},{omitted:1},{historyGap:true},{checked:'invalid'},{platform:'Bonfire'}])
  assert.deepEqual(compare([a,{...b,...patch}]),[])
 for(const [i,v] of [[0,'GH88888'],[1,'Blankets ('+id+')'],[2,'Other · verify issuer'],[3,a.rows[0][3]],
  [4,a.rows[0][4]],[4,'https://example.org/'],[6,'2027-01-04'],[7,'2027-01-07'],[9,'TX']]){
  const changed=structuredClone(b)
  changed.rows[0][i]=v
  assert.deepEqual(compare([a,changed]),[])
 }
 const unrelated=structuredClone(c)
 unrelated.rows[0][1]='Canceled '+title
 assert.deepEqual(compare([a,b,unrelated]),[])
 assert.deepEqual(compare([a,b,{...c,platform:'Bonfire'}]),[])
})

test('date comparisons stay together in first-visible-deadline order, even with a shared code',async()=>{
 const {groupComparisons}=await import('../public/directory.js')
 const make=(state,id,day)=>({state,id,due:'2027-01-'+day})
 const a=make('PA','00123','05'),b=make('FL','00123','05'),c=make('PA','00567','08')
 const d=make('FL','00123','12'),e=make('PA','00567','15'),f=make('PA','00123','21')
 const dates=[a,b,c,d,e,f]
 assert.deepEqual(groupComparisons(dates),[a,f,b,d,c,e])
 assert.deepEqual(groupComparisons(dates.slice(1)),[b,d,c,e,f])
 assert.deepEqual(dates,[a,b,c,d,e,f])
 assert.deepEqual(groupComparisons([]),[])
})

test('board leads omit stale pages, secondary indexes and decisions while retaining title-only finds and date warnings',async()=>{
 const {matchesStatus}=await import('../public/directory.js')
 const pick=r=>matchesStatus(r,'Board leads')
 const current={status:'Import match',phase:'Open',label:'Custom printed shirts',source:'Example',
  url:'https://example.org/bids/1',checked:at,stale:false}
 const extra={...current,status:'Other trade',platform:'Bonfire',dateComparison:'Check the earlier index day.'}
 const rows=[current,extra,{...current,platform:'JAGGAER'},{...current,platform:'IonWave'}]
 const omitted=[{stale:true},{stale:undefined},{project:'ES-X'},{checked:''},{url:''},{removed:'2026-12-18'},
  {platform:'GovernmentContracts.us'},{platform:'BidAuthor'},{platform:'Unrecognized'},{label:'Drying Tumbler, Laundry'},
  {status:'Other trade',label:'Road paving'},...['Passed','Tracked','Screened out','No bid'].map(status=>({status}))]
 const all=[...rows,...omitted.map(patch=>({...current,...patch}))]
 const before=structuredClone(all)
 assert.deepEqual(all.filter(pick),rows)
 assert.equal(matchesStatus({...current,platform:'BidAuthor'},'Supply leads'),true)
 assert.equal(matchesStatus({...current,stale:true},'Supply leads'),true)
 assert.ok(noticeCSV(all.filter(pick)).includes(extra.dateComparison))
 assert.deepEqual(all,before)
})

test('an earlier index day paired with a tracked Bonfire revision needs verification, never a transferred decision',()=>{
 const time=new Date('2027-01-01T11:30:00Z')
 const id='RFQ 12-345678',title='Printed towels',buyer='Florida · verify issuer'
 const record={id:'ES-900',agency:'Example Transit',code:id,url:'https://sample.bonfirehub.com/opportunities/1000',
  due:'2027-01-12',name:title,stage:'Research hold',parked:true}
 const href=n=>'https://www.governmentcontracts.us/government-contracts/opportunity-details/'+n+'.htm'
 const row=(n,due,posted)=>[id,title+' ('+id+')',buyer,due,href(n),1,'',posted,'','FL']
 const early=row(100,'2027-01-05','2026-12-14'),later=row(200,record.due,'2026-12-22')
 const block={key:'gc1',name:'Index',platform:'GovernmentContracts.us',state:'US',stale:false,
  initial:false,omitted:0,checked:'2027-01-01T04:00:00.000Z'}
 const show=(rows,patch={},tracker=[record],now=time)=>prepare({blocks:[{...block,rows,...patch}],tracker,decisions:[]},now)
 const first=rows=>rows.find(r=>r.url===href(100))
 for(const pair of [[early,later],[later,early]]){
  const list=show(pair),old=first(list)
  assert.equal(old.phase,'Verify date')
  assert.equal(old.status,'Import match')
  assert.equal(old.due,early[3])
  assert.equal(old.project,undefined)
  assert.equal(list.filter(r=>r.project===record.id).length,1)
 }
 const slow={key:'gc23',indexPeriodHours:16}
 const age=ms=>new Date(Date.parse(block.checked)+ms)
 const dayCheck=(patch,hours,ms=0)=>first(show([early,later],patch,[record],age(hours*3600000+ms))).phase
 assert.equal(dayCheck({},11,1),'Open')
 assert.equal(dayCheck(slow,11,1),'Verify date')
 assert.equal(dayCheck(slow,19),'Verify date')
 assert.equal(dayCheck(slow,19,1),'Open')
 for(const patch of [{indexPeriodHours:24},{stale:true},{initial:true},{historyGap:true},{key:'other'}])
  assert.notEqual(dayCheck({...slow,...patch},12),'Verify date')
 assert.equal(first(show([early])).phase,'Open')
 for(const change of [[1,'Other title'],[2,'Another buyer'],[7,'2026-12-12'],[9,'NY'],[6,'2026-12-27'],[5,0]]){
  assert.equal(first(show([early,later.with(...change)])).phase,'Open')
 }
 for(const patch of [{initial:true},{stale:true},{omitted:1},{historyGap:true},{checked:'invalid'}])
  assert.notEqual(first(show([early,later],patch))?.phase,'Verify date')
 for(const patch of [{name:'Another item'},{url:'https://example.org/'},{due:'2027-01-14'}])
  assert.equal(first(show([early,later],{},[{...record,...patch}])).phase,'Open')
 assert.equal(first(show([early,later],{checked:'2027-01-06T11:00:00Z'},[record],new Date('2027-01-06T11:30:00Z'))).phase,'Expired')
})
