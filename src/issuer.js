// Anchor on an event, never on a whole procurement portal. Only fetch the fixed listing.
// Newly found links are evidence for review. Never follow a URL supplied by a page.
export const pages={
 'ES-052':'https://www.citiboces.org/188671_3',
 'ES-053':'https://www.citiboces.org/188671_3',
 'ES-054':'https://www.gwinnettcounty.gov/government/departments/financial-services/purchasing/solicitations',
 'ES-055':'https://www.phlcontracts.phila.gov/bso/external/bidDetail.sda?docId=B2728648&external=true&parentUrl=close',

 'ES-017':'https://www.apsu.edu/procurement/vendors/bids/index.php',
 'ES-021':'https://www.numc.edu/about/doing-business-with-nuhealth/',
 'ES-023':'https://www.jsu.edu/purchasing/current-bids.html',
 'ES-025':'https://www.osconline.org/about-osc/legal-notices/',
 'ES-026':'https://www.matatransit.com/doing-business/',
 'ES-028':'https://www.in.gov/idoa/procurement/current-business-opportunities/'
}
const tests={
 'ES-017':/ITB27018Branded|Branded Promotional Products and Services/i,
 'ES-021':/MC81-01077-5447|Patient Belonging Bags 2027/i,
 'ES-023':/rfp_for_promo_products|JSU-27-0004/i,
 'ES-025':/Legal-Art-AV-Classroom-Clinic|Art Supplies, Audio Visual Supplies/i,
 'ES-026':/RFP_010827AB_Uniform|010827AB UNIFORMS/i,
 'ES-028':/000900000089432/
}
const clean=s=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim()
const links=html=>[...html.matchAll(/<a\s[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
const block=/<(?:tr|p)\b[^>]*>[\s\S]*?<\/(?:tr|p)>/gi
export function eventEvidence(id,html){
 const page=pages[id]
 if(!page||typeof html!=='string'||html.length>2500000)throw Error('shape')
 let text='',matches=[]
 if(id==='ES-055'){
  const body=clean(html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' '))
  const start=body.indexOf('Header Information'),end=body.indexOf('Copyright',start)
  if(start<0||end<0||!body.includes('B2728648'))throw Error('not listed')
  text=body.slice(start,end)
  matches=Array.from(html.matchAll(/href="javascript:downloadFile\('(\d+)'\)/gi),m=>[null,page+'&mode=download&downloadFileNbr='+m[1]])
  if(matches.length<5)throw Error('link coverage')
 }else if(['ES-052','ES-053','ES-054'].includes(id)){
  const code={'ES-052':'B27-0101','ES-053':'B27-0301','ES-054':'PA002-27'}[id]
  const pattern=id==='ES-054'?/<li\b[^>]*class="list-group-item[^"]*"[^>]*>[\s\S]*?<\/li>/gi:/<tr\b[^>]*>[\s\S]*?<\/tr>/gi
  const part=Array.from(html.matchAll(pattern),m=>m[0]).filter(x=>x.toUpperCase().includes(code)).join(' ')
  if(!part)throw Error('not listed')
  text=clean(part)
  matches=links(part).filter(a=>!a[1].startsWith('mailto:'))
 }else if(id==='ES-017'){
  const list=links(html),i=list.findIndex(a=>tests[id].test(a[0]))
  if(i<0)throw Error('not listed')
  matches.push(list[i])
  // Q&A is a sibling list entry. Stop at the next bid, even when it is also a PDF.
  for(const a of list.slice(i+1,i+11)){
   if(!/27[-_ ]?0?18|addend|q\s*&\s*a|questions?|amend|clarification|revision/i.test(clean(a[2])+' '+a[1]))break
   if(/27[-_ ]?\d{3}/.test(a[1])&&!/27[-_ ]?0?18/.test(a[1]))break
   matches.push(a)
  }
  text=matches.map(a=>clean(a[2])).join(' ')
 }else{
  const parts=Array.from(html.matchAll(block),m=>m[0])
  const chosen=parts.filter(p=>tests[id].test(p))
  if(!chosen.length)throw Error('not listed')
  const extra=parts[parts.indexOf(chosen.at(-1))+1]
  if(['ES-023','ES-025','ES-026'].includes(id)&&extra&&!/[0-9]{6}[A-Z]{2}/i.test(extra)&&/^(addend|amend|questions? (and|&) answers|q\s*&\s*a|revision)/i.test(clean(extra)))chosen.push(extra)
  matches=links(chosen.join(' '))
  text=clean(chosen.join(' '))
 }
 // Preserve only safe same-origin path labels and a digest of the event text.
 // Signed links, emails and free-form text are never stored.
 const paths=[],fingerprints=[]
 for(const a of matches){
  let u
  try{u=new URL(a[1].replace(/&amp;/g,'&'),page)}catch{continue}
  if(u.protocol!=='https:'||u.username||u.password)continue
  fingerprints.push(u.origin+u.pathname+u.search)
  if(u.origin===new URL(page).origin&&!u.search&&/^\/[a-zA-Z0-9_.,%/() -]{1,220}$/.test(u.pathname))paths.push(u.pathname)
 }
 if(!fingerprints.length||fingerprints.length>40)throw Error('link coverage')
 return {paths:[...new Set(paths)].sort(),signature:JSON.stringify([text,fingerprints.sort()])}
}
export async function inspectPage(doc,existing,at,fetcher=fetch){
 const row={...existing,...doc,attempted:at}
 try{
  if(doc.url!==pages[doc.id])throw Error('unknown page')
  const url=doc.id==='ES-017'?'https://www.apsu.edu/procurement/vendors/bids/':doc.url
  const res=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(14000)})
  if(res.status!==200)throw Error('HTTP '+res.status)
  const {paths,signature}=eventEvidence(doc.id,await res.text())
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature))
  const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
  if(row.hash&&hash!==row.hash){
   row.previous=row.hash
   row.changed=at
   row.added=paths.filter(p=>!row.paths.includes(p))
   row.removed=row.paths.filter(p=>!paths.includes(p))
  }
  return {...row,paths,hash,checked:at,failed:false,reason:null}
 }catch(err){
  return {...row,failed:true,reason:/^HTTP \d{3}$|^not listed$|^link coverage$/.test(err.message)?err.message:'Could not verify listing'}
 }
}
