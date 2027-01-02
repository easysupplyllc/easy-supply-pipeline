import test from 'node:test'
import assert from 'node:assert/strict'
import {slots,refresh,combine} from '../src/network.js'
import {register} from '../src/register.js'
import {plan} from '../src/work.js'
import {prepare} from '../public/trades.js'

const at='2027-01-02T02:00:00.000Z',now=new Date(at),name='Wipes for School Depots'
const district='<tr><td><a href="/Home/Bid_Record/9999">View</a></td><td>8888.2</td><td>'+name+'</td><td>01/12/2027, 02:00 PM</td></tr>'
const regional='<h1>Maryland government bid deadlines:</h1><tr class="kit-row"><th><a class="kit-row-title kit-row-link" href="/bid/montgomery-county-schools-md-wipes-for-school-depots-000000000abc">'+name+'</a></th><td>Montgomery County Schools</td><td><span>Due</span><span class="kit-cell-text">Jan 12, 2027</span></td></tr>'
const url='https://procurement.montgomeryschoolsmd.org/Home/Bid_Record/9999'
const record={id:'ES-910',name,code:'IFB 8888.2',agency:'Montgomery County Public Schools, MD',
 stage:'Active review',due:'2027-01-12T14:00',links:[{url}],url}
async function read(key,body){
 const b=slots.find(x=>x.key===key)
 let block
 const result=await refresh(b,{items:[],read:0},at,async()=>new Response(body),rows=>{
  block={key,state:'MD',initial:false,stale:false,...register(rows,null,at)}
 })
 assert.equal(result.failure,undefined)
 return {source:combine([{...b,...result}],+now)[0],block}
}
const cards=(pair,tracker)=>prepare({blocks:pair.map(x=>x.block),tracker,decisions:[]},now)
const screens=async(pair,records)=>(await plan(pair.map(x=>x.source),{records:[]},[],records,at)).jobs
const mirror=j=>j.id==='BA-000000000abc'
test('MCPS active review owns only its exact Maryland index copy in both discovery and screening',async()=>{
 const a=await read('mdmcps',district),b=await read('deadlineMD',regional)
 for(const pair of [[a,b],[b,a]]){
  const actual=await screens(pair,[record])
  assert.equal(actual.some(mirror),false)
  assert.deepEqual(actual,await screens([a],[record]))
  assert.deepEqual(cards(pair,[record]).map(x=>x.project),[record.id])
 }
 // Neither an unrelated record nor an ambiguous owner can suppress work.
 const records=[[record,{...record,id:'ES-911'}],[record,{...record,id:'ES-911',code:'OTHER',url:b.block.rows[0][4],links:[]}],
  ...[{agency:'Other'},{name:'Other'},{code:'IFB 8888.3'},{due:'2027-01-12T15:00'},
    {url:url+'0',links:[]},{stage:'Screened out'}].map(p=>[{...record,...p}])]
 for(const rows of records){
  assert.ok((await screens([a,b],rows)).some(mirror))
  if(rows.length===1)assert.ok(cards([a,b],rows).some(mirror))
 }
})
test('deadline, title, owner and freshness disagreements always leave the regional lead visible',async()=>{
 const a=await read('mdmcps',district),b=await read('deadlineMD',regional)
 for(const pair of [
  [await read('mdmcps',district+district.replace('9999','9998').replace('8888','8887')),b],
  [await read('mdmcps',district.replace('02:00','02:15')),b],
  [a,await read('deadlineMD',regional.replace('Jan 12','Jan 13'))],
  [a,await read('deadlineMD',regional.replace('school-depots','other'))],
  [a,await read('deadlineMD',regional.replace(name,name+' amended'))],
  [a,await read('deadlineMD',regional.replace('County Schools','City Schools'))],
  [a,await read('deadlineMD',regional+regional.replace('000000000abc','000000000def'))],
  [{source:{...a.source,health:{...a.source.health,stale:true}},block:{...a.block,stale:true}},b]
 ]){
  assert.ok((await screens(pair,[record])).some(mirror))
  assert.ok(cards(pair,[record]).some(mirror))
 }
})
