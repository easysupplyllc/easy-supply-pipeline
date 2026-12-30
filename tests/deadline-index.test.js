import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,boardSeed,dueAt,combine} from '../src/network.js'
import {stateGuides} from '../src/state-sources.js'
import {parseBoard} from '../src/boards.js'
import {plan} from '../src/work.js'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
const pages=slots.filter(b=>b.format==='deadlineIndex')
const at='2026-12-30T21:00:00Z'
test('each preexisting index gap gets one indirect scan in 64 hours without inflating state portal totals',()=>{
 assert.deepEqual(new Set(pages.filter(b=>stateGuides.has(b.state)).map(b=>b.state)),new Set([...stateGuides.keys()].filter(state=>state!=='ID')))
 const seen=new Set()
 for(let h=0;h<64;h++){
  const visits=slots.filter(b=>dueAt(b,h)&&new URL(b.url).host==='bidauthor.com')
  assert.equal(visits.length,1)
  if(visits[0].format==='deadlineIndex')seen.add(visits[0].key)
 }
 assert.equal(seen.size,32)
 for(const b of pages)assert.ok(boardSeed[b.key].rows.length)
 const bad=pages.find(b=>b.slot===63)
 assert.throws(()=>verifyRotation([...slots,{...bad,key:'extra',url:bad.url+'/extra'}]),/budget/)
 const p=jurisdictionReport(combine(pages,Date.parse(at)),'VA').states[0].portal
 assert.equal(p.status,'gap')
 assert.equal(p.indirect.feeds[0].key,'deadlineVA')
})
const board=pages.find(b=>b.state==='VA')
const html='<h1>Virginia government bid deadlines: 1 close this week</h1><tr class="kit-row"><th><a class="kit-row-title kit-row-link" href="/bid/buyer-va-blankets-123456abcdef">Blankets</a></th><td>Test Buyer</td><td><span>Due<!-- --> </span><span class="kit-cell-text">Jan 8, 2027</span></td></tr>'
test('bind region, date and detail; reject interstitials, redirects and conflicting rows',()=>{
 assert.equal(parseBoard(board,html).items[0].due,'2027-01-08')
 for(const s of [html+html,html.replace('Virginia','Maine'),html.replace('/bid/','//example.org/'),html.replace('Jan 8','Feb 31'),'<h1>Access</h1>'])assert.throws(()=>parseBoard(board,s))
})
test('one job per shared index URL and day; retain conflicting date',async()=>{
 const row=parseBoard(board,html).items[0]
 const run=async due=>(await plan([{key:'deadlineVA',status:'updated',items:[row]},{key:'syndication',status:'updated',items:[{...row,due}]}],{records:[]},[],[],at)).jobs
 assert.deepEqual((await run(row.due)).map(j=>j.feed),['syndication'])
 assert.equal((await run('2027-01-10')).length,2)
 const prior={key:'syndication',status:'updated',items:[],missing:{items:[{...row,missingSince:at}]}}
 const q=await plan([prior,{key:'deadlineVA',status:'updated',items:[row]}],{records:[]},[],[],at)
 assert.deepEqual(q.jobs.map(j=>j.type),['missing'])
})
