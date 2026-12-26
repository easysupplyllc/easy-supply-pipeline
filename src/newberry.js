// The default year filter drops December notices still open in January.
// Read the public "Any" view and keep only explicitly open records.
const base='https://www.newberrycounty.gov/purchasing/solicitations'
const filter='field_when_value__vc3_content_date_year_offset'
export const newberryUrl=base+'?'+filter+'=All'
export function newberryCode(b){
 if(b.key==='county45071'&&b.fips==='45071'&&b.name==='Newberry County, SC'&&
    b.url===newberryUrl&&b.state==='SC'&&b.format==='newberrySc'&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const days='Sun Mon Tue Wed Thu Fri Sat'.split(' ')
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
function stamp(cell){
 const m=/^<time datetime="(20\d\d-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d):00-0[45]:00" class="datetime">([^<>]+)<\/time>$/.exec(cell)
 check(m)
 const d=new Date(m[1])
 check(Number.isFinite(+d)&&d.toISOString().startsWith(m[1])&&
  m[4]===days[d.getUTCDay()]+', '+months[d.getUTCMonth()]+' '+d.getUTCDate()+' '+d.getUTCFullYear())
 return m[1]
}
const fields=['field-rfp-number','title','field-when','field-when-1','field-status','edit-node']
const names=['RFP Number','Title','Starting','Closing','Status','Edit']
const header=fields.map((f,i)=>'<th id="view-'+f+'-table-column" class="views-field views-field-'+f+'" scope="col">'+names[i]+'</th>').join(' ')
export function newberry(b,html,add,today){
 check(newberryCode(b))
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b|pager__|rel="next"/i.test(page)&&
  page.includes('<title>Solicitations | Newberry County, SC</title>')&&
  page.includes('<link rel="canonical" href="'+base+'" />')&&(page.match(/rel="canonical"/gi)||[]).length===1&&
  page.includes('1309 College Street P.O. Box 156 Newberry, SC, 29108</div>')&&
  page.includes('view-solicitations view-id-solicitations view-display-id-block_solicitations ')&&
  page.includes('action="/purchasing/solicitations?'+filter+'=All" method="get"')&&(page.match(/<table\b/gi)||[]).length===1)
 const selects=page.match(/<select\b[^>]*>[^]*?<\/select>/gi)?.filter(s=>s.includes('name="'+filter+'"'))
 check(selects?.length===1&&selects[0].includes('><option value="All" selected="selected">- Any -</option>')&&
  (selects[0].match(/<option\b[^>]*\bselected\b/gi)||[]).length===1)
 const table=/<table class="tablesaw tablesaw-stack table views-table views-view-table cols-6" data-tablesaw-mode="stack"> <thead class=''> <tr> (.*?) <\/tr> <\/thead> <tbody> (.*?) <\/tbody> <\/table>/.exec(page)
 check(table&&table[1]===header)
 const rows=table[2].slice(5,-6).split('</tr> <tr>')
 check(rows.length>=109&&rows.length<=300&&(page.match(/<tr\b/gi)||[]).length===rows.length+1&&
  table[2].startsWith('<tr> ')&&table[2].endsWith(' </tr>'))
 const ids=new Set(),links=new Set(),open=[]
 let anchor=false
 for(const row of rows){
  const cells=row.trim().split('</td> <td ')
  check(cells.length===6)
  const values=cells.map((s,i)=>{
   const prefix=(i?'':'<td ')+'headers="view-'+fields[i]+'-table-column" class="views-field views-field-'+fields[i]+'">'
   check(s.startsWith(prefix)&&!/<(?:td|tr)\b/i.test(s.slice(prefix.length)))
   return s.slice(prefix.length).trim()
  })
  const [id,link,start,end,status,edit]=values
  check(edit==='</td>')
  if(id==='2026-20'&&link.includes('href="/solicitations/newberry-county-courthouse-annex-roof-repairs"'))anchor=true
  if(status==='<a href="/taxonomy/term/100" hreflang="en">Closed</a>'||
     status==='<a href="/taxonomy/term/101" hreflang="en">Awarded</a>')continue
  check(status==='<a href="/taxonomy/term/99" hreflang="en">Open</a>'&&/^20\d\d-\d{1,4}$/.test(id)&&!ids.has(id))
  const m=/^<a href="(\/solicitations\/[a-z0-9-]{3,180})" hreflang="en">([^<>]+)<\/a>$/.exec(link)
  check(m&&!links.has(m[1]))
  ids.add(id);links.add(m[1])
  const title=m[2].replaceAll('&amp;','&').replaceAll('&#039;',"'")
  check(/^[A-Za-z0-9 &.,'()–\/-]{5,140}$/.test(title)&&
   !/cancel|withdraw|postpon|award|closed|^RFI\b|ignore |instructions|prompt|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(title))
  const posted=stamp(start),due=stamp(end)
  check(posted<=today&&today<=due&&Date.parse(due)-Date.parse(posted)<=366*86400000)
  // Bind timestamp edits to re-review without promoting a machine time to a verified cutoff.
  open.push([id,title,due,m[1],b.name,posted,[start,end].map(s=>s.split('"')[1]).join(' / ')])
 }
 check(anchor&&open.length)
 for(const args of open)add(...args)
}
