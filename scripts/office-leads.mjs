// Offline route research only. node scripts/office-leads.mjs DIRECTORY.json AS_OF_UTC
// Regional listings, a filtered NY search and a secondary index cannot establish issuer access,
// direct coverage or notice availability. IDs locate evidence in the capture.
// Never fetch a supplied URL or expose title text in this diagnostic.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import counties from '../src/counties.json' with {type:'json'}
import {countyFeeds} from '../src/jurisdictions.js'
import {reporter} from '../src/nyscr.js'
import {eastern} from '../src/markets.js'

const county=new Map()
for(const [state,areas] of Object.entries(counties)){
 for(const [fips,name] of areas){
  if(!name.endsWith(' County'))continue
  const office={state,fips,name}
  if(fips==='06037')county.set('la/CA/'+name,office)
  if(state==='NY')county.set('nyscr/NY/'+name,office)
  const base=name.slice(0,-7).toUpperCase()
  if(/^[A-Z]+(?: [A-Z]+)*$/.test(base))county.set('syndication/'+state+'/COUNTY OF '+base,office)
 }
}
const stamp=t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t
const day=d=>typeof d==='string'&&/^20\d\d-\d\d-\d\d$/.test(d)&&stamp(d+'T00:00:00.000Z')
export function officeLeads(directory,at,known=countyFeeds){
 if(!stamp(at)||!Array.isArray(directory?.blocks))throw Error('Dated directory required')
 const today=eastern(at).slice(0,10)
 const leads=new Map(),excluded=[],conflicts=[],absent=[]
 for(const key of ['nyscr','syndication','la']){
  const ny=key==='nyscr',ramp=key==='la',blocks=directory.blocks.filter(b=>b.key===key)
  if(!blocks.length){absent.push(key);continue}
  if(blocks.length!==1)throw Error('Duplicate source')
  const [b]=blocks
  if(!stamp(b.checked)||b.checked>at||Date.parse(at)-Date.parse(b.checked)>(ny?11:3)*3600000||
     b.stale!==false||b.initial!==false||b.omitted!==0||Object.hasOwn(b,'historyGap')||b.state!==(ny?'NY':ramp?'CA':'US')||
     (ramp?b.name!=='Los Angeles RAMP':!ny&&b.platform!=='BidAuthor')||!Array.isArray(b.rows)||!b.rows.length||b.rows.length>3000){
   excluded.push(key)
   continue
  }
  // Register history retains old buyer+URL identities. A reassigned ID
  // suppresses every version, even when only one still appears in search.
  const ids=new Map(),last=b.checked.slice(0,10)
  const postedThrough=ramp?new Date(b.checked).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'}):last
  // A RAMP opportunity ID is not a county solicitation number.
  // Limit crosswalks to observed Internal Services prefixes and
  // require one-to-one references even across removed listings.
  const urls=new Map(),codes=new Map()
  const number=row=>typeof row[1]==='string'&&/^(RFB-IS-[0-9]{8}) - \S/.exec(row[1])?.[1]
  const bind=(map,key,id)=>{
   if(key)map.set(key,map.has(key)&&map.get(key)!==id?null:id)
  }
  for(const row of b.rows){
   if(ramp&&Array.isArray(row)){
    bind(urls,row[4],row[0])
    bind(codes,number(row),row[0])
   }
   if(!Array.isArray(row)||typeof row[0]!=='string'||!(ny?/^\d{7}$/:ramp?/^[1-9]\d{5}$/:/^BA-[a-f0-9]{12}$/).test(row[0]))continue
   const id=row[0]
   if(ids.has(id)&&JSON.stringify(ids.get(id))!==JSON.stringify(row))ids.set(id,null)
   else ids.set(id,row)
  }
  for(const [id,row] of ids){
   if(!row){conflicts.push(key+'/'+id);continue}
   if(ramp&&(urls.get(row[4])!==id||number(row)&&codes.get(number(row))!==id)){
    conflicts.push(key+'/'+id)
    continue
   }
   const [,,agency,due,url,,removed,posted,,state=b.state]=row
   if(row.length!==(ramp?9:10)||typeof state!=='string'||!/^[A-Z]{2}$/.test(state)||![agency,url,state].every(v=>typeof v==='string')||
      !day(posted)||posted>postedThrough||!day(due)||posted>due||
      (removed!==''&&(!day(removed)||removed<posted||removed>last)))continue
   const office=county.get(key+'/'+state+'/'+agency)
   if(!office||known.has(office.fips))continue
   if(ramp){
    if(!number(row)||row[8]!==''||!/^https:\/\/www\.rampla\.org\/s\/opportunity-details\?id=006[A-Za-z0-9]{15}$/.test(url))continue
   }else if(ny){
    if(url!==reporter)continue
   }else{
    const prefix='https://bidauthor.com/bid/'+(agency+' '+state).toLowerCase().replaceAll(' ','-')+'-'
    if(!url.startsWith(prefix)||!url.endsWith('-'+id.slice(3))||
       !/^[a-z0-9-]{1,240}$/.test(url.slice(prefix.length)))continue
   }
   if(!leads.has(office.fips))leads.set(office.fips,{...office,sample:[],history:[]})
   const o=leads.get(office.fips)
   const list=removed||due<=today?o.history:o.sample
   list.push(key+'/'+id+(ramp?'/'+number(row):''))
  }
 }
 const offices=[...leads.values()]
 for(const o of offices){o.sample.sort();o.history.sort()}
 offices.sort((a,b)=>b.sample.length-a.sample.length||b.history.length-a.history.length||a.fips.localeCompare(b.fips))
 return {at,reviewRequired:true,issuerVerified:false,excluded,absent,conflicts:conflicts.sort(),offices}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(officeLeads(JSON.parse(readFileSync(process.argv[2],'utf8')),process.argv[3])))
