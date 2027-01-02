// Public OSP goods/services list only. Never follow embedded notices,
// supplier portal links or contact instructions. Keep the OSP reference
// distinct from the optional SWIFT event and version.
const url='https://osp.admin.mn.gov/GS-auto'
const referral='https://mn.gov/admin/osp/vendors/solicitations-and-contract-opportunities/goods-and-services-solicitation-opportunities/'
const central=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',
 day:'numeric',hour:'numeric',minute:'2-digit',hour12:true})
function check(ok){if(!ok)throw Error('layout')}
function stamp(raw,due){
 const match=raw.match(/^<time datetime="(20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(Z|-0[56]:00))" class="datetime">([^<>]+)<\/time>$/)
 check(match&&due===(match[2]==='Z'))
 const ms=Date.parse(match[1])
 check(Number.isFinite(ms))
 const t=Object.fromEntries(central.formatToParts(ms).map(x=>[x.type,x.value]))
 const date=t.year+'-'+t.month+'-'+t.day.padStart(2,'0')
 const time=t.hour+':'+t.minute+t.dayPeriod.toLowerCase()
 check(match[3]===t.month+'/'+t.day+'/'+t.year.slice(2)+' at '+time)
 if(due)check(new Date(ms).toISOString()===match[1].replace('Z','.000Z')&&match[1].endsWith(':00Z'))
 else check(match[1].startsWith(date+'T'+String(+t.hour%12+(t.dayPeriod==='PM'?12:0)).padStart(2,'0')+':'+t.minute+':'))
 return {date,ms,time}
}
export function minnesota(b,html,add,at){
 check(b.key==='mnosp'&&b.state==='MN'&&b.format==='mnosp'&&b.limited===true&&b.url===url&&
  b.referral===referral&&b.name==='Minnesota OSP · Goods and Services'&&Number.isFinite(Date.parse(at)))
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 const [head,list,...extra]=s.split('<div class="view-content row"> <div class="item-list"> <ul> ')
 check(list&&!extra.length&&s.endsWith('</html>')&&!/<!--|<(?:base|template|script|style)\b|class="(?:pager|pagination)/i.test(s)&&
  head.includes('<title>Goods Services Solicitation Postings Automated | OSP</title>')&&
  head.includes('<link rel="canonical" href="'+url+'" />')&&
  head.includes('<h1>Goods and Services Solicitation Postings</h1>')&&head.includes('action="/GS-auto" method="get"'))
 const end=list.indexOf(' </ul> </div> </div> <div class="view-footer">')
 check(end>0)
 const rows=list.slice(0,end).split('</li>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=200)
 for(const token of ['REFERENCE NUMBER:','views-field-field-due-date"','views-field-title"','views-field-created"'])
  check(s.split(token).length===rows.length+1)
 const refs=new Set(),events=new Set(),active=[]
 for(const raw of rows){
  let row=raw.trim()
  check(row.startsWith('<li>')&&!/<li\b/i.test(row.slice(4)))
  row=row.slice(4)
  function field(key,label,tag='span'){
   const prefix='<'+tag+' class="views-field views-field-'+key+'"><strong class="views-label views-label-'+key+'">'+label+': </strong><span class="field-content">'
   const suffix='</span></'+tag+'>'
   const i=row.indexOf(suffix)
   check(row.startsWith(prefix)&&i>prefix.length)
   const value=row.slice(prefix.length,i).trim()
   row=row.slice(i+suffix.length).replace(/^<br>/,'')
   return value
  }
  const ref=field('field-solicitation-number','REFERENCE NUMBER')
  check(/^\d{5,6}$/.test(ref)&&!refs.has(ref))
  refs.add(ref)
  const agency=field('field-agency-name','Purchasing Agency')
  let version=''
  if(row.startsWith('<span class="views-field views-field-field-swift-event-id">')){
   const id=field('field-swift-event-id','Solicitation Number')
   const v=field('field-solicitation-event-version','Solicitation Event Version')
   // A struck or hidden event reference cannot corroborate SWIFT.
   // The text and ID must be the content of the same visible strong tag.
   check(!/<(?:del|strike|s)\b|<[^>]+(?:\shidden(?:[\s=>])|\saria-hidden\s*=\s*["']?true|display\s*:\s*none|visibility\s*:\s*hidden|line-through)/i.test(row))
   const proof=[...row.matchAll(/<strong\b[^>]*>[^<>]*?search for Event ID (\d+)\.<\/strong>/g)]
   check(/^2000\d{6}$/.test(id)&&!events.has(id)&&/^[1-9]\d{0,2}$/.test(v)&&proof.length===1&&proof[0][1]===id&&row.split('search for Event ID').length===2)
   events.add(id)
   version='SWIFT '+id+' v'+v
  }else{
   check(!row.includes('search for Event ID')&&!row.includes('views-field-field-swift-event-id'))
   if(row.startsWith('<span class="views-field views-field-field-reference">')){
    version=field('field-reference','Solicitation Number')
    check(/^[A-Z0-9-]{2,25}$/.test(version)&&!/[0-9]{9}/.test(version))
   }
  }
  const label=field('title','Title')
  check(agency&&label&&agency.length<=110&&label.length<=135&&!/[<>]|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]?\d{3}[ .-]?\d{4}|\S@\S|&#(?!39;|8217;)/i.test(agency+' '+label))
  if(row.startsWith('<div class="views-field views-field-views-conditional-field-4">'))
   check(/^NASPO ValuePoint Participating (States|Entities)$/.test(field('views-conditional-field-4','Contract Available to','div')))
  const due=stamp(field('field-due-date','Response to this solicitation is due no later than'),true)
  const i=row.indexOf('<span class="views-field views-field-created">')
  check(i>0&&!row.slice(0,i).includes('views-field-field-solicitation-number'))
  row=row.slice(i)
  const posted=stamp(field('created','Date This Solicitation Was Posted'),false)
  if(row.startsWith('<div class="views-field views-field-nothing-3">'))check(/^\d{8}(?:, \d{8}){0,50}$/.test(field('nothing-3','Category Codes','div')))
  check(row==='<div class="views-field views-field-nothing"><span class="field-content"><br><hr><br></span></div>'&&
   posted.ms<=due.ms&&posted.ms<=Date.parse(at))
  const text=raw.replace(/<[^>]+>|&nbsp;/gi,' ').replace(/\s+/g,' ')
  if(due.ms<=Date.parse(at)||/\b(?:sole[- ]source|single[- ]source|not a (?:request|solicitation)|notice only|cancelled|canceled|withdrawn|intent to award|request for information|RFI)\b/i.test(text))continue
  if(!version.startsWith('SWIFT ')&&!/\b(?:RFB|RFP|RFQ|request for (?:bids?|proposals?|quotes?)|submission of proposals)\b/i.test(text))continue
  active.push(['MN OSP '+ref,label,due.date,url,agency,posted.date,[version,due.time+' Central'].filter(Boolean).join(' · '),due.time])
 }
 check(active.length)
 for(const args of active)add(...args)
}
