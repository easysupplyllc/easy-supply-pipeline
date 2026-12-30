// One university, not Kentucky VSS. The university mixes openings and
// closes in column four. Only an explicit revised due date is a deadline.
export const kentuckyUniversity={
 key:'uky',state:'KY',name:'University of Kentucky · Commodities and Services',
 format:'uky',limited:true,url:'https://purchasing.uky.edu/bid-and-proposal-opportunities'
}
function check(ok){if(!ok)throw Error('layout')}
const section='<div class="table-wrapper slab__wrapper">'
const heading='>University of Kentucky Commodities &amp; Services</div></div>'
const cell=(n,body)=>'<div class="table-cell" style="flex:'+n+'"><p>'+body+'</p></div>'
const header='<div class="table" ><div class="table-row header-row">'+
 cell(1,'Solicitation Number')+cell(3,'Title')+cell(2,'Pre-Bid Date')+
 cell(1,'Opening/Closing Date At The Time Specified In The Solicitation')+'</div>'
const row='<div class="table-row body-row">'
const prefix='/sites/default/files/'
export function uky(b,html,add,at,clean,day,publishable){
 check(Object.keys(kentuckyUniversity).every(k=>b[k]===kentuckyUniversity[k])&&Number.isFinite(Date.parse(at)))
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  page.includes('<title>Bid and Proposal Opportunities | UK Purchasing</title>')&&
  page.includes('<link rel="canonical" href="'+b.url+'" />')&&page.split(heading).length===2)
 const parts=page.split(section)
 const index=parts.findIndex(p=>p.includes(heading))
 check(index>0&&index<parts.length-1)
 const table=parts[index].split(heading+header)
 check(table.length===2&&table[1].endsWith('</div></div></div>')&&
  !/\bhidden\b|display\s*:\s*none|pagination|next page|load more|cancel|withdraw|postpon|rescind|award notice|<s>|<del\b/i.test(table[1]))
 const rows=table[1].slice(0,-18).split(row)
 check(rows.shift()===''&&rows.length<=100)
 if(rows[0]==='</div>')rows.shift()
 const ids=new Set(),today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 for(const body of rows){
  const cells=[...body.matchAll(/<div class="table-cell" style="flex:(\d)">((?:(?!<\/?div\b).)*)<\/div>/g)]
  check(cells.map(m=>m[1]).join('')==='1321'&&cells.map(m=>m[0]).join('')+'</div>'===body)
  const [number,title,,stamp]=cells.map(m=>m[2])
  const link=/^<p><a href="(\/sites\/default\/files\/20\d\d-(?:0[1-9]|1[012])\/([a-z]+-\d{4}-\d\d)(?:_\d+)?\.pdf)">((?:UK|K)-\d{4}-\d\d)<\/a><\/p>$/.exec(number)
  check(link&&link[2]===link[3].toLowerCase()&&!ids.has(link[3]))
  ids.add(link[3])
  const raw=title.match(/^<p>([^<>]+)(?:<br>|<\/p>)/)?.[1]
  const label=clean(raw)
  check(publishable(label)&&label.length<=115&&!/&(?!amp;)|�/.test(raw))
  // Only attachment links and line breaks may follow the title.
  const rest=title.slice(3+raw.length).replace(/<a href="[^"]+">[^<>]+<\/a>|<\/?p>|<br>|&nbsp;|\s+/g,'')
  check(!rest)
  const files=[]
  for(const [,url] of title.matchAll(/<a href="([^"]+)"/g)){
   const path=url.replace(/^https:\/\/purchasing\.uky\.edu\//,'/')
   check(path.startsWith(prefix)&&/^20\d\d-\d\d\/[a-z0-9._-]+\.(?:pdf|docx?|xlsx?)$/i.test(path.slice(prefix.length)))
   files.push(path)
  }
  check(files.length===(title.match(/<a\b/gi)||[]).length&&files.length<=20)
  const date=clean(stamp).match(/^(New Due Date: )?(\d\d?-\d\d?-(?:20)?\d\d)$/)
  const listed=date&&day(date[2].replaceAll('-','/'))
  check(listed&&Date.parse(listed)-Date.parse(today)<=180*86400000)
  if(listed<today||/^(?:sale and removal|sale of surplus|surplus |RFI\b)/i.test(label))continue
  const addendum=/addend/i.test(title)
  add(link[3],label,date[1]?listed:null,link[1],'University of Kentucky',null,
   [listed,addendum?'addendum':'',...files].join('|'),null,null,{date:listed,addendum})
 }
}
