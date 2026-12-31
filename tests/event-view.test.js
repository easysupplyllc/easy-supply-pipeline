import test from 'node:test'
import assert from 'node:assert/strict'
import {eventView} from '../src/event-view.js'
import {index,projects,snapshot} from '../src/pipeline.js'
import worker from '../src/worker.js'
import {plan} from '../src/work.js'
import {output} from '../src/output.js'

const first={id:'ES-940',code:'B1234567',agency:'City of Philadelphia',stage:'Active review',
 due:'2027-01-20T13:00',revision:'one',links:[{url:'https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId=B1234567&external=true&parentUrl=close'}]}
const second={...first,id:'ES-941',revision:'two',due:'2027-01-20T13:00:00-05:00'}
const pair=patch=>eventView({records:[first,{...second,...patch}]}).records
test('one event row retains both revisions, decisions remain separate under reconciliation',async()=>{
 const records=pair({})
 assert.deepEqual(records.map(p=>p.groupedUnder),[undefined,first.id])
 assert.deepEqual(records.map(p=>p.relatedProjects),[[second.id],[first.id]])
 assert.equal(first.relatedProjects,undefined)
 const choices=records.map(p=>({id:p.id,revision:p.revision,choice:'produce'}))
 const result=await plan([],{records:[]},choices,records,'2027-01-19T15:00:00Z')
 assert.deepEqual(result.jobs.map(j=>[j.project,j.type]),records.map(r=>[r.id,'check source']))
 const docs=records.map(p=>({...p,files:['decision','rfq'].map(path=>({path,sha256:'test',revision:p.revision}))}))
 assert.deepEqual(output('2027-01-19',docs,{'2027-01-18':[first],'2027-01-19':[second]}).ids,[])
})
test('different or ambiguous cutoff remains visible and held, unrelated or archived records stay independent',()=>{
 for(const due of ['2027-01-20T13:01','2027-01-20T13:00-04:00',null]){
  assert.ok(pair({due}).every(p=>!p.groupedUnder&&p.relatedProjects.length===1))
 }
 for(const patch of [{links:[]},{agency:'Other'},{code:'B1234568'},{parked:true},{stage:'Screened out'}]){
  assert.ok(pair(patch).every(p=>!p.groupedUnder&&!p.relatedProjects))
 }
})
test('every linked detail keeps original assets and rejects direct decisions before storage',async()=>{
 const base='https://unit.example'
 for(const p of index.records.filter(p=>p.relatedProjects)){
  const env={PUBLIC_READ_ONLY:'true',REVIEW_LOG:{getByName(){throw Error('unexpected storage')}}}
  const res=await worker.fetch(new Request(base+'/api/projects/'+p.id),env)
  const {record}=await res.json()
  assert.deepEqual(record.relatedProjects,p.relatedProjects)
  assert.deepEqual(record.files,snapshot.records.find(q=>q.id===p.id).files)
  assert.equal(projects.records.find(q=>q.id===p.id).groupedUnder,p.groupedUnder)
  for(const choice of ['pass','produce','reset']){
   const body=JSON.stringify({id:p.id,version:index.version,revision:p.revision,previous:0,choice})
   const req=new Request(base+'/api/decisions',{method:'POST',body,headers:{Origin:base,'Content-Type':'application/json','Content-Length':String(body.length)}})
   assert.equal((await worker.fetch(req,env)).status,409)
  }
 }
})
test('only explicitly resolved issuer duplicates collapse into linked, independent history',()=>{
 const archived={...second,stage:'Screened out',parked:true,milestone:'Archived duplicate · '+first.id,files:[{path:'history'}]}
 const view=(...records)=>eventView({records}).records
 const [copy,root]=view(archived,first)
 assert.deepEqual(root,{...first,archivedProjects:[second.id]})
 assert.deepEqual(copy,{...archived,groupedUnder:first.id,archiveOf:first.id})
 assert.deepEqual(view(first,archived),[root,copy])
 for(const patch of [{parked:false},{stage:'Research hold'},{links:[]},{milestone:'Archived duplicate · ES-999'},
  {due:'2027-01-20T13:01'},{due:'2027-01-20T13:00-04:00'}]){
  const other={...archived,...patch}
  assert.deepEqual(view(first,other),[first,other])
 }
 for(const third of [{...first,id:'ES-942',links:[]},{...first,id:'ES-942'}]){
  assert.ok(view(first,third,archived).every(p=>!p.archiveOf&&!p.archivedProjects))
 }
})
test('resolved history remains addressable from the index and either detail with original evidence',async()=>{
 for(const p of index.records.filter(r=>r.archiveOf||r.archivedProjects)){
  const res=await worker.fetch(new Request('https://unit.example/api/projects/'+p.id),{PUBLIC_READ_ONLY:'true'})
  const {record}=await res.json()
  assert.deepEqual(record.files,snapshot.records.find(r=>r.id===p.id).files)
  assert.deepEqual(record.archivedProjects,p.archivedProjects)
  assert.equal(record.archiveOf,p.archiveOf)
  assert.ok(!record.relatedProjects)
 }
})
test('a verified issuer detail cannot earn a second delivery under the PA suffix',()=>{
 const files=revision=>['decision','rfq'].map(path=>({revision,path,sha256:'test'}))
 const a={...first,agency:'City of Philadelphia, PA',files:files(first.revision)}
 const b={...second,files:files(second.revision)}
 const ledger={'2027-01-10':[a],'2027-01-11':[b]}
 const count=records=>output('2027-01-11',records,ledger)
 assert.deepEqual(count([a,b]).ids,[])
 assert.equal(count([a,b]).pace.firstDeliveries,1)
 assert.deepEqual(count([{...a,files:[]},b]).ids,[b.id])
 assert.deepEqual(count([{...a,agency:'Other'},b]).ids,[b.id])
})
test('PHL public detail with or without the close hint shares one event and keeps both holds',async()=>{
 const url=first.links[0].url.replace('&parentUrl=close','')
 const bare={...second,agency:'City of Philadelphia, PA',links:[{url}]}
 for(const rows of [[first,bare],[bare,first]]){
  const records=eventView({records:rows}).records
  assert.deepEqual(records.map(r=>r.groupedUnder),[undefined,rows[0].id])
  const jobs=(await plan([],{records:[]},[],records,'2027-01-19T15:00:00Z')).jobs
  assert.deepEqual(jobs.map(j=>j.project).sort(),[first.id,second.id])
  assert.ok(jobs.every(j=>j.type==='check source'))
 }
 const archived={...bare,stage:'Screened out',parked:true,milestone:'Archived duplicate · '+first.id}
 assert.equal(pair(archived)[1].archiveOf,first.id)
 for(const other of [url+'&parentUrl=other',url+'&docId=B1234568',url+'#other',
  url.replace('true','false'),url.replace('phila.gov','example.org'),url.replace('4567','4568')]){
  assert.ok(pair({links:[{url:other}]}).every(p=>!p.relatedProjects&&!p.groupedUnder))
 }
})

function wflPair(){
 const agency='Wayne-Finger Lakes BOCES',code='WFL 2027-62'
 const detail='https://wflboces.ionwave.net/PublicDetail.aspx?'
 const files=[
  {sha256:'f8b88a059819a87e9b3902e94b02dd57b9f58629de7cf4c7a7b6b7ce41c2fa9c',size:684701},
  {sha256:'572e136277c050a1f2bb71642f94714142696adb61fad888b43ae4e0c3c719ec',size:528028}
 ]
 const a={...first,agency,code:code+' Add. 1',files,revision:undefined,stage:'Research hold',
  links:[{url:detail+'SourceType=1&bidID=358'}]}
 const b={...second,agency,code,files,uncertain:true,
  links:[{url:detail+'e=UTYlFWdJ6Kn-8u1N9Y8fQhY7dCuo6SriVwenoRcglG9fZ2Gp8QvcYAlrvPTIfcA5'}]}
 return [a,b]
}
test('reviewed WFL aliases share a display row, retaining both jobs, revisions and independent deadline checks',async()=>{
 const [a,b]=wflPair()
 for(const records of [[a,b],[b,a]]){
  const view=eventView({records}).records
  assert.deepEqual(view.filter(x=>!x.groupedUnder).map(x=>x.id),[b.id])
  assert.deepEqual(view.map(p=>p.relatedProjects),[[records[1].id],[records[0].id]])
  assert.ok(records.every(p=>!p.relatedProjects))
  const choices=[{id:b.id,revision:b.revision,choice:'produce',sequence:7}]
  const q=await plan([],{records:[]},choices,records,'2027-01-19T15:00:00Z')
  assert.deepEqual(q.jobs.map(j=>[j.project,j.type,j.sequence]).sort(),[[a.id,'check source',0],[b.id,'check source',7]])
  assert.ok(q.issues.includes(b.id+' verify issuer deadline'))
 }
 const conflicting=eventView({records:[a,{...b,due:'2027-01-20T13:30'}]})
 assert.ok(conflicting.records.every(p=>!p.groupedUnder&&p.relatedProjects.length===1))
})
test('WFL requires exact tenant detail, issuer, code and both original file bindings',()=>{
 const [a,b]=wflPair()
 for(const patch of [{code:b.code+' Add. 2'},{agency:'Other'},{links:[]},{links:[...a.links,...b.links]},
  {links:[{url:a.links[0].url+'0'}]},{links:[{url:b.links[0].url+'#'}]},
  {files:a.files.slice(1)},{files:a.files.slice(0,1)},{files:[a.files[0],{...a.files[1],size:1}]},
  {files:[{...a.files[0],sha256:'a'.repeat(64)},a.files[1]]}]){
  const other={...a,...patch}
  assert.deepEqual(eventView({records:[other,b]}).records,[other,b])
 }
 const archived={...a,parked:true,stage:'Screened out',milestone:'Archived duplicate · '+b.id}
 const [old,current]=eventView({records:[archived,b]}).records
 assert.equal(old.archiveOf,b.id)
 assert.deepEqual(current.archivedProjects,[a.id])
 assert.equal(current.uncertain,true)
 assert.equal(current.relatedProjects,undefined)
})
test('reviewed addendum aliases never double count valid deliveries or consume credit without evidence',()=>{
 const records=wflPair().map((p,i)=>{
  const revision='rev'+i
  return {...p,revision,files:p.files.concat(['decision','rfq'].map(path=>({path,revision,sha256:'test'})))}
 })
 const ledger={'2027-01-10':[records[0]],'2027-01-11':[records[1]]}
 assert.equal(output('2027-01-11',records,ledger).pace.firstDeliveries,1)
 records[0].files.pop()
 assert.deepEqual(output('2027-01-11',records,ledger).ids,[records[1].id])
})
test('an earlier disputed cutoff cannot silently release the later sibling for preparation',async()=>{
 for(const [a,b] of [[first,second],wflPair()]){
  const expired={...a,due:'2027-01-19T09:00'}
  const current={...b,uncertain:false}
  const choices=[{id:b.id,revision:b.revision,choice:'produce',sequence:8}]
  const records=[expired,current]
  assert.ok(eventView({records}).records.every(p=>p.relatedProjects&&!p.groupedUnder))
  const queue=(now,pair=records)=>plan([],{records:[]},choices,pair,now)
  const at='2027-01-19T14:00:00Z'
  const q=await queue(at)
  assert.deepEqual(q.jobs.map(j=>[j.project,j.type,j.sequence,j.relatedProjects]),[[b.id,'check source',8,[a.id]]])
  const past=await queue('2027-01-20T18:00:00Z')
  assert.equal(past.total,0)
  assert.ok(!past.issues.some(s=>s.includes('duplicate issuer event')))
  const separate=await queue(at,[{...expired,links:[]},current])
  assert.deepEqual(separate.jobs.map(j=>[j.project,j.type]),[[b.id,'prepare']])
 }
})
test('dated retirement requires explicit matching navigation, review, original pair and a unique live target',async()=>{
 const [a,b]=wflPair()
 const old={...a,stage:'Archived duplicate',parked:true,duplicateOf:b.id,
  revision:'2027-01-10-R01',milestone:'Archived duplicate · Jan 10, 2027',
  review:{version:'2027-01-10-R01',complete:false,viable:false},
  links:[...a.links,{url:'/#'+b.id}]}
 const view=(patch={},target={},extra=[])=>eventView({records:[{...old,...patch},{...b,...target},...extra]}).records
 const [copy,current]=view()
 assert.equal(copy.archiveOf,b.id)
 assert.equal(copy.groupedUnder,b.id)
 assert.deepEqual(copy.links,a.links)
 assert.equal(old.links.length,2)
 assert.deepEqual(current,{...b,archivedProjects:[a.id]})
 for(const patch of [{duplicateOf:a.id},{duplicateOf:null},{parked:false},{stage:'Screened out'},
  {milestone:'Archived duplicate · Jan 11, 2027'},{revision:undefined},{review:{...old.review,viable:true}},
  {review:{...old.review,complete:true}},{review:{...old.review,version:'old'}},
  {links:a.links},{links:[...old.links,{url:'/#ES-999'}]},{files:a.files.slice(1)},{due:'2027-01-20T13:01'}])
  assert.ok(view(patch).every(p=>!p.groupedUnder&&!p.archivedProjects))
 for(const target of [{parked:true},{duplicateOf:a.id},{links:[]},{id:old.id}])
  assert.ok(view({},target).every(p=>!p.groupedUnder&&!p.archivedProjects))
 assert.ok(view({},{},[{...b,id:'ES-942'}]).every(p=>!p.archiveOf&&!p.archivedProjects))
 const decisions=[{id:a.id,revision:old.revision,choice:'produce',sequence:6}]
 const q=await plan([],{records:[]},decisions,[old,b],'2027-01-19T15:00:00Z')
 assert.deepEqual(q.jobs.map(j=>[j.project,j.type,j.sequence]),[[b.id,'check source',0]])
})
test('release gate separates resolved navigation only, even for a single selected archive',async()=>{
 const {audit}=await import('../scripts/verify-release.mjs')
 const [a,b]=wflPair()
 const old={...a,stage:'Archived duplicate',parked:true,duplicateOf:b.id,
  revision:'2027-01-10-R01',milestone:'Archived duplicate · Jan 10, 2027',
  review:{version:'2027-01-10-R01',complete:false,viable:false},links:[...a.links,{url:'/#'+b.id}]}
 for(const f of old.files)f.path='/unexpected'
 const check=records=>audit({records,ids:[old.id]})
 await assert.rejects(check([old,b]),/Unexpected location/)
 for(const records of [[old],[old,{...b,due:null}],[{...old,links:[...old.links,{url:'/other'}]},b],
  [{...old,links:[...old.links,{url:'http://example.org'}]},b]])
  await assert.rejects(check(records),/Invalid URL|Invalid source/)
})

test('parked ESBD screens share one searchable event without assigning a numbered buyer or combining evidence',async()=>{
 const {directoryRows,issuerNoticeHTML,noticeSearch}=await import('../public/directory.js')
 const {esbdRecord}=await import('../public/esbd-dates.js')
 const code='304T-27-888.1',url='https://www.txsmartbuy.gov/esbd/'+code
 const a={...first,links:[{url}],code,name:'Example goods',agency:'Texas agency',parked:true,stage:'Screened out',
  due:'2027-01-20',files:[{path:'first'}]}
 const b={...a,id:second.id,revision:'two',files:[]}
 const detail=records=>eventView({records}).records
 const [root,peer]=detail([a,b])
 assert.deepEqual(root,{...a,screenPeers:[b.id]})
 assert.deepEqual(peer,{...b,groupedUnder:a.id,screenPeers:[a.id]})
 assert.deepEqual(detail([b,a]),[peer,root])
 assert.equal(esbdRecord({id:code,buyer:'Texas agency 304',due:a.due},[a,b]),undefined)
 const tracker=[a,b].map(({links,...p})=>({...p,url}))
 const cards=()=>directoryRows({tracker,blocks:[]},new Date('2027-01-10T12:00:00Z'))
 assert.equal(cards().length,1)
 assert.ok(noticeSearch(b.id)(cards()[0]))
 assert.ok(issuerNoticeHTML(cards()[0]).includes('#'+b.id))
 tracker[1].choice='pass'
 assert.equal(cards().length,2)
 for(const patch of [{stage:'Research hold'},{parked:false},{agency:'Texas agency 304'},
  {code:'OTHER'},{name:'Different product'},{due:'2027-01-21'},{due:a.due+'T10:00'},
  {links:[{url:url+'?copy'}]},{links:[{url},{url:'https://example.org/'}]},
  {review:{complete:true}},{milestone:'Archived duplicate · ES-940'}]){
  const changed={...b,...patch}
  assert.deepEqual(detail([a,changed]),[a,changed])
 }
 const c={...b,id:'ES-942',agency:'Texas agency 304'}
 assert.deepEqual(detail([a,b,c]),[a,b,c])
})
