// Sullivan County Purchasing publishes numbered bids under a common
// receipt sentence. The list directs readers to request specifications.
// Keep only listing metadata. Neither opening time nor the notice's
// printed date establishes a verified clock or an online posting date.
const url='https://www.sullivanny.gov/Departments/Purchasing/Bids'
export function sullivanCode(b){
 if(b.key==='county36105'&&b.format==='sullivanNy'&&b.name==='Sullivan County, NY'&&
    b.fips==='36105'&&b.state==='NY'&&b.url===url&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
function date(s){
 const parts=/^([A-Z][a-z]+) ([1-9]|[12]\d|3[01]), (20\d\d)$/.exec(s)
 check(parts)
 const month='January February March April May June July August September October November December'.split(' ').indexOf(parts[1])
 const d=new Date(Date.UTC(+parts[3],month,+parts[2]))
 check(d.getUTCMonth()===month)
 return d.toISOString().slice(0,10)
}
export function sullivanNy(b,html,add,today){
 check(sullivanCode(b)&&/^20\d\d-\d\d-\d\d$/.test(today))
 const page=html.replaceAll('&nbsp;',' ').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<base\b/i.test(page)&&page.includes('<title>Bids | Sullivan County NY</title>')&&
  page.includes('<link rel="canonical" href="'+url+'" />')&&page.includes('<h1 class="page-title"> <span>Bids</span> </h1>'))
 const split=page.split('<article data-history-node-id="791" class="node node--type-page node--view-mode-full clearfix">')
 check(split.length===2&&page.split(/<article\b/i).length===2)
 const article=split[1].split('</article>')[0]
 const [notice,footer,...extra]=article.split('<hr><p><strong>BIDDERS, PLEASE BE AWARE...</strong></p>')
 check(!extra.length&&footer?.startsWith('<p>For competitive bids involving New York State funds,')&&
  footer.endsWith('</div> </div> ')&&page.includes('</article>')&&!/cancel|withdraw|postpon|addend|amend|extended|sealed bids|legal notice|B-\d\d-/i.test(footer.replace(/<!--[^]*?-->/g,'')))
 const intro=' <header> </header> <div class="node__content clearfix"> <div class="field field--name-body field--type-text-with-summary field--label-hidden field__item"><p class="nav_item nav_first nav_last">Please see the current Bid Legal notice(s): how to submit your Proposals and how to access the documents below. Please email: '
 check(notice.startsWith(intro))
 const head=/^<a href="mailto:[a-z]+@sullivanny\.gov"><strong>[a-z]+@sullivanny\.gov<\/strong><\/a> for bid specifications\.<strong> <\/strong><br> <strong>LEGAL NOTICE<\/strong><\/p><p><strong> COUNTY OF SULLIVAN<\/strong><\/p><p><strong>Sealed bids for the following will be received by the Director of the Department of Purchasing and Central Services at the Sullivan County Government Center, 100 North Street, Monticello, New York 12701, \(845\) \d{3}-\d{4}, until ((?:1[0-2]|[1-9]):[0-5]\d [AP]\.M\.) on ([A-Za-z]+), ([^<>]{10,20}), at which time the bids will be publicly opened and read\.<\/strong><br>/.exec(notice.slice(intro.length))
 check(head)
 const due=date(head[3])
 check(['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(due).getUTCDay()]===head[2]&&due>=today)
 const tail=notice.slice(intro.length+head[0].length).split('<p><strong>Bid Forms, including specifications, may be obtained from the Director at the above address, and all bids are subject to the terms and conditions therein set forth.</strong></p>')
 const dated=/^<p><strong>Dated: ([^<>]{10,20}) <\/strong><\/p>$/.exec(tail[1])
 check(tail.length===2&&dated&&tail[0].endsWith('</p>'))
 const issued=date(dated[1])
 check(issued<=today&&issued<=due)
 const rows=tail[0].slice(0,-4).split('</p><p>'),ids=new Set()
 check(rows.length<=50)
 const items=rows.map((row,i)=>{
  const m=/^<strong>([1-9]\d?)\. ([A-Za-z0-9 &.,'()–-]{3,145}) \((B-\d{2}-\d{2,3})\)<\/strong>$/.exec(row)
  check(m&&+m[1]===i+1&&!ids.has(m[3])&&m[3].slice(2,4)===due.slice(2,4))
  ids.add(m[3])
  const label=m[2].trim()
  check(/[a-z]{3}/i.test(label)&&!/cancel|withdraw|postpon|rescind|award|closed|ignore |instructions|prompt|www\.|\d{3}[ .-]\d{3}[ .-]\d{4}|addend|amend|extended|B-\d\d-|^RFI\b/i.test(label))
  return [m[3],label,due,url,b.name,null,'Dated '+issued+' · Receipt '+head[1]]
 })
 for(const args of items)add(...args)
}
