// Independent city, not St. Louis County. Only the Supply Division
// product table has this bid-number and close-date contract.
const url='https://www.stlouis-mo.gov/government/procurement/index.cfm'
const issuer='City of St. Louis, MO'
const check=ok=>{if(!ok)throw Error('layout')}
export function stLouisCode(b){
 if(b.key==='county29510'&&b.fips==='29510'&&b.state==='MO'&&b.name===issuer&&
    b.format==='stLouis'&&b.url===url&&b.limited===true&&b.officeScope==='Supply Division product quotes and bids only')return b.fips
}
export function stLouis(b,html,add,at,day,clean,publishable){
 check(stLouisCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> | </g,m=>m.trim()).trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  page.includes('<link rel="canonical" href="'+url+'" />')&&page.split('rel="canonical"').length===2&&
  page.includes('<title>List of Active City RFPs, RFQs, and RFIs</title>')&&page.split('id="bidTable"').length===2)
 const [head,section]=page.split('<table class="data striped dataTable" id="bidTable">')
 check(head.includes('<h2 id="bids">Active Product Quote/Bid Requests</h2>')&&
  head.includes('The City of St. Louis uses a sealed bid process.')&&head.includes('The process for registering can take up to 7 days.'))
 const header='<thead><tr><th>Title</th><th>Open</th><th>Closes</th><th>Bid Number</th></tr></thead><tbody>'
 check(section?.startsWith(header))
 const end=section.indexOf('</table>')
 check(end>0&&section.slice(end).includes('id="rfpTable"'))
 const rows=section.slice(header.length,end).split('</tr>')
 check(rows.pop()==='</tbody>'&&rows.length>0&&rows.length<=150)
 const ids=new Set(),links=new Set()
 for(const row of rows){
  const m=/^<tr><td><a href="(single-procurement-view\.cfm\?id=[1-9]\d{5,15})">([^<>]+)<\/a><\/td><td>(\d\d\/\d\d\/20\d\d)<\/td><td>(\d\d\/\d\d\/20\d\d)<\/td><td>(20\d\dBID\d{6})(?:,([1-9]\d?))?<\/td>$/.exec(row)
  check(m)
  const [,link,title,start,endDate,id,suffix]=m
  const posted=day(start),due=day(endDate),label=clean(title)
  check(posted&&due&&posted<=due&&posted<=today&&Date.parse(due)-Date.parse(posted)<=366*86400000&&
   !ids.has(id)&&!links.has(link)&&label.length<=145&&publishable(label)&&
   /^[a-zA-Z0-9][a-zA-Z0-9 .,():&'#"/+-]*$/.test(label))
  ids.add(id)
  links.add(link)
  if(due<today||/cancel|withdraw|reject|award|closed/i.test(label))continue
  check(!/postpon|suspend|\bRFI\b|draft|rescind/i.test(label))
  // Keep the printed suffix for change detection. Never infer a cutoff
  // time, an amendment count or a separate opportunity from that suffix.
  add(id,label,due,link,issuer,posted,suffix?','+suffix:'')
 }
}
