// Public issuer tables only. Never visit the registration service or files.
// Keep the listed clock as revision evidence, without inferring a cutoff zone.
const sites={
 ums:['ME','University of Maine System','https://www.maine.edu/strategic-procurement/upcoming-bids/',
  'Bids - Upcoming - University of Maine System'],
 occmi:['MI','Oakland Community College','https://www.oaklandcc.edu/purchasing/bid-opportunities',
  'Bid Opportunities | Oakland County, MI | Oakland Community College']
}
function check(valid){if(!valid)throw Error('layout')}
function between(text,start,end){
 const parts=text.split(start)
 check(parts.length===2)
 const body=parts[1].split(end)
 check(body.length===2)
 return body[0]
}
function grid(body,width,tag){
 const parts=body.split('<tr>')
 check(parts.shift()===''&&parts.length>0&&parts.length<=100)
 return parts.map(row=>{
  const cells=row.split(tag)
  check(cells.shift()===''&&cells.length===width&&row.endsWith('</td></tr>'))
  return cells.map((cell,i)=>{
   const ending=i===width-1?'</td></tr>':'</td>'
   check(cell.endsWith(ending)&&!/<\/?(?:td|tr)\b/i.test(cell.slice(0,-ending.length)))
   return cell.slice(0,-ending.length)
  })
 })
}
function maine(page,day){
 const header='<table><thead><tr><th>Bid #</th><th>Due Date</th><th>Due Time</th><th>Commodity</th><th>Attachments</th><th>Addenda</th></tr></thead><tbody>'
 check(page.split('<table').length===2&&page.includes(' ums-procurement-table '))
 const body=between(page,header,'</tbody></table>')
 return grid(body,6,'<td>').map(([id,date,time,primary,attachments,addenda])=>{
  const m=/^(\d{1,2})-([A-Z][a-z]{2})-(20\d\d)$/.exec(date)
  check(/^20\d\d-\d{3}$/.test(id)&&m&&/^(?:0?[1-9]|1[0-2]):[0-5]\d [ap]m$/.test(time))
  const month='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(m[2])+1
  const due=day(month+'/'+m[1]+'/'+m[3])
  function files(cell,empty){
   if(cell===empty)return []
   const links=cell.split('<br/>')
   check(links.length<=25)
   return links.map(link=>{
    const a=/^<a href='(https:\/\/www\.maine\.edu\/strategic-procurement\/wp-content\/uploads\/sites\/5\/20\d\d\/(?:0[1-9]|1[012])\/([a-zA-Z0-9_-]{1,150}\.(?:pdf|xlsx?|docx?)))' target='_blank'>([^<>]+)<\/a>$/.exec(link)
    check(a&&a[2]===a[3]&&!/cancel|withdraw|postpon|rescind|award/i.test(a[2])&&a[2].match(/20\d\d-\d{3}(?!\d)/g)?.join()===id)
    return a[1]
   })
  }
  const main=files(primary),extra=files(attachments,'No attachment file(s) available'),updates=files(addenda,'No addenda file(s) available')
  check(main.length===1)
  const filename=main[0].split('/').pop()
  const title=filename.match(/^20\d\d-\d{3}-((?:RFP|RFQ|IFB|RFB)-[A-Za-z0-9_-]+)\.pdf$/)
  check(title&&!/amend|addend|attachment/i.test(filename))
  return {id,due,time,href:main[0],label:title[1].replace(/[-_]+/g,' '),files:[extra,updates],amended:updates.length>0}
 })
}
function oakland(page,day,clean){
 const title='<h2 class="page__title type--orange">'
 const section=between(page,title+'Current Bid Opportunities</h2>',title+'Past Bid Opportunities</h2>')
 const td='<td style="width: 33%;">'
 const header='<div class="table-responsive"><table class="table table-striped"><tbody><tr>'+
  ['Bid Release Date','Project Description &amp; Bid No.','Bid Due Date'].map(h=>td+'<strong>'+h+'</strong></td>').join('')+'</tr>'
 const end='</tbody></table></div>'
 check(section.startsWith(header)&&section.endsWith(end))
 const rows=grid(section.slice(header.length,-end.length),3,td)
 const date=value=>/^\d{1,2}\/\d{1,2}\/20\d\d$/.test(value)&&day(value)
 return rows.filter(row=>!row.every(x=>x==='&nbsp;')).map(([released,subject,stamp])=>{
  const link=/^<a title="([^"<>]+)" href="https:\/\/www\.bidnetdirect\.com\/mitn\/oaklandcommunitycollege" target="_blank" rel="noopener">([^<>]+)<\/a>$/.exec(subject)
  check(link&&link[1]===link[2])
  const info=clean(link[2]).match(/^(\d\d-\d{3}-[A-Z]{2}) (?:- )?(.+)$/)
  const match=/^(\d\d?\/\d\d?\/20\d\d) @ ((?:0?[1-9]|1[0-2])(?::[0-5]\d)?[AP]M (?:EST|EDT))$/.exec(stamp)
  const posted=date(released),due=match&&date(match[1])
  check(info&&posted&&due&&posted<=due)
  return {id:info[1],label:info[2],posted,due,time:match[2]}
 })
}
export function campusTable(b,html,add,at,day,clean,publishable,summaries){
 const [state,buyer,url,title]=sites[b.key]||[]
 check(state&&state===b.state&&buyer===b.name&&url===b.url&&Number.isFinite(Date.parse(at)))
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&page.includes('<title>'+title+'</title>')&&
  page.split('rel="canonical"').length===2&&page.includes('<link rel="canonical" href="'+url+'">'))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const rows=b.key==='ums'?maine(page,day):oakland(page,day,clean)
 const ids=new Set()
 for(const {id,label,due,time,posted,href,files,amended} of rows){
  check(!ids.has(id)&&due&&Date.parse(due)-Date.parse(today)<=366*86400000&&(!posted||posted<=today)&&
   publishable(label)&&label.length<=140&&!/cancel|withdraw|postpon|rescind|award|\bRFI\b|�/i.test(label))
  ids.add(id)
  if(due<today)continue
  if(files)summaries?.set(id,JSON.stringify(files))
  add(id,label,due,href||url,buyer,posted,time+(amended?' addenda':''),null,null,{amended})
 }
}
