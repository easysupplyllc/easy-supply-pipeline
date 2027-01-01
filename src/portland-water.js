import {easternCutoff} from '../public/cutoff.js'

// First visible page only. No infinite-scroll requests, attachments,
// questions deadlines or conference times are used as bid receipts.
const site='https://www.pwd.org/bids-rfps/'
const prefix='https://www.pwd.org/construction-bids/'
const buyer='Portland Water District, ME'
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
const slug=/^[a-z0-9]+(?:-[a-z0-9]+)*\/$/
function instant(due,close,zone){
 const m=/^([1-9]|1[012]):([0-5]\d) ([AP])M$/.exec(close)
 if(!m||!['EST','EDT'].includes(zone))return null
 const h=String(+m[1]%12+(m[3]==='P'?12:0)).padStart(2,'0')
 return easternCutoff(due+'T'+h+':'+m[2]+(zone==='EST'?'-05:00':'-04:00'))
}
export function waterReceipt(i){
 if(i.buyer===buyer&&i.state==='ME'&&/^PWD-[1-9]\d{3,8}$/.test(i.id)&&i.href?.startsWith(prefix)&&
   slug.test(i.href.slice(prefix.length))&&i.id!=='PWD-12136')return instant(i.due,i.close,i.rev)
}
export function portlandWater(b,html,add,at,day,clean,publishable){
 check(b.key==='pwdme'&&b.url===site&&b.state==='ME'&&b.name===buyer&&b.limited===true&&!b.site&&!b.fips)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&page.includes('<title>Bid Opportunities - Portland Water District</title>')&&
  page.includes('<link rel="canonical" href="'+site+'" />')&&page.split('rel="canonical"').length===2&&
  !/<(?:template|base)\b/i.test(page))
 const lists=page.split('<ul class="kb-query-grid-wrap" data-item-selector="kb-query-item">')
 check(lists.length===2&&lists[1].includes('</ul>'))
 const body=lists[1].split('</ul>')[0].trim(),parts=body.split('</li>')
 check(parts.pop()===''&&parts.length===10&&page.split('href="'+prefix).length===11)
 const ids=new Set(),links=new Set(),today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 for(const part of parts){
  const row=part.trim()
  const post=/^<li class="kb-query-item kb-query-block-post post-([1-9]\d{3,8}) construction_bids type-construction_bids status-publish hentry bid_types-[a-z-]+ bid_tags-[a-z-]+">/.exec(row)
  const link=/<a href="([^"<>]+)" class="kb-advanced-heading-link [^"<>]+"><p class="[^"<>]+" data-kb-block="[^"<>]+">([^<>]+)<\/p><\/a>/.exec(row)
  const status=/<div class="[^"<>]+ bid-status">(open|closed)<\/div>/.exec(row)?.[1]
  check(post&&link&&status&&!/<(?:li|ul)\b|\bhidden\b|\bstyle=|display:none/i.test(row.slice(4))&&
   row.split(/<a\b/i).length===2&&row.split(' bid-status').length===2&&row.split('Due Date').length===2&&
   link[1].startsWith(prefix)&&link[1].length<220&&slug.test(link[1].slice(prefix.length))&&
   !ids.has(post[1])&&!links.has(link[1]))
  ids.add(post[1]);links.add(link[1])
  if(status==='closed')continue
  const title=clean(link[2])
  check(publishable(title)&&/^[A-Za-z0-9][A-Za-z0-9 .,'’&()#:/-]{2,144}$/.test(title)&&
   !/cancel|withdraw|award|closed|suspend|postpon|\bRFI\b|draft|&[#\w]+;/i.test(title+' '+link[1]))
  const stem=title.toLowerCase().replace(/[^a-z0-9]+/g,'-').split('-').filter(Boolean).slice(0,2).join('-')
  check((link[1].slice(prefix.length,-1)+'-').startsWith(stem+'-'))
  const text=clean(row)
  check(text.startsWith(title+' open Due Date ')&&text.includes(' Prebid Conference ')&&text.includes(' Time Remaining '))
  const m=/^([A-Z][a-z]+) (\d{1,2}), (20\d\d) at ([1-9]|1[012])(?::([0-5]\d))?([AP]M) (E[DS]T) Questions Due /.exec(text.slice((title+' open Due Date ').length))
  check(m)
  const due=day((months.indexOf(m[1])+1)+'/'+m[2]+'/'+m[3]),clock=m[4]+':'+(m[5]||'00')+' '+m[6]
  const end=instant(due,clock,m[7])
  check(due&&end&&Date.parse(due)-Date.parse(today)<=366*86400000)
  if(end<=Date.parse(at))continue
  check(!text.includes('Due date has passed'))
  // The Sebago listing and published project manual disagree. Never
  // propagate its listing date as verified or infer a date from the ID.
  if(post[1]==='12136'||link[1]===prefix+'sebago-lake-water-treatment-facility-operational-optimization/'){
   add('PWD-'+post[1],'Check date · '+title,null,link[1],buyer,null,'','',b.state)
  }else add('PWD-'+post[1],title,due,link[1],buyer,null,m[7],clock,b.state)
 }
}
