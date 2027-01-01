// The Designer Selection Board is the Commonwealth's central selection
// authority for state building design. A project name describes the site,
// never an offer to supply the goods that might be named in it.
const url='https://www.mass.gov/info-details/dsb-projects'
const start='<table class="ma__table"><thead><tr><th scope="col">PROJECT LISTING</th><th scope="col">Due Date</th></tr></thead><tbody>'
const footer='<tr><td><h3 id="dsb-equity-statement"><span><strong>DSB EQUITY STATEMENT</strong></span></h3>'
const check=ok=>{if(!ok)throw Error('layout')}
export function maDsb(b,html,add,at,day,clean,publishable){
 check(b.key==='madsb'&&b.state==='MA'&&b.name==='Massachusetts DSB · statewide design notices'&&
  b.url===url&&b.limited===true&&!b.site&&!b.fips&&Number.isFinite(Date.parse(at)))
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  page.includes('<title>DSB Projects | Mass.gov</title>')&&page.split('rel="canonical"').length===2&&
  page.includes('<link rel="canonical" href="'+url+'" />')&&page.includes('Designer Selection Board (DSB) Public Notice listings:')&&
  page.split(/<table\b/i).length===2)
 const parts=page.split(start)
 check(parts.length===2)
 const grid=parts[1].split('</tbody></table>')
 check(grid.length===2)
 // The final two rows contain only participation guidance and spacing.
 // Reject extra rows here rather than silently swallowing a new notice.
 const section=grid[0].split(footer)
 const end='</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr>'
 check(section.length===2&&section[1].endsWith(end)&&
  !/<\/?(?:td|tr)\b|dsb-list-|DSB List #/i.test(section[1].slice(0,-end.length)))
 const rows=section[0].split('</tr>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=80)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const seen=new Set()
 for(const row of rows){
  const fields=/^<tr><td><a href="\/doc\/dsb-list-(\d\d-\d\d)-([a-z0-9-]{3,180})\/download">DSB List #(\d\d-\d\d) - ([^<>]+)<\/a><\/td><td><strong>(\d\d?\/\d\d?\/20\d\d)<\/strong><br><strong>(1[0-2]|[1-9]):([0-5]\d) ([AP]M)<\/strong><\/td>$/.exec(row)
  check(fields)
  const [,ref,slug,id,text,date,hour,minute,period]=fields
  const title=clean(text),due=day(date)
  check(id===ref&&!seen.has(id)&&due&&Date.parse(due)-Date.parse(today)<=366*86400000&&
   publishable(title)&&/^[A-Za-z0-9][A-Za-z0-9 .,()'&#/-]{2,124}$/.test(title)&&
   !/cancel|withdraw|suspend|postpon|closed|awarded|addend|deadline|&[#\w]+;/i.test(title+' '+slug)&&
   title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'')===slug)
  seen.add(id)
  if(due<today)continue
  const clock=String(+hour%12+(period==='PM'?12:0)).padStart(2,'0')+':'+minute
  add('DSB List #'+id,'Design services · '+title,due,url,'Massachusetts Designer Selection Board',null,'',clock)
 }
}
