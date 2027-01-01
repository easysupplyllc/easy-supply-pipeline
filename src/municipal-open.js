// Baltimore is a county equivalent. Worcester is a municipal sample.
// Neither provides statewide coverage. Detail links are for human review.
const balt='https://cityservices.baltimorecity.gov/suppliers/'
const worc='https://www.worcesterma.gov/finance/purchasing-bids/bids/'
const check=ok=>{if(!ok)throw Error('layout')}
const blocked=/\b(?:withdraw\w*|cancel\w*|closed|awarded|postpon\w*|draft|RFI|intent to award|suspended|rescind\w*|on hold|extended to)\b/i
export function baltimoreCode(b){
 if(b.key==='county24510'&&b.fips==='24510'&&b.name==='City of Baltimore'&&b.state==='MD'&&
    b.format==='baltimore'&&b.url===balt+'bid-opportunities'&&b.limited===true&&!b.site&&
    b.officeScope==='Supplier portal open RFQs only')return b.fips
}
function page(html){
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> | </g,m=>m.trim()).trim()
 check(s.endsWith('</html>')&&!/<template\b/i.test(s))
 return s
}
function collect(b,add,at,day,clean,publishable,summaries){
 check(Number.isFinite(Date.parse(at)))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const ids=new Set(),active=[]
 return {
  row(id,title,date,link,close='',description=''){
   const label=clean(title),due=day(date)
   check(!ids.has(id)&&publishable(label)&&label.length<=145&&!blocked.test(label+' '+clean(description))&&
    !/&(?:#\w+|[a-z]+);/i.test(label)&&due&&Date.parse(due)-Date.parse(today)<=366*86400000)
   ids.add(id)
   if(due<today)return
   if(description)summaries?.set(id,description)
   active.push([id,title,due,link,b.name,null,close,close])
  },
  finish(){
   check(active.length)
   for(const args of active)add(...args)
  }
 }
}
// Only the default, open tab. The two responsive headings, accessible
// link name and RFQ in the route must agree with the visible card.
export function baltimore(b,html,add,at,day,clean,publishable,summaries){
 check(baltimoreCode(b))
 const s=page(html),out=collect(b,add,at,day,clean,publishable,summaries)
 const panel='<div id="panel-current" role="tabpanel" aria-labelledby="tab-current" tabindex="0" class="tab-card">'
 const [head,body,extra]=s.split(panel)
 check(body&&!extra&&s.split('id="panel-current"').length===2&&
  s.split('id="tab-current"').length===2&&s.split(/<base\b/i).length===2&&
  /<base href="\/suppliers\/"(?: b-[a-z0-9]+)? \/>/.test(head)&&
  body.includes('href="https://www.baltimorecity.gov/procurement"'))
 const count=head.match(/id="tab-current" class="[^"]* active" role="tab" aria-selected="true" aria-controls="panel-current" tabindex="0">Open Bids<span class="[^"]+">\(([1-9]\d*)\)<\/span><\/button>/)
 const end='</div></div></div><div class="container-fluid p-0 mx-0"'
 const rows=body.slice(0,body.indexOf(end)).split('<div class="card rounded-3 p20 ')
 check(count&&body.includes(end)&&rows.shift()===''&&rows.length===+count[1]&&rows.length<=100&&
  s.split('href="bid-details/').length===rows.length+1)
 for(const r of rows){
  const card=r.match(/^(?:mb-20)?" style="background:#FAFAFA"><div class="card-body"><div><div class="[^"]+"><h2 class="[^"]+">([^<>]+)<\/h2><span class="status-open-pill [^"]+"><span class="[^"]+"><i class="[^"]+" style="[^"]+"><\/i><\/span><span class="fw-normal">Open<\/span><\/span><h2 class="[^"]+">\1<\/h2><\/div><div class="bid-description [^"]+"><span class="line-clamp-2">([^<>]*)<\/span><\/div>(.*)$/)
  check(card)
  const fields=card[3].split('<div class="d-flex mb-3 fs-18 bid-card-text"><span><strong>')
  check(fields.length===4&&fields[0]===''&&/^Commodity:<\/strong>SC\d{6} - [^<>]+<\/span><\/div>$/.test(fields[1]))
  const code=/^RFQ Number:<\/strong>(RFQ-\d{6})<\/span><\/div>$/.exec(fields[2])
  const date=/^Deadline:<\/strong>(\d\d\/\d\d\/20\d\d)<\/span><\/div><a class="[^"]+" href="bid-details\/(RFQ-\d{6})">View Details<span class="visually-hidden">for ([^<>]+)<\/span><\/a><\/div><\/div><\/div>$/.exec(fields[3])
  check(code&&date&&code[1]===date[2]&&card[1]===date[3])
  out.row(code[1],card[1],date[1],balt+'bid-details/'+code[1],'',JSON.stringify([card[2],clean(fields[1])]))
 }
 out.finish()
}
// Match all three Drupal column identifiers. Reject a machine time
// inconsistent with the visible Eastern day or clock, including DST.
const columns=[['field-bid-posting-bid-number','Bid Number'],['title','Title'],['field-bid-posting-close-date','Close Date']]
const cell=(tag,key)=>'<'+tag+' '+(tag==='th'?'id':'headers')+'="view-'+key+'-table-column" class="views-field views-field-'+key+'"'+(tag==='th'?' scope="col"':'')+'>'
const header='<table class="table table-bordered table-hover cols-3"><thead><tr>'+
 columns.map(([key,label])=>cell('th',key)+label+'</th>').join('')+'</tr></thead><tbody>'
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
export function worcester(b,html,add,at,day,clean,publishable){
 check(b.key==='worcesterma'&&b.name==='City of Worcester'&&b.state==='MA'&&b.format==='worcester'&&
  b.url===worc+'open-bids'&&b.limited===true&&!b.site&&!b.fips)
 const s=page(html),out=collect(b,add,at,day,clean,publishable)
 const parts=s.split(header)
 check(parts.length===2&&!/<base\b/i.test(s)&&parts[0].includes('<title>Open Bids | City of Worcester</title>')&&
  parts[0].includes('view-id-view_bids view-display-id-open_bids_page '))
 const rows=parts[1].split('</tbody></table>')[0].split('</tr>')
 check(parts[1].includes('</tbody></table>')&&rows.pop()===''&&rows.length&&rows.length<=200&&
  s.split('headers="view-field-bid-posting-bid-number-table-column"').length===rows.length+1)
 for(const r of rows){
  const fields=r.slice(4).split('</td>')
  check(r.startsWith('<tr>')&&fields.length===4&&fields[3]===''&&columns.every(([k],i)=>fields[i].startsWith(cell('td',k))))
  const [a,title,time]=columns.map(([k],i)=>fields[i].slice(cell('td',k).length))
  const ref=/^<a href="\/finance\/purchasing-bids\/bids\/([a-z0-9-]+)" hreflang="en">((?:[A-Z]{1,4}-)?\d{4,6}-[A-Z]\d)<\/a>$/.exec(a)
  const t=/^<time datetime="(20\d\d-\d\d-\d\dT\d\d:\d\d:00)Z" class="datetime">(\d\d\/\d\d\/20\d\d) - (\d\d:\d\d [AP]M)<\/time>$/.exec(time)
  check(ref&&ref[1]===ref[2].toLowerCase()&&!/[<>]/.test(title)&&t)
  const d=new Date(t[1]+'Z')
  check(Number.isFinite(+d)&&d.toISOString()===t[1]+'.000Z'&&clock.format(d).replace(/\s+/g,' ')===t[2]+', '+t[3])
  out.row(ref[2],title,t[2],worc+ref[1],t[3]+' ET')
 }
 out.finish()
}
