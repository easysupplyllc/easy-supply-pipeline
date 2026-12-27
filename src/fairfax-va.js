// The independent city publishes a limited list. Fairfax County and
// its school system are separate buyers. eVA remains the response route.
export const fairfax={
 key:'county51600',name:'City of Fairfax, VA · Current solicitations',state:'VA',fips:'51600',
 format:'fairfaxVa',limited:true,
 url:'https://www.fairfaxva.gov/Property-Business/Business-with-the-City/Procurement/Current-Solicitations'
}
export function fairfaxCode(b){
 if(Object.keys(fairfax).every(k=>fairfax[k]===b[k]))return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
const card='<div class="list-item-container"><article><a href="'
const start='<div class="listing-results">'
const end='</div><div class="seamless-pagination left seamless-pagination-count-1">'
const tbd='<p class="applications-closing small-text">Close Date: TBD</p>'
const status='<p class="status-list tagged-as-list"><span class="label">Status:&nbsp;</span>Open</p></a></article></div>'
const unsafe=/cancel|withdraw|postpon|rescind|award|addend|amendment|extended|closed|sole source|instructions|ignore |prompt|https?:|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i

export function fairfaxVa(b,html,add,today,summaries){
 check(fairfaxCode(b)&&html.length<=400000&&!/<(?:base|template)\b/i.test(html))
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.endsWith('</html>')&&page.includes('<title>Current Solicitations City of Fairfax, VA</title>')&&
  page.includes('<link rel="canonical" href="'+b.url+'" />')&&page.split('rel="canonical"').length===2&&
  page.includes("<h1 class='oc-page-title '>Current Solicitations</h1>")&&
  page.includes('All bids and proposals must be submitted electronically on the eVA portal')&&
  page.includes('Potential bidders are required to create an account with eVA'))
 const parts=page.split(start)
 check(parts.length===2)
 const body=parts[1].split(end)
 check(body.length===2&&body[1].includes('value="Next" disabled="disabled"')&&
  body[1].includes('<div class="seamless-pagination-info right" role="status"> Page 1 of 1 </div>'))
 const [head,...cards]=body[0].split(card)
 check(cards.length>0&&cards.length<=50&&page.split(/<article\b/i).length===cards.length+1&&
  head===' '+cards.length+' Result(s) Found </div><div class="list-container da-list-container left">')
 const codes=new Set(),links=new Set(),rows=[]
 for(const entry of cards){
  check(entry.endsWith(status)&&entry.startsWith(b.url+'/'))
  const fields=entry.slice(b.url.length+1,-status.length).split('</p>')
  const m=/^([a-zA-Z0-9][a-zA-Z0-9-]{0,149})" ?><h2 class="list-item-title"> ([A-Za-z0-9][A-Za-z0-9 .,&'():-]{2,135}) <\/h2><p class="reference-number small-text"><span class="label">Reference number:&nbsp;<\/span>((?:U?RFP|IFB|RFQ)[ -]\d{4,8})$/.exec(fields[0])
  check(m&&fields.at(-1)===''&&[3,4].includes(fields.length))
  const [,slug,label,id]=m,code=id.replace(/[ -]/g,''),href=b.url+'/'+slug
  const summary=fields.length===4?/^<p ?>([^<>]{1,1800})$/.exec(fields[2])?.[1]:''
  check(summary!==undefined&&!unsafe.test(summary)&&!unsafe.test(label)&&!unsafe.test(slug)&&
   !codes.has(code)&&!links.has(slug.toLowerCase())&&!/&(?!amp;)/i.test(label.replace(/ & /g,' ')))
  codes.add(code)
  links.add(slug.toLowerCase())
  const closing=fields[1]+'</p>'
  let due=null,time='TBD'
  if(closing!==tbd){
   const d=/^<p class="applications-closing field-label small-text">Closing date ([A-Z][a-z]+) (0?[1-9]|[12]\d|3[01]), (20\d\d), ((?:0[1-9]|1[0-2]):[0-5]\d [AP]M)<\/p>$/.exec(closing)
   check(d&&months.includes(d[1]))
   due=d[3]+'-'+String(months.indexOf(d[1])+1).padStart(2,'0')+'-'+d[2].padStart(2,'0')
   check(Number.isFinite(Date.parse(due))&&new Date(due).toISOString().startsWith(due)&&
    due>=today&&Date.parse(due)-Date.parse(today)<=366*86400000)
   time=d[4]
  }
  rows.push([id,label,due,href,'City of Fairfax, VA',null,time])
  summaries?.set(id,summary)
 }
 for(const args of rows)add(...args)
}
