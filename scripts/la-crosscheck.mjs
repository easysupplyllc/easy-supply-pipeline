// Offline cross-check. node scripts/la-crosscheck.mjs DIRECTORY AT [PRIOR_DIRECTORY PRIOR_AT]
// RAMP is broader than the county DPW subset. A missing row never establishes
// withdrawal. Compare only corresponding consecutive scheduled DPW samples.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {officeLeads} from './office-leads.mjs'
import {dpw} from '../src/la-dpw.js'
import {slots,boardSeed,dueAt} from '../src/network.js'
import {isDeepStrictEqual} from 'node:util'

const board=slots.find(s=>s.key===dpw.key),hour=3600000
const stamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x
const day=x=>typeof x==='string'&&/^20\d\d-\d\d-\d\d$/.test(x)&&stamp(x+'T00:00:00.000Z')
const local=at=>new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'})
function check(ok){if(!ok)throw Error('Need complete, fresh LA captures')}
function sample({directory,at}){
 check(stamp(at)&&Array.isArray(directory?.blocks))
 const get=key=>{
  const found=directory.blocks.filter(b=>b?.key===key)
  check(found.length===1)
  return found[0]
 }
 const county=get(board.key),region=get('la')
 const {checked,initial,rows}=county
 check(county.name===board.name&&county.state==='CA'&&stamp(checked)&&checked<=at&&
  Date.parse(at)-Date.parse(checked)<11*hour&&county.omitted===0&&!Object.hasOwn(county,'historyGap')&&
  Array.isArray(rows)&&rows.length<2000)
 const tick=Math.floor((Date.parse(checked)-47*60000)/hour)
 if(initial===true){
  check(checked===board.checked&&isDeepStrictEqual(rows,boardSeed[board.key].rows))
 }else check(initial===false&&county.stale===false&&checked>board.checked&&dueAt(board,tick)&&
  Date.parse(checked)-tick*hour<52*60000&&Date.parse(at)<(tick+8)*hour+47*60000)
 const leads=officeLeads({blocks:[region]},at,new Map())
 check(!leads.excluded.length&&region.rows.every(r=>Array.isArray(r)&&r.length===9))
 const office=leads.offices.find(o=>o.fips===board.fips)
 const refs=new Map([...(office?.sample||[]),...(office?.history||[])].map(ref=>[ref.split('/')[2],ref]))
 const observed=new Map()
 for(const row of rows){
  check(Array.isArray(row)&&row.length===9)
  const [id,label,buyer,close,url,fit,gone,open,clock]=row
  check(typeof id==='string'&&/^RFB-IS-\d{8}$/.test(id)&&!observed.has(id)&&
   typeof label==='string'&&label.trim()&&label!=='Title unavailable'&&buyer==='Los Angeles County'&&
   url===new URL('rfb/ProjectDetail.aspx?project_id='+id,board.url).href&&[0,1].includes(fit)&&
   day(open)&&open<=local(checked)&&day(close)&&open<=close&&clock===''&&
   (gone===''?close>=local(checked):day(gone)&&gone>=open&&gone<=checked.slice(0,10)))
  const ref=refs.get(id),r=ref&&region.rows.find(x=>x?.[0]===ref.split('/')[1])
  const status=gone?'county-absent':!r?'unpaired':r[6]?'regional-absent':
   r[1].slice(id.length+3).replace(/\s+/g,' ')!==label?'subject-change':
   r[3]!==close?'close-change':'same-close-day'
  observed.set(id,{label,entry:{id,status,ref,countyOpened:open,countyClose:close,countyAbsent:gone||undefined,
   regionalPosted:r?.[7],regionalClose:r?.[3],regionalAbsent:r?.[6]||undefined}})
 }
 return {tick,initial,checked,regionalChecked:region.checked,observed}
}
export function crosscheckLA(capture,prior){
 const now=sample(capture)
 const result={reviewRequired:true,issuerVerified:false,initial:now.initial,checked:now.checked,
  regionalChecked:now.regionalChecked,entries:[...now.observed.keys()].sort().map(id=>now.observed.get(id).entry)}
 if(!prior)return result
 const before=sample(prior)
 check(!before.initial&&!now.initial&&before.tick+8===now.tick&&prior.at<now.checked&&
  before.regionalChecked<now.regionalChecked)
 result.changes=[]
 for(const id of [...new Set([...before.observed.keys(),...now.observed.keys()])].sort()){
  const a=before.observed.get(id),b=now.observed.get(id)
  if(!a||!b){result.changes.push({id,fields:[a?'left-register':'entered-register']});continue}
  const fields=Object.keys(a.entry).filter(k=>a.entry[k]!==b.entry[k])
  if(a.label!==b.label)fields.push('countySubject')
  if(fields.length)result.changes.push({id,fields})
 }
 return result
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2)
 check(args.length===2||args.length===4)
 const read=(file,at)=>({directory:JSON.parse(readFileSync(file,'utf8')),at})
 console.log(JSON.stringify(crosscheckLA(read(...args),args.length===4?read(...args.slice(2)):null)))
}
