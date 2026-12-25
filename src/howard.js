// County website only. PlanetBids may list other work. The advertised
// opening is neither an authenticated cutoff nor proof of packet access.
export function howardCode(b){
 if(b.key==='county24027'&&b.format==='howard'&&b.fips==='24027'&&b.state==='MD'&&
    b.limited===true&&b.name==='Howard County, MD'&&
    b.url==='https://www.howardcountymd.gov/procurement-contract-administration/current-solicitations')return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
const start='<div class="paragraph--accordion__container" id="current-solicitations"> <h2 class="paragraph--accordion__title"> Current Solicitations </h2> <div class="paragraph--accordion__items"> '
const card='<div class="accordion accordion--collapsed accordion-item paragraph paragraph--type--accordion-item paragraph--view-mode--default"> '
const end=' </div> </div> </div> <div class="paragraph paragraph--rich-text '
const portal='<div class="accordion-item__button"> <a href="https://vendors.planetbids.com/portal/27996/portal-home" class="button"> Please refer to PlanetBids </a> </div> </div> </div>'
const months='January February March April May June July August September October November December'.split(' ')
export function howard(b,html,add,at){
 check(howardCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/New_York'})
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 const parts=page.split(start)
 check(parts.length===2&&page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&
  parts[0].includes('<title>Current Solicitations | Howard County</title>')&&
  parts[0].includes('<link rel="canonical" href="'+b.url+'" />')&&
  parts[1].includes('Howard County Office of Procurement and Contract Administration'))
 const cut=parts[1].indexOf(end)
 check(cut>0)
 const rows=parts[1].slice(0,cut).split(card)
 check(rows.shift()===''&&rows.length&&rows.length<=80&&rows.length===page.split('accordion-item__title').length-1&&
  rows.length===page.split('Opening Date:').length-1)
 const seen=new Set(),active=[]
 let latest=''
 for(const raw of rows){
  const row=raw.trim()
  check(row.endsWith(portal)&&!/(?:cancel|award|withdraw|postpon|reopen|reschedul|rescinded|extend|addend|amend|revis|closed|ignore |instructions|prompt|www\.|\d{3}[ .-]\d{3}[ .-]\d{4})/i.test(row))
  const title=row.match(/<span class="accordion-item__title">((?:IFB 20\d\d-\d{2,3}|(?:EOI|RFP) \d{2,3}-20\d\d)) ([A-Z0-9][A-Z0-9 ,-]{2,112})<\/span>/)
  check(title&&!seen.has(title[1]))
  const [,id,label]=title
  seen.add(id)
  // Drupal drops the comma between subject phrases in both IDs.
  // Preserve it in the display title and verify both anchors in full.
  if(label.includes(','))check(label.split(', ').every(part=>/^[A-Z0-9](?:[A-Z0-9 -]*[A-Z0-9])?$/.test(part)))
  const slug=(id+' '+label).toLowerCase().replaceAll(',','').replaceAll(' ','-')
  const panel=row.match(/aria-controls="([a-z0-9-]+)"/)?.[1]
  check(new RegExp('^'+slug+'-panel(?:--[1-9]\\d?)?$').test(panel))
  const header=`<h3 class="accordion-item__heading" id="${slug}"> `
   +`<button type="button" class="accordion-item__toggle accordion__trigger--toggle-accordion" aria-expanded="false" aria-controls="${panel}" > `
   +`<span class="accordion-item__title">${id} ${label}</span> `
   +`<span class="accordion-item__icon" aria-hidden="true"> `
   +`<span class="icon-bar icon-bar--horizontal"></span> `
   +`<span class="icon-bar icon-bar--vertical"></span> </span> </button> </h3> `
   +`<div class="accordion-item__panel text-formatted accordion__content" id="${panel}" hidden > `
   +`<div class="clearfix text-formatted field field--name-repeat-content field--type-text-long field--label-hidden field__item">`
  check(row.startsWith(header)&&row.split('Opening Time:').length===2)
  const detail=row.slice(header.length,-portal.length).trim()
  const m=detail.match(/^(?:<p><strong>A Pre-(?:Bid|Proposal) (?:Meeting|Conference) [^<>]{1,350}<\/strong><\/p>)?<p><em><strong>Opening Date: ([A-Za-z]+) (\d\d?), (20\d\d)<\/strong><\/em><br><em><strong>Opening Time: (0?[1-9]|1[012]):([0-5]\d) ([AP])\.M\.<\/strong><\/em><br><em><strong>(?:Contract Analyst|Deputy Administrator):&nbsp;<\/strong><\/em><a href="mailto:[a-z0-9.]+@howardcountymd\.gov"><em><strong>[^<>]+<\/strong><\/em><\/a><\/p><\/div>$/)
  check(m&&months.includes(m[1]))
  const date=m[3]+'-'+String(months.indexOf(m[1])+1).padStart(2,'0')+'-'+m[2].padStart(2,'0')
  check(Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date))
  if(latest<date)latest=date
  if(date>=today)active.push([id,label,null,'#'+slug,b.name,null,'Opening '+date+' · '+m[4]+':'+m[5]+' '+m[6]+'M'])
 }
 check(active.length||Date.parse(today)-Date.parse(latest)<=30*86400000)
 for(const row of active)add(...row)
}
