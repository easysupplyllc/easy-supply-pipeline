// Treasury's statewide legal register is independent of NJSTART. Its
// visible date is publication. The filename supplies a recency filter,
// never a response deadline. Keep one stable register link per code.
const url='https://www.nj.gov/treasury/purchase/'
const check=ok=>{if(!ok)throw Error('layout')}
const heading='<a name="rfp" id="rfp"></a>Legal and Special Notices </h4><table id="special" class="display" cellspacing="0" width="100%"><thead><tr><th>Date</th><th>Title</th></tr></thead><tbody>'
const end='</tbody></table><div class="text-center"><a href="specialnotices/archive.shtml"'
function compact(s){
 const iso=s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6)
 check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso+'T'))
 return iso
}
export function njDpp(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='njdpp'&&b.name==='New Jersey Treasury · DPP legal notices'&&b.state==='NJ'&&b.url===url&&b.limited===true&&!b.fips)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 const [head,grid,...extra]=page.split(heading)
 check(!extra.length&&grid&&page.endsWith('</html>')&&head.includes('<title>NJ Division of Purchase and Property</title>')&&
  page.split('id="special"').length===2&&!/<(?:base|template)\b/i.test(page))
 const parts=grid.split(end)
 check(parts.length===2&&!parts[0].includes('</tbody>'))
 const rows=parts[0].split('<tr>')
 check(rows.shift()===''&&rows.length>0&&rows.length<=1200)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const latest=new Map()
 let last=today
 for(const row of rows.slice(0,40)){
  const cell=/^<td>(\d{1,2}\.\d{1,2}\.20\d\d)<\/td><td><a href="specialnotices\/([^"<>/]+\.pdf)" target="_blank">([^<>]+)<\/a><i class="fa fa-file-pdf text-pdf"><\/i><\/td><\/tr>$/.exec(row)
  check(cell)
  const posted=day(cell[1].replaceAll('.','/')),text=clean(cell[3])
  check(posted&&posted<=last)
  last=posted
  if(/^Special Notice\b/i.test(text)&&!/DPP|solicitation|cancel|withdraw/i.test(text+cell[2]))continue
  const file=/^NJDPP- ?(\d\dDPP\d{5}) ?-(20\d{6})-(20\d{6})_((?:[01]\d|2[0-3])[0-5]\d[0-5]\d)\.pdf$/.exec(cell[2])
  const m=/^NOTICE OF BID SOLICITATION( - BID AMENDMENT)?: (\d\dDPP\d{5}) - (T\d{4}[A-Z]?\b.{3,410})$/i.exec(text)
  check(file&&m&&file[1]===m[2]&&publishable(text)&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069�]|cancel|withdraw|postpon|rescind|\b(?:closed|award|RFI|draft)\b/i.test(text))
  const id=file[1],hint=compact(file[2]),created=compact(file[3])
  check(created<=posted&&Date.parse(posted)-Date.parse(created)<=7*86400000&&
   posted<=hint&&Date.parse(hint)-Date.parse(posted)<=366*86400000)
  // A revised date can move either way. Never pick the furthest date
  // or revive an expired correction by filtering before grouping.
  const prior=latest.get(id)
  if(prior){
   check(prior.posted!==posted&&prior.tag===m[3].split(/\b/)[0])
   continue
  }
  latest.set(id,{posted,hint,tag:m[3].split(/\b/)[0],label:m[3],revision:cell[2],amended:!!m[1]})
 }
 let active=0
 for(const [id,r] of latest){
  if(r.hint<today)continue
  summaries?.set(id,JSON.stringify([r.revision,r.label,r.amended]))
  add(id,r.label,null,url+'#rfp','Division of Purchase and Property',r.posted,r.amended?'Amended':'Notice')
  active++
 }
 check(active)
}
