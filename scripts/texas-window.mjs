// Offline only. node scripts/texas-window.mjs coverage.json directory.json [prior.json]
// Save only window privately. A field change is page-local evidence, never an
// amendment, a unique opportunity count, or a replacement for the full audit.
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import {slots,dueAt} from '../src/network.js'
import {partialTexas,texasFrame} from './texas-audit.mjs'

const boards=slots.filter(b=>b.format==='tx')
const number=b=>Number(new URL(b.url).searchParams.get('page')||1)
const hour=3600000,offset=47*60000
const fields={title:1,due:3,link:4,fit:5,posted:7,clock:8,state:9}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('base64url')
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function check(ok){if(!ok)throw Error('Invalid Texas register checkpoint')}
function fingerprint(r){
 check(r.length>=7&&r.length<=10&&r.every((v,i)=>i===5?v===0||v===1:typeof v==='string'))
 return [digest([r[0],r[2]]),...Object.entries(fields).map(([key,index])=>digest([key,r[index]]))]
}
function unpack(w){
 const tick=(Date.parse(w.through)-offset)/hour
 check(Number.isSafeInteger(tick)&&tick>0&&new Date(tick*hour+offset).toISOString()===w.through)
 const data=JSON.parse(gunzipSync(Buffer.from(w.gzip,'base64'),{maxOutputLength:48000000}))
 check(Array.isArray(data)&&data.length===boards.length&&digest(['tx-fields-v1',w.through,data])===w.digest)
 for(const board of boards){
  const page=data[number(board)-1]
  if(page===null)continue
  const time=Date.parse(page.checked),due=Math.floor((time-offset)/hour)
  check(Number.isFinite(time)&&new Date(time).toISOString()===page.checked&&dueAt(board,due)&&
   due<=tick&&tick-due<8&&['downloaded','revalidated'].includes(page.retrieval)&&
   Array.isArray(page.rows)&&page.rows.length<=3000)
  let previous=''
  for(const row of page.rows){
   check(Array.isArray(row)&&row.length===Object.keys(fields).length+1&&
    row.every(x=>typeof x==='string'&&/^[\w-]{43}$/.test(x))&&row[0]>previous)
   previous=row[0]
  }
 }
 return {tick,data}
}
function compare(page,before,after){
 if(after.retrieval==='revalidated'&&!same(before.rows,after.rows))
  throw Error('Changed Texas register on 304 page '+page)
 const prior=new Map(before.rows.map(row=>[row[0],row]))
 let shared=0,changed=0
 const changes={}
 for(const row of after.rows){
  const old=prior.get(row[0])
  if(!old)continue
  shared++
  let edited=false
  for(const [i,key] of Object.keys(fields).entries())if(old[i+1]!==row[i+1]){
   changes[key]=(changes[key]??0)+1
   edited=true
  }
  if(edited)changed++
 }
 return {page,retrieval:after.retrieval,entered:after.rows.length-shared,left:before.rows.length-shared,
  shared,changed,changes}
}
export function texasWindow(coverage,directory,prior){
 const audit=partialTexas(coverage,directory)
 const tx=coverage.find(s=>s.key==='tx'),{through,registerPages}=tx.sampleWindow
 const witnessed=audit.verified.filter(n=>!audit.pending?.includes(n)&&!audit.unwitnessed.includes(n))
 check(same(registerPages,witnessed))
 const previous=prior?unpack(prior):null,tick=(Date.parse(through)-offset)/hour
 if(previous)check(tick>=previous.tick)
 // Keep the last complete frame through a split read. A later gap
 // starts a new baseline with no comparison, even if counts still agree.
 if(audit.settledSample.pages!==boards.length)
  return {status:'incomplete',through,window:prior??null,compared:[]}
 texasFrame(coverage,directory)
 const data=Array(boards.length).fill(null)
 for(const o of tx.observations){
  if(!witnessed.includes(o.page))continue
  const d=directory.blocks.find(b=>b.key===o.key)
  const rows=d.rows.filter(r=>r[6]==='').map(fingerprint).sort((a,b)=>a[0]<b[0]?-1:1)
  data[o.page-1]={checked:d.checked,retrieval:o.retrieval,rows}
 }
 const window={through,digest:digest(['tx-fields-v1',through,data]),
  gzip:gzipSync(JSON.stringify(data)).toString('base64')}
 const compared=[],seeded=[]
 const status=!previous?'baseline':tick===previous.tick?'same interval':
  tick===previous.tick+1?'adjacent':'skipped interval'
 for(const b of boards){
  const page=number(b),before=previous?.data[page-1],after=data[page-1]
  if(status==='same interval'||status==='adjacent'&&!dueAt(b,tick)){
   if(!same(before,after))throw Error('Unscheduled register change page '+page)
   continue
  }
  if(!after)continue
  if(status==='adjacent'&&!before&&after.retrieval==='revalidated')
   throw Error('No prior Texas register on 304 page '+page)
  if(status==='adjacent'&&before)compared.push(compare(page,before,after))
  else seeded.push(page)
 }
 const byPage=(a,b)=>a.page-b.page
 return {status,through,witnessed:witnessed.length,seeded:seeded.sort((a,b)=>a-b),
  compared:compared.sort(byPage),window}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [coverage,directory,prior]=process.argv.slice(2)
 const read=p=>JSON.parse(readFileSync(p,'utf8'))
 console.log(JSON.stringify(texasWindow(read(coverage),read(directory),prior?read(prior):undefined)))
}
