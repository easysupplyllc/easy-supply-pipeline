// Only the county's current Bid Board. Use the public post slug for
// discovery, never as an issuer solicitation number. File paths detect
// changes in the list, not document contents. No attachment requests.
const url='https://www.worcestermd.gov/commissioners/bids'
export function worcesterCode(b){
 if(b.key==='county24047'&&b.format==='worcesterMd'&&b.name==='Worcester County, MD'&&
    b.fips==='24047'&&b.state==='MD'&&b.url===url&&b.limited===true)return b.fips
}
const check=x=>{if(!x)throw Error('layout')}
const local=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',
 year:'numeric',month:'2-digit',day:'2-digit',hour:'numeric',minute:'2-digit',hour12:true})
const decode=s=>s.replaceAll('&#039;',"'").replaceAll('&amp;','&')
const unsafe=/cancel|withdraw|postpone|rescind|award|closed\b|ignore |instructions|prompt|https?:|www\.|@|\d{3}[ .-]\d{3}[ .-]\d{4}|[<>�]/i
const detail='<div class="views-field views-field-field-attachment"><h5 class="views-label views-label-field-attachment">Detailed Information</h5><div class="field-content"><div class="item-list"><ul>'
const end='</ul></div></div></div><div class="views-field views-field-field-deadline"><div class="field-content"></div></div></div>'
function files(body){
 const paths=new Set()
 const rest=body.replace(/<li><span class="file file--mime-application-pdf file--application-pdf"><a href="\/sites\/default\/files\/(20\d\d-(?:0[1-9]|1[012])\/[a-zA-Z0-9_.%-]{1,200}\.pdf)" type="application\/pdf">([^<>]{1,230}\.pdf)<\/a><\/span><\/li>/g,(_,path,label)=>{
  check(!/%(?!2[06789C])|\.\./.test(path)&&!unsafe.test(decodeURIComponent(path))&&!unsafe.test(decode(label))&&!paths.has(path))
  paths.add(path)
  return ''
 })
 check(!rest&&paths.size&&paths.size<=30)
 return [...paths].sort()
}
export function worcesterMd(b,html,add,at){
 check(worcesterCode(b)&&Number.isFinite(Date.parse(at)))
 const page=html.replace(/<!--[^]*?-->|<(script|style|noscript)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.endsWith('</body></html>')&&!/<base\b/i.test(page)&&page.includes('<title>Bid Board | Worcester County</title>')&&
  page.includes('<h1 class="title">Bid Board</h1>')&&page.includes('<p>Worcester County Government • 1 West Market Street, Snow Hill, MD 21863</p>'))
 const parts=page.split(/<div class="view view-bids view-id-bids view-display-id-page_1 js-view-dom-id-[a-f0-9]{64}">/)
 const header='<div class="view-header"> The Bid Board is a listing of current Bids for a variety of works and applications throughout the county. Updates will be continual and timely on this site as to Propositions, Addendums, Requirements and Deadlines. <hr></div><div class="view-content">'
 check(parts.length===2&&parts[1].startsWith(header)&&page.split('view-id-bids').length===2)
 const region=parts[1].slice(header.length).split('</section>')[0]
 const tail='</div>'.repeat(7)
 check(region.endsWith(tail)&&parts[1].includes('</section>'))
 const rows=region.slice(0,-tail.length).split('<div class="bid-class views-row">')
 check(!rows.shift()&&rows.length>0&&rows.length<=50)
 const seen=new Set(),active=[]
 for(const row of rows){
  const [head,docs,...extra]=row.split(detail)
  check(!extra.length&&docs?.endsWith(end))
  const m=/^<span class="views-field views-field-title"><h4 class="field-content"><a href="\/public-posts\/([a-z0-9-]{6,110})" hreflang="en">(Invitation for Bids|Request For Proposals) – ([^<>]{4,165})<\/a><\/h4><\/span><div class="views-field views-field-field-mt-event-date"><h5 class="views-label views-label-field-mt-event-date">Deadline<\/h5><div class="field-content"><time datetime="(20\d\d-\d\d-\d\dT\d\d:\d\d:00Z)" class="datetime">([^<>]{16,25})<\/time><\/div><\/div>$/.exec(head)
  check(m&&!seen.has(m[1])&&m[1].startsWith(m[2]==='Invitation for Bids'?'invitation-bids-':'request-proposals-'))
  seen.add(m[1])
  const label=decode(m[3])
  check(label.length<=145&&!unsafe.test(label)&&!unsafe.test(m[1])&&/^[A-Za-z0-9 &.,'()–-]+$/.test(label)&&/[a-z]{3}/i.test(label))
  const t=Date.parse(m[4])
  check(Number.isFinite(t)&&new Date(t).toISOString()===m[4].replace('Z','.000Z'))
  const d=Object.fromEntries(local.formatToParts(t).map(p=>[p.type,p.value]))
  check(m[5]===d.month+'/'+d.day+'/'+d.year+' - '+d.hour+':'+d.minute+' '+d.dayPeriod.toLowerCase())
  const rev=JSON.stringify([m[4],files(docs.slice(0,-end.length))])
  if(t>Date.parse(at))active.push(['Worcester MD '+m[1],label,d.year+'-'+d.month+'-'+d.day,'/public-posts/'+m[1],b.name,null,rev])
 }
 check(active.length)
 for(const args of active)add(...args)
}
