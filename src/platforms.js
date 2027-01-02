import {stateFeeds} from './state-sources.js'
import {metroSample} from './city-record.js'
import {closeStamp,transitProjects,transitUrl} from './bonfire.js'
import {checkCountyProjects} from './sussex.js'
import {countyGrid} from './county-ion.js'
// Read public listing metadata only. Keep issuer records distinct from index search results.
const abbr='AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' ')
// Identical issuer titles and deadlines appearing under state and local reference numbers.
const crosswalk=new Map([
 ['MD|BPM060150|2027-01-11','7133.13'],
 ['MD|BPM060161|2027-01-28','IFB B-27-021R'],
 ['NC|Event: 12609-1|2026-12-22','12609-0'],
 ['CA|233364|2027-01-13','0571-2026-12-RFSQ-233364'],
 ['IL|GC-83265196600816276|2027-01-05','2027 title'],
 ['NY|2141650|2026-12-29','C80-2026'],
 ['NY|2141652|2027-01-05','C81-2026']
])
const states=new Map('Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|District of Columbia'.split('|').map((s,i)=>[s,abbr[i]]))
const iso=s=>s&&Number.isFinite(Date.parse(s))?new Date(s).toISOString().slice(0,10):null
const text=s=>s.replace(/<[^>]*>/g,'').replace(/&amp;/gi,'&').replace(/&nbsp;/gi,' ').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
const invalid=()=>{throw Error('layout')}
// A shared public URL is not an event identity. Validate the entire
// statewide page before classification: otherwise the last non-fit copy
// can own the directory while a different fit copy goes to screening.
const statewide=new Map(Object.entries(stateFeeds).flatMap(([state,keys])=>
 keys.filter(key=>key.startsWith('jg')).map(key=>[key,state])))
function stateEvents(b,html,add,day){
 const org=b.key.slice(2),url='https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg='+org
 const body=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
 const titles=[...body.matchAll(/<title\b[^>]*>([^<>]*)<\/title>/gi)]
 if(b.url!==url||b.site&&b.site!==url||b.state!==statewide.get(b.key)||b.limited!==true||
    titles.length!==1||titles[0][1].replace(/\s+/g,'')!==org+'PublicBidOpportunities'||
    /<template\b/i.test(body))invalid()
 const events=new Map()
 let rows=0
 for(const [row] of body.matchAll(/<tr\b[^>]*>[^]*?<\/tr>/gi)){
  if(!/>Open<\/span>/.test(row))continue
  if(++rows>100)invalid()
  const links=[...row.matchAll(/btn-link-header"[^>]*>([^]*?)<\/a>/g)]
  if(links.length!==1)invalid()
  const raw=links[0][1],label=text(raw.replace(/<[^>]*>/g,' '))
  function field(key,optional=false){
   const parts=row.split(new RegExp('\\bid="SourcingPublicSite_LABEL_'+key+'(?:_\\d+)?"'))
   if(optional&&parts.length===1)return ''
   if(parts.length!==2)invalid()
   const value=text(parts[1].split(/\bid="SourcingPublicSite_LABEL_/)[0].match(/class="phx data-row-content">([^]*?)<\/div>/)?.[1]||'')
   if(!value)invalid()
   return value
  }
  const id=field('NUMBER'),open=field('OPEN',true),close=field('CLOSE')
  const posted=day(open),due=day(close)
  const stamp=/^\d{1,2}\/\d{1,2}\/20\d\d, ((?:0?[1-9]|1[012]):[0-5]\d [AP]M)(?: [A-Z]{2,5})?$/.exec(close)
  if(!label||id.length>145||/[<>@]|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}/i.test(id)||
     !stamp||!due||open&&(!posted||posted>due))invalid()
  const key=id.toUpperCase()
  // Compare visible fields, never per-session action links.
  const signature=JSON.stringify([id,label,open,close])
  if(events.has(key)&&events.get(key).signature!==signature)invalid()
  events.set(key,{signature,args:[id,raw,due,url,b.name,posted,close,stamp[1],b.state]})
 }
 if(!rows||rows!==(body.match(/>Open<\/span>/g)||[]).length||
    rows!==(body.match(/id="SourcingPublicSite_LABEL_CLOSE(?:_\d+)?"/g)||[]).length)invalid()
 for(const {args} of events.values())add(...args)
 return {uniqueEvents:events.size,repeatedEvents:rows-events.size}
}
export function platform(b,body,add,day){
 const cells=row=>Array.from(row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi),m=>text(m[1]))
 if(b.format==='jcps'){
  const records=JSON.parse(body)
  if(!Array.isArray(records))invalid()
  const amendments=new Map()
  for(const r of records){
   const code=r.BidName?.match(/JCPS-\d+/i)?.[0]
   if(!r.Unavailable&&code&&/^ADDENDUM/i.test(r.BidName))amendments.set(code,(amendments.get(code)||'')+'-'+r.BidID+'-'+r.UpdDt)
  }
  for(const r of records){
   if(r.Unavailable||/^ADDENDUM/i.test(r.BidName)&&records.some(o=>!o.Unavailable&&o.BidName?.startsWith(r.BidName.match(/JCPS-\d+/i)?.[0]||'!')))continue
   if(!r.BidName||!iso(r.Expiration)||!r.BidID)invalid()
   const id=r.BidName.match(/^JCPS-\d+/i)?.[0]||'JCPS-'+r.BidID
   add(id,r.BidName,r.Expiration.slice(0,10),b.url+'#'+id,b.name,iso(r.CrtDt),r.UpdDt+(amendments.get(id)||''),r.Expiration.slice(11,16),b.state)
  }
 }else if(b.format==='gw'){
  let n=0
  for(const row of body.split(/<li class="list-group-item list-group-item-flex">/i).slice(1)){
   const m=row.split('</li>')[0].match(/<a href="(\/static\/upload\/bid\/[^"]+)"[^>]*>([^< ]+)[\s\S]*?<\/strong><\/p>\s*<p>([\s\S]*?)<\/p>[\s\S]*?Opening Date\s*:\s*([\d-]+) (\d\d:\d\d)/i)
   if(!m||!iso(m[4]))continue
   add(m[2],m[3],m[4],m[1],b.name,null,m[1],m[5],b.state)
   n++
  }
  if(!n)invalid()
 }else if(['ion','mcps','cherokee','citi'].includes(b.format)){
  let n=0
  const ids=b.format==='ion'?Array.from(body.matchAll(/"BidID":"(\d+)"/g),m=>m[1]):[]
  const grid=countyGrid(b,body),pending=[]
  if(grid&&grid.count!==ids.length)invalid()
  for(const [row] of body.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
   const c=cells(row)
   if(b.format==='ion'){
    if(!row.includes('width="25%"'))continue
    grid?.row(row,n,c,day)
    const [id,label,,,posted,close]=c.slice(-6)
    if(!id||!label||!day(close)||!ids[n])invalid()
    // Lee publishes single/sole source notices alongside competitive
    // bids. Preserve the distinction in the directory and receipt.
    const notice=b.key==='iwleegov'&&id.startsWith('SS')?c[3]+' · ':''
    // B references can change procurement method without a new
    // addendum, URL or deadline. Bind the validated method to review.
    const method=b.key==='iwdouglasne'||b.key==='iwtarranttx'||(b.key==='iwleegov'&&id.startsWith('B'))
    pending.push([id.replace(/ Addendum \d+$/i,''),notice+label,day(close),'/PublicDetail.aspx?bidID='+ids[n]+'&SourceType=1',
     b.name,day(posted),(method?c[3]+' · ':notice)+id+' '+close,close.split(' ').slice(1).join(' '),b.state])
   }else if(b.format==='mcps'){
    const link=row.match(/href="(\/Home\/Bid_Record\/\d+)"/i)?.[1]
    if(!link||!day(c[3]))continue
    add(c[1],c[2],day(c[3]),link,b.name,null,c[3],c[3].split(', ')[1],b.state)
   }else if(b.format==='cherokee'){
    const link=row.match(/href="(\/WebsiteAdmin\/Procurement\/Details\/\d+)"/i)?.[1]
    if(!link||c[6]!=='Active'||!day(c[5]))continue
    add(c[1],c[2],day(c[5]),link,b.name,day(c[4]),c[5],null,b.state)
   }else{
    const id=c[0]?.match(/\bB\d{2}-\d{4}[A-Z]?\b/i)?.[0]
    const due=iso(c[1]?.split(' at ')[0])
    if(!id||!due)continue
    add(id,c[0],due,b.url+'#'+id,b.name,null,c[1],c[1].split(' at ')[1],b.state)
   }
   n++
  }
  if(b.format==='ion'&&n!==ids.length)invalid()
  grid?.complete?.()
  for(const row of pending){
   // Bind a screen to every related response component, including
   // pricing sections that did not match a trade filter independently.
   const revision=grid?.revision?.(row[0])
   if(revision)row[6]+=' · '+revision
   add(...row)
  }
  if(!n&&!(b.format==='ion'&&body.includes('No records to display.')))invalid()
 }else if(b.format==='jaggaer'){
  if(statewide.has(b.key))return stateEvents(b,body,add,day)
  if(!body.includes('Public Bid Opportunities'))invalid()
  const org=b.campusOrg,ids=new Set()
  if(org&&(!body.includes('<title>'+org+' Public Bid Opportunities</title>')||
    b.url!=='https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg='+org||
    !body.includes('id="PhoenixNavLink_PHX_NAV_SourcingOpenForBid"')))invalid()
  let n=0
  for(const [row] of body.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
   if(!row.includes('SourcingPublicSite_LABEL_CLOSE')||!/>Open<\/span>/.test(row))continue
   const title=row.match(/btn-link-header"[^>]*>([\s\S]*?)<\/a>/)?.[1]
   const field=k=>text(row.split('SourcingPublicSite_LABEL_'+k)[1]?.match(/class="phx data-row-content">([\s\S]*?)<\/div>/)?.[1]||'')
   const id=field('NUMBER'),close=field('CLOSE')
   if(!title||!id||!day(close)||org&&ids.has(id))invalid()
   ids.add(id)
   // Session-bound links belong to the portal. Store only the stable public listing.
   add(id,title,day(close),b.url,b.name,day(field('OPEN')),close,close.match(/\d+:\d\d [AP]M/i)?.[0],b.state)
   n++
  }
  if(org&&(n!==(body.match(/id="SourcingPublicSite_LABEL_CLOSE(?:_\d+)?"/g)||[]).length||
     n!==(body.match(/>Open<\/span>/g)||[]).length||!n&&!body.includes('class="noDataMessage"')))invalid()
  if(!n&&!/no (?:open )?(?:events|opportunities|results)/i.test(body))invalid()
 }else if(b.format==='bonfire'){
  const data=JSON.parse(body),projects=data?.payload?.projects
  if(b.key==='bftransitchicago'){
   if(b.url!==transitUrl||b.zone!=='America/Chicago')invalid()
   transitProjects(data)
  }
  const county=b.key==='bfhoodtx'||b.key==='bfcharlestonsc'||b.key==='bfclarendonsc'||b.key==='bfsussex'||b.key==='bfharfordmd'
  if(county)checkCountyProjects(b,data)
  if(!data.success||!projects||typeof projects!=='object')invalid()
  // A Bonfire reference can cover several independent Utah projects.
  // Count and validate the tenant's route IDs before filtering. Do not
  // let an empty envelope mark every prior opportunity missing.
  const utah=b.key==='bfutah'
  if(utah&&(b.state!=='UT'||b.name!=='Utah · Bonfire'||b.zone!=='America/Denver'||
     b.site!=='https://utah.bonfirehub.com/portal'||b.url!=='https://utah.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData'||
     data.success!==1||Object.keys(projects).length>1000))invalid()
  const ids=new Set(),accepted=b.key==='bflouisvilleky'?new Set():null
  for(const [key,p] of Object.entries(projects)){
   if(utah&&(!Array.isArray(projects)&&key!==String(p?.ProjectID)||
      typeof p?.ProjectName!=='string'||!p.ProjectName.trim()||
      p.ReferenceID!=null&&typeof p.ReferenceID!=='string'||
      !['string','number'].includes(typeof p.ProjectVisibilityID)||!/^\d+$/.test(p.ProjectVisibilityID)))invalid()
   // Conflicting visibility or dates for one public route must not
   // erase a prior listing, even if a duplicate would be filtered.
   if(!p||!['number','string'].includes(typeof p.ProjectID)||
    !/^[1-9]\d*$/.test(p.ProjectID)||!Number.isSafeInteger(+p.ProjectID)||ids.has(String(p.ProjectID)))invalid()
   ids.add(String(p.ProjectID))
   if(!p.ProjectName||!/^\d{4}-\d\d-\d\d /.test(p.DateClose))invalid()
   if(String(p.ProjectVisibilityID)!=='1'||/^(?:planned procurement|request for information|notice of intent|sole source|RFI\b)/i.test(p.ProjectName)||/^(?:RFI|SS)\b/i.test(p.ReferenceID))continue
   accepted?.add(p.ProjectID)
   if(county){
    add(p.ReferenceID.trim()||'BF-'+p.ProjectID,p.ProjectName,null,'/opportunities/'+p.ProjectID,b.name,null,p.DateClose,null,b.state)
    continue
   }
   const due=closeStamp(p.DateClose)
   const local=due.toLocaleString('sv-SE',{timeZone:b.zone})
   const close=due.toLocaleTimeString('en-US',{timeZone:b.zone,hour:'numeric',minute:'2-digit'}).replace(/\s+/g,' ')
   add(p.ReferenceID||'BF-'+p.ProjectID,p.ProjectName,local.slice(0,10),'/opportunities/'+p.ProjectID,b.name,null,p.DateClose,close,b.state)
  }
  if(utah)return {uniqueEvents:ids.size,repeatedEvents:0}
  if(accepted)return metroSample(b,data,accepted)
 }else if(b.format==='gc'){
  const sections=body.split('class="bid-item clearfix"').slice(1)
  if(!sections.length&&!body.includes('<h3>No search result.</h3>'))invalid()
  for(const part of sections){
   const a=part.match(/href="(\/government-contracts\/opportunity-details\/(\d+)\.htm)[^"]*">([\s\S]*?)<\/a>/i)
   if(!a)invalid()
   const title=text(a[3]),place=text(part.match(/<strong>([^<]*)<\/strong>/)?.[1]||'')
   const posted=day(part.match(/Posted:<\/span>\s*([^<]+)/)?.[1]),due=day(part.match(/Due:<\/span>\s*([^<]+)/)?.[1])
   if(!states.has(place)||!posted||!due||due<posted||Date.parse(due)-Date.parse(posted)>548*86400000)continue
   if(/\b(?:intent to award|sole source|source[s]? sought|change order|rental|laundering|T handles with lanyard|conveyors?|promotional (?:process|matching grant)|award notice)\b/i.test(title))continue
   const ref=title.match(/\(([^()]{4,58})\)\s*$/)?.[1]?.replace(/\s+addendum\s+\d+$/i,'').replace(/^(RFB-\d+-\d{10})-\d+$/,'$1')
   const id=ref&&/\d/.test(ref)?ref.replace(/^RFP #(?=\d{5}$)/,''):'GC-'+a[2]
   const native=(place==='Kentucky'&&title.match(/^(?:ADDENDUM #\d+:\s*)?(JCPS-\d+)\b/i)?.[1])||
    (place==='Georgia'&&title.match(/\b(PA\d{3}-\d\d)\b/i)?.[1])
   const canonical=native||crosswalk.get([states.get(place),id,due].join('|'))||id
   add(canonical,title,due,a[1],place+' · verify issuer',posted,a[2],null,states.get(place))
  }
 }else if(b.format==='syndication'){
  const data=JSON.parse(body)
  if(!Array.isArray(data.items)||!data.items.length)invalid()
  for(const x of data.items){
   if(!x.tags?.includes('open_bid')||!/^https:\/\/bidauthor\.com\/bid\/[a-zA-Z0-9_-]+$/.test(x.url)||!x.title)continue
   const state=x.tags.find(tag=>abbr.includes(tag))||'US'
   const due=iso(x.summary?.match(/Due ([A-Z][a-z]{2} \d{1,2}, \d{4})/)?.[1])
   add('BA-'+x.url.split('-').pop().slice(-20),x.title,due,x.url,x.summary?.split(' · ')[0]?.slice(0,95)||b.name,iso(x.date_published),null,null,state)
  }
 }else invalid()
}
