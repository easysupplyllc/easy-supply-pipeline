import counties from './counties.json' with {type:'json'}
import {slots,network} from './network.js'
import {workSources} from './market-store.js'

// Only statewide opportunity feeds. A local buyer, agency, statewide award file,
// national keyword result or active school board cannot fill a state portal gap.
const stateFeeds={
 AR:['arosp'],GA:['jgGeorgia'],MT:['jgStateOfMontana'],NM:['jgStateOfNewMexico'],NY:['nyogs'],AK:['ak'],AZ:['az'],DE:['de'],IA:['ia','jgDASIowa'],IL:['il2'],IN:['in'],
 MA:['ma2'],NE:['neb'],NJ:['nj2'],NV:['nv2'],OR:['or2'],PA:['pa'],
 SC:['sc','scmore'],TX:['tx'],UT:['bfutah'],VT:['vt'],WA:['wa']
}
const direct={
 county34033:'34033',
 county55027:'55027',county48415:'48415',
 county36055:'36055',county36055plans:'36055',
 county01097:'01097',county36029:'36029',
 city75:'13059',city258:'08014',usbsbmt:'30093',usassumptionla:'22007',copottawatomiecountyok:'40125',
 bfcookcountyil:'17031',bfclarkcountynv:'32003',bfharriscountytx:'48201',
 bffairfaxcounty:'51059',bfbroward:'12011',mdopen:'24031',gagw:'13135'
}
const norm=s=>s.toLowerCase().replace(/[. '’-]/g,'')
const codes=new Map()
for(const [state,rows] of Object.entries(counties)){
 for(const [code,name] of rows)codes.set(state+norm(name),code)
}
export function countyCode(b){
 if(Object.hasOwn(direct,b.key))return direct[b.key]
 if(b.format!=='civic'||!b.state)return
 const name=b.name.replace(new RegExp(', '+b.state+'$'),'')
 if(/ (county|parish)$/i.test(name))return codes.get(b.state+norm(name))
 // Virginia's independent cities have separate FIPS codes, even when a
 // neighboring county has the same name. Do not map other towns by proximity.
 if(b.state==='VA')return codes.get('VA'+norm(name.replace(/^City of /,'')+' city'))
}
export const countyFeeds=new Map()
for(const b of [...slots,{key:'mdopen'}]){
 const code=countyCode(b)
 if(!code)continue
 if(!countyFeeds.has(code))countyFeeds.set(code,[])
 countyFeeds.get(code).push(b.key)
}

function health(row){
 if(!row)return 'unavailable'
 if(row.status!=='updated')return row.status
 if(row.pages&&row.refreshed!==row.pages)return 'initial'
 return row.checked&&Number.isFinite(Date.parse(row.checked))?'current':'unavailable'
}
function scope(keys,sources){
 if(!keys?.length)return {status:'gap'}
 const feeds=keys.map(key=>{
  const r=sources.get(key)
  return {key,status:health(r),checked:r?.checked,limited:!!r?.limited,error:r?.error}
 })
 return {status:feeds.some(f=>f.status==='current')?'current':'check',feeds}
}
export function jurisdictionReport(inputs,filter){
 const sources=new Map(inputs.map(s=>[s.key,s]))
 const selected=filter?[filter]:Object.keys(counties)
 const totals={states:0,statePortals:0,currentStatePortals:0,areas:0,direct:0,currentDirect:0}
 const states=selected.map(state=>{
  const portal=scope(stateFeeds[state],sources)
  const rows=counties[state].map(([code,name])=>({code,name,...scope(countyFeeds.get(code),sources)}))
  const direct=rows.filter(r=>r.status!=='gap').length
  const current=rows.filter(r=>r.status==='current').length
  if(state!=='DC'){
   totals.states++
   if(portal.status!=='gap')totals.statePortals++
   if(portal.status==='current')totals.currentStatePortals++
  }
  totals.areas+=rows.length
  totals.direct+=direct
  totals.currentDirect+=current
  return {state,portal:state==='DC'?null:portal,areas:rows.length,direct,current,gaps:rows.length-direct,
   check:direct-current,...(filter?{counties:rows}:{})}
 })
 return {vintage:2026,scope:'50 states and DC. County equivalents are geographic areas. Current means a successful feed check, not exhaustive coverage.',totals,states}
}
export async function jurisdictions(env,params){
 const state=params.get('state')?.toUpperCase()
 if(params.has('state')&&!Object.hasOwn(counties,state))return Response.json({error:'Unknown state'},{status:400})
 const [boards,core]=await Promise.all([network(env),workSources(env)])
 return Response.json(jurisdictionReport([...boards,...core],state))
}
