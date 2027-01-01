// City calendar's advertised JSON alternate, first ten events only.
// An opening, conference or calendar clock alone is never a receipt date.
const root='https://events.miamibeachfl.gov/'
const api=root+'wp-json/tribe/events/v1/events/'
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',dateStyle:'short',timeStyle:'medium'})
const stamp=/^20\d\d-\d\d-\d\d \d\d:\d\d:\d\d$/
function eastern(utc){
 check(stamp.test(utc))
 const d=new Date(utc.replace(' ','T')+'Z')
 check(Number.isFinite(+d)&&d.toISOString().slice(0,19).replace('T',' ')===utc)
 return local.format(d)
}
const receipt=/Electronic responses will be received through Bidnet(?: Direct)? until <strong>(1[012]|[1-9]):([0-5]\d) ([AP])\.?M\.?(?: ET)? on ([A-Za-z]+) (\d\d?), (20\d\d)\.\s*<\/strong>/i
const stop=/cancel|withdraw|rescind|postpon|retract|supersed|\b(?:closed|extended|rescheduled|revised deadline|awarded)\b|[\u202a-\u202e\u2066-\u2069�]/i
export function miamiBeach(b,body,add,at,day,clean,publishable,summaries){
 check(b.key==='miamibeach'&&b.format==='beachCalendar'&&b.state==='FL'&&b.limited===true&&
  b.url===api+'?categories=procurement-bids'&&b.name==='City of Miami Beach'&&!b.fips)
 let data
 try{data=JSON.parse(body)}catch{throw Error('layout')}
 const today=local.format(new Date(at)).slice(0,10)
 check(Array.isArray(data?.events)&&Number.isSafeInteger(data.total)&&data.total>0&&
  data.total_pages===Math.ceil(data.total/10)&&data.events.length===Math.min(10,data.total)&&
  typeof data.rest_url==='string'&&data.rest_url.startsWith(api+'?page=1&per_page=10&start_date=')&&data.rest_url.endsWith('&status=publish'))
 const seen=new Set(),ids=new Set()
 let last='',accepted=0
 for(const e of data.events){
  check(Number.isSafeInteger(e?.id)&&e.id>0&&e.status==='publish'&&e.all_day===false&&e.hide_from_listings===false&&
   e.global_id==='events.miamibeachfl.gov?id='+e.id&&e.rest_url===api+e.id&&!seen.has(e.id)&&
   Array.isArray(e.categories)&&e.categories.length===1&&e.categories[0]?.slug==='procurement-bids'&&e.categories[0].id===660&&
   e.timezone==='America/New_York'&&e.start_date===eastern(e.utc_start_date)&&e.start_date>=last&&
   e.date===eastern(e.date_utc)&&e.modified===eastern(e.modified_utc)&&e.modified>=e.date&&e.modified.slice(0,10)<=today)
  seen.add(e.id)
  last=e.start_date
  check(typeof e.title==='string'&&e.title.length<=220&&publishable(e.title)&&!/[\u0000-\u001f\u007f]/.test(e.title)&&
   /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(e.slug)&&e.slug===e.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'')&&
   e.url===root+'event/'+e.slug+'/'&&!stop.test(e.title))
  if(/^Pre-(Bid|Proposal) (Conference|Meeting)\b/i.test(e.title))continue
  const m=/^(?:Bid Opening[ -](?:Invitation To Bid \()?|Proposal Due [Dd]ate |Responses Due for )(ITB|RFQ|RFP) (20\d\d-\d{3}-[A-Z]{2})(?:(?:,? |-)(.+))?$/.exec(clean(e.title))
  check(m&&e.title.match(/20\d\d-\d{3}-[A-Z]{2}/gi)?.length===1&&!ids.has(m[2])&&typeof e.description==='string'&&e.description.length<32000&&
   !stop.test(e.description)&&!/<(?:script|style|template|del|s|strike)\b|<!--|\bhidden\b|display\s*:\s*none/i.test(e.description))
  ids.add(m[2])
  const text=clean(e.description)
  check(!stop.test(text)&&(text.match(/\buntil\b/gi)||[]).length===1&&(text.match(/\bbe received\b/gi)||[]).length===1&&
   (text.match(/20\d\d-\d{3}-[A-Z]{2}/gi)||[]).every(code=>code===m[2]))
  check([...text.matchAll(/\b(ITB|RFQ|RFP)\)? (?:No\. )?20\d\d-\d{3}-[A-Z]{2}/gi)].every(x=>x[1]===m[1]))
  const r=receipt.exec(e.description)
  check(r&&r.index<1200&&e.description.slice(0,r.index).endsWith('>')&&
   !/\b(?:deadline|instead|no longer|do not|not be received)\b/i.test(text))
  const due=day((months.indexOf(r[4])+1)+'/'+r[5]+'/'+r[6])
  const period=r[3].toUpperCase(),hour=Number(r[1])%12+(period==='P'?12:0)
  check(due&&due+' '+String(hour).padStart(2,'0')+':'+r[2]+':00'===e.start_date&&
   Date.parse(due)-Date.parse(today)<=366*86400000&&e.date<=e.start_date)
  // A generic response heading needs the same numbered RFQ and a
  // separate subject in the issuer's first two paragraphs.
  const prefix='REQUEST FOR QUALIFICATIONS (RFQ) No. '+m[2]+' '
  const label=m[3]||(m[1]==='RFQ'&&text.startsWith(prefix)&&text.includes(' Miami Beach, Florida ')?text.slice(prefix.length).split(' Miami Beach, Florida ')[0]:'')
  check(label.length>=4&&label.length<=140&&publishable(label)&&/^[A-Za-z0-9][A-Za-z0-9 &.,'()\/-]+$/.test(label)&&
   !/\b(?:award|RFI|sole source|addendum|amendment|draft)\b/i.test(label))
  if(due<today)continue
  const id=m[1]+' '+m[2],close=r[1]+':'+r[2]+' '+period+'M'
  summaries?.set(id,JSON.stringify([e.id,e.modified_utc,e.description]))
  add(id,label,due,e.url,b.name,null,close,close)
  accepted++
 }
 check(accepted)
}
