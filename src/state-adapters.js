function idDop({html,at,day,clean,add,eastern}){
  const report=JSON.parse(html),age=Date.parse(at)-Date.parse(report.generated_at)
  if(!Array.isArray(report.data)||report.count!==report.data.length||!Number.isFinite(age)||age< -3600000||age>48*3600000)throw Error('layout')
  const seen=new Set()
  for(const row of report.data){
   if(typeof row.name!=='string'||typeof row.status!=='string'||typeof row.project_completed_date!=='string')throw Error('layout')
   const m=/^((?:ITB|RFQ|RFP) \d+) - (.+)$/.exec(clean(row.name))
   if(!m||row.project_completed_date||!['On track','At risk','Off track'].includes(row.status))continue
   const close=day(/(?:^|\n)(?:Anticipated\s+)?Close Date:\s*(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(row.project_description)?.[1])
   if(close&&close<eastern(at).slice(0,10))continue
   if(seen.has(m[1]))throw Error('layout')
   seen.add(m[1])
   // Asana project_due_date is NOT the bid deadline.
   add(m[1],'IPRO check · '+m[2],null,'/open-and-future-solicitations/',row.agency,null,close?'Tentative close '+close:'Planning only')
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
function aloha({html,clean,day,add}){
  // HIePRO is a separate system. Only accept Aloha's public first page.
  const grid=html.match(/<tbody id="bidSearchResultsForm:bidResultId_data"[^>]*>([\s\S]*?)<\/tbody>/)
  const pages=[...html.matchAll(/class="ui-paginator-current">1-(\d+) of (\d+)</g)]
  const trs=grid?[...grid[1].matchAll(/<tr data-ri="(\d+)"[^>]*>([\s\S]*?)<\/tr>/g)]:[]
  if(!html.includes('Aloha eBUYS - /view/search/external/advancedSearchBid.xhtml - openBids=true')||
     !html.includes('>Bid Opening Date<')||!pages.length||!trs.length||
     pages.some(m=>+m[1]!==trs.length||+m[2]<trs.length||m[2]!==pages[0][2]))throw Error('layout')
  const seen=new Set()
  for(const [i,[,index,row]] of trs.entries()){
   const v=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(m=>clean(m[1]))
   const [id,copy,buyer,,,,label,opening,,status]=v
   const link='/bso/external/bidDetail.sda?docId='+id
   if(+index!==i||v.length!==11||id!==copy||!/^B-\d\d-[A-Z0-9]+-\d{8}$/.test(id)||seen.has(id)||
      !row.includes('href="'+link+'&amp;external=true&amp;parentUrl=close"')||
      !buyer||!label||!day(opening)||!/^\d\d?\/\d\d?\/\d{4} (?:[1-9]|1[0-2]):[0-5]\d [AP]M$/.test(opening)||
      !['Sent','Canceled'].includes(status))throw Error('layout')
   seen.add(id)
   if(status==='Sent')add(id,label,null,link,buyer,null,'Bid opening '+opening)
  }
 }

// Shared public listing table. State-specific columns are data, not
// separate fetch paths. Only the normalizer in boards.js emits notices.
const tables={
 in:{id:2,title:0,buyer:1,date:4,accept:v=>/^\d{8,}$/.test(v[2]),trim:/ Bid Documents$/},
 pa:{id:0,title:2,buyer:4,date:8,posted:6,status:10,link:/^Solicitations\.aspx\?SID=/i,accept:v=>/^(Open|Created)$/.test(v[10])},
 ne:{id:6,title:1,buyer:7,date:3,posted:0,revision:8,link:/^\/materiel\//,accept:(v,day)=>v.length===9&&day(v[0])},
 az:{id:1,title:2,date:11,posted:3,revision:10,link:/^\/page\.aspx\/en\/bpm\//,accept:v=>v[7]==='Open for Bidding'},
 bso:{id:0,title:6,buyer:2,date:7,link:/^\/bso\/external\/bidDetail\.sda\?docId=/,overrides:{nj2:{date:8}}}
}
function table({b,html,day,clean,add}){
 const profile=tables[b.format]
 const spec={...profile,...profile.overrides?.[b.key]}
 for(const [tr] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
  const url=spec.link?tr.match(/href="([^"]+)"/i)?.[1]?.replace(/&amp;/g,'&'):null
  if(spec.link&&(!url||!spec.link.test(url)))continue
  const v=Array.from(tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),m=>clean(m[1]))
  if(spec.accept&&!spec.accept(v,day))continue
  const title=v[spec.title]
  if(!title||!v[spec.id])throw Error('layout')
  add(v[spec.id],spec.trim?title.replace(spec.trim,''):title,day(v[spec.date]),url,v[spec.buyer],
   spec.posted==null?null:day(v[spec.posted]),spec.revision==null?v[spec.status]:day(v[spec.revision]))
 }
}
function wa({html,day,clean,add}){
 for(const [tr] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
  const a=tr.match(/href="(Search_BidDetails.aspx\?ID=(\d+))">([^<]*)</i)
  if(!a)continue
  const text=clean(tr.match(/<td\b[^>]*>([\s\S]*?)<\/td>/i)?.[1])
  add('WA-'+a[2],a[3],day(text),a[1],null,null,day(text.split(' ')[1]))
 }
}
export const stateAdapters=new Map([...Object.keys(tables).map(k=>[k,table]),...Object.entries({idDop,moPlan,aloha,wa})])
