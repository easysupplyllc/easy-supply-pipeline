import test from 'node:test'
import assert from 'node:assert/strict'
import {montgomeryUrl} from '../public/notice-key.js'
import {prepare} from '../public/trades.js'
import {feeds,extract} from '../src/markets.js'
import {register} from '../src/register.js'
import {noticeChanges,review} from '../src/review.js'
import {retain} from '../src/backlog.js'
import {plan} from '../src/work.js'

const id='3456789',label='Printed school tote bags',href=montgomeryUrl+'&number='+id
const at='2026-12-26T14:00:00.000Z',buyer='School Department'
const raw={description:label,number:id,department:buyer,issuancedate:'2026-12-12',status:'Active'}
const rows=['2027-01-12','2027-01-14'].map(closingdate=>({...raw,closingdate}))
const {items}=extract(feeds.find(f=>f.key==='mdopen'),JSON.stringify(rows))
const [a,b]=items
const source=(items,missing)=>({key:'mdopen',items,missing,status:'updated',read:items.length})
const pass={id:'ES-900',stage:'No bid',code:id,agency:buyer,url:href,links:[{url:href}],due:a.due}
const index={...a,state:'MD',buyer:'Maryland · verify issuer',label:label+' ('+id+')',
 href:'https://www.governmentcontracts.us/government-contracts/opportunity-details/77.htm'}
const run=(s,gc=[],receipts={},now=at,records=[])=>plan([s,{key:'gc',items:gc,status:'updated'}],{records:[]},[],records,now,receipts)
const defer=out=>Object.fromEntries(out.jobs.map(j=>[j.key,'2027-02-01T00:00:00Z']))
test('county dates survive partial and complete disappearance without treating a normal correction as a withdrawal',()=>{
 assert.equal(items.length,2)
 assert.deepEqual(noticeChanges(items,[b,a]),{added:[],revised:[],removed:[]})
 assert.deepEqual(noticeChanges(items,[b]).revised,[id])
 const one=source([b]),empty=source([])
 const lost=retain(null,source(items),one,at)
 assert.deepEqual(lost.items.map(i=>i.due),[a.due])
 const gone=retain(lost,one,empty,at)
 assert.deepEqual(gone.items.map(i=>i.due).sort(),[a.due,b.due])
 assert.deepEqual(retain(gone,empty,one,at),lost)
 assert.equal(retain(gone,empty,source(items),at).items.length,0)
 assert.equal(retain(null,source([a]),one,at).items.length,0)
 const first=register(items,null,at),partial=register([b],first,at),removed=register([],partial,at)
 for(const prior of [first,partial,removed,register([a],removed,at)]){
  assert.equal(prior.rows.length,2)
  const view=prepare({tracker:[pass],blocks:[{...prior,key:'mdopen',state:'MD'}]},new Date(at))
  const unlinked=view.filter(r=>!r.project)
  assert.equal(unlinked.length,2)
  assert.ok(unlinked.every(r=>r.phase===(r.removed?'Removed':'Verify date')))
 }
 assert.equal(register([b],register([a],null,at),at).rows.length,1)
 const summary=review([source(items)],[pass],at,at.slice(0,10),'2027-02-01',[])
 assert.equal(summary.known.length,0)
 assert.deepEqual(summary.queue.map(j=>j.due),[a.due,b.due])
})
test('concurrent official dates force independent verification with and without an exact matching index',async()=>{
 const alone=await run(source([a]))
 const both=await run(source(items),[],defer(alone),at,[pass])
 assert.equal(both.total,2)
 assert.ok(both.jobs.every(j=>j.type==='verify date'&&!j.project&&j.due===null&&j.deadlineChecks.length===2))
 const all=await run(source(items),[index],defer(both),at,[pass])
 assert.equal(all.total,3)
 assert.equal(new Set(all.jobs.map(j=>j.key)).size,3)
 for(const j of all.jobs){
  assert.equal(j.type,'verify date')
  assert.equal(j.due,null)
  assert.deepEqual(j.deadlineChecks.map(c=>c.due),[a.due,b.due,index.due])
 }
 assert.equal((await run(source([b,a]),[index],defer(all))).total,0)
 assert.equal((await run({...source(items),status:'failed'},[index],defer(all))).total,3)
 const lost=retain(null,source(items),source([b]),at)
 const partial=await run(source([b],lost),[index],defer(all))
 assert.deepEqual(partial.jobs.map(j=>j.type).sort(),['missing','verify date','verify date'])
 const later=await run(source([b],lost),[],defer(partial),'2027-01-13T05:00:00Z')
 assert.equal(later.total,1)
 assert.ok(later.jobs[0].deadlineChecks[0].elapsed)
 assert.equal(later.jobs[0].due,null)
 assert.equal((await run(source(items),[],{},'2027-01-15T05:00:00Z')).total,0)
 const other={...a,label:label+' lot 2'}
 const separate=await run(source([...items,other]))
 assert.equal(separate.jobs.filter(j=>j.type==='screen'&&j.label===other.label).length,1)
})
test('a conflicting official posting blocks a linked preparation choice and discloses each issue date',async()=>{
 const {deadlineSources}=await import('../public/markets.js')
 const project={...pass,stage:'Preparing',revision:5,due:'2027-01-12T12:00'}
 const copy={...a,posted:'2026-12-19'}
 const out=await plan([source([a,copy])],{records:[]},[{id:project.id,revision:5,choice:'produce'}],[project],at)
 assert.deepEqual(out.jobs.map(j=>j.type),['check source','verify date','verify date'])
 assert.ok(out.issues.includes(project.id+' verify county listings'))
 const html=deadlineSources(out.jobs[1])
 assert.match(html,/Posted Dec 12, 2026/)
 assert.match(html,/Posted Dec 19, 2026/)
 assert.equal(out.jobs[1].deadlineChecks.length,2)
 const links=Array.from({length:12},(_,n)=>({...index,href:index.href.replace('77.htm',100+n+'.htm')}))
 const many=await run(source(items),links)
 assert.equal(many.total,14)
 assert.equal(many.jobs.filter(j=>j.deadlineChecks.length===14).length,1)
 assert.equal(many.jobs.filter(j=>j.deadlineGroup?.observations===14&&j.deadlineChecks.length===2).length,13)
 assert.equal((await run(source([b,a]),links.reverse(),defer(many))).total,0)
})
