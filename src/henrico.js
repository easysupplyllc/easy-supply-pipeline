// Public first page only. Never follow APEX actions or keep session fields.
// The board reports a date, not the controlling receipt time. Emergency
// closures and amendments require independent verification at the issuer.
export const henricoUrl='https://apds.henrico.gov/ords/prod/f?p=233193%3A410'
export function henricoCode(b){
 if(b.key==='county51087'&&b.fips==='51087'&&b.state==='VA'&&b.format==='henricoVa'&&
    b.name==='Henrico County, VA · Current Solicitations (first page)'&&
    b.limited===true&&b.url===henricoUrl)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
function date(raw){
 const parts=/^(\d\d)-([A-Z]{3})-(20\d\d)$/.exec(raw)
 check(parts)
 const month='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ').indexOf(parts[2])
 const value=new Date(Date.UTC(+parts[3],month,+parts[1]))
 check(month>=0&&value.getUTCMonth()===month)
 return value.toISOString().slice(0,10)
}
const start='<table class="t-Report-report" summary="Solicitations"> '
const headers=['SOLICITATION_NUMBER','TITLE','SOLICITATION_TYPE','END_DATE','AMENDED_ON','BID_ID']
function listing(raw,today){
 const cells=raw.split('</td>')
 check(cells.pop()===''&&cells.length===6)
 const [id,link,kind,end,amended,hidden]=cells.map((cell,n)=>{
  const tag='<td class="t-Report-cell" '+(n>=2&&n<=4?'align="center" ':'')+'headers="'+headers[n]+'">'
  check(cell.startsWith(tag))
  return cell.slice(tag.length)
 })
 check(/^\d{2}-\d{4}-(0[1-9]|1[0-2])[A-Z]{2,3}$/.test(id)&&/^(ITB|IFB|RFP|RFI|RFQ)$/.test(kind))
 const anchor=/^<a href="javascript&#x3A;&#x20;apex\.item&#x28;&#x27;P410_BID_ID&#x27;&#x29;\.setValue&#x28;([1-9]\d{3,5})&#x29;&#x3B;" >([^<>]{3,145})<\/a>$/.exec(link)
 check(anchor&&hidden==='<span class="u-DisplayNone">'+anchor[1]+'</span>')
 const [,bid,title]=anchor
 check(!/^RFI\b/i.test(title)&&title===title.trim()&&!/cancel|withdraw|postpon|award|reopen|sole source|@|https?:|www\.|ignore |instructions|prompt|&(?!amp;)|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(title))
 const due=date(end),revision=amended==='-'?'':date(amended)
 check(due>=today&&Date.parse(due)-Date.parse(today)<=366*86400000&&revision<=today)
 return {id,bid,title,kind,due,revision}
}
export function henricoVa(b,html,add,today){
 check(henricoCode(b))
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(s.endsWith('</html>')&&s.includes('<title>Solicitations</title>')&&
  s.includes('<i>Current Solicitations</i><br>This page provides information regarding procurement opportunities currently advertised by the County of Henrico, Virginia.')&&
  s.includes('Purchasing Division, 8600 Staples Mill Road, Henrico, VA 23228')&&
  !/<(?:template|base)\b/i.test(s)&&s.split('class="t-Report-report"').length===2)
 const sections=s.split(start)
 check(sections.length===2)
 const table=sections[1]
 const parts=table.split(' </table> </div> <div class="t-Report-links"></div> <table class="t-Report-pagination ')
 check(parts.length===2)
 const [head,body,...more]=parts[0].split('</thead> <tbody> ')
 check(!more.length&&head.startsWith('<thead><tr>')&&body?.endsWith(' </tbody>')&&
  [...head.matchAll(/<th [^>]*\bid="([A-Z_]+)"/g)].map(m=>m[1]).join()===headers.join()&&
  head.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()==='Solicitation Number Title Solicitation Type End Date Amended On'&&
  head.split('icon-rpt-sort-desc').length===2&&head.split('</th>')[3]?.includes('icon-rpt-sort-desc'))
 const rows=body.slice(0,-' </tbody>'.length).split('</tr>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=7&&s.split('headers="SOLICITATION_NUMBER"').length===rows.length+1)
 const pager=parts[1].split('</table>')[0]
 const count=pager.match(/<span class="t-Report-paginationText">row\(s\) 1 - ([1-7]) of ([1-9]\d{0,3})<\/span>/)
 check(count&&+count[1]===rows.length&&rows.length===Math.min(7,+count[2])&&
  s.split('class="t-Report-paginationText"').length===2&&!pager.includes('paginationLink--prev')&&
  pager.includes('paginationLink--next')===(+count[2]>7))
 const ids=new Set(),bids=new Set()
 let previous
 for(const raw of rows){
  const row=raw.trim()
  check(row.startsWith('<tr>'))
  const {id,bid,title,kind,due,revision}=listing(row.slice(4),today)
  check(!ids.has(id)&&!bids.has(bid)&&(!previous||due<=previous))
  ids.add(id);bids.add(bid);previous=due
  if(kind==='RFI'||/\b(public schools|school board|disposal and remarketing of surplus)\b/i.test(title))continue
  add(id,title,due,b.url,b.name,null,JSON.stringify([bid,kind,revision]))
 }
}
