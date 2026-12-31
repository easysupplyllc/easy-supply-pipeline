// Two Idaho agencies independently advertise specific solicitations. Neither
// board is IPRO. Ignore contacts and never navigate the documentation links.
const check=ok=>{if(!ok)throw Error('layout')}
const stop=/cancel|withdraw|rescind|postpon|closed|award|reject|supersed|retract|no longer|sole source|\bdraft\b|�/i
const clock='(1[012]|[1-9]):([0-5]\\d) ([AP]M) MT'
const direct=new RegExp('^(Proposals|Quotes) due ([A-Z][a-z]+ \\d\\d?, 20\\d\\d) @ '+clock+' to CONTACT$')
const submit=/^(Appendix [A-Z] has been added for Q&A\. )?Submit all required materials to CONTACT by ([A-Z][a-z]+ \d\d?, 20\d\d) at (1[012]|[1-9]):([0-5]\d) ([ap])\.m\. MT$/
const root='https://www.sde.idaho.gov/wp-content/uploads/'

// Use only the numbered solicitation and its receipt clause. Contract
// ordering, ongoing job applications and information requests share the grid.
export function education(page,day,clean,today,date,section){
 const start='<h2 class="wp-block-heading">Current Opportunities</h2>'
 const header='<thead><tr><th>Description</th><th>Documentation</th><th>Additional Information</th></tr></thead><tbody>'
 const table=section(page,start,'</tbody></table></figure>')
  .replace(/ class="has-text-align-left" data-align="left"/g,'')
 check(page.split('<table').length===2&&/^<figure [^>]+><table [^>]+>/.test(table))
 const rows=table.replace(/^<figure [^>]+><table [^>]+>/,'').split('<tr><td>')
 check(rows.shift()===header&&rows.length>0&&rows.length<=100)
 const out=[]
 for(const row of rows){
  check(row.endsWith('</td></tr>')&&row.length<=16000)
  const cells=row.slice(0,-10).split('</td><td>')
  check(cells.length===3&&!cells.some(s=>/<\/?(?:th|td|tr)\b/i.test(s)))
  const [title,documents,details]=cells
  const label=clean(title),files=clean(documents)
  if(!/Request for (?:Proposal|Quote)\b|\bRF[QP]\b/i.test(files)&&
     (/^Request for Information\b/.test(label)||/^Request for Information\b/.test(files)||
      /^Apply for Contract \d\d-\d{4}$/.test(files)&&clean(details).endsWith('Position open until filled.')||
      files.startsWith('SDE PADD ')&&label.endsWith('Place an Order')))continue
  check(!stop.test(clean(row))&&/^<strong>[^<>]+<\/strong>$/.test(title.replace(/<abbr title="[^"]+">([^<>]+)<\/abbr>/g,'$1')))
  const links=documents.split(/(?:<br>)+/).map(link=>{
   const m=/^<a href="([^"]+)"(?: target="_blank" rel="noreferrer noopener")?>([^<>]+)<\/a>$/.exec(link)
   check(m&&m[1].startsWith(root)&&/^20\d\d\/(?:0[1-9]|1[0-2])\/[a-zA-Z0-9_-]+\.pdf$/.test(m[1].slice(root.length)))
   return clean(m[2])
  })
  const primary=/^Request for (Proposal|Quote) (\d\d-\d{4})$/.exec(links.shift())
  check(primary&&links.length<=30&&new Set(links).size===links.length)
  const kind=primary[1],id=(kind==='Quote'?'RFQ ':'RFP ')+primary[2]
  let amendments=0
  for(const link of links){
   if(link==='Department Responses to Vendor Questions')continue
   check(link===id+' Amendment #'+(++amendments))
  }
  const receipt=clean(details.replace(/<a href="mailto:[^"<>]+"(?: target="_blank" rel="noreferrer noopener")?>[^<>]+<\/a>/g,'CONTACT'))
  const m=direct.exec(receipt),stamp=m||submit.exec(receipt)
  check(stamp&&(!m||m[1]===kind+'s'))
  const due=date(stamp[2],day)
  const close=stamp[3]+':'+stamp[4]+' '+stamp[5][0].toUpperCase()+'M MT'
  if(due>=today)out.push({id,label,due,close,revision:close,amended:amendments>0,summary:documents+' '+receipt})
 }
 return out
}

// Visit and RSVP dates may precede a quote deadline in the same paragraph.
// Require exactly one explicit quote cutoff and consume the whole section.
export function corrections(page,day,clean,today,date,section){
 const body=section(page,'<h3>Requests for Quote</h3>','</div><footer class="entry-footer">')
 const parts=body.split('<p>')
 check(parts.shift()===''&&parts.length>1&&parts.length<=100)
 const intro=parts.shift()
 check(intro.startsWith('Welcome to the Idaho Department of Juvenile Corrections page for current Requests for Quote.')&&
  intro.endsWith('bidding opportunities listed below. </p>')&&!/\bRFQ\b|\bdue\b/i.test(intro))
 const out=[]
 for(const part of parts){
  check(part.endsWith('</p>')&&part.length<6000)
  const text=clean(part)
  if(!text){check(part==='</p>'||part==='<strong></strong></p>');continue}
  check(!stop.test(text)&&!part.replace(/<strong(?: style="font-weight: bold")?>|<\/strong>|<\/p>/g,'').includes('<')&&
   (text.match(/\bRFQ \d+/gi)||[]).length===1&&(text.match(/\bquotes? (?:are )?due\b/gi)||[]).length===1)
  const m=/^The Idaho Department of Juvenile Corrections \(IDJC\) has posted Request for Quote \(RFQ\) (RFQ \d{3,6}), for (.{1,135}?), within the state of Idaho e-procurement system, IPRO\. (.*?)Quotes are due ([A-Z][a-z]+ \d\d?, 20\d\d)\.(?: Please direct any questions [^<>]+)?$/.exec(text)
  check(m&&(!m[3]||/site visit/i.test(m[3]))&&!/\b(?:extend\w*|deadline|revis\w*|opening|quotes?|bids?|amend\w*)\b/i.test(m[3]+text.split('Quotes are due ')[1]))
  const due=date(m[4],day)
  if(due>=today)out.push({id:m[1],label:m[2],due,revision:'IPRO',summary:m[3]})
 }
 return out
}
