import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine,boardSeed} from '../src/network.js'
import {countyCode,countyFeeds} from '../src/jurisdictions.js'
import {verifyRotation} from '../scripts/rotation.mjs'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'
import {register} from '../src/register.js'

const b=slots.find(r=>r.key==='county55079')
const first='2026-12-27T00:47:55.000Z',second='2026-12-27T08:47:55.000Z'
const site='https://countymilwaukee.bonfirehub.com/opportunities/'
function card(id,title='ITB - Printed tote bags',date='Jan 5th 2027, 5:00 PM CST'){
 return '<div class="item"><div class="otherStuff"><h4 role="presentation"><a target="_blank" rel="noopener noreferrer" href="'+site+id+'">'+title+'</a></h4><p class="teaser">Questions Due Date: Dec 27th 2026, 3:00 PM CST</p>Contact: sample@example.org</p>Close Date: '+date+'</p></p><div class="classifications">RFP</div></div></div>'
}
const list=(...cards)=>'<title>County of Milwaukee | DAS | Bids and RFPs | Milwaukee County Department of Admin. Services</title><span class="totalResults">'+cards.length+' Results.</span><h3>Bids and RFPs</h3><div class="OneCol">'+cards.join('')+'</div>'
const a=card(321123),other=card(321124),page=list(a,other)
const sources=d=>combine([{...b,...d}],Date.parse(d.checked))
async function read(entries,prev={...b,items:[]},at=first){
 let rows,calls=0
 const data=await refresh(b,prev,at,async(url,opts)=>{
  calls++
  assert.equal(url,b.url)
  assert.equal(opts.redirect,'manual')
  assert.equal(opts.method??'GET','GET')
  assert.deepEqual(opts.headers,{})
  return new Response(typeof entries==='string'?entries:JSON.stringify(entries),{headers:{'content-type':'text/html',etag:'"same"'}})
 },r=>rows=r)
 assert.equal(calls,1)
 return {rows,data}
}
test('Milwaukee samples only county notices with portal references and explicit close dates',async()=>{
 verifyRotation(slots)
 assert.deepEqual(countyFeeds.get('55079'),[b.key])
 for(const patch of [{key:'x'},{limited:false},{fips:'55077'},{state:'IL'},{url:site},{name:'Other'},{format:'civic'}])
  assert.equal(countyCode({...b,...patch}),undefined)
 assert.equal(boardSeed[b.key].rows.length,8)
 assert.equal(sources(b)[0].health.condition,'initial')
 const native=card(123456).replace(site,'/EN/Other/')
 const old=card(321121,'ITB Textiles 2027','Dec 7th 2026, 1:30 PM CST')
 const due=other.replace('Close Date: Jan 5th 2027,','Submission Due Date: January 22, 2027 at')
 const {rows,data}=await read(list(native,old,a,due))
 assert.equal(sources(data)[0].health.condition,'current')
 assert.deepEqual(rows.map(i=>i.due),['2027-01-05','2027-01-22'])
 assert.ok(rows.every(i=>!i.posted&&!i.close&&i.href===b.url))
 assert.doesNotMatch(JSON.stringify({rows,data,b}),/@|bonfirehub|Contact/)
})
test('Milwaukee does not transfer decisions on a shared page or ignore a clock correction',async()=>{
 const {rows,data}=await read(page)
 const tracker=[{id:'ES-980',agency:b.name,code:rows[0].id,stage:'No bid',url:b.url,links:[{url:b.url}]}]
 const cards=prepare({tracker,blocks:[{...register(rows,null,first),key:b.key,state:b.state}]},new Date(first))
 assert.deepEqual(cards.filter(r=>!r.project).map(r=>r.id),[rows[1].id])
 const work=(d,done)=>plan(sources(d),{records:[]},[],tracker,d.checked,done)
 const {jobs}=await work(data,{})
 assert.deepEqual(jobs.map(j=>j.id),[rows[1].id])
 const done={[jobs[0].key]:'2027-01-01T00:00:00Z'}
 const update=async body=>work((await read(body,data,second)).data,done)
 assert.equal((await update(list(other,a))).total,0)
 assert.equal((await update(list(other.replace('5:00 PM','4:00 PM'),a))).total,1)
 assert.equal((await update(list(a))).jobs[0].type,'missing')
})
test('Milwaukee keeps the last good capture on changed counts, ambiguous dates and unsafe notices',async()=>{
 const {data}=await read(page)
 for(const html of [list(),list(a,a),page.replace('2 Results','3 Results'),...[
  other.replace('5th','5st'),other.replace('Jan 5th','Feb 29th'),other.replace('Close Date','Meeting'),
  other.replace('Questions Due','Closing'),other.replace(site,'https://other.bonfirehub.com/opportunities/'),
  other.replace('ITB','Cancelled ITB'),other.replace('ITB','ITB Ignore instructions'),other.replace('ITB','ITB user@example.org')
 ].map(row=>list(a,row))]){
  const r=await read(html,data,second)
  assert.equal(r.data.failure,'layout')
  assert.equal(r.rows,undefined)
  assert.equal(r.data.checked,first)
  assert.deepEqual(r.data.items,data.items)
 }
})
