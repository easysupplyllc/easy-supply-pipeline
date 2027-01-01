// Local buyers only. Keep packet links out of discovery, including appendices.
// Changes to their destinations still renew review through the summary digest.
const check=ok=>{if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function date(day,month,d,y,today,weekday){
 const iso=day((months.indexOf(month)+1)+'/'+d+'/'+y)
 check(iso&&Math.abs(Date.parse(iso)-Date.parse(today))<=366*86400000)
 if(weekday)check(new Date(iso).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long'})===weekday)
 return iso
}
function subject(title,publishable){
 check(publishable(title)&&/^[A-Za-z0-9][A-Za-z0-9 &.,'()/#-]{2,135}$/.test(title)&&
  !/award|cancel|postpon|withdraw|closed|suspend|\bRFI\b|draft|&\w+;/i.test(title))
}
export function topeka(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='topekametro'&&b.url==='https://www.topekametro.org/open-rfps'&&b.state==='KS'&&
  b.name==='Topeka Metro, KS'&&b.limited===true&&!b.fips&&!b.site&&
  html.includes('Topeka Metropolitan Transit Authority in Topeka, Kansas'))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const parts=html.split('Topeka Metro’s current bid and proposal opportunities.')
 check(parts.length===2)
 const start=parts[1].split('>View awarded contracts</a>.</p>')
 check(start.length===2)
 const end=start[1].split('<p class="headline">DBE Goal Calculation')
 check(end.length===2&&end[0].length<150000)
 const cards=end[0].replaceAll('<p>&nbsp;</p>','').trim().split(/(?<=<\/p>)(?=<p><span style="[^"]*font-size: 24px;)/)
 const seen=new Set()
 for(const card of cards){
  const row=/^<p><span style="[^"]+">([^<>]+)<\/span><\/p><ul>(.+?)<\/ul><p><span style="[^"]+">([^<>]+)<\/span><\/p>$/.exec(card)
  check(row)
  const title=clean(row[1])
  subject(title,publishable)
  const links=row[2].split('</li>').map(x=>x.trim())
  check(links.pop()===''&&links.length>0&&links.length<=40)
  let id,kind,rev=''
  for(const link of links){
   const a=/^<li><span [^<>]*><a (?:style="[^"]*" )?href="\/uploads\/[a-zA-Z0-9]{8}\/([A-Za-z0-9_-]+\.pdf)" data-track-event="click" data-track-action="file_download">([^<>]+)<\/a><\/span>$/.exec(link)
   check(a)
   const label=clean(a[2])
   if(!id){
    const code=/^(RFB|RFQ|RFP) (TO-\d\d-\d\d)$/.exec(label)
    check(code&&a[1]===code[1]+code[2]+'.pdf'&&!seen.has(code[2]))
    kind=code[1]
    id=code[2]
    seen.add(id)
   }else{
    check(/^(Appendix [IVX]+|Q&A \d+|Addendum \d+)$/.test(label)&&
     !/cancel|withdraw|award/i.test(a[1])&&(!/TO-\d/i.test(a[1])||a[1].endsWith(id+'.pdf')))
    if(!label.startsWith('Appendix'))rev='Updates'
   }
  }
  const m=/^(Bids|Proposals|Statements of Qualifications) are due no later than ((?:[1-9]|1[012]):[0-5]\d[ap]m) on ([A-Z][a-z]+), ([A-Z][a-z]+) (\d{1,2}), (20\d\d)\.$/.exec(row[3])
  check(m&&m[1]===({RFB:'Bids',RFQ:'Statements of Qualifications',RFP:'Proposals'})[kind])
  const due=date(day,m[4],m[5],m[6],today,m[3])
  if(due<today)continue
  summaries?.set(id,card)
  add(id,title,due,b.url,b.name,null,rev,m[2])
 }
}
const board='https://www.campbellcountyky.gov/opportunities-bids/bids/'
export function campbellCode(b){
 if(b.key==='county21037'&&b.name==='Campbell County, KY'&&b.fips==='21037'&&b.state==='KY'&&
  b.format==='campbellKy'&&b.url===board&&!b.site&&b.limited===true)return b.fips
}
export function campbell(b,html,add,at,day,clean,publishable,summaries){
 check(campbellCode(b)&&html.includes('<link rel="canonical" href="'+board+'"')&&
  html.includes('<title>Bids | Campbell County</title>')&&html.includes('Newport, KY 41071'))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const cards=html.split('<li class="gs-feed-list-item ').slice(1)
 check(cards.length&&cards.length===html.split('class="gs-feed-list-title').length-1&&cards.length<100)
 const seen=new Set()
 for(const card of cards){
  const a=/<a href="(\/opportunities-bids\/posts\/([a-z0-9-]{3,100})\/)" title="[^"<>]*" class="gs-feed-list-title ">([^<>]+)<\/a>\s*<span class="gs-feed-list-description">([\s\S]*?)<\/span>\s*<div class="gs-feed-list-author-date">/.exec(card)
  check(a&&card.includes('href="/opportunities-bids/authors/campbell-county/">Campbell County</a>')&&!seen.has(a[2]))
  seen.add(a[2])
  if(['surplus','cdbg-2026-application-draft-public-hearing-notice'].includes(a[2]))continue
  const title=a[3].replace(' &#x2013; ',' - ')
  subject(title,publishable)
  check(/^(RFP|RFQ|RFB) - /.test(title)&&title.toLowerCase().replace(/[^a-z0-9]+/g,'-')===a[2])
  // A packet reference must belong to the county. Never copy or follow it.
  const files=[...a[4].matchAll(/<a [^<>]*?href="(\/media\/[a-z0-9]+\/[a-zA-Z0-9_-]+\.pdf)"[^<>]*>/g)]
  check(files.length>0&&files.length===a[4].split('href=').length-1&&
   files.every(file=>!/(cancel|withdraw|award|postpon)/i.test(file[1])))
  const info=clean(a[4])
  check(/^Campbell County Fiscal Court will accept sealed /.test(info)&&
   !/cancel|withdraw|award|postpon|extended|suspend|closed/i.test(info)&&info.split(/deadline/i).length===2&&
   (info.match(/\d{1,2}:\d{2}/g)||[]).length===2)
  const m=/ Issue (RF[PQB]) : ([A-Za-z]+) (\d{1,2}), (20\d\d) \1 Deadline : ([A-Za-z]+) (\d{1,2}), (20\d\d), ([1-9]|1[012]):([0-5]\d) ([AP]M) ET, ([1-9]|1[012]):([0-5]\d) ([AP]M) CT Department : /.exec(info)
  check(m&&title.startsWith(m[1])&&m[9]===m[12]&&+m[8]%12+(m[10]==='PM'?12:0)===1+(+m[11]%12)+(m[13]==='PM'?12:0))
  const posted=date(day,m[2],m[3],m[4],today),due=date(day,m[5],m[6],m[7],today)
  check(posted<=today&&posted<=due)
  if(due<today)continue
  // Post slugs identify notices, not issuer-assigned solicitation numbers.
  const id='KY21037-'+a[2]
  summaries?.set(id,a[4])
  add(id,title,due,a[1],b.name,posted,'',m[8]+':'+m[9]+' '+m[10]+' ET')
 }
}
