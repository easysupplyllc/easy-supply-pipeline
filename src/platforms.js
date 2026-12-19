// Read public listing metadata only. Keep issuer records distinct from index search results.
const abbr='AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' ')
// Identical issuer titles and deadlines appearing under state and local reference numbers.
const crosswalk=new Map([
 ['MD|BPM060150|2027-01-11','7133.13'],
 ['MD|BPM060161|2027-01-28','IFB B-27-021R'],
 ['NC|Event: 12609-1|2026-12-22','12609-0'],
 ['CA|233364|2027-01-13','0571-2026-12-RFSQ-233364'],
 ['IL|GC-83265196600816276|2027-01-05','2027 title'],
 ['NY|2141650|2026-12-29','C80-2026'],
 ['NY|2141652|2027-01-05','C81-2026']
])
const states=new Map('Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|District of Columbia'.split('|').map((s,i)=>[s,abbr[i]]))
const iso=s=>s&&Number.isFinite(Date.parse(s))?new Date(s).toISOString().slice(0,10):null
const text=s=>s.replace(/<[^>]*>/g,'').replace(/&amp;/gi,'&').replace(/&nbsp;/gi,' ').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
const invalid=()=>{throw Error('layout')}
export function platform(b,body,add,day){
 if(b.format==='jaggaer'){
  if(!body.includes('Public Bid Opportunities'))invalid()
  let n=0
  for(const [row] of body.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
   if(!row.includes('SourcingPublicSite_LABEL_CLOSE')||!/>Open<\/span>/.test(row))continue
   const title=row.match(/btn-link-header"[^>]*>([\s\S]*?)<\/a>/)?.[1]
   const field=k=>text(row.split('SourcingPublicSite_LABEL_'+k)[1]?.match(/class="phx data-row-content">([\s\S]*?)<\/div>/)?.[1]||'')
   const id=field('NUMBER'),close=field('CLOSE')
   if(!title||!id||!day(close))invalid()
   // Session-bound links belong to the portal. Store only the stable public listing.
   add(id,title,day(close),b.url,b.name,day(field('OPEN')),close,close.match(/\d+:\d\d [AP]M/i)?.[0],b.state)
   n++
  }
  if(!n&&!/no (?:open )?(?:events|opportunities|results)/i.test(body))invalid()
 }else if(b.format==='bonfire'){
  const data=JSON.parse(body),projects=data?.payload?.projects
  if(!data.success||!projects||typeof projects!=='object')invalid()
  for(const p of Object.values(projects)){
   if(!/^\d+$/.test(p.ProjectID)||!p.ProjectName||!/^\d{4}-\d\d-\d\d /.test(p.DateClose))invalid()
   if(String(p.ProjectVisibilityID)!=='1'||/^(?:planned procurement|request for information|notice of intent|sole source|RFI\b)/i.test(p.ProjectName)||/^(?:RFI|SS)\b/i.test(p.ReferenceID))continue
   const due=new Date(p.DateClose.replace(' ','T')+'Z')
   if(!Number.isFinite(+due))invalid()
   const local=due.toLocaleString('sv-SE',{timeZone:b.zone})
   const close=due.toLocaleTimeString('en-US',{timeZone:b.zone,hour:'numeric',minute:'2-digit'}).replace(/\s+/g,' ')
   add(p.ReferenceID||'BF-'+p.ProjectID,p.ProjectName,local.slice(0,10),'/opportunities/'+p.ProjectID,b.name,null,p.DateClose,close,b.state)
  }
 }else if(b.format==='gc'){
  const sections=body.split('class="bid-item clearfix"').slice(1)
  if(!sections.length&&!body.includes('<h3>No search result.</h3>'))invalid()
  for(const part of sections){
   const a=part.match(/href="(\/government-contracts\/opportunity-details\/(\d+)\.htm)[^"]*">([\s\S]*?)<\/a>/i)
   if(!a)invalid()
   const title=text(a[3]),place=text(part.match(/<strong>([^<]*)<\/strong>/)?.[1]||'')
   const posted=day(part.match(/Posted:<\/span>\s*([^<]+)/)?.[1]),due=day(part.match(/Due:<\/span>\s*([^<]+)/)?.[1])
   if(!states.has(place)||!posted||!due||due<posted||Date.parse(due)-Date.parse(posted)>548*86400000)continue
   if(/\b(?:intent to award|sole source|source[s]? sought|change order|rental|laundering|T handles with lanyard|conveyors?|promotional (?:process|matching grant)|award notice)\b/i.test(title))continue
   const ref=title.match(/\(([^()]{4,58})\)\s*$/)?.[1]?.replace(/\s+addendum\s+\d+$/i,'').replace(/^(RFB-\d+-\d{10})-\d+$/,'$1')
   const id=ref&&/\d/.test(ref)?ref.replace(/^RFP #(?=\d{5}$)/,''):'GC-'+a[2]
   const canonical=crosswalk.get([states.get(place),id,due].join('|'))||id
   add(canonical,title,due,a[1],place+' · verify issuer',posted,a[2],null,states.get(place))
  }
 }else if(b.format==='syndication'){
  const data=JSON.parse(body)
  if(!Array.isArray(data.items)||!data.items.length)invalid()
  for(const x of data.items){
   if(!x.tags?.includes('open_bid')||!/^https:\/\/bidauthor\.com\/bid\/[a-zA-Z0-9_-]+$/.test(x.url)||!x.title)continue
   const state=x.tags.find(tag=>abbr.includes(tag))||'US'
   const due=iso(x.summary?.match(/Due ([A-Z][a-z]{2} \d{1,2}, \d{4})/)?.[1])
   add('BA-'+x.url.split('-').pop().slice(-20),x.title,due,x.url,x.summary?.split(' · ')[0]?.slice(0,95)||b.name,iso(x.date_published),null,null,state)
  }
 }else invalid()
}
