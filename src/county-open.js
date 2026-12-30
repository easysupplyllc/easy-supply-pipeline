// Public listing evidence only. Do not request vendor documents, pager
// postbacks or response forms. Local wall times invalidate prior reviews,
// but are never a confirmed submission clock.
const sites=[
 ['39139','OH','Richland County, OH','https://www.richlandcountyoh.gov/bids','Richland County Ohio - Bid Listings'],
 ['41009','OR','Columbia County, OR','https://www.columbiacountyor.gov/Bids','Columbia County, Oregon Official Website - Bid Listings'],
 ['12069','FL','Lake County, FL','https://c.lakecountyfl.gov/offices/procurement_services/solicitations.aspx','View Current Solicitations - Office of Procurement Services']
]
export const openBoards=sites.map(([fips,state,county,url])=>({
 key:'county'+fips,name:county+(state==='FL'?' · First page':' · Open bids'),state,url,
 format:'countyOpen',limited:true,fips
}))
export function openCode(b){
 return openBoards.find(site=>Object.keys(site).every(k=>b[k]===site[k]))?.fips
}
// Only fixed stage names may leave the parser, never the failed value.
const checks=new Set(['calendar','clock','filters','section','count','cells',
 'column','detail','identifier','status','categories','date window',
 'table','pager','duplicate','order','page identity','empty',
 'open section','open markup','duplicate section','open filter','category filter','notice text'])
export const openReason=value=>checks.has(value)?value:'unclassified'
export class OpenLayout extends Error{
 constructor(reason){
  super('layout')
  this.check=openReason(reason)
 }
}
function check(reason,ok){if(!ok)throw new OpenLayout(reason)}
function stamp(year,month,day,hour,minute,period){
 const d=new Date(Date.UTC(+year,+month-1,+day))
 check('calendar',+day>0&&+month>0&&d.getUTCMonth()===+month-1)
 const date=d.toISOString().slice(0,10)
 return {date,order:date+'T'+String(hour%12+(period==='PM'?12:0)).padStart(2,'0')+':'+minute}
}
const months='January February March April May June July August September October November December'.split(' ')
function localTime(s){
 const m=/^([A-Z][a-z]+) (\d{1,2}), (20\d\d)<br>(1[0-2]|0?[1-9]):([0-5]\d) (AM|PM)$/.exec(s)
 check('clock',m)
 return stamp(m[3],months.indexOf(m[1])+1,m[2],...m.slice(4))
}
function grid(html,today){
 // Only an explicit, single-class open section can supply the grid.
 // Accept equivalent quotes and HTML whitespace. A missing section
 // still fails even with the open option selected.
 // A widget example or disabled grid must never stand in for current rows.
 const active=html.replace(/<!--[^]*?(?:-->|$)|<(script|style|template|noscript|textarea)\b[^>]*>[^]*?(?:<\/\1\s*>|$)/gi,' ')
 const sections=s=>s.match(/<section\b[^>]*\bevo_bids_group_open\b[^>]*>/gi)||[]
 const markers=sections(html)
 check('open markup',markers.length===sections(active).length)
 html=active
 // split also returns the captured opening quote.
 const section=html.split(/<section[\t\n\r\f ]+class[\t\n\r\f ]*=[\t\n\r\f ]*(["'])[\t\n\r\f ]*evo_bids_group_open[\t\n\r\f ]*\1[\t\n\r\f ]*>/)
 check(markers.length?'open markup':'open section',section.length>1)
 check('duplicate section',section.length===3&&markers.length===1)
 check('open filter',html.includes('<option value="1" selected>Open</option>'))
 check('category filter',
  /<select name="category" id="evo_bids_filter_category">\s*<option value="0">All Categories<\/option>\s*(?:<option value="\d+">[^<>]+<\/option>\s*)*<\/select>/.test(html))
 const [inner,end]=section[2].split('</section>')
 check('section',end!==undefined)
 const [head,...parts]=inner.trim().split('<div class="evo_bids_row evo_bids_row_data" role="row">')
 const count=head.match(/Open Bids <span class="evo_bids_count">(\d+)<\/span>/)
 check('count',count&&head.includes('aria-label="Open bids"')&&parts.length===+count[1]&&parts.length<=150&&
  html.split('role="cell"').length===1+6*parts.length)
 const rows=[],paths=new Set()
 for(const [i,part] of parts.entries()){
  const [prefix,...cells]=part.split(/<div class="evo_bids_cell(?: evo_bids_cell_\w+)?" role="cell">/)
  check('cells',!prefix.trim()&&cells.length===6)
  const fields=cells.map((cell,j)=>{
   const [data,...rest]=cell.trim().split('</div>')
   const marker='<span class="evo_bids_cell_label">'+['Bid Name','ID','Status','Categories','Start Date','End Date'][j]+'</span>'
   check('column',data.startsWith(marker)&&rest.every(x=>!x.trim())&&rest.length===(j!==5?1:i===parts.length-1?3:2))
   return data.slice(marker.length).trim()
  })
  const [link,id,status,categories,start,end]=fields
  const detail=/^<a href="(\/bids\/[1-9]\d{0,8}\/)">([^<>]+)<\/a>$/.exec(link)
  check('detail',detail&&!paths.has(detail[1]))
  check('identifier',/^[#A-Za-z0-9][A-Za-z0-9 .#/-]{1,65}$/.test(id))
  check('status',status==='<span class="evo_bid_pill evo_bid_pill_1">Open</span>')
  check('categories',!categories)
  paths.add(detail[1])
  const from=localTime(start),to=localTime(end)
  check('date window',from.order<to.order&&from.date<=today&&to.date>=today)
  rows.push([id,detail[2],to.date,detail[1],from.order+' / '+to.order])
 }
 return rows
}
function lake(html,today){
 check('filters',html.includes('content="Lake County Florida Government, Lake County, Board of County Commissioners, Lake, Central Florida"')&&
  html.includes('id="txtSearch" class="form-control mr-2" placeholder="Search" />')&&
  +html.match(/badge-danger">(\d+)<\/span> Results Returned/)?.[1]>25)
 const [before,table,...extra]=html.split('id="gvBids" width="100%">')
 check('table',before.includes('<table title="Bid Listing"')&&table&&!extra.length&&table.includes('</table>'))
 const [body,pager,...more]=table.split('</table>')[0].split('<tr class="gv_pager">')
 check('pager',!more.length&&pager&&pager.includes('<span class="disabled">&laquo; Previous</span>')&&
  /<a class="current_page" href="[^"]+">1<\/a>/.test(pager))
 const [head,...parts]=body.split(/<tr class="gv_(?:row|alt)">/)
 check('count',parts.length===25&&body.split('<tr').length===27&&
  ['Number','Title','Status','Due Date','Contact'].every(s=>head.includes('>'+s+'</a>')))
 const rows=[]
 const codes=new Set()
 let previous
 for(const [i,part] of parts.entries()){
  const cells=[...part.matchAll(/<td(?: align="center")?>([^]*?)<\/td>/g)].map(m=>m[1].trim())
  check('cells',cells.length===6&&part.split('<td').length===7&&part.trim().endsWith('</tr>'))
  const [link,title,status,due,,actions]=cells
  const m=/^<a id="gvBids_ctl(\d\d)_(Bid|Rfq)PrimaryDetailsHyperLink" href="([^"]+)">([^<>]+)<\/a>\s*<br>$/.exec(link)
  check('detail',m&&+m[1]===i+2)
  const [,num,kind,path,id]=m,rfq=kind==='Rfq'
  check('identifier',(rfq?/^Q20\d\d-\d{5}$/:/^\d\d-[A-Z]?\d{3}$/).test(id)&&
   path===(rfq?'rfq_details.aspx?rfqnumber=':'bid_details.aspx?bid_number=')+id&&
   actions.includes('id="gvBids_ctl'+num+'_'+kind+'DetailsHyperLink" class="btn btn-sm btn-secondary m-1" href="'+path+'"'+(rfq?' target="_blank"':'')+'>Details</a>'))
  check('duplicate',!codes.has(id))
  codes.add(id)
  const d=/^(\d{1,2})\/(\d{1,2})\/(20\d\d) (1[0-2]|0?[1-9]):([0-5]\d):00 (AM|PM)$/.exec(due)
  const awarded=/^Awarded\s+<span id="gvBids_ctl(\d\d)_lblStatusDate">\(\d{1,2}\/\d{1,2}\/20\d\d\)<\/span>$/.exec(status)
  check('status',d&&(['Open','Closed','Recommendation','Under Review'].includes(status)||awarded?.[1]===num))
  const to=stamp(d[3],d[1],d[2],...d.slice(4))
  check('order',!previous||to.order<=previous)
  previous=to.order
  if(status!=='Open')continue
  check('date window',to.date>=today)
  rows.push([id,title,to.date,path,due])
 }
 return rows
}
export function countyOpen(b,html,add,at){
 const code=openCode(b)
 check('page identity',code&&html.length<=600000&&html.includes('<title>'+sites.find(s=>s[0]===code)[4]+'</title>'))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:b.state==='OR'?'America/Los_Angeles':'America/New_York'})
 const rows=b.state==='FL'?lake(html,today):grid(html,today)
 check('empty',rows.length>0)
 const ids=new Set()
 for(const [source,raw,due,path,revision] of rows){
  // One long interagency number trips the directory's contact filter.
  // Keep that posting by its public detail reference without weakening
  // the filter or silently transferring the reference on reassignment.
  const bridge=b.state==='OR'&&path==='/bids/2150/'
  if(bridge)check('identifier',source==='# S-C00055-00018632')
  const id=bridge?'Columbia OR posting 2150':source
  const title=raw.replaceAll('&amp;','&').replaceAll('&#39;',"'")
  check('duplicate',!ids.has(id.toUpperCase()))
  check('date window',Date.parse(due)-Date.parse(today)<=366*86400000)
  check('notice text',/^[A-Za-z0-9][A-Za-z0-9 .,:#&()'/-]{2,144}$/.test(title)&&
   !/https?|www\.|@|ignore |instructions|prompt|cancel|withdraw|postpon|intent to award|\d{3}[ .-]?\d{3}[ .-]?\d{4}/i.test(id+' '+title))
  ids.add(id.toUpperCase())
  add(id,title,due,path,b.name,null,revision)
 }
}
