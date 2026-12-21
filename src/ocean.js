import {classify,eastern} from './markets.js'
// Active purchasing notices only. One notice can advertise several bids.
// Neither the notice end date nor the public opening establishes a deadline.
export const oceanUrl='https://www.co.ocean.nj.us/frmPublicNotices.aspx'
export function oceanCode(b){
 if(b.key==='county34029'&&b.format==='ocean'&&b.url===oceanUrl&&b.state==='NJ'&&
    b.fips==='34029'&&b.name==='Ocean County, NJ'&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
export function openingDay(value){
 const m=/^([A-Z]+) ([1-9]|[12]\d|3[01]), (20\d\d)$/.exec(value)
 check(m)
 const month='JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER'.split(' ').indexOf(m[1])
 const date=new Date(Date.UTC(+m[3],month,+m[2]))
 check(month===date.getUTCMonth())
 return date.toISOString().slice(0,10)
}
export function oceanNotices(html){
 check(/<title>\s*Public Notices \| Ocean County Government\s*<\/title>/.test(html)&&
  html.includes('action="./frmPublicNotices.aspx"')&&html.includes("id='accordion1'"))
 const filters=html.match(/<input id="BodyPlaceHolder_radType(?:Active|Archive)"[^>]*>/g)||[]
 check(filters.length===2&&filters[0].includes('id="BodyPlaceHolder_radTypeActive"')&&filters[0].includes('value="radTypeActive" checked="checked"')&&
  filters[1].includes('id="BodyPlaceHolder_radTypeArchive"')&&filters[1].includes('value="radTypeArchive"')&&!filters[1].includes('checked'))
 const panels=html.split("<div class='panel panel-default'>").slice(1).filter(s=>s.includes('>Purchasing</a>'))
 check(panels.length===1)
 const body=panels[0].match(/>Purchasing<\/a><\/div><div class='panel-collapse collapse' [^>]+><div class='panel-body'>([^]*?)<\/div><\/div><\/div>/)?.[1]
 check(body&&body.length<50000)
 const link=/<span class='glyphicon glyphicon-file'><\/span>&nbsp;<a target=_blank href=frmPubNoticeDetail\.aspx\?ID=([A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12})>([^<>]{1,180})<\/a><br\/>/g
 const ids=new Set(),rows=[]
 check(!body.replace(link,'').trim())
 for(const [,id,title] of body.matchAll(link)){
  check(!ids.has(id))
  ids.add(id)
  if(['NOTICE REGARDING ONLINE PUBLIC NOTICES','NOTICE OF INTENT TO AWARD CONTRACT'].includes(title))continue
  const prefix='NOTICE TO BIDDERS - OPENING '
  check(title.startsWith(prefix))
  rows.push({id,title,opening:openingDay(title.slice(prefix.length)),href:new URL('frmPubNoticeDetail.aspx?ID='+id,oceanUrl).href})
 }
 check(rows.length&&rows.length<=100)
 return rows
}
export function ocean(b,html,add){
 check(oceanCode(b))
 for(const {id,opening,href} of oceanNotices(html))
  add('OC-'+id,'Bid notice · Opening '+opening+' · Check individual listings',null,href,b.name,null,'Opening '+opening)
}

function requireDetail(ok){if(!ok)throw Error('Review county notice')}
function subjects(raw){
 const numbered=raw.startsWith(':<br/><br/>')
 const parts=numbered?raw.slice(11).split('<br/>'):[raw]
 requireDetail(parts.length<=60)
 return parts.map((s,i)=>{
  if(numbered){
   const n=s.match(/^([1-9]\d?)\.\s+/)
   requireDetail(n&&+n[1]===i+1)
   s=s.slice(n[0].length)
  }
  const title=s.replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
  requireDetail(title.length>0&&title.length<=145&&!/[<>@\u0000-\u001f\u202a-\u202e\u2066-\u2069]|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|&[a-z]+;|\bcontact\b|\d{3}\)?[ .-]*\d{3}[ .-]*\d{4}|&#|cancel|postpone|withdraw|rescinded|addendum/i.test(title))
  return {title,groups:classify(title)}
 })
}
export function noticeDetail(html,pending){
 requireDetail((html.match(/<title\b/gi)||[]).length===1&&!/\b(?:cancel|withdraw|postpone|rescind|addend|amend)|\uFFFD/i.test(html))
 const forms=[...html.matchAll(/<form\b[^>]*>/gi)]
 const id=forms[0]?.[0].match(/^<form method="post" action="\.\/frmPubNoticeDetail\.aspx\?ID=([A-F0-9-]+)" id="form2">$/)?.[1]
 const row=pending.get(id)
 requireDetail(forms.length===1&&row&&/<title>\s*Public Notice \| Ocean County Government\s*<\/title>/.test(html))
 requireDetail(html.includes("<h3 class='notice-detail-title'>"+row.title+"</h3>")&&
  html.split('notice-detail-title').length===2&&html.split('NOTICE IS HEREBY GIVEN').length===2)
 const m=html.match(/<td>(?:Notice to Bidders<br\/>)?NOTICE IS HEREBY GIVEN that sealed bids for the furnishing and delivery of(.{1,9500}?)for the County of Ocean, will be received by (?:the Purchasing Agent of the County of Ocean|the County of Ocean at the Administration Building, 101 Hooper Avenue, Toms River, New Jersey) on ([A-Za-z]+), ([A-Za-z]+ \d{1,2}, 20\d\d) at (1[0-2]|[1-9]):([0-5]\d) ([ap])\.?m\.?, prevailing time\.\s*<br\/>/)
 requireDetail(m&&openingDay(m[3].toUpperCase())===row.opening&&
  'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')[new Date(row.opening).getUTCDay()]===m[2])
 const numbered=m[1].startsWith(':')
 requireDetail(numbered?m[1].endsWith('<br/><br/>')&&m[1].startsWith(':<br/><br/>'):/^ [^<>]+ $/.test(m[1]))
 const lines=subjects(numbered?m[1].slice(0,-10):m[1])
 return {id,href:row.href,opening:row.opening+' '+m[4]+':'+m[5]+' '+m[6]+'m prevailing',due:null,lines}
}

// One extra same-origin request per scheduled index. Directory hints only.
// Keep a single identity per notice even when a single page lists many bids.
// Drop hints when the active link or opening changes, and after two days.
export async function sampleOcean(html,rows,prior,at,read){
 const active=oceanNotices(html)
 const today=eastern(at).slice(0,10)
 const samples={}
 const candidates=active.filter(r=>r.opening>=today)
 for(const r of candidates){
  const last=prior?.[r.id]
  if(last?.opening===r.opening&&last.at<at){
   samples[r.id]=Date.parse(at)-Date.parse(last.at)<48*3600000?last:{at:last.at,opening:r.opening}
  }
 }
 candidates.sort((a,b)=>(samples[a.id]?.at||'').localeCompare(samples[b.id]?.at||'')||
  a.opening.localeCompare(b.opening)||a.id.localeCompare(b.id))
 const next=candidates[0]
 let status='no eligible opening'
 if(next){
  const sample=samples[next.id]={at,opening:next.opening}
  const detail=await read(next.href,samples)
  status='verify detail'
  // A changed notice layout cannot erase the directory index or mark an
  // old subject current. Transport and access failures propagate normally.
  try{
   const {lines}=noticeDetail(detail,new Map([[next.id,next]]))
   const matches=lines.filter(x=>x.groups.length)
   const first=matches[0]||lines[0]
   // Publish only a compact preview, never a clipped procurement description.
   const prefix='Opening '+next.opening+' · Sample '+at.slice(0,10)+' UTC · '
   const suffix=lines.length>1?' (1 of '+lines.length+')':''
   const short=first.title.length+prefix.length+suffix.length<=170?first.title:
    first.groups[0]||'Check listing'
   sample.preview=prefix+short+suffix
   sample.group=first.groups[0]
   status='sampled'
  }catch(e){
   if(!['layout','Review county notice'].includes(e.message))throw e
  }
 }
 let displayed=0,fit=0
 for(const row of rows){
  const sample=samples[row.id.slice(3)]
  if(!sample?.preview)continue
  row.directoryTitle=sample.preview
  if(sample.group){row.groups=[sample.group];fit++}
  displayed++
 }
 return {samples,subjectReview:{status,eligible:candidates.length,displayed,fit}}
}
