// County Purchasing's ePro Open Bids link. First 25 only. An opening is
// not a response deadline. Do not persist buyer names or hidden fields.
const url='https://epro.sbcounty.gov/bso/view/search/external/advancedSearchBid.xhtml?openBids=true'
export function sbCode(b){
 if(b.key==='county06071'&&b.fips==='06071'&&b.state==='CA'&&b.format==='sbcounty'&&
    b.name==='San Bernardino County, CA'&&b.limited===true&&b.url===url&&
    b.referral==='https://wp.sbcounty.gov/purchasing/')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const headings=['Bid Solicitation #','Bid Solicitation #','Organization Name','Blanket #',
 'Blanket #','Buyer','Description','Bid Opening Date','Awarded Vendor(s)','Status','Alternate Id']
function plain(value){
 const text=value.replace(/&amp;/g,'&').replace(/&#39;/g,"'").trim()
 check(text&&text.length<=125&&!/[<>@\u0000-\u001f]|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|&(?:#\w+|\w+);/i.test(text))
 return text
}
export function sbCounty(b,html,add){
 check(sbCode(b))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(page.endsWith('</html>')&&!/<base\b/i.test(page)&&
  page.includes('>ePro - /view/search/external/advancedSearchBid.xhtml - openBids=true </title>')&&
  page.includes('>NOCODE_SBCOUNTY_AWS_PROD </span>')&&
  (page.match(/<tbody\b/gi)||[]).length===1&&(page.match(/<\/tbody>/gi)||[]).length===1)
 const labels=[...page.matchAll(/class="ui-column-title">([^<>]+)<\/span>/g)].map(m=>m[1])
 check(JSON.stringify(labels)===JSON.stringify(headings))
 const pages=[...page.matchAll(/<span class="ui-paginator-current">1-([1-9]\d?) of ([1-9]\d{0,4})<\/span>/g)]
 check(pages.length===2&&pages[0][0]===pages[1][0]&&+pages[0][1]===Math.min(25,+pages[0][2]))
 const body=page.split('<tbody id="bidSearchResultsForm:bidResultId_data" class="ui-datatable-data ui-widget-content">')[1]?.split('</tbody>')[0]
 check(body?.endsWith('</tr>'))
 const rows=body.slice(0,-5).split('</tr>'),ids=new Set()
 check(rows.length===+pages[0][1]&&(page.match(/bidDetail\.sda/gi)||[]).length===rows.length)
 for(const [i,row] of rows.entries()){
  const prefix='<tr data-ri="'+i+'" class="ui-widget-content ui-datatable-'+(i%2?'odd':'even')+'">'
  check(row.startsWith(prefix)&&row.endsWith('</td>'))
  const fields=row.slice(prefix.length,-5).split('</td>').map((s,j)=>{
   const td='<td role="gridcell"'+([1,4].includes(j)?' style="display:none"':'')+'>'
   check(s.startsWith(td))
   const value=s.slice(td.length)
   check(!j||!/[<>]/.test(value))
   return value
  })
  const [link,id,agency,blank,hidden,,description,opening,award,status]=fields
  check(fields.length===11&&/^[A-Z0-9]{2,16}-[A-Z0-9]{2,16}-\d{3,8}$/.test(id)&&!ids.has(id)&&
   !blank&&!hidden&&!award&&status==='Sent'&&
   link==='<a href="/bso/external/bidDetail.sda?docId='+id+'&amp;external=true&amp;parentUrl=close" target="_new">'+id+'</a>')
  ids.add(id)
  const date=opening.match(/^(\d\d)\/(\d\d)\/(20\d\d) (?:0?[1-9]|1[012]):[0-5]\d [AP]M$/)
  check(date)
  const day=date[3]+'-'+date[1]+'-'+date[2]
  check(Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day))
  const title=plain(description)
  check(!/cancel|withdraw|postpon|rescinded|\bclosed\b/i.test(title))
  add(id,title,null,'/bso/external/bidDetail.sda?docId='+id+'&external=true&parentUrl=close',
   b.name+' · '+plain(agency),null,'Opening '+opening,null,null,{opening})
 }
}
