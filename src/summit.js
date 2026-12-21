// Summit County general index only. Road & Bridge is separately advertised.
// The public table mixes history with current rows. Never derive a submission
// clock or a publication date from the two local date/time columns.
const origin='https://www.summitcountyco.gov/'
export function summitCode(b){
 if(b.key==='county08117'&&b.name==='Summit County, CO'&&b.state==='CO'&&
    b.format==='summit'&&b.fips==='08117'&&b.limited===true&&
    b.url===origin+'how_do_i/apply_for/bid_postings.php')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function stamp(text,opening){
 const m=/^([A-Z][a-z]+) (\d\d), (20\d\d) (?::|(1[012]|[1-9]):([0-5]\d) (AM|PM))$/.exec(text)
 check(m&&(m[4]||opening))
 const date=m[3]+'-'+String(months.indexOf(m[1])+1).padStart(2,'0')+'-'+m[2]
 check(Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date))
 return {date,minutes:m[4]?(+m[4]%12+(m[6]==='PM'?12:0))*60+Number(m[5]):null}
}
const header='<table width="100%" style="font-size:14px;" class="rpfbids"><tbody><tr bgcolor="#000" id="rz-rpfbids-row">'+
 ['Description','Opening Date/Time','Closing Date/Time'].map((x,i)=>
  '<td width="'+(i?'25':'50')+'%"'+(i===1?' ':'')+'><font color="#ffffff">&nbsp;<b>'+x+'</b></font></td>').join('')+
 '</tr><tr><td colspan="3">'
const footer='</td></tr></tbody></table></div></div></main>'
const row=/<table border="0" width="100%"><tbody><tr><td width="50%"><a name="rfpbid_rz([1-9]\d{0,7})"><\/a><a href="https:\/\/www\.summitcountyco\.gov\/bid_detail_T28_R\1\.php">([^<>]+)<\/a><br>( Posted on behalf of the District Attorney's Office )?<\/td><td width="25%" align="center"> ([^<>]+) <\/td><td width="25%" align="center"> ([^<>]+) <\/td><\/tr><tr><td colspan="3"><hr width="100%" color="000066"><\/td><\/tr><\/tbody><\/table>/g
export function summit(b,html,add,at){
 check(summitCode(b)&&typeof at==='string'&&Number.isFinite(Date.parse(at)))
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Denver'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.includes('<title>Summit County, CO - Official Website</title>')&&
  page.includes('<base href="'+origin+'" />')&&(page.match(/<base\b/gi)||[]).length===1&&
  page.includes('<h1 id="page-title"> Bid Postings</h1>')&&
  page.includes('208 E. Lincoln Ave., Breckenridge, CO 80424</span>')&&
  page.includes('View other bid opportunities below. <div>'+header)&&
  page.endsWith('</html>')&&!/rel=["']next|\bpagination\b/i.test(page))
 const body=page.slice(page.indexOf(header)+header.length,page.indexOf(footer))
 const rows=[...body.matchAll(row)],seen=new Set(),active=[]
 check(page.includes(footer)&&rows.length&&rows.length<=100&&!body.replace(row,'')&&
  (page.match(/<table\b/gi)||[]).length===rows.length+1&&
  (page.match(/bid_detail_/gi)||[]).length===rows.length)
 for(const [,id,label,other,start,end] of rows){
  const a=stamp(start,true),z=stamp(end,false)
  check(!seen.has(id)&&(a.date<z.date||a.date===z.date&&a.minutes!==null&&a.minutes<z.minutes))
  seen.add(id)
  if(other||z.date<today||a.date>today)continue
  const title=label.replace(/&amp;/g,'&').replace(/&#39;/g,"'").trim()
  check(title&&title.length<=135&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\b(?:closed|award|RFI)\b|&(?:#\w+|\w+);/i.test(title))
  active.push(['Summit listing '+id,title,z.date,origin+'bid_detail_T28_R'+id+'.php',b.name,null,'Listed close '+end])
 }
 for(const args of active)add(...args)
}
