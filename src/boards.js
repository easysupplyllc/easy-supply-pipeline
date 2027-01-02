import {leavenworth} from './leavenworth.js'
import {denver} from './denver.js'
import {hendersonSchools} from './henderson-schools.js'
import {overland} from './overland-park.js'
import {owensboro} from './owensboro.js'
import {eastProvidence} from './east-providence.js'
import {sdLettings} from './sd-lettings.js'
import {portlandWater} from './portland-water.js'
import {uwProjects} from './uw-projects.js'
import {berkeleyCA} from './berkeley-ca.js'
import {topeka,campbell} from './central-bids.js'
import {okdot} from './okdot.js'
import {harfordSchools} from './harford-schools.js'
import {alBuilds,ilCdb} from './state-works.js'
import {maDsb} from './ma-dsb.js'
import {baltimore,worcester} from './municipal-open.js'
import {idDpw} from './id-dpw.js'
import {stLouis} from './st-louis.js'
import {franklinKy} from './franklin-ky.js'
import {wayneResa} from './wayne-resa.js'
import {miamiBeach} from './miami-beach.js'
import {moFmdc} from './mo-fmdc.js'
import {msDfa} from './ms-dfa.js'
import {njDpp} from './nj-dpp.js'
import {wichita} from './wichita.js'
import {hutchinson} from './hutchinson.js'
import {boiseHousing} from './boise-housing.js'
import {edition,adFields} from './scbo.js'
import {cityBids} from './new-england-bids.js'
import {memphis} from './memphis.js'
import {waterBoard} from './water-board.js'
import {issuerOpenings} from './issuer-openings.js'
import {parkBids} from './park-bids.js'
import {buyNet,houstonGA} from './county-pages.js'
import {campusTable} from './campus-tables.js'
import {uky} from './uky.js'
import {stateAdapters} from './state-adapters.js'
import {fairfaxVa} from './fairfax-va.js'
import {laDpw} from './la-dpw.js'
import {alamedaCa} from './alameda-ca.js'
import {johnstonNc} from './johnston-nc.js'
import {jeffersonAl} from './jefferson-al.js'
import {sedgwickKs} from './sedgwick-ks.js'
import {portageOh} from './portage-oh.js'
import {countyOpen} from './county-open.js'
import {milwaukeeWi} from './milwaukee-wi.js'
import {charlotteFl} from './charlotte-fl.js'
import {baldwinAl} from './baldwin-al.js'
import {cumberlandNj} from './cumberland-nj.js'
import {schenectadyNy} from './schenectady.js'
import {henricoVa} from './henrico.js'
import {westchesterNy} from './westchester.js'
import {cameronTx} from './cameron-tx.js'
import {lawrencePa} from './lawrence-pa.js'
import {ulsterNy} from './ulster.js'
import {newberry} from './newberry.js'
import {chesterfield} from './chesterfield.js'
import {passaic} from './passaic.js'
import {sullivanNy} from './sullivan.js'
import {worcesterMd} from './worcester.js'
import {kentMd} from './kent-md.js'
import {sussexDe} from './sussex-de.js'
import {minnesota} from './minnesota.js'
import {howard} from './howard.js'
import {highland} from './highland.js'
import {anderson} from './anderson.js'
import {clermont} from './clermont.js'
import {lakeOhio} from './lake-oh.js'
import {summitOhio} from './summit-oh.js'
import {lapac} from './lapac.js'
import {clarkRfp} from './clark-wa.js'
import {skagit} from './skagit.js'
import {sbCounty} from './sbcounty.js'
import {miami} from './miami.js'
import {summit} from './summit.js'
import {licking} from './licking.js'
import {archuleta} from './archuleta.js'
import {dallas} from './dallas.js'
import {camden} from './camden.js'
import {monmouth} from './monmouth.js'
import {ocean} from './ocean.js'
import {reporterRows} from './nyscr.js'
import {countyPosts,salem,berkeley} from './county-posts.js'
import {monroe} from './monroe.js'
import {indexOccurrence} from './index-versions.js'
import {alaskaNumber,marylandSubject,supplement,statusExcerpt} from '../public/notice-key.js'
import {countyTable} from './county-tables.js'
import {esbdPage} from './esbd-pages.js'
import {platform} from './platforms.js'
// Fixed public procurement listings only. No contact fields or off-site redirects.
import {classify,structured,scbo,eastern} from './markets.js'
const clean=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/&amp;/gi,'&').replace(/&(?:quot|#34);/g,'"').replace(/&#(?:39|8217);/g,"'").replace(/\s+/g,' ').trim()
function day(s){
 const m=clean(s).match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/)
 if(!m)return null
 const iso=m[3].padStart(4,'20')+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
 return Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso)?iso:null
}
const publishable=x=>x&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|[<>]/i.test(x)
const scrub=(x,fallback)=>publishable(x)?x.slice(0,145):fallback
const arPreview=url=>/^https:\/\/portal\.us\.bn\.cloud\.ariba\.com\/dashboard\/public\/appext\/comsapsbncdiscoveryui#\/RfxEvent\/preview\/[0-9]{6,16}\?anId=ANONYMOUS$/.test(url)
// The Commission uses the same generic headline for unrelated projects.
// Only take a literal subject from its sealed proposal sentence on that
// card, and only when the stated cutoff agrees with the status field.
function cassTitle(title,card,due,clock){
 if(clean(title).toUpperCase()!=='CASS COUNTY, MISSOURI REQUEST FOR PROPOSALS')return title
 const m=card.match(/^Cass County, Missouri will accept sealed proposals for (?:the )?([A-Za-z0-9][A-Za-z0-9 &'()-]{2,105}?) until ([A-Z][a-z]+) (\d{1,2}), (20\d\d), at (1[0-2]|0?[1-9]):([0-5]\d) ([ap])\.m\./)
 if(!m)return title
 const [,subject,month,date,year,hour,minute,period]=m
 const n='January February March April May June July August September October November December'.split(' ').indexOf(month)+1
 if(day(n+'/'+date+'/'+year)!==due||clock.toUpperCase().replace(/\s/g,'').replace(/^0/,'')!==
  Number(hour)+':'+minute+period.toUpperCase()+'M')throw Error('layout')
 return scrub(subject,'')?'Request for proposals - '+subject:title
}
// Virginia independent cities are county equivalents. Some "Open Bids"
// filters include closed results with future dates and bidder rosters.
// Verify every card before discarding these categories, even duplicates.
const cityScopes=new Map([
 ['51590',{name:'City of Danville, VA',url:'https://www.danvilleva.gov/bids.aspx',
  title:'city of danville',address:'427 Patton Street Danville, VA 24541',
  categories:{
   8:['Construction Services Bids','bid'],12:['Professional Services Bids','bid'],
   16:['Purchasing Miscellaneous Bids','bid'],18:['Plan Holders and Pre-bid Attendees','roster'],
   17:['x Bid Results - Closed','closed'],20:['x RFP Responders - Closed','closed']}}],
 ['51830',{name:'City of Williamsburg, VA',url:'https://www.williamsburgva.gov/bids.aspx',
  title:'williamsburg, va',address:'401 Lafayette Street Williamsburg, VA 23185',
  categories:{17:['Emergency Purchases','emergency'],19:['RFP - Request for Proposal','bid']}}]
])
// Only locally defined checks may leave the parser. Keep the failure
// class and cooldown unchanged, including for older captures.
const checks=new Set(['form','category','section','card identity','archive status','role conflict',
 'card count','duplicate','office','grid','open filter','card fields','card order','excluded notice',
 'status','closing time','notice','office title','office address','office URL','office category',
 'office category with empty banner','office category absent on empty open grid'])
export const civicReason=value=>checks.has(value)?value:'unclassified'
export class CivicLayout extends Error{
 constructor(check){
  super('layout')
  this.check=civicReason(check)
 }
}
// Civic category totals count cards, including cross-listed notices. Verify
// each section before deduplication so a truncated page cannot retire rows.
export function countedCivic(html,total,selector,scope,archive=false){
 const roles=[],active=new Set(),closed=new Set()
 const forms=html.match(/<form\b[^>]*id="frmCategories"[^>]*>[^]*?<\/form>/gi)||[]
 if(forms.length!==1)throw new CivicLayout('form')
 for(const [key,value] of [['Status',archive?'':'open'],['CatID',''],['showAllBids',archive?'on':'']]){
  const fields=forms[0].match(new RegExp('<input\\b[^>]*\\bname="'+key+'"[^>]*>','gi'))||[]
  if(fields.length!==1||!fields[0].includes('name="'+key+'" value="'+value+'"'))throw new CivicLayout('form')
 }
 const sections=html.split('class="bidsHeader listHeader"').slice(1)
 const categories=new Set(),options=new Map(),optionIds=new Set()
 for(const [,id,name] of selector.matchAll(/<option value="([1-9]\d*)">([^<>]+)<\/option>/g)){
  if(optionIds.has(id)||options.has(name)||scope&&scope.categories[id]?.[0]!==name)throw new CivicLayout('category')
  optionIds.add(id)
  options.set(name,id)
 }
 let count=0
 for(const section of sections){
  const [head,...cards]=section.split(/class="listItemsRow bid(?: alt)?"/)
  const header=head.match(/^>\s*<span>([^<]+)<\/span>\s*<span>([1-9]\d*) Bids?<\/span>\s*<\/div>/)
  if(!header||categories.has(header[1])||cards.length!==Number(header[2]))throw new CivicLayout('section')
  if(!options.has(header[1]))throw new CivicLayout('category')
  categories.add(header[1])
  const seen=new Set()
  for(const card of cards){
   const id=card.match(/class="bidTitle"[^>]*>\s*<span><a href="bids\.aspx\?bidID=([1-9]\d*)"/i)?.[1]
   const status=card.match(/id="BidStatus(\d+)">Status:<\/span>\s*<br>\s*<span id="BidCloses(\d+)">Closes:<\/span>/)
   if(!id||seen.has(id)||!status||status[1]!==status[2]||status[1]!==id+options.get(header[1])||
      [...card.matchAll(/bids\.aspx\?bidID=(\d+)/gi)].some(m=>m[1]!==id))throw new CivicLayout('card identity')
   if(archive){
    const parts=card.split('class="bidStatus"')
    if(parts.length!==2||parts[0].split('class="bidTitle"').length!==2||
       !parts[1].includes(status[0])||!/^\s*<\/div>\s*<div>\s*<span>(?:Closed|Awarded|Cancelled)<\/span><br>/.test(parts[1].split(status[0])[1]))throw new CivicLayout('archive status')
   }
   if(scope){
    const role=scope.categories[options.get(header[1])][1]
    if(role==='bid')active.add(id)
    if(role==='closed'||role==='emergency')closed.add(id)
    if(active.has(id)&&closed.has(id))throw new CivicLayout('role conflict')
    roles.push({id,role})
   }
   seen.add(id)
   count++
  }
 }
 if(count!==total||count!==(html.match(/class="listItemsRow bid(?: alt)?"/g)||[]).length)throw new CivicLayout('card count')
 return roles
}
// Bind reviewed county grids to a local address even on an empty refresh.
const addressGrids=new Map([
 ['13321',['GA','Worth','www.worthcountyboc.com','201 N Main Street | Sylvester GA 31791']],
 ['45075',['SC','Orangeburg','sc-orangeburgcounty.civicplus.com','1437 Amelia Street Orangeburg, SC 29115','/Bids.aspx']],
 ['45089',['SC','Williamsburg','www.williamsburgcounty.sc.gov','201 W Main Street Kingstree, SC 29556']],
 ['42127',['PA','Wayne','waynecountypa.gov','925 Court Street Honesdale, PA 18431']],
 ['53077',['WA','Yakima','www.yakimacounty.us','Yakima County 128 North 2nd Street Yakima, WA 98901']],
 ['13185',['GA','Lowndes','www.lowndescounty.com','P.O. Box 1349 Valdosta, GA 31603']],
 ['37191',['NC','Wayne','www.waynegov.com','224 E Walnut Street Goldsboro, NC 27530']],
 ['37193',['NC','Wilkes','www.wilkescounty.net','298 County Office Dr. Wilkesboro, NC 28697']],
 ['37165',['NC','Scotland','www.scotlandcounty.org','517 Peden Street Laurinburg, NC 28352']]
])
const datedCivicClose=/^>\s*<div>\s*<span id="BidStatus\d+">Status:<\/span><br>\s*<span id="BidCloses\d+">Closes:<\/span>\s*<\/div>\s*<div>\s*<span>Open<\/span><br>\s*<span>(\d{1,2}\/\d{1,2}\/20\d\d) (\d{1,2}:\d\d [AP]M)<\/span>\s*<\/div>\s*<\/div>/
export const worthUrl='https://www.worthcountyboc.com/bids.aspx'
export const worthGrid=b=>b.format==='civic'&&b.key==='county13321'&&b.fips==='13321'&&
 b.state==='GA'&&b.name==='Worth County, GA'&&b.countedGrid===true&&b.limited===true&&b.url===worthUrl
const worthCategory='All requests for bids and proposals'
// Worth displays the closing date as Bid No. Two purchases can close
// on the same day. Keep the public detail ID as the stable key instead.
function worthNotice(x,title,code,due,time,today){
 const [head,status]=x.split('class="bidStatus"')
 const close=status?.match(datedCivicClose)
 if(!close||day(close[1])!==due||time!==close[2]||code!==due||due<today||
    Date.parse(due)-Date.parse(today)>366*86400000||
    (head.match(/Bid No\.<\/strong>/g)||[]).length!==1||
    !head.includes('<span>Worth County Board of Commissioners ')||
    !/^[A-Za-z0-9][A-Za-z0-9 .,:#&()'/-]{2,144}$/.test(title)||scrub(title,'')!==title||
    /\b(?:RFI|cancel\w*|withdraw\w*|postpon\w*|closed|award\w*|addend\w*|amend\w*)\b/i.test(clean(head)))throw Error('layout')
}
export const orangeburgGrid=b=>b.format==='civic'&&b.key==='county45075'&&b.fips==='45075'&&
 b.state==='SC'&&b.name==='Orangeburg County, SC'&&b.countedGrid===true&&b.limited===true&&
 b.url==='https://sc-orangeburgcounty.civicplus.com/Bids.aspx'
// Some official county templates omit the state. Require an exact origin,
// county code, title and an independent local address on every refresh.
// Allen County's Open Bids grid is scoped to the Surveyor. It also
// counts a standing qualification notice. Validate the whole grid before
// excluding that one notice, never all undated or "Upon Contract" rows.
export const allenUrl='https://www.allencounty.in.gov/bids.aspx'
export const allenGrid=b=>b.fips==='18003'&&b.state==='IN'&&b.key==='county18003'&&
 b.name==='Allen County, IN'&&b.url===allenUrl&&b.limited===true&&b.countedGrid===true&&b.format==='civic'
function allenNotice(x,id,title,card,today){
 const field=x.split('class="bidStatus"')[1]?.match(/^>\s*<div>\s*<span id="BidStatus\d+">Status:<\/span><br>\s*<span id="BidCloses\d+">Closes:<\/span>\s*<\/div>\s*<div>\s*<span>Open<\/span><br>\s*<span>([^<>]+)<\/span>\s*<\/div>\s*<\/div>/)
 if(!field)throw Error('layout')
 if(id==='126'){
  if(title!=='1 - CONTRACTOR DOCUMENTS'||field[1]!=='Upon Contract'||
     !card.includes('To be a qualified bidder you must have the following documents up-to-date.'))throw Error('layout')
  return true
 }
 const m=/^(\d{1,2}\/\d{1,2}\/20\d\d) (?:1[0-2]|0?[1-9]):[0-5]\d [AP]M$/.exec(field[1])
 const due=m&&day(m[1])
 const headline=/^([A-Za-z0-9][A-Za-z0-9 &,.'()/-]{3,110}), BIDS DUE, (\d\d\/\d\d\/\d\d)$/.exec(title)
 if(!due||due<today||Date.parse(due)-Date.parse(today)>366*86400000||
    !headline||day(headline[2])!==due||scrub(title,'')!==title||
    /cancel|withdraw|postpon|sole source|addend|amend|contractor documents|award|city of|school|township|\bRFI\b/i.test(title)||
    !/^<\/span><br>\s*<span><\/span>\s*<\/div>\s*<div\s*$/.test(x.split('</a>')[1]?.split('class="bidStatus"')[0]))throw Error('layout')
 return false
}
const civicTitle=html=>clean(html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]).toLowerCase()
// Diagnose an already rejected response only. Losing the last card
// can coincide with losing the county option. A banner alone cannot
// establish an empty grid or supersede the last verified snapshot.
function officeFailure(b,html){
 if(!orangeburgGrid(b))return 'office'
 if(civicTitle(html)!=='bid postings • '+b.name.toLowerCase()+' • civicengage')return 'office title'
 if(!clean(html).includes(addressGrids.get(b.fips)[3]))return 'office address'
 if(!html.includes('<meta property="og:url" content="'+b.url+'"'))return 'office URL'
 if(!html.includes(orangeburgOption)){
  const banner=/There are no open bid postings at this time\./i.test(html)
  if(!banner||/bidID=\d|class="bid(?:Status|Title)"/i.test(html))return 'office category'
  // Diagnose an unfiltered empty view separately from a lost selector,
  // conflicting section count or filtered banner. Still reject both.
  const selectors=html.match(/<select\b[^>]*id="CatID"[^>]*>[^]*?<\/select>/gi)||[]
  const toggles=html.match(/<input\b[^>]*id="showAllBids"[^>]*>/gi)||[]
  if(selectors.length===1&&toggles.length===1&&!/\bchecked\b/i.test(toggles[0])&&
     (html.match(/There are no open bid postings at this time\./gi)||[]).length===1&&
     /^<select[^>]*>\s*<option value="showStatus" selected>Open Bids<\/option>\s*<\/select>$/.test(selectors[0])){
   try{
    countedCivic(html,0,selectors[0])
    return 'office category absent on empty open grid'
   }catch(error){if(!(error instanceof CivicLayout))throw error}
  }
  return 'office category with empty banner'
 }
 return 'office'
}
const orangeburgOption='<option value="18">Orangeburg County Bid Opportunities</option>'
export function countyTitle(b,html){
 const title=civicTitle(html)
 if(b.fips==='13013')return b.url==='https://www.barrowga.org/bids.aspx'&&b.state==='GA'&&
  b.name==='Barrow County, GA'&&title==='bid postings • barrow county, ga • civicengage'
 if(b.fips==='13321'&&(!worthGrid(b)||!html.includes('<meta property="og:url" content="'+worthUrl+'"')||
    !html.includes('<option value="17">'+worthCategory+'</option>')||/<base\b/i.test(html)))return false
 if(b.fips==='18003')return allenGrid(b)&&title==='bid postings • allen county, in • civicengage'&&
  html.includes('<meta property="og:url" content="'+allenUrl+'"')&&html.includes('<option value="17">Surveyor</option>')
 if(b.fips==='53077'&&(!clean(html).includes('The bid openings below are for Yakima County Public Services & County Roads projects ONLY.')||
    !html.includes('href="https://www.yakimacounty.us/2540/Current-Bid-Openings"')))return false
 // SCBO 70897 identifies the county's hosted grid. Do not admit
 // another tenant or silently include a different agency category.
 if(b.fips==='45075'&&(!orangeburgGrid(b)||
    !html.includes('<meta property="og:url" content="'+b.url+'"')||
    !html.includes(orangeburgOption)))return false
 if(addressGrids.has(b.fips)){
  const [state,county,host,address,path='/bids.aspx']=addressGrids.get(b.fips)
  return b.state===state&&b.key==='county'+b.fips&&b.countedGrid===true&&
   b.url==='https://'+host+path&&b.name===county+' County, '+state&&
   title==='bid postings • '+b.name.toLowerCase()+' • civicengage'&&clean(html).includes(address)
 }
 const scope=cityScopes.get(b.fips)
 if(scope||b.state==='VA'&&b.fips&&b.name.startsWith('City of '))return !!scope&&b.state==='VA'&&
  b.key==='county'+b.fips&&b.name===scope.name&&b.url===scope.url&&b.countedGrid===true&&
  title==='bid postings • '+scope.title+' • civicengage'&&clean(html).includes(scope.address)
 if(b.fips==='29037')return b.url==='https://www.casscounty.com/bids.aspx'&&b.name==='Cass County, MO'&&
  b.countedGrid===true&&title==='bid postings • cass county, mo • civicengage'&&
  html.includes('102 E. Wall Street, Harrisonville, Missouri 64701')
 if(b.fips==='45011'&&b.url==='https://www.barnwellcountysc.gov/bids.aspx'&&b.name==='Barnwell County, SC')
  return title==='bid postings • barnwell, sc • civicengage'&&
   clean(html).includes('Barnwell County Administration Building 57 Wall Street Barnwell, SC 29812')&&
   html.includes('href="/Bids.aspx"')
 if(b.fips==='13213'&&b.url==='https://www.murraycountyga.org/bids.aspx'&&b.name==='Murray County, GA')
  return title==='bid postings • murray county • civicengage'&&html.includes('Chatsworth, GA 30705')
 if(b.fips==='20005'&&b.url==='https://www.atchisoncountyks.org/Bids.aspx'&&b.name==='Atchison County, KS')
  return title==='bid postings • atchison county • civicengage'&&html.includes('Atchison, Kansas 66002')
 if(b.fips==='06063'&&b.url==='https://plumascounty.us/bids.aspx'&&b.name==='Plumas County, CA')
  return title==='bid postings • plumas county • civicengage'&&html.includes('Quincy, CA 95971')
 if(b.fips==='20175'&&b.url==='https://www.sewardcountyks.org/bids.aspx'&&b.name==='Seward County, KS')
  return title==='bid postings • seward county • civicengage'&&/Liberal, KS 67901\b/.test(html)
 if(b.fips==='13261'&&b.url==='https://www.sumtercountyga.us/bids.aspx'&&b.name==='Sumter County, GA')
  return title==='bid postings • sumter county • civicengage'&&/Americus, GA 31709\b/.test(html)
 if(b.fips==='19013'&&b.url==='https://www.blackhawkcounty.iowa.gov/Bids.aspx'&&b.name==='Black Hawk County, IA')
  return title==='bid postings • black hawk county ia • civicengage'&&/Waterloo, IA 50703\b/.test(html)
 if(b.fips==='08093'&&b.url==='https://www.parkcountyco.gov/bids.aspx'&&b.name==='Park County, CO')
  return title==='bid postings • park county, colorado • civicengage'&&/Fairplay, CO 80440\b/.test(html)
 if(b.fips==='06023'&&b.url==='https://humboldtgov.org/bids.aspx'&&b.name==='Humboldt County, CA')
  return title==='bid opportunities • county of humboldt • civicengage'&&/Eureka, CA 95501\b/.test(html)
 return title==='bid postings • '+b.name.toLowerCase()+' • civicengage'
}
export function parseBoard(b,html,all=false,log,at=b.checked,summaries){
 const raw=[]
 const seenCivic=new Map()
 // Keep the minimum public identity needed to reconcile pages scanned
 // at different hours. Do not store page content or tracking parameters.
 const listingKeys=b.format==='tx'?[]:null
 const rows=new Map()
 let count=0,listed,pageLinks,metroRows
 function add(id,label,due,link,buyer,posted,rev,close,state,listing){
  const title=clean(label),code=b.format==='dallas'&&/^20\d\d-\d{3}-\d{4}$/.test(id)?id:scrub(clean(id),'')
  if(!code||!title)return
  const href=new URL(link||b.url,b.url)
  const preview=b.key==='arosp'&&b.format==='arosp'&&b.url==='https://sas.arkansas.gov/procurement/bid-opportunities/'&&arPreview(link)
  if((!preview&&href.origin!==new URL(b.url).origin)||href.username||href.password)return
  if(/^(?:notice of (?:emergency )?award|intent to award|award notification|sole source award|RFI\b)/i.test(title+' '+code)||/^RFI\b/i.test(code))return
  const informational=b.format==='uwProjects'||b.format==='maDsb'||b.format==='wa'&&(listing.selective||/\bRFI\b/i.test(listing.webs[0])||/\b(?:RFI|request for information|draft)\b/i.test(title))||
   b.format==='campusTable'&&listing.sole||b.key==='iwleegov'&&code.startsWith('SS')
  const groups=informational?[]:classify(b.format==='campbellKy'?title.slice(6):title)
  const item={id:code,buyer:scrub(clean(buyer),b.name),kind:'Solicitation',groups,due,
    // A late warning can change a linked decision even outside the fit filter.
    label:(listingKeys||b.format==='bonfire'||b.format==='syndication')&&publishable(title)?
     statusExcerpt(title,145):scrub(title,groups.join(', ')),
    posted:posted||null,href:href.href,rev:rev||''}
  // This board validates the complete title against the register limit.
  // Preserve the suffix in both the screening key and the public row.
  if(b.format==='westchesterNy'){
   if(!publishable(title)||title!==label||title.length>170)throw Error('layout')
   item.label=title
  }
  if(b.format==='boiseHousing'&&listing.visit||b.key==='meridianmi'&&listing.mandatory)item.directoryTitle='Check mandatory requirements · '+item.label
  if(b.format==='stLouis'&&rev)item.directoryTitle='Listed as '+code+rev+' · '+item.label
  if(b.format==='uwProjects'&&rev)item.directoryTitle='Addenda · '+item.label
  if(b.format==='overland')item.directoryTitle=rev+' · '+item.label
  if(b.format==='topeka'&&rev)item.directoryTitle='Updates · '+item.label
  if(b.format==='okdot'&&rev)item.directoryTitle='Amendment · '+item.label
  if(b.format==='njDpp')item.directoryTitle=(rev==='Amended'?'Amended · ':'')+'Check date · '+item.label
  if(b.format==='memphis')item.directoryTitle='Check date · '+(rev?rev+' · ':'')+item.label
  if(b.format==='wa'){
   const flags=[listing.selective?'Selective':'',item.rev?'Amended '+item.rev:''].filter(Boolean)
   if(listing.selective)item.rev+=' selective'
   if(flags.length)item.directoryTitle=flags.join(' · ')+' · '+item.label
   item.webs=listing.webs
   item.rev+=' '+JSON.stringify(item.webs)
  }
  if(b.format==='dallas'){
   Object.assign(item,listing)
   item.directoryTitle='Anticipated '+listing.anticipated+' · '+item.label
  }
  if((b.format==='ulsterNy'||b.format==='portageOh')&&!due){item.opening=rev.slice(8);item.directoryTitle=rev+' · '+item.label}
  if(b.format==='jeffersonAl')item.opening=rev.slice(8)
  if(b.format==='sdLettings'){
   item.opening=listing.opening
   item.directoryTitle='Letting '+listing.opening+' · '+listing.flags+item.label
  }
  if(b.format==='issuerOpenings'&&listing.opening){
   item.opening=listing.opening
   item.directoryTitle='Opening '+listing.opening+' · '+(listing.amended?'Addenda · ':'')+item.label
  }
  if(b.format==='camden'){item.opening=listing.opening;item.directoryTitle='Opening '+listing.opening+' · '+item.label}
  if(b.format==='monroe'||b.format==='sbcounty'){item.opening=listing.opening;item.directoryTitle=rev+' · '+item.label}
  if(b.format==='erie'){
   item.opening=listing.opening
   item.fileCheck=listing.verified
   item.directoryTitle='Opening '+listing.opening+' · '+(listing.verified?'':'Check files · ')+item.label
  }
  if((b.format==='lakeOhio'||b.format==='highland'||b.format==='howard')&&!due)item.directoryTitle=rev.split(' · ')[0]+' · '+item.label
  if(['idDop','moPlan'].includes(b.format))item.directoryTitle=rev+' · '+item.label
  if((b.format==='campusTable'||b.key==='idsde'||b.key==='mht')&&listing.amended)item.directoryTitle='Addenda · '+item.label
  if(b.format==='uky'){
   if(!due)item.opening=listing.date
   item.directoryTitle=(due?'Revised due ':'Opening/closing ')+listing.date+(listing.addendum?' · Addendum':'')+' · '+item.label
  }
  if(b.format==='ne'){
   if(listing.opening)item.opening=listing.opening
   item.directoryTitle=(item.opening?'Bid opening '+item.opening:'Continuous')+' · '+item.label
  }
  if(b.format==='aloha'){item.opening=rev.slice(12);item.directoryTitle=rev+' · '+item.label}
  if(b.format==='lapac')item.opening=listing.opening
  if(b.format==='lapac'||b.format==='nyogs'&&rev.startsWith('Bid opening '))item.directoryTitle=rev+' · '+item.label
  if(b.format==='civic')item.close=item.rev
  if(close)item.close=close
  if(state)item.state=state
  if(b.format==='civic'){
   // A buyer may list the same posting under several categories. Keep
   // distinct detail URLs even when the bid number repeats.
   const identity=b.countedGrid||cityScopes.has(b.fips)?item.href:JSON.stringify([code,item.href])
   // Contradictory repeated cards were previously last-write-wins.
   // Fail the snapshot so the prior verified data survives both orders.
   if(seenCivic.has(identity)){
    if(seenCivic.get(identity)!==JSON.stringify(item))throw new CivicLayout('duplicate')
    return
   }
   seenCivic.set(identity,JSON.stringify(item))
  }
  count++
  // Normalized subjects are for combining pages. Keep the exact
  // observations until the county can supply its own wording.
  const rowKey=b.format==='syndication'?JSON.stringify([code,item.buyer,item.state]):b.format!=='gc'?code:marylandSubject(item)?
   JSON.stringify([code,item.href,item.label,item.due,item.posted]):
   JSON.stringify([indexOccurrence(item),supplement(item.label)?item.href:null])
  if(b.format==='gc'&&rows.has(rowKey))return
  if(log)raw.push(item)
  if(listingKeys)listingKeys.push([code,item.buyer])
  if(all||groups.length)rows.set(b.format==='civic'||b.format==='bonfire'||b.format==='scmore'||b.key==='iwwashcomd'?JSON.stringify([code,item.href]):listingKeys?JSON.stringify([code,item.buyer]):rowKey,item)
 }
 if(['bonfire','gc','syndication','jaggaer','ion','mcps','gw','citi','jcps','cherokee'].includes(b.format))metroRows=platform(b,html,add,day)
 else if(b.format==='houstonGA')houstonGA(b,html,add,day,clean,publishable)
 else if(b.format==='buyNet')buyNet(b,html,add,day,clean,publishable)
 else if(b.format==='wayneResa')wayneResa(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='beachCalendar')miamiBeach(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='franklinKy')franklinKy(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='stLouis')stLouis(b,html,add,at,day,clean,publishable)
 else if(b.format==='alBuilds')alBuilds(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='ilCdb')ilCdb(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='maDsb')maDsb(b,html,add,at,day,clean,publishable)
 else if(b.format==='idDpw')idDpw(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='moFmdc')moFmdc(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='msDfa')msDfa(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='njDpp')njDpp(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='sdLettings')sdLettings(b,html,add,at,clean,publishable)
 else if(b.format==='eastProvidence')eastProvidence(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='leavenworth')leavenworth(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='denver')denver(b,html,add,at,day,clean,publishable)
 else if(b.format==='hendersonSchools')hendersonSchools(b,html,add,clean,publishable,summaries)
 else if(b.format==='overland')overland(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='owensboro')owensboro(b,html,add,at,day,clean,publishable)
 else if(b.format==='portlandWater')portlandWater(b,html,add,at,day,clean,publishable)
 else if(b.format==='uwProjects')uwProjects(b,html,add,at,day,clean,publishable)
 else if(b.format==='berkeleyCA')berkeleyCA(b,html,add,at,day,clean,publishable)
 else if(b.format==='topeka')topeka(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='campbellKy')campbell(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='okdot')okdot(b,html,add,at,day,publishable,summaries)
 else if(b.format==='baltimore')baltimore(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='worcester')worcester(b,html,add,at,day,clean,publishable)
 else if(b.format==='harfordSchools')harfordSchools(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='wichita')wichita(b,html,add,at,clean,publishable,summaries)
 else if(b.format==='hutchinson')hutchinson(b,html,add,at,clean,publishable,summaries)
 else if(b.format==='boiseHousing')boiseHousing(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='cityBids')cityBids(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='memphis')memphis(b,html,add,clean,publishable,summaries)
 else if(b.format==='waterBoard')waterBoard(b,html,add,at,day,clean,publishable)
 else if(b.format==='issuerOpenings')issuerOpenings(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='parkBids')parkBids(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='campusTable')campusTable(b,html,add,at,day,clean,publishable,summaries)
 else if(b.format==='uky')uky(b,html,add,at,clean,day,publishable)
 else if(stateAdapters.has(b.format))metroRows=stateAdapters.get(b.format)({b,html,at,day,clean,add,eastern,publishable,summaries})
 else if(b.format==='mnosp')minnesota(b,html,add,at)
 else if(b.format==='lapac')lapac(b,html,add,at,summaries)
 else if(b.format==='nyscr')reporterRows(b,html,add)
 else if(b.format==='berkeley')berkeley(b,html,add)
 else if(b.format==='salem')salem(b,html,add,eastern(at).slice(0,10))
 else if(['dodge','scurry'].includes(b.format))countyPosts(b,html,add)
 else if(b.format==='ocean')ocean(b,html,add)
 else if(b.format==='licking')licking(b,html,add)
 else if(b.format==='clarkRfp')clarkRfp(b,html,add,at)
 else if(b.format==='anderson')anderson(b,html,add,at)
 else if(b.format==='fairfaxVa')fairfaxVa(b,html,add,eastern(at).slice(0,10),summaries)
 else if(b.format==='laDpw')laDpw(b,html,add,at)
 else if(b.format==='alamedaCa')alamedaCa(b,html,add,at)
 else if(b.format==='johnstonNc')johnstonNc(b,html,add,at)
 else if(b.format==='jeffersonAl')jeffersonAl(b,html,add,at)
 else if(b.format==='sedgwickKs')sedgwickKs(b,html,add,at)
 else if(b.format==='portageOh')portageOh(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='countyOpen')countyOpen(b,html,add,at)
 else if(b.format==='milwaukeeWi')milwaukeeWi(b,html,add,at)
 else if(b.format==='charlotteFl')charlotteFl(b,html,add,at)
 else if(b.format==='baldwinAl')baldwinAl(b,html,add,at)
 else if(b.format==='cumberlandNj')cumberlandNj(b,html,add,at)
 else if(b.format==='schenectadyNy')schenectadyNy(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='henricoVa')henricoVa(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='westchesterNy')westchesterNy(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='cameronTx')cameronTx(b,html,add,at)
 else if(b.format==='lawrencePa')lawrencePa(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='ulsterNy')ulsterNy(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='newberrySc')newberry(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='chesterfieldSc')chesterfield(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='passaic')passaic(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='sullivanNy')sullivanNy(b,html,add,eastern(at).slice(0,10))
 else if(b.format==='worcesterMd')worcesterMd(b,html,add,at)
 else if(b.format==='kentMd')kentMd(b,html,add,at)
 else if(b.format==='sussexDe')sussexDe(b,html,add,at)
 else if(b.format==='howard')howard(b,html,add,at)
 else if(b.format==='highland')highland(b,html,add,at)
 else if(b.format==='clermont')clermont(b,html,add,at)
 else if(b.format==='lakeOhio')lakeOhio(b,html,add,at)
 else if(b.format==='summitOhio')summitOhio(b,html,add,at)
 else if(b.format==='skagit')skagit(b,html,add,at,day)
 else if(b.format==='miami')miami(b,html,add,eastern(at))
 else if(b.format==='sbcounty')sbCounty(b,html,add)
 else if(b.format==='summit')summit(b,html,add,at)
 else if(b.format==='archuleta')archuleta(b,html,add,day)
 else if(b.format==='dallas')dallas(b,html,add,day)
 else if(b.format==='camden')camden(b,html,add,day)
 else if(b.format==='monmouth')monmouth(b,html,add,day)
 else if(b.format==='monroe')monroe(b,html,add)
 else if(['erie','mobile'].includes(b.format))countyTable(b,html,add)
 else if(b.format==='ak'){
  // Only visible listing rows can attest to the active selection.
  // Partition before matching so a damaged row cannot absorb the next
  // notice, its closing anchor, or its posted date.
  const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  if(!page.includes('selected="selected" value="Active"')||/<!--|<template\b/i.test(page))throw Error('layout')
  const seen=new Map()
  for(const part of page.split(/<tr\b/i)){
   if(!/hlNotice" href=/i.test(part))continue
   const row=part.split(/<\/tr>/i)
   const link=/hlNotice" href="View\.aspx\?id=(\d+)">([^<]+)<br\s*\/?>([^]*?)<\/a>/i.exec(row[0])
   if(row.length<2||!link||part.match(/hlNotice" href=/gi).length!==1)throw Error('layout')
   const [,id,title]=link,name=clean(title)
   const tail=row[0].slice(link.index+link[0].length)
   const posted=day(tail)
   const identity=JSON.stringify([name,posted])
   if(seen.has(id)){
    if(seen.get(id)!==identity)throw Error('layout')
    continue
   }
   seen.set(id,identity)
   const numbered=alaskaNumber(name)&&name.length<=145&&publishable(name)&&classify(name).length&&
    !/cancel|withdraw|closed|award|rescind|postpon|sole source|intent to|amend|addend|request for information|\bRFI\b/i.test(name)
   if(!numbered&&!/\b(?:ITB|RFP|RFQ|IFB|invit(?:ation|e) (?:to|for) bids?|request for (?:quotes?|quotations?|proposals?))\b/i.test(title))continue
   // An explicitly empty posting cell cannot be filled by an archive stamp.
   if(!posted||/^\s*(?:<\/td>\s*)?<td\b[^>]*>(?:\s|&nbsp;)*<\/td>\s*<td\b/i.test(tail)&&
      clean(tail).match(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g)?.length===1)throw Error('layout')
   // Alaska's second date is the archive date, not a response deadline.
   add('AK-'+id,title,null,'View.aspx?id='+id,null,posted)
  }
  if(!count)throw Error('layout')
 }else if(b.format==='nywide'){
  const source=JSON.parse(html)
  if(!Array.isArray(source)||!source.length)throw Error('layout')
  for(const r of source){
   const row=structured({key:'ny',name:b.name,url:'https://data.cityofnewyork.us/resource/dg92-zbpx.json?$limit=1'},r)
   if(row?.kind==='Solicitation')add(row.id,row.directoryTitle,row.due,row.href,row.buyer,row.posted)
  }
 }else if(b.format==='scmore'){
  const category=b.key.slice(2),stamp=eastern(at).slice(0,10),seen=new Set()
  const parts=html.split(/<b>Project Name:<\/b>/i).slice(1)
  if(!parts.length){
   for(const r of scbo(html,category,stamp))add(r.id,r.directoryTitle,r.due,r.href,r.buyer,r.posted,null,r.close)
  }else{
   edition(html,category,stamp)
   for(const part of parts){
    const text=clean(part)
    const m=text.match(/^(.*?) Agency\/Owner: (.+?) Ad Publish Date: (.*?) Project Number: (.*?)(?: # of Bid Copies:| Construction Cost Range:| Number of Resume Copies:| Bid\/Submittal Date| Project Location:)/i)
    const {print,due,posted,close}=adFields(part,true)
    if(!m||seen.has(print))throw Error('layout')
    seen.add(print)
    add('SCBO '+print,m[1],due,'/printad?a='+print,m[2],posted,null,close)
   }
  }
 }else if(b.format==='civic'){
  if(b.fips&&!countyTitle(b,html))throw new CivicLayout(officeFailure(b,html))
  if(/all new bids[^<]{0,60}platform: procurenow|partnered with opengov(?:-procurement)?[^<]{0,70}transition|new eprocurement portal|has (?:moved|transitioned) to (?:a new )?(?:eprocurement|opengov)/i.test(html))throw Error('successor portal')
  const parts=html.split(/class="bidTitle"/i).slice(1)
  if(!parts.length&&!/There are no open bid postings at this time/i.test(html))throw new CivicLayout('grid')
  // Boards admitted from a verified empty grid must remain on Open Bids.
  // A filtered page, a stray empty banner or a template change cannot clear prior rows.
  let roles=[]
  if(b.archiveProof||b.countedGrid){
   const ids=new Set(parts.map(x=>x.match(/href="\/?bids\.aspx\?bidID=(\d+)"/i)?.[1]))
   if((html.match(/class="bidStatus"/gi)||[]).length!==parts.length||
    [...html.matchAll(/bids\.aspx\?bidID=(\d+)/gi)].some(m=>!ids.has(m[1])))throw new CivicLayout('card count')
   const selectors=html.match(/<select\b[^>]*id="CatID"[^>]*>[^]*?<\/select>/gi)||[]
   const toggles=html.match(/<input\b[^>]*id="showAllBids"[^>]*>/gi)||[]
   const empty=html.match(/There are no open bid postings at this time\./gi)||[]
   if(selectors.length!==1||!selectors[0].includes('<option value="showStatus" selected>Open Bids</option>')||
    selectors[0].match(/<option\b[^>]*\bselected\b/gi)?.length!==1||toggles.length!==1||/\bchecked\b/i.test(toggles[0])||
    empty.length!==(parts.length?0:1)||(!parts.length&&/bidID=\d|class="bidStatus"/i.test(html)))throw new CivicLayout('open filter')
   const scope=b.fips==='13321'?{categories:{17:[worthCategory,'bid']}}:
    b.fips==='18003'?{categories:{17:['Surveyor','bid']}}:b.fips==='45075'?{categories:{18:['Orangeburg County Bid Opportunities','bid']}}:cityScopes.get(b.fips)
   if(b.countedGrid)roles=countedCivic(html,parts.length,selectors[0],scope)
  }
  for(const [index,x] of parts.entries()){
   const a=x.match(/href="(?:\/)?bids\.aspx\?bidID=(\d+)"[^>]*>([\s\S]*?)<\/a>/i)
   const status=clean(x.split(/class="bidStatus"/i)[1]).slice(0,180)
   if(!a||!status.includes('Closes:'))throw new CivicLayout('card fields')
   // A standing redirect can itself be an "Open" posting in several categories.
   // Require an explicit migration statement within the card, not a vendor
   // mention, a single bid's delivery instructions or a link in the footer.
   const card=clean(x.split(/class="bidStatus"/i)[0])
   if(/\b(?:all (?:new |future |current )?(?:solicitations|bids|bid opportunities) (?:are|will be) (?:available|posted|listed) (?:only )?(?:on|through|via)|(?:purchasing division|purchasing department|procurement office|county) has (?:moved|transitioned) to) (?:public purchase|bidnet direct|opengov|bonfire)\b/i.test(card))throw Error('successor portal')
   if(roles.length){
    if(roles[index].id!==a[1])throw new CivicLayout('card order')
    if(roles[index].role!=='bid')continue
    if(/\b(?:bid tab(?:ulation)?|responders list|notice of intent|sole source|attendee sheet|emergency procurement)\b/i.test(clean(a[2])))throw new CivicLayout('excluded notice')
   }
   if(!/Closes:\s*Open\b/i.test(status)){if(b.archiveProof||b.countedGrid)throw new CivicLayout('status');continue}
   if(b.fips==='18003'&&allenNotice(x,a[1],a[2],card,eastern(at).slice(0,10)))continue
   // Never borrow dates or times from a following meeting, script or footer.
   const field=status.match(/Closes:\s*Open\s+(\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2}))\b(?:\s+((?:1[0-2]|0?[1-9]):[0-5]\d\s*[AP]M)\b)?/i)
   const due=field?day(field[1]):null
   if(b.countedGrid&&(!due||!field[2]))throw new CivicLayout('closing time')
   if(!due&&/Bid Opening:?\s*\d{1,2}\/\d{1,2}\/(?:20)?(?:1\d|2[0-5])\b/i.test(clean(x.split('class="bidStatus"')[0])))continue
   const code=clean(x.match(/Bid No\.<\/strong>([^<]+)/i)?.[1]).replace(/^Ref\.\s*#?/i,'')
   // Dec 30 detail pages: the index says Upon Contract. Never assign
   // these dates to a different card or override a newer dated grid.
   if(b.fips==='13013'&&!due&&/Closes: Open Upon Contract/.test(status)){
    const verified=new Map([['62:RFB2027-11','2027-01-14'],['64:RFP2027-10','2027-01-14'],['65:RFP2027-12','2027-01-21']])
    const date=verified.get(a[1]+':'+code)
    if(date&&clean(a[2]).startsWith(code+' ')&&!/addend|extend|cancel|amend|postpon|withdraw/i.test(card)){
     add(code,a[2],date,'/bids.aspx?bidID='+a[1],null,null,'2:00 PM')
     continue
    }
   }
   if(b.fips==='13321'){
    worthNotice(x,a[2],code,due,field[2],eastern(at).slice(0,10))
    add(b.key+'-'+a[1],a[2],due,'/bids.aspx?bidID='+a[1],null,null,field[2])
    continue
   }
   if(b.fips==='45075'){
    const close=x.split('class="bidStatus"')[1]?.match(datedCivicClose)
    const today=eastern(at).slice(0,10)
    if(due<today||Date.parse(due)-Date.parse(today)>366*86400000||
       (x.split('class="bidStatus"')[0].match(/Bid No\.<\/strong>/g)||[]).length!==1||
       !close||field[1]!==close[1]||field[2]!==close[2]||!/^FY\d\d-\d{4}$/.test(code)||
       !scrub(clean(a[2]),'')||clean(a[2]).length>145||/[<>]/.test(a[2]))throw new CivicLayout('notice')
   }
   const label=b.fips==='29037'?cassTitle(a[2],clean(x.slice(a.index+a[0].length).split(/class="bidStatus"/i)[0]),due,field[2]):a[2]
   add(code||b.key+'-'+a[1],label,due,'/bids.aspx?bidID='+a[1],null,null,due?field[2]:undefined)
  }
  if(b.fips==='13321'&&(!count||count!==parts.length))throw new CivicLayout('card count')
  if(b.fips==='18003'&&!count)throw new CivicLayout('card count')
 }else if(b.format==='nyogs'){
  // Centralized contracts only. Opening dates are not submission deadlines.
  if(b.url!=='https://ogs.ny.gov/procurement/bid-opportunities')throw Error('layout')
  const tables=[...html.matchAll(/<table\b[^>]*>\s*<caption>Bid Calendar<\/caption>\s*<tbody>([\s\S]*?)<\/tbody>\s*<\/table>/gi)]
  if(tables.length!==1)throw Error('layout')
  const entries=[...tables[0][1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
  if(clean(entries.shift()?.[1])!=='Description Bid Opening Date Bid # Group #')throw Error('layout')
  const unique=new Set()
  for(const [,row] of entries){
   const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1])
   const [title,opening,id,group]=cells.map(clean)
   const anchor=cells[0]?.match(/^\s*<a href="(?:https:\/\/ogs\.ny\.gov)?(\/[A-Za-z0-9-]+(?:\/[A-Za-z0-9-]+)*)"[^>]*>([\s\S]+?)<\/a>\s*$/i)
   if(cells.length!==4||!anchor||!title||!/^\d{4,5}$/.test(id)||unique.has(id)||group&&!/^\d{5}$/.test(group))throw Error('layout')
   if(!/^\/(?:procurement\/biddocument\/\d{4,5}(?:CR)?BID|(?:bid|rfq|rfp|ifb)-[a-z0-9-]+)$/i.test(anchor[1]))throw Error('layout')
   const ref=anchor[1].match(/(?:biddocument\/|^\/[a-z]+-)(\d{4,5})(?!\d)/i)
   if(ref&&ref[1]!==id)throw Error('layout')
   const continuous=opening==='*Continuous Recruitment*'
   if(!continuous&&(!/^\d{4}-\d\d-\d\d$/.test(opening)||!Number.isFinite(Date.parse(opening))||
      !new Date(opening).toISOString().startsWith(opening)))throw Error('layout')
   unique.add(id)
   add(id,title,null,anchor[1],b.name,null,continuous?'Continuous recruitment':'Bid opening '+opening)
  }
 }else if(b.format==='arosp'){
  // The OSP site also lists awards and other agencies' opening dates. Only
  // published rows in the Response Deadline table have this contract.
  const tables=[...html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)].map(m=>m[0])
  const select=tables.filter(t=>clean(t.split(/<\/thead>/i)[0]).includes('Status RFP Name Description Posting Date Response Deadline Department Details'))
  if(select.length!==1)throw Error('layout')
  const body=select[0].match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i)?.[1]
  if(!body)throw Error('layout')
  const seen=new Set()
  for(const [row] of body.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
   const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1])
   const [status,name,,posted,due,agency]=cells.slice(0,6).map(clean)
   const link=cells[6]?.match(/href="([^"]+)"/i)?.[1]
   if(status!=='publish'||!name||!agency||!day(posted)||!day(due)||!arPreview(link)||seen.has(link))throw Error('layout')
   seen.add(link)
   const code=name.match(/^([A-Z]{2,8}-\d\d-[0-9A-Z]+-[A-Z]+)\s+/i)
   const id=code?.[1]||'AR-'+link.split('/').pop().split('?')[0]
   add(id,code?name.slice(code[0].length):name,day(due),link,agency,day(posted),id+' '+day(due))
  }
  if(!seen.size)throw Error('layout')
 }else if(b.format==='tx'){
  const page=esbdPage(html,Number(new URL(b.url).searchParams.get('page')||1))
  const {blocks}=page
  pageLinks=page.pageLinks
  listed=blocks.length
  for(const x of blocks){
   const a=x.match(/href="(\/esbd\/[^"]+)"[^>]*>([^<]*)</i),s=clean(x)
   const info=s.match(/Solicitation ID:\s*(.*?) Due Date:\s*(.*?) Due Time:\s*(.*?) Agency\/Texas SmartBuy Member Number:\s*(.*?) Status:\s*(.*?) Posting Date:\s*([^ ]+)/)
   if(!a||!info)throw Error('layout')
   // Keep the reported wall time separate from the day. Never
   // infer a zone, parse surrounding text or choose between times.
   const m=info[3].match(/^(0?[1-9]|1[0-2]):([0-5]\d)\s*([AP])M$/i)
   const close=m?String(+m[1]%12+(/p/i.test(m[3])?12:0)).padStart(2,'0')+':'+m[2]:''
   if(/^(Posted|Addendum Posted)$/.test(info[5]))add(info[1],a[2],day(info[2]),a[1],'Texas agency '+info[4],day(info[6]),info[5]+' '+(s.match(/Last Updated: ([\d/: apm]+)/i)?.[1]||''),close)
  }
  // A page with duplicate identities would store a different active
  // count in the directory and the board. Preserve the prior pair.
  if(!blocks.length||new Set(listingKeys.map(k=>JSON.stringify(k))).size!==count)throw Error('layout')
 }else if(b.format==='gpo'){
  for(const x of html.split('_contractDetails">').slice(1)){
   const m=clean(x).match(/Program\/Jacket Number: (.*?) Title: (.*?) Bid Opening Date: (.*?) Contract Type:/)
   if(m&&Number.isFinite(Date.parse(m[3])))add(m[1],m[2],new Date(m[3]).toISOString().slice(0,10))
  }
 }else throw Error('layout')
 if(b.key==='bfutah'&&!count)throw Error('layout')
 if(!count&&!['laDpw','sussexDe','howard','highland','anderson','clermont','lakeOhio','summitOhio','clarkRfp','skagit','summit','salem','dodge','scurry','civic','tx','gpo','ak','bonfire','gc','syndication','jaggaer','ion','mcps','gw','citi','jcps','cherokee'].includes(b.format)||b.format==='gpo'&&!html.includes('_contractDetails'))throw Error('layout')
 if(log)log(raw)
 return {read:count,items:[...rows.values()],...(metroRows?.uniqueEvents?{eventGrid:metroRows}:{}),...(metroRows?.total===count?{metroRows:metroRows.matched}:{}),...(listingKeys?{listingKeys,listed,pageLinks}:{})}
}
