// Sample of county notices only. DemandStar is a separate service.
// The widget mixes public hearings with procurement records.
export function clermontCode(b){
 if(b.key==='county39025'&&b.fips==='39025'&&b.state==='OH'&&b.name==='Clermont County, OH'&&
    b.format==='clermont'&&b.limited===true&&b.url==='https://clermontcountyohio.gov/bids-proposals')return b.fips
}
const months='January February March April May June July August September October November December'.split(' ')
function check(ok){if(!ok)throw Error('layout')}
function date(text){
 const m=text.match(/^([A-Z][a-z]+) ([1-9]|[12]\d|3[01]), (20\d\d)$/)
 check(m)
 const value=m[3]+'-'+String(months.indexOf(m[1])+1).padStart(2,'0')+'-'+m[2].padStart(2,'0')
 check(Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value))
 return value
}
const header=/^<p style="padding-left: 15px; margin: 0 !important;"><b>(Legal Notice|Bid Opening|Public Hearing): <\/b><a href="\/(\w[a-z0-9-]{0,119})">([^<>]{1,145})<\/a><\/p>$/
const field='<p style="padding-left: 15px;margin: 0 !important;"><b>'
export function clermont(b,html,add,at){
 check(clermontCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 const parts=page.split('<div class="widget widget-bid-content-summary-page widget-body">')
 check(parts.length===2&&page.endsWith('</html>')&&!/<base\b|rel=["']next|\bpagination\b|load more|next page/i.test(page)&&
  page.includes('<title>Clermont County Ohio - Bids &amp; Proposals</title>')&&
  page.includes('101 East Main St.')&&page.includes('Batavia, OH 45103')&&
  page.includes('href="/bids-proposals" target="_self">County Bid &amp; Proposal Information</a>')&&
  parts[1].includes('<h1>Bids &amp; Proposals</h1>'))
 const rows=parts[1].split('</div>')[0].split('<hr />')
 check(rows.pop()===''&&rows.length>0&&rows.length<=100&&
  (page.match(/Due Date\(s\):/g)||[]).length===rows.length)
 const active=[],seen=new Set()
 let latest=''
 for(const row of rows){
  const cells=row.split(field)
  const m=cells[0].match(header)
  check(m&&cells.length===4)
  const [,kind,slug,label]=m
  const title=label.replaceAll('&amp;','&').replaceAll('&#39;',"'")
  check(!seen.has(slug)&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)&&
   !/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|&(?:#\w+|\w+);/i.test(title+' '+slug))
  check(title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')===slug)
  seen.add(slug)
  const [session,posted,due]=['Session','Advertised','Due'].map((name,i)=>{
   const prefix=name+' Date(s): </b> '
   const cell=cells[i+1]
   check(cell.startsWith(prefix)&&cell.endsWith('</p>'))
   return date(cell.slice(prefix.length,-4))
  })
  check(session<=posted&&posted<=due&&posted<=today)
  if(kind==='Public Hearing')continue
  if(latest<due)latest=due
  if(due<today)continue
  check(!/cancel|withdraw|postpon|rescinded|\b(?:closed|award|RFI|addendum|hearing|budget|auction|meeting)\b/i.test(title+' '+slug))
  // Do not assume every future legal notice is a solicitation.
  check(kind==='Bid Opening'||/\b(?:project|RFQ|RFP|ITB|bids?|proposals?|qualifications|services)\b/i.test(title))
  active.push(['Clermont OH '+slug,title,due,'/'+slug,b.name,posted,kind+' · '+session])
 }
 check(latest&&(active.length||Date.parse(today)-Date.parse(latest)<=60*86400000))
 for(const args of active)add(...args)
}
