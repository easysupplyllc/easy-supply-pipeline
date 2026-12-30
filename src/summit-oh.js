// Executive Office advertisements only. The separate VSS document portal
// requires registration. No packet access or verified clock is implied.
export function summitOhioCode(b){
 if(b.key==='county39153'&&b.fips==='39153'&&b.state==='OH'&&b.limited===true&&
    b.name==='Summit County, OH'&&b.format==='summitOhio'&&
    b.url==='https://co.summitoh.net/departments/Purchasing.html')return b.fips
}
const months='January February March April May June July August September October November December'.split(' ')
const weekdays='Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')
const opening='<div class="tab-pane fade" id="nav-custom2" role="tabpanel" aria-labelledby="nav-custom2-tab">'+
 '<div class="container-fluid"><div class="container content-container tabContent"><div class="row deptCopy">'+
 '<div class="col-md-10 offset-md-1"><ul class="theResources">'
// The county guide is a boundary, never an advertisement. Normalize
// only presentation around the literal path, edition and published size.
const guideText=text=>text.replace(/&(?:nbsp|#160|#x[aA]0);/g,' ').replace(/ +/g,' ').trim()
function inspectGuide(item){
 if(!/^<li\b/.test(item))return 'guide unknown'
 if(/^<li ?><a href ?= ?(["'])\/files-generic\/[1-9]\d{3,7}\/file\/bidnotice\d{6}\.pdf\1 ?>/.test(item))return 'guide missing'
 const anchor=item.match(/^<li ?><a href ?= ?(["'])([^"'<>]+)\1 ?>([^<>]*)<\/a>([^<>]*)<\/li>$/)
 if(!anchor)return 'guide markup'
 const [,,href,label,info]=anchor
 const path=href.match(/^\/files-generic\/([1-9]\d{3,7})\/file\/bid-submittal-guide-(20\d\d)\.pdf$/)
 if(!path)return 'guide path'
 const caption=guideText(label).match(/^Bid Submittal Guide (20\d\d)$/)
 if(!caption)return 'guide caption'
 if(caption[1]!==path[2])return 'guide mismatch'
 const size=guideText(info).match(/^\(PDF, (\d{1,5}(?:\.\d+)?k)\)$/)
 if(!size)return 'guide metadata'
 if(path[1]!=='20387'||path[2]!=='2023')return 'guide edition'
 if(size[1]!=='481.6k')return 'guide size'
}
const footer='</ul></div></div></div></div></div><div class="tab-pane fade" id="nav-faqs"'
const row=/<li><a href="(\/files-generic\/([1-9]\d{3,7})\/file\/bidnotice\d{6}\.pdf)">([^<>]+)<\/a> \(PDF, \d{1,5}(?:\.\d+)?k\) <span class="theDescription">Closing Date: ([A-Za-z]+), ([A-Za-z]+) (\d{1,2}), (20\d\d), at ((?:1[0-2]|[1-9]):[0-5]\d) ?([ap])\.m\.<\/span><\/li>/g
// Keep failed fields and page contents out of stored diagnostics.
const checks=new Set(['scope','page identity','navigation','panel','panel opening',
 'guide missing','guide size','guide edition','guide position','guide unknown',
 'guide markup','guide path','guide caption','guide mismatch','guide metadata','empty panel','row structure',
 'outside panel','duplicate','calendar','notice text','expired archive'])
export const summitOhioReason=value=>checks.has(value)?value:'unclassified'
export class SummitOhioLayout extends Error{
 constructor(reason){
  super('layout')
  this.check=summitOhioReason(reason)
 }
}
function check(reason,ok){if(!ok)throw new SummitOhioLayout(reason)}
export function summitOhio(b,html,add,at){
 check('scope',summitOhioCode(b)&&Number.isFinite(Date.parse(at)))
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date(at))
 const page=html.replace(/<!--[^]*?-->|<(script|style|template)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/\s+/g,' ').replace(/> </g,'><').trim()
 check('page identity',page.endsWith('</html>')&&page.includes('<title>Purchasing : Summit County, Ohio - Executive Office</title>')&&
  page.includes('Akron, OH 44308')&&page.includes('<h1 class="dept-header-title">Purchasing</h1>')&&
  page.includes('href="#nav-custom2" role="tab" aria-controls="nav-custom2" aria-selected="false"><span>Bidding Opportunities</span>'))
 check('navigation',!/<base\b|rel=["']next|\bpagination\b|next page|load more/i.test(page)&&
  (page.match(/\bid\s*=\s*["']nav-custom2["']/gi)||[]).length===1&&
  (page.match(/\bid\s*=\s*["']nav-faqs["']/gi)||[]).length<=1)
 const start=page.indexOf(opening)
 check('panel opening',start>=0)
 const first=start+opening.length,end=page.indexOf(footer,first)
 check('panel',end>first)
 const panel=page.slice(first,end)
 const boundary=panel.indexOf('</li>')
 check('guide markup',boundary>=0)
 const body=panel.slice(boundary+5)
 const reason=inspectGuide(panel.slice(0,boundary+5))
 if(reason){
  // A displaced guide cannot establish the start of the register.
  for(const item of body.split('</li>')){
   if(item&&!inspectGuide(item+'</li>'))throw new SummitOhioLayout('guide position')
  }
  throw new SummitOhioLayout(reason)
 }
 const rows=[...body.matchAll(row)]
 check('empty panel',body.length)
 check('row structure',rows.length&&rows.length<=100&&!body.replace(row,''))
 check('outside panel',(page.match(/\/bidnotice/gi)||[]).length===rows.length&&(page.match(/Closing Date:/gi)||[]).length===rows.length)
 const seen=new Set(),active=[]
 let latest=''
 for(const [,path,id,label,weekday,month,day,year,time,suffix] of rows){
  const due=year+'-'+String(months.indexOf(month)+1).padStart(2,'0')+'-'+day.padStart(2,'0')
  const date=new Date(due)
  check('duplicate',!seen.has(id))
  check('calendar',Number.isFinite(+date)&&date.toISOString().startsWith(due)&&weekdays[date.getUTCDay()]===weekday)
  seen.add(id)
  if(due>latest)latest=due
  if(due<today)continue
  const title=label.replaceAll('&amp;','&').replaceAll('&#39;',"'").trim()
  check('notice text',title&&title.length<=135&&!/@|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|cancel|withdraw|postpon|rescinded|\b(?:closed|award|RFI|addendum)\b|&(?:#\w+|\w+);/i.test(title))
  active.push(['Summit OH notice '+id,title,due,path,b.name,null,'Listed close '+due+' '+time+' '+suffix.toUpperCase()+'M'])
 }
 check('expired archive',active.length||Date.parse(today)-Date.parse(latest)<=60*86400000)
 for(const args of active)add(...args)
}
