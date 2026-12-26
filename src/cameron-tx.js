// One county purchasing page, with separate desktop and mobile tables.
// Keep users on that page. Neither a document link nor a dash in the
// results column establishes packet completeness or an open cutoff.
export const cameronUrl='https://www.cameroncountytx.gov/purchasing-bids-rfpq-addms-tabs/'
export function cameronCode(b){
 if(b.key==='county48061'&&b.fips==='48061'&&b.state==='TX'&&b.format==='cameronTx'&&
    b.name==='Cameron County, TX'&&b.url===cameronUrl&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const months='JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER'.split(' ')
function deadline(cell){
 // Previously struck dates can include broken ranges in archived rows.
 // Accept only a single remaining calendar date, never meeting text.
 const text=cell.replace(/<\/?sup>|<span data-olk-copy-source="MessageBody">|<\/span>/g,'').replace(/<\/?p>|<br \/>|&nbsp;/g,' ')
  .replace(/<del>[\w ,.]{1,100}<\/del>/g,' ').replace(/\s+/g,' ').trim().toUpperCase()
 const m=/^([A-Z]{3,9}) (\d\d?) ?(ST|ND|RD|TH)?, (20\d\d)$/.exec(text)
 check(m)
 const month=months.findIndex(x=>x===m[1]||x.slice(0,3)===m[1]),day=+m[2]
 const suffix=day>=11&&day<=13?'TH':({1:'ST',2:'ND',3:'RD'})[day%10]||'TH'
 const d=new Date(Date.UTC(+m[4],month,day))
 check(month>=0&&d.getUTCMonth()===month&&(!m[3]||m[3]===suffix))
 return d.toISOString().slice(0,10)
}
const opening='<table class="aligncenter" style="width: 100%;"> <thead> <tr style="text-align: center;"> '+
 ['Bid/RFP/RFQ Notice','Name','Addendum','Deadline Date','Bid Results'].map(s=>'<th> <h6>'+s+'</h6> </th>').join(' ')+
 ' </tr> </thead> <tbody> '
const closing=' </tbody> </table>'
const start='<tr style="text-align: center;"> '
function notice(name,addenda){
 const part=name+' '+addenda
 check(part.length<=8000&&!/cancel|withdraw|postpon|retract|award|sole source|closed|rejected|suspend|ignore |instructions|prompt|@|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(part))
 // Only the observed document shapes. Retain file changes in the review
 // identity without copying external URLs, contact details or markup.
 const files=[]
 const body=part.replace(/<a(?: style="color: #e80909;")? href="([^"]{1,240})">/g,(_,url)=>{
  const local=/^https:\/\/www\.cameroncountytx\.gov\/wp-content\/uploads\/(20\d\d\/(?:0[1-9]|1[0-2])\/[\w-]+\.(?:pdf|xlsx))$/.exec(url)
  const external=/^https:\/\/acrobat\.adobe\.com\/id\/urn:aaid:sc:US:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(url)
  check(local||external)
  files.push((local||external)[1])
  return '<a>'
 })
 check(/^(?:N\/A|<a href=")/.test(addenda)&&files.length>0&&files.length<=24&&body.split('</a>').length===files.length+1)
 const title=/^<a>([^<>]{3,144})<\/a>/.exec(body)?.[1]?.replaceAll('&#8211;','–').trim()
 const text=body.replace(/<\/?(?:a|u|p|del)>|<br \/>|<span style="color: #e80909;">|<\/span>/g,' ')
  .replace(/&#8211;/g,'–').replaceAll('&amp;','and').replace(/\s+/g,' ').trim()
 check(title&&title.length>=3&&/^[A-Za-z0-9]/.test(title)&&!/^RFI\b/i.test(title)&&
  !/[<>&#]|https?:|www\.|[\u0000-\u001f\u202a-\u202e]/i.test(text))
 check(!/\b(?:city of|school district|township|ISD)\b/i.test(title))
 const changes=[...text.matchAll(/\b(?:Addendum \d+|\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}:\d\d\s*[ap]\.?m\.?)/gi)].map(m=>m[0])
 return {title,rev:JSON.stringify([files,changes])}
}
export function cameronTx(b,html,add,at){
 check(cameronCode(b))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(s.endsWith('</html>')&&!/<(?:base|template)\b|pagination|rel="next"/i.test(s)&&
  s.includes('<title>Purchasing – Bids/RFP/RFQ &amp; Addms &amp; Tabs - Cameron County</title>')&&
  s.includes('<link rel="canonical" href="'+b.url+'" />')&&s.includes('1100 E. Monroe St. Dancy Building, Brownsville, TX, 78520')&&
  s.includes('Purchasing – Bids/RFP/RFQ &#038; Addms &#038; Tabs</h1>'))
 const tables=s.match(/<table\b[^]*?<\/table>/gi)
 check(tables?.length===2&&tables[0]===tables[1]&&s.split(/<\/?table\b/i).length===5&&
  tables[0].startsWith(opening)&&tables[0].endsWith(closing))
 const records=tables[0].slice(opening.length,-closing.length).split(' </tr> ')
 const last=records.at(-1)
 check(last.endsWith(' </tr>')&&records.length<=180&&s.split(/<tr\b/i).length===2*(records.length+1)+1)
 records[records.length-1]=last.slice(0,-6)
 const ids=new Set(),active=[]
 for(const row of records){
  check(row.startsWith(start)&&row.endsWith('</td>'))
  const cells=row.slice(start.length,-5).split('</td> ').map(c=>{
   const m=/^<td(?: style="text-align: center;")?>(.+)$/.exec(c)
   check(m&&!/<\/?(?:td|tr|th|tbody)\b/i.test(m[1]))
   return m[1].replace(/<span data-olk-copy-source="MessageBody">([^<>]+)<\/span>/g,'$1')
  })
  check(cells.length===5)
  const [code,name,addenda,date,result]=cells
  const match=/^(BID|RFP|RFQ) ?#? ?(\d{4,6}(?: ?[A-Z]|-[A-Z0-9]{1,4})?)$/i.exec(code)
  check(match)
  const id=(match[1]+' '+match[2].replace(' ','')).toUpperCase()
  check(!ids.has(id))
  ids.add(id)
  const due=deadline(date)
  if(due<today||result==='<span style="color: #ff0000;">CANCELLED</span>')continue
  check(Date.parse(due)-Date.parse(today)<=366*86400000&&
   (result==='&#8212;'||result==='<span style="color: #000000;">&#8212;</span>'))
  active.push({id,due,...notice(name,addenda)})
 }
 check(active.length>0)
 for(const {id,due,title,rev} of active)add(id,title,due,b.url,b.name,null,rev)
}
