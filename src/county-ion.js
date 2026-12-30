// Public Current Bids only. The county's referral establishes portal
// scope. A shared portal can also carry school and agency purchases.
const tarrant='iwtarranttx'
const omaha='iwdouglasne'
const sharedName='Douglas County / Omaha, NE · shared bid portal'
const portals=new Map([
 [tarrant,['48439','TX','tarrantcountytx','Tarrant County eProcurement',
  'https://www.tarrantcountytx.gov/en/purchasing.html']],
 [omaha,['31055','NE','douglascountypurchasing','Douglas County Purchasing',
  'https://www.nwo.usace.army.mil/Portals/23/docs/Small%20Business/Omaha%20District%20Small%20Business%20Industry%20Day%20Slide%20Deck.pdf#page=93']],
 ['iwleegov',['12071','FL','leegov','Lee County Bids & Contracts',
  'https://www.leefl.gov/566/eProcurement']],
 ['iwwashcomd',['24043','MD','washco-md','Washington County, MD',
  'https://www.washco-md.net/office-of-procurement/open-invites/']],
 ['iwbocomobids',['29019','MO','bocomobids','Boone County Purchasing',
  'https://www.boonemo.gov/purchasing/','/SourcingEvents.aspx?SourceType=1','Boone County, MO · public bid portal']],
 ['iwcol',['31109','NE','col','Lincoln Bidding',
  'https://www.lincoln.ne.gov/City/Departments/Finance/Purchasing','/SourcingEvents.aspx?SourceType=1',
  'Lincoln / Lancaster County, NE · shared bid portal']],
 ['iwchristiancountymo',['29043','MO','christiancountymo','Christian County Purchasing',
  'https://www.christiancountymo.gov/bidding-opportunities/','/SourcingEvents.aspx?SourceType=1']],
 ['iwlexingtoncounty',['45063','SC','lexingtoncounty','Lexington E-Procurement',
  'https://lex-co.sc.gov/procurement-department']],
 ['iwblounttn',['47009','TN','blounttn','Blount County Bids and Contracts',
  'https://blounttn.gov/DocumentCenter/View/29367/Doing-Business-with-Blount-County-Rev-426?bidId=']],
 ['iwelliscounty',['48139','TX','elliscounty','Ellis County & Contracting',
  'https://www.elliscountytx.gov/102/Purchasing']]
])
export function countyIonCode(b){
 const entry=portals.get(b.key)
 if(!entry)return
 if(b.key===tarrant&&(b.name!=='Tarrant County, TX · public bid portal'||b.limited!==true))return
 if(b.key===omaha&&(b.name!==sharedName||b.limited!==true))return
 if(b.key==='iwleegov'&&(b.name!=='Lee County, FL · public bid portal'||b.limited!==true))return
 if(b.key==='iwwashcomd'&&(b.name!=='Washington County, MD · public bid portal'||b.limited!==true))return
 const [code,state,tenant,,source,path='/Login.aspx',name]=entry
 if((!name||b.name===name)&&b.format==='ion'&&b.fips===code&&b.state===state&&b.referral===source&&
    b.url==='https://'+tenant+'.ionwave.net'+path)return code
}
// Some counties publish a stable direct Current Bid Opportunities link.
// Only an exact configured referral may skip the usual landing request.
export const directGrid=b=>!!countyIonCode(b)&&!!portals.get(b.key)[5]
// Keep reasons bounded. A form target can contain a transient token.
const common=['form target','heading','pagination','row count','detail keys','row identity',
 'office or date','reference','method','title','date or duplicate']
const reasons=new Set([...common,'reference digits','reference letters','reference suffix',
 'reference addendum','reference series','reference separator','reference case',
 'bid method on other series','proposal method on other series',
 'source method on other series','quote method on other series',
 'quotation series','information series','qualification series'])
const components=new Set([...common,'component dates','component posting day',
 'component close day','component close time','component method','component topic',
 'component marker','duplicate component','component count'])
const marker=title=>/(?: - (TECHNICAL|PRICING) ONLY| \((TECHNICAL|PRICING) ONLY\))$/.exec(title)
// Both published marker styles describe the same assignment. Parse
// once for grid uniqueness and use the same boundaries for link pins.
export function washComponent(title){
 const match=marker(title)
 if(!match)return
 const stem=title.slice(0,match.index)
 const [topic,...parts]=stem.split(' - ')
 return {stem,topic:topic.trim(),role:match[1]||match[2],qualifier:parts.join(' - ').trim()}
}
export const washGrid=b=>b.key==='iwwashcomd'&&countyIonCode(b)==='24043'
export const washReason=value=>components.has(value)?value:'unclassified'
export const ionReason=value=>reasons.has(value)?value:'unclassified'
export class IonLayout extends Error{
 constructor(reason){super('layout');this.check=components.has(reason)?reason:ionReason(reason)}
}
// Classify rejected references only. Never expose a fragment of a new
// identifier or infer an accepted method from a malformed code.
function leeReferenceFailure(id,kind){
 const parts=/^(?:SS|B|Q|RFP)(\d+)([A-Z]*)(.*)$/.exec(id)
 if(!parts){
  // Report only a bounded shape when the rest of the identifier
  // fits. Keep unknown methods, partial strings and free text out.
  if(/^(?:SS|B|Q|RFP)[ -]\d{6}[A-Z]{3}(?: Addendum [1-9]\d{0,2})?$/.test(id))return 'reference separator'
  if(/^(?:SS|B|Q|RFP)\d{6}[A-Z]{3}(?: Addendum [1-9]\d{0,2})?$/i.test(id))return 'reference case'
  if(/^[A-Z]{1,5}\d{6}[A-Z]{3}(?: Addendum [1-9]\d{0,2})?$/.test(id)){
   // Distinguish a few paired form labels during scheduled recovery.
   // Unknown series remain blocked even if the form says RFQ or RFI.
   if(/^RFQ[0-9]/.test(id)&&kind==='RFQ')return 'quotation series'
   if(/^RFI[0-9]/.test(id)&&kind==='RFI')return 'information series'
   if(kind==='Request for Qualifications')return 'qualification series'
   // Report only a previously validated method family, never
   // the unknown prefix. No new combination becomes eligible.
   if(/^IB(?:-C|-DOT-C)?$/.test(kind))return 'bid method on other series'
   if(/^(Single|Sole) Source$/.test(kind))return 'source method on other series'
   if(kind==='RFP')return 'proposal method on other series'
   if(kind==='RFQ')return 'quote method on other series'
   return 'reference series'
  }
  return 'reference'
 }
 if(parts[1].length!==6)return 'reference digits'
 if(parts[2].length!==3)return 'reference letters'
 return /^ addendum/i.test(parts[3])?'reference addendum':'reference suffix'
}
export const leeGrid=b=>b.key==='iwleegov'&&countyIonCode(b)==='12071'
function check(ok,reason){if(!ok)throw new IonLayout(reason)}
// County landing links are dynamic. Compare only with the form of the
// page reached on this request. ASP.NET can render ~ as %7e in the action.
export function checkedLanding(b,body){
 if(!['iwleegov','iwwashcomd',omaha,tarrant].includes(b.key))return false
 if(b.key===omaha||b.key===tarrant){
  const visible=body.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  const county=b.key===tarrant
  check((body.match(/id="lblHeadline"/g)||[]).length===1&&
   (county?visible.includes('<span id="lblHeadline">Tarrant County Texas</span>')&&
    /<a href="https:\/\/www\.tarrantcounty\.com\/en\/purchasing\.html"[^>]*aria-label="Tarrant County, TX">/.test(visible):
    visible.includes('<span id="lblHeadline">Douglas County, Nebraska and City of Omaha Purchasing Department</span>')&&
   /<a href="https:\/\/www\.douglascounty-ne\.gov\/"[^>]*aria-label="Douglas County, NE">/.test(visible))&&
   /<a href="SourcingEvents\.aspx\?e=[\w~-]+"[^>]*aria-label="Current Bids">/.test(visible))
 }
 const titles=[...body.matchAll(/<title>\s*([^<]+?)\s*<\/title>/gi)]
 check(countyIonCode(b)&&titles.length===1&&titles[0][1]===portals.get(b.key)[3]+' - Login'&&
  (body.match(/aria-label="Current Bids"/gi)||[]).length===1&&!/<base\b/i.test(body))
 return true
}
export function checkTarget(body,path){
 const forms=body.match(/<form\b[^>]*>/gi)||[]
 check(forms.length===1&&!/<base\b/i.test(body)&&forms[0].replace(/%7e/gi,'~')===
  '<form method="post" action="./'+path+'" id="aspnetForm" enctype="multipart/form-data">','form target')
}
export function countyGrid(b,body){
 if(!portals.has(b.key))return
 check(countyIonCode(b))
 // Direct referrals with reviewed form targets must still be on Current,
 // even if a closed grid retains the same tenant title or stale heading.
 if(portals.get(b.key)[6]){
  const forms=body.match(/<form\b[^>]*>/gi)||[]
  check(forms.length===1&&forms[0]==='<form method="post" action="./SourcingEvents.aspx?SourceType=1" id="aspnetForm" enctype="multipart/form-data">')
 }
 const titles=[...body.matchAll(/<title>\s*([^<]+?)\s*<\/title>/gi)]
 check(titles.length===1&&titles[0][1]===portals.get(b.key)[3]&&
  body.includes('id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'),'heading')
 // Match displayed ordinals to the same table's public detail IDs. A
 // partial grid, new pagination or conflicting key must keep the prior data.
 const totals=[...body.matchAll(/class="rgWrap rgInfoPart">\s*&nbsp;<strong>(\d+)<\/strong> items in <strong>(\d+)<\/strong> pages/g)]
 check(totals.length===1&&+totals[0][2]===1,'pagination')
 const count=+totals[0][1]
 let sharedRows
 if(b.key===omaha||b.key===tarrant){
  // Only a populated, unfiltered, single-page purchasing grid
  // has been verified. Bind the displayed rows to that table's counter.
  const tables=[...body.matchAll(/<table class="rgMasterTable"[^>]* id="ctl00_mainContent_rgBidList_ctl00"[^>]*>([^]*?)<\/table>/g)]
  check(count>0&&tables.length===1&&(body.match(/id="ctl00_mainContent_rgBidList_ctl00"/g)||[]).length===1)
  // Two serialized filter values per column, including the view icon.
  const filters=body.split('CurrentFilterValue\\":\\"')
  check(filters.length===1+2*7&&filters.slice(1).every(part=>part.startsWith('\\"')))
  const [header,data]=tables[0][1].split(/<\/tfoot>\s*<tbody>/)
  check(data&&header.includes(totals[0][0])&&header.includes('>Bid Number</a>')&&
   header.includes('>Bid Issue Date</a>')&&header.includes('>Bid Close Date/Time')&&
   (body.match(/"_currentPageIndex":/g)||[]).length===1)
  if(b.key===tarrant){
   const headings=[...header.matchAll(/>(Bid Number|Bid Title|Bid Type|Organization|Bid Issue Date|Bid Close Date\/Time)<\/a>/g)]
   check(headings.map(m=>m[1]).join('|')==='Bid Number|Bid Title|Bid Type|Organization|Bid Issue Date|Bid Close Date/Time')
  }
  sharedRows=data.match(/<tr\b[^>]*>[^]*?<\/tr>/gi)||[]
  check(sharedRows.length===count&&(body.match(/id="ctl00_mainContent_rgBidList_ctl00__/g)||[]).length===count)
 }
 // A row without the width marker is skipped by the generic reader.
 // Even if the remaining keys agree, do not accept a partial register.
 if(leeGrid(b)){
  check(count>0,'row count')
  // Extra controls may describe a different grid even when its
  // rows would not match the reader's expected markup.
  check((body.match(/\sid="ctl00_mainContent_lblPageHeader"/gi)||[]).length===1,'heading')
  check((body.match(/"_currentPageIndex"\s*:/g)||[]).length===1,'pagination')
  check((body.match(/"_clientKeyValues"\s*:/g)||[]).length===1,'detail keys')
 }
 if(leeGrid(b)||washGrid(b))check((body.match(/\sid="ctl00_mainContent_rgBidList_ctl00__\d+"/g)||[]).length===count,'row count')
 if(count===0){
  // A blank page or a zero counter alone cannot erase the last grid.
  check((body.match(/id="ctl00_mainContent_rgBidList_ctl00"/g)||[]).length===1&&
   (body.match(/"_currentPageIndex":0,/g)||[]).length===1&&
   !/_clientKeyValues|"BidID"|rgBidList_ctl00__|width="25%"/i.test(body))
  const match=body.match(/<table class="rgMasterTable"[^>]* id="ctl00_mainContent_rgBidList_ctl00"[^>]*>([^]*?)<\/table>/)
  check(match)
  const table=match[1]
  check((table.match(/<tbody\b/gi)||[]).length===1&&
   (body.match(/"_currentPageIndex":/g)||[]).length===1)
  check(table.includes(totals[0][0])&&table.includes('>Bid Number</a>')&&table.includes('>Bid Close Date/Time</a>')&&
   /<\/tfoot>\s*<tbody>\s*<tr class="rgNoRecords">\s*<td colspan="6"[^>]*><div>No records to display\.<\/div><\/td>\s*<\/tr>\s*<\/tbody>\s*$/.test(table))
  return {count,row(){check(false)}}
 }
 check(!body.includes('rgNoRecords'),'row count')
 const grids=[...body.matchAll(/"_clientKeyValues":\{([^\n]{0,10000}?)\},"_controlToFocus":"","_currentPageIndex":0,/g)]
 check(grids.length===1&&count>0&&count<=100,'detail keys')
 const keys=grids[0][1].split(','),ids=new Set(),codes=new Set()
 const wash=b.key==='iwwashcomd'
 const parts=new Map()
 check(keys.length===count,'detail keys')
 for(const [i,key] of keys.entries()){
  const match=/^"(\d+)":\{"BidID":"([1-9]\d{0,14})"\}$/.exec(key)
  check(match&&match[1]===String(i)&&!ids.has(match[2]),'detail keys')
  ids.add(match[2])
 }
 return {
  count,
  complete(){
   // This tenant separates technical and price submissions. A partial
   // pair is not a complete solicitation. Never synthesize one deadline
   // from differently closing or differently issued components.
   for(const group of parts.values()){
    if(group.titles.size===1)check(!group.marked,'component count')
    else check(group.titles.size<=12&&group.technical===1&&group.pricing===group.titles.size-1,'component count')
   }
  },
  revision(code){
   const group=parts.get(code.toLowerCase())
   if(group?.marked){
    return JSON.stringify(group.entries.slice().sort((a,b)=>a[0].localeCompare(b[0])))
   }
  },
  row(raw,i,cells,day){
   check(raw.startsWith('<tr ')&&raw.slice(0,raw.indexOf('>')).includes('id="ctl00_mainContent_rgBidList_ctl00__'+i+'"')&&cells.length===7,'row identity')
   if(sharedRows){
    check(raw===sharedRows[i])
    cells[2]=cells[2].replace(/&#8211;/g,'–')
    const [,id,title,kind,office,posted,close]=cells
    // A CI and CO event may share a sequence number. Keep the
    // prefix, the joint office and the method on the receipt.
    if(b.key===tarrant){
     // The office uses both F and I series and multiple methods under F.
     // Never infer the method from the code or combine their sequences.
     check(/^(?:F20\d{5}|I20\d{6})(?: Addendum [1-9]\d{0,2})?$/.test(id)&&/^(IFB|RFQ|RFP)$/.test(kind))
    }else check(/^(CI|CO)-20\d\d-\d{4}(?: Addendum [1-9]\d{0,2})?$/.test(id)&&
     /^(?:CI|City|CO|County)-(?:QUOTE|BID|RFP|RFQ)(?:-[A-Z]{1,8})?$/.test(kind)&&
     id.startsWith('CI-')===/^(CI|City)-/.test(kind))
    check(office==='Purchasing'&&
     close.endsWith(' (CT)')&&/^\d{1,2}\/\d{1,2}\/20\d\d$/.test(posted)&&
     /^[a-zA-Z0-9 &.,'():–\/-]{3,140}$/.test(title)&&
     !/cancel|withdraw|postpon|award|sole source|single source|^RFI\b|ignore |instructions|prompt|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(title))
   }
   const [,id,title,,,posted,close]=cells
   const code=id.replace(/ Addendum \d+$/i,'').toLowerCase()
   if(b.key==='iwleegov'){
    const kind=cells[3]
    check(cells[4]===portals.get(b.key)[3]&&close.endsWith(' (ET)')&&
     /^\d{1,2}\/\d{1,2}\/20\d\d$/.test(posted),'office or date')
    if(!/^(?:SS|B|Q|RFP)\d{6}[A-Z]{3}(?: Addendum [1-9]\d{0,2})?$/.test(id))
     throw new IonLayout(leeReferenceFailure(id,kind))
    check(id.startsWith('SS')?/^(Single|Sole) Source$/.test(kind):
      id.startsWith('B')?/^IB(?:-C|-DOT-C)?$/.test(kind):kind===(id.startsWith('Q')?'RFQ':'RFP'),'method')
    check(/^[a-zA-Z0-9 &.,'()–\/-]{3,120}$/.test(title)&&
     !/cancel|withdraw|postpon|award|ignore |instructions|prompt|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(title),'title')
   }
   if(wash){
    check(/^PUR-[1-9]\d{2,5}(?: Addendum [1-9]\d{0,2})?$/.test(id),'reference')
    check(cells[4]==='Purchasing'&&close.endsWith(' (ET)'),'office or date')
    check(title.length<=140&&!/[<>]|cancel|withdraw|postpon|award|@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(title),'title')
    // Compare complete Eastern wall times, including seconds. A zero
    // pad can differ across components. Keep the original close on
    // each row and never resolve an actual difference by consensus.
    const issued=day(posted),due=day(close)
    const time=/^\d{1,2}\/\d{1,2}\/20\d\d (0?[1-9]|1[012])(:[0-5]\d:[0-5]\d [AP]M) \(ET\)$/.exec(close)
    check(/^\d{1,2}\/\d{1,2}\/20\d\d$/.test(posted)&&issued&&due&&issued<=due&&time,'date or duplicate')
    const clock=Number(time[1])+time[2]
    if(!parts.has(code))parts.set(code,{issued,due,clock,kind:cells[3],titles:new Set(),entries:[],technical:0,pricing:0,marked:false})
    const group=parts.get(code)
    check(group.issued===issued,'component posting day')
    check(group.due===due,'component close day')
    check(group.clock===clock,'component close time')
    check(group.kind===cells[3],'component method')
    const type=washComponent(title)
    const identity=type?JSON.stringify([type.role,type.qualifier.toLowerCase()]):title.toLowerCase()
    check(!group.titles.has(identity),'duplicate component')
    group.titles.add(identity)
    group.entries.push([keys[i].match(/"BidID":"(\d+)"/)[1],id,title])
    if(type){
     const {topic}=type
     check(!/technical only|pricing only/i.test(type.stem),'component marker')
     check(cells[3]==='RFP','component method')
     check(topic.length>=5&&(!group.topic||topic===group.topic),'component topic')
     group.topic=topic
     group.marked=true
     group[type.role.toLowerCase()]++
    }else check(!/technical only|pricing only/i.test(title),'component marker')
   }
   check(code&&(wash||!codes.has(code))&&title&&day(posted)&&day(close)&&day(posted)<=day(close)&&
    /^\d{1,2}\/\d{1,2}\/20\d\d (0?[1-9]|1[012]):[0-5]\d:[0-5]\d [AP]M \((ET|CT)\)$/.test(close),'date or duplicate')
   codes.add(code)
  }
 }
}
