// Public Current Bids only. The county's referral establishes portal
// scope. A shared portal can also carry school and agency purchases.
const portals=new Map([
 ['iwbocomobids',['29019','MO','bocomobids','Boone County Purchasing',
  'https://www.boonemo.gov/purchasing/','/SourcingEvents.aspx?SourceType=1','Boone County, MO · public bid portal']],
 ['iwcol',['31109','NE','col','Lincoln Bidding',
  'https://www.lincoln.ne.gov/City/Departments/Finance/Purchasing','/SourcingEvents.aspx?SourceType=1',
  'Lincoln / Lancaster County, NE · shared bid portal']],
 ['iwchristiancountymo',['29043','MO','christiancountymo','Christian County Purchasing',
  'https://www.christiancountymo.gov/bidding-opportunities/','/SourcingEvents.aspx?SourceType=1']],
 ['iwlexingtoncounty',['45063','SC','lexingtoncounty','Lexington E-Procurement',
  'https://lex-co.sc.gov/procurement-department']],
 ['iwblounttn',['47009','TN','blounttn','Blount County Bids and Contracts',
  'https://blounttn.gov/DocumentCenter/View/29367/Doing-Business-with-Blount-County-Rev-426?bidId=']],
 ['iwelliscounty',['48139','TX','elliscounty','Ellis County & Contracting',
  'https://www.elliscountytx.gov/102/Purchasing']]
])
export function countyIonCode(b){
 const entry=portals.get(b.key)
 if(!entry)return
 const [code,state,tenant,,source,path='/Login.aspx',name]=entry
 if((!name||b.name===name)&&b.format==='ion'&&b.fips===code&&b.state===state&&b.referral===source&&
    b.url==='https://'+tenant+'.ionwave.net'+path)return code
}
// Some counties publish a stable direct Current Bid Opportunities link.
// Only an exact configured referral may skip the usual landing request.
export const directGrid=b=>!!countyIonCode(b)&&!!portals.get(b.key)[5]
function check(ok){if(!ok)throw Error('layout')}
export function countyGrid(b,body){
 if(!portals.has(b.key))return
 check(countyIonCode(b))
 // Direct referrals with reviewed form targets must still be on Current,
 // even if a closed grid retains the same tenant title or stale heading.
 if(portals.get(b.key)[6]){
  const forms=body.match(/<form\b[^>]*>/gi)||[]
  check(forms.length===1&&forms[0]==='<form method="post" action="./SourcingEvents.aspx?SourceType=1" id="aspnetForm" enctype="multipart/form-data">')
 }
 const titles=[...body.matchAll(/<title>\s*([^<]+?)\s*<\/title>/gi)]
 check(titles.length===1&&titles[0][1]===portals.get(b.key)[3]&&
  body.includes('id="ctl00_mainContent_lblPageHeader">Current Bid Opportunities</span>'))
 // Match displayed ordinals to the same table's public detail IDs. A
 // partial grid, new pagination or conflicting key must keep the prior data.
 const totals=[...body.matchAll(/class="rgWrap rgInfoPart">\s*&nbsp;<strong>(\d+)<\/strong> items in <strong>(\d+)<\/strong> pages/g)]
 check(totals.length===1&&+totals[0][2]===1)
 const count=+totals[0][1]
 if(count===0){
  // A blank page or a zero counter alone cannot erase the last grid.
  check((body.match(/id="ctl00_mainContent_rgBidList_ctl00"/g)||[]).length===1&&
   (body.match(/"_currentPageIndex":0,/g)||[]).length===1&&
   !/_clientKeyValues|"BidID"|rgBidList_ctl00__|width="25%"/i.test(body))
  const match=body.match(/<table class="rgMasterTable"[^>]* id="ctl00_mainContent_rgBidList_ctl00"[^>]*>([^]*?)<\/table>/)
  check(match)
  const table=match[1]
  check((table.match(/<tbody\b/gi)||[]).length===1&&
   (body.match(/"_currentPageIndex":/g)||[]).length===1)
  check(table.includes(totals[0][0])&&table.includes('>Bid Number</a>')&&table.includes('>Bid Close Date/Time</a>')&&
   /<\/tfoot>\s*<tbody>\s*<tr class="rgNoRecords">\s*<td colspan="6"[^>]*><div>No records to display\.<\/div><\/td>\s*<\/tr>\s*<\/tbody>\s*$/.test(table))
  return {count,row(){check(false)}}
 }
 check(!body.includes('rgNoRecords'))
 const grids=[...body.matchAll(/"_clientKeyValues":\{([^\n]{0,10000}?)\},"_controlToFocus":"","_currentPageIndex":0,/g)]
 check(grids.length===1&&count>0&&count<=100)
 const keys=grids[0][1].split(','),ids=new Set(),codes=new Set()
 check(keys.length===count)
 for(const [i,key] of keys.entries()){
  const match=/^"(\d+)":\{"BidID":"([1-9]\d{0,14})"\}$/.exec(key)
  check(match&&match[1]===String(i)&&!ids.has(match[2]))
  ids.add(match[2])
 }
 return {
  count,
  row(raw,i,cells,day){
   check(raw.startsWith('<tr ')&&raw.slice(0,raw.indexOf('>')).includes('id="ctl00_mainContent_rgBidList_ctl00__'+i+'"')&&cells.length===7)
   const [,id,title,,,posted,close]=cells
   const code=id.replace(/ Addendum \d+$/i,'').toLowerCase()
   check(code&&!codes.has(code)&&title&&day(posted)&&day(close)&&day(posted)<=day(close)&&
    /^\d{1,2}\/\d{1,2}\/20\d\d (0?[1-9]|1[012]):[0-5]\d:[0-5]\d [AP]M \((ET|CT)\)$/.test(close))
   codes.add(code)
  }
 }
}
