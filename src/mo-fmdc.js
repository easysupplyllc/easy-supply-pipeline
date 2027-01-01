// Missouri OA combines current IFBs and historical results in one table.
// Never use the plan room, forecast dates or a result as a solicitation.
const url='https://oa.mo.gov/facilities/bid-opportunities/projects-bidding'
const files='https://oa.mo.gov/sites/default/files/bid-opportunities/'
const columns=['title-1','title','title-2','field-bidopp-bid-addendum-file','field-bidopp-cancelled']
const check=ok=>{if(!ok)throw Error('layout')}
function documentLink(link,id,iso,name){
 const m=/^<a aria-label="([^"]+)" href="([^"]+)">([^<>]+)<\/a>$/.exec(link)
 check(m&&m[1]===name+' '+id+' '+iso+' 00:00:00'&&m[3]===name&&m[2].startsWith(files))
 const filename=m[2].slice(files.length)
 check(filename.replaceAll('%20',' ').split(/[^A-Za-z0-9-]+/).includes(id)&&/^(?:[a-zA-Z0-9_.()-]|%20|%23|%26){1,160}\.pdf$/.test(filename))
}
export function moFmdc(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='mofmdc'&&b.state==='MO'&&b.url===url&&b.limited===true&&!b.fips&&
  b.name==='Missouri OA · statewide facilities bids'&&Number.isFinite(Date.parse(at)))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&page.split('rel="canonical"').length===2&&
  page.includes('<link rel="canonical" href="'+url+'" />')&&page.includes('<title>Projects Bidding | Office of Administration</title>'))
 const parts=page.split(/<table\b[^>]*>|<\/table>/i)
 check(parts.length===3&&parts[1].startsWith(' <thead>')&&parts[1].endsWith('</tbody> '))
 const section=parts[1].split('</thead> <tbody>')
 check(section.length===2&&clean(section[0])==='Project Number Project Title Bid Date/ IFB/ RFQ/Electronic Plans Bid Addendum(s) Bid Results/ Awarded Contractor')
 const rows=section[1].slice(0,-'</tbody> '.length).trim().split('</tr>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=600)
 const ids=new Set()
 for(const [i,row] of rows.entries()){
  const cells=row.trim().split('</td>')
  check(cells.pop()===''&&cells.length===5)
  const tag='<tr class="'+(i%2?'even':'odd')+(i===0?' views-row-first':'')+(i===rows.length-1?' views-row-last':'')+'">'
  check(cells[0].startsWith(tag))
  cells[0]=cells[0].slice(tag.length)
  const [id,title,docs,changes,result]=cells.map((cell,j)=>{
   const prefix='<td class="views-field views-field-'+columns[j]+(j===3?'':' views-align-center')+'">'
   check(cell.trim().startsWith(prefix)&&!/<tr\b/i.test(cell))
   return cell.trim().slice(prefix.length).trim()
  })
  const stamp=/^(?:<s>([0-9/]+)<\/s><br \/>)*(\d{1,2}\/\d{1,2}\/20\d\d)<br>/.exec(docs)
  const due=stamp&&day(stamp[2])
  check(due)
  if(due<today)continue
  check(/^[A-Z]\d{4}-\d{2}$/.test(id)&&!ids.has(id)&&Date.parse(due)-Date.parse(today)<=366*86400000)
  ids.add(id)
  if(/cancel|withdraw|reject|awarded|bid results/i.test(result))continue
  check(!result.replace(/<br>| /g,'')&&!/cancel|withdraw|postpon|suspend|award|reject|closed|\bRFI\b|�/i.test([title,docs,changes].join(' ')))
  const fields=/^<p><strong>([^<>]+)<\/strong><br \/> ?([^<>]+)<br \/> ?([^<>]+)<\/p>$/.exec(title.replace(' <p> </p>',''))
  check(fields)
  const [subject,site,city]=fields.slice(1).map(x=>clean(x))
  const label=subject+' · '+site+', '+city
  check(label.length<=145&&[subject,site,city].every(s=>publishable(s)&&/^[A-Za-z0-9][A-Za-z0-9 .,():&'#/-]*$/.test(s)))
  const invitations=docs.match(/<a [^>]*>Invitation for Bid<\/a>/g)||[]
  check(invitations.length===1&&docs.split('Invitation for Bid').length===3)
  documentLink(invitations[0],id,due,'Invitation for Bid')
  const amendments=changes?changes.split('<br>'):[]
  check(!/\d{1,2}\/\d{1,2}\/20\d\d/.test(clean(docs.slice(stamp[0].length))))
  if(stamp[1]){
   const previous=[...stamp[0].matchAll(/<s>([^<]+)<\/s>/g)].map(m=>day(m[1]))
   check(amendments.length&&previous.every(d=>d&&d!==due))
  }
  amendments.forEach((link,index)=>documentLink(link,id,due,'Addendum #'+(index+1)))
  // Keep only a change digest for screening. The board exposes the current
  // invitation and all amendments together, even after file replacements.
  summaries?.set(id,JSON.stringify([id,title,docs,changes]))
  add(id,label,due,url,'Missouri Office of Administration',null,amendments.length?'Addenda '+amendments.length:'')
 }
}
