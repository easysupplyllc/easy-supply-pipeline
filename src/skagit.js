// County RFP table only. The county puts current invitations in year
// archive paths too. Use posted/closing dates, never an inferred clock.
// Funding program pages are not procurement notices.
const root='/government/public-notices-and-bids/request-for-proposal/'
export function skagitCode(b){
 if(b.key==='county53057'&&b.fips==='53057'&&b.format==='skagit'&&b.state==='WA'&&
    b.limited===true&&b.name==='Skagit County, WA'&&b.url==='https://www.skagitcountywa.gov'+root)return b.fips
}
// Fixed diagnostic labels only. Never include a failing path, title
// or a partial result in a retained snapshot.
const checks=new Set(['scope','page identity','page structure','heading','table','columns',
 'row structure','dates','funding scope','archive link','duplicate','current results',
 'absolute archive','archive year','closing year archive','archive structure','archive suffix','archive slug',
 'title','identifier','freshness'])
export const skagitReason=value=>checks.has(value)?value:'unclassified'
export class SkagitLayout extends Error{
 constructor(reason){
  super('layout')
  this.check=skagitReason(reason)
 }
}
function check(reason,ok){if(!ok)throw new SkagitLayout(reason)}
const header='<tr>'+['Title','Posted Date','Closing Date','Updated'].map(s=>'<th>'+s+'</th>').join('')+'</tr>'
const row=/<tr><td><a href="([^"]{1,400})"(?: (?:title|data-anchor)="[^"<>]*")*>([^<>]+)<\/a><\/td><td>([\d/]+)<\/td><td>([\d/]+)<\/td><td>(<a [^>]+>Results<\/a>)?<\/td><\/tr>/g
export function skagit(b,html,add,at,day){
 check('scope',skagitCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check('page identity',page.endsWith('</html>')&&page.includes('<title>Requests for Proposals | Skagit County</title>')&&
  page.includes('<link rel="canonical" href="'+b.url+'" />')&&page.includes('Mount Vernon, WA 98273'))
 check('page structure',(page.match(/<table\b/gi)||[]).length===1&&(page.match(/<main\b/gi)||[]).length===1&&
  !/<base\b|\bpagination\b|rel=["']next|load more|next page/i.test(page))
 const main=page.match(/<main id="site-content" tabindex="-1">([^]*?)<\/main>/)?.[1]
 check('heading',main&&main.includes('<h1 class="heading main base-heading">Requests for Proposals</h1>'))
 const table=main.match(/<table [^>]*class="table1"[^>]*><tbody>([^]*?)<\/tbody><\/table>/)?.[1]
 check('table',table&&!/\bhidden\b|display\s*:|visibility\s*:|opacity\s*:/i.test(table))
 const body=table.replace(/<(tr|th|td)(?: (?:style|align|valign|width|height|bgcolor)="[^"<>]*")*>/g,'<$1>')
  .replace(/<\/?(?:p|strong)>/g,'').replace(/> </g,'><')
 const rows=[...body.matchAll(row)]
 check('columns',body.startsWith(header))
 check('row structure',rows.length&&rows.length<=150&&body.replace(row,'')===header)
 const seen=new Set(),identities=new Set(),active=[]
 let latest=''
 for(const [,href,label,start,end,results] of rows){
  const posted=day(start),due=day(end)
  check('dates',posted&&due&&posted<=due&&/^\d{1,2}\/\d{1,2}\/(?:20)?\d\d$/.test(start)&&
   /^\d{1,2}\/\d{1,2}\/(?:20)?\d\d$/.test(end))
  if(href.startsWith('/services/public-health/community-services/')){
   check('funding scope',/\b(?:NOFA|Behavioral Health Services)\b/.test(label))
   continue
  }
  const prefix=root+posted.slice(0,4)+'-archive/'
  // Match only the literal issuer prefix already bound by skagitCode.
  // Validate the raw tail before any URL resolution. Both spellings
  // share a duplicate key, including for retired notices.
  const path=href.startsWith(b.url)?root+href.slice(b.url.length):href
  check('archive link',path.startsWith(root))
  check('archive structure',/^20\d\d-archive\//.test(path.slice(root.length)))
  // A December posting can be filed in the adjacent closing year.
  // Only the archive segment can vary. Keep the posted year in the
  // identifier and reject ambiguous paths even across retired rows.
  const closing=due.slice(0,4)
  const rollover=Number(closing)===Number(posted.slice(0,4))+1&&
   path.startsWith(root+closing+'-archive/')&&/^[a-z0-9-]{1,300}\/$/.test(path.slice(prefix.length))
  check('archive year',path.startsWith(prefix)||rollover)
  check('archive suffix',path.endsWith('/'))
  const slug=path.slice(prefix.length,-1)
  check('archive slug',/^[a-z0-9-]{1,300}$/.test(slug))
  const id='Skagit '+posted.slice(0,4)+' '+slug
  check('duplicate',!seen.has(path)&&!identities.has(id))
  seen.add(path)
  identities.add(id)
  if(posted<=today&&due>latest)latest=due
  if(due<today||posted>today)continue
  const title=label.replace(/&amp;/g,'&').replace(/&#39;/g,"'").trim()
  check('current results',!results)
  check('title',title&&title.length<=135&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\b(?:closed|award|RFI|NOFA)\b|&(?:#\w+|\w+);/i.test(title))
  check('identifier',id.length<=145)
  active.push([id,title,due,path,b.name,posted,'Listed close '+due])
 }
 check('freshness',seen.size&&(active.length||Date.parse(today)-Date.parse(latest)<=90*86400000))
 for(const args of active)add(...args)
}
