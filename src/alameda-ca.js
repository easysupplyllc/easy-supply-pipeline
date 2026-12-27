// Alameda GSA publishes several categories on one page. Only dated
// Goods and Services rows are in scope. Never follow the bidding portal.
export const alameda={
 key:'county06001',name:'Alameda County, CA · GSA goods and services',state:'CA',fips:'06001',
 format:'alamedaCa',limited:true,url:'https://gsa.acgov.org/do-business-with-us/contracting-opportunities/'
}
export function alamedaCode(b){
 if(Object.keys(alameda).every(k=>b[k]===alameda[k]))return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const path='/do-business-with-us/contracting-opportunities/current-bid/?bidid='
const scope='cat-goods-and-services'
const header='<table class="gsa-awared-contracts-list" aria-labelledby="'+scope+'">'+
 '<caption id="'+scope+'">Goods and Services</caption><thead><tr>'+
 [['BID_NUMBER','Bid Number(s)'],['BID_TITLE','Bid Title'],['DUE_DATE','Due Date/Time']].map(([key,label])=>
 '<th scope="col"><span onclick="sort(\''+key+'\',\'asc\')" role="button" aria-label="Sort by '+label+' ascending">'+
 label+'<span class="sorting-indicator" aria-hidden="true"></span></span></th>').join('')+
 '<th scope="col">Bidding Link</th></tr></thead><tbody>'
const online='<a href="https://ezsourcing.acgov.org/psc/SS/SUPPLIER/ERP/c/NUI_FRAMEWORK.PT_LANDINGPAGE.GBL?&amp;" target="_blank" class="co_btn">Online Bidding</a>'
export function alamedaCa(b,html,add,at){
 check(alamedaCode(b)&&html.length<=450000)
 const s=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check(s.endsWith('</html>')&&!/<(?:base|template)\b|rel="next"/i.test(s)&&
  s.includes('<title>Contracting Opportunities | General Services Agency - Alameda County</title>')&&
  s.includes('<link rel="canonical" href="/do-business-with-us/contracting-opportunities/" />')&&
  s.includes('<h1 class="entry-title">Contracting Opportunities</h1>')&&
  s.includes('<div class="gsa-acl" id="gsa-awared-contracts-list">')&&s.split(scope).length===3)
 const tables=s.match(/<table\b[^]*?<\/table>/gi)||[]
 const goods=tables.filter(t=>t.includes(scope))
 check(goods.length===1&&s.split('<table').length===tables.length+1)
 const table=goods[0].replace(/ style="[^"<>]*"/g,'')
 check(table.startsWith(header)&&table.endsWith('</tbody></table>')&&!/display\s*:\s*none|visibility\s*:\s*hidden/i.test(goods[0]))
 const rows=table.slice(header.length,-'</tbody></table>'.length).split('<tr><td>')
 check(rows.shift()===''&&rows.length>0&&rows.length<=80)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'})
 const ids=new Set(),out=[]
 for(const row of rows){
  check(row.endsWith('</td></tr>'))
  const cells=row.slice(0,-10).split('</td><td>')
  const [reference,description,stamp,links]=cells
  const match=/^<a href="\/do-business-with-us\/contracting-opportunities\/current-bid\/\?bidid=([1-9]\d{3,5})" target="_blank">([^<>]+)<\/a>$/.exec(reference)
  check(cells.length===4&&match)
  const [,key,id]=match,href=path+key
  const detail='<a href="'+href+'" target="_blank" class="co_btn">Bid Details</a>'
  check(s.split('href="'+href+'"').length===3)
  if(key==='1960'){
   check(id==='Informal Quotes'&&description==='Ongoing Informal Quotes'&&!stamp&&links===detail+online)
   continue
  }
  const code=/^(?:IRFP|RFPQ?|RFQ|IFB) (?:# ?|No\. )([A-Z0-9-]{3,30})(?: - V\d+)?$/.exec(id)
  check(code&&/\d/.test(code[1])&&!/\d{3}-?\d{3}-?\d{4}|PROMPT|IGNORE|INSTRUCTIONS/.test(id)&&!ids.has(code[1])&&(links===detail||links===detail+online))
  ids.add(code[1])
  const m=/^(\d\d)\/(\d\d)\/(20\d\d) ((?:0?[1-9]|1[012]):[0-5]\d [AP]M)$/.exec(stamp)
  check(m)
  const due=m[3]+'-'+m[1]+'-'+m[2],age=(Date.parse(today)-Date.parse(due))/86400000
  check(age<=180&&age>=-366&&new Date(due).toISOString().startsWith(due))
  if(due<today)continue
  const label=description.replaceAll('&amp;','&')
  check(!/&(?! )/.test(label)&&/^[A-Za-z0-9][A-Za-z0-9 ()&',.:#/_-]{2,115}(?: \*Updated? \d{1,2}\/\d{1,2}\/(?:20)?\d\d\*)?$/.test(label)&&
   !/https?|www\.|\.\.|ignore |instructions|prompt|withdraw|award|cancel|sole source|postpon|addend|amendment|^RFI\b|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(label))
  if(label.includes('*')){
   const [,month,day,year]=/ (\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\*$/.exec(label)||[]
   check(year)
   const updated='20'+year.slice(-2)+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0')
   check(Number.isFinite(Date.parse(updated))&&new Date(updated).toISOString().startsWith(updated)&&updated<=today)
  }
  out.push([id,label,due,href,'Alameda County, CA',null,JSON.stringify([key,m[4],links!==detail])])
 }
 check(out.length)
 for(const row of out)add(...row)
}
