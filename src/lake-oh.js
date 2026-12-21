// Lake County Commissioners, public notice index. Sample from November
// 2026 uploads forward. Earlier material mixes awards, specifications,
// third-party logins and stand-alone attachments. Never follow embedded URLs.
export function lakeCode(b){
 if(b.key==='county39085'&&b.fips==='39085'&&b.state==='OH'&&b.name==='Lake County, OH'&&
    b.format==='lakeOhio'&&b.limited===true&&
    b.url==='https://www.lakecountyohio.gov/commissioners-office/legal-notices-to-bidders/')return b.fips
}
const months='January February March April May June July August September October November December'.split(' ')
function check(ok){if(!ok)throw Error('layout')}
function date(y,m,d){
 const iso=y+'-'+String(m).padStart(2,'0')+'-'+d.padStart(2,'0')
 check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))
 return iso
}
const asset=/^(.{1,750}?)\s*<a href="https:\/\/wpassets\.lakecountyohio\.gov\/wp-content\/uploads\/sites\/8\/(20\d\d)\/(\d\d)\/(\d\d)([01]\d|2[0-3])([0-5]\d[0-5]\d)\/([a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,155}\.pdf)">Click here to read the notice[.…]<\/a>$/
const dueBy=/^(Request for Qualifications [^<>]{1,215}) are due by ([A-Z][a-z]+) (\d\d?), (20\d\d)\.$/
const opening=/^([^<>]{1,165})<br>Bid Opening: ([A-Z][a-z]+) (\d\d?), (20\d\d), (?:1[012]|[1-9]):[0-5]\d [ap]\.m\.<br>105 Main Street, (?:5th Floor of the New Administration Center, Bldg\. A|Lake County Administration Building)<br>Painesville, Ohio&nbsp; 44077<br>$/
export function lakeOhio(b,html,add,at){
 check(lakeCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 const parts=page.split('<div class="content-page__content content">')
 check(parts.length===2&&page.endsWith('</html>')&&!/<base\b|rel=["']next|\bpagination\b|load more|next page/i.test(page)&&
  page.includes('<title>Legal Notices to Bidders - Commissioners&#039; Office</title>')&&
  page.includes('<link rel="canonical" href="'+b.url+'" />')&&page.includes('105 Main Street • Painesville, OH 44077')&&
  page.includes('<h1 class="tag-header__title title"> Legal Notices to Bidders </h1>'))
 const end=parts[1].indexOf('</div>')
 check(end>0)
 check(parts[1].slice(end).startsWith('</div><p class="has-text-align-left wp-block-paragraph"><br></p><p class="has-text-align-left wp-block-paragraph"></p><p class="wp-block-paragraph"></p></div><footer class="content-page__footer footer">'))
 const sections=parts[1].slice(0,end).split('<div class="wp-block-group is-layout-flow wp-block-group-is-layout-flow">')
 check(sections.length===2)
 const body=sections.join('')
 const rows=[...body.matchAll(/<p class="wp-block-paragraph">(.*?)<\/p>/g)]
 check(rows.length&&rows.length<=500&&rows.map(r=>r[0]).join('')===body&&
  (page.match(/\/uploads\/sites\/8\/20\d\d\/\d\d\/\d{8}\//g)||[]).length===(body.match(/\/uploads\/sites\/8\/20\d\d\/\d\d\/\d{8}\//g)||[]).length)
 const seen=new Set(),active=[]
 let latest='',archive=false
 for(const row of rows){
  const text=row[1]
  const old=/\/uploads\/sites\/8\/(?:202[0-5]\/|2026\/(?:0[1-9]|10)\/)/.test(text)
  if(old)archive=true
  if(archive){
   check((!text||old||row.index>=sections[0].length)&&
    !/\/uploads\/sites\/8\/(?:2026\/1[12]|202[7-9]|20[3-9])/.test(text))
   const visible=text.replace(/<[^>]*>/g,' ')
   for(const [,month,d,y] of visible.matchAll(/\b([A-Z][a-z]+) (\d\d?), (20\d\d)\b/g)){
    if(months.includes(month))check(date(y,months.indexOf(month)+1,d)<today)
   }
   continue
  }
  const m=text.match(asset)
  check(m)
  const [,description,y,month,d,hour,rest,file]=m
  const uploaded=date(y,month,d),id='Lake OH notice '+y+month+d+hour+rest
  check(uploaded>='2026-11-01'&&uploaded<=today&&!seen.has(id)&&!file.includes('..'))
  seen.add(id)
  const label=description.trim(),deadline=label.match(dueBy),fields=deadline||label.match(opening)
  check(fields)
  const endDate=date(fields[4],months.indexOf(fields[2])+1,fields[3])
  check(endDate>=uploaded)
  if(latest<endDate)latest=endDate
  if(endDate<today)continue
  const title=fields[1].replaceAll('&amp;','&').replaceAll('&#8217;',"'").trim()
  check(title.includes('Lake County')&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\b(?:closed|award|RFI|addendum)\b|&(?:#\w+|\w+);/i.test(title))
  const name=deadline?title.replace(/ for the Lake County Solid Waste (?:Facility|Landfill)$/,''):title
  active.push([id,name.length<=135?name:name.slice(0,133).replace(/ [^ ]*$/,'')+' …',deadline?endDate:null,b.url,b.name,null,
   (deadline?'Listed due ':'Opening ')+endDate+' · '+file])
 }
 check(seen.size&&seen.size<=100&&(active.length||Date.parse(today)-Date.parse(latest)<=60*86400000))
 for(const args of active)add(...args)
}
