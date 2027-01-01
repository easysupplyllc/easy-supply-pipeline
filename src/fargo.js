// The city publishes deadlines beside titles, but every project links to
// the same external portal. Never follow that link or use it as identity.
export const fargoUrl='https://www.fargond.gov/work/bids-and-procurement'
const portal='https://fargond.bonfirehub.com/portal/?tab=openOpportunities'
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
const full=new Intl.DateTimeFormat('en-US',{dateStyle:'full',timeZone:'UTC'})
const prefix='<div class="clearfix"></div><br/>'
const headings=['Current Requests for Proposals','Current Invitation to Bid','Additional Resources']
export function fargo(page,day,clean){
 check(page.includes('<title>The City of Fargo - Bids and Procurement</title>')&&
  page.includes('<h1>Bids and Procurement</h1>')&&
  page.includes('The City of Fargo uses Bonfire to list current procurement opportunities'))
 const bounds=headings.map(h=>{
  const marker='<h2>'+h+'</h2>'
  check(page.split(marker).length===2)
  return [page.indexOf(marker),page.indexOf(marker)+marker.length]
 })
 const seen=new Set(),out=[]
 for(let i=0;i<2;i++){
  const section=page.slice(bounds[i][1],bounds[i+1][0])
  if(section===prefix)continue
  const table=section.slice(prefix.length)
  const key=/^<div class="tableContainer"><table class="table expandable hovertable" id="([a-f0-9]{24})">/.exec(table)
  check(section.startsWith(prefix)&&key)
  const column=n=>key[1]+'_0_'+n
  const heading=(n,text)=>'<th id="'+column(n)+'" role="columnheader" scope="col"><p>'+text+'</p></th>'
  const start=key[0]+'<thead><tr>'+heading(0,'Project')+heading(1,'Closing Date &amp; Time')+'</tr></thead><tbody>'
  const end='</tbody></table></div>'
  check(table.startsWith(start)&&table.endsWith(end))
  const rows=table.slice(start.length,-end.length).split('<tr>')
  check(rows.shift()===''&&rows.length>0&&rows.length<=60)
  for(const row of rows){
   const parts=row.split('</p></td><td headers="'+column(1)+'"><p>')
   const link='<td headers="'+column(0)+'"><p><a href="'+portal+'">'
   check(parts.length===2&&parts[0].startsWith(link)&&parts[0].endsWith('</a>'))
   const raw=parts[0].slice(link.length,-4)
   check(/^[A-Za-z0-9][A-Za-z0-9 .,'&#;():/-]{3,125}$/.test(raw)&&!/&(?!(?:amp|#39);)\S+;/i.test(raw))
   const label=clean(raw),slug=label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'')
   check(slug.length>=4&&!seen.has(slug)&&!/\b(?:draft|request for information|superseded|extended|retract\w*)\b/i.test(label))
   seen.add(slug)
   const m=/^([A-Z][a-z]+, ([A-Z][a-z]+) ([1-9]\d?), (20\d\d)) @ ((?:[1-9]|1[0-2]):[0-5]\d [AP]M)<\/p><\/td><\/tr>$/.exec(parts[1])
   const due=m&&day((months.indexOf(m[2])+1)+'/'+m[3]+'/'+m[4])
   check(due&&full.format(new Date(due))===m[1])
   // Keep the local key stable across extensions and table reordering.
   // The unzoned time is revision evidence only.
   out.push({id:'Fargo-'+slug,label,due,revision:(i?'ITB ':'RFP ')+m[5]})
  }
 }
 check(out.length)
 return out
}
