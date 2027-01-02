// OMU is a separate public utility, not City Purchasing or a state feed.
// Only use the active table. Both links must identify the printed event.
const site='https://omu.org/bid-requests/'
const buyer='Owensboro Municipal Utilities'
const check=ok=>{if(!ok)throw Error('layout')}
export function owensboro(b,html,add,at,day,clean,publishable){
 check(b.key==='omuky'&&b.url===site&&b.name===buyer&&b.state==='KY'&&b.limited===true&&!b.site&&!b.fips)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b|rel="next"/i.test(page)&&
  page.includes('<title>Bid Requests &#8211; Owensboro Municipal Utilities</title>')&&
  page.includes('<link rel="canonical" href="'+site+'" />')&&page.split(/<table\b/i).length===2)
 const header='<table id="bid-requests" class="tablesorter"><caption>Active Bids</caption><thead><tr>'+
  '<th>ID</th><th>Title</th><th>Posted</th><th>Deadline</th></tr></thead><tbody>'
 const grid=page.split(header)
 check(grid.length===2)
 const body=grid[1].split('</tbody></table>')
 check(body.length===2)
 const rows=body[0].trim().split('</tr>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=100&&Number.isFinite(Date.parse(at)))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const seen=new Map()
 for(const raw of rows){
  const m=/^<tr><td class="nowrap"><a href="([^"<>]+)">(\d\d-\d\d-\d{3})<\/a><\/td><td><a href="\1">([^<>]+)<\/a><\/td><td class="nowrap">(\d\d-\d\d-20\d\d)<\/td><td class="nowrap">(\d\d-\d\d-20\d\d)<\/td>$/.exec(raw.trim())
  check(m)
  const [,href,id,text,post,end]=m
  const label=clean(text),posted=day(post.replaceAll('-','/')),due=day(end.replaceAll('-','/'))
  check(href==='https://omu.org/bid-request/'+id+'/'&&publishable(label)&&label.length<=145&&
   !/cancel|withdraw|postpon|\b(?:closed|award(?:ed)?|results|RFI)\b/i.test(label)&&
   [...label.matchAll(/\b\d\d-\d\d-\d{3}\b/g)].every(x=>x[0]===id)&&
   posted&&due&&posted<=today&&due>=posted&&Date.parse(due)-Date.parse(today)<=366*86400000)
  const item=[id,label,due,href,buyer,posted,'','',b.state]
  check(!seen.has(id)||JSON.stringify(seen.get(id))===JSON.stringify(item))
  seen.set(id,item)
 }
 // No clock on the board. Never infer a receipt time from the ID or date.
 for(const item of seen.values())if(item[2]>=today)add(...item)
}
