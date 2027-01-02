const check=ok=>{if(!ok)throw Error('layout')}
export const lakeUrl='https://lakecountymi.gov/projects-bids/'
export function lakeMichiganCode(b){
 if(b.key==='county26085'&&b.state==='MI'&&b.fips==='26085'&&b.name==='Lake County, MI'&&
   b.format==='issuerOpenings'&&b.url===lakeUrl&&b.limited===true&&!b.site)return b.fips
}

// Neither page assigns a bid number. Keep the local reference stable
// across document and time changes. Conflicting copies need review.
function index(prefix){
 const rows=new Map(),files=new Set()
 return {values:()=>rows.values(),insert(row,file){
  const {label,summary}=row
  check(label.length>=4&&!/&#|[\u202a-\u202e\u2066-\u2069]|draft|amend|addend|reschedul|extend|supersed|retract|suspend|results/i.test(label))
  let h=0
  for(const c of label.toLowerCase())h=(Math.imul(31,h)+c.charCodeAt(0))>>>0
  const id=prefix+h.toString(36).toUpperCase()
  if(rows.has(id)){check(rows.get(id).summary===summary);return}
  check(!files.has(file))
  files.add(file)
  rows.set(id,{id,...row})
 }}
}
export function lake(page,day,clean,today,date,section){
 const head='<h2 class="elementor-heading-title elementor-size-default">'
 const area=section(page,head+'Current Requests</h2>','<footer ')
 const [rows,rfb,...extra]=area.split(head+'Request for Bids (RFB)</h2>')
 // Scope to the advertised RFPs. Empty RFB heading is not a board.
 check(page.includes('<p>800 10th St, Baldwin, MI 49304</p>')&&
  rfb!==undefined&&!extra.length&&clean(rfb)===''&&!/<a\b/i.test(rfb)&&
  !/<(?:s|strike|del)\b|\shidden\b|display\s*:\s*none|aria-hidden="true"|cancel|withdraw|postpon|rescind|addend|amend|retract|extended|awarded|suspend/i.test(area))
 const parts=rows.split(head+'REQUEST FOR PROPOSAL (“RFP”)</h2>')
 check(parts.length>=2&&parts.length<=51&&area.split('<h2').length===parts.length+1&&
  area.split('RFP Due Date:').length===parts.length&&area.split('LINK TO FULL PROPOSAL').length===parts.length)
 check(clean(parts.shift())==='')
 const out=index('LMI-')
 for(const part of parts){
  const stamp=/<strong>RFP Release Issued:<\/strong> ([A-Z][a-z]+ \d\d?, 20\d\d)<br \/><strong>RFP Due Date:<\/strong> ([A-Z][a-z]+ \d\d?),? (20\d\d), by ((?:1[012]|[1-9]):[0-5]\d [ap]m E[SD]T)<br \/>/.exec(part)
  check(stamp&&part.split('<strong>RFP TIMELINE</strong>').length===2&&part.split('RFP Due Date:').length===2&&part.split('RFP Release Issued:').length===2)
  const posted=date(stamp[1],day),due=date(stamp[2]+', '+stamp[3],day)
  check(posted<=due)
  if(due<today)continue
  const file=/<a href="(https:\/\/lakecountymi\.gov\/wp-content\/uploads\/20\d\d\/(?:0[1-9]|1[012])\/[\w-]+\.pdf)"><strong>LINK TO FULL PROPOSAL<\/strong><\/a>/.exec(part)
  const title=/<p>((?:[^<>]|<br \/>)+)<\/p>/.exec(part)
  const scope=part.split('<strong>RFP TIMELINE</strong>')[0]
  check(file&&title&&clean(scope).startsWith(clean(title[1])+' OVERVIEW ')&&
   scope.split('<a ').length===2&&scope.includes(file[0])&&part.indexOf(stamp[0])>scope.length)
  // Exclude the contact block and rotating email obfuscation from revisions.
  const label=clean(title[1]),revision=stamp[4].toUpperCase()
  out.insert({label,posted,due,revision,close:'Due '+revision,summary:JSON.stringify([clean(scope),file[1],stamp[0]])},file[1])
 }
 return out.values()
}

export function enfield(page,day,clean,today,date,section){
 check(page.includes('Active RFPs, RFQs and Invitations to Bid will be listed here.')&&page.split('<table').length===2)
 const grid=section(page,'<table><thead>','</tbody></table>')
 const [header,body,...rest]=grid.split('</thead><tbody>')
 check(body&&!rest.length&&clean(header)==='Project Proposal Due Proposal Documents RFPs, Bids, Updates Awarded to')
 const rows=body.split('<tr>'),out=index('ENH-')
 check(rows.shift()===''&&rows.length>0&&rows.length<=150)
 for(const raw of rows){
  check(raw.startsWith('<td>')&&raw.endsWith('</td></tr>')&&raw.split('</tr>').length===2)
  const cells=raw.slice(4,-10).split('</td><td>')
  check(cells.length===4&&raw.split('<td').length===5&&raw.split('</td>').length===5)
  const text=clean(cells[1])
  const stamp=/\b([A-Z][a-z]+ \d\d?, 20\d\d)\.?$/.exec(text)
  check(stamp&&text.match(/20\d\d/g)?.length===1)
  const due=date(stamp[1],day)
  if(due<today)continue
  const time=/^((?:1[012]|[1-9]):[0-5]\d [AP]\.?M\.?(?: E[SD]T)?) on ([A-Z][a-z]+),? /i.exec(text)
  const file=/^<a href="https:\/\/www\.enfieldnh\.gov\/media\/([1-9]\d{1,9})">(?:<strong>)?(RFP|RFQ|IFB)(?:<\/strong>)?<\/a>$/.exec(cells[2])
  check(time&&time[0].length===stamp.index&&cells[1]===text&&
   time[2]===new Date(due).toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long'})&&
   file&&cells[2].includes('<strong>')===cells[2].includes('</strong>')&&
   cells[3]==='&nbsp;'&&!/[<>]/.test(cells[0]))
  const revision=time[1].replaceAll('.','').toUpperCase()
  out.insert({label:clean(cells[0]),due,revision,close:'Due '+revision,summary:raw},file[1])
 }
 return out.values()
}
