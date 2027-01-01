// Sandpoint publishes counted open rows. Validate the complete visible
// range and each detail slug before exposing the first notice.
export const sandpointUrl='https://www.sandpointidaho.gov/rfps'
const check=ok=>{if(!ok)throw Error('layout')}
const columns=[['title','Title'],['created','Posted Date'],['field-date','Closing Date']]
const attr=(n,header=false)=>{
 const k=columns[n][0]
 return (header?'id':'headers')+'="view-'+k+'-table-column" class="views-field views-field-'+k+'"'
}
const start='<div class="view-content"><table class="tablesaw tablesaw-stack views-table cols-3" data-tablesaw-mode="stack"><thead><tr>'+
 columns.map(([,label],n)=>'<th '+attr(n,true)+' scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'
const weekday=new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'UTC'})
const pacific=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'medium',timeZone:'America/Los_Angeles'})
export function sandpoint(page,day,clean,today,at){
 const parts=page.split('view view-bids-and-rfps view-id-bids_and_rfps view-display-id-page_bids_rfps ')
 check(parts.length===2&&parts[0].includes('<title>Bids and RFPs | Sandpoint, ID</title>')&&
  page.split('rel="canonical"').length===2&&parts[0].includes('<link rel="canonical" href="'+sandpointUrl+'" />')&&
  parts[0].includes('<h1 class="page-title">Bids and RFPs </h1>')&&page.split('<table').length===2)
 const grid=parts[1].replace(/^js-view-dom-id-[a-f0-9]{64}">/,'')
 const [body,footer,...extra]=grid.split('</tbody></table></div><div class="view-footer">')
 check(!extra.length&&body.startsWith(start)&&footer)
 const total=/^ Displaying 1 - ([1-9]\d?) of \1 <\/div><\/div>/.exec(footer)
 const rows=body.slice(start.length).split('<tr>')
 check(total&&rows.shift()===''&&rows.length===Number(total[1])&&rows.length<=50)
 const seen=new Set()
 function date(value){
  const m=/^([A-Z][a-z]{2}) (\d\d\/\d\d\/20\d\d)$/.exec(value)
  const iso=m&&day(m[2])
  check(iso&&weekday.format(new Date(iso))===m[1])
  return iso
 }
 return rows.map(row=>{
  const cells=row.split('</td>')
  check(cells.length===4&&cells.pop()==='</tr>')
  const [title,created,closing]=cells.map((cell,n)=>{
   const open='<td '+attr(n)+'>'
   check(cell.startsWith(open))
   return cell.slice(open.length).trim()
  })
  const link=/^<a href="(\/central-services\/bids-rfp\/([a-z0-9-]{5,156}))" hreflang="en">((?:RFP|RFQ|ITB|IFB) No\. (\d\d-\d{4}-\d{1,2}) ([^<>]+))<\/a>$/.exec(title)
  const stamp=/^<time datetime="(20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d-0[78]:00)" class="datetime">([^<>]+)<\/time>$/.exec(created)
  check(link&&stamp&&!seen.has(link[4]))
  const [,path,slug,subject,id]=link,label=clean(subject)
  seen.add(id)
  check(/^[A-Za-z0-9][A-Za-z0-9 .,'&():/-]{3,114}$/.test(clean(link[5]))&&
   label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'')===slug)
  const posted=date(stamp[2]),due=date(closing),time=Date.parse(stamp[1])
  check(posted<=today&&posted<=due&&time<=Date.parse(at)&&
   pacific.format(time)===stamp[1].slice(0,19).replace('T',' ')&&stamp[1].startsWith(posted+'T'))
  return {id,label,due,posted,path,revision:stamp[1]}
 })
}
