// Read only Milwaukee County's own aggregation. A portal number is a
// public reference, never authority to fetch an external opportunity.
const url='https://county.milwaukee.gov/EN/Admin-Services/Bids-and-RFPs'
export function milwaukeeCode(b){
 if(b.key==='county55079'&&b.fips==='55079'&&b.format==='milwaukeeWi'&&b.state==='WI'&&
  b.limited===true&&b.url===url&&b.name==='Milwaukee County, WI · Dated portal notices')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
function closing(s){
 const m=/^(Monday )?([A-Z][a-z]+) (\d{1,2})(st|nd|rd|th)?,? (20\d\d)(?:,|\.| at) (1[0-2]|0?[1-9]):([0-5]\d) (AM|PM) (CST|CDT|Central Time)[.,]?$/.exec(s)
 check(m)
 const [,weekday,name,num,suffix,year]=m
 const month=months.findIndex(x=>x===name||x.slice(0,3)===name)+1,d=Number(num)
 const date=new Date(Date.UTC(+year,month-1,d))
 check(month&&date.getUTCMonth()===month-1&&(!weekday||date.getUTCDay()===1)&&
  (!suffix||suffix===({1:'st',2:'nd',3:'rd',21:'st',22:'nd',23:'rd',31:'st'}[d]||'th')))
 return date.toISOString().slice(0,10)
}
export function milwaukeeWi(b,html,add,at){
 check(milwaukeeCode(b)&&html.length<600000&&
  html.includes('<title>County of Milwaukee | DAS | Bids and RFPs | Milwaukee County Department of Admin. Services</title>'))
 const totals=[...html.matchAll(/<span class="totalResults">(\d+) Results\.<\/span>/g)]
 const [,list,...more]=html.split('<h3>Bids and RFPs</h3><div class="OneCol">')
 check(list&&!more.length&&totals.length===1)
 const [prefix,...cards]=list.split(/<div class="item(?: altRow)?">/)
 check(!prefix&&cards.length===+totals[0][1]&&cards.length<=300)
 const ids=new Set(),rows=[],today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 for(const card of cards){
  const [body,footer,...extra]=card.split('<div class="classifications">')
  check(footer&&!extra.length&&body.split('<h4').length===2)
  const header=/<h4 role="presentation">([^]*?)<\/h4><p class="teaser">/.exec(body)?.[1]
  check(header)
  if(!header.includes('bonfirehub.com/opportunities/')){
   check(!/bonfirehub/i.test(header)||header.includes('href="https://countymilwaukee.bonfirehub.com/portal/?tab=openOpportunities"')||
    header.includes('href="https://countymilwaukee.bonfirehub.com/opportunities"'))
   continue
  }
  const match=/^<a target="_blank" rel="noopener noreferrer" href="https?:\/\/countymilwaukee\.bonfirehub\.com\/opportunities\/([1-9]\d{4,8})">([^<>]+)<\/a>$/.exec(header)
  check(match&&!ids.has(match[1]))
  const [,id,title]=match
  ids.add(id)
  const dates=[...body.matchAll(/(?:Close Date|Closing Date|Submission Due Date):\s*([^<]*)</gi)]
  // This undated asphalt card gives a questions deadline only.
  if(id==='264066'&&!dates.length&&title==='ITB 2026-Asphalt Mill and Overlay- College Avenue')continue
  check(dates.length===1)
  const stamp=dates[0][1].trim(),due=closing(stamp)
  if(due<today)continue
  const label=title.replaceAll('&amp;','&')
  check(Date.parse(due)-Date.parse(today)<=366*86400000&&/^(?:RFP|ITB|IFB)[A-Za-z0-9 .,&()'/-]{4,180}$/.test(label)&&
   !/cancel|withdraw|postpon|award|ignore |prompt|instructions|https?|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(label)&&
   !/\b(?:cancelled|canceled|withdrawn|postponed|extended to|intent to award)\b/i.test(body))
  // Preserve the complete title in the revision even where display
  // length is bounded. Omit prose, contacts, URLs and unverified clocks.
  const shown=label.length>145?label.slice(0,144).replace(/ [^ ]*$/,'')+'…':label
  rows.push(['Milwaukee WI posting '+id,shown,due,url,b.name,null,JSON.stringify([stamp,label])])
 }
 check(rows.length>0)
 for(const args of rows)add(...args)
}
