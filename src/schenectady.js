// Unfiltered first page only. Never request a file, a bidder list or a
// third-party portal. Only the public board URL enters the directory.
import {eastern} from './markets.js'
export const schenectadyUrl='https://www.schenectadycountyny.gov/current-bids'
export function schenectadyCode(b){
 if(b.key==='county36093'&&b.state==='NY'&&b.fips==='36093'&&b.format==='schenectadyNy'&&
    b.url===schenectadyUrl&&b.limited===true&&b.name==='Schenectady County, NY · Current Bids (first page)')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
function date(field,posted){
 const label=posted?'Date Posted:':'Bid Received No Later Than:'
 const m=/<time datetime="(20\d\d-\d\d-\d\dT\d\d:\d\d:00Z)" class="datetime">([^<>]+)<\/time> <\/span><\/span>$/.exec(field)
 check(m&&field.split('<time').length===2&&field.includes('>'+label+'</span><span class="field-content biddate"><time ')&&
  Number.isFinite(Date.parse(m[1]))&&new Date(m[1]).toISOString().replace('.000','')===m[1])
 const local=eastern(m[1]),day=local.slice(0,10),[y,mo,d]=day.split('-')
 const hour=+local.slice(11,13),minute=local.slice(14,16)
 const printed=posted?mo+'/'+d+'/'+y:Number(mo)+'/'+Number(d)+'/'+y.slice(2)+' '+(hour%12||12)+':'+minute+(hour<12?' AM':' PM')
 check(printed===m[2])
 return {day,stamp:m[1]}
}
const unsafe=/cancel|withdraw|reopen|postpon|reschedul|sole source|notice of award|ignore |instructions|prompt|@|https?:|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i
function revisions(field,id){
 const start='>Addenda Issued:</span><span class="field-content biddate">'
 const parts=field.split(start)
 check(parts.length===2&&parts[1].endsWith('</span></span>'))
 const files=parts[1].slice(0,-14).trim()
 if(!files)return []
 const rows=files.split(/\s*,\s*(?=<span class="file )/)
 check(rows.length<=10)
 return rows.map((row,i)=>{
  const m=/^<span class="file file--mime-application-pdf file--application-pdf"> <a href="\/sites\/default\/files\/bids\/([A-Za-z0-9_%()-]{6,180}\.pdf)" type="application\/pdf" title="([^"<>]{1,190})">(Addendum \d+ - [^<>]{1,145})<\/a><\/span>$/.exec(row)
  check(m&&!unsafe.test(row)&&!/%(?!20|26)/.test(m[1]))
  const name=m[1].replaceAll('%20',' ').replaceAll('%26','&')
  check(name===m[2].replaceAll('&amp;','&')&&name.replaceAll(' ','_').startsWith(id+'_Add_'+(i+1))&&
   /^[_ -]/.test(name.slice((id+'_Add_'+(i+1)).length))&&m[3].startsWith('Addendum '+(i+1)+' - '))
  return [name,m[3]]
 })
}
// The meeting can change independently of the bid date. Bind only its
// public scheduling text and leave addresses and the narrative off the feed.
function meeting(field){
 const start='>Walk-Thru or Pre-Bid Conference Appointment:</span><div class="field-content biddate">'
 const parts=field.split(start)
 check(parts.length===2&&parts[1].endsWith('</div></div>'))
 const raw=parts[1].slice(0,-12)
 if(raw==='N/A')return null
 const when=/^<p>(A (?:mandatory |non-mandatory )?pre-bid walkthrough will be held on [A-Z][a-z]+ \d{1,2}, 20\d\d, at (?:1[012]|[1-9]):[0-5]\d [AP]M)(?:,| at |\.)/i.exec(raw)
 check(when&&raw.endsWith('</p>')&&!/reschedul|amend|revis|extend|postpon|cancel/i.test(raw))
 return when[1]
}
const fields=['field-bid-no','title','field-posted-date','field-bid-received-no-later-than','field-bid-status','field-addenda-issued','field-walk-thru','body']
export function schenectadyNy(b,html,add,today){
 check(schenectadyCode(b))
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(s.endsWith('</html>')&&!/<(?:template|base)\b/i.test(s)&&s.includes('<title>Current Bids | Schenectady County</title>')&&
  s.includes('<link rel="canonical" href="'+b.url+'" />')&&s.split('rel="canonical"').length===2&&
  s.includes('The County of Schenectady has the following bidding opportunities available.')&&
  s.includes('Purchasing Department-2nd Floor, 620 State St., Schenectady, NY.')&&
  s.includes('action="/current-bids" method="get"')&&
  s.includes('<option value="All" selected="selected">- Any -</option><option value="44">Closed</option><option value="42">Open</option><option value="43">Reopened</option></select>'))
 const list=s.split('<div class="view-content-wrap"> ')
 check(list.length===2)
 const end=list[1].split(' </div> </div> <nav class="pager"')
 check(end.length===2&&end[1].includes('<li class="pager__item is-active"> Page 1 </li> <li class="pager__item pager__item--next"> <a href="/current-bids?page=1" title="Go to next page" rel="next">'))
 const cards=end[0].split('<div class="item"> ')
 check(cards.shift()===''&&cards.length===25&&s.split('class="field-content bidtitle"').length===26&&s.split('>Status: ').length===26)
 const seen=new Set(),active=[]
 let previous=today
 for(const card of cards){
  const parts=card.trim().split(/<(?:div|span) class="views-field views-field-/)
  check(parts.shift()===''&&parts.length===fields.length&&parts.every((v,i)=>v.startsWith(fields[i]+'">')))
  const no=/&nbsp;Bid #:&nbsp;(RF[BP]-20\d\d-\d\d)<\/div><\/div>$/.exec(parts[0])
  const link=/^title"><span class="field-content bidtitle"><a href="\/sites\/default\/files\/bids\/(RF[BP]-20\d\d-\d\d)(_Notice_to_(?:Bidders|Proposers)(?:_\d)?\.pdf)">([^<>]+)<\/a><\/span><\/div>$/.exec(parts[1])
  check(no&&link&&no[1]===link[1]&&!seen.has(no[1]))
  const id=no[1],title=link[3],posted=date(parts[2],true),due=date(parts[3],false)
  seen.add(id)
  check(posted.day<=previous&&posted.day<=due.day)
  previous=posted.day
  const status=/^field-bid-status"><span class="field-content biddate"><div class="status-(42|44)">Status: (Open|Closed)<\/div><\/span><\/span>$/.exec(parts[4])
  check(status&&(status[1]==='42')===(status[2]==='Open'))
  if(status[2]==='Closed')continue
  check(due.day>=today&&Date.parse(due.day)-Date.parse(today)<=366*86400000&&
   title.trim()===title&&title.length>=3&&title.length<=145&&!unsafe.test(title)&&
   !/^(?:RFI\b|intent to award|award notification)|&(?!amp;)|\b(?:SUNY|school district|board of education)\b/i.test(title)&&
   parts[7].includes('The County of Schenectady will be accepting '+(id.startsWith('RFB')?'bids':'proposals')+' for ')&&
   !/cancelled|canceled|withdrawn|postponed|reopened/i.test(parts[6]+parts[7]))
  // Preserve the displayed receipt day. Keep the verified timestamp and
  // notice/addendum changes in the review binding, never as release proof.
  active.push([id,title,due.day,b.url,b.name,posted.day,JSON.stringify([due.stamp,link[2],revisions(parts[5],id),meeting(parts[6])])])
 }
 check(active.length)
 for(const args of active)add(...args)
}
