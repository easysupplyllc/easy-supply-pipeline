// Statewide public works bulletins only. Keep the human listing as the
// route. Documents and eligibility flags influence review, never approval.
const al='https://alabamabuilds.gov/AdvertisementBids'
const il='https://cdb.illinois.gov/procurement/solicitations2.html'
const model='/content/soi/cdb/en/procurement/solicitations2/jcr:content/responsivegrid/container/container_copy/contentfragmentlist.model.json'
const files='/content/dam/soi/en/web/cdb/content-fragments/solicitations/'
const check=ok=>{if(!ok)throw Error('layout')}
const central=at=>new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
function subject(value,publishable){
 check(typeof value==='string'&&value.length<=145&&publishable(value)&&
  /^[A-Za-z0-9][A-Za-z0-9 .,:;_()&#'’–/-]*$/.test(value)&&
  !/cancel|withdraw|postpon|suspend|reject|closed|award|results?|addend|date change|\bRFI\b|\d+[/-]\d+[/-]20\d\d|&[#\w]+;/i.test(value))
 return value
}
// Both long project titles and buyer names are abbreviated in the
// visible cell. All three tooltip copies must agree with its prefix.
function full(cell,clean){
 if(!/[<>]/.test(cell))return clean(cell)
 const m=/^([^<>]+) <span>\.\.\. <a alt="([^"<>]+)" data-toggle="tooltip" data-html="true" data-placement="right" href="#" title="\2"><img alt="\2" src="\/Images\/blue_question_mark.png" height="17" \/><\/a><\/span>$/.exec(cell)
 check(m&&clean(m[2]).startsWith(clean(m[1])))
 return clean(m[2])
}
const headers='Build ID# Municipality Municipality County County Authority Category Authority Category Authority Entity Authority Entity Project Name Trades Trades PDF Prequal Required Prequal Required Prebid Meeting Prebid Meeting Due Date Bid Due Date/End Posting Date Date Posted'
export function alBuilds(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='albuilds'&&b.state==='AL'&&b.url===al&&b.limited===true&&!b.fips&&!b.site&&
  b.name==='Alabama Builds · statewide public works')
 const today=central(at)
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  page.includes('<title>Advertisements for Bids - Alabama Builds</title>')&&
  page.includes('Legal Notices for Public Works Projects')&&page.split('id="advertisementTable"').length===2)
 const table=page.split('<table id="advertisementTable" ')
 check(table.length===2&&table[1].includes('</table>'))
 const parts=table[1].split('</table>')[0].split(' <thead> ')
 check(parts.length===2&&!/<table\b/i.test(parts[1]))
 const [head,...body]=parts[1].split('</thead> ')
 check(body.length===1&&clean(head)===headers&&head.split('<th').length===23)
 const rows=body[0].split('</tr> ')
 check(rows.pop()===''&&rows.length>0&&rows.length<=300)
 const ids=new Set(),docs=new Set()
 for(const row of rows){
  check(row.startsWith('<tr> ')&&!/<(?:tr|script|template)\b/i.test(row.slice(5)))
  const cells=row.slice(5).split('</td> ')
  check(cells.pop()===''&&cells.length===22)
  const values=cells.map(c=>{
   const parts=/^<td(?: style="display:none"| width="\d+(?:px)?")?>(.*)$/.exec(c)
   check(parts&&!/<td\b/i.test(parts[1]))
   return parts[1].trim()
  })
  const id=values[0]
  // Index 20 is a hidden end-of-posting value. Only 17 says Due Date.
  check(/^20\d{6}$/.test(id)&&!ids.has(id)&&cells[17].startsWith('<td>')&&
   cells[21].startsWith('<td style="display:none">')&&[17,21].every(i=>/^\d\d\/\d\d\/20\d\d$/.test(values[i])))
  ids.add(id)
  const due=day(values[17]),posted=day(values[21])
  check(due&&posted&&posted<=today&&posted<=due&&Date.parse(due)-Date.parse(today)<=366*86400000)
  if(due<today)continue
  const buyer=subject(full(values[8],clean),publishable),title=subject(full(values[9],clean),publishable)
  check(!/[<>]/.test(values[7])&&buyer===clean(values[7])&&cells[9].startsWith('<td width="175">'))
  const doc=/^<a target="_blank" alt="Download bid" style="text-decoration:none" href="\/AdvertisementBids\/DownloadFile\?AdvertisementId=([1-9]\d{0,9})&amp;AdvertisementType=AFB"><center><img alt="Download advertisement" src="\/Images\/adobe-icon-png.png" height="28" \/><\/center><\/a>$/.exec(values[12])
  check(doc&&!docs.has(doc[1]))
  docs.add(doc[1])
  for(const n of [13,15]){
   const flag=values[n]
   check(['Yes','No'].includes(flag)&&values[n+1]==='<center><input disabled class="myCheckBox" aria-label="'+flag+'" type="checkbox"'+(flag==='Yes'?' checked="checked"':'')+' /></center>')
  }
  check(!/cancel|withdraw|postpon|suspend/i.test(row))
  summaries?.set(id,JSON.stringify([buyer,title,posted,due,doc[1],values[13],values[15],values[10],values[1],values[3],values[5]]))
  add(id,title,due,al,buyer,posted,(values[13]==='Yes'?'prequal ':'')+(values[15]==='Yes'?'prebid':''))
 }
}
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const longDate=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'2-digit',year:'numeric'})
export function ilCdb(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='ilcdb'&&b.state==='IL'&&b.url==='https://cdb.illinois.gov'+model&&b.site===il&&
  b.limited===true&&!b.fips&&b.name==='Illinois CDB · statewide construction bulletin')
 const today=central(at)
 let data
 try{data=JSON.parse(html)}catch{throw Error('layout')}
 check(data?.apiModelJsonPath===model&&data.modelPath==='/conf/cdb/settings/dam/cfm/models/solicitations'&&
  data.overrideClass==='cf-future-list'&&data.orderBy==='bidDate'&&data.sortOrder==='asc'&&
  Array.isArray(data.listItems)&&data.listItems.length<=2500)
 const ids=new Set()
 // The public model includes several years of closed projects. Verify
 // dates first so a damaged row cannot silently fall out of the sample.
 for(const r of data.listItems){
  check(r&&typeof r.bidDate==='string'&&r.bidDate===r.bidDateOnlyDate+' '+r.bidDateOnlyTime&&
   /^20\d\d$/.test(r.eoCalendarYear)&&/^\d\d$/.test(r.eoCalendarDate))
  const due=day((months.indexOf(r.eoCalendarMonth)+1)+'/'+r.eoCalendarDate+'/'+r.eoCalendarYear)
  check(due&&longDate.format(Date.parse(due))===r.bidDateOnlyDate)
  if(due<today)continue
  const id=r.project,path=r.meta?.detailsLink,clock=/^(0?[1-9]|1[012]):([0-5]\d) ([AP]M)$/.exec(r.bidDateOnlyTime)
  check(clock&&String(+clock[1]%12+(clock[3]==='PM'?12:0)).padStart(2,'0')===r.eoCalendarHours&&clock[2]===r.eoCalendarMinutes)
  check(typeof id==='string'&&/^\d{3}-\d{3}-\d{3}$/.test(id)&&!ids.has(id)&&
   Date.parse(due)-Date.parse(today)<=366*86400000&&['Original','Rebid','Revised'].includes(r.bidType))
  ids.add(id)
  check(typeof path==='string'&&path.startsWith(files+id)&&/^(?:-|%20)(?:[A-Za-z0-9_()-]|%20){1,135}\.pdf$/.test(path.slice(files.length+id.length))&&
   !/cancel|withdraw|postpon|suspend|award|results/i.test(path))
  const title=subject(r.desc,publishable).trim(),trade=subject(r.trade,publishable).trim()
  check([r.city,r.county,r.estimate].every(v=>typeof v==='string'&&v.trim()&&v.length<=160&&publishable(v)))
  summaries?.set(id,JSON.stringify([title,trade,r.city,r.county,r.estimate,r.bidDate,r.bidType,path]))
  add(id,title,due,il,'Illinois Capital Development Board',null,r.bidType)
 }
}
