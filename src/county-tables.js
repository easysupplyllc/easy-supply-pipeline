// Fixed official county tables. Preserve the opening separately from any deadline.
export const erieUrl='https://www3.erie.gov/purchasing/retrieve-bids'
const mobileUrl='https://www.mobilecountyal.gov/bids/'
const plain=s=>s.replace(/<[^>]*>/g,' ').replace(/&amp;/gi,'&').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ').trim()
function requireLayout(ok){if(!ok)throw Error('layout')}
function table(html,header){
 const tables=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)]
 const hits=tables.filter(([,s])=>plain(s.match(/<thead>([\s\S]*?)<\/thead>/i)?.[1]||'')===header)
 requireLayout(hits.length===1)
 const body=hits[0][1].match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1]||''
 const row=/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi
 const rows=[...body.matchAll(row)]
 requireLayout(rows.length>0&&rows.length<=250&&!body.replace(row,'').trim())
 return rows.map(([,s])=>{
  const cell=/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi
  requireLayout(!s.replace(cell,'').trim()&&!/<tr\b/i.test(s))
  return [...s.matchAll(cell)].map(m=>m[1])
 })
}
function date(text,short){
 const m=text.match(/^([A-Za-z]+), ([A-Za-z]+) (\d{1,2}), (20\d\d)$/)
 requireLayout(m)
 const names=list=>list.split(' ').map(x=>short?x.slice(0,3):x)
 const month=names('January February March April May June July August September October November December').indexOf(m[2])
 const d=new Date(Date.UTC(+m[4],month,+m[3]))
 requireLayout(month===d.getUTCMonth()&&names('Sunday Monday Tuesday Wednesday Thursday Friday Saturday')[d.getUTCDay()]===m[1])
 return d.toISOString().slice(0,10)
}
function anchors(s){
 const links=[...s.matchAll(/<a href="([^"]+)"[^>]*>/gi)].map(m=>m[1])
 requireLayout(links.length===(s.match(/<a\b/gi)||[]).length&&links.length===(s.match(/\bhref\s*=/gi)||[]).length)
 return links
}
export function erieRows(html){
 const header='Type Bid Number Category Title Description Opening Date/Time Sort descending Bid File Addendum'
 const seen=new Set()
 return table(html,header).map(c=>{
  const [kind,id,,title,description,time]=c.map(plain)
  requireLayout(c.length===8&&/^(?:Informal|Formal)$/.test(kind)&&/^[A-Z]?\d{6}-\d{3}$/.test(id)&&title&&!seen.has(id))
  seen.add(id)
  const m=time.match(/^Opening: (.+) - ((?:1[012]|[1-9]):[0-5]\d [ap]m)$/)
  requireLayout(m)
  const opening=date(m[1],false)+' '+m[2]
  const main=anchors(c[6]),extra=anchors(c[7])
  const links=main.concat(extra.sort())
  requireLayout(main.length===1&&links.length<=24&&new Set(links).size===links.length&&
   links.every(p=>/^\/purchasing\/sites\/www3\.erie\.gov\.purchasing\/files\/bids\/20\d\d-(?:0[1-9]|1[012])\/[a-z0-9][a-z0-9_-]{1,145}\.pdf$/i.test(p)))
  // A current listing can point to a file bearing another solicitation number.
  // Retain discovery but withhold automatic file retrieval on any inconsistency.
  const fileOnly=c.slice(6).every(cell=>!plain(cell.replace(/<a href="[^"]+"[^>]*>[^<>]*<\/a>/gi,''))&&
   !/<(?:script|iframe|object|button|form|input)\b|\son\w+\s*=/i.test(cell))
  const verified=fileOnly&&links.every(p=>p.split('/').pop().toUpperCase().startsWith(id+'-'))&&
   !anchors(c.slice(0,6).join('')).length&&
   /^PLEASE DOWNLOAD BID SPECIFICATIONS(?: AND THE ADDENDUM)?\.$/i.test(description)&&
   (!/addendum/i.test(description)||extra.length>0)&&(!plain(c[7])||extra.length>0)&&
   !/cancel|withdraw|rescinded|postpone|closed/i.test(title)
  requireLayout(!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|[<>]/i.test(title)&&title.length<=145)
  const rev=JSON.stringify([id,opening,links,verified,kind,title])
  return {id,title,opening,links,verified,rev}
 })
}
export function countyTable(b,html,add){
 if(b.format==='erie'){
  requireLayout(b.url===erieUrl&&b.key==='county36029')
  for(const row of erieRows(html)){
   add(row.id,row.title,null,b.url,b.name,null,row.rev,undefined,undefined,row)
  }
 }else{
  requireLayout(b.url===mobileUrl&&b.key==='county01097'&&/<h2>All Open Bids<\/h2>/i.test(html))
  const seen=new Set(),links=new Set()
  for(const c of table(html,'Department Date Due Bid#/RFP# Title Details')){
   const [,when,raw,title]=c.map(plain)
   const id=raw.replace(/\*{3}/g,'').trim()
   requireLayout(c.length===5&&title&&/^[A-Za-z0-9][A-Za-z0-9 ,./_-]{1,100}$/.test(id)&&!seen.has(id))
   const [href,...rest]=anchors(c[2])
   requireLayout(!rest.length&&href?.startsWith(mobileUrl)&&/^\?bid=[1-9]\d{0,8}$/.test(href.slice(mobileUrl.length))&&
    !links.has(href)&&JSON.stringify(anchors(c[4]))===JSON.stringify([href]))
   seen.add(id);links.add(href)
   add(id,title,date(when,true),href,b.name,null,href.split('=').pop()+(c.join('').includes('***')?' addendum':''))
  }
 }
}
