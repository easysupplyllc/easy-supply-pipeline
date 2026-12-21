// County RFP table only. The county puts current invitations in year
// archive paths too. Use posted/closing dates, never an inferred clock.
// Funding program pages are not procurement notices.
const root='/government/public-notices-and-bids/request-for-proposal/'
export function skagitCode(b){
 if(b.key==='county53057'&&b.fips==='53057'&&b.format==='skagit'&&b.state==='WA'&&
    b.limited===true&&b.name==='Skagit County, WA'&&b.url==='https://www.skagitcountywa.gov'+root)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const header='<tr>'+['Title','Posted Date','Closing Date','Updated'].map(s=>'<th>'+s+'</th>').join('')+'</tr>'
const row=/<tr><td><a href="([^"]{1,400})"(?: (?:title|data-anchor)="[^"<>]*")*>([^<>]+)<\/a><\/td><td>([\d/]+)<\/td><td>([\d/]+)<\/td><td>(<a [^>]+>Results<\/a>)?<\/td><\/tr>/g
export function skagit(b,html,add,at,day){
 check(skagitCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.endsWith('</html>')&&page.includes('<title>Requests for Proposals | Skagit County</title>')&&
  page.includes('<link rel="canonical" href="'+b.url+'" />')&&page.includes('Mount Vernon, WA 98273')&&
  (page.match(/<table\b/gi)||[]).length===1&&(page.match(/<main\b/gi)||[]).length===1&&
  !/<base\b|\bpagination\b|rel=["']next|load more|next page/i.test(page))
 const main=page.match(/<main id="site-content" tabindex="-1">([^]*?)<\/main>/)?.[1]
 check(main&&main.includes('<h1 class="heading main base-heading">Requests for Proposals</h1>'))
 const table=main.match(/<table [^>]*class="table1"[^>]*><tbody>([^]*?)<\/tbody><\/table>/)?.[1]
 check(table&&!/\bhidden\b|display\s*:|visibility\s*:|opacity\s*:/i.test(table))
 const body=table.replace(/<(tr|th|td)(?: (?:style|align|valign|width|height|bgcolor)="[^"<>]*")*>/g,'<$1>')
  .replace(/<\/?(?:p|strong)>/g,'').replace(/> </g,'><')
 const rows=[...body.matchAll(row)]
 check(body.startsWith(header)&&rows.length&&rows.length<=150&&body.replace(row,'')===header)
 const seen=new Set(),active=[]
 let latest=''
 for(const [,path,label,start,end,results] of rows){
  const posted=day(start),due=day(end)
  check(posted&&due&&posted<=due&&/^\d{1,2}\/\d{1,2}\/(?:20)?\d\d$/.test(start)&&
   /^\d{1,2}\/\d{1,2}\/(?:20)?\d\d$/.test(end))
  if(path.startsWith('/services/public-health/community-services/')){
   check(/\b(?:NOFA|Behavioral Health Services)\b/.test(label))
   continue
  }
  const prefix=root+posted.slice(0,4)+'-archive/'
  const slug=path.slice(prefix.length,-1)
  check(path===prefix+slug+'/'&&/^[a-z0-9-]{1,300}$/.test(slug)&&!seen.has(path))
  seen.add(path)
  if(posted<=today&&due>latest)latest=due
  if(due<today||posted>today)continue
  const title=label.replace(/&amp;/g,'&').replace(/&#39;/g,"'").trim()
  check(!results&&title&&title.length<=135&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\b(?:closed|award|RFI|NOFA)\b|&(?:#\w+|\w+);/i.test(title))
  const id='Skagit '+posted.slice(0,4)+' '+slug
  check(id.length<=145&&!active.some(a=>a[0]===id))
  active.push([id,title,due,path,b.name,posted,'Listed close '+due])
 }
 check(seen.size&&(active.length||Date.parse(today)-Date.parse(latest)<=90*86400000))
 for(const args of active)add(...args)
}
