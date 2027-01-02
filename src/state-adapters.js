import {stateFeeds} from './state-sources.js'
import {websProblem,websIssue} from '../public/webs.js'
import {indianaBoard} from '../public/indiana.js'

function check(ok){if(!ok)throw Error('layout')}
// A complete copy in a comment or page script must not establish
// discovery. Check visibility on the actual data cells after isolation.
function listingMarkup(html){
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
 check(!/<!--|<(?:template|script|style)\b/i.test(page))
 return page
}
function visibleGrid(text){
 // Decorative icons have no listing text. An aria-hidden icon alone
 // does not make its visible parent cell unavailable.
 text=text.replace(/<(i|span)\b[^>]*>\s*<\/\1>/gi,'')
 check(!/<(?:del|strike|s)\b|<[^>]+(?:\shidden(?:[\s=>])|\saria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden|line-through)/i.test(text))
}
// Training events on the same page also have times. Scope to the IDOA
// response grid. Do not retain descriptions, contact fields or file URLs.
function indiana({b,html,clean,day,add,publishable,summaries}){
 check(b.key==='in'&&b.state==='IN'&&b.url===indianaBoard)
 const split=listingMarkup(html).split(/(<table\b[^>]*\sid="events-table"[^>]*>)/i)
 check(split.length===3&&/<\/table>/i.test(split[2]))
 const grid=split[2].split(/<\/table>/i)[0].trim()
 visibleGrid(split[1]+grid)
 const header=/^<thead>\s*<tr>([\s\S]+?)<\/tr>\s*<\/thead>/i.exec(grid)
 const columns=['Event Name','Agency','Event ID','Event Description','Response Due By','Contact']
 check(header)
 const heads=header[1].match(/<th\b[^>]*>[^]*?<\/th>/gi)||[]
 check(heads.length===columns.length&&heads.every((v,i)=>clean(v)===columns[i])&&
  header[1].replace(/<th\b[^>]*>[^]*?<\/th>/gi,'').trim()===''&&(header[1].match(/<th\b/gi)||[]).length===heads.length)
 const body=grid.slice(header[0].length).trim()
 const seen=new Map()
 const rows=body.split(/<tr>/i)
 check(rows.shift()===''&&rows.length>0&&rows.length<=500)
 for(const row of rows){
  const cells=row.trim().split(/<td\b[^>]*>/i)
  check(cells.shift()===''&&cells.length===6&&cells[5].endsWith('</tr>'))
  cells[5]=cells[5].slice(0,-5)
  check(cells.every(c=>/^[\s\S]*<\/td>\s*$/i.test(c)&&!/<\/?(?:tr|table)\b/i.test(c)&&c.split(/<\/td>/i).length===2))
  const [title,buyer,id,description,stamp]=cells.map(clean)
  const label=title.replace(/ Bid Documents$/,'')
  check(/^\d{15}$/.test(id)&&publishable(label)&&publishable(buyer))
  // The title can also link to a general bidder profile. Bind only the
  // event's document marker and reject hidden or relabelled packet links.
  const documents=title!==label
  check((cells[0].match(/\/idoa\/proc\/solicitations\/files\//gi)||[]).length===Number(documents))
  if(documents){
   const files=[...cells[0].matchAll(/<a\s+href="([^"]+)">Bid Documents<\/a>/gi)]
   check(files.length===1&&files[0][1]==='/idoa/proc/solicitations/files/'+id+'.zip')
  }
  const m=/^(\d\d?\/\d\d?\/20\d\d) 0?((?:[1-9]|1[0-2]):[0-5]\d:[0-5]\d) ?([AP]M) (EST|EDT)$/.exec(stamp)
  check(m&&day(m[1]))
  // A repeated event is safe only when its visible fields and
  // document association agree. Never let the last copy win.
  const summary=JSON.stringify([buyer,documents,description])
  const evidence=JSON.stringify([title,stamp,summary])
  if(seen.has(id)){check(seen.get(id)===evidence);continue}
  seen.set(id,evidence)
  summaries?.set(id,summary)
  add(id,label,day(m[1]),null,buyer,null,'',m.slice(2).join(' '))
 }
 return {uniqueEvents:seen.size,repeatedEvents:rows.length-seen.size}
}

// The Asana report can list anticipated dates long before IPRO opens.
// Keep them separate from dated listings and never infer a receipt day.
function projectDates(description,day){
 check(typeof description==='string')
 const dates=new Map()
 for(const line of description.split(/[\r\n]+/)){
  const m=/^\/?(?:Anticipated\s+)?(Post|Close) Date:\s*(.*)$/i.exec(line.trim())
  if(!m)continue
  const field=m[1].toLowerCase()
  check(!dates.has(field)&&(!m[2]||/^\d\d?\/\d\d?\/20\d\d$/.test(m[2])&&day(m[2])))
  dates.set(field,day(m[2]))
 }
 const post=dates.get('post'),close=dates.get('close')
 check(!post||!close||post<=close)
 return {post,close}
}
function idDop({html,at,day,clean,add}){
  const report=JSON.parse(html),age=Date.parse(at)-Date.parse(report.generated_at)
  if(!Array.isArray(report.data)||report.count!==report.data.length||!Number.isFinite(age)||age< -3600000||age>48*3600000)throw Error('layout')
  const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Boise'})
  const seen=new Set()
  for(const row of report.data){
   if(typeof row.name!=='string'||typeof row.status!=='string'||typeof row.project_completed_date!=='string')throw Error('layout')
   const m=/^((?:ITB|RFQ|RFP) \d+) - (.+)$/.exec(clean(row.name))
   if(!m||row.project_completed_date||!['On track','At risk','Off track'].includes(row.status))continue
   const {post,close}=projectDates(row.project_description,day)
   if(close&&close<today)continue
   if(seen.has(m[1]))throw Error('layout')
   seen.add(m[1])
   // Asana project_due_date is NOT the bid deadline.
   add(m[1],'IPRO check · '+m[2],null,'/open-and-future-solicitations/',row.agency,null,
    (post?'Estimated post '+post+' · ':'')+(close?'Tentative close '+close:'Planning only'))
  }
}
function moPlan({html,b,clean,add,publishable}){
  const grid=html.match(/<table class="views-table views-view-table cols-6">([\s\S]*?)<\/table>/)
  if(!grid||!html.includes('State of Missouri - Upcoming Bid Opportunities')||!grid[1].includes('Projected Issuance')||
    !html.includes('href="?page='+b.page+'" title="Current page"'))throw Error('layout')
  const seen=new Set()
  for(const [,row] of grid[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)){
   const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(m=>m[1])
   if(!cells.length)continue
   const m=cells[0].match(/<strong>([^<]+)<\/strong><br>([^<]+)/),month=clean(cells[1])
   if(!m||cells.length!==6||!/^(January|February|March|April|May|June|July|August|September|October|November|December)$/.test(month))throw Error('layout')
   const title=clean(m[1]),agency=clean(m[2])
   if(!publishable(title)||!publishable(agency))throw Error('layout')
   // Stable internal identifier; the table only provides prior contract numbers.
   let h=0
   for(const c of agency+'|'+title)h=(Math.imul(h,31)+c.charCodeAt(0))>>>0
   const id='MO-PLAN-'+h.toString(16)
   if(seen.has(id))throw Error('layout')
   seen.add(id)
   add(id,'Forecast · '+title,null,b.url,agency,null,'Projected issue '+month)
  }
}
// The issuer page also carries awards and other agencies' opening dates.
// Bind one public event route to each code in the response table only.
export const arPreview=url=>/^https:\/\/portal\.us\.bn\.cloud\.ariba\.com\/dashboard\/public\/appext\/comsapsbncdiscoveryui#\/RfxEvent\/preview\/[0-9]{6,16}\?anId=ANONYMOUS$/.test(url)
function arkansas({b,html,day,clean,add,publishable,summaries}){
 check(b.key==='arosp'&&b.state==='AR'&&b.url==='https://sas.arkansas.gov/procurement/bid-opportunities/')
 const tables=listingMarkup(html).match(/<table\b[^>]*>[\s\S]*?<\/table>/gi)||[]
 const selected=tables.filter(t=>clean(t.split(/<\/thead>/i)[0]).includes('Status RFP Name Description Posting Date Response Deadline Department Details'))
 check(selected.length===1)
 const table=selected[0]
 const body=table.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i)
 check(body&&table.split(/<tbody\b/i).length===2&&table.split(/<\/tbody>/i).length===2)
 visibleGrid(table.split('>',1)[0]+'>'+body[0].split('>',1)[0]+'>')
 const rows=body[1].match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)||[]
 check(rows.length>0&&rows.length<=500&&!body[1].replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi,'').trim())
 const seen=new Map(),routes=new Set()
 for(const row of rows){
  const inner=row.slice(row.indexOf('>')+1,-5)
  const cells=inner.match(/<td\b[^>]*>[\s\S]*?<\/td>/gi)||[]
  check(cells.length>=7&&cells.length===inner.match(/<td\b/gi)?.length&&
   !inner.replace(/<td\b[^>]*>[\s\S]*?<\/td>/gi,'').trim())
  visibleGrid(row.split('>',1)[0]+'>'+[1,3,4,5,6].map(i=>cells[i]).join(''))
  const [status,name,scope,posted,due,agency]=cells.slice(0,6).map(clean)
  const link=cells[6].match(/<a\b[^<>]*?\shref="([^"]+)"[^<>]*>[\s\S]*?<\/a>/i)?.[1]
  check(status==='publish'&&publishable(name)&&publishable(agency)&&arPreview(link)&&
   cells[6].match(/\bhref\s*=/gi)?.length===1&&row.match(/\/RfxEvent\/preview\//gi)?.length===1)
  for(const d of [posted,due])check(day(d)&&d.match(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g)?.length===1)
  check(day(posted)<=day(due))
  const code=name.match(/^([A-Z]{2,8}-\d\d-[0-9A-Z]+-[A-Z]+)\s+/i)
  const id=code?.[1]||'AR-'+link.split('/').pop().split('?')[0]
  const evidence=JSON.stringify([name,scope,posted,due,agency,link])
  const key=id.toUpperCase()
  if(seen.has(key)){check(seen.get(key)===evidence);continue}
  check(!routes.has(link))
  seen.set(key,evidence)
  routes.add(link)
  summaries?.set(id,evidence)
  add(id,code?name.slice(code[0].length):name,day(due),link,agency,day(posted),id+' '+day(due))
 }
}

function aloha({b,html,at,clean,day,add,publishable}){
  if(b.key!=='hiebuys'||b.state!=='HI'||b.url!=='https://alohaebuys.hawaii.gov/bso/view/search/external/advancedSearchBid.xhtml?openBids=true'||
     !Number.isFinite(Date.parse(at)))throw Error('layout')
  // The open view can outlast an opening. Reject past local days without
  // inventing a submission time, even while the mainland is a day ahead.
  const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'Pacific/Honolulu'})
  html=listingMarkup(html)
  // HIePRO is a separate system. Only accept Aloha's public first page.
  const grid=html.match(/<tbody id="bidSearchResultsForm:bidResultId_data"[^>]*>([\s\S]*?)<\/tbody>/)
  const pages=[...html.matchAll(/class="ui-paginator-current">1-(\d+) of (\d+)</g)]
  const trs=grid?[...grid[1].matchAll(/<tr data-ri="(\d+)"[^>]*>([\s\S]*?)<\/tr>/g)]:[]
  if(!grid||html.split('id="bidSearchResultsForm:bidResultId_data"').length!==2||
     (grid[1].match(/<tr\b/gi)||[]).length!==trs.length||!html.includes('Aloha eBUYS - /view/search/external/advancedSearchBid.xhtml - openBids=true')||
     !html.includes('>Bid Opening Date<')||!pages.length||!trs.length||
     pages.some(m=>+m[1]!==trs.length||+m[2]<trs.length||m[2]!==pages[0][2]))throw Error('layout')
  check(!grid[1].replace(/<tr data-ri="\d+"[^>]*>[\s\S]*?<\/tr>/g,'').trim())
  visibleGrid(grid[0].split('>',1)[0]+'>')
  const seen=new Set()
  for(const [i,[full,index,row]] of trs.entries()){
   visibleGrid(full.split('>',1)[0]+'>')
   const cells=row.match(/<td\b[^>]*>[\s\S]*?<\/td>/g)||[]
   check(cells.length===11&&(row.match(/<td\b/gi)||[]).length===11&&
    !row.replace(/<td\b[^>]*>[\s\S]*?<\/td>/g,'').trim())
   const anchors=cells.slice(0,2).filter(cell=>cell.includes('/bso/external/bidDetail.sda?'))
   check(anchors.length===1)
   visibleGrid(anchors[0]+cells[2]+cells[6]+cells[7]+cells[9])
   const v=cells.map(clean)
   const [id,copy,buyer,,,,label,opening,,status]=v
   const link='/bso/external/bidDetail.sda?docId='+id
   if(+index!==i||v.length!==11||id!==copy||!/^B-\d\d-[A-Z0-9]+-\d{8}$/.test(id)||seen.has(id)||
      (row.match(/\/bso\/external\/bidDetail\.sda\?/gi)||[]).length!==1||
      ![...anchors[0].matchAll(/<a\b[^>]*\shref="([^"]+)"[^>]*>([^]*?)<\/a>/gi)].some(([,href,text])=>
       href===link+'&amp;external=true&amp;parentUrl=close'&&clean(text)===id)||
      !publishable(buyer)||!publishable(label)||!day(opening)||!/^\d\d?\/\d\d?\/\d{4} (?:[1-9]|1[0-2]):[0-5]\d [AP]M$/.test(opening)||
      !['Sent','Canceled'].includes(status))throw Error('layout')
   seen.add(id)
   if(status==='Sent'&&day(opening)>=today)add(id,label,null,link,buyer,null,'Bid opening '+opening)
  }
 }

// VT groups listings by Bid Add Date. The navigation menu also says
// "All Open Bids" on other searches. Bind the heading, selected sort and
// first results grid before carrying a date across adjacent cards.
function vermont({b,html,clean,day,add,publishable}){
 html=listingMarkup(html)
 check(b.key==='vt'&&b.state==='VT'&&b.url==='https://www.vermontbusinessregistry.com/BidSearch.aspx?type=1')
 const field=(str,id)=>{
  const fields=[...str.matchAll(/<span\b[^>]*\sid="([^"]+)"[^>]*>([^<]*)<\/span>/gi)].filter(m=>m[1]===id)
  check(fields.length===1)
  return clean(fields[0][2])
 }
 const parts=html.split(/(<table\b[^>]*\sid="gvResults"[^>]*>)/i)
 check(parts.length===3&&field(parts[0],'lblTitle')==='Search Results - All Open Bids')
 const sort=parts[0].match(/<select\b[^>]*\sid="ddlSortBy"[^>]*>([\s\S]*?)<\/select>/i)?.[1]
 check(sort&&/<option selected="selected" value="BidAddDate">Bid Add Date<\/option>/i.test(sort)&&
  sort.match(/<option\b[^>]*\sselected\b/gi)?.length===1)
 const [grid,tail]=parts[2].split(/<\/div>/i,2)
 if(/<div\b[^>]*>\s*$/i.test(parts[0]))check(tail!==undefined)
 visibleGrid(parts[1]+grid)
 check(/<\/table>\s*$/i.test(grid))
 const cards=[...grid.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)]
 const seen=new Map()
 let posted,count=0,headings=0
 for(const [,card] of cards){
  if(!/BidPreview|lblOrganization|lblCloseDate|lblRowBreakTitle/i.test(card)){
   check(/<span>1<\/span>/i.test(card)&&card.includes('Page$2')&&count===50)
   continue
  }
  const links=[...card.matchAll(/<a href="javascript:openPrintView\('BidPreview\.aspx\?BidID=(\d+)', 'Window\1'\);">([^<]+)<\/a>/gi)]
  check(links.length===1&&card.match(/<a\b/gi)?.length===1)
  const [,id,text]=links[0],title=clean(text),buyer=field(card,'lblOrganization')
  check(!id.startsWith('0')&&(!card.includes('spnRowBreak')||card.includes('lblRowBreakTitle')))
  if(card.includes('lblRowBreakTitle')){
   headings++
   const stamp=field(card,'lblRowBreakTitle'),date=day(stamp)
   check(/^\d\d?\/\d\d?\/20\d\d$/.test(stamp)&&date&&(!posted||posted>=date)&&
    card.indexOf('lblRowBreakTitle')<links[0].index)
   posted=date
  }
  const end=field(card,'lblCloseDate'),due=day(end)
  const clock=/^\d\d?\/\d\d?\/20\d\d (1[0-2]|0?[1-9]):([0-5]\d):([0-5]\d) ([AP]M)$/.exec(end)
  check(posted&&clock&&due&&due>=posted&&publishable(title)&&publishable(buyer)&&buyer.length<=145)
  const close=clock[1]+':'+clock[2]+(clock[3]==='00'?'':':'+clock[3])+' '+clock[4]
  const evidence=JSON.stringify([buyer,title,posted,due,close])
  count++
  if(seen.has(id)){check(seen.get(id)===evidence);continue}
  seen.set(id,evidence)
  add('VT-'+id,title,due,'BidPreview.aspx?BidID='+id,buyer,posted,'',close)
 }
 check(headings===grid.match(/\sid="lblRowBreakTitle"/gi)?.length&&count>0&&count<=50&&count===grid.match(/BidPreview\.aspx/gi)?.length&&
  count===grid.match(/lblOrganization/gi)?.length&&count===grid.match(/lblCloseDate/gi)?.length&&
  grid.match(/<table\b/gi)?.length===cards.length&&grid.match(/<\/table>/gi)?.length===cards.length+1)
 return {uniqueEvents:seen.size,repeatedEvents:count-seen.size}
}

// Nebraska keeps current, pending award and historical rows on one page.
// Only the first grid reports current opportunities. Its Opening column
// is not a response deadline, even when the issuer prints a calendar day.
function nebraska({b,html,day,clean,add,publishable}){
 html=listingMarkup(html)
 check(b.key==='neb'&&b.state==='NE'&&b.url==='https://das.nebraska.gov/materiel/bid-opportunities.html')
 const grids=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi)]
 const current=grids.filter(g=>clean(g[1].split(/<\/tr\s*>/i,1)[0])===
  'Posted Description Category - NIGP Code Opening Type PCO/Buyer Solicitation Number Agency Updated')
 check(current.length===1)
 const grid=current[0]
 visibleGrid(grid[0])
 check(/Current Bid Opportunities\s*$/i.test(clean(html.slice(0,grid.index)))&&
  /In Process of Being Awarded \(No Longer Available For Bidding\)/i.test(clean(html.slice(grid.index+grid[0].length))))
 const rows=[...grid[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)]
 check(rows.length>1&&rows.length<=501&&rows.length===grid[1].match(/<tr\b/gi)?.length)
 // A lost opening <tr> leaves a complete set of orphan cells that
 // the row iterator alone will skip. Check both sides of every boundary.
 const body=grid[1].slice(rows[0].index+rows[0][0].length)
 check(grid[1].match(/<\/tr\s*>/gi)?.length===rows.length&&
  body.match(/<td\b/gi)?.length===9*(rows.length-1)&&body.match(/<\/td\s*>/gi)?.length===9*(rows.length-1))
 const seen=new Map(),routes=new Set()
 const date=s=>/^\d{1,2}\/\d{1,2}\/(?:20)?\d\d$/.test(s)&&day(s)
 for(const [,row] of rows.slice(1)){
  const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td\s*>/gi)].map(m=>m[1])
  check(cells.length===9&&row.match(/<td\b/gi)?.length===9)
  const [post,title,,stamp,type,,id,buyer,updated]=cells.map(clean)
  const links=[...cells[1].matchAll(/<a\b[^>]*?\shref\s*=\s*(["'])([^"']+)\1/gi)]
  check(links.length===1&&cells[1].match(/\shref\s*=/gi)?.length===1)
  const url=links[0][2].trim()
  check(/^\/materiel\/purchasing\/[^?#\\<>]+$/i.test(url)&&!/(?:^|\/)\.\.?(?:\/|$)|%(?:2e|2f|5c)/i.test(url))
  const posted=date(post),revision=date(updated),opening=stamp==='Continuous'?null:date(stamp)
  check(posted&&revision&&(stamp==='Continuous'||opening&&opening>=posted))
  check([title,id,buyer].every(x=>publishable(x)&&x.length<=145)&&type)
  const key=id.toUpperCase(),route=new URL(url,b.url).href
  const evidence=JSON.stringify([id,title,route,posted,opening,type,buyer,revision])
  if(seen.has(key)){check(seen.get(key)===evidence);continue}
  check(!routes.has(route))
  routes.add(route)
  seen.set(key,evidence)
  if(/^Request for Information$|^RFI$/i.test(type))continue
  check(/^(Invitation to Bid|Request for Proposals?|Request for Qualifications?)$/i.test(type))
  add(id,title,null,url,buyer,posted,[revision,type,opening||stamp].join(' '),'','',{opening})
 }
 return {uniqueEvents:seen.size,repeatedEvents:rows.length-1-seen.size}
}

// Arizona publishes a BPM code and a separate numeric process URL.
// Closed rounds can reuse the code. Only the same route must agree
// across statuses, and only one open route may represent a code.
const azReasons=new Set(['origin','action','reference','process','route','fields','conflict','count','visibility'])
export const azReason=value=>azReasons.has(value)?value:'unclassified'
export class ArizonaLayout extends Error{
 constructor(reason){super('layout');this.check=azReason(reason)}
}
function requireArizona(reason,ok){if(!ok)throw new ArizonaLayout(reason)}

function arizona({b,html,day,clean,add,publishable}){
 requireArizona('origin',b.key==='az'&&b.state==='AZ'&&b.url==='https://app.az.gov/page.aspx/en/rfp/request_browse_public')
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
 // Templates are inert. Page scripts, icons and form fields outside
 // the actual record are not evidence about the visibility of its text.
 const routes=new Map(),events=new Map()
 let open=0
 const status='Open for Bidding'
 const marked=page.split(/<td\b[^>]*>/i).slice(1).filter(cell=>clean(cell.split(/<\/td>/i,1)[0])===status).length
 for(const [,attrs,row] of page.matchAll(/<tr\b([^>]*)>((?:(?!<tr\b)[\s\S])*?)<\/tr>/gi)){
  const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1])
  const v=cells.map(clean)
  const links=[...row.matchAll(/\shref="(\/page\.aspx\/en\/bpm\/process_manage_extranet\/[^"]*)"/gi)]
  if(!links.length&&!v.includes(status))continue
  requireArizona('action',links.length===1&&v[7]&&cells[0]?.includes(links[0][0]))
  const url=links[0][1],num=/^\/page\.aspx\/en\/bpm\/process_manage_extranet\/([1-9]\d*)$/.exec(url)?.[1]
  const id=v[1],title=v[2]
  requireArizona('reference',num&&/^BPM\d+$/.test(id))
  for(const [,n] of attrs.matchAll(/\s(?:data-id="|id="body_x_grid_grd_tr_)([^"]*)"/gi))requireArizona('process',n===num)
  const binding=JSON.stringify([id,v[7]])
  requireArizona('route',!routes.has(url)||routes.get(url)===binding)
  routes.set(url,binding)
  if(v[7]!==status)continue
  requireArizona('visibility',!/\shidden(?:[\s=]|$)|\saria-hidden\s*=\s*["']?true/i.test(attrs)&&
   ![1,2,3,7,10,11].some(i=>/<(?:del|s|strike)\b/i.test(cells[i])))
  open++
  const posted=day(v[3]),due=day(v[11]),revision=day(v[10])
  requireArizona('fields',publishable(title)&&posted&&due&&posted<=due&&(!v[10]||revision))
  // Keep a literal response clock as change evidence. The table
  // supplies no verified zone, so it must not drive a timed cutoff.
  const clock=/\b((?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?: [AP]M)?)\b/i.exec(v[11])?.[1]
  const evidence=JSON.stringify([title,url,v[3],v[10],v[11]])
  if(events.has(id)){requireArizona('conflict',events.get(id).evidence===evidence);continue}
  events.set(id,{evidence,item:[id,title,due,url,b.name,posted,[revision,clock].filter(Boolean).join(' ')]})
 }
 requireArizona('count',open>0&&open===marked&&open<=100)
 for(const {item} of events.values())add(...item)
 return {uniqueEvents:events.size,repeatedEvents:open-events.size}
}

// Shared public listing table. State-specific columns are data, not
// separate fetch paths. Only the normalizer in boards.js emits notices.
const tables={
 pa:{id:0,title:2,buyer:4,date:8,posted:7,status:10,link:/^Solicitations\.aspx\?SID=/i,accept:v=>/^(Open|Created|Extended)$/.test(v[10])},
 bso:{id:0,title:6,buyer:2,date:7,link:/^\/bso\/external\/bidDetail\.sda\?docId=/,overrides:{nj2:{date:8}}}
}
// These portals use the displayed solicitation number as the detail
// identifier. Validate the binding before either register or screening
// can see the row. Never pick the last of two contradictory observations.
function detailBinding({format,url:base},url,id){
 if(format!=='pa'&&format!=='bso')return
 const detail=new URL(url,base)
 const key=format==='pa'?'SID':'docId'
 const params=detail.searchParams
 const allowed=format==='pa'?{}:{external:'true',parentUrl:'close'}
 if(url.includes('#')||params.getAll(key).length!==1||params.get(key)!==id)throw Error('layout')
 for(const [name,value] of params){
  if(name!==key&&(!Object.hasOwn(allowed,name)||allowed[name]!==value||params.getAll(name).length!==1))
   throw Error('layout')
 }
}
// eMarketplace lists amendment, start, response and public opening in
// adjacent columns. A later opening never extends the receipt deadline.
// Preserve the unzoned receipt as a literal, with a label so it
// cannot match the generic local HH:MM clock.
function pennsylvania(v,day){
 const date=/^\d{1,2}\/\d{1,2}\/20\d\d$/
 const amended=day(v[6]),start=day(v[7]),due=day(v[8])
 check(!v[6]||date.test(v[6])&&amended)
 check(!v[7]||date.test(v[7])&&start)
 const stamp=/^\d{1,2}\/\d{1,2}\/20\d\d(?: ((?:0?[1-9]|1[012]):[0-5]\d(?::[0-5]\d)? [AP]M))?$/.exec(v[8])
 check(stamp&&due&&(!start||start<=due))
 const close=stamp[1]?'Due '+stamp[1]:''
 return [v[10]+' '+(amended||'-')+' '+(close||'-'),close]
}
function table({b,html,day,clean,add,publishable}){
 const observed=new Map(),statuses=new Map()
 const profile=tables[b.format]
 const spec={...profile,...profile.overrides?.[b.key]}
 // A complete first row used to hide a truncated sibling, a moved
 // reference, or a second link. Count detail markers independently,
 // including closed PA rows. No partial replacement on a shape change.
 const body=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
 const pattern=b.format==='pa'?/\bhref\s*=\s*["']?Solicitations\.aspx\?/gi:
  /\bhref\s*=\s*["']?\/bso\/external\/bidDetail\.sda\?/gi
 const markers=body.match(pattern)?.length||0
 check(markers>0&&markers<=100&&!/<template\b/i.test(body))
 let counted=0
 const references=new Map()
 const statewide=stateFeeds[b.state]?.includes(b.key)
 const parts=body.split(/(<tr\b[^>]*>)/i)
 for(let index=1;index<parts.length;index+=2){
  const part=parts[index+1]
  const end=part.search(/<\/tr>/i)
  const tr=end<0?part:part.slice(0,end)
  const links=tr.match(pattern)
  const cells=Array.from(tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),m=>m[1])
  // A listing whose detail link vanished must not be mistaken for
  // navigation. Use independent status and date cells as evidence.
  if(!links){
   check(!(clean(cells[0])&&clean(cells[spec.title])&&clean(cells[spec.buyer])&&
    (b.format==='pa'?spec.accept(cells.map(clean)):day(cells[spec.date]))))
   continue
  }
  check(end>=0)
  const url=cells[0]?.match(/<a\b[^<>]*?\shref="([^"]+)"/i)?.[1]?.replace(/&amp;/g,'&')
  check(links.length===1&&url&&spec.link.test(url)&&cells.length===(tr.match(/<td\b/gi)||[]).length)
  const v=cells.map(clean)
  check(v[0]&&v[0].length<=145&&publishable(v[0]))
  if(statewide){
   // The number must be the clickable text. An empty anchor followed by
   // an unrelated number can otherwise pass URL and whole-cell checks.
   const anchors=[...cells[0].matchAll(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi)]
   check(anchors.length===1&&clean(anchors[0][1])===v[0]&&
    (cells[0].match(/<a\b/gi)||[]).length===1&&(cells[0].match(/<\/a\s*>/gi)||[]).length===1)
   const full=tr.match(/<td\b[^>]*>[\s\S]*?<\/td>/gi)||[]
   check(!tr.replace(/<td\b[^>]*>[\s\S]*?<\/td>/gi,'').trim())
   // Other columns can contain decorative controls or a mobile copy.
   visibleGrid(parts[index]+[0,spec.title,spec.buyer,spec.date,spec.status,spec.posted]
    .map(i=>full[i]).join(''))
  }
  const key=v[0].toUpperCase()
  check(!references.has(key)||references.get(key)===url)
  references.set(key,url)
  counted++
  if(b.format==='pa'){
   // A closed copy must not be filtered away before checking for a
   // contradictory open or extended copy of the same SID.
   check(v[0]&&v[10])
   detailBinding(b,url,v[0])
   check(!statuses.has(v[0])||statuses.get(v[0])===v[10])
   statuses.set(v[0],v[10])
  }
  if(spec.accept&&!spec.accept(v,day))continue
  const title=v[spec.title]
  if(!title||!v[spec.id])throw Error('layout')
  const id=v[spec.id],label=spec.trim?title.replace(spec.trim,''):title
  if(b.format!=='pa')detailBinding(b,url,id)
  const due=day(v[spec.date]),posted=spec.posted==null?null:day(v[spec.posted])
  check(due&&v[spec.buyer])
  const revision=spec.revision==null?v[spec.status]:day(v[spec.revision])
  const fields=b.format==='pa'?pennsylvania(v,day):[revision]
  const item=[id,label,due,url,v[spec.buyer],posted,...fields]
  // Keep literal date fields in the comparison. Two different times
  // on one day are a conflict even when the public row stores only a day.
  const evidence=JSON.stringify([item,v[spec.date],v[spec.posted],v[spec.revision],b.format==='pa'?v[6]:null])
  if(observed.has(id)&&observed.get(id).evidence!==evidence)throw Error('layout')
  observed.set(id,{item,evidence})
 }
 check(counted===markers)
 for(const {item} of observed.values())add(...item)
 return {uniqueEvents:references.size,repeatedEvents:counted-references.size}
}
// Attribute only a bounded parser category to a failed first-party check.
// Never store buyer text, panel values, references, URLs or row fragments.
const websChecks=new Set(['calendar','header','row count','detail link','title','closing day','duplicate',
 'control pairing','amendment','selection','reference','panel','panel boundary','inclusion plan',
 'questions','conference','notice fields','no active rows'])
export const websReason=reason=>websChecks.has(reason)?reason:'unclassified'
export const websBoard=b=>b.key==='wa'&&b.state==='WA'&&b.format==='wa'&&b.name==='Washington WEBS'&&
 b.url==='https://pr-webs-vendor.des.wa.gov/BidCalendar.aspx'&&b.limited===true&&!b.fips
export class WebsLayout extends Error{
 constructor(reason,field){
  super('layout')
  this.check=websReason(reason)
  if(this.check==='notice fields'&&websIssue(field))this.field=field
 }
}
function requireWebs(reason,ok){if(!ok)throw new WebsLayout(reason)}
// Only the summary's own panel can supply these fields. The adjacent
// contact cell and free-form description must never enter either store.
function websFields(row,a,due,day){
 const [,prefix,link,number]=a
 const tail=row.slice(a.index+a[0].length)
 const ref=/^\s*<br \/>\s*Ref#:([^<>]+?)\s*<br \/>/.exec(tail)
 const panel=tail.split('<div id="'+prefix+'_SolicitationsUpdatePanel">')
 requireWebs('reference',ref&&row.split('Ref#:').length===2)
 requireWebs('panel',panel.length===2&&row.split('_SolicitationsUpdatePanel"').length===2&&
  row.split('_DetailsHyperlink"').length===2)
 requireWebs('panel boundary',!panel[0].includes('</td>')&&panel[1].includes('</div>'))
 const content=panel[1].split('</div>')[0]
 function field(name,caption,reason){
  const tag='_'+name+'Label"',head='_'+name+'CaptionLabel"'
  const count=row.split(tag).length-1
  requireWebs(reason,count===row.split(head).length-1&&count<=1)
  if(!count)return ''
  const start='<span id="'+prefix+head+'>'+caption+': </span>'
  const value=content.split(start)[1]?.trimStart()
  const marker='<span id="'+prefix+tag+'>'
  requireWebs(reason,value?.startsWith(marker))
  const text=value.slice(marker.length).split('</span>')[0]
  requireWebs(reason,text&&!text.includes('<'))
  return text
 }
 const plan=field('InclusionPlan','Includes an Inclusion Plan','inclusion plan')
 const question=field('QAPeriod','Deadline for Submitting Questions','questions')
 const conference=field('PreBidConference','Pre-Bid Conference','conference')
 const stamp=x=>/^\d\d\/\d\d\/\d\d$/.test(x)&&day(x)
 requireWebs('questions',!question||stamp(question))
 requireWebs('conference',!conference||stamp(conference.slice(0,8))&&/^.{8} [0-9]{2}:[0-9]{2}$/.test(conference))
 const fields=[ref[1].trim(),plan,question&&day(question),conference&&day(conference)+conference.slice(8)]
 const issue=websProblem('WA-'+number,'https://pr-webs-vendor.des.wa.gov/'+link,due,fields)
 if(issue)throw new WebsLayout('notice fields',issue)
 return fields
}
function wa({b,html,at,day,clean,add,publishable}){
 if(b.key!=='wa'||b.state!=='WA'||b.url!=='https://pr-webs-vendor.des.wa.gov/BidCalendar.aspx'||
    !Number.isFinite(Date.parse(at))||html.split('id="DataGrid1"').length!==2)throw new WebsLayout('calendar')
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'})
 // The calendar nests a separate pre-bid table inside every row.
 // Bind dates only to the first cell and the same numbered detail.
 const parts=html.split(/<tr class="grid_item(?:_alt)?">/i)
 const header=parts.shift()
 requireWebs('header',header.includes('id="DataGrid1"')&&header.includes('Solicitation Close Date/ Amendment Date')&&
  html.includes('Washington State Department of Enterprise Services'))
 requireWebs('row count',parts.length&&parts.length===(html.match(/_DetailsHyperlink"/g)||[]).length)
 let active=0
 const seen=new Set(),controls=new Set()
 for(const row of parts){
  const cell=row.match(/^\s*<td>([\s\S]*?)<\/td>/i)?.[1]||''
  const close=clean(cell.split(/<br\b/i)[0])
  const date=x=>/^\d{1,2}\/\d{1,2}\/\d{2}(?:\d{2})?$/.test(x)&&day(x)
  const amendment=cell.match(/id="(DataGrid1__ctl\d+)_lblAmendmentDate"[^>]*>([^<]*)<\/span>/)
  const scope=cell.match(/id="(DataGrid1__ctl\d+)_lblSelective"[^>]*>([^<]*)<\/span>/)
  const a=row.match(/id="(DataGrid1__ctl\d+)_DetailsHyperlink" href="(Search_BidDetails\.aspx\?ID=(\d+))">([^<]+)<\/a>/)
  requireWebs('detail link',a)
  requireWebs('title',publishable(clean(a[4])))
  requireWebs('closing day',date(close))
  requireWebs('duplicate',!seen.has(a[3])&&!controls.has(a[1]))
  requireWebs('control pairing',amendment?.[1]===a[1]&&scope?.[1]===a[1])
  requireWebs('amendment',!amendment[2]||date(amendment[2]))
  requireWebs('selection',['','Selective'].includes(scope[2]))
  controls.add(a[1])
  seen.add(a[3])
  const webs=websFields(row,a,date(close),day)
  if(date(close)<today)continue
  active++
  add('WA-'+a[3],a[4],date(close),a[2],null,null,amendment[2]?date(amendment[2]):'',null,null,{selective:!!scope[2],webs})
 }
 requireWebs('no active rows',active)
}
export const stateAdapters=new Map([...Object.keys(tables).map(k=>[k,table]),...Object.entries({arosp:arkansas,az:arizona,vt:vermont,ne:nebraska,in:indiana,deadlineIndex,idDop,moPlan,aloha,wa})])

// Mixed issuers by geography, not the state's purchasing office.
// Ignore additional recommended cards outside the actual deadline table.
function deadlineIndex({b,html,clean,add,publishable}){
 const fail=()=>{throw Error('layout')}
 if(!html.includes('<h1')||!clean(html.match(/<h1\b[^>]*>(.*?)<\/h1>/)?.[1]).startsWith(b.region+' government bid deadlines:'))fail()
 const seen=new Set()
 for(const [row] of html.matchAll(/<tr class="kit-row">[\s\S]*?<\/tr>/g)){
  const link=row.match(/class="kit-row-title kit-row-link" href="(\/bid\/[a-z0-9_-]+-([a-f0-9]{12}))">([^<]+)<\/a>/)
  const buyer=clean(row.match(/<\/th><td\b[^>]*>([\s\S]*?)<\/td>/)?.[1])
  const date=clean(row.match(/>Due(?:<!-- -->)?\s*<\/span><span class="kit-cell-text">([^<]+)<\/span>/)?.[1])
  if(!link||!buyer||seen.has(link[2])||!/^[A-Z][a-z]{2} \d{1,2}, 20\d\d$/.test(date))fail()
  seen.add(link[2])
  const d=new Date(date+' UTC')
  if(!Number.isFinite(+d)||d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})!==date)fail()
  const label=clean(link[3])
  if(!publishable(label)||!publishable(buyer)||/\b(?:presolicitation|sources sought|award notice|intent to award|RFI)\b/i.test(clean(row.split('</th>')[0])))continue
  add('BA-'+link[2],label,d.toISOString().slice(0,10),link[1],buyer,null,null,null,b.state)
 }
 if(!seen.size)fail()
}
