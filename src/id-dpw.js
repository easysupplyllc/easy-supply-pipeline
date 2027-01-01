// DPW advertises state facilities work for multiple agencies. Only read
// its direct bid table. CM/GC, private subcontracting and results follow.
const url='https://dpw.idaho.gov/construction/'
const heading='<h3 class="wp-block-heading">Advertisement for Bid</h3>'
const table='<table id="tablepress-35" class="tablepress tablepress-id-35">'
const check=ok=>{if(!ok)throw Error('layout')}
export function idDpw(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='iddpw'&&b.state==='ID'&&b.url===url&&b.limited===true&&!b.fips&&
  b.name==='Idaho DPW · statewide facilities bids'&&Number.isFinite(Date.parse(at)))
 // Dates are bulletin days in Boise, never an inferred receipt time.
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Boise'})
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  page.includes('<title>Construction Contracting - Division of Public Works</title>')&&
  page.split('rel="canonical"').length===2&&page.includes('<link rel="canonical" href="'+url+'" />')&&
  page.split(heading).length===2&&page.split('id="tablepress-35"').length===2)
 const parts=page.split(heading+' '+table+' <thead> ')
 check(parts.length===2)
 const grid=parts[1].split('</table>')[0]
 check(parts[1].slice(grid.length).startsWith('</table> <h3 class="wp-block-heading">Construction Manager/General Contractor Services</h3>'))
 const section=grid.split(' </thead> <tbody class="row-striping row-hover"> ')
 check(section.length===2&&clean(section[0])==='Bid Date Project Number Project Name')
 const rows=section[1].split('</tr> ')
 check(rows.pop()==='</tbody> '&&rows.length>0&&rows.length<=120)
 const ids=new Set()
 for(const [i,row] of rows.entries()){
  const fields=/^<tr class="row-(\d+)"> <td class="column-1">(\d\d-\d\d-\d\d)<\/td><td class="column-2">(\d{5})<\/td><td class="column-3">(.+)<\/td> $/.exec(row)
  check(fields&&fields[1]===String(i+2)&&!/<(?:td|tr)\b/i.test(fields[4]))
  const [, ,date,id,detail]=fields,due=day(date.replaceAll('-','/'))
  check(due&&!ids.has(id)&&Date.parse(due)-Date.parse(today)<=366*86400000)
  ids.add(id)
  if(due<today)continue
  // Reject date-change notes and unrecognized attachments. A new ad
  // filename or date must reopen review even if its subject is unchanged.
  const ad=/^<a href="https:\/\/dpw\.idaho\.gov\/wp-content\/uploads\/20\d\d\/(?:0[1-9]|1[0-2])\/(\d{5})-Ad-Long(?:-\d+)?\.pdf">([^<>]+)<\/a>$/.exec(detail)
  check(ad&&ad[1]===id)
  const title=clean(ad[2])
  check(publishable(title)&&/^[A-Za-z0-9][A-Za-z0-9 .,:&()'#/-]{2,144}$/.test(title)&&
   !/cancel|withdraw|postpon|suspend|award|reject|closed|results?|addend|date change|\b(?:RFI|RFQ)\b|\d+[/-]\d+[/-]\d+|&[#\w]+;/i.test(title))
  summaries?.set(id,JSON.stringify([due,detail]))
  add(id,title,due,url,'Idaho Division of Public Works')
 }
}
