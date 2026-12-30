// Passaic County's public portal also shows pending, awarded and co-op
// tables using the same DOM id. Only the first, current table is in scope.
// The county requires an account for proposals. Never visit the detail URLs.
const passaicUrl='https://www.passaicbids.com/'
export function passaicCode(b){
 if(b.key==='county34013'&&b.format==='passaic'&&b.name==='Essex County, NJ'&&
    b.state==='NJ'&&b.fips==='34013'&&b.limited===true&&b.url==='https://essexcountynjprocure.org/')return b.fips
 if(b.key==='county34031'&&b.format==='passaic'&&b.name==='Passaic County, NJ'&&
    b.state==='NJ'&&b.fips==='34031'&&b.limited===true&&b.url===passaicUrl)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
function date(value){
 const [mm,dd,yyyy]=value.split('/'),iso=yyyy+'-'+mm+'-'+dd
 check(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))
 return iso
}
const start='<h2><i class="fas fa-file-alt"></i> Current Opportunities</h2></div> </div> <table id="example" class="display datatable" style="width:100%"> <thead> <tr> <th nowrap>#</th> <th nowrap>Title</th> <!--<th>Subject</th>--> <th>Date Issued</th> <th>Due Date</th> </tr> </thead> <tbody> '
const end=' </tbody> </table> <div class="row pt-3"> <div class="col-sm-12 bg-secondary pt-1"><h2><i class="fas fa-hourglass-half"></i> Pending Award Opportunities</h2>'
const row=/^<tr class="pointer" onclick="javascript:location.href='\/index\.php\/bids\/view\?rfp_session=(20\d{12})'"> <td style="width:10%;"><a href="\/bids\/view\?rfp_session=\1">((?:SB|RFQ|RFP|C)-\d{2}-\d{3})<\/a><\/td> <td style="width:60%;">([^<>]{3,170})<\/td> <!--<td style="width:40%;">[A-Za-z0-9 -]{0,80}<\/td>--> <td style="width:10%;">(\d\d\/\d\d\/20\d\d)<\/td> <td style="width:10%;">(\d\d\/\d\d\/20\d\d)<\/td> <\/tr>$/
const essexRow=/^<tr class="pointer" onclick="javascript:location.href='\/index\.php\/bids\/view\?rfp_session=(20\d{12}(?:-R-\d{1,8})?)'"> <td style="width:10%;"><a href="\/bids\/view\?rfp_session=\1">((?:\d{2}-\d{3}(?:-[AR])?|CC\/RFP #\d{2} V-\d{3}))<\/a><\/td> <td style="width:60%;">([^<>]{3,170})<\/td> <!--<td style="width:40%;">[A-Za-z0-9 -]{0,80}<\/td>--> <td style="width:10%;">(\d\d\/\d\d\/20\d\d)<\/td> <td style="width:10%;">(\d\d\/\d\d\/20\d\d)<\/td> <\/tr>$/
export function passaic(b,html,add,today){
 check(passaicCode(b)&&/^20\d\d-\d\d-\d\d$/.test(today))
 const essex=b.fips==='34013',url=b.url
 const page=html.replace(/\s+/g,' ').trim()
 const [intro,rest,...extra]=page.split(start)
 check(rest&&!extra.length&&!/<base\b/i.test(page)&&page.endsWith('</html>')&&
  intro.includes('<title>Purchasing Portal</title>')&&!/<table\b/i.test(intro)&&
  intro.includes(essex?'On the Essex County Purchasing Portal, vendors are required to sign up to download bids':'On the Passaic County Purchasing Portal, vendors are required to sign up to download bid proposals')&&
  page.includes('<input type="hidden" class="base_url" value="'+url+'">')&&
  page.split(/Current Opportunities<\/h2>/i).length===2&&(page.match(/<table\b/gi)||[]).length===4&&
  (page.match(/<\/table>/gi)||[]).length===4)
 const [body,history,...others]=rest.split(end)
 check(!others.length&&history?.includes(' Awarded Contracts</h2>')&&history.includes(' Voluntary Co-Ops</h2>'))
 const ids=new Set(),refs=new Set(),records=[]
 // Require complete rows and consistent identifiers on both anchors.
 const parts=body.split(' </tr> ')
 check(parts.length<=100&&body.endsWith(' </tr>'))
 const inactive=new Set(Array.from(history.matchAll(/rfp_session=(20\d{12})/g),m=>m[1]))
 for(const [pos,part] of parts.entries()){
  const m=(essex?essexRow:row).exec(pos===parts.length-1?part:part+' </tr>')
  check(m)
  const [,ref,id,title,issued,closing]=m
  const label=title.replaceAll('&amp;','&').trim(),posted=date(issued),due=date(closing)
  if(essex&&due<today)continue
  check(!ids.has(id)&&!refs.has(ref)&&!inactive.has(ref)&&posted<=today&&posted<=due&&
   /^[A-Za-z0-9 &.,%#'’()–\/-]{3,145}$/.test(label)&&/[a-z]{3}/i.test(label)&&
   !/cancel|withdraw|postpon|rescind|award|closed|ignore |instructions|prompt|www\.|\d{3}[ .-]\d{3}[ .-]\d{4}|addend|amend|extended|^RFI\b|^sole source|^intent to/i.test(label))
  ids.add(id)
  refs.add(ref)
  records.push([id,label,due,url,b.name,posted,'Listing '+ref])
 }
 check(records.some(r=>r[2]>=today))
 for(const args of records)add(...args)
}
