// County filter only. The default board mixes independent buyers and pages.
// Advertisements identify revisions, never proof of packet availability.
export function camdenCode(b){
 if(b.format==='camden'&&b.key==='county34007'&&b.fips==='34007'&&b.state==='NJ'&&
    b.name==='Camden County, NJ'&&b.limited===true&&
    b.url==='https://procurements.camdencounty.com/?entity=Camden%20County')return b.fips
}
const check=ok=>{if(!ok)throw Error('layout')}
const clean=s=>s.replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
const types=new Set(['Bid','RFP','Solicitation of Quotes','Competitive Contracting RFP'])
export function camden(b,html,add,day){
 check(camdenCode(b))
 const page=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 check(page.includes('<title>Camden County Purchasing Opportunities</title>')&&
  /<div class="dropdown">\s*<span>Camden County<\/span>/.test(page)&&
  page.includes('<a href="?entity=Camden%20County">Camden County</a>')&&
  page.includes('name="search" value=""')&&!/<base\b|pagination|[?&]page=|rel=["']next/i.test(page)&&
  (page.match(/<table\b/gi)||[]).length===1)
 const table=page.match(/<section class="content">\s*<table>\s*<tr>([^]*?)<\/tr>([^]*?)<\/table>\s*<\/section>/)
 check(table&&clean(table[1].replace(/<\/?th\b[^>]*>/g,' '))==='# Title Entity Description Type Status Opening Date')
 const row=/<tr class="(?:even|odd)">([^]*?)<\/tr>/g
 const rows=[...table[2].matchAll(row)]
 check(rows.length&&rows.length<=25&&!table[2].replace(row,'').trim()&&
  (page.match(/\/procurements\//g)||[]).length===rows.length)
 const seen=new Set(),numbers=new Set(),verified=[]
 for(const [,body] of rows){
  const td=/<td>([^]*?)<\/td>/g
  const cells=[...body.matchAll(td)].map(m=>clean(m[1]))
  const [code,link,buyer,description,type,status,when]=cells
  check(cells.length===7&&!body.replace(td,'').trim()&&buyer==='Camden County'&&status==='Open'&&types.has(type))
  const detail=link.match(/^<a href="\/procurements\/([1-9]\d{0,8})">([^<>]+)<\/a>$/)
  const ad=description.match(/^([^<>]+?)\s*<br \/><br \/>\s*<a href="\/uploads\/procurement\/advertisement\/([1-9]\d{0,8})\/([\w.-]{1,180}\.pdf)" target="_blank">View Advertisement<\/a>$/i)
  check(detail&&ad&&detail[1]===ad[2]&&!seen.has(detail[1])&&!ad[3].includes('..'))
  seen.add(detail[1])
  const id=code==='--'?'Camden listing '+detail[1]:code
  check((code==='--'||/^[A-Z][A-Z0-9# -]{0,32}\d$/.test(code))&&!numbers.has(id))
  numbers.add(id)
  const title=detail[2].trim(),text=ad[1].trim()
  check(title&&text&&[title,text,ad[3],code].every(s=>s.length<=350&&
   !/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\bclosed\b|&(?:#\w+|\w+);/i.test(s)))
  const time=when.match(/^(\d\d\/\d\d\/\d\d) ((?:1[012]|[1-9]):[0-5]\d [AP]M)$/)
  check(time&&day(time[1]))
  const opening=day(time[1])+' '+time[2]
  verified.push([id,title,null,'/procurements/'+detail[1],b.name,null,
   JSON.stringify([opening,type,title,text,ad[3]]),null,null,{opening}])
 }
 for(const args of verified)add(...args)
}
