// Public CTDOT advertised projects only. Read one table without
// invoking the question form. One proposal can cover multiple projects.
const check=ok=>{if(!ok)throw Error('layout')}
export function advertisedCT(page,day,clean,today,date,section){
 const name='MainContent_Proposals_GridView'
 const prefix='<table cellspacing="0" cellpadding="4" id="'+name+'" width="100%">'
 check(page.includes('alt="Department of Transportation Logo"')&&
  page.includes('<a title="View all current proposals" class="level1 selected" href="Proposals.aspx">Projects Advertised</a>')&&
  page.includes('<h1> Pre-Bid Questions and Answers </h1>')&&
  page.includes('<h2> Projects Advertised </h2><br /><div>'+prefix)&&
  !page.includes('Page$')&&page.split('id="'+name+'"').length===2)
 const grid=section(page,prefix,'</table></div></div><div class="clear">')
 const rows=grid.split(/<tr bgcolor="(?:#[0-9a-f]{6}|White)">/i)
 check(rows.shift()===''&&clean(rows.shift())==='Proposal ID Proposal No. Project Description State Project Numbers Bid Opening Last Updated View or Ask ?'&&
  rows.length>0&&rows.length<=100&&grid.split('<td').length===rows.length*7+1&&grid.split('</tr>').length===rows.length+2)
 const proposals=new Map(),lots=new Set(),refs=new Set()
 for(const [n,row] of rows.entries()){
  const cells=[...row.matchAll(/<td\b[^>]*><font color="#[\dA-F]{6}">([^]*?)<\/font><\/td>/gi)]
  check(cells.length===7&&cells.map(m=>m[0]).join('')+'</tr>'===row&&
   cells.slice(0,6).every(m=>!/[<>]/.test(m[1]))&&cells[6][1].includes('alt="View or ask questions"')&&
   cells[6][1].includes("&#39;Select$"+n+"&#39;"))
  const [ref,id,text,codes,when,updated]=cells.map(m=>clean(m[1]))
  const list=codes.split(','),opening=day(when),changed=day(updated)
  check(/^[1-9]\d{1,8}$/.test(ref)&&id===list[0]&&list.length<=8&&list.every(x=>/^\d{4}-\d{4}$/.test(x))&&
   new Set(list).size===list.length&&[when,updated].every(v=>/^\d\d\/\d\d\/20\d\d$/.test(v))&&
   opening&&changed&&changed<=today&&changed<=opening&&text&&!/cancel|withdraw|postpon|closed|award|retract|\bRFI\b|@|https?:|www\.|ignore |instructions|prompt|&#/i.test(text))
  // Long multi-project descriptions are split by project number.
  // Preserve every number, and fingerprint the unabridged issuer text.
  let label=text
  if(text.length>135){
   const lines=text.split(/ (?=\d{4}-\d{4} )/)
   check(lines.length===list.length&&list.length>1&&lines.every((l,i)=>l.startsWith(list[i]+' Rehabilitation of ')&&/\b(?:Bridge|Culvert)\b/i.test(l)))
   const types=['Bridge','Culvert'].filter(kind=>new RegExp('\\b'+kind+'\\b','i').test(text))
   label=types.join(' and ')+' rehabilitation · '+list.join(', ')
  }
  const summary=JSON.stringify([ref,text,list,opening,changed])
  if(proposals.has(id)){check(proposals.get(id).summary===summary);continue}
  check(!refs.has(ref)&&list.every(x=>!lots.has(x)))
  refs.add(ref)
  for(const code of list)lots.add(code)
  proposals.set(id,{id,label,opening,revision:changed,summary})
 }
 return [...proposals.values()].filter(r=>r.opening>=today)
}
