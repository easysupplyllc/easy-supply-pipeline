// Public listing only. Documents require a separate request. Never retain
// form values, contacts, meeting locations, hidden inputs or submit targets.
function check(ok){if(!ok)throw Error('layout')}
const text=s=>s.replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
function opening(s){
 const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d\d) (0?[1-9]|1[012]):([0-5]\d)(AM|PM)$/)
 check(m)
 const day='20'+m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
 check(Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day))
 return day+' '+Number(m[4])+':'+m[5]+' '+m[6].toLowerCase()
}
export function monroe(b,html,add){
 const plans=b.key==='county36055plans'
 const heading='Public Bids'+(plans?' with Specifications and Plans':'')
 check((plans||b.key==='county36055')&&b.url==='https://www2.monroecounty.gov/bid/list/public'+(plans?'sp':'')&&
  html.includes('<title>Purchasing | Monroe County, NY</title>')&&html.includes('<h1>'+heading+'</h1>')&&
  html.includes('value="Request Bid Documents"'))
 const tables=[...html.matchAll(/<table class="dg3">([\s\S]*?)<\/table>/g)]
 check(tables.length===1)
 const body=tables[0][1],tr=/<tr>([\s\S]*?)<\/tr>/g
 const [head,...rows]=[...body.matchAll(tr)]
 check(rows.length&&rows.length<=250&&!body.replace(tr,'').trim()&&
  text(head[1].replace(/<[^>]+>/g,' '))==='# Title and Info Opening Date'+(plans?' Deposit':''))
 const seen=new Set()
 for(const [,row] of rows){
  const td=/<td\b[^>]*>([\s\S]*?)<\/td>/g
  const cells=[...row.matchAll(td)].map(m=>m[1].trim())
  const [select,id,info,when,fee]=cells
  check(cells.length===(plans?5:4)&&!row.replace(td,'').trim()&&/^BP#\d{4}-\d\d$/.test(id)&&
   !seen.has(id)&&select.includes('aria-label="'+id+'"'))
  seen.add(id)
  const title=text(info.match(/^<strong>([^<>]+)<\/strong>/)?.[1]||'')
  check(title&&title.length<=145&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|rescinded|postpone|closed\b/i.test(title))
  const time=opening(when)
  const meetings=[...info.matchAll(/<strong>Pre-Bid Meeting On ([^<]+)<\/strong>/g)]
  check(meetings.length<=1&&(info.match(/<strong>/g)||[]).length===meetings.length+1)
  const meeting=meetings.length?opening(meetings[0][1]):null
  const deposit=plans?text(fee.replace(/<[^>]+>/g,'')):null
  check(!plans||/^\$\d{1,6}\.\d\d\*?$/.test(deposit))
  const rev='Opening '+time+(meeting?' · Pre-bid '+meeting:'')+(deposit?' · Deposit '+deposit:'')+' · Request required'
  add(id,title,null,b.url,'Monroe County, NY',null,rev,undefined,undefined,{opening:time})
 }
}
