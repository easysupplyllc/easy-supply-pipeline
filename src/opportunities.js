import {iowaDetail} from '../public/iowa.js'
import {montgomeryUrl} from '../public/notice-key.js'
// Official public listings only. Only item/category, agency and event metadata leave the parser.
const vaID='e73d7d04-74a0-4fd0-98f0-712a999b81df'
const vaFields='_id,Entity_Description,NIGP_#,NIGP_Description,Item_Description,Order_#,Order_Line_Number,Quantity_Ordered,Unit_Price,Unit_of_Measure,Line_Total,Order_Status,Ordered_Date'
const vaBase='https://data.virginia.gov/api/3/action/datastore_search'
const vaQuery=`SELECT ${vaFields.split(',').map(x=>'"'+x+'"').join(',')} FROM "${vaID}" WHERE "Order_Status"='Ordered' AND "NIGP_#" IN ('03778','20070','20074','66524','64010') ORDER BY "Ordered_Date" DESC, "_id" LIMIT 2400`
export const vaSite='https://data.virginia.gov/dataset/16198483-6116-4ba7-b96b-4c30f277cfdb/resource/'+vaID
export const vaLink=r=>vaBase+'?'+new URLSearchParams({resource_id:vaID,fields:vaFields,filters:JSON.stringify({'Order_#':r.id,Order_Line_Number:r.line})})
export const additions=[
 {key:'ia',name:'Iowa DAS',kind:'Active bid listings',url:'https://bidopportunities.iowa.gov/Home/DT_HostedBidsSearch?agencyId=&enteredSearchText=&draw=1&start=0&length=100',site:'https://bidopportunities.iowa.gov/',minimum:1,limit:100,hourly:true},
 {key:'de',name:'Delaware',kind:'Open bid listings',url:'https://data.delaware.gov/resource/2hnj-zwix.json?$limit=500&$order=contractnumber',site:'https://data.delaware.gov/d/2hnj-zwix',minimum:1,limit:500,hourly:true},
 {key:'la',name:'Los Angeles RAMP',kind:'Open bid listings',url:'https://data.lacity.org/resource/hf3r-utnq.json?$limit=1500',site:'https://data.lacity.org/d/hf3r-utnq',minimum:1,limit:1500,hourly:true},
 {key:'mdopen',name:'Montgomery County bids',kind:'Active solicitation listings',url:montgomeryUrl,site:'https://data.montgomerycountymd.gov/d/eeq6-nnwe',minimum:1,limit:500,hourly:true},
 {key:'va',name:'Virginia eVA · FY 2027',kind:'Five selected commodity codes',url:vaBase+'_sql?sql='+encodeURIComponent(vaQuery),site:vaSite,minimum:1500,limit:2400}
]
const safe=(s,max=105)=>typeof s==='string'&&s.length<=max&&/^[\p{L}0-9_ ,.()&'’#:–/-]+$/u.test(s)&&!/(?:https?|www\.|ignore|contact|instructions|prompt)/i.test(s)?s.trim():''
const iso=s=>/^\d{4}-\d\d-\d\d/.test(s)&&Number.isFinite(Date.parse(s.slice(0,10)))?s.slice(0,10):null
function deDay(s){
 if(typeof s!=='string'||!/^20\d\d-\d\d-\d\dT00:00:00\.000$/.test(s)||
    !iso(s)||new Date(s+'Z').toISOString()!==s+'Z')throw Error('shape')
 return s.slice(0,10)
}
const local=(ms,timeZone)=>Number.isFinite(ms)?new Date(ms).toLocaleDateString('sv-SE',{timeZone}):null
const iaZone='America/Chicago'
const iaStamp=s=>Number(/^\/Date\((\d{13})\)\/$/.exec(s)?.[1])
const iaClock=new Intl.DateTimeFormat('en-US',{timeZone:iaZone,hour:'numeric',minute:'2-digit',hour12:true})
const laDate=s=>local(Date.parse(String(s).replace(/Z$/,'')+'Z'),'America/Los_Angeles')
export function notices(f,body,classify){
 const parsed=JSON.parse(body)
 const raw=f.key==='ia'?parsed.aaData:parsed
 if(!Array.isArray(raw))throw Error('shape')
 const rows=[],ids=new Set()
 // A truncated first page can otherwise withdraw real opportunities.
 if(f.key==='ia'&&(!Number.isSafeInteger(parsed.iTotalRecords)||parsed.sEcho!==1||
    raw.length!==Math.min(parsed.iTotalRecords,f.limit)))throw Error('coverage')
 for(const r of raw){
  let id,buyer,title,href,due,posted,close
  switch(f.key){
   case 'ia':
    href=f.site+'Home/BidInfo?bidId='+r.ID
    if(r.IsActive!==true||r.Status!=='Open'||!iowaDetail(href)||
       !safe(r.BidNumber,70)||typeof r.Solicitation!=='string'||!r.Solicitation.trim())throw Error('shape')
    if(ids.has(r.ID.toLowerCase()))throw Error('duplicates')
    ids.add(r.ID.toLowerCase())
    id=r.BidNumber;buyer=r.AgencyName;title=r.Solicitation
    const start=iaStamp(r.EffectiveDate),until=iaStamp(r.ExpirationDate)
    if(!(start<=until))throw Error('shape')
    posted=local(start,iaZone);due=local(until,iaZone)
    // Display only whole minutes. A listing time is not a verified cutoff.
    if(until%60000===0)close=iaClock.format(until).replace(/\s+/g,' ')
    break
   case 'la':
    if(!['Open','Amended'].includes(r.stagename)||!/^https:\/\/www\.rampla\.org\/s\/opportunity-details\?id=[a-z0-9]+$/i.test(r.url?.url))continue
    id=r.rampid;buyer=r.department;title=r.title?.split(' - Closing:')[0];posted=laDate(r.bidpost);due=laDate(r.closedate);href=r.url.url
    break
   case 'de':
    // An incomplete export must not silently retire the previous ad.
    // The two midnight stamps encode dates, not receipt times.
    href=r.bidurl?.url;id=safe(r.contractnumber,70);title=r.contracttitle
    if(typeof href!=='string'||!/^https:\/\/mmp\.delaware\.gov\/Bids\/Details\/[1-9]\d*$/.test(href)||
       !id||typeof title!=='string'||!title.trim()||typeof r.agencycode!=='string'||
       !/^[A-Z0-9_-]{1,20}$/.test(r.agencycode))throw Error('shape')
    buyer='Delaware '+r.agencycode
    posted=deDay(r.opendate);due=deDay(r.deadlinedate)
    if(posted>due)throw Error('shape')
    if(ids.has(href))throw Error('duplicates')
    ids.add(href)
    break
   case 'mdopen':
    if(r.status!=='Active')continue
    id=r.number;buyer=r.department;title=r.description;posted=iso(r.issuancedate);due=iso(r.closingdate)
    href=f.url+'&number='+encodeURIComponent(id)
    break
  }
  if(!safe(id,70)||!title||!posted)continue
  const groups=/\b(?:program management services|rental and cleaning|laundering|fiberglass tote|tote tank|bulk tote)\b/i.test(title)?[]:classify(title)
  rows.push({id:safe(id,70),buyer:safe(buyer)||f.name,directoryTitle:title,label:safe(title,155)||null,kind:'Solicitation',groups,href,due,posted,...(close?{close}:{})})
 }
 if(rows.length<raw.length*.8)throw Error('coverage')
 return rows
}
// Never publish free text from an order. Group short product labels from the selected code and the description.
const products=[
 [/\b(?:totes?|tote bags?)\b/i,'Tote bags','Bags & backpacks'],
 [/\bbackpacks?\b/i,'Backpacks','Bags & backpacks'],
 [/\bpens?\b/i,'Pens'],[/\blanyards?\b/i,'Lanyards'],[/\b(?:tumblers?|water bottles?|mugs?)\b/i,'Drinkware'],
 [/\b(?:pins?|challenge coins?)\b/i,'Pins or coins','Awards & insignia'],
 [/\b(?:t[ -]?shirts?|tees?)\b/i,'T-shirts','Apparel & uniforms'],
 [/\b(?:caps?|hats?)\b/i,'Headwear','Apparel & uniforms']
]
const codes={'03778':['Promotional goods','Promotional goods'],'20074':['Screen printed apparel','Apparel & uniforms'],'20070':['Shirts','Apparel & uniforms'],'66524':['Bags and liners','Liners & waste bags'],'64010':['Padded bags','Institutional bags']}
export function virginia(body){
 const rows=JSON.parse(body)?.result?.records
 if(!Array.isArray(rows))throw Error('shape')
 const candidates=[]
 let present=0
 for(const r of rows){
  const code=r['NIGP_#'],desc=r.Item_Description
  if(!Object.hasOwn(codes,code)||!r['Order_#']||!r.Ordered_Date||!r.Order_Line_Number)continue
  present++
  const qty=Number(r.Quantity_Ordered),unitPrice=Number(r.Unit_Price),total=Number(r.Line_Total)
  const unit=r.Unit_of_Measure,id=safe(r['Order_#'],60),buyer=safe(r.Entity_Description)
  const line=String(r.Order_Line_Number),posted=iso(r.Ordered_Date)
  if(r.Order_Status!=='Ordered'||!id||!buyer||!posted||!/^\d{1,6}$/.test(line)||!desc||!['CS','EA','BX','CT'].includes(unit))continue
  if(!Number.isSafeInteger(qty)||qty<50||qty>1e7||!(unitPrice>=.01&&unitPrice<=250)||!Number.isFinite(total)||Math.abs(total-qty*unitPrice)>.005)continue
  if(/^\s*(?:shipping|freight|setup|imprint fee|service charge|artwork|surcharge|discount|delivery fee)|\b(?:setup charge|set.up fee|freight charge only)\b/i.test(desc))continue
  const product=products.find(([rx])=>rx.test(desc))
  const [type,group]=codes[code]
  const label=product?.[1]||type,groups=[product?.[2]||group]
  const freight=/freight (?:additional|extra|excluded|not included)/i.test(desc)?'Extra freight':/freight included/i.test(desc)?'Freight included':'Freight unconfirmed'
  candidates.push({id,buyer,posted,line,kind:'Purchase',groups,label,code,qty,unit,unitPrice,freight})
 }
 if(present<.9*rows.length||!candidates.length)throw Error('coverage')
 // Retain one representative line for each order and product. Limit serialised storage and disclose truncation.
 candidates.sort((a,b)=>b.qty*b.unitPrice-a.qty*a.unitPrice||a.id.localeCompare(b.id)||Number(a.line)-Number(b.line))
 const unique=new Map()
 for(const r of candidates){
  const k=[r.buyer,r.id,r.label].join('|')
  if(!unique.has(k))unique.set(k,r)
 }
 const items=[...unique.values()].slice(0,240)
 return {read:rows.length,qualified:candidates.length,matched:unique.size,limited:true,items,awards:0,one:0,singleCompliant:0}
}
