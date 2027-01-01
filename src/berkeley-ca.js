// The public table supplies both a local date and a UTC instant.
// Never infer a close from the city-wide default alone.
const path='/doing-business/working-city/bid-proposal-opportunities'
const url='https://berkeleyca.gov'+path
const zone='America/Los_Angeles'
const check=ok=>{if(!ok)throw Error('layout')}
const iso=/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/
const spec=/^\d\d-\d{5}-[A-Z]$/
const slug=/^[a-z0-9]+(?:-[a-z0-9]+)*$/
const city='City of Berkeley, CA'
function wall(stamp){
 check(iso.test(stamp)&&Number.isFinite(Date.parse(stamp))&&new Date(stamp).toISOString()===stamp.slice(0,-1)+'.000Z')
 return new Date(stamp).toLocaleString('sv-SE',{timeZone:zone})
}
export function berkeleyReceipt(i){
 if(i.buyer!==city||i.state!=='CA'||!spec.test(i.id)||i.close!=='2:00 PM'||!i.href?.startsWith(url+'/')||
    !slug.test(i.href.slice(url.length+1))||!iso.test(i.rev))return
 try{if(wall(i.rev)===i.due+' 14:00:00')return Date.parse(i.rev)}catch{}
}
export function berkeleyCA(b,html,add,at,day,clean,publishable){
 check(b.key==='berkeleyca'&&b.state==='CA'&&b.url===url&&b.name===city&&b.limited===true&&!b.site&&!b.fips)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&page.split(/<table\b/i).length===2&&
  page.includes('<title>Bid &amp; Proposal Opportunities | City of Berkeley</title>')&&
  page.includes('<link rel="canonical" href="'+url+'" />')&&page.split('rel="canonical"').length===2&&
  page.includes('<p class="lead">View open opportunities to work with the City of Berkeley in the list below. All bids and proposals close at 2:00 pm on the date specified.'))
 const table=page.split('<table class="hover stack"> <thead> <tr> ')
 check(table.length===2)
 const body=table[1].split(' </tr> </thead> <tbody> ')
 check(body.length===2&&clean(body[0])==='Name Spec # Due Posted')
 const parts=body[1].split(' </tbody> </table>')
 check(parts.length===2)
 const rows=parts[0].split('</tr> ')
 check(rows.length<=100&&rows.at(-1).endsWith('</tr>')&&page.split('href="'+path+'/').length===rows.length+1)
 rows[rows.length-1]=rows.at(-1).slice(0,-5)
 const ids=new Set(),links=new Set(),today=new Date(at).toLocaleDateString('sv-SE',{timeZone:zone})
 function date(cell,field){
  const prefix='<td class="co-'+field+' views-field views-field-field-'+field+'" headers="view-field-'+field+'-table-column"> '
  check(cell.startsWith(prefix))
  const m=/^<time datetime="([^"]+)">(\d\d\/\d\d\/20\d\d)<\/time>$/.exec(cell.slice(prefix.length))
  check(m)
  const d=day(m[2]),local=wall(m[1])
  check(d&&d===local.slice(0,10)&&(field!=='due-date'||local.endsWith(' 14:00:00')))
  return [d,m[1]]
 }
 for(const row of rows){
  const cells=row.split(' </td> ')
  check(cells.length===5&&cells.pop()==='')
  const a=/^<tr> <td class="co-name views-field views-field-title is-active" headers="view-title-table-column"> <a href="([^"]+)" hreflang="en">([^<>]+)<\/a>$/.exec(cells[0])
  const id=/^<td class="co-spec-number views-field views-field-field-spec-number" headers="view-field-spec-number-table-column"> (\d\d-\d{5}-[A-Z])$/.exec(cells[1])?.[1]
  check(id&&a&&a[1].startsWith(path+'/')&&a[1].length<215&&slug.test(a[1].slice(path.length+1))&&!ids.has(id)&&!links.has(a[1]))
  ids.add(id);links.add(a[1])
  const title=clean(a[2])
  check(publishable(title)&&/^[A-Za-z0-9][A-Za-z0-9 .,'’&()#:/-]{2,144}$/.test(title)&&
   !/withdraw|cancel|closed|award|postpon|suspend|draft|\bRFI\b|&[#\w]+;/i.test(title+' '+a[1]))
  // Drupal can truncate a route, drop initial stop words or add a
  // numeric suffix. Reject a link belonging to a different subject.
  const base=title.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^on-/,'')
  const stem=a[1].slice(path.length+1).replace(/-\d+$/,'')
  check([base,base.replace(/-(?:for|of)(?=-)/g,'')].some(value=>
   value===a[1].slice(path.length+1)||value===stem||stem.length>=24&&value.startsWith(stem+'-')))
  const [due,stamp]=date(cells[2],'due-date'),[posted]=date(cells[3],'post-date')
  check(posted<=today&&posted<=due&&Date.parse(due)-Date.parse(today)<=366*86400000)
  if(due>=today)add(id,title,due,a[1],city,posted,stamp,'2:00 PM','CA')
 }
}
