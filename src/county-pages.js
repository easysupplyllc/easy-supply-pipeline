// A change is a review signal, never by itself a solicitation or a deadline.
// Only hash public procurement text and link paths. Do not store raw HTML,
// tracking queries, visitor-specific tokens, contacts or document contents.
import {checkListing} from './feed-health.js'
const words=/\b(?:bids?|bidding|procurement|purchasing|solicitations?|proposals?|tenders?|rf[pbqs]s?|itbs?|ifbs?|addend(?:a|um)|quotations?|request for quotes?)\b/i
const plain=s=>s.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/&amp;/gi,'&').replace(/&#\d+;|&[a-z]+;/gi,' ').replace(/\s+/g,' ').trim()
export async function pageEvidence(b,html,{noticeBoard=false}={}){
 checkListing(html)
 const body=html.replace(/<!--[\s\S]*?-->|<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
 const title=plain(body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'')
 if(!title||/not found|error|404|login|access denied|forbidden|redirect|unavailable|object moved/i.test(title)||!/<\/html>/i.test(body))throw Error('layout')
 const text=plain(body).toLowerCase()
 if(!text.includes(b.county.toLowerCase())||!words.test(text)||!noticeBoard&&!words.test(title+' '+b.url.replace(/[-_.\/]/g,' ')))throw Error('layout')
 const lines=new Set()
 for(const m of body.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  const label=plain(m[2])
  if(!label||label.length>250)continue
  let u
  try{u=new URL(m[1],b.url)}catch{continue}
  if(!/^https?:$/.test(u.protocol)||u.username||u.password)continue
  if(words.test(label+' '+u.pathname.replace(/[-_.\/]/g,' '))||/\.(pdf|docx?|xlsx?|zip)$/i.test(u.pathname)||/\/DocumentCenter\/View\//i.test(u.pathname))
   lines.add(label+' '+u.hostname+u.pathname+' '+(u.search.match(/[?&]bidID=(\d+)\b/i)?.[1]||''))
 }
 for(const row of body.split(/<\/(?:tr|li|p|h[1-6]|div|article|section)>/i)){
  const s=plain(row)
  if(s.length>=5&&s.length<=1500&&(words.test(s)||/\b(?:20\d\d[-/]\d{1,2}|\d{1,2}\/\d{1,2}\/20\d\d)\b/.test(s)))lines.add(s)
 }
 if(!lines.size||lines.size>5000)throw Error('layout')
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode([...lines].sort().join('\n')))
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}

// Public first page only. Bind each detail route to its row; ignore
// countdown fields and never use the management action or form data.
export function buyNet(b,html,add,day,clean,publishable){
 const check=x=>{if(!x)throw Error('layout')}
 check(b.key==='county06073'&&b.url==='https://sdbuynet.sandiegocounty.gov/page.aspx/en/rfp/request_browse_public'&&
  html.includes('View Solicitations: San Diego County BuyNet')&&html.includes('RFx Begin Date')&&html.includes('RFx End Date'))
 const rows=[...html.matchAll(/<tr id="body_x_grid_grd_tr_(\d+)" data-object-type="rfp" data-id="\1">([\s\S]*?)<\/tr>/g)]
 check(rows.length&&rows.length<=100&&rows.length===(html.match(/data-object-type="rfp"/g)||[]).length)
 const ids=new Set()
 for(const [,num,row] of rows){
  const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(m=>m[1])
  const link='/page.aspx/en/bpm/process_manage_extranet/'+num
  check(cells.length===16&&cells[0].includes('href="'+link+'"'))
  const [,id,title,lot,round,,,start,end,,status]=cells.map(clean)
  check(/^BPM\d+$/.test(id)&&!ids.has(id)&&/^\d+$/.test(lot)&&/^\d+$/.test(round))
  ids.add(id)
  if(status==='Cancelled'||status==='Closed'||/^RFI\b/.test(title))continue
  const posted=day(start),due=day(end)
  check(status==='Open'&&posted&&due&&posted<=due&&title.length<=145&&publishable(title)&&
   /^\d{1,2}\/\d{1,2}\/20\d\d \d{1,2}:\d\d:\d\d [AP]M$/.test(end))
  add(id,title,due,link,b.name,posted,'Lot '+lot+' round '+round+' '+end)
 }
}

export function houstonGA(b,html,add,day,clean,publishable){
 const check=x=>{if(!x)throw Error('layout')}
 check(b.key==='county13153'&&b.url==='https://www.houstoncountyga.gov/business/current-bids.cms'&&html.includes('<title>Current Bids - Houston County</title>'))
 const table=html.match(/<h3>Current Bids<\/h3>\s*<table [^>]+>\s*<thead>([\s\S]*?)<\/thead>\s*<tbody>([\s\S]*?)<\/tbody>/)
 check(table&&plain(table[1])==='Name Start End')
 const rows=[...table[2].matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
 check(rows.length>0&&rows.length<=100&&rows.length===(html.match(/title="View Bid Detail"/g)||[]).length&&
  !table[2].replace(/<tr>[\s\S]*?<\/tr>/g,'').trim())
 const seen=new Set()
 for(const [,row] of rows){
  const link=row.match(/^\s*<td><a href="(\/business\/current-bids\.cms\/(\d+)\/[^"?#\\]+)" title="View Bid Detail">([^<]+)<\/a><\/td>/)
  const dates=[...row.matchAll(/<td><span class="hidden">(\d{1,2}\/\d{1,2}\/20\d\d (?:0?[1-9]|1[012]):[0-5]\d [AP]M)<\/span>\1<\/td>/g)]
  check(link&&dates.length===2&&!seen.has(link[2])&&(row.match(/<td/g)||[]).length===3)
  seen.add(link[2])
  const title=clean(link[3]),start=day(dates[0][1]),end=day(dates[1][1])
  check(start&&end&&start<=end&&publishable(title)&&title.length<=145&&!link[1].includes('..'))
  if(!/^(cancelled|canceled|closed|awarded)\b/i.test(title))
   add(title.match(/^\d{2,4}-\d+\b/)?.[0]||'Houston-'+link[2],title,end,link[1],b.name,start,dates[1][1],undefined,'GA')
 }
}
