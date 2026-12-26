// Kent County's freeform Current RFPs list includes quotes. File IDs
// identify listings, not issuer bid numbers. Stay on the county page:
// document routes can redirect. No packet or deadline clearance here.
const url='https://www.kentcounty.com/government/request_for_proposal'
export function kentCode(b){
 if(b.key==='county24029'&&b.fips==='24029'&&b.state==='MD'&&b.name==='Kent County, MD'&&
    b.limited===true&&b.format==='kentMd'&&b.url===url)return b.fips
}
const check=ok=>{if(!ok)throw Error('layout')}
const eastern=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'long',
 year:'numeric',month:'long',day:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'})
function deadline(raw){
 const m=/^(\w+), (\w+) ([1-9]\d?), (20\d\d), at (1[0-2]|[1-9]):([0-5]\d) ([AP]M) (EST|EDT)$/.exec(raw)
 check(m)
 const month='January February March April May June July August September October November December'.split(' ').indexOf(m[2])
 const t=Date.UTC(+m[4],month,+m[3],+m[5]%12+(m[7]==='PM'?12:0)+(m[8]==='EST'?5:4),+m[6])
 const d=Object.fromEntries(eastern.formatToParts(t).map(x=>[x.type,x.value]))
 check(month>=0&&raw===d.weekday+', '+d.month+' '+d.day+', '+d.year+', at '+d.hour+':'+d.minute+' '+d.dayPeriod+' '+d.timeZoneName)
 return {day:m[4]+'-'+String(month+1).padStart(2,'0')+'-'+m[3].padStart(2,'0'),t}
}
export function kentMd(b,html,add,at){
 check(kentCode(b)&&Number.isFinite(Date.parse(at)))
 const page=html.replace(/<!--[^]*?-->|<(script|style|noscript)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.endsWith('</body></html>')&&page.match(/<base\b[^>]*>/gi)?.join('')==='<base href="https://www.kentcounty.com/" />'&&page.includes('<title>Kent County, MD</title>')&&
  page.includes('<div class="site-name">Kent County, Maryland</div>')&&
  page.includes('<h1 class="inner-slider-title"> Request for Proposal</h1>'))
 const parts=page.split('<div id="post" class="clearfix">')
 const region=parts[1]?.split('<div class="document-center-module">')
 check(parts.length===2&&region?.length===2)
 const start='<div></div><div class="row module-container"><div class="col-md-12"><div></div>'+
  '<p><strong><br /><span style="font-size: 18px;">Current RFPs<br /></span></strong></p><div>'
 const end='<hr /></div></div></div><div class="row module-container"><div class="col-md-12">'
 check(region[0].startsWith(start)&&region[0].endsWith(end))
 const body=region[0].slice(start.length,-end.length)
  .replace(/<\/?p>|<br \/>|<span (?:style="font-size: 18px;"|data-contrast="auto")>|<\/span>|&nbsp;/g,' ').replace(/\s+/g,' ').trim()
 check(!/cancel|withdraw|postpon|addend|amend|extension|extended|revis|award|ignore |instructions|prompt|next page|load more|�/i.test(body))
 const rows=body.split('<strong>')
 check(rows.shift()===''&&rows.length>0&&rows.length<=50)
 const seen=new Set(),files=new Set(),active=[]
 for(const row of rows){
  const [heading,description,...extra]=row.split('</strong>')
  const h=/^Request for (Proposals \(RFP\)|Quotes \(RFQ\)) ([A-Z0-9#() &.,'-]{5,140})$/.exec(heading.trim())
  check(h&&/[A-Z]{3}/.test(h[2])&&!extra.length&&description&&!/@|https?:|www\.|\d{3}[ .-]\d{3}[ .-]\d{4}/i.test(h[2]))
  const fields=description.trim().split('Final Date to Submit ')
  check(fields.length===2&&fields[0].length>=20&&!/[<>]|request for (proposals|quotes)|deadline|due date/i.test(fields[0]))
  const m=/^(Proposals|Quotes): ([^<>]+) <a href= "(https:\/\/www\.kentcounty\.com\/[A-Za-z0-9 ()_-]{3,150}\.pdf\?t=(\d{15}))" target="_blank" fileid="([1-9]\d{0,8})">([^<>]+)<\/a>$/.exec(fields[1].trim())
  check(m&&h[1].startsWith(m[1]+' ')&&!seen.has(m[5])&&!files.has(m[3].split('?')[0])&&
   m[6].startsWith(h[1].includes('RFP')?'RFP ':'RFQ '))
  seen.add(m[5])
  files.add(m[3].split('?')[0])
  const {day,t}=deadline(m[2])
  if(t>Date.parse(at))active.push(['Kent MD file '+m[5],h[2],day,url,b.name,null,m[2]+' · '+m[4]])
 }
 check(active.length)
 for(const args of active)add(...args)
}
