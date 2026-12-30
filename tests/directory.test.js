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
