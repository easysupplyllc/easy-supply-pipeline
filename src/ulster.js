// Department of General Services legal notices only. The county's other
// opportunities link leads off-site. Do not request that portal or infer
// a cutoff from either the display date or the public opening time.
export const ulsterUrl='https://www.ulstercountyny.gov/Departments/General-Services/Legal-Notices'
export function ulsterCode(b){
 if(b.key==='county36111'&&b.fips==='36111'&&b.name==='Ulster County, NY'&&b.state==='NY'&&
    b.format==='ulsterNy'&&b.url===ulsterUrl&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const months='January February March April May June July August September October November December'.split(' ')
const days='Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')
function date(text){
 const m=/^([A-Z][a-z]+), ([A-Z][a-z]+) (0?[1-9]|[12]\d|3[01]), (20\d\d)$/.exec(text)
 check(m)
 const month=months.indexOf(m[2]),d=new Date(Date.UTC(+m[4],month,+m[3]))
 check(d.getUTCMonth()===month&&days[d.getUTCDay()]===m[1])
 return d.toISOString().slice(0,10)
}
function notice(text,id,display,today){
 const proposal=id.startsWith('RFP')
 const m=proposal?
  /^NOTICE TO RESPONDERS: Sealed proposals for (RFP-UC\d\d-\d{3}) (.{3,145}?) will be received on or before ([A-Za-z0-9, ]{15,32}) at ((?:1[012]|[1-9]):[0-5]\d [AP]M) at the Ulster County Department of General Services, 100 Development Court, Kingston, NY\.$/.exec(text):
  /^NOTICE TO BIDDERS: Sealed bids will be received, publicly opened, and read at the Ulster County Department of General Services, 100 Development Court, Kingston, NY 12401 on ([A-Za-z0-9, ]{15,32}) at ((?:1[012]|[1-9]):[0-5]\d [AP]M) for (.{3,145}?), BID #(RFB-UC\d\d-\d{3})\.$/.exec(text)
 check(m)
 const [code,title,when,time]=proposal?m.slice(1):[m[4],m[3],m[1],m[2]]
 const day=date(when)
 check(code===id&&day===date(display)&&day>=today&&Date.parse(day)-Date.parse(today)<=366*86400000&&
  /^[A-Za-z0-9 &'(),.\/-]+$/.test(title)&&/[a-z]{3}/i.test(title)&&
  !/withdraw|cancel|postpon|amend|addend|extend|reschedul|award|closed|ignore |instructions|prompt|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}|RF[IBP]\b|\breceived\b/i.test(title))
 return {title,day,proposal,time}
}
export function ulsterNy(b,html,add,today){
 check(ulsterCode(b))
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/<br\s*\/?>/gi,' ').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b|rel="next"/i.test(page)&&
  page.includes('<title>Legal Notices - Ulster County</title>')&&page.includes("<h1 class='oc-page-title '>Legal Notices</h1>")&&
  page.includes('<link rel="canonical" href="'+ulsterUrl+'" />')&&(page.match(/rel="canonical"/gi)||[]).length===1&&
  page.includes('244 Fair Street, PO Box 1800 Kingston, NY 12402</p>')&&
  page.includes('<div class="seamless-pagination-info right" role="status"> Page 1 of 1 </div>')&&
  (page.match(/seamless-pagination-info/g)||[]).length===1&&(page.match(/listing-results/g)||[]).length===1)
 const list=/<div class="listing-results"> ([1-9]\d?) Result\(s\) Found <\/div> <div class="list-container public-notice-list-container left"> (.*?) <\/div> <div class="seamless-pagination left seamless-pagination-count-1">/.exec(page)
 check(list&&(page.match(/<article\b/gi)||[]).length===+list[1])
 const seen=new Set(),rows=[]
 const start='<div class="list-item-container homepage-show"> <article> '
 const cards=list[2].split(start)
 check(cards.shift()===''&&cards.length===+list[1])
 for(const card of cards){
  const m=/^<a href="([^"]+)" > <h2 class="list-item-title"> Legal Notice - #?(RF[PB]-UC\d\d-\d{3}) <\/h2> <p class="on-display-until small-text"><span class="display-text">On display until <\/span> <span class="display-date">([^<>]+)<\/span><\/p> <p >([^<>]+)<\/p> <p class="tagged-as-list"> <span class='label'>Tagged as:&nbsp;<\/span><span class="text"> <span class="separator">,&nbsp;<\/span>Procurement<\/span><\/p> <\/a> <\/article> <\/div>$/.exec(card.trim())
  check(m&&!seen.has(m[2]))
  const [,link,id,display,body]=m
  seen.add(id)
  const {title,day,proposal,time}=notice(body.replaceAll('&amp;','&'),id,display,today)
  check(link===ulsterUrl+'/'+day.slice(0,7).replace('-','/')+'/Legal-Notice-'+id)
  rows.push([id,title,proposal?day:null,link,b.name,null,(proposal?'Receipt ':'Opening ')+day+' '+time])
 }
 for(const args of rows)add(...args)
}
