import {districtPage} from './district-page.js'
const check=ok=>{if(!ok)throw Error('layout')}
function listing(html){
 const roots=districtPage(html,'boe.rand.k12.wv.us',26970,1811255,'RFP & Bid Request','rfp-bid-request')
 check(roots.length===5)
 const nodes=roots.flatMap((root,i)=>{
  check(root.type===(i?'LAYOUT_NODE_FULL_WIDTH_COLUMN':'LAYOUT_NODE_SINGLE_COLUMN')&&
   root.nodes.length===1&&root.nodes[0].type==='BASE_COLUMN')
  return root.nodes[0].nodes
 })
 check(nodes.map(n=>n.type).join(',')==='CONTENT_NODE_HEADING,CONTENT_NODE_HEADING,CONTENT_NODE_TEXT,CONTENT_NODE_SEPARATOR,CONTENT_NODE_SEPARATOR,CONTENT_NODE_TABLE'&&
  nodes[1].content.html.includes('>Requests for Bids &amp; Proposals</h3>'))
 return nodes[5].content.html
}
// The district supplies no event codes. Use local title references and
// fail closed on collisions. File and contact changes renew screening
// through the row digest without exposing destinations or following links.
export function randolph(html,day,clean,today,date){
 let table
 try{table=listing(html)}catch{throw Error('layout')}
 const chunks=table.split('<tr>')
 check(chunks.length>=3&&chunks.length<=62&&/^<table style="[^"]+"><colgroup>(?:<col style="[^"]+">){7}<\/colgroup><tbody>$/.test(chunks.shift()))
 const header=chunks.shift()
 const fields=header.split('</th>')
 check(fields.pop()==='</tr>'&&fields.length===7&&fields.every((field,i)=>
  /^<th [^>]+><p(?: style="text-align: center;")?>[^<>]*<\/p>$/.test(field)&&
  clean(field)===['Item','Bid Specifications','Submittal Date','Submittal Time','','',''][i]))
 check(chunks.at(-1).endsWith('</tbody></table>'))
 chunks[chunks.length-1]=chunks.at(-1).slice(0,-'</tbody></table>'.length)
 const seen=new Map(),files=new Set(),out=[]
 for(const row of chunks){
  const cells=row.split('</td>')
  check(cells.pop()==='</tr>'&&cells.length===7&&cells.slice(4).every(c=>c==='<td><p></p>'))
  const title=/^<td colwidth="440" style="width: 440px;"><p(?: style="text-align: left;")?>Request for proposals (?:\(RFP\) )?([^<>]+)<\/p>$/i.exec(cells[0])
  const stamp=/^<td colwidth="136" style="width: 136px;"><p>([A-Z][a-z]+ \d\d?, 20\d\d)<\/p>$/.exec(cells[2])
  const time=/^<td><p>((?:[1-9]|1[012]):[0-5]\d [ap]m)<\/p>$/.exec(cells[3])
  const spec=cells[1],links=[...spec.matchAll(/<a target="_blank" rel="noopener noreferrer nofollow" href="https:\/\/aptg\.co\/([\w-]{5,16})">/g)]
  check(title&&stamp&&time&&spec.startsWith('<td colwidth="505" style="width: 505px;"><p>')&&spec.endsWith('</p>')&&
   links.length&&spec.split('<a ').length===links.length+spec.split('href="mailto:').length&&
   spec.split('</a>').length===spec.split('<a ').length&&spec.split('<td').length===2&&/^RFP\b/.test(clean(spec))&&
   !/cancel|withdraw|closed|award|postpon|addend|amend|extend|reject|draft|supersed|[\x00-\x1f]|<!--|hidden|display\s*:|<script|<tr\b|<table\b|<del\b|<s\b|<strike\b|line-through|&#|[\u202a-\u202e\u2066-\u2069]/i.test(row))
  const label=clean(title[1]),due=date(stamp[1],day),revision=time[1].toUpperCase()
  let h=0
  for(const c of label.toLowerCase())h=(Math.imul(h,31)+c.charCodeAt(0))>>>0
  const id='RCSD-'+h.toString(36).toUpperCase()
  if(seen.has(id)){check(seen.get(id)===row);continue}
  seen.set(id,row)
  for(const [,key] of links){check(!files.has(key));files.add(key)}
  if(due>=today)out.push({id,label,due,revision,close:'Due '+revision,summary:row})
 }
 return out
}
