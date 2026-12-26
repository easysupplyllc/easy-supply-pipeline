// County legal notices only. The commented third-party widget is outside
// scope. A date in the open table is never authority to release a bid.
const url='https://sussexcountyde.gov/legal-notices/bids'
export function sussexDeCode(b){
 if(b.key==='county10005'&&b.fips==='10005'&&b.name==='Sussex County, DE'&&
    b.state==='DE'&&b.format==='sussexDe'&&b.limited===true&&b.url===url)return b.fips
}
const check=ok=>{if(!ok)throw Error('layout')}
const eastern=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'long',
 year:'numeric',month:'long',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'longOffset'})
function closing(value){
 const m=value.match(/^<span property="dc:date" datatype="xsd:dateTime" content="(20\d\d-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):00(-0[45]:00)" class="date-display-single">([^<>]+)<\/span>$/)
 check(m)
 const [,date,hour,minute,offset,text]=m
 const ms=Date.parse(date+'T'+hour+':'+minute+':00'+offset)
 check(Number.isFinite(ms)&&new Date(date).toISOString().startsWith(date))
 const d=Object.fromEntries(eastern.formatToParts(ms).map(x=>[x.type,x.value]))
 check(d.timeZoneName==='GMT'+offset&&text===d.weekday+', '+d.month+' '+d.day+', '+d.year+
  ' - '+d.hour+':'+d.minute+d.dayPeriod.toLowerCase())
 return {date,ms}
}
const columns='<table class="views-table cols-3"><thead><tr><th class="views-field views-field-title" scope="col">'+
 '<a href="/legal-notices/bids?order=title&amp;sort=asc" title="sort by Title" class="active">Title</a></th>'+
 '<th class="views-field views-field-field-bids-departments" scope="col"> Department </th>'+
 '<th class="views-field views-field-field-expiry-date" scope="col"> Closing Date </th></tr></thead><tbody>'
const empty='<tr class="views-row-first views-row-last"><td class="views-empty" colspan="3">'+
 '<p style="margin-left:20px; font-size: 77%;">There are no open RFPs at this time.</p></td></tr>'
export function sussexDe(b,html,add,at){
 check(sussexDeCode(b)&&Number.isFinite(Date.parse(at)))
 const page=html.replace(/<!--[^]*?-->|<(script|style|noscript)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.endsWith('</body></html>')&&!/<(?:base|template|iframe)\b/i.test(page)&&
  page.includes('<title>Bids and RFPs | Sussex County</title>')&&page.includes('title="Sussex County, Delaware website"')&&
  page.includes('2 The Circle (PO Box 589), Georgetown, DE 19947')&&(page.match(/<table\b/gi)||[]).length===1)
 const parts=page.split('<h1 class="title" id="page-title">Bids and RFPs</h1>')
 const region=parts[1]?.split('<div id="bottom-nav"')
 check(parts.length===2&&region.length===2)
 const [heading,table,...extra]=region[0].split(columns)
 check(!extra.length&&table&&/^<div class="view view-legal-notices view-id-legal_notices view-display-id-page_3 view-dom-id-[0-9a-f]{32}"><div class="view-header"><h1 style="margin-top:30px;"> Open<\/h1><\/div><div class="view-content">$/.test(heading))
 const end='</tbody></table></div></div></div></div>'
 check(table.endsWith(end))
 const body=table.slice(0,-end.length)
 if(body===empty)return
 const rows=body.split('</tr>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=100)
 const seen=new Set(),active=[]
 for(const [i,row] of rows.entries()){
  const classes=[i===0?'views-row-first':'',i===rows.length-1?'views-row-last':''].filter(Boolean).join(' ')
  const start=(classes?'<tr class="'+classes+'">':'<tr>')+'<td class="views-field views-field-title">'
  check(row.startsWith(start)&&row.endsWith('</td>'))
  const cells=row.slice(start.length,-5).split('</td><td class="views-field views-field-field-')
  const title=cells[0].match(/^<a href="\/([a-z0-9][a-z0-9-]{1,99})">([^<>]{1,140})<\/a>$/)
  const dept=cells[1]?.match(/^bids-departments"> ([^<>]{1,100}) $/)
  check(cells.length===3&&title&&dept&&cells[2].startsWith('expiry-date">'))
  const [,slug,label]=title
  check(!seen.has(slug)&&label.trim()&&dept[1].trim()&&
   !/cancel|withdraw|postpon|award|\bRFI\b|addendum|@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]?\d{3}[ .-]?\d{4}|�|&(?!amp;|#39;)/i.test([slug,label,dept[1]].join(' ')))
  seen.add(slug)
  const {date,ms}=closing(cells[2].slice('expiry-date">'.length))
  if(ms>Date.parse(at))active.push(['Sussex DE /'+slug,label,date,'/'+slug,b.name,null,dept[1]+' · '+new Date(ms).toISOString()])
 }
 // An elapsed notice still marked open cannot prove the list is empty.
 check(active.length)
 for(const args of active)add(...args)
}
