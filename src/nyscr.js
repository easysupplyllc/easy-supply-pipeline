import {reporter,reporterTime} from '../public/ny-reporter.js'
export {reporter}
const query=reporter.split('?')[1]
function check(ok){if(!ok)throw Error('layout')}
function single(s,re){
 const hits=[...s.matchAll(re)]
 check(hits.length===1)
 return hits[0][1]
}
function plain(s){
 const value=s.replace(/&#x([0-9a-f]{1,5});/gi,(_,n)=>String.fromCodePoint(parseInt(n,16)))
  .replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim()
 check(value&&!/[<>@\x00-\x1f\u202a-\u202e\u2066-\u2069]|https?:|www\.|ignore |instructions|prompt|\d{3}[ .-]\d{3}[ .-]\d{4}|&#/i.test(value))
 return value
}
function field(row,name){
 return plain(single(row,new RegExp('>\\s*'+name+':\\s*</div>\\s*<div class="[^"]+">([^<]+)</div>','g')))
}
function date(s){
 const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/)
 check(m)
 const iso=m[3]+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0')
 const t=Date.parse(iso)
 check(Number.isFinite(t)&&new Date(t).toISOString().startsWith(iso))
 return iso
}
export function reporterRows(b,html,add){
 check(b.key==='nyscr'&&b.url===reporter&&b.state==='NY'&&html.includes('<title>NYS Contracting Opportunities</title>'))
 check(html.includes('href="/Ads/GenerateSearchPdf?'+query.replaceAll('&','&amp;')+'"'))
 const total=Number(single(html,/<span>All Open Opportunities:<\/span>\s*(\d{1,6})\s*</g))
 const rows=html.split(/<div class="opp-list-item [^"]*" data-ad-id="/g).slice(1)
 check(total>0&&rows.length===Math.min(total,50)&&rows.length===(html.match(/data-ad-id=/g)||[]).length)
 const ids=new Set()
 for(const [i,row] of rows.entries()){
  const id=row.match(/^(\d{7})">/)?.[1]
  check(id&&!ids.has(id)&&field(row,'CR#')===id&&field(row,'Ad type')==='General')
  check(+single(row,/<h6 class="[^"]+">(\d+)<\/h6>/g)===i+1)
  check(row.includes('href="/Account/Login"')&&row.includes('Log in or sign up to view this opportunity'))
  const label=plain(single(row,/title="Full Title: ([^"]+)"/g))
  check(label===plain(single(row,/title="Full Title: [^"]+">([^<]+)<\/div>/g)))
  const buyer=field(row,'Agency'),posted=date(field(row,'Issue date')),due=date(field(row,'Due date'))
  check(label.length<=500&&buyer.length<=145&&posted<=due)
  ids.add(id)
  // Never import a login link, HTML notes, contacts, or ad-supplied URLs.
  const notes=[...row.matchAll(/>\s*Note:\s*<\/div>\s*<div class="px-2 py-2 flex-fill">\s*<div class="small alert alert-warning py-1 px-2 mb-0">([^<>]+)<\/div>\s*<\/div>/g)]
  const note=label.length<=145&&notes.length===1&&row.match(/>\s*Note:\s*<\/div>/g)?.length===1&&
   reporterTime(notes[0][1],due)?notes[0][1]:''
  add(id,label,due,reporter,buyer,posted,label.length>145?label.slice(145):note,note,'NY')
 }
}

// Reviewed town notice and original snapshot crosswalk. A shared town
// link, a reused CR number or a numeric agency code alone is insufficient.
const townNotices=new Map([
 ['2141650',['C80-2026','Replacement Uniforms for Town Employees']],
 ['2141652',['C81-2026','T-Shirts & sweatshirts']]
])
export function reporterRecord(i,records){
 const entry=townNotices.get(i.id)
 if(!entry||i.href!==reporter||i.state!=='NY'||i.buyer!=='Hempstead, Town of'||
    i.label!==entry[1]||i.posted!=='2026-12-11')return
 const hits=records.filter(p=>p.agency==='Hempstead NY'&&p.code===entry[0]&&
  p.links?.some(l=>l.url==='https://hempsteadny.gov/bids.aspx?bidID=506'))
 if(hits.length===1)return hits[0]
}
