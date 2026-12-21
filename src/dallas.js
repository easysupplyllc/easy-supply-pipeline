// Dallas publishes a view-only copy. The controlling addenda and deadline
// are on BidNet. Bind the visible file list to review, never infer a cutoff.
export function dallasCode(b){
 if(b.key==='county48113'&&b.name==='Dallas County, TX'&&b.format==='dallas'&&
    b.fips==='48113'&&b.state==='TX'&&b.limited===true&&
    b.url==='https://dallascounty.org/departments/purchasing/current-business-ops.php')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const clean=s=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim()
const folder='/Assets/uploads/docs/purchasing/Annual-Quotes-Bids-RFPs/IFB-RFP-RFQ/'
export function dallas(b,html,add,day){
 const page=html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 check(dallasCode(b)&&clean(page.match(/<title>([^<]*)<\/title>/)?.[1]||'')===
  'Purchasing Department | View and Download Current Formal Business Opportunities'&&
  page.includes('to Dallas County formal solicitations')&&page.includes('view and download only')&&
  page.includes('href="https://www.bidnetdirect.com/texas/dallas-county"')&&
  (page.match(/<table\b/gi)||[]).length===1&&!/<base\b|rel=["']next|[?&]page=|\bpagination\b/i.test(page))
 const table=page.match(/<table class="table table-striped table-condensed table-responsive"[^>]*>\s*<tbody>([^]*?)<\/tbody>\s*<\/table>/)
 check(table)
 const tr=/<tr\b[^>]*>([^]*?)<\/tr>/g
 const rows=[...table[1].matchAll(tr)]
 check(!table[1].replace(tr,'').trim()&&rows.length>=2&&rows.length<=81&&
  clean(rows.shift()[1])==='Solicitation Number Title Anticipated Closing Date Buyer Name Buyer E-mail Address')
 const seen=new Set(),files=new Set(),records=[]
 for(const [,row] of rows){
  const td=/<td\b[^>]*>([^]*?)<\/td>/g
  const cells=[...row.matchAll(td)].map(m=>m[1])
  check(!row.replace(td,'').trim()&&cells.length===5&&!/<a\b/i.test(cells.slice(1,4).join('')))
  const [body,titleCell,dateCell]=cells
  const title=clean(titleCell),when=clean(dateCell)
  check(title&&title.length<=145&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\bclosed\b|&(?:#\w+|\w+);/i.test(title)&&
   /^\d{1,2}\/\d{1,2}\/20\d\d$/.test(when)&&day(when))
  const link=/<a\b([^>]*)>([^]*?)<\/a>/g
  const id=clean(body.replace(link,''))
  const links=[...body.matchAll(link)]
  check(links.length&&links.length<=21&&links.length===(body.match(/<a\b/gi)||[]).length&&!seen.has(id))
  seen.add(id)
  if(/^20\d\d-\d{3}$/.test(id)&&/^Warehouse Surplus Property Auction #\d+$/.test(title)&&
     links.length===1&&clean(links[0][2])===title)continue
  check(/^20\d\d-\d{3}-\d{4}$/.test(id)&&!/auction|surplus property/i.test(title))
  const paths=links.map(([,attrs,label],i)=>{
   const href=attrs.match(/\shref="([^"]+)"/)?.[1]
   const root=folder+id.slice(0,4)+'/'
   check(href?.startsWith(root)&&!files.has(href)&&(attrs.match(/\shref\s*=/gi)||[]).length===1)
   files.add(href)
   const name=href.slice(root.length)
   check(name.length<=240&&/^(?:[a-z0-9_.()-]|%20)+\.pdf$/i.test(name)&&!name.includes('..')&&!/cancel|withdraw|postpon|rescind|ignore|prompt|instructions/i.test(name)&&
    (name.replaceAll('%20',' ').match(/20\d\d-\d{3}-\d{4}/g)||[]).every(code=>code===id))
   if(i)check(clean(label)==='Addendum #'+i&&name.includes(id)&&
    name.replaceAll('%20',' ').match(/^Addendum[ -]+(\d+) /i)?.[1]===String(i))
   else check(/^(IFB|RFP|RFQ) /.test(clean(label))&&clean(label).slice(4)===title&&!/^Addendum/i.test(name))
   return href
  })
  const anticipated=day(when)
  records.push([id,title,null,b.url,b.name,null,JSON.stringify([anticipated,paths]),null,null,
   {anticipated,addenda:paths.length-1}])
 }
 check(records.length)
 for(const args of records)add(...args)
}
