// Harford County Public Schools publishes an Invitation to Bid grid,
// separate from qualifications and awards. Keep its local time literal.
// Only hash the document cell and additional terms for change detection.
// Do not follow the attachments or store the contacts and instructions.
const issuer='Harford County Public Schools'
const url='https://www.hcps.org/departments/businessservices/procurement.aspx'
const check=ok=>{if(!ok)throw Error('layout')}
const header='<table width="100%" border="1" cellpadding="1"><th><strong>Bid Number</strong></th>'+
 '<th><strong>Due Date & Time</strong></th><th>Bid Documents </th><th>Name of Bid </th>'+
 '<th>Contact Person </th><th>Additional Information </th>'
const footer='</table><center><table width="50%" border="1" cell padding="1">'
const control='ctl00_ContentPlaceHolder1_rpInvite_ctl'
const cell='<td class="itemalign">'
const blocked=/\b(?:cancel\w*|withdraw\w*|postpon\w*|rescind\w*|closed|RFI|draft|awarded|intent to award|on hold|suspended|extended to)\b/i
export function harfordSchools(b,page,add,at,day,clean,publishable,summaries){
 check(b.key==='hcpsmd'&&b.name===issuer&&b.state==='MD'&&b.url===url&&b.limited===true&&!b.fips&&!b.site&&
  Number.isFinite(Date.parse(at)))
 const html=page.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').replace(/> </g,'><').trim()
 const parts=html.split(header)
 check(html.endsWith('</html>')&&!/<(?:base|template)\b/i.test(html)&&parts.length===2&&
  parts[0].includes('<title> '+issuer+' </title>')&&parts[0].includes('<a name="bids"></a>')&&
  parts[0].endsWith('<div class="textcolorwhitebold"> Invitation to Bid </div><br /></div><div class="card-body">'))
 const grid=parts[1].split(footer)
 check(grid.length===2)
 const rows=grid[0].split('</tr><tr>'+cell)
 check(rows.length<=80&&rows[0].startsWith('<tr>'+cell)&&rows.at(-1).endsWith('</tr>')&&
  (html.match(/rpInvite_ctl\d+_(?:lblName|lblDate2|lblTime|HLNumber|NameLabel|lblAdditionalInfo)"/g)||[]).length===6*rows.length)
 rows[0]=rows[0].slice(4+cell.length)
 rows[rows.length-1]=rows.at(-1).slice(0,-5)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const ids=new Set(),files=new Set(),active=[]
 for(const [index,row] of rows.entries()){
  const prefix=control+String(index+1).padStart(2,'0')+'_'
  const spans=(key,value)=>'<span id="'+prefix+key+'">'+value+'</span>'
  const columns=row.split('</td>'+cell)
  check(columns.length===4&&columns[3].endsWith('</td>'))
  const [ref,main,contact,other]=columns
  const id=clean(ref)
  check(/^\d\d-[A-Z]{2,4}-\d{3}$/.test(id)&&!ids.has(id)&&
   (ref===spans('lblName',id)||ref===spans('lblName',id+' ')))
  ids.add(id)
  // Separate the nested document table before splitting the outer cells.
  const docs=main.match(/<table>(.*?)<\/table>/)
  check(docs&&main.split('<table').length===2&&main.split('</table>').length===2&&
   !/<\/?(?:tr|td)\b/i.test(contact+other.slice(0,-5))&&!contact.includes(control))
  const [clock,links,subject,...rest]=main.replace(docs[0],'<table></table>').split('</td><td>')
  check(!rest.length&&subject)
  const date=/^<span [^>]+>(\d\d?\/\d\d?\/20\d\d)<\/span><br \/><span [^>]+>((?:1[012]|[1-9]):[0-5]\d (?:[AP]M|[AP]\.M\.) Local Time)<\/span>$/i.exec(clock)
  check(date&&clock===spans('lblDate2',date[1])+'<br />'+spans('lblTime',date[2]))
  const due=day(date[1])
  const link=/^<a id="([^"]+)" href="\/webfiles\/WebFilesHandler\.ashx\?id=([1-9]\d{2,8})" target="_blank">([^<>]+)<\/a>(?:<br \/>){3}<table><\/table><br \/>$/.exec(links)
  check(due&&link&&link[1]===prefix+'HLNumber'&&!files.has(link[2])&&subject===spans('NameLabel',link[3]))
  files.add(link[2])
  const title=clean(link[3])
  check(publishable(title)&&title.length<=145&&!blocked.test(title+' '+clean(docs[1])+' '+clean(other))&&
   other.startsWith('<span id="'+prefix+'lblAdditionalInfo">')&&other.endsWith('</span></td>')&&
   !/<\/?(?:table|form|iframe|input)\b|hidden|display:\s*none|<del\b/i.test(docs[1]+other))
  if(due<today)continue
  check(Date.parse(due)-Date.parse(today)<=366*86400000)
  const close=date[2].replace(/\./g,'').toUpperCase().replace('LOCAL TIME','local time')
  summaries?.set(id,JSON.stringify([link[2],docs[1],other.slice(other.indexOf('>')+1)]))
  active.push([id,link[3],due,url,issuer,null,close,close])
 }
 check(active.length)
 for(const entry of active)add(...entry)
}
