// Offline only. node scripts/statewide.mjs [STATE sourceKey capture UTC]
// node scripts/statewide.mjs audit jurisdictions.json
// Use "export" for a public buyer CSV or JSON array; "inventory" is the default.
// Output contains counts only. Neither replay nor export activates a state feed.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {sourceIndex} from '../src/state-sources.js'
import {slots} from '../src/network.js'
import {parseBoard} from '../src/boards.js'
import {classify,extract,feeds} from '../src/markets.js'
import {checkListing} from '../src/feed-health.js'
import {register} from '../src/register.js'

function ensure(ok,msg='Invalid public listing'){if(!ok)throw Error(msg)}
const index=sourceIndex(slots,feeds)
export function inventory(){
 return new Map(Array.from(index,([state,{pages,manual}])=>[state,{state,manual,
  pages:Array.from(pages,([key,{kind,board}])=>({key,kind,format:board.format||'core'}))}]))
}
// Audit a saved /api/jurisdictions response. One issue per portal,
 // regardless of pagination. No retries, URLs, credentials or contact data.
export function audit(report){
 const states=new Map(report.states.filter(x=>x.state!=='DC').map(x=>[x.state,x.portal]))
 ensure(states.size===50)
 const results=[]
 for(const [state,{pages}] of index){
  const portal=states.get(state)
  ensure(portal,'Unknown state in coverage')
  const sources=new Map()
  for(const {board,kind} of pages.values())if(kind==='portal'){
   const format=board.format||'core'
   sources.set(['tx','scmore'].includes(format)?format:board.key,format)
  }
  if(!sources.size){
   ensure(portal.status==='gap')
   results.push({state,issue:'missing'})
  }
  for(const [key,format] of sources){
   const feed=portal.feeds?.find(x=>x.key===key)
   ensure(feed,'Refresh portal snapshot')
   const flags=new Set(feed.conditions)
   const issue=feed.status==='current'?(feed.empty?'empty':'current'):
    flags.has('restricted')||flags.has('challenge')?'access':
    flags.has('layout')?'parser':feed.status==='initial'?'initial':'fetch'
   results.push({state,key,format,issue})
  }
 }
 return results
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
const aliases=new Map(Object.entries(names).flatMap(([field,columns])=>columns.map(column=>[column,field])))
function columns(keys){
 const fields=new Set(),pairs=[]
 for(const key of keys){
  const name=aliases.get(normalize(key))
  if(!name)continue
  ensure(!fields.has(name),'Ambiguous export columns')
  fields.add(name)
  pairs.push([name,key])
 }
 return pairs
}
export function readExport(state,body,at){
 ensure(index.has(state),'Unknown state')
 ensure(typeof body==='string'&&Buffer.byteLength(body)<=5000000&&Number.isFinite(Date.parse(at)))
 const text=body.replace(/^\uFEFF/,'').trim()
 const data=text.startsWith('[')?JSON.parse(text):text.startsWith('{')?JSON.parse(text).data:csv(text)
 ensure(Array.isArray(data)&&data.length&&data.length<=20000)
 const events=new Map()
 let prior,layout
 for(const r of data){
  ensure(r&&typeof r==='object'&&!Array.isArray(r))
  // Compile each contiguous layout once; heterogeneous JSON must still
  // check new keys, duplicate aliases and reordered headers.
  const keys=Object.keys(r)
  if(!prior||keys.length!==prior.length||keys.some((k,i)=>k!==prior[i])){
   layout=columns(keys)
   prior=keys
  }
  const fields={}
  for(const [name,key] of layout)fields[name]=r[key]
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
 const page=index.get(state)?.pages.get(key)
 ensure(page,'Not a statewide source in this state')
 ensure(Buffer.byteLength(body)<=5000000&&new Date(at).toISOString()===at)
 checkListing(body)
 let rows=[]
 const capture=raw=>{rows=register(raw,null,at).rows}
 const {kind,board}=page,format=board.format||'core'
 const result=format==='core'?extract(board,body,capture,at):
  parseBoard(board,body,false,capture,at)
 return {state,key,kind,format,read:result.read,listed:rows.length,matched:result.items.length}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [state,key,path,at]=process.argv.slice(2)
  if(state==='audit')console.log(JSON.stringify(audit(JSON.parse(readFileSync(key,'utf8')))))
  else if(!state||state==='inventory')console.log(JSON.stringify([...inventory().values()]))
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
