// Commissioners' RFP/RFQ board only. No solicitation numbers displayed.
// Bind the local listing ID to the media UUID, not to the subject or date.
// A closed township notice on the same page does not establish its buyer.
export const lawrenceUrl='https://www.lawrencecountypa.gov/departments/commissioners/rfps'
export function lawrenceCode(b){
 if(b.key==='county42073'&&b.fips==='42073'&&b.state==='PA'&&b.format==='lawrencePa'&&
    b.name==='Lawrence County, PA · Commissioners'&&b.url===lawrenceUrl&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function parseCard(card,today){
 const text=card.replace(/<span(?: class="alerts")?(?: style="(?:font-size: 1[67]\.\d{1,2}px|font-weight: [47]00|color: rgba\(19, 82, 160, 1\))(?:; (?:font-weight: 400|font-size: 17\.64px))?")?>|<strong(?: style="font-size: 16\.8px")?>|<\/(?:span|strong|em)>|<em>/g,'')
  .replace(/&nbsp;|<br>/g,' ').replace(/\s+/g,' ').trim()
 const match=/^([^<>]{3,140}) <a href="(\/getmedia\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/[A-Za-z0-9_-]{3,110}\.pdf)"(?: rel="noopener noreferrer" target="_blank")?>(Request for Proposal|Invitation For Bid|Invitation to Bid) ?<\/a> Status: (Open|Closed) Closes: ([A-Z][a-z]+) ([1-9]|[12]\d|3[01]), (20\d\d) (1[0-2]|[1-9]):([0-5]\d) ?([AP]M)( Mandatory Pre-Bid Meeting: [^<>]{1,180})?$/.exec(text)
 check(match)
 const [,title,link,uuid,kind,status,month,day,year,hour,minute,period,meeting]=match
 const d=new Date(Date.UTC(+year,months.indexOf(month),+day))
 check(d.getUTCMonth()===months.indexOf(month))
 const due=d.toISOString().slice(0,10)
 const open=status==='Open'
 if(open)check(!meeting&&due>=today&&Date.parse(due)-Date.parse(today)<=366*86400000&&
  !/cancel|withdraw|postpon|addend|reopen|award|sole source|township|borough|school district|city of|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]?\d{3}[ .-]?\d{4}|[@#]|&(?!amp;)/i.test(title))
 return {title,link,uuid,open,due,rev:kind+' · '+hour+':'+minute+' '+period}
}
export function lawrencePa(b,html,add,today){
 check(lawrenceCode(b))
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(s.endsWith('</html>')&&!/<(?:template|base)\b|pagination|rel="next"/i.test(s)&&
  s.includes('<title>Lawrence County - RFPs</title>')&&s.includes('<h1>Lawrence County Request for Proposals</h1>')&&
  s.includes('href="/departments/commissioners/rfps" title="/departments/commissioners/rfps" > RFPs </a>')&&
  s.includes('Lawrence County Commissioners Office<br>430 Court Street<br>New Castle, PA &nbsp;16101')&&
  s.includes('Active Requests for Proposals (RFP) for potential bidders will be updated here.'))
 const parts=s.split('<h2 class="bottomBorderPrimary">RFPs / RFQs</h2> </div> <div class="fr-view"> <ul>')
 check(parts.length===2)
 const end=parts[1].indexOf('</ul><p><br></p>')
 check(end>0)
 const cards=parts[1].slice(0,end).split('</li>')
 check(cards.pop()===''&&cards.length>0&&cards.length<=80)
 for(const token of ['Status:', 'Closes:', '<li class="normal">'])check(s.split(token).length===cards.length+1)
 const ids=new Set(),active=[]
 for(const card of cards){
  check(card.startsWith('<li class="normal">'))
  const row=parseCard(card.slice('<li class="normal">'.length),today)
  check(!ids.has(row.uuid))
  ids.add(row.uuid)
  if(row.open)active.push(row)
 }
 check(active.length)
 for(const {title,link,uuid,due,rev} of active)add('Media '+uuid,title,due,link,b.name,null,rev)
}
