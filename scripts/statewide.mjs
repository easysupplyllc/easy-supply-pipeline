// Offline only. node scripts/statewide.mjs [STATE sourceKey capture UTC]
// Use "export" for a public buyer CSV or JSON array; "inventory" is the default.
// Output contains counts only. Neither replay nor export activates a state feed.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {jurisdictionReport} from '../src/jurisdictions.js'
import {slots} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {classify,extract,feeds} from '../src/markets.js'
import {checkListing} from '../src/feed-health.js'
import {register} from '../src/register.js'

function ensure(ok,msg='Invalid public listing'){if(!ok)throw Error(msg)}
export function inventory(){
 const map=new Map()
 for(const {state,portal} of jurisdictionReport([]).states){
  if(!portal)continue
  const pages=[]
  for(const [kind,group] of [['portal',portal],['forecast',portal.forecast]]){
   for(const {key} of group?.feeds||[]){
    const matches=[...feeds.filter(f=>f.key===key),...slots.filter(b=>
     ['tx','scmore'].includes(key)?b.format===key:b.key===key)]
    ensure(matches.length,'Missing parser for '+state)
    for(const b of matches)pages.push({key:b.key,kind,format:b.format||'core'})
   }
  }
  map.set(state,{state,pages,manual:portal.guidance?.source})
 }
 ensure(map.size===50,'Incomplete state inventory')
 return map
}
function csv(input){
 const out=[]
 let row=[],cell='',quoted=false,end=false
 for(let i=0;i<=input.length;i++){
  const c=i===input.length?'\n':input[i]
  if(quoted){
   if(c!=='"')cell+=c
   else if(input[i+1]==='"'){cell+='"';i++}
   else{quoted=false;end=true}
  }else if(c===','||c==='\n'||c==='\r'){
   row.push(cell);cell='';end=false
   ensure(row.length<=160)
   if(c!==','){
    if(row.some(x=>x.trim()))out.push(row)
    row=[];if(c==='\r'&&input[i+1]==='\n')i++
   }
  }else if(c==='"'){ensure(!cell&&!end);quoted=true}
  else{ensure(!end);cell+=c}
 }
 ensure(!quoted&&out.length>1,'Malformed or empty CSV')
 const headings=out.shift()
 ensure(new Set(headings).size===headings.length)
 return out.map(r=>{ensure(r.length===headings.length);return Object.fromEntries(headings.map((h,i)=>[h,r[i]]))})
}
const names={
 id:['solicitationnumber','bidnumber','eventid','solicitationid','bidid','id','referencenumber','documentnumber'],
 title:['solicitationtitle','bidtitle','eventname','title','projecttitle','opportunitytitle','description'],
 buyer:['agency','organizationname','department','agencyname','issuingagency','entityname'],
 status:['status','bidstatus','solicitationstatus','eventstatus'],
 due:['responseduedate','bidduedate','closingdate','duedate','submissiondeadline','closedate'],
 state:['issuerstate','agencystate']
}
const normalize=h=>h.trim().toLowerCase().replace(/#/g,'number').replace(/[^a-z0-9]/g,'')
function field(value){
 ensure(['number','string'].includes(typeof value))
 const s=String(value).replace(/\s+/g,' ').trim()
 ensure(s.length&&s.length<=350&&!/<|>|@|https?:|www\.|ignore previous|[0-9]{3}[ .-][0-9]{3}[ .-][0-9]{4}|^[=+\-]/i.test(s),'Unsafe or missing public field')
 return s
}
function calendar(value){
 if(value==null||value==='')return null
 const s=String(value).trim(),m=/^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/.exec(s)
 const d=m?m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'):s
 if(!/^20\d\d-\d\d-\d\d$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)return null
 return d
}
export function readExport(state,body,at){
 ensure(inventory().has(state),'Unknown state')
 ensure(typeof body==='string'&&Buffer.byteLength(body)<=5000000&&Number.isFinite(Date.parse(at)))
 const text=body.replace(/^\uFEFF/,'').trim()
 const data=text.startsWith('[')?JSON.parse(text):text.startsWith('{')?JSON.parse(text).data:csv(text)
 ensure(Array.isArray(data)&&data.length&&data.length<=20000)
 const events=new Map()
 for(const r of data){
  ensure(r&&typeof r==='object'&&!Array.isArray(r))
  const fields={}
  for(const [key,aliases] of Object.entries(names)){
   const hits=Object.keys(r).filter(k=>aliases.includes(normalize(k)))
   ensure(hits.length<=1,'Ambiguous export columns')
   if(hits.length)fields[key]=r[hits[0]]
  }
  if(fields.state)ensure(field(fields.state).toUpperCase()===state,'Wrong issuer state')
  const id=field(fields.id),buyer=field(fields.buyer),title=field(fields.title)
  const key=JSON.stringify([state,buyer.toUpperCase(),id.toUpperCase()])
  const status=String(fields.status??'').trim().toLowerCase()
  const dateHint=calendar(fields.due)
  const disposition=/^(cancell?ed|withdrawn|closed|awarded|expired|deleted)$/.test(status)?'exclude':
   /^(open|active|posted|accepting responses)$/.test(status)&&dateHint&&dateHint>at.slice(0,10)?'screen':'verify'
  const item={state,id,buyer,title,dateHint,disposition,groups:classify(title)}
  const old=events.get(key)
  if(old&&JSON.stringify(old)!==JSON.stringify(item)){
   events.set(key,{state,id,buyer,disposition:'conflict',groups:[]})
  }else events.set(key,item)
 }
 return [...events.values()]
}
export function replay(state,key,body,at){
 const page=inventory().get(state)?.pages.find(p=>p.key===key)
 ensure(page,'Not a statewide source in this state')
 ensure(Buffer.byteLength(body)<=5000000&&new Date(at).toISOString()===at)
 checkListing(body)
 let rows=[]
 const capture=raw=>{rows=register(raw,null,at).rows}
 const result=page.format==='core'?extract(feeds.find(f=>f.key===key),body,capture):
  parseBoard(slots.find(b=>b.key===key),body,false,capture,at)
 return {state,...page,read:result.read,listed:rows.length,matched:result.items.length}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [state,key,path,at]=process.argv.slice(2)
  if(!state||state==='inventory')console.log(JSON.stringify([...inventory().values()]))
  else{
   const body=readFileSync(path,'utf8')
   if(key==='export'){
    const rows=readExport(state,body,at)
    console.log(JSON.stringify({state,unique:rows.length,matched:rows.filter(x=>x.disposition==='screen'&&x.groups.length).length,
     counts:Object.fromEntries(Object.entries(Object.groupBy(rows,x=>x.disposition)).map(([k,v])=>[k,v.length]))}))
   }else console.log(JSON.stringify(replay(state,key,body,at)))
  }
 }catch{console.error('Check issuer, listing format, columns and UTC capture time');process.exitCode=1}
}
