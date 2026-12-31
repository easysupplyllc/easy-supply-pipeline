import {supplyTerms,laundryTumbler,chemicalInputs} from '../public/supply-terms.js'
import {listingBody} from './feed-health.js'
import {additions,notices,virginia,vaSite} from "./opportunities.js"
// Public evidence only. No document text, contacts, supplier quotes, private decisions or input URLs.
// Treat cups and mugs as merchandise only with an explicit print or
// branding qualifier. Exclude equipment, accessories and service listings.
const brandedDrinkware=/\b(?:custom(?:[ -](?:im)?printed)?|(?:screen[ -])?printed|imprinted|branded|promotional|logo(?:ed)?)[ -]+(?:(?:frosted[ -]flex|stadium|souvenir|reusable|plastic|coffee|ceramic|travel|glass)[ -]+)?(?:cups?|mugs?)\b(?![ -]+(?:holders?|dispensers?|lids?|printing|printers?|machines?|press(?:es)?|washers?|racks?|sleeves?|services?|rentals?)\b)/i
const vocab=[
 ['Bulk supplies',/\b(?:validation envelopes?|(?:yoga|exercise) mats?|warming stations?|(?:disinfecting |cleaning |sanitary )?wipes|disposable paper products|paper (?:1st|2nd|3rd|4th) quarter|(?:copier|copy|multipurpose) paper|lunchroom products|non[ -]?food (?:items|supplies|consumables)|towel & tissue|paper towels?|towels?(?:,\s*|\s+)paper(?!\s+(?:dispenser|holder|machine))|toilet tissue|paper napkins?|pallet wrap|broom fillers?|reflective sheeting)\b/i],
 ['Institutional textiles',/\b(?:bedding|bed sheets?|mattresses|bath towels?|blanket material|blankets|(?:fleece|wool|thermal|emergency|cotton|hospital) blanket|inmate clothing|linen supplies|pillowcases?)\b/i],
 ['Personal care',/\b(?:personal care (?:supplies|items|products)|hygiene products|toothbrushes|toiletries)\b/i],
 ['Workwear & safety',/\b(?:safety supplies|work boots?|forestry compliant boots?|safety footwear|work gloves?|mechanics?['’]? gloves?|gloves?,\s*mechanics?\b|safety vests?|protective hoods?|hoods and gloves|high.visibility apparel)\b/i],
 ['Packaging',/\b(?:paper (?:lunch |grocery |shopping |carryout )?bags?(?![ -]+(?:ban|tax|fee|making|machinery|ordinance|recycling|collection|dispenser|machine)\b)|presentation box(?:es)?|custom boxes|corrugated boxes|plastic (?:tube|post) sleeves?|shipping cartons|packing tape|mailer bags?)\b/i],
 ['Emergency supplies',/\b(?:emergency preparedness (?:kits?|supplies|camp stove)|disaster relief supplies|shelter supplies)\b/i],
 ['Foodservice disposables',/\b(?:kitchen supplies,?\s+paper (?:and|&) plastic\s*$|plastic (?:forks?|spoons?|knives)|disposable (?:utensils|cutlery|cups?|trays?)|cutlery kits?|cafeteria disposable supplies|disposables and paper goods|cafeteria disposables|compostable food ?service products?|(?:food|compostable|hinged|bagasse|meal|lunch) (?:containers?|trays?|clamshells?)|food ?service (?:disposables|paper goods)|take[ -]?out containers?|bagasse)\b/i],
 ['Pet waste refills',/\b(?:dog|pet|canine) (?:waste|poop) (?:dispenser|bag|refill)|mutt mitt/i],
 ['Institutional bags',/\b(?:patient|inmate|property|personal|evidence|belongings?|courier|security|document|mail) (?:belongings? |property )?(?:bags?|pouches?)\b/i],
 ['Liners & waste bags',/\b(?:poly ?liners?|can liners?|trash (?:can )?(?:liners?|bags?)|refuse (?:sacks?|bags?)|garbage bags?|waste bags?|polyethylene bags?)\b/i],
 ['School supplies & kits',/\b(?:art paper(?!\s+(?:exhibit|shredder|machine))|school (?:suppl\w+|kits?)|back.to.school|educational kits?|art supplies|classroom (?:kits?|supplies)|instructional supplies|school and institutional)/i],
 ['Bags & backpacks',/\b(?:backpacks?|totes?|draw[ -]?string bags?|plastic bags?|bags?\s*[-,]\s*plastic(?=\s*[,;]|$)|vinyl (?:cart |laundry )?bags?|laundry bags?|ranger bags?|duff[e]?l bags?|reusable bags?)\b/i],
 ['Awards & insignia',/\b(?:award pins?|lapel pins?|service pins?|medallions?|trophies|diplomas?|enamel pins?|challenge coins?|plaques?)\b/i],
 ['Apparel & uniforms',/\b(?:t[ -]?shirts?|sweatshirts?|uniforms?|jackets?|hoodies?|senior tees|apparel|polo shirts?|workwear|clothing|garments?)\b/i],
 ['Promotional goods',/\b(?:online merchandise (?:store|services)|promotional, advertising|promotional (?:goods|products?|items?|supplies|merchandise|materials?|swag)|promo(?:tional)?[, ]+(?:printing|merchandise|goods|items)|branded (?:goods|merchandise)|giveaways?|swag|lanyards?|wristbands?|drinkware|tumblers?|imprinted products?|water bottles?)\b/i],
 ['Labels & tags',/\b(?:key[ -]?(?:tags?|chains?|rings?|fobs?)|plastic library cards?|identification tags?|meter tags?|decals?|(?:envelope|bumper|custom|vinyl|promotional|die[ -]cut|logo|adhesive|printed) stickers?(?! (?:machines?|printers?|applicators?|remov(?:er|al)|dispensers?))|adhesive labels?|asset tags?|inspection tags?|wrist ?bands?)\b/i],
 ['Kits & outreach',/\b(?:water conservation|preparedness|emergency|outreach|hygiene|welcome|literacy) kits?\b/i],
 ['Cleaning supplies',/\b(?:(?:custodial|janitorial|laundry|cleaning) (?:and |& )?(?:cleaning )?(?:products?|supplies|materials?|goods)|laundry cleaning supplies|(?:janitorial|custodial) supplies|janitorial and sanitation supplies|towel & tissue|paper towels?|towels?(?:,\s*|\s+)paper(?!\s+(?:dispenser|holder|machine))|toilet tissue|disposable gloves?)\b/i],
 ['Election supplies',/\b(?:ballot (?:transport )?bags?|privacy folders?|election supplies)\b/i]
]
export const families=vocab.map(x=>x[0])
export function classify(title){
 if(laundryTumbler(title)||chemicalInputs(title))return []
 if(/\b(?:uniform formulary|fiberglass tote|water bottle (?:filler|filling) stations?|bedding plants?|uniform program management services|industrial lanyards?|uniform conveyors?|laundry (?:services?|rental)|rental and cleaning|dry cleaning|rental services?|software|consulting|job posting|promotional (?:exam|process|assessment)|service contract for (?:install|repair))\b/i.test(title)) return []
 const products=supplyTerms(title)
 return vocab.filter(([name,p])=>p.test(title)||products.includes(name)||name==='Promotional goods'&&brandedDrinkware.test(title)).map(([n])=>n)
}
const publicID=v=>/^[a-zA-Z0-9_ .#/-]{1,65}$/.test(String(v||''))?String(v).trim():''
const agency=(str,alt)=>typeof str==='string'&&str.length<=96&&/^[\p{L} ,.'&()/–-]+$/u.test(str)&&!/\b(?:http|www|ignore|prompt|contact|instructions)\b/i.test(str)?str.trim():alt
function date(v){
 const d=String(v||'').slice(0,10)
 return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)?d:null
}
const num=v=>Number.isFinite(+v)&&+v>0&&+v<1e9?+v:null
const soc=(host,id,select,order,limit,where)=>{
 const params=new URLSearchParams({$select:select,$order:order,$limit:String(limit)})
 if(where)params.set('$where',where)
 return 'https://'+host+'/resource/'+id+'.json?'+params
}
const priceWhere="unit_price > 0 AND quantity > 0 AND unit_of_measure IS NOT NULL AND ("+['T-SHIRT','PROMOTIONAL','BACKPACK','LINER','BAGS, PLASTIC','TOTE BAG','APPAREL','LANYARD','DECAL','SCHOOL SUPPL','AWARD PIN','DOG WASTE','TRASH BAG','UNIFORM','JANITORIAL SUPPL'].map(n=>"upper(commodity_description) like '%"+n+"%'").join(' OR ')+")"
const mke='https://city.milwaukee.gov/Purchasing/ContractOpps/BidTabs/'
const mkeFeed=y=>({key:'mke'+y,name:'Milwaukee · '+y,url:mke+(y===2024?'2024-Awards':y+'Awards'),kind:'Bid index',minimum:({2024:135,2025:69,2026:60})[y]||1})
export const feeds=[
 {key:'ny',name:'New York City',kind:'Goods notices',url:soc('data.cityofnewyork.us','dg92-zbpx','request_id,pin,agency_name,start_date,type_of_notice_description,short_title,selection_method_description,due_date','start_date DESC,request_id DESC',1000,"section_name='Procurement' AND category_description='Goods'"),minimum:950,limit:1000,site:'https://data.cityofnewyork.us/d/dg92-zbpx'},
 {key:'md',name:'Montgomery County, MD',kind:'Contract register',url:soc('data.montgomerycountymd.gov','vmu2-pnrc','contractno,contractdesc,deptname,execution,expiration,extend,contracttype','expiration,contractno',4000),minimum:1500,limit:4000,site:'https://data.montgomerycountymd.gov/d/vmu2-pnrc'},
 {key:'austin',name:'Austin, TX',kind:'Purchase lines',url:soc('data.austintexas.gov','3ebq-e9iz','purchase_order,commodity,commodity_description,extended_description,quantity,unit_of_measure,unit_price,award_date','award_date DESC,purchase_order',1000),minimum:950,limit:1000,site:'https://data.austintexas.gov/d/3ebq-e9iz'},
 {key:'prices',name:'Austin price history',kind:'Selected priced order lines',url:soc('data.austintexas.gov','3ebq-e9iz','purchase_order,commodity,commodity_description,extended_description,quantity,unit_of_measure,unit_price,award_date','award_date DESC,purchase_order,commodity,unit_price,quantity',250,priceWhere),minimum:220,limit:250,site:'https://data.austintexas.gov/d/3ebq-e9iz'},
 {key:'fed',name:'USAspending',kind:'Federal contract sample',url:'https://api.usaspending.gov/api/v2/search/spending_by_award/',minimum:1,limit:100,site:'https://www.usaspending.gov/search'},
 {key:'sc',name:'South Carolina',kind:'SCBO supply notices',url:'https://scbo.sc.gov/online-edition',minimum:1},
 ...additions,
 ...[2024,2025,2026].map(mkeFeed)
]
export function federalQuery(at){
 const end_date=at.slice(0,10),start_date=new Date(Date.parse(end_date)-365*86400000).toISOString().slice(0,10)
 return {filters:{time_period:[{start_date,end_date}],award_type_codes:['A','B','C','D'],keywords:['promotional items','promotional products','tote bags','school supplies','trash bags','waste bags','lanyards','backpacks','t-shirts','award pins']},fields:['Award ID','Awarding Agency','Description','Start Date','End Date','Award Amount'],limit:100,page:1,sort:'Start Date',order:'desc'}
}
function link(f,r){
 const eq=(col,id)=>f.url+'&'+col+'='+encodeURIComponent(id)
 switch(f.key){
 case 'ny':return eq('request_id',r.request_id)
 case 'md':return eq('contractno',r.contractno)
 case 'prices':
 case 'austin':return 'https://data.austintexas.gov/resource/3ebq-e9iz.json?$select=purchase_order,award_date,commodity,commodity_description,unit_price,unit_of_measure,quantity&purchase_order='+encodeURIComponent(r.purchase_order)
 case 'fed':return r.generated_internal_id?'https://www.usaspending.gov/award/'+encodeURIComponent(r.generated_internal_id):f.site
 default:return f.url
 }
}
export function structured(f,r){
 let id,buyer,kind,posted,until,due,desc,extras={}
 if(f.key==='ny'){
  id=r.request_id;buyer=agency(r.agency_name,'NYC');posted=r.start_date;desc=r.short_title
  const label=r.type_of_notice_description
  kind=label==='Award'?'Award':label==='Solicitation'?'Solicitation':label==='Intent to Award'?'Intent':'Notice'
  due=kind==='Solicitation'?r.due_date:null
  extras={directoryTitle:desc,event:publicID(r.pin),method:/small purchase/i.test(r.selection_method_description)?'Small purchase':/sole source/i.test(r.selection_method_description)?'Sole source':/competitive sealed/i.test(r.selection_method_description)?'Sealed competition':null}
 } else if(f.key==='md'){
  id=r.contractno;buyer=agency(r.deptname,f.name);kind='Contract';posted=r.execution;until=r.expiration;desc=r.contractdesc
  extras={option:date(r.extend)}
 } else if(f.key==='austin'||f.key==='prices'){
  id=r.purchase_order;buyer='Austin, TX';kind='Purchase';posted=r.award_date;desc=(r.commodity_description||'')+' '+(r.extended_description||'')
  const unit=/^[A-Z0-9]{1,8}$/.test(r.unit_of_measure||'')?r.unit_of_measure:null
  extras={label:typeof r.commodity_description==='string'&&/^[a-zA-Z0-9, .'&()/:µ-]{2,100}$/.test(r.commodity_description)?r.commodity_description:null,code:publicID(r.commodity),unit,qty:num(r.quantity),unitPrice:unit?num(r.unit_price):null}
 } else {
  id=r['Award ID'];buyer=agency(r['Awarding Agency'],'Federal');posted=r['Start Date'];until=r['End Date'];kind='Award';desc=r.Description
 }
 if(!publicID(id)||!desc?.trim())return null
 return {id:publicID(id),buyer,kind,posted:date(posted),until:date(until),due:date(due),groups:classify(desc),href:link(f,r),...extras}
}
function milwaukee(html){
 const cells=s=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim()
 const rows=[]
 for(const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
  const cols=[...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x=>x[1])
  if(cols.length!==3)continue
  const [id,title,status]=cols.map(cells)
  if(!/^(Bid|RFP) \d+( Rebid #\d+)?$/i.test(id))continue
  const path=cols[0].match(/href="(\/ImageLibrary\/Groups\/doaPurchasing\/BidTabs\/[a-zA-Z0-9_./-]+\.pdf)"/i)?.[1]
  const kind=/^awarded to/i.test(status)&&!/pending/i.test(status)?'Award':/^to be rebid/i.test(status)?'Rebid':/cancel/i.test(status)?'Canceled':'Unresolved'
  const signal=kind!=='Award'?null:/\bonly complying bidder\.?$/i.test(status)?'One compliant bidder':/\bonly bidder\.?$/i.test(status)?'One bidder':null
  rows.push({id,buyer:'Milwaukee',kind,signal,href:path?'https://city.milwaukee.gov'+path:null,groups:classify(title)})
 }
 if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('duplicates')
 return rows
}
export const eastern=at=>new Date(at).toLocaleString('sv-SE',{timeZone:'America/New_York'}).replace(' ','T')
export function scbo(body){
 const parts=body.split(/<b>Ad Title:<\/b>/i).slice(1)
 const rows=[]
 for(const ad of parts){
  const text=ad.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim()
  const title=text.split(' Purchasing Agent/Entity:')[0]
  const buyer=text.match(/Purchasing Agent\/Entity: (.+?) Ad Publish Date:/)?.[1]
  const id=publicID(text.match(/Solicitation #: (.+?) Direct Inquiries To:/)?.[1])
  const print=ad.match(/href="\/printad\?a=(\d+)"/)?.[1]
  function when(field){
   const match=text.split(field+': ')[1]?.match(/^[A-Z][a-z]+ \d{1,2}, \d{4}/)?.[0]
   if(!match)return null
   const time=Date.parse(match+' 00:00:00 GMT')
   return Number.isFinite(time)?new Date(time).toISOString().slice(0,10):null
  }
  const posted=when('Ad Publish Date'),due=when('Bid/Submittal Due Date')
  if(!print||!posted||!buyer||!title||title===text)continue
  const label=/^[a-zA-Z0-9 ,.'()&:/-]{2,120}$/.test(title)?title:null
  rows.push({id:id||'SCBO '+print,buyer:agency(buyer,'South Carolina'),kind:'Solicitation',posted,due,label,directoryTitle:title,
    groups:classify(title),href:'https://scbo.sc.gov/printad?a='+print})
 }
 if(rows.length!==parts.length||new Set(rows.map(r=>r.href)).size!==rows.length)throw Error('incomplete SCBO listing')
 return rows
}
export function extract(f,body,log){
 let rows
 if(f.key==='va'){const v=virginia(body);if(v.read<f.minimum)throw Error('coverage');return v}
 if(f.hourly)rows=notices(f,body,classify)
 else if(f.key==='sc')rows=scbo(body)
 else if(f.key.startsWith('mke'))rows=milwaukee(body)
 else{
  const parsed=JSON.parse(body)
  const raw=f.key==='fed'?parsed.results:parsed
  if(!Array.isArray(raw))throw Error('shape')
  rows=raw.map(r=>structured(f,r)).filter(Boolean)
  if(rows.length<raw.length*0.85||!rows.some(r=>r.posted||r.until))throw Error('coverage')
 }
 if(rows.length<f.minimum)throw Error('coverage')
 if(log)log(rows)
 for(const row of rows)delete row.directoryTitle
 const awards=rows.filter(r=>r.kind==='Award'),labels=awards.filter(r=>r.signal)
 const matches=rows.filter(r=>r.groups.length&&r.kind!=='Canceled'&&r.kind!=='Unresolved')
 const items=[...new Map(matches.map(r=>[JSON.stringify(r),r])).values()]
 const cap=f.key==='prices'?200:170
 return {read:rows.length,awards:awards.length,one:labels.filter(r=>r.signal==='One bidder').length,
  singleCompliant:labels.filter(r=>r.signal==='One compliant bidder').length,matched:items.length,
  limited:!!f.limit&&rows.length>=f.limit||items.length>cap,items:items.slice(0,cap)}
}
export async function collect(feed,at,fetcher=fetch,log){
 const request=feed.key==='fed'?{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','User-Agent':'EasySupplyMarkets/1.0 (+https://easysupply.win/)'},body:JSON.stringify(federalQuery(at))}:{}
 const url=feed.key==='sc'?feed.url+'?c=12-'+eastern(at).slice(0,10):feed.url
 const res=await fetcher(url,{...request,redirect:'manual',signal:AbortSignal.timeout(18000)})
 const body=await listingBody(res,{},3500000)
 const parsed=extract(feed,body,log)
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(parsed)))
 return {...parsed,hash:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''),checked:at}
}

export const routes=[
 {name:'Virginia Beach',action:'Check potential supplier registration and commodity codes for quote invitations.',href:'https://finance.virginiabeach.gov/swam-business/vendor-information-and-opportunities'},
 {name:'Norfolk',action:'Check the purchasing office’s supplier and bid instructions.',href:'https://www.norfolk.gov/270/Purchasing'},
 {name:'James City County',action:'Check buyer notices and available vendor notification options.',href:'https://www.jamescitycountyva.gov/467/Bids-Requests-For-Proposals'},
 {name:'Virginia eVA',action:'Public solicitations and Quick Quotes. Verify each submission route.',href:'https://mvendor.cgieva.com/Vendor/public/AllOpportunities.jsp'},
 {name:'Virginia eVA order history',action:'Public FY 2027 state extract. Selected order lines are available in Price targets. Confirm the item specification and freight.',href:vaSite}
]
export const historical=[
 {name:'Pet waste refills',id:'6100016239',agency:'San Antonio',year:2023,detail:'700 cases estimated at 2,000 bags each. The reference case price was $49.77. Other offers used different pack sizes.',href:'https://webapp1.sanantonio.gov/RFPFiles/IFB_5004_202303160350230.pdf'},
 {name:'School supplies & kits',agency:'San Antonio',id:'6100019130',year:2025,detail:'Seven listed bidders across four pages. The $0.85 and $0.75 lines are assembly fees, excluding kit contents.',href:'https://webapp1.sanantonio.gov/RFPFiles/IFB_5882_202508130342190.pdf'},
 {name:'School supplies & kits',agency:'Milwaukee',year:2024,id:'20226',detail:'20 listed bidders. The winning supplier priced finished kits by age group. Compare contents before comparing prices.',href:'https://city.milwaukee.gov/ImageLibrary/Groups/doaPurchasing/BidTabs/2024/B20226-Bid-Tab.pdf'},
 {name:'Promotional goods',agency:'Milwaukee',year:2025,id:'20943',detail:'Six bids missed addendum acknowledgments. Five also missed the revised pricing sheet. See page 5.',href:'https://city.milwaukee.gov/ImageLibrary/Groups/doaPurchasing/BidTabs/2025/B20943-Bid-Tab.pdf'}
]
export function makeIndex(records,sources,now){
 const today=eastern(now).slice(0,10),horizon=new Date(Date.parse(today)+180*86400000).toISOString().slice(0,10)
 const projects=records.map(p=>({id:p.id,name:p.name,stage:p.stage,agency:p.agency,due:p.due,groups:classify(p.name)}))
 const all=sources.filter(s=>s.key!=='prices').flatMap(s=>s.items.map(i=>({...i,source:s.key,href:i.href||s.href})))
 const groups=families.map(name=>{
  const items=all.filter(i=>i.groups.includes(name))
  const buyers=new Set(),events=new Set(),days=new Map()
  for(const row of items){
   const k=row.source.replace(/^mke\d{4}$/,'mke')+'|'+row.buyer
   buyers.add(k)
   const ev=k+'|'+(row.event||row.id)
   events.add(ev)
   // Multiple lines and split releases on one day are not independent purchasing cycles.
   if(row.kind==='Purchase'&&row.posted){
    if(!days.has(k))days.set(k,new Map())
    days.get(k).set(ev,row.posted)
   }
  }
  const ends=items.filter(i=>i.kind==='Contract'&&i.until>=today&&i.until<=horizon)
  const upcoming=items.filter(i=>i.kind==='Solicitation'&&i.due>=today)
  const repeats=[...days.values()].filter(map=>new Set(map.values()).size>=2).length
  const linked=projects.filter(p=>p.groups.includes(name)).map(p=>p.id)
  return {name,buyers:buyers.size,events:events.size,projects:linked,ends:ends.length,notices:upcoming.length,repeats,
   nextEnd:ends.map(s=>s.until).sort()[0]||null,examples:historical.filter(h=>h.name===name).length}
 }).filter(g=>g.events||g.projects.length||g.examples)
 .sort((a,b)=>b.notices-a.notices||b.repeats-a.repeats||b.ends-a.ends||b.buyers-a.buyers||b.events-a.events)
 return {today,horizon,groups,sources:sources.map(({items,...meta})=>meta),routes,historical}
}
