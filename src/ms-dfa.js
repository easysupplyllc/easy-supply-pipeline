// Mississippi DFA's cross-agency register. Only BIDS are active.
// The separate bid tabs are historical even when they carry future dates.
const url='https://www.dfa.ms.gov/construction-solicitations-bid-tabs'
const root='/sites/default/files/Bureau%20of%20Building%20Grounds%20RPM%20Home/BID%20and%20RFP%20Notice/Construction%20Solicitations%20and%20Bid%20Tabs/'
const heading='<h1>CONSTRUCTION SOLICITATIONS AND BID TABS</h1></div><div id="content"><h6>BIDS</h6>'
const start='<div id="ddl"><dl class="ckeditor-accordion">'
const finish='</dl><div id="note">'
const tabs='<h6><em><strong>BID TABS</strong></em></h6>'
const check=ok=>{if(!ok)throw Error('layout')}
function after(page,marker){
 const parts=page.split(marker)
 check(parts.length===2)
 return parts
}
function file(cell,gs,section){
 const m=/^<a href="([^"<>]+)">([^<>]+)<\/a>$/.exec(cell)
 const base=root+section+'/'+gs+'%20'
 check(m&&m[1].startsWith(base)&&/^(?:[A-Za-z0-9()_-]|%20){1,150}\.pdf$/.test(m[1].slice(base.length))&&
  !/cancel|withdraw|rescind|award|postpon/i.test(m[1]))
 return m[2]
}
export function msDfa(b,html,add,at,day,clean,publishable,summaries){
 check(b.key==='msdfa'&&b.state==='MS'&&b.url===url&&b.limited===true&&!b.fips&&
  b.name==='Mississippi DFA · statewide construction bids'&&Number.isFinite(Date.parse(at)))
 const page=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'')
  .replace(/>\s+</g,'><').replace(/\s+/g,' ').trim()
 const [head,section]=after(page,heading)
 check(page.endsWith('</html>')&&!/<(?:base|template)\b/i.test(page)&&page.split('rel="canonical"').length===2&&
  head.includes('<link rel="canonical" href="'+url+'" />')&&
  head.includes('<title>Construction Solicitations Bid Tabs | Mississippi Department of Finance and Administration</title>'))
 const [intro,list]=after(section,start)
 const [body,rest]=after(list,finish)
 const [note]=after(rest,tabs)
 check(note.includes('Until awarded, the bids listed under Bid Tabs are under advisement.')&&
  !/cancel|withdraw|rescind|postpon|closed|suspend|<dt>|<dl\b/i.test(intro))
 const rows=body.replace(/<li data-list-item-id="[0-9a-f]{33}">/g,'<li>').split('<dt><strong>GS ')
 check(rows.shift()===''&&rows.length>0&&rows.length<=100)
 const today=new Date(at).toLocaleDateString('sv-SE',{timeZone:'America/Chicago'})
 const ids=new Set(),projects=new Set()
 for(const row of rows){
  const m=/^(\d{3}-\d{3})<\/strong><\/dt><dd><ul><li>(.*)<\/li><\/ul><\/dd>$/.exec(row)
  check(m&&!projects.has(m[1])&&!/cancel|withdraw|postpon|rescind|suspend|closed|awarded|\bRFI\b|�/i.test(row))
  const gs=m[1],cells=m[2].split('</li><li>')
  projects.add(gs)
  function get(name){
   const prefix='<span>'+name+':</span>'
   const cell=cells.shift()
   check(cell?.startsWith(prefix)&&cell.length>prefix.length)
   return cell.slice(prefix.length).trim()
  }
  const ad=get('GS No')
  check(file(ad,gs,'Bids')===gs)
  const changes=[]
  while(cells[0]?.startsWith('<span>Addendum:')){
   const change=get('Addendum')
   const n=/^No\. ([1-9]\d?)$/.exec(file(change,gs,'Addendum'))
   check(n&&Number(n[1])>(changes.at(-1)?.[0]||0))
   const path=root+'Addendum/'+gs+'%20Addendum%20'+n[1]
   check(['','%20Extension'].some(suffix=>change.startsWith('<a href="'+path+suffix+'.pdf">')))
   changes.push([Number(n[1]),change])
  }
  function field(name){
   const value=get(name),text=clean(value)
   check(!/[<>]/.test(value)&&publishable(text)&&/^[A-Za-z0-9][a-zA-Z0-9 .,:&'()/#-]{1,127}$/.test(text))
   return text
  }
  const label=field('Project Title'),buyer=field('Using Agency')
  check(!/[<>]/.test(get('Professional')))
  const date=get('Date'),id=get('RFx#')
  const stamp=/^(\d\d\/\d\d\/20\d\d)(?: extended from (\d\d\/\d\d\/20\d\d))?$/.exec(date)
  const due=stamp&&day(stamp[1])
  check(!cells.length&&/^31\d{8}$/.test(id)&&!ids.has(id)&&due&&Date.parse(due)-Date.parse(today)<=366*86400000)
  ids.add(id)
  const original=stamp[2]&&day(stamp[2])
  check(!stamp[2]||original&&original<due&&changes.length)
  check(!changes.some(([,s])=>s.includes('Extension.pdf'))||original)
  if(due<today)continue
  // Keep the register link with all addenda. The original PDF can be superseded.
  summaries?.set(id,JSON.stringify([gs,ad,changes,label,buyer,date]))
  add(id,label,due,url,buyer,null,'GS '+gs+(changes.length?' amended':''))
 }
}
