// Active purchasing notices only. One notice can advertise several bids.
// Neither the notice end date nor the public opening establishes a deadline.
export const oceanUrl='https://www.co.ocean.nj.us/frmPublicNotices.aspx'
export function oceanCode(b){
 if(b.key==='county34029'&&b.format==='ocean'&&b.url===oceanUrl&&b.state==='NJ'&&
    b.fips==='34029'&&b.name==='Ocean County, NJ'&&b.limited===true)return b.fips
}
function check(ok){if(!ok)throw Error('layout')}
export function openingDay(value){
 const m=/^([A-Z]+) ([1-9]|[12]\d|3[01]), (20\d\d)$/.exec(value)
 check(m)
 const month='JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER'.split(' ').indexOf(m[1])
 const date=new Date(Date.UTC(+m[3],month,+m[2]))
 check(month===date.getUTCMonth())
 return date.toISOString().slice(0,10)
}
export function oceanNotices(html){
 check(/<title>\s*Public Notices \| Ocean County Government\s*<\/title>/.test(html)&&
  html.includes('action="./frmPublicNotices.aspx"')&&html.includes("id='accordion1'"))
 const filters=html.match(/<input id="BodyPlaceHolder_radType(?:Active|Archive)"[^>]*>/g)||[]
 check(filters.length===2&&filters[0].includes('id="BodyPlaceHolder_radTypeActive"')&&filters[0].includes('value="radTypeActive" checked="checked"')&&
  filters[1].includes('id="BodyPlaceHolder_radTypeArchive"')&&filters[1].includes('value="radTypeArchive"')&&!filters[1].includes('checked'))
 const panels=html.split("<div class='panel panel-default'>").slice(1).filter(s=>s.includes('>Purchasing</a>'))
 check(panels.length===1)
 const body=panels[0].match(/>Purchasing<\/a><\/div><div class='panel-collapse collapse' [^>]+><div class='panel-body'>([^]*?)<\/div><\/div><\/div>/)?.[1]
 check(body&&body.length<50000)
 const link=/<span class='glyphicon glyphicon-file'><\/span>&nbsp;<a target=_blank href=frmPubNoticeDetail\.aspx\?ID=([A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12})>([^<>]{1,180})<\/a><br\/>/g
 const ids=new Set(),rows=[]
 check(!body.replace(link,'').trim())
 for(const [,id,title] of body.matchAll(link)){
  check(!ids.has(id))
  ids.add(id)
  if(['NOTICE REGARDING ONLINE PUBLIC NOTICES','NOTICE OF INTENT TO AWARD CONTRACT'].includes(title))continue
  const prefix='NOTICE TO BIDDERS - OPENING '
  check(title.startsWith(prefix))
  rows.push({id,title,opening:openingDay(title.slice(prefix.length)),href:new URL('frmPubNoticeDetail.aspx?ID='+id,oceanUrl).href})
 }
 check(rows.length&&rows.length<=100)
 return rows
}
export function ocean(b,html,add){
 check(oceanCode(b))
 for(const {id,opening,href} of oceanNotices(html))
  add('OC-'+id,'Bid notice · Opening '+opening+' · Check individual listings',null,href,b.name,null,'Opening '+opening)
}
