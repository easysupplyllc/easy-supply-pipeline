// The public county archive mixes open solicitations and historical records.
// End Date is a listing date only. No time or packet access is implied.
export function archuletaCode(b){
 if(b.key==='county08007'&&b.name==='Archuleta County, CO'&&b.state==='CO'&&
    b.format==='archuleta'&&b.fips==='08007'&&b.limited===true&&
    b.url==='https://www.archuletacounty.gov/bids-and-proposals/')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
export function archuleta(b,html,add,day){
 check(archuletaCode(b))
 const page=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 check(page.includes('<title>Bids &#038; Proposals &#8211; Archuleta County</title>')&&
  page.includes('398 Lewis Street<br>Pagosa Springs, CO 81147')&&
  (page.match(/<table\b/gi)||[]).length===1&&!/<base\b|rel=["']next/i.test(page))
 const forms=page.match(/<form class="bids-filter-form" method="get">[^]*?<\/form>/g)||[]
 check(forms.length===1&&!/\bselected\b|<input\b/i.test(forms[0])&&
  /<select name="bid_status" id="bid-status">\s*<option value="">All Statuses<\/option>/.test(forms[0])&&
  /<select name="bid_category" id="bid-category">\s*<option value="">All Categories<\/option>/.test(forms[0]))
 const table=page.match(/<table class="bids-proposals-table">\s*<thead>\s*<tr>([^]*?)<\/tr>\s*<\/thead>\s*<tbody>([^]*?)<\/tbody>\s*<\/table>\s*<div class="pagination">\s*<\/div>/)
 const labels=['Bid #','Title','Start Date','End Date','Status']
 check(table&&table[1].replace(/\s+/g,' ').trim().replace(/> </g,'><')===labels.map(x=>'<th>'+x+'</th>').join(''))
 const tr=/<tr>([^]*?)<\/tr>/g,rows=[...table[2].matchAll(tr)]
 check(rows.length&&rows.length<=50&&!table[2].replace(tr,'').trim()&&
  (page.match(/<td\b/gi)||[]).length===rows.length*5)
 const links=new Set(),codes=new Set(),open=[]
 for(const [,body] of rows){
  const td=/<td data-label="([^"]+)">([^]*?)<\/td>/g,cells=[...body.matchAll(td)]
  check(cells.length===5&&!body.replace(td,'').trim()&&cells.every((m,i)=>m[1]===labels[i]))
  const [code,anchor,start,end,status]=cells.map(m=>m[2].trim())
  const link=anchor.match(/^<a href="(https:\/\/www\.archuletacounty\.gov\/bids-and-proposals\/([a-z0-9-]{1,160})\/)">([^<>]+)<\/a>$/)
  check(link&&!links.has(link[1])&&(!code||(/^[A-Z0-9][A-Z0-9 ._/-]{0,63}$/i.test(code)&&!codes.has(code)))&&
   ['Open','Closed','Cancelled','Awarded'].includes(status)&&
   [start,end].every(x=>/^\d\d\/\d\d\/20\d\d$/.test(x)&&day(x))&&day(start)<=day(end))
  links.add(link[1])
  if(code)codes.add(code)
  if(status!=='Open')continue
  const title=link[3].replace(/&#038;|&amp;/g,'&').trim()
  check(title&&title.length<=145&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\bclosed\b|&(?:#\w+|\w+);/i.test(title+' '+code))
  open.push([code||'Archuleta listing '+link[2].slice(0,120),title,day(end),link[1],b.name,day(start)])
 }
 check(new Set(open.map(x=>x[0])).size===open.length)
 for(const row of open)add(...row)
}
