// County Finance only. The separate Utilities link is outside this grid.
// Require the phone and desktop layouts to agree before accepting any row.
export const johnston={
 key:'county37101',name:'Johnston County, NC · Finance bids and RFPs',state:'NC',
 url:'https://www.johnstonnc.gov/finweb/br.cfm',format:'johnstonNc',limited:true,fips:'37101'
}
export function johnstonCode(b){
 if(Object.keys(johnston).every(k=>b[k]===johnston[k]))return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const fields=['Bids / RFP Number','Description','Due Date','Time','Addenda Items','Contact']
const table='<table class="table tb2">'
const header='<div class="desk"><p>&nbsp;</p>'+table+'</a></p><br><thead class="tbh"><tr>'+
 fields.map(x=>'<th >'+x+'</th>').join('')+'</tr></thead>'
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const safe=s=>/^[A-Za-z0-9][A-Za-z0-9 .,:#&()'_-]{2,139}$/.test(s)&&
 !/https?|www\.|\.\.|ignore |instructions|prompt|withdraw|award|cancel|sole source|postpon|^RFI\b|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(s)
export function johnstonNc(b,html,add,at){
 check(johnstonCode(b)&&html.length<=350000)
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(s.endsWith('</html>')&&!/<(?:base|template)\b|rel="next"/i.test(s)&&
  s.includes('<title>Bids and RFPs | Finance Department | Johnston County, North Carolina</title>')&&
  s.includes('<h1 align="center" class="bhead bmain2">Bids and RFPs</h1>')&&
  s.includes('All changes to a solicitation can be found by clicking the title shown under Addenda Items.'))
 const parts=s.split(header)
 check(parts.length===2)
 const body=parts[1].split('</table></div><div class="mobile">')
 check(body.length===2)
 const rows=body[0].split('<tbody><tr><td>')
 check(rows.shift()===''&&rows.length>0&&rows.length<=40&&s.split('<table').length===rows.length+2)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const seen=new Set(),out=[]
 let mobile=''
 for(const row of rows){
  const end='</td></tr></tbody>'
  check(row.endsWith(end))
  const cells=row.slice(0,-end.length).split('</td><td>')
  const [id,description,date,time,extra,contact]=cells
  check(cells.length===6&&/^20\d\d-\d{2,3}$/.test(id)&&!seen.has(id))
  seen.add(id)
  const file=/^<a href="https:\/\/www\.johnstonnc\.gov\/files\/finance\/([^"/]+\.pdf)" target="_blank">([^<>]+)<\/a>$/.exec(description)
  check(file&&safe(file[1])&&safe(file[2])&&!/addend|amendment/i.test(file[2]))
  const stamp=/^([A-Z][a-z]{2})-(\d\d)-(20\d\d)$/.exec(date)
  check(stamp&&months.includes(stamp[1])&&/^(?:[1-9]|1[0-2]):[0-5]\d[ap]m$/.test(time))
  const due=stamp[3]+'-'+String(months.indexOf(stamp[1])+1).padStart(2,'0')+'-'+stamp[2]
  const age=(Date.parse(today)-Date.parse(due))/86400000
  check(age>=-180&&age<=90&&new Date(due).toISOString().startsWith(due)&&
   [0,1].includes(+stamp[3]-Number(id.slice(0,4))))
  const qa=extra&&/^<a href="https:\/\/www\.johnstonnc\.gov\/files\/finance\/([^"/]+\.pdf)">([^<>]+)<\/a>$/.exec(extra)
  check(!extra||qa&&qa.slice(1).every(v=>safe(v)&&v.startsWith(id+' ')&&/Q & A|Addendum/i.test(v)))
  check(/^<a href="mailto:[a-z0-9._-]+@johnstonnc\.gov">[^<>]{1,100}<\/a>$/i.test(contact))
  mobile+=table+'<tbody>'+fields.map((field,n)=>'<tr><th class="'+(n?'tbh':'tbb')+
   ' thpv">'+field+'</th></tr><tr><td>'+cells[n]+'</td></tr>').join('')+'</tbody></table>'
  // Do not follow links, copy contacts or infer a UTC cutoff. Changes
  // to the listed file, local time or Q&A must renew the review.
  if(due>=today)out.push([id,file[2],due,b.url,'Johnston County, NC',null,
   JSON.stringify([file[1],time,...(qa?qa.slice(1):[])])])
 }
 check(out.length&&body[1].startsWith(mobile+'</div><h1 align="center" class="bhead bmain2">Public Utilities Bids</h1>'))
 for(const row of out)add(...row)
}
