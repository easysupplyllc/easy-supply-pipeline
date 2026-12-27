// The public PACA search page lists current solicitations before login.
// It covers Jefferson County Purchasing and shared purchasing. Never
// assume a participating agency is the buyer, or execute any postback.
export const paca={
 key:'county01073',name:'Jefferson County, AL / PACA · Current solicitations',state:'AL',
 url:'https://jeffcobids.jccal.org/Search/Login.aspx',format:'jeffersonAl',limited:true,fips:'01073'
}
export function pacaCode(b){
 if(Object.keys(paca).every(k=>b[k]===paca[k]))return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const headings=['BID #','Bid Title','Issue Date','Due Date','Open Date','Contact','Invitation to Bid']
const head='<span id="MainContent_lblTitle" class="labelbold text-center">Current Solicitations:</span><div>'+
 '<table class="table table-bordered table-striped table-responsive" cellspacing="0" rules="all" border="1" id="tblSolicitations">'+
 '<tr>'+headings.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr>'
function day(cell){
 const value=/^<span>(20\d\d-\d\d-\d\d)<\/span>$/.exec(cell)?.[1]
 check(value&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value))
 return value
}
export function jeffersonAl(b,html,add,at){
 check(pacaCode(b)&&html.length<=350000)
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(s.endsWith('</html>')&&!/<(?:template|base)\b|rel="next"|type="password"/i.test(s)&&
  s.includes('<title> Bid Search </title>')&&s.includes('<h1>PACA | Bid Search</h1>')&&
  s.includes('Jefferson County Commission Purchasing Division and Purchasing Association of Central Alabama (PACA)')&&
  s.includes('<form method="post" action="./Login.aspx" id="form">')&&
  s.split('<table').length===2&&s.split('</table>').length===2&&s.split('id="MainContent_lblTitle"').length===2)
 const table=s.split(head)
 check(table.length===2&&table[1].includes('</table></div>'))
 const body=table[1].split('</table></div>')[0]
 const rows=body.split('<tr>')
 check(rows.shift()===''&&rows.length>0&&rows.length<=60&&
  s.split('id="InvitationtoBid"').length-1===rows.length)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const seen=new Set(),out=[]
 for(const [i,row] of rows.entries()){
  check(row.endsWith('</td></tr>'))
  const cells=row.slice(0,-10).split('</td>').map((x,j)=>{
   const prefix=[0,2,3,4].includes(j)?'<td class="text-nowrap">':'<td>'
   check(x.startsWith(prefix))
   return x.slice(prefix.length)
  })
  const [id,title,start,end,opening,contact,link]=cells
  check(cells.length===7&&/^\d{2,3}-\d\d$/.test(id)&&!seen.has(id))
  const posted=day(start),due=day(end),open=day(opening)
  check(posted<=today&&today<=due&&due<=open&&Date.parse(open)-Date.parse(due)<=14*86400000&&
   Date.parse(due)-Date.parse(posted)<=180*86400000)
  // Verify the public reference and row ordinal only. Neither contact
  // details nor the form's hidden data are returned or persisted.
  check(/^<a>Contact <a href="mailto:[A-Za-z0-9._-]+@jccal\.org\?subject=Questions about BID (\d+-\d+)">[^<>]+<\/a><\/a>$/.exec(contact)?.[1]===id)
  const ordinal=String(i+2).padStart(2,'0')
  check(link==='<a id="InvitationtoBid" href="javascript:__doPostBack(&#39;ctl00$MainContent$tblSolicitations$ctl'+
   ordinal+'$InvitationtoBid&#39;,&#39;&#39;)">Download</a>')
  const label=title.replaceAll('&amp;','&')
  check(/^[A-Za-z0-9][A-Za-z0-9 .,:#&()'/-]{3,140}$/.test(label)&&
   !/https?|www\.|ignore |instructions|prompt|cancel|withdraw|postpon|award|addend|amend|^RFI\b|sole source|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(label))
  seen.add(id)
  out.push([id,label,due,b.url,'Jefferson County, AL / PACA · verify issuer',posted,'Opening '+open])
 }
 for(const row of out)add(...row)
}
