// Shared public listing templates for manual sweeps. Do not promote a
// spreadsheet, document link, or bid-opening time into a response deadline.
import {parseBoard} from '../src/boards.js'
import {classify} from '../src/markets.js'

const check=ok=>{if(!ok)throw Error('layout')}
const clean=s=>s.replace(/<[^>]*>/g,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim()
function date(s){
 const m=s.match(/^(\d\d)\/(\d\d)\/(20\d\d)$/)
 check(m)
 const iso=m[3]+'-'+m[1]+'-'+m[2]
 check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))
 return iso
}
export function oklahoma(b,html){
 const host=b.county.slice(0,-7).toLowerCase().replaceAll(' ','')+'.okcounties.org'
 check(b.state==='OK'&&b.url==='https://'+host+'/bids'&&html.includes(b.county+' homepage'))
 const table=html.match(/<thead>\s*<th>Title<\/th>([\s\S]*?)<\/thead>\s*<tbody>([\s\S]*?)<\/tbody>/)
 check(table&&clean(table[1])==='Type Status Posted Invitation Bid Opening Result')
 const rows=[...table[2].matchAll(/<tr [^>]*data-status="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g)]
 check(rows.length===(table[2].match(/<tr\b/gi)||[]).length&&(!table[2].trim()||rows.length))
 const seen=new Set(),open=[]
 for(const [,status,body] of rows){
  const cells=[...body.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>m[1])
  check(cells.length===7&&clean(cells[2])===status)
  if(status==='Opened')continue
  check(status==='Unopened'&&!clean(cells[6])&&!cells[6].includes('href='))
  const title=clean(cells[0]),posted=date(clean(cells[3])),opening=date(clean(cells[5]))
  const href=cells[4].match(/href="([^"]+)"/)?.[1]
  check(title&&title.length<=250&&!/@|https?:/i.test(title)&&posted<=opening&&href&&
   new URL(href).origin==='https://'+host&&/^\/file\/bids\/[\w.-]+\.pdf$/i.test(new URL(href).pathname)&&
   !new URL(href).search&&!new URL(href).hash&&!new URL(href).username&&!new URL(href).password&&!seen.has(href))
  seen.add(href)
  open.push({code:b.code,title,href,posted,opening,due:null,groups:classify(title)})
 }
 return open
}
export function civic(b,html){
 const name=b.county+', '+b.state
 check(/\/bids\.aspx$/i.test(b.url)&&html.includes('<title>Bid Postings • '+name+' • CivicEngage</title>'))
 const board={format:'civic',name,url:b.url,key:'county'+b.code,fips:b.code,state:b.state,archiveProof:true}
 const parsed=parseBoard(board,html,true)
 return parsed.items.map(i=>({code:b.code,id:i.id,title:i.label,href:i.href,due:i.due||null,groups:i.groups}))
}

export function iowaNotices(b,html){
 check(b.state==='IA'&&new URL(b.url).pathname==='/bid_notices/'&&html.includes('<h1>Bid Notices</h1>')&&
  (html.includes('Active bid notices for '+b.county+' departments')||html.includes(b.county+' bid notices for public improvement projects')||html.includes('Find open bid notices for public improvement projects in '+b.county+'.')))
 const empty=html.includes('There are currently no open bid notices.')
 const cards=html.split('<div class="bidNotice">').slice(1)
 check(empty===(cards.length===0)&&cards.length===(html.match(/>Bid Notice Details<\/a>/g)||[]).length)
 const seen=new Set()
 return cards.map(card=>{
  const body=card.split('</div>')[0]
  const m=body.match(/<h[23]><a href="(\/bid_notices\/\d+\/)">([^<]+)<\/a>/)
  const d=body.match(/Deadline: <b>([A-Za-z]+) (\d{1,2}), (20\d\d)<\/b> at <b>((?:1[012]|[1-9]):[0-5]\d [ap]\.m\.)<\/b>/)
  check(m&&d&&!seen.has(m[1])&&body.includes('href="'+m[1]+'" class="button">Bid Notice Details')&&m[2].length<=250&&!/@|https?:/i.test(m[2]))
  seen.add(m[1])
  const month='January February March April May June July August September October November December'.split(' ').indexOf(d[1])+1
  const due=date(String(month).padStart(2,'0')+'/'+d[2].padStart(2,'0')+'/'+d[3])
  const title=clean(m[2])
  return {code:b.code,title,href:new URL(m[1],b.url).href,due,localTime:d[4],groups:classify(title)}
 })
}

export function neRows(b,html){
 const check=x=>{if(!x)throw Error('layout')}
 check(b.state==='NE'&&b.url==='https://'+b.county.toLowerCase().replaceAll(' ','')+'ne.gov/bids-contracts-rfps/'&&
  html.includes('<link rel="canonical" href="'+b.url+'"')&&html.match(/<title>([^<]+)<\/title>/i)?.[1].endsWith(' '+b.county))
 const empty=html.includes('<div class="div-empty">No requests for bids at this time.</div>')
 const rows=[...html.matchAll(/<div class="div-post">\s*<div class="div-title"><a href="(\/bidding\/[a-z0-9-]+\/?)">([^<]+)<\/a><\/div>\s*<div class="div-closing-date">Closing Date: ([A-Za-z]+) (\d{1,2}), (20\d\d)<\/div>/gi)]
 check(rows.length===(html.match(/class="div-post"/g)||[]).length&&empty===(rows.length===0))
 const seen=new Set()
 return rows.map(([,path,title,m,d,y])=>{
  const month='January February March April May June July August September October November December'.split(' ').indexOf(m)+1
  const due=y+'-'+String(month).padStart(2,'0')+'-'+d.padStart(2,'0')
  check(month&&new Date(due).toISOString().startsWith(due)&&!seen.has(path)&&title.length<=250&&!/@|https?:/i.test(title))
  seen.add(path)
  return {code:b.code,href:new URL(path,b.url).href,title,due,groups:classify(title)}
 })
}
