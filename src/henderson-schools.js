// Public district page only. The buttons advertise individual notices
// without bid numbers or deadlines. Never follow or publish short links.
const site='https://www.henderson.kyschools.us/page/current-bids/'
function check(ok){if(!ok)throw Error('layout')}
function decode(value){
 try{return JSON.parse(JSON.parse(value))}catch{throw Error('layout')}
}
function column(layout,type){
 const single=node=>{
  check(Array.isArray(node?.nodes)&&node.nodes.length===1)
  return node.nodes[0]
 }
 check(layout?.type==='LAYOUT_NODE_SINGLE_COLUMN')
 const col=single(layout),node=single(col)
 check(col.type==='BASE_COLUMN'&&node?.type===type)
 return node.content
}
export function hendersonSchools(b,html,add,clean,publishable,summaries){
 check(b.key==='hcsky'&&b.state==='KY'&&b.name==='Henderson County Schools'&&b.url===site&&
  !b.fips&&!b.site&&b.limited===true&&html.trimEnd().endsWith('</html>')&&
  html.includes('<title>Current Bids | Henderson County Schools</title>'))
 // Both public page descriptions must agree. Treat embedded JSON as
 // data, without running scripts or consulting the CMS API.
 const parts=html.split('<script type="text/javascript">window.clientWorkStateTemp = JSON.parse(')
 check(parts.length===2)
 const end=parts[1].indexOf(')</script>')
 check(end>0)
 const fields=parts[1].slice(0,end).split('); window.clientWorkState = JSON.parse(')
 check(fields.length===2)
 const [full,view]=fields.map(decode)
 for(const data of [full,view]){
  const p=data?.page
  check(data?.host==='www.henderson.kyschools.us'&&data.secondaryOrgId===11444&&
   p?.id===1616737&&p.parent_id===699692&&p.status==='published'&&p.name==='Current Bids'&&
   p.slug==='current-bids'&&p.password_protected==null)
 }
 const root=full.page.content?.structure
 check(full.page.password_protected===null&&full.org===11444&&full.page.secOrgId===11444&&root?.id==='root'&&root.type==='BASE_COLUMN'&&
  Array.isArray(root.nodes)&&root.nodes.length===2&&
  column(root.nodes[0],'CONTENT_NODE_HEADING')?.html==='<h1>Current Bid Opportunities</h1>')
 const buttons=column(root.nodes[1],'CONTENT_NODE_BUTTON')?.buttons
 check(Array.isArray(buttons)&&buttons.length>=2&&buttons.length<=60&&buttons[0]?.title==='Current Bid List')
 const links=new Map(),titles=new Map()
 for(const [n,button] of buttons.entries()){
  const label=button?.title,link=button?.link
  check(typeof label==='string'&&publishable(label)&&clean(label)===label&&label.length<=120&&
   /^[A-Za-z0-9]/.test(label)&&!/[\x00-\x1f]|\b(?:closed|cancelled|canceled|withdrawn|RFI|results|awards?|intent to|award notification|sole source|no bids|addend\w*|login)\b/i.test(label)&&
   typeof link==='string'&&/^https:\/\/aptg\.co\/[A-Za-z0-9]{6}$/.test(link)&&button.mailto===false)
  // The first button is the master list. A replacement of that list
  // can change a date even when the individual posting stays put.
  const id='HCS-'+label.toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/-$/,'')
  check(!links.has(link)||links.get(link)===label)
  links.set(link,label)
  const identity=JSON.stringify([link,label])
  if(titles.has(id)){
   check(id!=='HCS-CURRENT-BID-LIST'&&titles.get(id)===identity)
   continue
  }
  titles.set(id,identity)
  if(!n)continue
  summaries?.set(id,JSON.stringify([buttons[0].link,link,label]))
  add(id,label,null,site,b.name,null,'','',b.state)
 }
}
