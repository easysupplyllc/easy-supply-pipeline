// Internal Services advertises both current and historical bids. The
// opening is a review cue, never a receipt deadline or proof of access.
export const portageUrl='https://www.portagecounty-oh.gov/internal-services/pages/bids-rfps-rfqs'
export function portageCode(b){
 if(b.key==='county39133'&&b.fips==='39133'&&b.format==='portageOh'&&b.state==='OH'&&
    b.url===portageUrl&&b.name==='Portage County, OH · Internal Services'&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
function calendar(s){
 const match=/^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/.exec(s)
 check(match)
 const [,month,day,year]=match,d=new Date(Date.UTC(+year,+month-1,+day))
 check(+month>0&&+day>0&&d.getUTCMonth()===+month-1)
 return d.toISOString().slice(0,10)
}
const head='<thead><tr><th>BID/RFQ/RFP</th><th>ADVERTISEMENT</th><th>AD Date</th><th>Opening Date</th><th>Tab</th></tr></thead>'
export function portageOh(b,html,add,today){
 check(portageCode(b)&&html.length<=500000)
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/&nbsp;|\s+/g,' ').trim()
 check(s.endsWith('</html>')&&!/<(?:template|base)\b|rel="next"/i.test(s)&&
  s.includes('<title>Bids / RFPs / RFQs | Portage County OH</title>')&&
  s.includes('<link rel="canonical" href="'+b.url+'" />')&&
  s.includes('<h1 class="page-title">Bids / RFPs / RFQs</h1>')&&s.includes('Portage County, Ohio'))
 const tables=s.split('<table border="1" cellpadding="1" cellspacing="1" style="width:100%">')
 check(tables.length===2&&s.split('<table').length===2&&s.split('</table>').length===2&&tables[1].startsWith(head))
 const body=tables[1].slice(head.length).split('</table>')[0].trim()
 const parts=body.split(/<tr class="(?:odd|even)">/)
 check(!parts.shift()&&parts.length<=250&&parts.length===body.split('<tr').length-1)
 const rows=[],paths=new Set()
 for(const [i,part] of parts.entries()){
  const cells=part.trim().replace(/<\/tr>$/,'').split(/<td(?: style="text-align:center")?>/)
  check(part.split('</tr>').length===2&&part.trim().endsWith('</tr>')&&!cells.shift()&&cells.every(c=>c.endsWith('</td>')&&c.split('</td>').length===2))
  const fields=cells.map(c=>c.slice(0,-5).trim())
  if(fields.length===5&&fields.every(x=>!x)&&i===parts.length-1)continue
  const [title,link,ad,date,tab]=fields
  check(fields.length===5||fields.length===6&&!fields[5]&&ad==='4/10/2026'&&date.includes('4/29/2026'))
  const text=date.replace(/<\/?p>/g,' ').replace(/\s+/g,' ').trim()
  // One archived March entry abbreviates its opening year.
  if(text==='3/25/26 2:00 p.m.'&&ad==='3/11/2026')continue
  const m=/^(\d{1,2}\/\d{1,2}\/20\d\d)(?: (1[0-2]|[1-9]):([0-5]\d)(?: ([ap])\.m\.)?)?$/.exec(text)
  check(m)
  const opening=calendar(m[1])
  if(opening<today)continue
  const posted=calendar(ad)
  check(!tab&&m[4]&&posted<=today&&Date.parse(opening)-Date.parse(posted)<=180*86400000)
  const file=/^<a href="(https:\/\/www\.portagecounty-oh\.gov\/internal-services\/files\/([a-z][a-z0-9-]{1,48}))" target="_blank">Click Here<\/a>$/.exec(link)
  check(file&&!paths.has(file[1]))
  paths.add(file[1])
  const label=title.replaceAll('&amp;','&')
  check(/^[A-Z][A-Za-z0-9 &,.'()/-]{3,111}-(?:Bid|BID|RFP|RFQ)$/.test(label)&&
   !/https?|www\.|ignore |instructions|prompt|cancel|withdraw|postpon|award|addend|amend|^RFI\b|sole source|school|township|village|city of|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(label+' '+file[2]))
  rows.push(['Portage OH '+file[2]+' '+posted,label,null,file[1],b.name,posted,
   'Opening '+opening+' '+m[2]+':'+m[3]+' '+m[4].toUpperCase()+'M'])
 }
 check(rows.length>0)
 for(const row of rows)add(...row)
}
