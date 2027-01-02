const check=ok=>{if(!ok)throw Error('layout')}
// This district maintains an archive in the closing-date table, including
// old rows still marked OPEN. Never visit or emit the linked files.
export function derry(page,day,clean,today,date,section){
 const header='<table class="table-striped"><tbody><tr><th>CLOSING DATE</th><th>DESCRIPTION</th><th>RFP, RFQ, IFP, ETC.</th><th>AWARDED TO</th></tr>'
 check(page.split('<table').length===2&&page.includes('<h1>Bids &amp; RFPs</h1>')&&
  page.includes('alt="Derry Cooperative School District"')&&page.includes('<meta name="campussuite:tenant" content="1559190" />'))
 const parts=section(page,header,'</tbody></table><p>The proposals submitted are available for review at the Office of the Superintendent, 18 South Main Street.</p>').split('<tr>')
 check(parts.shift()===''&&parts.length>0&&parts.length<=160)
 const out=[],seen=new Map(),files=new Set()
 for(const raw of parts){
  check(raw.startsWith('<td>')&&raw.endsWith('</td></tr>')&&raw.split('</tr>').length===2)
  const cells=raw.slice(4,-10).split('</td><td>')
  const stamp=/^(?:(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), )?([A-Z][a-z]+) (\d\d?)(?:st|nd|rd|th)?, (20\d\d)(?:,? by (1[012]|0?[1-9])(?::([0-5]\d))? ?([AP]M)(?: (EST|EDT))?)?(?: \((OPEN|CLOSED)\))?$/.exec(cells[0])
  check(stamp)
  const due=date(stamp[2]+' '+stamp[3]+', '+stamp[4],day)
  if(due<today)continue
  check(cells.length===4&&cells[3]==='&nbsp;'&&stamp[9]!=='CLOSED'&&
   (!stamp[1]||new Date(due).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long'})===stamp[1]))
  const file=/^<a href="(https:\/\/drive\.google\.com\/file\/d\/[\w-]{20,80}\/view(?:\?usp=sharing)?|\/about\/files\/documents\/[\w().%-]+\.pdf)" target="_blank">(RFP|RFQ|IFP|IFB|bid invitation)<\/a>$/.exec(cells[2])
  const label=clean(cells[1])
  check(file&&/^(?:[^<>]+|<p>[^<>]+<\/p>)$/.test(cells[1])&&label.length>=4&&
   !/cancel|rescind|closed|withdraw|suspend|extend|addend|amend|postpon|reject|draft|supersed|&#|[\u202a-\u202e\u2066-\u2069]/i.test(raw))
  // There is no issuer number. The local reference survives a deadline
  // or document replacement. Conflicting versions fail as a unit.
  let h=0
  for(const c of label.toLowerCase())h=(Math.imul(h,31)+c.charCodeAt(0))>>>0
  const id='DCSD-'+h.toString(36).toUpperCase()
  if(seen.has(id)){check(seen.get(id)===raw);continue}
  const path=file[1].split('?')[0]
  check(!files.has(path))
  seen.set(id,raw)
  files.add(path)
  const time=stamp[5]&&(+stamp[5]+':'+(stamp[6]||'00')+' '+stamp[7]+(stamp[8]?' '+stamp[8]:''))
  out.push({id,label,due,close:time?'Due '+time:undefined,revision:file[2]+(time?' '+time:''),summary:raw})
 }
 return out
}
