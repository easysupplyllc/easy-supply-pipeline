// Active Bids grid only. BidNumber can be the literal "RFP" on more
// than one notice. Bind to the public detail ID, never the row order.
const portal='https://open.baldwincountyal.gov/BidsVendor'
export const baldwinUrl=portal+'/BidsTable/Read/0'
export function baldwinCode(b){
 if(b.key==='county01003'&&b.fips==='01003'&&b.state==='AL'&&b.format==='baldwinAl'&&
  b.name==='Baldwin County, AL · Active Bids'&&b.limited===true&&b.url===baldwinUrl&&b.site===portal)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const safe=s=>typeof s==='string'&&s===s.trim()&&/^[A-Za-z0-9][A-Za-z0-9 .,()#&'/-]{1,139}$/.test(s)&&
 !/www\.|ignore |instructions|prompt|\d{3}[ .-]?\d{3}[ .-]?\d{4}|cancel|award|withdraw|postpon|sole source|reopen|school board|board of education|\bRFI\b/i.test(s)
function date(value){
 check(typeof value==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d:00$/.test(value)&&
  Number.isFinite(Date.parse(value+'Z'))&&new Date(value+'Z').toISOString()===value+'.000Z')
 return value.slice(0,10)
}
export function baldwinAl(b,body,add,at){
 check(baldwinCode(b)&&body.length<120000)
 let grid
 try{grid=JSON.parse(body)}catch{throw Error('layout')}
 // This endpoint emits compact JSON. Duplicate keys or extra status
 // fields invalidate the entire snapshot, even after a valid first row.
 check(grid&&JSON.stringify(grid)===body.trim()&&Object.keys(grid).length===4&&
  grid.AggregateResults===null&&grid.Errors===null&&Array.isArray(grid.Data)&&
  grid.Total===grid.Data.length&&grid.Total>0&&grid.Total<=100)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const seen=new Set()
 const rows=grid.Data.map(r=>{
  check(r&&Object.keys(r).length===12&&Number.isSafeInteger(r.Id)&&r.Id>0&&r.Id<1e8&&!seen.has(r.Id)&&
   r.Status==='Approved'&&r.IsExpired===false&&r.MonthInt===0&&r.Month===null&&
   Number.isInteger(r.BidCategories)&&r.BidCategories>=1&&r.BidCategories<=50&&
   (r.BidCategories===1?typeof r.CategoryName==='string'&&safe(r.CategoryName.trim()):r.CategoryName===null)&&
   safe(r.BidNumber)&&safe(r.BidTitle))
  seen.add(r.Id)
  const start=date(r.BeginDate),due=date(r.CloseDate)
  check(r.BeginDate.endsWith('T00:00:00')&&start<=today&&today<=due&&
   r.OpenDate===Number(due.slice(0,4))&&Date.parse(due)-Date.parse(start)<=366*86400000)
  const title=r.BidNumber+' · '+r.BidTitle
  check(title.length<=145)
  // BeginDate is labeled Submittal Date. It is not a verified issue
  // date. The detail separates Due from Opening, without a zone.
  return ['Baldwin AL posting '+r.Id,title,due,portal+'/Bids/Details?id='+r.Id,b.name,null,
   JSON.stringify([r.BeginDate,r.CloseDate,r.BidCategories,r.CategoryName?.trim()])]
 })
 for(const args of rows)add(...args)
}
