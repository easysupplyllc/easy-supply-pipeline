import {countyStructure,planningGaps} from '../public/county-offices.js'
import {fairfax,fairfaxCode} from './fairfax-va.js'
import {cityRecord,philadelphia,louisville} from './city-record.js'
import {dpw,dpwCode} from './la-dpw.js'
import {alameda,alamedaCode} from './alameda-ca.js'
import {johnston,johnstonCode} from './johnston-nc.js'
import {paca,pacaCode} from './jefferson-al.js'
import {sedgwick,sedgwickCode} from './sedgwick-ks.js'
import {portageCode,portageUrl} from './portage-oh.js'
import {openBoards,openCode} from './county-open.js'
import {milwaukeeCode} from './milwaukee-wi.js'
import {charlotteCode} from './charlotte-fl.js'
import {baldwinCode} from './baldwin-al.js'
import {cumberlandCode} from './cumberland-nj.js'
import {schenectadyCode} from './schenectady.js'
import {henricoCode} from './henrico.js'
import {westchesterCode} from './westchester.js'
import {cameronCode} from './cameron-tx.js'
import {worthGrid,worthUrl,allenGrid,allenUrl,orangeburgGrid} from './boards.js'
import {lawrenceCode} from './lawrence-pa.js'
import {ulsterCode} from './ulster.js'
import {newberryCode} from './newberry.js'
import {chesterfieldCode} from './chesterfield.js'
import {passaicCode} from './passaic.js'
import {sullivanCode} from './sullivan.js'
import {worcesterCode} from './worcester.js'
import {kentCode} from './kent-md.js'
import {sussexDeCode} from './sussex-de.js'
import {howardCode} from './howard.js'
import {highlandCode} from './highland.js'
import {andersonCode} from './anderson.js'
import {clermontCode} from './clermont.js'
import {lakeCode} from './lake-oh.js'
import {summitOhioCode} from './summit-oh.js'
import {lapacCode} from './lapac.js'
import {clarkCode} from './clark-wa.js'
import {skagitCode} from './skagit.js'
import {sbCode} from './sbcounty.js'
import {miamiCode} from './miami.js'
import {summitCode} from './summit.js'
import {lickingCode} from './licking.js'
import {archuletaCode} from './archuleta.js'
import {dallasCode} from './dallas.js'
import {sussexCode,harfordCode,clarendonCode,charlestonCode,hoodCode} from './sussex.js'
import {camdenCode} from './camden.js'
import {monmouthCode} from './monmouth.js'
import {oceanCode} from './ocean.js'
import {countyIonCode} from './county-ion.js'
import counties from './counties.json' with {type:'json'}
import {slots,network,dueAt} from './network.js'
import {workSources} from './market-store.js'

// Only statewide opportunity feeds. A local buyer, agency, statewide award file,
// national keyword result or active school board cannot fill a state portal gap.
const stateFeeds={
 MN:['mnosp'],AR:['arosp'],GA:['jgGeorgia'],MT:['jgStateOfMontana'],NM:['jgStateOfNewMexico'],NY:['nyogs','nyscr'],AK:['ak'],AZ:['az'],DE:['de'],IA:['ia','jgDASIowa'],IL:['il2'],IN:['in'],
 LA:['lapac'],MA:['ma2'],NE:['neb'],NJ:['nj2'],NV:['nv2'],OR:['or2'],PA:['pa'],
 SC:['sc','scmore'],TX:['tx'],UT:['bfutah'],VT:['vt'],WA:['wa']
}
// Official directions for manual discovery where we have no state
// feed. Reviewing instructions does not establish listing or packet
// access. Never treat a vendor portal name as a monitored source.
const stateGuides=new Map([
 ['AL',['STAARS VSS','https://procurement.staars.alabama.gov/LoginExternal/Pages/what_is_vss.htm',
  'Use Public Access on the VSS home page to view solicitations and award notices without an account. Register for solicitation alerts.']],
 ['CA',['Cal eProcure','https://fiscal.ca.gov/user-support/cal-eprocure-resources/',
  'Search the California State Contracts Register (CSCR) for advertised bids. Cal eProcure lists statewide purchasing agreements in a separate search.']],
 ['CO',['Colorado VSS and BidNet Direct','https://content.leg.colorado.gov/sites/default/files/documents/audits/2556p-state-contracting-goal-for-sdvosbs-accessible.pdf',
  'Check Vendor Self Service (VSS) for most agencies and BidNet Direct for Transportation. Check individual agency websites for additional notices. See the state audit on page 6.']],
 ['CT',['CTsource','https://portal.ct.gov/das/procurement-programs-and-services/ctsource',
  'Search the Bid Board by keyword, commodity or agency without registering. Electronic responses require registration.']],
 ['FL',['MyFloridaMarketPlace','https://www.dms.myflorida.com/business_operations/state_purchasing/myfloridamarketplace/mfmp_vendors/requirements_for_vendor_registration',
  'Search both the Vendor Information Portal (VIP) and SAP Business Network for opportunities. State vendors need a VIP account.']],
 ['HI',['HIePRO and HANDS','https://spo.hawaii.gov/for-vendors/vendor-guide/overview/',
  'For HIePRO events, check addenda and submit through HIePRO. For other events, check HANDS for addendum notices without registering.']],
 ['ID',['IPRO','https://purchasing.idaho.gov/faqs/',
  'Find open bids in IPRO. Register and select segment and family codes for notifications. Check agency sites for specialized purchases.']],
 ['KS',['Kansas eSupplier','https://admin.ks.gov/offices/procurement-contracts/bidding--contracts',
  'Check Bid Solicitations for eSupplier notices and Additional Bid Opportunities for separate postings. The state lists bidder registration separately.']],
 ['KY',['Vendor Self Service','https://www.education.ky.gov/districts/business/Pages/default.aspx',
  'Select Public Access in VSS for state agency solicitations. The Department of Education requires vendor registration through the Finance and Administration Cabinet.']],
 ['MD',['eMaryland Marketplace Advantage','https://procurement.maryland.gov/how-to-do-business-with-the-state-of-maryland/',
  'Maryland agencies, local governments and schools post on eMMA. Registered businesses receive notices for their selected NAICS codes.']],
 ['ME',['Maine VSS','https://www.maine.gov/dafs/bbm/procurementservices/vendors',
  'For goods, use Public Access in Vendor Self-Service (VSS) to find Requests for Quotations (RFQs). Maine moved solicitations to VSS on October 1, 2025.']],
 ['MI',['SIGMA VSS','https://www.michigan.gov/dtmb/procurement/contractconnect/vendor-opportunity-dashboard',
  'Check SIGMA VSS for open bids. The weekly opportunity dashboard includes planned projects and may omit opportunities.']],
 ['MO',['MissouriBUYS','https://missouribuys.mo.gov/bid-board',
  'Use the MOVERS board for solicitations issued on or after September 18, 2024. The older board covers earlier notices.']],
 ['MS',['MAGIC','https://www.dfa.ms.gov/vendors',
  'Registered Mississippi vendors can search for RFx notices, subscribe to product alerts and respond electronically through MAGIC.']],
 ['NC',['eVP','https://eprocurement.nc.gov/viewing-and-responding-solicitations-evp/download',
  'Formal solicitations are public on eVP. Nightly alerts match commodity codes. Ariba responses require active NC eProcurement status and a sourcing contact.']],
 ['ND',['NDBuys','https://www.omb.nd.gov/doing-business-state/bidders/bidding-opportunities-and-resources/suppliers-viewing-and-responding',
  'North Dakota directs suppliers to Open Opportunities for state and university listings. Registration is required to respond.']],
 ['NH',['NH Bureau of Purchase and Property','https://www.nheconomy.com/new-hampshire-apex-accelerator/government-markets/state-government',
  'Start with Purchase and Property for most state goods. Check agency websites for specialized purchases and USNH Purchasing for university opportunities.']],
 ['OH',['OhioBuys','https://dam.assets.ohio.gov/image/upload/v1755169998/procure.ohio.gov/pdf/Bidders_Suppliers/OhioBuysTraining/S-11_OhioBuys_Accessing_and_Reviewing_the_Public_Solicitations_JA.pdf#page=1',
  'Choose Public Solicitations on OhioBuys. After the browser check, filter by keyword, commodity, solicitation ID or status.']],
 ['OK',['Oklahoma Supplier Portal','https://oklahoma.gov/content/dam/ok/en/omes/documents/supplier-bid-submission-guide-UA.pdf',
  'In Bidding Opportunities, select Public Events. Participation requires a bidder or supplier login. Closed bids leave public view during evaluation.']],
 ['RI',['Ocean State Procures','https://ridop.ri.gov/vendor-resources/all-solicitations',
  'Check OSP for state bids and master price agreements. Register to bid in OSP. Use RIVIP for municipal, school and other external notices.']],
 ['SD',['ESM Solutions','https://www.sd.gov/kb_view.do?sys_kb_id=4fa24c8c4739cf10854b61d2e16d435c&sysparm_class_name=kb_template_kcs_article',
  'Use South Dakota’s vendor link for invitations for bids, quotes and proposals. The agency link is for state buyers.']],
 ['TN',['Edison','https://www.tn.gov/content/tn/generalservices/procurement/central-procurement-office--cpo-/supplier-information.html',
  'Browse bids without registering. Tennessee requires Edison registration for awards and alerts. Select category codes for email notifications.']],
 ['VA',['eVA','https://dgs.virginia.gov/procurement/statewide-procurement/types-of-solicitations',
  'Virginia lists active solicitations on the public bulletin board. Registered vendors receive alerts for matching commodities or services.']],
 ['WI',['VendorNet','https://doa.wi.gov/DEO/VendorNetUserGuide.pdf#page=3',
  'Browse without registering. VendorNet includes state agencies, UW campuses and participating municipalities. Register on eSupplier for alerts and follow each notice’s response instructions.']],
 ['WV',['wvOASIS','https://www.state.wv.us/admin/purchase/oasis.html',
  'In Vendor Self-Service, choose View Published Solicitations. Search by category or keyword, open the solicitation number and check Attachments for the final assembly and other files.']],
 ['WY',['Public Purchase','https://ai.wyo.gov/divisions/general-services/purchasing/bid-opportunities',
  'Wyoming Purchasing uses Public Purchase for distribution and responses. Vendor registration can take up to 24 hours.']]
])
const direct={
 county34033:'34033',county45015:'45015',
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
 if(b.key===fairfax.key||b.fips===fairfax.fips||b.url===fairfax.url||b.format===fairfax.format)return fairfaxCode(b)
 if(b.key===dpw.key||b.fips===dpw.fips||b.url===dpw.url||b.format===dpw.format)return dpwCode(b)
 if(b.key===alameda.key||b.fips===alameda.fips||b.url===alameda.url||b.format===alameda.format)return alamedaCode(b)
 if(b.key===johnston.key||b.fips===johnston.fips||b.url===johnston.url||b.format===johnston.format)return johnstonCode(b)
 if(b.key===paca.key||b.fips===paca.fips||b.url===paca.url||b.format===paca.format)return pacaCode(b)
 if(b.key===sedgwick.key||b.fips===sedgwick.fips||b.url===sedgwick.url||b.format===sedgwick.format)return sedgwickCode(b)
 if(b.key==='county13321'||b.fips==='13321'||b.url===worthUrl||b.name==='Worth County, GA')return worthGrid(b)?b.fips:undefined
 if(b.key==='county18003'||b.fips==='18003'||b.url===allenUrl||b.name==='Allen County, IN')return allenGrid(b)?b.fips:undefined
 if(b.key==='county39133'||b.fips==='39133'||b.url===portageUrl||b.format==='portageOh')return portageCode(b)
 if(b.format==='countyOpen'||openBoards.some(site=>site.fips===b.fips||site.key===b.key||site.url===b.url))return openCode(b)
 if(b.key==='county55079'||b.fips==='55079'||b.format==='milwaukeeWi')return milwaukeeCode(b)
 if(b.key==='county12015'||b.fips==='12015'||b.format==='charlotteFl')return charlotteCode(b)
 if(b.key==='county01003'||b.fips==='01003'||b.format==='baldwinAl')return baldwinCode(b)
 if(b.key==='county34011'||b.fips==='34011'||b.format==='cumberlandNj')return cumberlandCode(b)
 if(b.key==='county36093'||b.fips==='36093'||b.format==='schenectadyNy')return schenectadyCode(b)
 if(b.key==='county51087'||b.fips==='51087'||b.format==='henricoVa')return henricoCode(b)
 if(b.key==='county36119'||b.fips==='36119'||b.format==='westchesterNy')return westchesterCode(b)
 if(b.key==='county48061'||b.fips==='48061'||b.format==='cameronTx')return cameronCode(b)
 if(b.key==='county45075'||b.fips==='45075'||b.name==='Orangeburg County, SC')return orangeburgGrid(b)?b.fips:undefined
 if(b.key==='county42073'||b.format==='lawrencePa')return lawrenceCode(b)
 if(b.key==='county36111'||b.format==='ulsterNy')return ulsterCode(b)
 if(b.key==='county45071'||b.format==='newberrySc')return newberryCode(b)
 if(b.key==='county45025'||b.format==='chesterfieldSc')return chesterfieldCode(b)
 if(b.key==='county34031'||b.format==='passaic')return passaicCode(b)
 if(b.key==='county36105'||b.format==='sullivanNy')return sullivanCode(b)
 if(b.key==='county24047'||b.format==='worcesterMd')return worcesterCode(b)
 if(b.key==='county24029'||b.format==='kentMd')return kentCode(b)
 if(b.key==='county10005'||b.format==='sussexDe')return sussexDeCode(b)
 if(b.key==='county24027'||b.format==='howard')return howardCode(b)
 if(b.key==='county39071'||b.format==='highland')return highlandCode(b)
 if(b.key==='county45007'||b.format==='anderson')return andersonCode(b)
 if(b.key==='county39025'||b.format==='clermont')return clermontCode(b)
 if(b.key==='county39085'||b.format==='lakeOhio')return lakeCode(b)
 if(b.key==='county39153'||b.format==='summitOhio')return summitOhioCode(b)
 if(b.format==='lapac'||b.key==='county22033'||b.key==='county22051'||b.key==='county22103'||b.key==='lapac')return lapacCode(b)
 if(b.key==='county06071'||b.format==='sbcounty')return sbCode(b)
 if(b.key==='county53011'||b.format==='clarkRfp')return clarkCode(b)
 if(b.key==='county53057'||b.format==='skagit')return skagitCode(b)
 if(b.key==='county39109'||b.format==='miami')return miamiCode(b)
 if(b.key==='county08117'||b.format==='summit')return summitCode(b)
 if(b.key==='county39089'||b.format==='licking')return lickingCode(b)
 if(b.format==='archuleta')return archuletaCode(b)
 if(b.key==='bfhoodtx'||b.fips==='48221')return hoodCode(b)
 if(b.key==='bfcharlestonsc')return charlestonCode(b)
 if(b.key==='bfclarendonsc')return clarendonCode(b)
 if(b.key==='bfharfordmd')return harfordCode(b)
 if(b.key==='bfsussex')return sussexCode(b)
 if(b.key==='county48113')return dallasCode(b)
 if(b.format==='camden')return camdenCode(b)
 if(b.format==='monmouth')return monmouthCode(b)
 if(b.format==='ocean')return oceanCode(b)
 if(b.format==='ion')return countyIonCode(b)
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

// A successful request count alone includes legacy snapshots with no
// page witness. Use the same numbered sample and :47 slots as the
// directory audit. This proves a rolling sample, never a statewide total.
const texasPages=slots.filter(b=>b.format==='tx').sort((a,b)=>number(a)-number(b))
function number(b){return Number(new URL(b.url).searchParams.get('page')||1)}
const natural=n=>Number.isSafeInteger(n)&&n>=0
function texasSample(row){
 const w=row.sampleWindow,n=texasPages.length
 if(row.url!==texasPages[0].url||row.limited!==true||row.pages!==n||w?.end!==n||w.measured!==n||
    row.identifiedPages!==n||w.current?.confirmedPages!==n||w.current.identifiedPages!==n||
    !natural(row.read)||row.read!==row.uniqueRows||row.read!==w.current.uniqueRows||row.read!==w.verified?.uniqueRows||
    ![w.pending,w.missing,w.unavailable,w.unmeasured,w.verified.unbound].every(xs=>Array.isArray(xs)&&!xs.length)||
    !Array.isArray(w.verified.pages)||w.verified.pages.length!==n||!Array.isArray(w.overlap)||
    !Array.isArray(row.observations)||row.observations.length!==n)return
 const pages=new Map(row.observations.map(o=>[o?.page,o]))
 let eligible=0,revalidated=0,repeated=0,first=Infinity,last=-Infinity
 for(const [i,b] of texasPages.entries()){
  const o=pages.get(i+1),h=o?.health
  if(number(b)!==i+1||w.verified.pages[i]!==i+1||o?.key!==b.key||!natural(o.read)||
     o.confirmed!==true||o.identified!==true||o.measured!==true||
     typeof o.identitySha256!=='string'||!/^[a-f0-9]{64}$/.test(o.identitySha256)||
     !(o.registerSha256===null&&o.retrieval==='downloaded'||
       typeof o.registerSha256==='string'&&/^[a-f0-9]{64}$/.test(o.registerSha256))||
     !['downloaded','revalidated'].includes(o.retrieval)||
     h?.host!==new URL(b.url).hostname||h.lastAttempt!==h.lastSuccess||
     h.manualHold!==false||h.retryAt!==null||h.stale!==false||h.failures!==0||
     h.condition!==(o.read?'current':'empty'))return
  const time=Date.parse(h.lastSuccess),tick=Math.floor((time-47*60000)/3600000)
  if(!Number.isFinite(time)||new Date(time).toISOString()!==h.lastSuccess||!dueAt(b,tick)||
     h.nextCheck!==new Date((tick+8)*3600000+47*60000).toISOString())return
  first=Math.min(first,tick)
  last=Math.max(last,tick)
  eligible+=o.read
  if(o.retrieval==='revalidated')revalidated++
 }
 let previous=1
 for(const r of w.overlap){
  if(!Number.isSafeInteger(r?.page)||r.page<=previous||r.page>n||r.distinct!==pages.get(r.page).read||
     !natural(r.repeated)||!r.repeated||r.repeated>r.distinct)return
  previous=r.page
  repeated+=r.repeated
 }
 if(last-first!==7||w.through!==new Date(last*3600000+47*60000).toISOString()||!natural(eligible)||eligible!==row.pageRows||eligible-repeated!==row.read)return
 const sample={pages:n,downloaded:n-revalidated,revalidated,eligible,unique:row.read,repeated}
 if(Object.keys(sample).every(k=>sample[k]===w.settled?.[k]))return sample
}

function health(row){
 if(!row)return 'unavailable'
 if(row.status!=='updated')return row.status
 if(row.pages&&row.refreshed!==row.pages||row.originVerified===false)return 'initial'
 if(row.health?.stale)return 'stale'
 if(row.health?.manualHold||row.health?.retryAt||row.health?.failures)return 'check'
 if(row.health&&!['current','empty','mixed'].includes(row.health.condition))return 'check'
 return row.checked&&Number.isFinite(Date.parse(row.checked))?'current':'unavailable'
}
function scope(keys,sources){
 if(!keys?.length)return {status:'gap'}
 const feeds=keys.map(key=>{
  const r=sources.get(key)
  const state=health(r)
  const sample=key==='tx'&&state==='current'?texasSample(r):undefined
  const status=key==='tx'&&state==='current'&&!sample?'check':state
  const conditions=Object.entries(r?.pageConditions||{}).filter(([,n])=>n>0).map(([k])=>k)
  if(!conditions.length&&r?.health?.condition)conditions.push(r.health.condition)
  if(r?.health?.stale&&!conditions.includes('stale'))conditions.push('stale')
  return {key,status,...(sample?{sample}:{}),checked:r?.checked,limited:!!r?.limited,error:r?.error,conditions,
   empty:status==='current'&&r?.read===0,
   ...(r?.scopeSource?{scopeSource:r.scopeSource}:{}),
   ...(r?.officeScope?{officeScope:r.officeScope}:{}),
   ...(key==='iwcol'?{sharedOffice:'Lincoln / Lancaster County',verifyBuyer:true}:{}),
   ...(key==='nyscr'?{packetAccess:'login'}:{})}
 })
 const live=feeds.filter(f=>f.status==='current')
 const reasons=[...new Set(feeds.flatMap(f=>f.conditions))]
 return {status:live.length?'current':'check',feeds,
  quality:{sampledOnly:!!live.length&&live.every(f=>f.limited),
   emptyOnly:!!live.length&&live.every(f=>f.empty),
   partial:!!live.length&&live.length<feeds.length,
   restricted:reasons.some(r=>['restricted','challenge'].includes(r)),
   stale:reasons.includes('stale'),layout:reasons.includes('layout'),
   moved:reasons.includes('moved')}}
}
// Count jurisdictions, never the number of overlapping feeds. A failed
// sibling remains visible even if another source keeps the area current.
// Empty refers to monitored results. Never infer no public opportunities.
function summary(rows){
 const out={sampledOnly:0,emptyOnly:0,partial:0,restricted:0,stale:0,layout:0,moved:0}
 for(const row of rows)if(row?.quality){
  for(const k of Object.keys(out))if(row.quality[k])out[k]++
 }
 return out
}
export function jurisdictionReport(inputs,filter){
 const sources=new Map()
 for(const s of inputs)sources.set(s.key,sources.has(s.key)?{status:'check'}:s)
 const selected=filter?[filter]:Object.keys(counties)
 const totals={states:0,statePortals:0,currentStatePortals:0,areas:0,direct:0,currentDirect:0}
 const areas=[]
 // These counts are separate from direct coverage. A citywide feed is
 // never five sources or proof of five separate county purchasing offices.
 const shared={authorities:0,areas:0,current:0,partial:0,check:0}
 const states=selected.map(state=>{
  const portal=scope(stateFeeds[state],sources)
  if(portal.status==='gap'&&stateGuides.has(state)){
   const [system,source,instructions]=stateGuides.get(state)
   portal.guidance={system,source,instructions,reviewed:'2026-12-29',monitored:false}
  }
  const rows=counties[state].map(([code,name])=>({code,name,...scope(countyFeeds.get(code),sources)}))
  const sharedAuthorities=state==='NY'?cityRecord(inputs,rows):state==='PA'?philadelphia(inputs,rows):state==='KY'?louisville(inputs,rows):[]
  for(const office of sharedAuthorities){
   shared.authorities++
   for(const {code} of office.areas){
    const area=rows.find(r=>r.code===code)
    area.sharedAuthority=office.key
    shared.areas++
    shared[office.status]++
   }
  }
  const planningCouncils=planningGaps(state,rows)
  const noCountyGovernment=countyStructure(state,rows)
  if(noCountyGovernment){
   const codes=new Set(noCountyGovernment.areas.map(r=>r.code))
   for(const r of rows)if(codes.has(r.code))r.countyGovernment='none'
  }
  areas.push(...rows)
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
   check:direct-current,quality:summary(rows),...(noCountyGovernment?{noCountyGovernment}:{}),
   ...(planningCouncils?{planningCouncils}:{}),
   ...(sharedAuthorities.length?{sharedAuthorities}:{}),...(filter?{counties:rows}:{})}
 })
 return {vintage:2026,shared,quality:{direct:summary(areas),statePortals:summary(states.map(s=>s.portal)),
  scope:'Overlapping counts. Sampled and empty apply to current feeds only. Restrictions, stale data, layout and moves include any mapped feed. Packet access is separate.'},scope:'50 states and DC. County equivalents are geographic areas. Gaps count missing direct feeds, including areas without a county government. Check local and regional buyers separately. Shared figures count areas separately and may overlap direct coverage. Current means a successful feed check, not exhaustive coverage.',totals,states}
}
export async function jurisdictions(env,params){
 const state=params.get('state')?.toUpperCase()
 if(params.has('state')&&!Object.hasOwn(counties,state))return Response.json({error:'Unknown state'},{status:400})
 const [boards,core]=await Promise.all([network(env,!state||state==='TX'),workSources(env)])
 return Response.json(jurisdictionReport([...boards,...core],state))
}
