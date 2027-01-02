import {lake,lakeUrl,lakeMichiganCode,enfield,merrimack} from './local-rfps.js'
import {derry} from './derry.js'
import {newton} from './newton.js'
import {randolph} from './randolph.js'
import {fondDuLac} from './fond-du-lac.js'
import {advertisedCT} from './ct-advertised.js'
import {dover,cassRoad,centralArkansas} from './posted-files.js'
import {stMarys} from './st-marys-schools.js'
import {education,corrections} from './idaho-notices.js'
// Opening notices are useful for discovery, but do not establish a receipt
// deadline. Bind each listing to the buyer page, never the contact/link cell.
const issuers={
 merrimacknh:['NH','Town of Merrimack, NH','https://www.merrimacknh.gov/322/Bid-Opportunities',
  'Bid Opportunities | Merrimack, NH',merrimack],
 county26085:['MI','Lake County, MI',lakeUrl,'Projects &#038; Bids &#8211; Lake County',lake],
 enfieldnh:['NH','Town of Enfield, NH','https://www.enfieldnh.gov/enfield-projects/page/requests-proposals-rfps-qualifications-rfqs',
  'Requests for Proposals (RFPs) &amp; Qualifications (RFQs) | Enfield NH',enfield],
 derrynh:['NH','Derry Cooperative School District','https://www.sau10.nh.gov/about/bids-rfps',
  'Bids &amp; RFPs | About',derry],
 newtonks:['KS','City of Newton, KS','https://www.newtonkansas.com/Departments/Public-Works/Engineering/Requests-for-ProposalsBids',
  'Requests for Proposals/Bids | City of Newton, KS',newton],
 randwv:['WV','Randolph County School District','https://boe.rand.k12.wv.us/o/rcsd/page/rfp-bid-request',
  'RFP &amp; Bid Request | Randolph County School District',randolph],
 fdlwi:['WI','City of Fond du Lac, WI','https://www.fdl.wi.gov/administration/purchasing/bids-proposals-quotes/',
  'Bids, Proposals &amp; Quotes - Administration - City of Fond du Lac',fondDuLac],
 dovernh:['NH','City of Dover, NH','https://www.dover.nh.gov/government/city-operations/finance/bids/','Bids',dover],
 ctdot:['CT','Connecticut Department of Transportation','https://contractsqanda.dot.ct.gov/Proposals.aspx',
  ' Projects Advertised ',advertisedCT],
 cassmi:['MI','Cass County Road Commission','https://casscoroadmi.gov/bids-equipment-for-sale/',
  'Bids &amp; Equipment For Sale - Cass County Road Commission - Michigan',cassRoad],
 ucaar:['AR','University of Central Arkansas','https://uca.edu/procurement/current-bids/',
  'Current Bids, RFPs, and RFQs',centralArkansas],
 smcps:['MD',"St. Mary's County Public Schools",'https://www.smcps.org/page/purchasing/',
  'Purchasing | St. Mary&#x27;s County Public Schools',stMarys],
 pvdri:['RI','City of Providence','https://www.providenceri.gov/purchasing/openrfpsummary/',
  'City of Providence Current Bids - City of Providence',providence],
 jsual:['AL','Jacksonville State University','https://www.jsu.edu/purchasing/current-bids.html',
  'Current Bid Opportunities - | Procurement &amp; Fixed Assets ',jacksonville],
 esuhsd:['CA','East Side Union High School District','https://www.esuhsd.org/Community/Purchasing/General-Purchasing/Current-RFQs-RFPs--Bids/index.html',
  'East Side Union High School District - Current RFQs, RFPs, & Bids',eastSide],
 marshall:['WV','Marshall University','https://www.marshall.edu/procurement-services/resources/bids-and-proposals/',
  'Bid and Proposal Opportunities &#8211; Procurement Services',marshall],
 idsde:['ID','Idaho Department of Education','https://www.sde.idaho.gov/contracting-opportunities/',
  'Contracting Opportunities - Idaho Department of Education',education],
 idjc:['ID','Idaho Department of Juvenile Corrections','https://www.idjc.idaho.gov/about/bidding-opportunities/',
  'Bidding Opportunities | Juvenile Corrections',corrections],
 westfield:['MA','Westfield State University','https://westfield.ma.edu/offices/open-general-bids',
  'Open General Bids | Westfield State University',westfield],
 wvpa:['WV','West Virginia Parkways Authority','https://turnpike.wv.gov/about-us/doing-business-us',
  'Doing Business With Us | WV Parkways Authority',parkways]
}
const check=ok=>{if(!ok)throw Error('layout')}
function section(page,start,end){
 const parts=page.split(start)
 check(parts.length===2)
 const body=parts[1].split(end)
 check(body.length===2)
 return body[0]
}
function date(value,day){
 const m=/^([A-Z][a-z]+) (\d\d?), (20\d\d)$/.exec(value)
 check(m)
 const month='January February March April May June July August September October November December'.split(' ').indexOf(m[1])+1
 const iso=day(month+'/'+m[2]+'/'+m[3])
 check(iso)
 return iso
}
// The third column lists an opening. Conference and question times are
// never receipt deadlines. Keep the issuer route, not the tenant or files.
function marshall(page,day,clean,today){
 const header='<table class="table table-bordered table-striped lg:table-wrapped"><thead><tr>'+
  '<th>Solicitation Number</th><th>Description</th><th>Opening Date &amp; Time</th></tr></thead><tbody>'
 check(page.split('<table').length===2)
 const rows=section(page,header,'</tbody></table>').split('<tr><td>')
 check(rows.shift()===''&&rows.length>0&&rows.length<=80)
 const out=[],seen=new Set(),projects=new Set()
 for(const row of rows){
  const cells=row.slice(0,-10).split('</td><td>')
  check(row.endsWith('</td></tr>')&&cells.length===3&&!cells.some(v=>/<\/?(?:tr|td)\b/i.test(v)))
  const [links,description,stamp]=cells
  const m=/^([A-Z][a-z]+ \d\d?, 20\d\d) at ((?:1[012]|[1-9]):[0-5]\d[ap]m (?:EST|EDT))$/.exec(stamp)
  check(m)
  const opening=date(m[1],day)
  if(opening<today)continue
  const files=links.split('</a>')
  const project=/^<\/li><\/ul><p><a href="https:\/\/marshall\.bonfirehub\.com\/projects\/([1-9]\d{1,10})\/details">Bonfire Link$/
  check(files.pop()===''&&files.length>=3&&files.length<=24)
  const route=project.exec(files.pop())
  check(route&&!projects.has(route[1]))
  projects.add(route[1])
  const main=/^<a href="https:\/\/www\.marshall\.edu\/procurement-services\/wp-content\/uploads\/sites\/321\/20\d\d\/(?:0[1-9]|1[012])\/(MU\d\d[A-Z0-9]{2,24})-[A-Za-z0-9_-]+\.pdf">(MU\d\d[A-Z0-9]+)$/.exec(files.shift())
  check(main&&main[1]===main[2]&&!seen.has(main[1]))
  const id=main[1]
  seen.add(id)
  for(const [i,link] of files.entries()){
   const prefix=i?'</li><li>':'</p><ul><li>'
   const a=/^<a href="https:\/\/www\.marshall\.edu\/procurement-services\/wp-content\/uploads\/sites\/321\/20\d\d\/(?:0[1-9]|1[012])\/(MU\d\d[A-Z0-9]+)-[A-Za-z0-9_-]+\.(?:pdf|xlsx|docx)">[^<>]+$/.exec(link.slice(prefix.length))
   check(link.startsWith(prefix)&&a&&a[1]===id)
  }
  const title=/^Request for Bid Proposal (?:–|&#8211;) (MU\d\d[A-Z0-9]+) (?:–|&#8211;) ([^<>]+)<\/p><ul><li>/.exec(description)
  check(title&&title[1]===id&&description.endsWith('</li></ul>')&&
   !/cancel|withdraw|closed|award|rescind|postpon|reject|retract|new deadline/i.test(clean(description)+' '+links))
  const label=clean(title[2]).replace(/ at Marshall University in Huntington, WV\.$/,'')
  out.push({id,label,opening,revision:m[2],summary:JSON.stringify([links,clean(description)]),
   amended:/amend|addend|revised/i.test(links)})
 }
 return out
}
function westfield(page,day,clean,today){
 const header='<table><thead><tr><th>Date Posted</th><th>Requisition Number</th><th>Description</th><th>Contact Person</th><th>Opening Date</th><th>Addendum-<br>Date Issued</th></tr></thead><tbody>'
 check(page.split('<table').length===2&&page.includes('official source of information on all bids for Westfield State University.'))
 const body=section(page,header,'</tbody></table>')
 const rows=body.split('<tr>'),out=[]
 check(rows.shift()===''&&rows.length>0&&rows.length<=500)
 for(const row of rows){
  check(row.endsWith('</td></tr>')&&row.startsWith('<td>'))
  const cells=row.slice(4,-10).split('</td><td>')
  check(cells.length===6&&!cells.some(v=>/<\/?(?:tr|td)\b/i.test(v)))
  const [issue,id,name,contact,stamp,amend]=cells
  // The same table holds years of history, including old split-trade
  // clocks. Do not parse archived contact details or infer a year.
  const year=/\b(20\d\d)\b/.exec(clean(issue))
  check(year)
  if(+year[1]<+today.slice(0,4)-1)continue
  const posted=date(issue.replace(/^Sept /,'September '),day)
  check(posted<=today)
  if(Date.parse(today)-Date.parse(posted)>366*86400000)continue
  if(stamp.includes('/')){
   const old=[...clean(stamp).matchAll(/\b(\d\d?\/\d\d?\/(?:20)?\d\d)\b/g)]
   if(old.length&&old.every(x=>day(x[1])&&day(x[1])>=posted&&day(x[1])<today)&&
      !/\b20\d\d\b/.test(stamp))continue
  }
  const m=/^([A-Z][a-z]+ \d\d?, 20\d\d) via (Bonfire \(Euna\)|BidDocs)$/.exec(stamp)
  check(m)
  const opening=date(m[1],day)
  check(opening>=posted)
  if(opening<today)continue
  const route=m[2]==='BidDocs'?'<a href="https://www.biddocs.com">www.biddocs.com</a>':
   '<a href="https://eunasolutions.com/solutions/procurement/">https://eunasolutions.com/solutions/procurement/</a>'
  check(contact===route&&/^(?:RFP|Bid) # 20\d\d-\d{3,5}$/.test(id)&&!/[<>]/.test(name))
  check(amend===''||amend==='&nbsp;'||!/[<>]/.test(amend))
  const change=clean(amend)
  if(change){
   const revised=date(amend,day)
   check(revised>=posted&&revised<=today)
  }
  out.push({id,label:clean(name),opening,posted,revision:m[2]+' '+change,amended:!!change})
 }
 return out
}
function parkways(page,day,clean,today){
 const current=section(page,'<h2>Current Bid Opportunities</h2>','<p>Notice: RFP updates may be posted at any time.')
 check(current.startsWith('<p>The West Virginia Parkways Authority is accepting bids for the goods and services listed below.'))
 const parts=current.split('Charleston, WV, unless otherwise specified.</p>')
 check(parts.length===2&&!/Bid (?:Opening|Closing)\b/i.test(parts[0]))
 const body=parts[1].replace(/&nbsp;/g,' ').replace(/<\/?p>/g,'<br>').replace(/(?:<br>\s*)+/g,'\n').trim()
 const lines=body.split('\n'),out=[]
 check(lines.length>0&&lines.length<=150)
 for(let i=0;i<lines.length;){
  const title=lines[i++],stamp=lines[i++]
  const m=/^Bid (Opening|Closing) -\s+([A-Z][a-z]+), ([A-Z][a-z]+ \d\d?, 20\d\d) @\s*(1[012]|[1-9])(?::([0-5]\d))?\s*(AM|PM)$/.exec(stamp)
  const numeric=/^Bid Closing (\d\d?\/\d\d?\/20\d\d) (?:1[012]|[1-9]):[0-5]\d [AP]M$/.exec(stamp)
  check(m||numeric)
  const listed=m?date(m[3],day):day(numeric[1])
  check(listed&&/^<(?:strong>|a )/.test(title)&&/<\/strong>(?:<\/a>)?$/.test(title))
  if(lines[i]==='The Solicitation can be found at the below link:'){
   check(lines[i+1]==='<a href="https://prd311.wvoasis.gov/PRDVSS1X1ERP/Advantage4"><strong>https://prd311.wvoasis.gov/PRDVSS1X1ERP/Advantage4</strong></a>')
   i+=2
  }
  // Some past entries have inconsistent weekdays. Never correct the year
  // from the contract number or substitute an opening for a closing.
  if(listed<today)continue
  if(m)check(new Date(listed).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long'})===m[2])
  const event=/^<strong>([A-Z]{2,8}-\d{1,3}-\d\d) - ([^<>]+)<\/strong>$/.exec(title)
  const goods=/^<strong>(ARF[QP] TPK\d\d\*\d{1,4}) ([^<>]+)<\/strong>$/.exec(title)
  const pair=event||goods
  check(pair)
  const closing=numeric||m[1]==='Closing'
  out.push({id:pair[1],label:clean(pair[2]),...(closing?{due:listed}:{opening:listed}),revision:(closing?'close ':'open ')+(m?m[4]+':'+(m[5]||'00')+' '+m[6]:stamp.split(' ').slice(-2).join(' '))})
 }
 return out
}
// The district's "Bid Opening" precedes the receipt deadline. Keep it in
// revision evidence only. Never fetch the referenced packet or vendor site.
function eastSide(page,day,clean,today){
 const start="<div id='ccms-tabbedcontent-0' class='responsive-tabs responsive-tabs-left'>"
 const body=section(page,start,'<div class="row-zero clearfix"><div class="col-xs-12 col-lg-6">')
 const header=/^<h2>(20\d\d)-(20\d\d)<\/h2><div><div>/.exec(body)
 const end='</div>'.repeat(7)
 check(header&&Number(header[1])+1===Number(header[2])&&body.endsWith(end))
 const entries=body.slice(header[0].length,-end.length).split('<div><div><strong>')
 check(entries.shift()===''&&entries.length>0&&entries.length<=50&&page.split('Deadline:').length===entries.length+1)
 const rows=[]
 for(const entry of entries){
  const fields=entry.split('</strong></div><div><div><div>')
  const title=/^(RFP|RFQ|IFB) ([A-Z]{1,4}\d{5,8}) ([^<>]+)$/.exec(fields[0])
  check(fields.length===2&&title)
  const [kind,id,name]=title.slice(1)
  const parts=fields[1].split('</div></div><div>Bid Opening: ')
  const link=/^<a href="https:\/\/d16k74nzx9emoe\.cloudfront\.net\/([a-f0-9-]{36})\/([A-Za-z0-9_.()-]+(?:%20[A-Za-z0-9_.()-]+)*)\.pdf" target="_blank" rel="noopener">Bid Documents<\/a>$/.exec(parts[0])
  check(parts.length===2&&link&&link[2].startsWith(kind+'%20'+id+'%20'))
  const stamp=/^([^<>]+)<\/div><div>Deadline: ((?:1[012]|[1-9]):[0-5]\d [ap]m) on ([A-Z][a-z]+), ([^<>]+)<\/div><\/div><\/div>$/.exec(parts[1])
  check(stamp)
  const first=date(stamp[1],day),due=date(stamp[4],day)
  check(first<=due&&[header[1],header[2]].includes(due.slice(0,4))&&
   new Date(due).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long'})===stamp[3])
  if(due>=today)rows.push({id,label:clean(name),due,revision:kind+' '+first+' '+stamp[2],summary:parts[0]})
 }
 return rows
}
// Only the first content region contains invitations. The second is a
// vendor form. Do not request that form or follow any document links.
function jacksonville(page,day,clean,today){
 const region=n=>'<div aria-label=" Content Section '+n+' " class="wysiwygContent wrapper" role="region">'
 const body=section(page,region(1),'</div>'+region(2))
 const rows=body.split('</p>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=40&&
  page.split('must be received').length===rows.length+1)
 const result=[],seen=new Set()
 for(const row of rows){
  const start='<p class="p1"><span data-olk-copy-source="MessageBody">'
  const a=/^<a href="pdf\/([a-z0-9_-]{3,100}\.pdf)"(?: rel="noopener" target="_blank")?>([^<>]{3,160})<\/a><br\/>(.*)$/.exec(row.slice(start.length))
  check(row.startsWith(start)&&a)
  const [,file,title,text]=a
  const inside=text.endsWith('</span>')
  check(inside!==text.startsWith('</span>'))
  const clock=/^(RFP|Bids) must be received (before|by) ((?:1[012]|[1-9]):[0-5]\d [AP]M C[SD]T) ([A-Z][a-z]+ \d\d?, 20\d\d)$/.exec(inside?text.slice(0,-7):text.slice(7))
  check(clock)
  const due=date(clock[4],day)
  // Most PDFs encode the solicitation number. The unnumbered RFP
  // is bound to its verified public packet only for this exact listing.
  const code=/^(itb|rfp)jsu(\d\d)(\d{4})_[a-z0-9_]+\.pdf$/.exec(file)
  const label=clean(title)
  check(!/addend|amend|revis|cancel|postpon|withdraw|rescind|award|extend|retract/i.test(file+' '+label))
  if(code)check((code[1]==='rfp')===(clock[1]==='RFP'))
  else check(file==='rfp_for_promo_products.pdf'&&due==='2027-01-07'&&clock[1]==='RFP'&&
   title==='Promotional Products, Apparel and Other Related Items')
  const id=code?'JSU-'+code[2]+'-'+code[3]:'JSU-27-0004'
  check(!seen.has(id))
  seen.add(id)
  if(due>=today)result.push({id,label,due,revision:clock.slice(1,4).join(' '),summary:JSON.stringify([file,label])})
 }
 return result
}
export function issuerOpenings(b,html,add,at,day,clean,publishable,summaries){
 const [state,buyer,url,title,parse]=issuers[b.key]||[]
 check(state&&b.state===state&&b.name===buyer&&b.url===url&&b.limited===true)
 if(b.key==='county26085')check(lakeMichiganCode(b)&&Number.isFinite(Date.parse(at)))
 if(b.key==='enfieldnh'||b.key==='derrynh'||b.key==='newtonks'||b.key==='randwv'||b.key==='fdlwi'||b.key==='ctdot'||b.key==='dovernh'||b.key==='cassmi'||b.key==='ucaar')check(!b.site&&!b.fips&&Number.isFinite(Date.parse(at)))
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<template\b/i.test(page)&&page.includes('<title>'+title+'</title>'))
 if(b.key==='merrimacknh'){
  check(!b.site&&!b.fips&&Number.isFinite(Date.parse(at))&&!/<base\b|rel="canonical"/i.test(page)&&
   page.startsWith('<!DOCTYPE html>')&&page.includes('href="/322/Bid-Opportunities"')&&
   page.includes('>Bid Opportunities</a>'))
 }else if(b.key==='derrynh'){
  check(!/<base\b|rel="canonical"/i.test(page)&&page.split('<title>').length===2&&
   page.split('property="og:url"').length===2&&page.includes('<meta property="og:url" content="'+url+'" />'))
 }else if(b.key==='randwv'){
  check(!/<base\b/i.test(page)&&page.split('rel="canonical"').length===2&&
   page.includes('<link rel="canonical" href="https://boe.rand.k12.wv.us/page/rfp-bid-request/">'))
 }else if(b.key==='ctdot'){
  check(!/<base\b|rel="canonical"/i.test(page)&&page.includes('<form method="post" action="./Proposals.aspx" id="ctl01">'))
 }else if(b.key==='jsual'){
  check(!/<base\b|rel="canonical"/i.test(page)&&page.split('<title>').length===2&&
   page.includes('<meta content="page-id" name="dced55ca7f000001249ca61f18ca21c3"/>')&&
   page.includes('<img alt="Jacksonville State University" class="desktopOnly logoScreen" src="//www.jsu.edu/_common/_redesign/_files/images/logo/logo.png"/>')&&
   page.includes('<li class="active"><a href="current-bids.html" target="_self"> Current Bid Opportunities </a></li>'))
 }else if(b.key==='esuhsd'){
  check(page.match(/<base\b/gi)?.length===1&&page.includes('<base href="https://www.esuhsd.org/" />')&&
   !page.includes('rel="canonical"')&&page.includes('<a href="'+new URL(url).pathname.slice(1)+'"><b>Current RFQs, RFPs, & Bids</b></a>')&&
   page.includes('https://www.planetbids.com/portal/portal.cfm?CompanyID=24763"')&&page.includes('Paper RFPs will not be accepted.'))
 }else check(!/<base\b/i.test(page)&&page.split('rel="canonical"').length===2&&
  page.includes('<link rel="canonical" href="'+url+(b.key==='marshall'||b.key==='smcps'?'">':b.key==='pvdri'?'"/>':'" />')))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:b.key==='newtonks'||b.key==='fdlwi'||b.key==='jsual'||b.key==='ucaar'?'America/Chicago':state==='CA'?'America/Los_Angeles':state==='ID'?'America/Boise':'America/New_York'})
 const ids=new Set()
 for(const {id,label,opening,due,posted,revision,amended,close,summary} of parse(b.key==='smcps'||b.key==='randwv'?html:page,day,clean,today,date,section)){
  check(!ids.has(id)&&publishable(label)&&label.length<=135&&
   !/cancel|withdraw|closed|award|rescind|postpon|reject|sole source|\bRFI\b|�/i.test(label)&&Date.parse(opening||due)-Date.parse(today)<=366*86400000)
  ids.add(id)
  if(summary!==undefined)summaries?.set(id,summary)
  add(id,label,due||null,url,buyer,posted,(opening||due)+' '+revision,close,null,{opening,amended})
 }
 check(ids.size>0)
}

// The city groups public links under opening dates, not receipt deadlines.
// Bind supplements to the preceding subject inside one department. Hash the
// link list for change detection without following or publishing file links.
function providence(page,day,clean,today){
 const column='<div class="su-column su-column-size-1-2"><div class="su-column-inner su-u-clearfix su-u-trim">'
 const [before,body,after,...more]=page.split(column)
 const heading='<h2><strong>Bids to be opened on '
 check(!more.length&&before.endsWith('<div class="su-row">')&&body?.endsWith('</div></div>')&&
  after?.includes('<h2>What to do if you notice an RFP you would like to bid on:</h2>')&&
  !/Bids to be opened/i.test(before+after)&&page.split('<title>').length===2)
 const sections=body.slice(0,-12).split(heading)
 check(sections.shift()===''&&sections.length>0)
 const seen=new Set(),out=[]
 let last=''
 for(const part of sections){
  const [stamp,...departments]=part.split('<h3>')
  check(stamp.endsWith('</strong></h2>')&&departments.length)
  const opening=date(stamp.slice(0,-14).trim(),day)
  check(opening>last)
  last=opening
  for(const group of departments){
   const [dept,...links]=group.split('<p><a href="https://www.providenceri.gov/')
   check(/^[A-Za-z ,.&;-]{2,85}<\/h3>$/.test(dept)&&links.length)
   let current
   for(const link of links){
    const m=/^([^"<>]+)">([^<>]+)<\/a><\/p>$/.exec(link)
    check(m)
    const [,file,raw]=m
    const title=clean(raw.replace(/&#8211;/g,'–'))
    const erp=file==='purchasing/erp-rfp/'&&title==='Cloud Based ERP Software and Implementaion Services'
    check(erp||/^wp-content\/uploads\/20\d\d\/(?:0[1-9]|1[012])\/[A-Za-z0-9_.-]{3,185}\.pdf$/.test(file)&&
     !/\.\.|cancel|rescind|withdraw|postpon|award|reject|supersed|retract/i.test(file))
    const extra=/^(.+) (SPECS|Addendum ([1-9]\d?))$/.exec(title)
    if(extra){
     check(current&&extra[1]===current.title)
     if(extra[3]){
      const n=Number(extra[3])
      check(!/\bPVD\d\d-|-MT-?\d{5,7}/i.test(file)&&n>current.number&&!current.files.includes(file)&&new RegExp('-Addendum-'+n+'(?:-\\d+)?[.]pdf$','i').test(file))
      current.number=n
     }else check(current.files.length===1&&file===current.files[0])
     current.files.push(file)
     continue
    }
    const mt=/-MT-?(\d{5,7})\.pdf$/.exec(file)
    const bid=/\/(PVD\d\d-\d{1,5})-/.exec(file)
    check((erp||mt)&&!/(?:addend|amend|revis|supplement|\bspecs\b)/i.test(title+' '+file))
    const id=bid?.[1]||(erp?'erp-rfp':'MT-'+mt[1])
    check(!seen.has(id)&&(!mt||!seen.has(mt[1])))
    seen.add(id)
    if(mt)seen.add(mt[1])
    current={id,title,opening,dept,files:[file],number:0}
    if(opening>=today)out.push(current)
   }
  }
 }
 return out.map(({id,title,opening,dept,number,files})=>({
  id,opening,label:title.replace(/ – Department of Art, Culture & Tourism$/,''),
  amended:number>0,revision:'Addenda through '+number,summary:JSON.stringify([dept,title,files])
 }))
}
