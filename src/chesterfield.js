// The county's annual table is an archive of postings. Only recently
// posted FY 26/27 notices are sampled. Neither posting dates nor the
// existence of a document link establish a cutoff or an open event.
const url='https://www.chesterfieldcountysc.com/invitation-for-bid-rfp-listings'
export function chesterfieldCode(b){
 if(b.key==='county45025'&&b.fips==='45025'&&b.format==='chesterfieldSc'&&b.url===url&&
    b.name==='Chesterfield County, SC · recent postings'&&b.state==='SC'&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
export function chesterfield(b,html,add,today){
 check(chesterfieldCode(b)&&/^20\d\d-\d\d-\d\d$/.test(today)&&today<'2027-07-01')
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  page.includes('<title>INVITATION FOR BID/RFP LISTINGS | ChesterfieldCounty</title>')&&
  page.includes('<link rel="canonical" href="'+url+'"/>')&&(page.match(/rel="canonical"/gi)||[]).length===1&&
  page.includes('>Invitation for Bid/RFP Listings</span></h1>')&&page.includes('>178 Mill Street<br')&&
  page.includes('Chesterfield, SC 29709</span>')&&(page.match(/<table\b/gi)||[]).length===1)
 const table=/<table class="\w+"><thead class="\w+ wixui-table__header">([^]*?)<\/thead><tbody class="[\w ]+wixui-table__body ignore-focus">([^]*?)<\/tbody><\/table>/.exec(page)
 check(table&&table[1].replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()==='Title Documents Posting Date'&&
  (table[1].match(/<th\b/g)||[]).length===3)
 const parts=table[2].split(/<tr class="\w+ wixui-table__row" role="row">/)
 check(!parts.shift()&&parts.length>=6&&parts.length<=100&&(page.match(/<tr\b/gi)||[]).length===parts.length+1)
 const files=new Set(),recent=[]
 let last=today,next,archive=false
 for(const part of parts){
  const row=/^<td class="\w+ wixui-table__cell"><div class="\w+"><div class="\w+">([^<>]+)<\/div><\/div><\/td><td class="\w+ wixui-table__cell"><a data-testid="linkElement" href="(https:\/\/www\.chesterfieldcountysc\.com\/_files\/ugd\/[a-f0-9]{6}_[a-f0-9]{32}\.pdf)" target="_blank" class="\w+"><div class="\w+">Documents<\/div><\/a><\/td><td class="\w+ wixui-table__cell"><div class="\w+">(\d\d)\/(\d\d)\/(20\d\d)<\/div><\/td><\/tr>$/.exec(part)
  check(row&&!files.has(row[2]))
  files.add(row[2])
  const posted=row[5]+'-'+row[3]+'-'+row[4]
  check(posted<=last&&Number.isFinite(Date.parse(posted))&&new Date(posted).toISOString().startsWith(posted))
  last=posted
  const title=row[1].replaceAll('&amp;','&').trim()
  if(posted<'2026-06-01'){
   check(/\b\d\d[ -]2526\b/.test(title)&&!title.includes('26/27')&&next===0)
   archive=true
   continue
  }
  const code=title.match(/\b\d\d[ -]26\/27\b/g)
  check(code?.length===1&&!archive&&/^[A-Za-z0-9 &.,'()–\/-]{5,140}$/.test(title)&&
   !/cancel|withdraw|postpon|award|closed|revi[sz]|addend|amend|extend|^RFI\b|ignore |instructions|prompt|www\.|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(title))
  const n=+code[0].slice(0,2)
  // Require a contiguous series through 01. The two most recent
  // independently observed county postings establish a minimum watermark.
  check(n>=1&&(next===undefined?n>=6:n===next))
  next=n-1
  if(n===6)check(posted==='2026-12-16'&&/ENGINEERING SERVICES FOR CHESTERFIELD COUNTY/i.test(title))
  if(n===5)check(posted==='2026-11-13'&&/CMAR Services Construction of New Detention Facility/i.test(title))
  if(Date.parse(today)-Date.parse(posted)<=60*86400000)
   recent.push([code[0].replace(' ','-'),title,null,row[2],b.name,posted,'Posted '+posted+' · '+row[2]])
 }
 check(next===0&&recent.length)
 for(const args of recent)add(...args)
}
