// Apptegy embeds the public purchasing page in two JSON strings. Parse only
// the literal data, never run page scripts or follow the shortened file URLs.
// "Older Bids" also contains a copy of the active RFQ. Ignore that archive.
const check=ok=>{if(!ok)throw Error('layout')}
function current(html){
 const marker='<script type="text/javascript">window.clientWorkStateTemp = JSON.parse('
 const parts=html.split(marker)
 check(parts.length===2&&html.split('window.clientWorkState = JSON.parse(').length===2)
 const body=parts[1].split('</script>',1)[0]
 const layers=body.split('); window.clientWorkState = JSON.parse(')
 check(layers.length===2&&body.endsWith(')'))
 const decode=value=>{
  const raw=JSON.parse(value)
  check(typeof raw==='string')
  const data=JSON.parse(raw)
  const p=data.page
  check(data.host==='www.smcps.org'&&data.secondaryOrgId===33639&&p.id===2268172&&
   p.name==='Purchasing'&&p.slug==='purchasing'&&p.status==='published')
  return data
 }
 const district=decode(layers[0])
 const mirror=decode(layers[1].slice(0,-1))
 check(district.org===33639&&district.page.password_protected===null&&
  district.page.secOrgId===33639&&!Object.hasOwn(mirror.page,'content'))
 const roots=district.page.content.structure.nodes
 check(roots.length===1&&roots[0].type==='LAYOUT_NODE_RIGHT_SIDEBAR'&&roots[0].nodes.length===2)
 const main=roots[0].nodes[0].nodes
 const positions=main.flatMap((n,i)=>n.properties?.anchorTag==='bidboard'?[i]:[])
 const [head,block,older]=main.slice(positions[0])
 check(positions.length===1&&head.type==='CONTENT_NODE_HEADING'&&
  head.content.html==='<h1 style="text-align: left;">Bid Board</h1>'&&
  block.type==='LAYOUT_NODE_SINGLE_COLUMN'&&block.nodes.length===1&&block.nodes[0].type==='BASE_COLUMN'&&
  older.type==='CONTENT_NODE_ACCORDION'&&older.nodes[0].nodes[0].properties.text==='Older Bids')
 const [heading,...rows]=block.nodes[0].nodes
 check(heading.type==='CONTENT_NODE_HEADING'&&heading.content.html==='<h2 style="text-align: left;">Current Bids</h2>'&&
  rows.length>0&&rows.length<=50)
 return rows
}
export function stMarys(html,day,clean,today,date){
 let rows
 try{rows=current(html)}catch{throw Error('layout')}
 const result=[],seen=new Set(),links=new Set()
 for(const row of rows){
  check(row.type==='CONTENT_NODE_TEXT'&&typeof row.content?.html==='string'&&!row.nodes)
  const entries=row.content.html.split('</p>')
  check(entries.pop()===''&&entries.length&&seen.size+entries.length<=50)
  for(const entry of entries){
   const match=/^<p><a target="_blank" rel="noopener noreferrer nofollow" href="https:\/\/aptg\.co\/([A-Za-z0-9]{5,16})">((?:RFQ|RFP|ITB|IFB)[-‐]SMCPS[-‐]20\d\d(?:[-‐][A-Z0-9]{1,14}){1,4}): "([^"<>|]{3,150})" \| Closes ([A-Z][a-z]+ \d\d?, 20\d\d) at ((?:1[0-2]|[1-9]):[0-5]\d [ap]\.m\.)<\/a>$/.exec(entry)
   check(match)
   const [,link,raw,subject,stamp,time]=match
   const id=raw.replaceAll('‐','-'),due=date(stamp,day)
   check(!seen.has(id)&&!links.has(link)&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]|addend|amend|extend|retract|supersed/i.test(subject))
   seen.add(id)
   links.add(link)
   if(due>=today)result.push({id,label:clean(subject),due,revision:time,summary:entry})
  }
 }
 return result
}
