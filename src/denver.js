// Denver's contract administration board covers a subset of city and
// county purchases. Its printed closing time has no zone on this page.
const base='https://www.denvergov.org/Business/Contract-Administration/'
const months='January February March April May June July August September October November December'.split(' ')
const check=ok=>{if(!ok)throw Error('layout')}
export function denverCode(b){
 if(b.key==='county08031'&&b.fips==='08031'&&b.name==='City and County of Denver'&&
    b.state==='CO'&&b.format==='denver'&&b.limited===true&&!b.site&&b.url===base+'Current')return b.fips
}
export function denver(b,html,add,at,day,clean,publishable){
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').trimEnd()
 check(denverCode(b)&&Number.isFinite(Date.parse(at))&&page.endsWith('</html>')&&
  page.includes('<link rel="canonical" href="'+b.url+'"')&&
  page.includes('<title>Current Bidding Opportunities - City and County of Denver</title>')&&
  !/<(?:base|template)\b/i.test(page))
 const sections=page.split('<div class="listing-results">')
 check(sections.length===2)
 const pair=sections[1].split('<div class="seamless-pagination left seamless-pagination-count-1">')
 check(pair.length===2&&pair[1].includes('value="Next" disabled="disabled"')&&/\bPage 1 of 1\s*<\/div>/.test(pair[1]))
 const total=/^\s*([1-9]\d?) Result\(s\) Found\s*<\/div>/.exec(pair[0])
 const cards=pair[0].split('<div class="list-item-container">').slice(1)
 check(total&&+total[1]===cards.length&&['<article>','<h2','<a ','Closing date','Status:','Reference number:'].every(x=>pair[0].split(x).length===cards.length+1))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Denver'}),seen=new Map()
 for(const card of cards){
  const m=/^\s*<article>\s*<a href="([^"<>]+)"\s*>\s*<h2 class="list-item-title">([^<>]+)<\/h2>\s*<p class="reference-number small-text">\s*<span class="label">Reference number:&nbsp;<\/span>(Solicitation|Contract) No\. (20\d{7})<\/p>\s*<p class="applications-closing field-label small-text">Closing date\s+([A-Z][a-z]+) (\d\d), (20\d\d), ((?:0[1-9]|1[012]):[0-5]\d [AP]M)<\/p>\s*<p class="status-list tagged-as-list">\s*<span class="label">Status:&nbsp;<\/span>Open<\/p>\s*<\/a>\s*<\/article>\s*<\/div>/.exec(card)
  check(m)
  const [,href,title,kind,id,month,d,y,clock]=m
  const label=clean(title),due=day((months.indexOf(month)+1)+'/'+d+'/'+y)
  check(href===base+'Bids/'+id&&publishable(label)&&label.length<=145&&due&&
   !/cancel|withdraw|postpon|\b(?:RFI|closed|award|results)\b/i.test(label)&&
   Date.parse(due)-Date.parse(today)<=366*86400000)
  const signature=JSON.stringify([label,kind,due,clock])
  check(!seen.has(id)||seen.get(id)===signature)
  if(seen.has(id))continue
  seen.set(id,signature)
  if(due>=today)add(id,label,due,href,b.name,null,kind+' '+due+' '+clock,'Due '+clock,b.state)
 }
}
