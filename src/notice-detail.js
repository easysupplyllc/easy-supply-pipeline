import {checkListing} from './feed-health.js'
const text=s=>s.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#x27;/g,"'").replace(/\s+/g,' ').trim()
export const safe=/^https:\/\/bidauthor\.com\/bid\/[a-z0-9-]+-[a-f0-9]{12}$/
export function detail(html,href){
 checkListing(html)
 if(!safe.test(href)||!html.includes('href="'+href+'"')||!html.includes('</html>'))throw Error('identity')
 const body=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 const m=body.match(/<h1\b[^>]*>([^<]+)<\/h1>\s*<p[^>]*>\s*<strong[^>]*>([^<]+)<\/strong>/)
 const id=body.match(/Solicitation number<\/dt><dd[^>]*>([^<]{1,90})<\/dd>/)?.[1]?.trim()
 if(!m||!id||!/^[-A-Za-z0-9 #_./]+$/.test(id)||m[1].length>260)throw Error('layout')
 const d=m[2].match(/^(Due|Closed) ([A-Z][a-z]+) (\d{1,2}), (20\d\d)\b/)
 let due=null
 if(d){
  const month='January February March April May June July August September October November December'.split(' ').indexOf(d[2])+1
  due=d[4]+'-'+String(month).padStart(2,'0')+'-'+d[3].padStart(2,'0')
  if(!month||!Number.isFinite(Date.parse(due))||!new Date(due).toISOString().startsWith(due))throw Error('date')
 }else if(!/^Open, with no due date/.test(m[2]))throw Error('status')
 return {title:text(m[1]),id,due,closed:d?.[1]==='Closed'}
}
export function contracts(rows,today){
 const events=new Map()
 for(const r of rows){
  const key=r.buyer.code+'|'+r.id.toUpperCase().replace(/^(RFP|RFQ|IFB)\s+/,'')
  if(!events.has(key))events.set(key,[])
  events.get(key).push(r)
 }
 return [...events.values()].map(group=>{
  const dates=[...new Set(group.map(r=>r.due).filter(Boolean))]
  const due=dates.length===1?dates[0]:null
  const closed=group.filter(r=>r.closed).length
  const status=closed===group.length?'closed':closed||dates.length>1?'conflict':!due?'unknown':due<today?'past':'verify'
  const {buyer,title,id}=group[0]
  return {buyer,title,id,due,status,links:group.map(r=>r.href)}
 }).sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'))
}
