// Public issuer tables only. Never visit the registration service or files.
// Keep the listed clock as revision evidence, without inferring a cutoff zone.
import {uncSystem} from './unc-system.js'
const sites={
 uncsystem:['NC','UNC System · capital projects','https://www.northcarolina.edu/apps/finance/vendors/opportunities.htm',
  'Opportunities to Do Business with the Universities | UNC System',uncSystem],
 tntech:['TN','Tennessee Tech University','https://www.tntech.edu/purchasing/bidopportunities.php',
  'Purchasing and Contracts - Current Bid Opportunities',tennesseeTech,'America/Chicago'],
 wlu:['WV','West Liberty University','https://westliberty.edu/admissions-aid/business-office/purchasing-bid-opportunities/',
  'Purchasing &amp; Bid Opportunities | West Liberty University',westLiberty],
 uofl:['KY','University of Louisville','https://louisville.edu/about/departments/procurement-services/purchasing-supplier-resources/invitation-bids-and-requests',
  'Invitation to Bids and Requests for Proposals | University of Louisville',louisville],
 cwi:['ID','College of Western Idaho','https://cwi.edu/about/administration/procurement-contracts-purchasing',
  'Procurement – Contracts &amp; Purchasing | College of Western Idaho',westernIdaho,'America/Boise'],
 waubonsee:['IL','Waubonsee Community College','https://www.waubonsee.edu/local-businesses-employers-and-vendors/bidrfprfi-opportunities',
  'Bid/RFP/RFI Opportunities | Waubonsee Community College',waubonsee,'America/Chicago'],
 minnstate:['MN','Minnesota State Colleges and Universities','https://www.minnstate.edu/vendors/',
  'Minnesota State - Vendors and Suppliers at Minnesota State',minnState,'America/Chicago'],
 kean:['NJ','Kean University','https://www.kean.edu/offices/university-procurement-and-business-services/bid-opportunities',
  'Bid Opportunities | Kean University',kean],
 msumi:['MI','Michigan State University','https://procurement.msu.edu/for-suppliers/bid-opportunities',
  'Bid Opportunities | Procurement | Michigan State University',michiganState],
 hsu:['AR','Henderson State University','https://kb.astate.edu/books/current-bids-legal-notice-bid-results/page/bids-rfp-and-results',
  'Bids, RFP and Results | A-State Knowledge Base',henderson,'America/Chicago'],
 ualr:['AR','University of Arkansas at Little Rock','https://ualr.edu/procurement/bids/',
  'Bids - Procurement Services - UA Little Rock',littleRock,'America/Chicago'],
 harper:['IL','Harper College','https://www.harpercollege.edu/about/directory/accounting/bids/',
  'List of Open and Awarded Bids: Harper College ',harper,'America/Chicago'],
 usm:['MS','University of Southern Mississippi','https://www.usm.edu/procurement-contract-services/current-bids-and-sole-source-notices.php',
  'Current Bids and Sole Source Notices | Procurement and Contract Services | The University of Southern Mississippi',southernMiss,'America/Chicago'],
 kentstate:['OH','Kent State University','https://www.kent.edu/procurement/bids','Bids | Procurement',kentState],
 boise:['ID','Boise State University','https://www.boisestate.edu/vpfa-p2p/vendor-supplier-information-for-businesses/',
  'Vendor/Supplier Information for Businesses - Procurement and Vendor Services',boise,'America/Boise'],
 uconn:['CT','University of Connecticut','https://purchasing.procurement.uconn.edu/home-2/bid-opportunities-2020/',
  'Bid Opportunities | Purchasing Department | Procurement | University of Connecticut',connecticut],
 msstate:['MS','Mississippi State University','https://www.procurement.msstate.edu/procurement/bids/index.php',
  'Bids - Department of Procurement Services - Mississippi State University',mississippi,'America/Chicago'],
 usao:['OK','University of Science and Arts of Oklahoma','https://www.usao.edu/vendors/index.html',
  'Vendor Bid Opportunities with the University of Science and Arts of Oklahoma | University of Science and Arts of Oklahoma',oklahomaArts,'America/Chicago'],
 wright:['OH','Wright State University','https://www.wright.edu/financial-operations/procurement-and-contract-services/bid-notices',
  'Bid Notices | Financial Operations | Wright State University',wright],
 iu:['IN','Indiana University','https://procurement.iu.edu/purchasing/public-bids/index.html',
  'Public Bid Postings: Purchasing: Office of Procurement Services: Indiana University',indiana],
 truman:['MO','Truman State University','https://www.truman.edu/businessoffice/purchasing/open-bids/',
  'Open Bids - Truman State University',truman,'America/Chicago'],
 lssu:['MI','Lake Superior State University','https://www.lssu.edu/resources/about-lssu/contact-lssu/purchasing/current-rfqs-rfps/',
  'Current RFQs and RFPs | Lake Superior State University',superior],
 ums:['ME','University of Maine System','https://www.maine.edu/strategic-procurement/upcoming-bids/',
  'Bids - Upcoming - University of Maine System',maine],
 occmi:['MI','Oakland Community College','https://www.oaklandcc.edu/purchasing/bid-opportunities',
  'Bid Opportunities | Oakland County, MI | Oakland Community College',oakland]
}
// A campus can still be on its advertised date after Eastern midnight.
// This shared calendar has no authority over a tracked response cutoff.
export function campusDay(key,at){
 if(!Object.hasOwn(sites,key))return
 const timeZone=sites[key][5]||'America/New_York'
 return new Date(at).toLocaleDateString('sv-SE',{timeZone})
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
// Tennessee Tech's description carries the bid number. Bind the PDF
// and shared terms to the screen, but never retain the contact column.
function tennesseeTech(page,day,clean){
 const heading='<h2 style="text-align: center;">Current Bid Opportunities</h2>'
 const header='<table><thead><tr><td><strong>Due Date</strong></td><td><strong>Description</strong></td><td><strong>Purchasing Contact</strong></td></tr></thead><tbody>'
 check(page.match(/<table\b/gi)?.length===1&&page.match(/<title\b/gi)?.length===1)
 const intro=between(page,heading,header)
 check(intro.includes('Below is a list of current bid opportunities with Tennessee Technological University.')&&
  !/\bhidden\b|display:\s*none|visibility:\s*hidden|<noscript|\bcancel|postpon|withdraw/i.test(intro))
 const terms=[...intro.matchAll(/href="(\/purchasing\/pdf\/(?:forms\/)?[\w.-]+\.pdf)"/g)].map(m=>m[1])
 check(new Set(terms).size===4&&terms.length===4&&intro.split('href="/purchasing/pdf/').length===5)
 const links=new Set()
 return grid(between(page,header,'</tbody></table>'),3,'<td style="text-align: center;">').map(([date,description,contact])=>{
  const m=/^<p><a href="(\/purchasing\/pdf\/bid_opportunities\/[\w-]{1,155}\.pdf)" target="_blank" rel="noopener">([^<>]+)<\/a><\/p>$/.exec(description)
  check(m&&!links.has(m[1].toLowerCase())&&!/cancel|withdraw|postpon|addend|award/i.test(m[1])&&
   /^\d\d?\/\d\d?\/20\d\d$/.test(date)&&/^<a href="mailto:[^"<>]+">[^<>]+<\/a>$/.test(contact))
  links.add(m[1].toLowerCase())
  const parts=/^(\d\d-\d{3}) (?:- )?([a-z0-9].+)$/i.exec(clean(m[2]))
  check(parts&&!/\b(?:closed|draft|extended|addendum|pending|results?)\b|&[#\w]+;|\d\d-\d{3}|[\u202a-\u202e\u2066-\u2069]/i.test(parts[2]))
  return {id:parts[1],label:parts[2],due:day(date),time:'',files:[m[1],parts[2],terms.toSorted()]}
 })
}
// Only the Bids Due column is a receipt date. In Progress also includes
// old evaluations. Ignore awardees and never infer a clock from openings.
function westLiberty(page,day,clean){
 const header='<table><tbody><tr><td><strong>Bid Number</strong></td><td><strong>Description</strong></td><td><strong>Bids Due</strong></td><td><strong>Status</strong></td><td><strong>Awarded to</strong></td></tr>'
 check(page.match(/<table\b/gi)?.length===1&&page.match(/<title\b/gi)?.length===1)
 const section=between(page,'<h2 class="yellow">Purchasing Bid</h2><h3 class="black">Opportunities</h3>','</tbody></table>')
 check(!/<\/section>|\bhidden\b|display:\s*none|visibility:\s*hidden|<noscript/i.test(section))
 check(section.includes(header))
 const rows=grid(section.split(header)[1],5,'<td>')
 const seen=new Set(),active=[]
 for(const [code,title,date,status,award] of rows){
  const id=clean(code)
  check(/^\d\d-\d{4}$/.test(id)&&!seen.has(id))
  seen.add(id)
  if(['Closed','Awarded'].includes(status)&&code===id)continue
  const link=/^<a href="([^"<>]+)"><strong>(\d\d-\d{4})<\/strong><\/a>$/.exec(code)
  const subject=/^<strong>([^<>]+)<\/strong>$/.exec(title)
  const stamp=/^<strong>(\d\d?\/\d\d?\/(?:20)?\d\d)<\/strong>$/.exec(date)
  check(link&&subject&&stamp&&status==='<strong>In Progress</strong>'&&!award)
  const href=link[1],base=sites.wlu[2],label=clean(subject[1])
  const slug=/^(rfb|eoi|rfp|rfq|itb)-(\d\d-\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\/$/.exec(href.slice(base.length))
  check(href.startsWith(base)&&href.length<=260&&slug&&slug[2]===id&&
   !/^[=+@-]|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]|&(?:#|\w+;)|\b(?:draft|closed|extended|retracted|pending)\b/i.test(label))
  active.push({id,label,href,due:day(stamp[1]),time:'',files:[href,label]})
 }
 return active
}
// The university links both Workday events and construction packages.
// Never fetch the links or publish the Box share identifier or staff data.
function louisville(page,day,clean){
 const main=between(page,'<main id="main" class="c-main" role="main" tabindex="-1">','</main>')
 const portal='https://university-of-louisville.public-portal.us.workdayspend.com/'
 const header='<table><thead><tr><th>Event ID (ID# and Title)</th><th>Issue Date</th><th>Closing Date &amp; Time</th><th>Contact Person</th></tr></thead><tbody>'
 check(page.split('<table').length===2&&!/\bhidden\b|display:\s*none|visibility:\s*hidden/i.test(main)&&
  main.includes('<p>Below is a list of Active Invitations to Bid (Bid) and Requests for Proposals (RFP).')&&
  main.includes('<a href="'+portal+'" data-entity-type="external"><strong>University of Louisville Public Bids</strong></a>'))
 const seen=new Set()
 return grid(between(main,header,'</tbody></table>'),4,'<td>').map(([event,issued,closing,contact])=>{
  const link=/^<a href="([^"<>]+)">([^<>]+)<\/a>$/.exec(event)
  const stamp=/^([A-Z][a-z]+ \d\d?, 20\d\d) at ((?:1[012]|[1-9]):[0-5]\d ?[ap]\.m\. E[DS]T)$/.exec(closing)
  check(link&&stamp&&!seen.has(link[1])&&/^<a href="mailto:[\w.-]+@louisville\.edu">[^<>]+<\/a>(?:&nbsp;)?$/.test(contact))
  seen.add(link[1])
  const label=clean(link[2]),posted=writtenDate(issued,day),due=writtenDate(stamp[1],day)
  check(posted<=due&&!/closed|sole source|reject|amend|addend|retract|expired|(?:&\w+;|&#)/i.test(label))
  const eventId=link[1].startsWith(portal)&&/^bid-details\/([1-9]\d{5,9})$/.exec(link[1].slice(portal.length))
  const packageId=/^https:\/\/louisville\.box\.com\/s\/[a-z0-9]{32}$/.test(link[1])&&/^New Health Sciences Building - (BP\d\d) .+$/.exec(label)
  check(eventId||packageId)
  return {id:eventId?'Workday '+eventId[1]:'New Health Sciences Building '+packageId[1],
   label,posted,due,time:stamp[2],files:[link[1]]}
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
// Ignore the surrounding Next.js hydration payload and off-site pickup
// parameters. Only the issuer page is a route. Bind the primary RFP and
// any named supporting documents to the number in the visible heading.
function michiganState(page,day,clean){
 const section=between(page,'Below are publicly available bid opportunities from MSU Procurement.',
  '<p>If you are interested in becoming a supplier with Michigan State University')
 const parts=section.split('<hr />')
 check(parts.length>=3&&parts.length<=52&&!/<h2|response due/i.test(parts.shift())&&parts.pop()==='')
 return parts.map(part=>{
  const headings=part.split('</h2>')
  check(headings.length===2)
  const m=/^<h2>([^<>]+) \(RFP #(\d{6})\)$/.exec(headings[0])
  const fields=headings[1].split('<ul>')
  const stamp=/^<p><strong>Question due date:<\/strong> ([A-Z][a-z]+ \d\d?, 20\d\d)<br \/><strong>RFP response due date: <\/strong>([A-Z][a-z]+ \d\d?, 20\d\d), (1[012]|[1-9])(?::([0-5]\d))? ([ap])\.m\. ET<br \/><strong>Documents:<\/strong>&nbsp;<\/p>$/.exec(fields[0])
  check(m&&fields.length===2&&stamp&&fields[1].endsWith('</li></ul>'))
  const due=writtenDate(stamp[2],day),questions=writtenDate(stamp[1],day)
  check(questions<=due)
  check(!/cancel|withdraw|closed|rescind|postpon|reject|sole source/i.test(clean(m[1])))
  const links=fields[1].slice(0,-10).split('</li>'),files=[]
  check(links.length<=24)
  for(const [i,link] of links.entries()){
   if(i&&/^<li><a href="https:\/\/filedepot\.msu\.edu\/pickup(?:\?[^"<>\s]+)?" target="_blank" title="Exhibits">Exhibits<\/a>$/.test(link)){
    files.push('Exhibits')
    continue
   }
   const doc=/^<li><a href="https:\/\/edge\.sitecorecloud\.io\/michigansta4a14-msu70a4-prod718c-8cd0\/media\/project\/msu\/procurement\/docs\/bidopps\/(rfp-(\d{6})(?:-[a-z0-9-]+)?\.(?:pdf|docx|xlsx))">([^<>]+)<\/a>$/.exec(link)
   check(doc&&doc[2]===m[2]&&(!i?doc[1]==='rfp-'+m[2]+'.pdf'&&doc[3]==='RFP (.pdf)':doc[1].startsWith('rfp-'+m[2]+'-'))&&
    !/cancel|withdraw|closed|rescind|postpon|award|reject|new deadline/i.test(link))
   files.push(doc[1])
  }
  check(new Set(files).size===files.length)
  return {id:'RFP #'+m[2],label:clean(m[1]),due,time:stamp[3]+':'+(stamp[4]||'00')+' '+stamp[5]+'m ET',
   files:[questions,files],amended:files.some(name=>/addend|amend|revised/i.test(name))}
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
// The buyer column may contain contact details. Validate the table shape
// without reading that column or following links to attachments.
function numberedRows(body,width){
 const parts=body.split(/<tr class="row-?(\d+)">/)
 check(parts.shift()===''&&parts.length>=2&&parts.length<=200)
 const rows=[]
 while(parts.length){
  const index=parts.shift()
  check(index===String(rows.length+2))
  const row=parts.shift()
  check(row.endsWith('</tr>')&&!/<\/?tr\b/i.test(row.slice(0,-5)))
  const cells=[...row.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)]
  check(cells.length===width&&cells.map(m=>m[0]).join('')+'</tr>'===row)
  rows.push(cells.map(([,attrs,content],i)=>{
   check(!/<\/?td\b/i.test(content)&&attrs===(width===5?' class="column-'+(i+1)+'"':''))
   return content
  }))
 }
 return rows
}
function truman(page,day,clean){
 const header='<thead><tr class="row-1">'+['Project','Addendum/Additional','Project Name','Date Due','Buyer']
  .map((v,i)=>'<th class="column-'+(i+1)+'">'+v+'</th>').join('')+'</tr></thead><tbody class="row-hover">'
 check(page.split('<table').length===2&&page.includes('id="tablepress-16" class="tablepress tablepress-id-16 table-condensed">'+header))
 return numberedRows(between(page,header,'</tbody></table>'),5).map(([primary,extra,title,date])=>{
  const link=/^<a href="(https:\/\/c3c5e312\.delivery\.rocketcdn\.me\/wp-content\/uploads\/20\d\d\/(?:0[1-9]|1[012])\/([A-Za-z0-9_-]{1,150})\.pdf)">((?:SS|20)\d{2}-\d{2})<\/a>$/.exec(primary)
  check(link&&link[2].startsWith(link[3]+'-')&&
   !/cancel|award|withdraw|amend|addend|rescind/i.test(link[2])&&!extra&&!/[<>]/.test(title))
  const m=/^([A-Z][a-z]+), ([A-Z][a-z]+) (\d\d?), (20\d\d)$/.exec(date.trim())
  check(m)
  const month='January February March April May June July August September October November December'.split(' ').indexOf(m[2])+1
  const due=day(month+'/'+m[3]+'/'+m[4])
  const sole=link[3].startsWith('SS'),label=clean(title)
  check(due&&new Date(due).toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'})===m[1]&&
   sole===/^sole source\b/i.test(label))
  // A sole-source posting isn't evidence of an open competition. Show the
  // notice on the issuer page only. Never expose the CDN location.
  return {id:link[3],label,due,sole,files:[link[1]],time:''}
 })
}
function superior(page,day,clean){
 const header='<table class="table table-striped table-bordered"><tbody><tr class="row1">'+
  ['Due Date','Number','Description','Contact'].map(x=>'<td><p>'+x+'</p></td>').join('')+'</tr>'
 check(page.split('<table').length===2)
 return numberedRows(between(page,header,'</tbody></table>'),4).map(([date,primary,title])=>{
  const link=/^<p><a href="(https:\/\/www\.lssu\.edu\/wp-content\/uploads\/20\d\d\/(?:0[1-9]|1[012])\/LSSU_(?:RFQ|RFP)_(\d\d-\d{4})_([A-Za-z0-9_-]{1,140})\.pdf)">(\d\d-\d{4})<\/a><\/p>$/.exec(primary)
  const m=/^<p>(\d{2}\/\d{2}\/20\d\d)<\/p>$/.exec(date)
  check(link&&link[2]===link[4]&&m&&/^<p>[^<>]+<\/p>$/.test(title)&&
   !/cancel|award|withdraw|amend|addend|rescind/i.test(link[3]))
  return {id:link[2],label:clean(title),href:link[1],due:day(m[1]),time:''}
 })
}
// Only the issuer's public notice page is a discovery route. Require the
// dates in the labeled fields and keep document references as revision
// evidence, never as a request to download or start an application.
function writtenDate(value,day){
 const m=/^([A-Z][a-z]+) (\d\d?), (20\d\d)$/.exec(value)
 check(m)
 const month='January February March April May June July August September October November December'.split(' ').indexOf(m[1])+1
 const date=day(month+'/'+m[2]+'/'+m[3])
 check(date)
 return date
}
// Waubonsee keeps years of awards in the same table (including a nested
// table from 2019). The Open flag can outlive the actual proposal deadline.
// Parse the recent four-column grid only and reject Open rows in the archive.
function waubonsee(page,day,clean,today){
 const header='<table><thead><tr><th>Title</th><th>Information and Due Date</th><th>Documents<br /> Available</th><th>Status</th></tr></thead><tbody>'
 const [before,tail,...more]=page.split(header)
 check(!more.length&&tail&&before.includes('<h3>Current Opportunities</h3>')&&
  before.includes('Vendors are responsible for checking this site to obtain addenda')&&
  !before.includes('<table')&&page.split('<title>').length===2)
 const end=tail.lastIndexOf('</tbody></table>')
 check(end>0)
 const table=tail.slice(0,end)
 const archive=table.search(/<tr><td><p>\d\d-(?:1\d|2[0-5])-\d{3}<\/p>/)
 if(archive>=0){
  for(const row of table.slice(archive).split('<tr>'))
   check(!row.split('<td>').some(cell=>/^open$/i.test(clean(cell.split('</td>')[0]))))
 }
 const seen=new Set(),media=new Set(),out=[]
 for(const [subject,details,documents,status] of grid(archive<0?table:table.slice(0,archive),4,'<td>')){
  const id=clean(subject).split(' ')[0]
  check(/^(?:0[1-9]|1[012])-\d\d-\d{3}$/.test(id)&&!seen.has(id))
  seen.add(id)
  if(/^(?:Closed|Awarded|Cancell?ed)$/i.test(clean(status)))continue
  check(status==='Open'&&!/cancel|withdraw|postpon|rescind|award|extend|retract|supersed|hidden|<del\b|<s\b/i.test(subject+details+documents))
  const text=clean(details)
  // Legacy sealed and invitation-only rows are safe to omit only once
  // every explicit date has passed. Never infer a new cutoff from them.
  const dates=[...text.matchAll(/\b[A-Z][a-z]+ \d\d?, 20\d\d\b/g)].map(m=>writtenDate(m[0],day))
  check(dates.length&&dates.length===text.match(/\b20\d\d\b/g).length&&!/\d\/\d/.test(text))
  if(dates.every(d=>d<today))continue
  check(!/[<>]/.test(details.replace(/<\/?(?:span|p)>|<a href="mailto:Purchasingbids@Waubonsee\.edu">|<\/a>/g,'')))
  const m=/^DUE DATE - (?:Proposals|Bids) are due electronically to the Purchasing Office by ((?:1[012]|[1-9]):[0-5]\d [AP]M) on ([A-Z][a-z]+), ([A-Z][a-z]+ \d\d?, 20\d\d)\.(?: Email (?:proposal|bid) to Purchasingbids@Waubonsee\.edu \.)?$/.exec(text)
  check(m&&dates.length===1&&/^<p>\d\d-\d\d-\d{3}<\/p><p>[^<>]+<\/p>$/.test(subject))
  const due=writtenDate(m[3],day)
  check(new Date(due).toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'})===m[2])
  const links=documents.split('</a></p>')
  check(links.pop()===''&&links.length>=2&&links.length<=30)
  for(const link of links){
   const ref=/^<p><a data-entity-type="media" data-entity-uuid="[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}" href="\/media\/([1-9]\d{0,8})" title="[^"<>]+">([^<>]+)$/.exec(link)
   check(ref&&!media.has(ref[1]))
   media.add(ref[1])
  }
  check(/>Legal Ad$/.test(links[0])&&/>(?:RFP|Bid) Document$/.test(links[1]))
  out.push({id,label:clean(subject).slice(id.length+1),due,time:m[1],files:[details,documents],amended:/addend|amend/i.test(documents)})
 }
 check(out.length)
 return out
}
function oklahomaArts(page,day,clean){
 const head='<h2 class="usao26-card-grid__heading">Current Open RFPs</h2>'
 const open='<div class="usao26-card-grid__grid">'
 const section=between(page,head,'</div></div></div><p><div class="usao26-accordion"')
 const start='<div class="usao26-card-grid__card">'
 const cards=section.split(start)
 const intro=cards.shift()
 check(intro.endsWith(open)&&page.split(open).length===2&&cards.length>0&&cards.length<=50&&
  page.split(start).length===cards.length+1&&page.split('Response Deadline:').length===cards.length+1)
 return cards.map(card=>{
  const [subject,details,file,...rest]=card.split(/<div class="usao26-card-grid__card-description">|<a class="usao26-card-grid__card-button" /)
  const label=/^<div class="usao26-card-grid__card-number" aria-hidden="true"><\/div><h3 class="usao26-card-grid__card-heading">([^<>]+)<\/h3>$/.exec(subject)
  const fields=/^<p class="p1"><strong>RFP No\.:<\/strong> (USAO-[A-Z]{2,10}-(RFP-20\d\d-\d{2}))<br><span class="s1"><strong>Issue Date:<\/strong><\/span> ([^<>]+)<br><span class="s1"><strong>Response Deadline:<\/strong><\/span> ([^<>]+), at ((?:1[0-2]|[1-9]):[0-5]\d [AP]M C[SD]T)<\/p><\/div>$/.exec(details)
  const link=/^href="(\/vendors\/documents\/(20\d\d)\/[A-Za-z0-9_-]{1,100}_(RFP-20\d\d-\d\d)\.pdf)">View Full Details<\/a><\/div>$/.exec(file)
  check(!rest.length&&label&&fields&&link&&link[3]===fields[2]&&!/cancel|withdraw|award|amend|addend/i.test(link[1]))
  const posted=writtenDate(fields[3],day),due=writtenDate(fields[4],day)
  check(posted<=due&&posted.startsWith(link[2]))
  return {id:fields[1],label:clean(label[1]),posted,due,time:fields[5],files:[link[1]]}
 })
}
function indiana(page,day,clean){
 const head='<table class="rvt-table rvt-m-top-md"><caption class="rvt-sr-only">Public Bid Postings table</caption><thead><tr>'+
  ['Reference Number','Commodity/Service Description','Addendum','Date Released','Pre-Proposal Date/Time','Closing Date/Time','Contact']
   .map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'
 check(page.split('<table').length===2)
 function dated(stamp){
  const m=/^(.+?) ((?:1[0-2]|[1-9]):[0-5]\d [AP]M E[SD]T)$/.exec(stamp)
  check(m)
  return [writtenDate(m[1],day),m[2]]
 }
 return grid(between(page,head,'</tbody></table>'),7,'<td>').map(([id,title,links,release,meeting,closing,contact])=>{
  const ref=id.toLowerCase()
  check(/^(RFP|RFQ|IFB)-[A-Z]{2,6}-\d{4}-20\d\d$/.test(id)&&!/[<>]/.test(title)&&
   contact==='<a href="/purchasing/public-bids/'+ref+'.html"><button class="button">Apply to bid</button></a>')
  const posted=writtenDate(release,day),[due,time]=dated(closing)
  check(posted<=due)
  if(meeting!=='N/A'){
   const [date]=dated(meeting)
   check(date>=posted&&date<=due)
  }
  const main='<ul style="list-style-type: none; padding-left: 0; margin-left: 0;">'
  const docs=links.slice(main.length,-5)
  const files=[...docs.matchAll(/<li><a href="documents\/([a-z0-9_-]{1,150}\.pdf)" target="_blank">(Statement of Needs|Addendum \d+)<\/a><\/li>/g)]
  check(links===main+files.map(m=>m[0]).join('')+'</ul>'&&files.length>0&&files.length<=20&&
   files.every(([,path,label],i)=>path.startsWith(ref+'-')&&!/cancel|withdraw|award/i.test(path)&&
    label===(i?'Addendum '+i:'Statement of Needs'))&&new Set(files.map(m=>m[1])).size===files.length)
  return {id,label:clean(title),posted,due,time,files:[meeting,...files.map(m=>m[1])],amended:files.length>1}
 })
}
function wright(page,day,clean){
 const section=between(page,'<hr><h2>Procurement Bid Notices</h2>','<hr><h2 id="design-construction">Facilities Design &amp; Construction Bid Notices</h2>')
 const notices=section.split('<h3>')
 check(notices.shift()===''&&notices.length>0&&notices.length<=80)
 return notices.map(text=>{
  const head=/^(?:<br> )?(Request For Quote|Invitation to Negotiate) #(\d{7}): ([^<>]+)<\/h3>/.exec(text)
  check(head)
  const [,kind,id,title]=head,label=clean(title),rfq=kind==='Request For Quote'
  const paragraphs=text.slice(head[0].length).split('<p>')
  check(paragraphs.shift()===''&&paragraphs.length===(rfq?2:3)&&paragraphs.every(p=>p.endsWith('</p>')))
  const description=paragraphs[0].slice(0,-4)
  check(!/[<>]/.test(description)&&description.startsWith('Wright State University')&&
   description.includes(rfq?'currently accepting quotes':'currently accepting proposals')&&
   description.match(/\b\d{7}\b/g)?.join()===id&&clean(description).includes((rfq?id+' RFQ ':'ITN #'+id+' ')+label)&&
   !/amend|addend|postpon|rescind|withdraw|cancel|award|deadline|\bdue\b|closed/i.test(description))
  // Drop the contact paragraph entirely. No dates from adjacent notices,
  // construction announcements, email addresses or vendor registration.
  const contact=paragraphs.at(-1)
  const prefix=rfq?'For more information, or to receive a copy of the RFQ documents, please email ':'ITN documents may be obtained by emailing '
  check(contact.startsWith(prefix)&&/^<a href="mailto:[a-z]+@wright\.edu">[a-z]+@wright\.edu<\/a>\.<\/p>$/.test(contact.slice(prefix.length)))
  if(rfq)return {id,label,due:null,time:'',undated:true}
  const m=/^Proposals will be accepted in the Procurement Office until ([A-Z][a-z]+), ([^<>]+) at ((?:1[0-2]|[1-9])(?::[0-5]\d)? [ap]\.m\. E[SD]T)<\/p>$/.exec(paragraphs[1])
  check(m)
  const due=writtenDate(m[2],day)
  check(new Date(due).toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'})===m[1])
  return {id,label,due,time:m[3]}
 })
}
// Boise posts grouped, sequential rows. Only a primary can establish a
// close. The continuation links stay on the issuer page, never in the
// register. Use the public file identifier only as input to the digest.
function boise(page,day,clean){
 const active=between(page,'<h3 id="h-current-solicitations-for-goods-and-services" class="wp-block-heading">Current solicitations for goods and services</h3>',
  '<h3 id="h-closed-solicitation-status" class="wp-block-heading">Closed Solicitation Status</h3>')
 const header='<table id="tablepress-24" class="tablepress tablepress-id-24 tablepress-responsive"><thead><tr class="row-1">'+
  ['Solicitation Type','Solicitation #','Title','Buyer','Close Date'].map((v,i)=>'<th class="column-'+(i+1)+'">'+v+'</th>').join('')+
  '</tr></thead><tbody class="row-striping">'
 check(active.split('<table').length===2&&page.split('id="tablepress-24"').length===2)
 const rows=numberedRows(between(active,header,'</tbody></table>'),5)
 const seen=new Set(),out=[]
 let current
 for(const [kind,id,cell,contact,date] of rows){
  if(!kind&&!id&&!cell&&!contact&&!date){current=null;continue}
  const link=/^<a href="https:\/\/(?:drive\.google\.com\/file|docs\.google\.com\/spreadsheets)\/d\/([\w-]{20,80})\/(?:view|edit)\?usp=(?:drive_link|sharing)(?:&amp;ouid=\d+&amp;rtpof=true&amp;sd=true)?" target="_blank">([^<>]{1,170})<\/a>$/.exec(cell)
  check(link&&!seen.has(link[1])&&!/cancel|withdraw|award|postpon|rescind|ignore |instructions|prompt|@|https?:/i.test(link[2]))
  seen.add(link[1])
  const label=clean(link[2])
  if(kind){
   check(/^(?:RFP|RFQ|ITB|IFB)$/.test(kind)&&/^[A-Z]{2,3}\d\d-\d{3}$/.test(id)&&
    /^\d\d?\/\d\d?\/20\d\d$/.test(date)&&!/\b(?:attachment|amendment|exhibit|sole source|closed)\b/i.test(label))
   current={id,label,due:day(date),time:'',files:[kind,link[1]]}
   out.push(current)
  }else{
   check(current&&!id&&!date&&!contact&&/^(?:(?:Attachment|Exhibit) \d+ - .+|Amendment No\. \d+)$/.test(label))
   if(label.startsWith('Amendment'))current.amended=true
   current.files.push([label,link[1]])
  }
 }
 return out
}
// UConn mixes several years in one page. Require one matching card per
// table and use its own labeled Close, never Questions Due or Pre-Bid.
function connecticut(page,day,clean,today){
 const cards=page.split('<h3 class="widget-title">').slice(1)
 check(cards.length>0&&cards.length<=150&&cards.length===page.split('<table').length-1&&
  cards.length===page.split('</table>').length-1)
 return cards.map(card=>{
  const head=/^([A-Z]{2,4}-?\d{6}(?:-[A-Z]{2,4})?) ([^<>]+)<\/h3><div class="textwidget"><table(?: style="width: [\d.]+%;")?><tbody>/.exec(card)
  check(head)
  const [,id,title]=head
  const body=between(card,head[0],'</tbody></table></div></div>')
  const fields=new Map()
  const rows=body.split('<tr>')
  check(rows.shift()===''&&rows.length<=25)
  for(const row of rows){
   const m=/^<td(?: style="width: [\d.]+%;")?><strong>([^<>]+)(?:<br \/>)?<\/strong><\/td><td(?: style="width: [\d.]+%;")?>(.*)<\/td><\/tr>$/.exec(row)
   check(m&&!fields.has(m[1])&&!/<\/?(?:tr|td|table)\b/i.test(m[2]))
   fields.set(m[1],m[2])
  }
  const open=fields.get('Open'),close=/^(\d\d?\/\d\d?\/20\d\d) ((?:1[0-2]|[1-9]):[0-5]\d [AP]M)$/.exec(fields.get('Close'))
  const kind=fields.get('Type')
  check(/^\d\d?\/\d\d?\/20\d\d$/.test(open)&&close&&(!fields.has('Number')||fields.get('Number')===id)&&
   ['RFP - Request For Proposal','ITB - Invitation to Bid (Request for Quote)'].includes(kind))
  const due=day(close[1]),posted=day(open)
  check(due&&posted&&posted<=due)
  const label=clean(title.replaceAll('&#8211;','–').replaceAll('&#038;','&'))
  const result={id,label,due,posted,time:close[2]}
  if(due<today)return result
  const details=fields.get('Details'),docs=fields.get('Documents')
  check(details?.includes('href="https://bids.sciquest.com/apps/Router/PublicEvent?CustomerOrg=UConnFullSuite"')&&
   !/cancel|postpon|withdraw|rescind|closed|awarded|sole source/i.test(body)&&
   [...fields.keys()].every(k=>['Number','Open','Close','Type','Pre-Bid','Questions Due','Contact','Details','Documents'].includes(k)))
  const links=docs?.split('<br />')
  check(links?.length&&links.length<=20)
  const files=links.map(link=>{
   const m=/^<a href="https:\/\/purchasing-procurement\.media\.uconn\.edu\/wp-content\/uploads\/sites\/49\/(20\d\d\/(?:0[1-9]|1[012])\/([A-Za-z0-9_-]+)\.pdf)">\2<\/a>$/.exec(link)
   check(m&&m[2].split('_')[1]===id&&m[2].startsWith(kind.slice(0,3)+'_'))
   return m[1]
  })
  check(new Set(files).size===files.length)
  return {...result,files:[kind,...files],amended:/addend|amendment/i.test(docs)}
 })
}
// This public MSU page has no canonical link. Pin the heading and office,
// and require every submission block to pair with exactly one table.
// Standalone award prose, sole-source objections and unlinked facilities
// announcements do not establish competitive goods opportunities.
function mississippi(page,day,clean){
 const part=between(page,'<h1>Current Bids and Sole Source Requests:</h1><p>Sealed bids will be received by the Office of Procurement Services,',
  '<hr/><p>Right is hereby reserved to waive informalities.')
 const blocks=part.split('<hr /><p><b> Submission Deadline ').slice(1)
 check(blocks.length>0&&blocks.length<=100&&blocks.length===page.split('<table').length-1&&
  blocks.length===page.split('Submission Deadline').length-1&&blocks.length===page.split('</table>').length-1)
 const out=[]
 for(const block of blocks){
  const m=/^([A-Z][a-z]{2}) ([A-Z][a-z]+) (\d\d?)(st|nd|rd|th), (20\d\d) at ((?:1[0-2]|[1-9]):[0-5]\d [ap]m) <\/b><\/p><table class="alt-table"><tr><td>((?:(?!<\/td>).)*)<\/td><td>((?:(?!<\/td>).)*)<\/td><\/tr><\/table>$/.exec(block)
  check(m&&!/<\/?(?:td|tr)\b/i.test(m[7]+m[8]))
  const [,weekday,month,n,suffix,year,time,cell,description]=m
  const due=writtenDate(month+' '+n+', '+year,day)
  check(new Date(due).toUTCString().slice(0,3)===weekday&&suffix===([11,12,13].includes(+n)?'th':({1:'st',2:'nd',3:'rd'}[+n%10]||'th')))
  if(/^<a href="Notice(?:%20|_|-)(\d{3}-\d{3})\.pdf">SSN \1<\/a>$/.test(cell)||/^Bid \d\d-\d\d$/.test(cell)&&description.includes('PLANS.FM.MSSTATE.EDU'))continue
  const link=/^<a href="((MSU20\d{5})(?:-RFP)?\.pdf)">Bid \2( RFP)? ?<\/a>$/.exec(cell)
  check(link&&!/sole source|cancel|rescind|withdraw|postpon|award|closed/i.test(description))
  const [title,...extras]=description.trim().split('<a ')
  check(!/[<>]/.test(title)&&extras.length<=20)
  const files=[link[1]]
  let updates=0
  for(const extra of extras){
   const doc=/^href="([a-zA-Z0-9_%,.-]{1,120}\.pdf)">(Q&A|Addendum #\d+)<\/a>\. ?$/.exec(extra)
   check(doc&&!/%(?!20|23)|\.\.|withdraw|cancel|rescind|postpon|award/i.test(doc[1])&&
    (doc[1].match(/MSU20\d{5}/gi)||[]).every(id=>id.toUpperCase()===link[2])&&
    (doc[2]==='Q&A'||doc[2]==='Addendum #'+(++updates))&&!files.includes(doc[1]))
   files.push(doc[1])
  }
  out.push({id:link[2],label:clean(title),due,time,files:[link[3]||'',...files],amended:updates>0})
 }
 return out
}
// Both boards put the entire listing in thead. Require one complete
// table, including the excluded rows, before replacing a snapshot.
function bidTable(page,opening,header){
 check(page.split('<table').length===2&&page.split('</table>').length===2)
 const table=between(page,opening+'<thead>','</thead></table>')
  .replace(/<tr style="text-align: center;background-color: #ffffff;">/g,'<tr>')
  .replace(/<td style="border: 1px solid #000000;width: [\d.]+px;vertical-align: middle;text-align: center;" scope="col">/g,'<td>')
  .replace(/<th(?: style="width:\d+px;" scope="col")? role="columnheader"(?: data-tablesaw-priority="persist")?>/g,'<td>')
  .replaceAll('</th>','</td>')
 check(table.startsWith(header)&&!/cancel|withdraw|postpon|rescind|awarded|closed|intent to award|sole source|request for information/i.test(table))
 return grid(table.slice(header.length),header.split('<td>').length-1,'<td>')
}
function southernMiss(page,day,clean){
 const rows=bidTable(page,'<table border="1px solid rgb(0, 0, 0)">',
  '<tr><td><p><strong>Solicitation</strong></p></td><td><p><strong>Submission Deadline</strong></p></td><td><strong>Documents <br>and Specifications<br></strong></td></tr>')
 const result=[]
 for(const [subject,stamp,docs] of rows){
  const m=/^<p>((?:RFP|BID) \d\d-\d{2,3}|SSP \d\d_\d{3})<br>([^<>]+)<\/p>$/.exec(subject)
  const date=/^(<p>)?(\d\d?\/\d\d?\/\d\d)<br>((?:0?[1-9]|1[012]):[0-5]\d [AP]M)(<\/p>)?$/.exec(stamp)
  check(m&&date&&!!date[1]===!!date[4]&&day(date[2]))
  // Sole-source objection dates are not competitive closing dates.
  if(m[1].startsWith('SSP '))continue
  const code=m[1].split(' ')[1].replace('-','')
  const links=docs.slice(3,-4).split('</p><p>')
  check(links.length<=20&&docs.startsWith('<p>')&&docs.endsWith('</p>'))
  const files=links.map((link,i)=>{
   const a=/^<a href="\/procurement-contract-services\/_documents\/((?:usm)?(\d+)((?:specs\d*|(?:updated)?add\d+)?)\.pdf)" target="_blank" rel="noopener">([^<>]+)<\/a>$/.exec(link)
   check(a&&a[2]===code&&(i?a[4]==='Addendum '+i&&a[3].endsWith('add'+i):a[4]===m[1]&&!a[3].includes('add')))
   return a[1]
  })
  result.push({id:m[1],label:clean(m[2]),due:day(date[2]),time:date[3],files,amended:files.length>1})
 }
 return result
}
function kentState(page,day,clean){
 const rows=bidTable(page,'<table class="table tablesaw tablesaw-stack" border="1" summary="Procurement Table" data-tablesaw-mode="stack" data-tablesaw-minimap>',
  '<tr>'+['DOCUMENT','DESCRIPTION','ISSUED','DUE DATE','CONTRACT MANAGER','SUBMIT'].map(x=>'<td><strong>'+x+'</strong></td>').join('')+'</tr>')
 const out=[],ids=new Set()
 for(const [docs,title,issued,deadline,,submit] of rows){
  const links=docs.replaceAll('</a><a ','</a><br><a ').split('<br>')
  const m=/^<a href="https:\/\/www\.kent\.edu\/node\/(\d+)">((?:RFP|RFQ|IFB|RFI\/Q) #(\d{4,6})) \(PDF\)<\/a>$/.exec(links.shift())
  const response=/^<a href="https:\/\/dynamicforms\.ngwebsolutions\.com\/Submit\/Start\/[a-f\d-]{36}\?SSO=N">Respond to #(\d+)<\/a>$/.exec(submit)
  check(m&&response&&response[1]===m[3]&&!ids.has(m[3])&&!/[<>]|cancel|withdraw|postpon|award/i.test(title))
  ids.add(m[3])
  const stamp=/^<p><strong>(?:([A-Z][a-z]+), )?([^<>]+)<\/strong><\/p><p><strong>((?:0?[1-9]|1[012]):[0-5]\d[ap]m ET)<\/strong><\/p>$/.exec(deadline)
  check(stamp&&links.length<20)
  const posted=writtenDate(issued,day),due=writtenDate(stamp[2],day)
  check(posted<=due&&(!stamp[1]||new Date(due).toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'})===stamp[1]))
  const files=[m[1]]
  for(const link of links){
   const a=/^<a href="https:\/\/www\.kent\.edu\/node\/(\d+)">([^<>]+) \((?:XLSX|PDF|DOCX)\)<\/a>$/.exec(link)
   check(a&&!files.includes(a[1])&&!/cancel|withdraw|postpon|award|#\d/i.test(a[2]))
   files.push(a[1])
  }
  if(!m[2].startsWith('RFI/'))out.push({id:m[2],label:clean(title),posted,due,time:stamp[3],files:[...files,docs],amended:/addend|amend/i.test(docs)})
 }
 return out
}
// Both Arkansas buyers publish clocks and supporting files on the board.
// Keep the board as the route. Only fingerprint changes to the document list.
function littleRock(page,day,clean,today){
 const head='<h2 id="tablepress-5-name" class="tablepress-table-name tablepress-table-name-id-5">Bid Opportunities and Information</h2>'+
  '<table id="tablepress-5" class="tablepress tablepress-id-5" aria-labelledby="tablepress-5-name"><thead><tr class="row-1">'+
  ['Closing Date/Time','Information / Description','Award Letter','Award Status'].map((h,i)=>'<th class="column-'+(i+1)+'">'+h+'</th>').join('')+
  '</tr></thead><tbody class="row-striping row-hover">'
 const body=between(page.replace(/<table data-tp-nonce="[A-Za-z0-9_-]{6,64}" /g,'<table '),head,'</tbody></table>')
 const rows=body.split('<tr class="row-')
 check(rows.shift()===''&&rows.length>0&&rows.length<=100&&page.split('id="tablepress-5"').length===2)
 const out=[]
 for(const [i,row] of rows.entries()){
  const prefix=i+2+'"><td class="column-1">'
  check(row.startsWith(prefix)&&row.endsWith('</td></tr>'))
  const cells=row.slice(prefix.length,-10).split(/<\/td><td class="column-[234]">/)
  check(cells.length===4&&cells.every(c=>!/<\/?(?:td|tr|table)\b/i.test(c))&&
   prefix+cells.map((c,j)=>j?'</td><td class="column-'+(j+1)+'">'+c:c).join('')+'</td></tr>'===row)
  const [stamp,details,award,status]=cells
  if(/^Cancel(?:l)?ed$/i.test(stamp))continue
  const m=/^([^<>]+) @ ((?:[1-9]|1[012]):[0-5]\d [ap]\.m\. C[DS]T)$/.exec(stamp)
  check(m)
  const due=writtenDate(m[1],day)
  if(due<today)continue
  check(!award&&!status&&!/cancel|withdraw|award|postpon|closed|rescind|sole source/i.test(details))
  const [primary,...links]=details.split(/(?:<br \/>)+/)
  const title=/^(FB-\d\d-\d{3}) ((?:IFB|RFP|RFQ) [^<>]+)$/.exec(primary)
  check(title&&links.length>0&&links.length<=25)
  const id=title[1],seen=new Set()
  for(const [n,link] of links.entries()){
   const a=/^<a href="https:\/\/ualr\.edu\/procurement\/wp-content\/uploads\/sites\/238\/20\d\d\/(?:0[1-9]|1[012])\/([A-Za-z0-9_.-]{1,160}\.(?:pdf|xlsx?|docx?))">([^<>]+)<\/a>$/.exec(link)
   check(a&&!seen.has(a[1])&&[a[1],a[2]].every(s=>s.match(/FB-\d\d-\d{3}(?!\d)/g)?.join()===id))
   if(!n)check(a[1]===id+'-'+title[2].split(' ')[0]+'-Solicitation.pdf')
   seen.add(a[1])
  }
  out.push({id,label:clean(title[2]),due,time:m[2],files:links,amended:/addend|amend/i.test(details)})
 }
 return out
}

function henderson(page,day,clean,today){
 const results='<h1 id="bkmrk-bid-%26-rfp%2Frfq-result" class="align-center">Bid &amp; RFP/RFQ Results</h1>'
 const normalized=page.replace(/ style="(?:height|width): [\d.]+px;(?: (?:height|width): [\d.]+px;)?"/g,'')
 const header='<table id="bkmrk-current-bids-%26-rfps%2F" border="2" width="827" align="center"><tbody>'+
  '<tr><td colspan="4"><h1 id="bkmrk-current-bids-%26-rfps%2F-1" class="align-center"><strong>Current Bids &amp; RFPs/RFQs</strong></h1></td></tr><tr>'+
  ['Bid Number','Commodity','Department','Closing Date'].map(h=>'<td><strong>'+h+'</strong></td>').join('')+'</tr>'
 const end='</tbody></table><p id="bkmrk-%C2%A0"></p>'+results
 const body=between(normalized,header,end).replaceAll('<p></p>','').replaceAll('<p><strong>','<strong>').replaceAll('</strong></p>','</strong>')
 check(normalized.split('id="bkmrk-current-bids-%26-rfps%2F"').length===2)
 // Only accept the specific HSU buyer and pending date independently
 // confirmed in Recent Bid Results. Never import a results-only row.
 const recent=normalized.split(results)[1].split('</tbody></table>')[0].split('<tr>')
 const out=[],seen=new Set()
 for(const [docs,title,dept,stamp] of grid(body,4,'<td>')){
  const m=/^<strong>([^<>]+)<br>((?:1[012]|[1-9]):[0-5]\d [AP]\.M\. C[DS]T)<\/strong>$/.exec(stamp)
  check(m&&/^<strong>[^<>]+<\/strong>$/.test(title)&&/^<strong>[^<>]+<\/strong>$/.test(dept))
  const due=writtenDate(m[1],day)
  if(due<today)continue
  const links=docs.split('<strong>')
  check(links.shift()===''&&links.length>0&&links.length<=25&&!/cancel|withdraw|postpon|award|closed|sole source|rescind/i.test(docs+dept))
  const names=links.map(link=>{
   const a=/^<a href="https:\/\/kb\.astate\.edu\/attachments\/(\d{1,10})" target="_blank" rel="noopener">([^<>]+)<\/a><\/strong>$/.exec(link)
   check(a&&!seen.has(a[1]))
   seen.add(a[1])
   return a[2].trim()
  })
  const primary=/^(?:HSU )?((?:RFP|BID|RFQ) \d\d-\d\d)(?: .+)?$/.exec(names[0])
  check(primary&&names.every(s=>(s.match(/\b\d\d-\d\d\b/g)||[]).every(n=>primary[1].endsWith(n))))
  const id='HSU '+primary[1],label=clean(title)
  const hits=recent.filter(r=>r.startsWith('<td><strong>'+id+'</strong></td>'))
  check(hits.length===1)
  const confirm=grid('<tr>'+hits[0],4,'<td>')[0]
  check(confirm[2]==='<em><strong>Pending</strong></em>'&&confirm[3]==='<strong>'+m[1]+'</strong>'&&
   clean(confirm[1])&&(label===clean(confirm[1])||label.startsWith(clean(confirm[1])+' ')))
  out.push({id,label,due,time:m[2],files:[docs,dept],amended:/addend|amend|revised/i.test(docs)})
 }
 return out
}
function harper(page,day,clean,today){
 const header='<table class="table table-bordered table-striped" summary="Table describing open bids."><thead><tr>'+
  ['Bid Number','Description','Pre-Bid Meeting','Bid Due'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'
 const section=between(page,'<h1>Bids</h1><h2>Open Bids</h2>','<h2>Awarded Bids</h2>')
 check(section.split('<table').length===2&&section.endsWith('</tbody></table>'))
 const seen=new Set(),result=[]
 for(const [primary,description,meeting,deadline] of grid(between(section,header,'</tbody></table>'),4,'<td>')){
  const due=writtenDate(deadline,day)
  const m=/^<a href="\/about\/directory\/accounting\/bids\/((Q\d{5})(?:%20|[-_A-Za-z0-9]){1,180}\.(?:docx?|pdf))">(Q\d{5})<\/a>$/.exec(primary)
  check(m&&m[2]===m[3]&&!seen.has(m[2])&&!/cancel|withdraw|postpon|award|addend|retract/i.test(m[1]))
  seen.add(m[2])
  // Older bids remain in the open section. Ignore their supporting
  // documents and old conference links. Never use a meeting as a cutoff.
  if(due<today)continue
  const [name,...links]=description.replace(/(?:<br>)+$/,'').split('<br>')
  check(!/[<>]/.test(name)&&links.length<=20&&!/cancel|withdraw|postpon|rescind|closed|award|sole source|\bRFI\b/i.test(clean(description+' '+meeting)))
  const files=[m[1]]
  for(const [i,link] of links.entries()){
   const a=/^<a href="\/about\/directory\/accounting\/bids\/((?:docs\/)?(Q\d{5})(?:%20|[-_A-Za-z0-9]){1,180}\.(?:docx?|pdf|xlsx?))">Addendum (\d+)<\/a>$/.exec(link)
   check(a&&a[2]===m[2]&&a[3]===String(i+1)&&!files.includes(a[1])&&
    !/cancel|withdraw|postpon|award|retract/i.test(a[1])&&
    /addendum(?:%20|[-_])+(\d+)/i.exec(a[1])?.[1]===a[3])
   files.push(a[1])
  }
  const info=meeting.split('<br>')[0]
  if(info!=='N/A'){
   const stamp=/^([A-Z][a-z]+ \d\d?, 20\d\d), (?:[1-9]|1[012])(?::[0-5]\d)?[ap]m (?:Building [A-Z]-\d+|(?:via )?Webex)$/.exec(info)
   check(stamp&&writtenDate(stamp[1],day)<=due)
  }
  result.push({id:m[2],label:clean(name),due,time:'',files:[files,info],amended:files.length>1})
 }
 return result
}
// Minnesota State's own General and IT announcements only. The campus
// system is distinct from state OSP. Do not follow the shared tenant link.
function minnState(page,day,clean){
 const result=[]
 const sections=[
  ['General Opportunities ',1,'<p>&#160;<em href='],
  ['Information Technology Opportunities',3,'<br/><em><strong>Procurement Methods</strong>']
 ]
 for(const [name,n,end] of sections){
  const header='>'+name+'</button></h2><div aria-labelledby="heading-'+n+'"'
  const section=between(page,header,end)
  const entries=between(section+end,' id="chapter-'+n+'"><div class="accordion-body">',end)
   .replace(/^(?:<p>&#160;<\/p>)+/,'').split('<hr/>')
  check(entries.pop()===''&&entries.length<=60)
  for(const entry of entries){
   check(entry.length<=1200)
   const parts=/^<(p|h4)><a href="https:\/\/bids\.sciquest\.com\/apps\/Router\/PublicEvent\?CustomerOrg=MnSCU" rel="noopener" target="_blank">([^]*?)<\/a><\/\1><p>([^]*?)<\/p><p>([^]*?)<\/p>$/.exec(entry)
   check(parts)
   const [label,ref,close]=parts.slice(2).map(raw=>{
    check(!/[<>]/.test(raw.replace(/<\/?(?:em|span)>/g,'')))
    return clean(raw)
   })
   const code=/^Sourcing #:\s*(SRC-[A-Z]{2,10}-20\d\d-\d{6}-(?:RFP|RFQ|IFB|RFB))$/.exec(ref)
   const stamp=/^Closes?: (\d\d?\/\d\d?\/20\d\d) by ((?:1[012]|[1-9]):[0-5]\d ?[ap]m (?:CST|CDT|CSR))$/.exec(close)
   // One announcement says CSR. Retain the literal clock for change
   // detection without interpreting the zone or setting an exact time.
   check(code&&stamp&&day(stamp[1])&&label)
   result.push({id:code[1],label,due:day(stamp[1]),time:stamp[2]})
  }
 }
 check(result.length&&result.length===page.split('Sourcing #:').length-1)
 return result
}

// CWI publishes several schedules on the same page, including expired
// procurements. Only the proposal receipt row supplies a candidate date.
// Retain changes to the schedule and attachments as a digest, never fetch them.
function westernIdaho(page,day,clean,today){
 const body=between(page,'Times are listed in Mountain&nbsp;Time (MT).</li>','<h2>Contact Us</h2>')
 const visible=body.replaceAll('<span class="separator__line" role="separator" aria-hidden="true"></span>','')
 check(!/\shidden(?:=|[ >])|aria-hidden|<template|<strike\b|<del\b|<s\b|style=|display-none/i.test(visible))
 const sections=body.split('<h2 class="news-item-headline">')
 sections.shift()
 check(sections.length&&sections.length<=30&&sections.length===page.split('<table').length-1&&
  sections.length===body.split('<h2').length-1&&sections.length===page.split('Proposals Due').length-1)
 const head='<table class="table table-style-align-center tablesaw tablesaw-stack" border="1" cellpadding="1" cellspacing="1" data-tablesaw-mode="stack" data-tablesaw-minimap role="table">'+
  '<thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader" data-tablesaw-priority="persist">Event</th>'+
  '<th scope="col" role="columnheader" data-tablesaw-priority="1">Date(s)*</th></tr></thead><tbody role="rowgroup">'
 const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
 return sections.map(section=>{
  const title=/^ (RFP \d{2}-20\d\d) ([^<>]+) <\/h2>/.exec(section)
  check(title)
  const [,id,label]=title
  const table=between(section,head,'</tbody></table><p>*Dates are subject to change.</p>')
  const rows=table.split('<tr role="row">')
  check(rows.shift()===''&&rows.length<=40)
  const events=new Map()
  for(const row of rows){
   const m=/^<td role="cell">([^<>]+)<\/td><td role="cell">([^<>]+)<\/td><\/tr>$/.exec(row)
   check(m&&!events.has(m[1])&&(m[1]==='Proposals Due'||!/due|deadline|closing|extension/i.test(m[1])))
   events.set(m[1],m[2])
  }
  const stamp=/^([A-Z][a-z]{2})\.? (\d\d?), (20\d\d), at ((?:1[012]|[1-9])(?::[0-5]\d)? [ap]\.m\. MT)$/.exec(events.get('Proposals Due'))
  check(stamp&&events.has('Request for Proposal Issued &amp; Advertised')&&events.has('Intent to Award'))
  const due=day((months.indexOf(stamp[1])+1)+'/'+stamp[2]+'/'+stamp[3])
  check(due)
  const result={id,label:clean(label),due,time:stamp[4]}
  if(due<today)return result
  const info=section.slice(title[0].length,section.indexOf(head))
  check(!/cancel|withdraw|postpon|rescind|awarded|sole source|extended|closed/i.test(clean(section))&&
   info.includes('<p><a class="btn btn-outline-secondary"')&&!clean(section.split('<p>*Dates are subject to change.</p>')[1]))
  const files=new Set()
  const rest=info.replace(/<a class="btn [a-z -]+" href="https:\/\/cwi\.edu\/file\/([a-z0-9-]+)" data-entity-type="media" data-entity-uuid="[a-f0-9-]{36}" data-entity-substitution="canonical" title="([^"<>]+)">([^<>]+)<\/a>/g,
   (_,slug,name,text)=>{
    check(slug.startsWith(id.toLowerCase().replace(' ','-')+'-')&&name.startsWith(id+' ')&&text.startsWith(id+' ')&&
     !files.has(slug)&&!/cancel|withdraw|postpon|award|retract/i.test(slug+' '+name))
    files.add(slug)
    return ''
   })
  check(files.size&&files.size<=60&&/^<p>[^<>]+<\/p>(?:<p><\/p>)+$/.test(rest))
  return {...result,files:[info,table],amended:/\baddend(?:a|um)\b/i.test(info)}
 })
}

function kean(page,day,clean){
 const header='<p><strong>For e-bid opportunities see below:</strong></p><table><thead><tr>'+
  '<th>Bid No.</th><th>Title</th><th>Status and Deadline</th><th>Postings</th><th>Specs</th></tr></thead><tbody>'
 const rows=between(page,header,'</tbody></table><p>Contact us')
 return grid(rows,5,'<td>').map(([id,title,deadline,postings,specs])=>{
  const stamp=/^<span>((?:1[012]|[1-9]):[0-5]\d [ap]\.m\.) on ([A-Z][a-z]+ \d\d?, 20\d\d)<\/span>$/.exec(deadline)
  check(/^K\d\d-\d\d-\d\d-\d{1,4}$/.test(id)&&stamp&&specs==='&nbsp;'&&clean(title)&&!/[<>]/.test(title))
  const links=postings.split('</a></p>')
  check(links.pop()===''&&links.length>=2&&links.length<=40)
  const paths=new Set()
  const files=links.map(link=>{
   const m=/^<p><a href="(\/media\/[a-z0-9-]+)" data-entity-type="media" data-entity-uuid="([a-f0-9-]{36})" data-entity-substitution="canonical" title="([^"<>]+)">([^<>]+)$/.exec(link)
   check(m&&m[1].startsWith('/media/'+id.toLowerCase()+'-')&&m[3].startsWith(id+' ')&&!paths.has(m[1])&&
    /^(?:Advertisement|Bid Specifications|Addendum No\. [1-9]\d?(?: Ad)?)$/.test(m[4])&&!/cancel|withdraw|postpon|award/i.test(m[3]))
   paths.add(m[1])
   return m.slice(1)
  })
  for(const role of ['Advertisement','Bid Specifications'])check(files.filter(f=>f[3]===role).length===1)
  return {id,label:clean(title),due:writtenDate(stamp[2],day),time:stamp[1],files,amended:files.length>2}
 })
}
export function campusTable(b,html,add,at,day,clean,publishable,summaries){
 const [state,buyer,url,title,parse]=sites[b.key]||[]
 check(b.limited===true&&b.format==='campusTable'&&state&&state===b.state&&buyer===b.name&&url===b.url&&Number.isFinite(Date.parse(at)))
 let page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 // WLU inserts empty Nitro asset markers. Reject any populated template.
 if(b.key==='tntech')check(!b.fips)
 if(b.key==='wlu'){
  check(!b.fips)
  page=page.replace(/<template (?:id="nitro-deferred-styles-marker"|data-nitro-marker-id="[A-Za-z0-9_-]+")><\/template>/g,'')
 }
 // Only the empty React streaming marker is inert. Never parse a
 // second copy of a listing in a template or a hydration script.
 if(b.key==='msumi')page=page.replace('<template id="B:0"></template><div hidden id="S:0">','<div>')
 // These boards omit canonical links. Bind HSU to the exact Open Graph
 // URL and Harper to its purchasing navigation and section boundaries.
 if(b.key==='uncsystem'){
  check(!b.fips&&!b.site&&page.endsWith('</html>')&&!/<(?:base|template)\b|rel="canonical"/i.test(page)&&
   between(page,'<title>','</title>').trim()===title)
 }else if(b.key==='minnstate'){
  // Two navigation anchors also use rel=canonical. Check the page link separately.
  check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&between(page,'<title>','</title>').trim()===title&&
   page.includes('<meta content="'+url+'index.html" property="og:url"/>')&&
   page.includes('<link href="'+url+'index.html" rel="canonical"/>')&&
   page.match(/<link\b[^>]*rel="canonical"/gi)?.length===1)
 }else if(b.key==='hsu'){
  check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&page.includes('<title>'+title+'</title>')&&
   !page.includes('rel="canonical"')&&page.split('property="og:url"').length===2&&page.includes('<meta property="og:url" content="'+url+'">'))
 }else if(b.key==='harper'){
  check(/<\/html\s*>$/.test(page)&&!/<(?:base|template)\b/i.test(page)&&page.includes('<title>'+title+'</title>')&&
   !page.includes('rel="canonical"')&&page.includes('<a href="/about/directory/accounting/bids/">Bids</a>'))
 }else{
  const canonical=b.key==='msumi'?page.includes('<link rel="canonical" href="'+url+'"/>'):
   b.key==='msstate'?page.includes('<meta name="keywords" content="MSU, Mississippi State University, Department of Procurement Services" />'):
   b.key==='uconn'?page.includes('<link href="'+url+'" rel="canonical">'):
   b.key==='iu'?page.includes('<link href="'+url+'" itemprop="url" rel="canonical"/>'):
   b.key==='usao'?page.includes('<link rel="canonical" href="https://usao.edu/vendors/index.html">'):
   ['">','" />'].some(end=>page.includes('<link rel="canonical" href="'+url+end))
  check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&page.includes('<title>'+title+'</title>')&&
   page.split('rel="canonical"').length===(b.key==='msstate'?1:2)&&canonical)
 }
 const today=campusDay(b.key,at)
 const rows=parse(page,day,clean,today)
 const ids=new Set()
 for(const {id,label,due,time,posted,href,files,amended,sole,undated,buyer:campus} of rows){
  check(!ids.has(id)&&(undated?b.key==='wright'&&due===null:due&&Date.parse(due)-Date.parse(today)<=366*86400000)&&(!posted||posted<=today)&&
   publishable(label)&&label.length<=140&&!/cancel|withdraw|postpon|rescind|award|\bRFI\b|�/i.test(label))
  ids.add(id)
  if(due&&due<today)continue
  if(files)summaries?.set(id,JSON.stringify(files))
  if(b.key==='uncsystem')check(publishable(campus))
  add(id,label,due,href||url,b.key==='uncsystem'?campus:buyer,posted,time+(amended?' addenda':''),null,null,{amended,sole})
 }
}
