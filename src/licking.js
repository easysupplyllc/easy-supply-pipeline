// Only the county's unfiltered public index. The client paginates rows
// already in the HTML. Neither dates nor packet availability appear here.
export function lickingCode(b){
 if(b.key==='county39089'&&b.name==='Licking County, OH'&&b.state==='OH'&&
    b.format==='licking'&&b.fips==='39089'&&b.limited===true&&
    b.url==='https://lickingcounty.gov/bids_n_contracts/default.htm')return b.fips
}
function requireGrid(ok){if(!ok)throw Error('layout')}
export function licking(b,html,add){
 requireGrid(lickingCode(b))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 requireGrid(page.includes('<title>Licking County - Bids & RFPs</title>')&&
  page.includes('County Administration Building</font><br>20 S. 2nd Street<br>Newark, OH 43055<br>')&&
  page.endsWith('</html>')&&!/<base\b|rel=["']next/i.test(page)&&
  page.includes('<input id="filter" type="text" class >')&&
  page.includes('<select id="vendor-select" class="filter-status"><option></option>'+
   ['Awarded','Open','Closed'].map(x=>'<option value="'+x+'">'+x+'</option>').join('')+'</select>')&&
  (page.match(/id="(?:filter|vendor-select|vTable1)"/gi)||[]).length===3)
 const header='<table id="vTable1" data-filter="#filter" class="footable" data-page-size="10" data-limit-navigation="4"><thead>'+
  ['Type','Title','Status'].map(x=>'<th data-class="expand" data-sort-initial="true">'+x+'</th>').join('')+'</thead><tbody>'
 const footer='</tbody><tfoot><tr><td colspan="5"><div class="pagination pagination-centered" style="height:auto;">'+
  '<ul style="background-color: transparent;padding-bottom:10px;"></ul></div></td></tr></tfoot></table>'
 const start=page.indexOf(header),end=page.indexOf(footer)
 requireGrid(start>=0&&end>start&&(page.match(/<tbody\b/gi)||[]).length===1)
 const body=page.slice(start+header.length,end)
 const row=/<tr><td>(Bids|RFQs|RFPs)<\/td><td><a href="rfpDetailView\.htm\?pageID=([1-9]\d{0,8})">([^<>]+)<\/a><\/td><td>(Open|Closed|Awarded)<\/td><\/tr>/g
 const rows=[...body.matchAll(row)],ids=new Set(),open=[]
 requireGrid(rows.length&&rows.length<=100&&!body.replace(row,'')&&
  (page.match(/rfpDetailView/gi)||[]).length===rows.length)
 for(const [,,id,label,status] of rows){
  requireGrid(!ids.has(id))
  ids.add(id)
  if(status!=='Open')continue
  const title=label.replace(/&amp;/g,'&').replace(/&#39;/g,"'").trim()
  requireGrid(title&&title.length<=135&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\bclosed\b|&(?:#\w+|\w+);/i.test(title))
  open.push(['Licking listing '+id,title,null,'rfpDetailView.htm?pageID='+id,b.name])
 }
 // No explicit zero-results signal. Never retire prior rows on silence.
 requireGrid(open.length)
 for(const args of open)add(...args)
}
