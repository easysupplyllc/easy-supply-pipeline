// Offline only. Supply the active index followed by public notice captures.
// Never follow links, interpret a line as a distinct solicitation, or release work.
import {readFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {oceanNotices,openingDay} from '../src/ocean.js'
import {classify} from '../src/markets.js'
import {checkListing} from '../src/feed-health.js'

function check(ok){if(!ok)throw Error('Review county notice')}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
function page(bytes){
 check(Buffer.isBuffer(bytes)&&bytes.length<=2200000)
 const html=new TextDecoder('utf8',{fatal:true}).decode(bytes)
 checkListing(html)
 return html
}
function subjects(raw){
 const numbered=raw.startsWith(':<br/><br/>')
 const parts=numbered?raw.slice(11).split('<br/>'):[raw]
 check(parts.length<=60)
 return parts.map((s,i)=>{
  if(numbered){
   const n=s.match(/^([1-9]\d?)\.\s+/)
   check(n&&+n[1]===i+1)
   s=s.slice(n[0].length)
  }
  const title=s.replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
  check(title.length>0&&title.length<=145&&!/[<>@\u0000-\u001f\u202a-\u202e\u2066-\u2069]|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|&#|cancel|postpone|withdraw|rescinded|addendum/i.test(title))
  return {title,groups:classify(title)}
 })
}
export function inspectNotices(index,captures){
 const pending=new Map(oceanNotices(page(index)).map(r=>[r.id,r]))
 check(Array.isArray(captures)&&captures.length<=pending.size)
 const reviewed=[]
 for(const bytes of captures){
  const html=page(bytes)
  const forms=[...html.matchAll(/<form\b[^>]*>/gi)]
  const id=forms[0]?.[0].match(/^<form method="post" action="\.\/frmPubNoticeDetail\.aspx\?ID=([A-F0-9-]+)" id="form2">$/)?.[1]
  const row=pending.get(id)
  check(forms.length===1&&row&&/<title>\s*Public Notice \| Ocean County Government\s*<\/title>/.test(html))
  check(html.includes("<h3 class='notice-detail-title'>"+row.title+"</h3>")&&
   html.split('notice-detail-title').length===2&&html.split('NOTICE IS HEREBY GIVEN').length===2)
  const m=html.match(/<td>(?:Notice to Bidders<br\/>)?NOTICE IS HEREBY GIVEN that sealed bids for the furnishing and delivery of(.{1,9500}?)for the County of Ocean, will be received by (?:the Purchasing Agent of the County of Ocean|the County of Ocean at the Administration Building, 101 Hooper Avenue, Toms River, New Jersey) on ([A-Za-z]+), ([A-Za-z]+ \d{1,2}, 20\d\d) at (1[0-2]|[1-9]):([0-5]\d) ([ap])\.?m\.?, prevailing time\.\s*<br\/>/)
  check(m&&openingDay(m[3].toUpperCase())===row.opening&&
   'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')[new Date(row.opening).getUTCDay()]===m[2])
  const numbered=m[1].startsWith(':')
  check(numbered?m[1].endsWith('<br/><br/>')&&m[1].startsWith(':<br/><br/>'):/^ [^<>]+ $/.test(m[1]))
  const lines=subjects(numbered?m[1].slice(0,-10):m[1])
  reviewed.push({href:row.href,opening:row.opening+' '+m[4]+':'+m[5]+' '+m[6]+'m prevailing',due:null,
   lines,sourceHash:sha(bytes)})
  pending.delete(id)
 }
 return {reviewRequired:true,indexHash:sha(index),reviewed,missing:[...pending.values()].map(r=>r.href)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const paths=process.argv.slice(2)
 check(paths.length>0&&paths.length<=101)
 const [index,...captures]=paths.map(p=>{check(statSync(p).size<=2200000);return readFileSync(p)})
 console.log(JSON.stringify(inspectNotices(index,captures)))
}
