import * as offices from './county-offices.js'
import {bonfireDetail,washingtonDetail} from './notice-key.js'
import {esbdTime} from './esbd-dates.js'
import {pricePlan} from './targets.js'
const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[k])
const link=(href,label)=>/^https:\/\//.test(href)?'<a class="sourceLink" href="'+esc(href)+'" rel="noopener noreferrer" target="_blank">'+esc(label)+'</a>':esc(label)
const day=s=>s?new Date(s.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):'Unknown'
// One state guide can include thousands of local sources. Share the
// formatter across entries and panel reopens, including both DST offsets.
const easternStamp=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
function stamp(s){
 if(!s)return 'Pending'
 const d=new Date(s)
 return Number.isFinite(+d)?easternStamp.format(d)+' ET':'Invalid Date ET'
}
const texasPrefix='https://www.txsmartbuy.gov/esbd/'
const texasDetail=href=>typeof href==='string'&&href.startsWith(texasPrefix)
function texasNotes(r){
 const recovery=r.recovered===true&&texasDetail(r.href)?
  (r.retained===true?'Previously rechecked after an interruption':'Listing rechecked after an interruption'):''
 return [r.statusNotice===true?'Verify issuer status':'',esbdTime(r.esbdTime)?r.esbdTime+' (verify zone)':'',
  r.outsideFilter===true?'Outside product filter':r.differentDetails===true?'Different listing details':'',recovery,
  r.retained===true?'Last saved copy, refresh unconfirmed':''
 ].filter(Boolean).map(note=>' · '+note).join('')
}
// Preserve individual observations even when the same link appears
// twice. The work queue deliberately leaves the response deadline unset.
export function deadlineSources(job){
 // On tracked revisions the heading links to the project. Preserve
 // the only issuer route here, even on an otherwise quiet listing.
 // An explicit set of observations always takes precedence.
 const tracked=job.feed==='tx'&&job.project&&(job.type==='recheck'||job.type==='missing')
 const history=job.feed==='tx'&&job.type==='missing'&&Array.isArray(job.esbdHistory)&&job.esbdHistory.length>0
 let links=job.esbdLinks
 if(!history&&tracked&&links===undefined){
  if(Array.isArray(job.esbdUnlinked))links=[]
  else if(texasDetail(job.href)&&/^[^\s/?#]+$/.test(job.href.slice(texasPrefix.length)))links=[{href:job.href}]
 }
 if(!history&&job.feed==='tx'&&Array.isArray(links)&&!job.deadlineChecks){
  // Keep distinct evidence on a shared URL. For plain link lists from
  // older workers, prefer the current copy as before.
  const routes=new Map()
  const unlinked=Array.isArray(job.esbdUnlinked)?job.esbdUnlinked:[]
  const annotated=unlinked.length||links.some(r=>texasDetail(r?.href)&&
   (r.statusNotice===true||r.recovered===true||r.outsideFilter===true||r.differentDetails===true||esbdTime(r.esbdTime)))
  for(const r of links){
   if(!texasDetail(r?.href))continue
   if(!routes.has(r.href))routes.set(r.href,new Set())
   const notes=routes.get(r.href)
   if(!annotated&&r.retained!==true)notes.clear()
   if(annotated||!notes.has(''))notes.add(texasNotes(r))
  }
  const warning=job.esbdVariation==='filter'?'Some observations fall outside the product filter.':
   job.esbdVariation==='details'?(routes.size===1?'Same Texas listing, different details.':'Texas listings show different details.'):''
  const recovery=!annotated&&job.esbdRecovered===true?'Listing rechecked after an interruption.':''
  const notes=[warning,recovery].filter(Boolean).join(' ')
  if(!routes.size&&!unlinked.length)return ''
  if(!tracked&&routes.size===1&&!notes&&!unlinked.length){
   const only=routes.get(job.href)
   if(!only||only.size===1&&only.has(''))return ''
  }
  const title=routes.size>1?'Compare Texas listings ('+routes.size+')':
   job.type==='missing'?'Check prior Texas listing':'Review Texas listing'
  return '<details><summary>'+title+'</summary>'+(notes?'<p>'+notes+'</p>':'')+'<ol>'+
   [...routes].flatMap(([href,notes])=>[...notes].map(note=>
    '<li>'+link(href,href.slice(texasPrefix.length))+note+'</li>')).join('')+
   unlinked.map(r=>'<li>Detail link unavailable'+texasNotes({...r,href:''})+'</li>').join('')+
   '</ol><p>Verify the agency and current posting before using a link.</p></details>'
 }
 // A project keeps its recorded due date during verification. Render
 // the observed dates separately, even without a pending screening.
 const decision=job.type==='check source'&&Array.isArray(job.esbdReview)
 const rows=history?job.esbdHistory:decision?job.esbdReview:job.deadlineChecks
 const missing=job.feed==='gc'&&job.type==='missing'&&Array.isArray(rows)&&rows.length>1&&
  rows.every(r=>r.feed==='gc'&&r.missingSince&&r.due===job.due)
 if(!Array.isArray(rows)||!rows.length||!history&&!decision&&!missing&&job.due)return ''
 const names={kyjcps:'JCPS listing (last saved copy)',mdopen:'County listing',gc:'Secondary index',tx:'Texas ESBD',bftxdot:'TxDOT listing'}
 const total=job.deadlineGroup?.observations
 const shown=Number.isSafeInteger(total)&&total>rows.length?' ('+rows.length+' of '+total+' shown)':''
 const heading=history?'Check prior Texas listing':decision?'Verify Texas agency and deadline':
  (missing?'Check missing index links':'Compare reported dates')+shown
 return '<details><summary>'+heading+'</summary><ol>'+rows.map(r=>{
  const label=history?(texasDetail(r.href)?r.href.slice(texasPrefix.length):'Texas ESBD'):decision?'Texas ESBD · '+r.id:(Object.hasOwn(names,r.feed)?names[r.feed]:'Listing')+
   (Number.isSafeInteger(r.addendum)?' · Addendum '+r.addendum:'')
  const date=typeof r.due==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.due)&&Number.isFinite(Date.parse(r.due))&&
   new Date(r.due).toISOString().startsWith(r.due)?day(r.due):'Unknown'
  const posted=typeof r.posted==='string'&&/^20\d\d-\d\d-\d\d$/.test(r.posted)&&Number.isFinite(Date.parse(r.posted))&&
   new Date(r.posted).toISOString().startsWith(r.posted)?' · Posted '+day(r.posted):''
  const tx=history||decision||r.feed==='tx'
  const href=tx&&!texasDetail(r.href)?'':r.href
  const absent=history&&r.prior&&typeof r.absentOn==='string'&&/^20\d\d-\d\d-\d\d$/.test(r.absentOn)&&
   Number.isFinite(Date.parse(r.absentOn))&&new Date(r.absentOn).toISOString().startsWith(r.absentOn)
  const prior=history&&r.prior?' · Prior listing'+(absent?' · Missing from page on '+day(r.absentOn)+' UTC':''):''
  const context=tx?texasNotes(r)+prior+(href?'':' · Detail link unavailable'):''
  return '<li>'+link(href,label)+(r.buyer?' · '+esc(r.buyer):'')+posted+' · '+esc(date)+context+(r.elapsed===true?' · Date passed':'')+(r.missingSince?' · No longer listed':'')+
   (!decision&&r.feed==='gc'&&r.indexEvidence?.unavailable===true?' · Last saved copy, refresh unconfirmed':'')+'</li>'
 }).join('')+'</ol><p>Confirm the deadline with the issuer before relying on any listed date.</p></details>'
}
export const bonfireChecks=job=>postingChecks(job,false)
export const washingtonChecks=job=>postingChecks(job,true)
function postingChecks(job,washington){
 if(job.type!=='check source'||!Array.isArray(job.statusChecks))return ''
 const reasons={'verify issuer reference':'Confirm the solicitation number',
  ...(washington?{'verify component role':'Confirm the technical or pricing assignment for this link'}:{}),
  'verify tracker match':'Check for duplicate project records',
  'verify listing visibility':'Check this posting. Saved results do not establish visibility',
  'verify listing scope':'Check the current listing outside the product filter',
  'verify issuer status':'Review the issuer’s status notice',
  'absent from listing':'Check the original posting'}
 // An exact absence and a different number on the same detail can
 // coexist. Count the issuer link once, keeping each warning's dates
 // and refresh status on its own line.
 const routes=new Map()
 for(const r of job.statusChecks){
  const id=typeof r?.href==='string'&&(washington?
   r.feed==='iwwashcomd'&&washingtonDetail(r.href):bonfireDetail(r.href))
  if(!id||typeof r.reason!=='string'||!Object.hasOwn(reasons,r.reason))continue
  if(!routes.has(r.href)){
   const tenant=washington?'Washington County, MD':new URL(r.href).hostname.split('.')[0]
   routes.set(r.href,{heading:link(r.href,tenant+' · '+id),notes:new Set()})
  }
  // The first observed absence is not a cancellation or closing time.
  const since=r.missingSince
  const exact=typeof since==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(since)&&
   Number.isFinite(Date.parse(since))&&new Date(since).toISOString()===since.replace(/(T\d\d:\d\d:\d\d)Z$/,'$1.000Z')
  const when=exact?new Date(since).toLocaleString('en-US',{
   timeZone:'America/New_York',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET':''
  // A fallback tracks the last number on this URL. Its disappearance
  // is not evidence that the tracked number was ever listed here.
  const absence=r.reason==='verify issuer reference'?
   ' · A different solicitation '+(when?'was first reported missing on '+when:'is missing from this link'):
   (r.retained===true?' · No longer listed in saved results':' · No longer listed')+(when?' · First observed missing '+when:'')
  const reason=r.retained===true&&r.reason==='verify listing scope'?
   'Saved listing was outside the product filter':reasons[r.reason]
  routes.get(r.href).notes.add(reason+
   ((r.reason==='verify component role'||r.reason==='verify issuer status'||r.reason==='verify listing scope'||r.reason==='absent from listing')&&r.ambiguousOwner===true?' · '+reasons['verify tracker match']:'')+
   (since?absence:'')+
   (r.retained===true?' · Last saved copy, refresh unconfirmed':''))
 }
 const rows=[...routes.keys()].sort().map(href=>{
  const {heading,notes}=routes.get(href)
  return '<li>'+heading+' · '+[...notes].sort().join('<br>')+'</li>'
 })
 const label=washington?'Washington County components':'Bonfire postings'
 return rows.length?'<details><summary>Verify '+label+' ('+rows.length+')</summary><ol>'+
  rows.join('')+'</ol><p>Confirm the current reference and deadline with the issuer.</p></details>':''
}
// Only state portal gaps with reviewed public instructions. A local
// board, statewide sample or historical award is not a manual route.
export function manualRoutes(report){
 const seen=new Set(),guides=[],missing=[],backups=[]
 for(const {state,portal} of report.states){
  if(!/^[A-Z]{2}$/.test(state)||seen.has(state))throw Error('Invalid state summary')
  seen.add(state)
  if((portal?.status==='check'||state==='IL'&&portal?.feeds?.some(f=>f.key==='il2'&&f.status!=='current'))&&portal.indirect){
   const feed=portal.indirect.feeds?.[0]
   backups.push(state+' ('+(feed?.status==='current'?'checked '+stamp(feed.checked):feed?.status||'pending')+')')
  }
  if(state==='DC'||portal?.status!=='gap')continue
  const g=portal.guidance
  if(g?.monitored!==false||portal.feeds||![g.system,g.instructions,g.reviewed,g.source].every(v=>typeof v==='string'&&v.trim())||
     !/^\d{4}-\d\d-\d\d$/.test(g.reviewed)||!URL.canParse(g.source)){
   missing.push(state)
   continue
  }
  const u=new URL(g.source)
  // Bind the two guidance exceptions to exact state and page pairs.
  const co=state==='CO'&&g.source==='https://vss.state.co.us/vendor-topics/solicitations/faqs/accessing-and-viewing-solicitations-faqs'
  const nh=state==='NH'&&g.source==='https://www.nheconomy.com/new-hampshire-apex-accelerator/government-markets/state-government'
  if(u.protocol!=='https:'||u.username||u.password||u.port||
     !(co||nh||u.hostname.endsWith('.gov')||['www.state.wv.us','www.dms.myflorida.com'].includes(u.hostname))){
   missing.push(state)
   continue
  }
  guides.push({state,g,url:u.href,index:portal.indirect?.feeds?.[0]})
 }
 if(seen.size!==51||!seen.has('DC')||report.totals?.states!==50||
    guides.length+missing.length!==50-report.totals.statePortals)throw Error('Incomplete state summary')
 // An open tab may still have the previous geography module.
 const ct=offices.councilGuide?.(report)
 const local=offices.localOffices(report),ak=local.find(g=>g.state==='AK')
 const counties=local.filter(g=>g.state!=='AK')
 const names=g=>esc(g.areas.map(r=>r.name).join(', '))
 const note=(counties.length?'<div class="marketItem"><div><b>Where to look for local bids</b>'+
  '<p>The 2022 Census of Governments lists these areas without a separate county government. Check state agencies, cities, towns, regional councils and school districts separately.</p>'+
  counties.map(g=>'<p>'+esc(g.state)+' · '+names(g)+'</p>').join('')+
  '</div>'+link(counties[0].source,'Census Appendix A')+'</div>':'')+
  (ak?'<div class="marketItem"><div><b>Alaska’s unorganized borough</b>'+
   '<p>These census areas have no separate borough government. Check state agencies, cities, tribal governments and school districts for bids. Local coverage remains unverified.</p>'+
   '<p>'+names(ak)+'</p><p>'+link(ak.governmentSource,'Borough governments')+'</p></div>'+
   link(ak.source,'2026 Census areas')+'</div>':'')+
  (ct?'<div class="marketItem"><div><b>Connecticut planning regions</b>'+
   '<p>Check each council and its member towns separately. Purchasing authority and bid coverage remain unverified.</p>'+
   '<details><summary>Find a regional council</summary>'+
   ct.areas.map(r=>'<p>'+esc(r.name)+' · '+esc(r.council)+'</p>').join('')+
   '<p>'+link(ct.geography,'2026 planning regions')+'</p></details></div>'+
   link(ct.source,'State council directory')+'</div>':'')
 const campuses=report.universities||[]
 const campusList=campuses.length?'<details class="queueDrop"><summary>Higher education · '+
  campuses.filter(b=>b.status==='current').length+' of '+campuses.length+' portals current</summary>'+
  '<p class="mnote">Counts cover monitored portals only. A system can serve multiple campuses. Listings may be partial.</p>'+
  campuses.map(b=>'<div class="marketItem"><div><b>'+esc(b.state)+' · '+esc(b.name)+'</b><p>'+
   esc(b.status)+' · '+esc(b.read??'—')+' listings · '+esc(stamp(b.checked))+'</p></div>'+link(b.url,'Open portal')+'</div>').join('')+'</details>':''
 const pages=(report.countyPages||[]).slice().sort((a,b)=>(b.changed||'').localeCompare(a.changed||'')||a.state.localeCompare(b.state)||a.name.localeCompare(b.name))
 const watches=pages.length?'<details class="queueDrop"><summary>County page changes · '+pages.filter(p=>p.status==='current').length+' of '+pages.length+' current</summary>'+
  '<p class="mnote">Changes to purchasing text or links need review. These pages do not count as listing feeds. External portals and file contents are not checked here.</p>'+
  pages.map(p=>'<div class="marketItem"><div><b>'+esc(p.state)+' · '+esc(p.name)+'</b><p>'+
   esc(p.status)+' · '+esc(stamp(p.checked))+(p.changed?' · Changed '+esc(stamp(p.changed)):'')+'</p></div>'+link(p.url,'Review page')+'</div>').join('')+'</details>':''
 const extra=report.onDemand||[]
 const byState=new Map()
 for(const p of extra){
  if(!byState.has(p.state))byState.set(p.state,[])
  byState.get(p.state).push(p)
 }
 const formats={minutes:'FairCounty · board minutes only',agenda:'County board · agenda changes',meetingIndex:'FairCounty · meeting activity only',fair:'FairCounty · secondary index',index:'BidAuthor · secondary index',notice:'Public notices · page changes',page:'Page changes'}
 const manual=extra.length?'<details class="queueDrop"><summary>On-demand county sources · '+extra.length+'</summary>'+
  '<p class="mnote">Dates show the published baseline. Agenda watches flag board activity, not open bids. Page changes and secondary indexes are leads only. Confirm open status and deadlines with the buyer.</p>'+
  [...byState].map(([state,list])=>'<details class="queueDrop"><summary>'+esc(state)+' · '+list.length+'</summary>'+
   list.map(p=>'<div class="marketItem"><div><b>'+esc(p.name)+'</b><p>'+
    esc(formats[p.format]||'Bid listings')+' · '+esc(stamp(p.checked))+(Date.parse(p.retryAfter)>Date.now()?' · On hold until '+esc(stamp(p.retryAfter)):'')+'</p></div>'+link(p.url,'Open source')+'</div>').join('')+'</details>').join('')+'</details>':''
 // A facilities sample leaves the general procurement route manual.
 const general=[
  ['AL','albuilds','Alabama Buys','https://procurement.staars.alabama.gov/LoginExternal/Pages/LoginAnnouncements.html'],
  ['ID','iddpw','IPRO','https://purchasing.idaho.gov/faqs/'],
  ['MO','mofmdc','MissouriBUYS','https://missouribuys.mo.gov/bid-board'],
  ['MS','msdfa','MAGIC','https://www.dfa.ms.gov/vendors']
 ].map(([state,key,system,url])=>{
  const p=report.states.find(r=>r.state===state)?.portal
  if(p?.manual?.monitored!==false||p.manual.source!==url||p.manual.system!==system||!p.feeds?.some(f=>f.key===key))return ''
  return '<div class="marketItem"><div><b>'+state+' · '+system+'</b><p>'+esc(p.scope)+'</p><p>'+esc(p.manual.instructions)+'</p></div>'+
   link(url,'Official guidance')+'</div>'
 }).join('')
 const search=report.indexSearch
 const indexNote=Number.isInteger(search?.targets)&&Number.isInteger(search.only)?
  '<p class="mnote">On-demand search · '+search.targets.toLocaleString('en-US')+' county and equivalent names across BidAuthor and FairCounty. '+search.only+' rely on index searches alone. Matches need buyer verification.</p>':''
 const cities=report.municipal
 const cityInfo=cities?.targets?'<details class="queueDrop"><summary>Municipalities · '+cities.targets.toLocaleString('en-US')+' names · '+cities.domains.toLocaleString('en-US')+' candidate sites · '+cities.pages.length+' procurement pages</summary>'+
  '<p class="mnote">On demand. Candidate sites are unverified. Only the pages below have passed procurement checks. Name matches and page changes need review. Independent cities may also appear under counties.</p>'+
  cities.pages.map(p=>'<div class="marketItem"><div><b>'+esc(p.name)+', '+esc(p.state)+'</b><small>'+(p.grid?'Bid listings':'Page changes')+' · Baseline · '+stamp(p.checked)+'</small></div>'+link(p.url,'Purchasing')+'</div>').join('')+'</details>':''
 return cityInfo+indexNote+manual+watches+campusList+note+general+(backups.length?'<p class="mnote">Direct feed interrupted · BidAuthor backup, mixed buyers: '+esc(backups.sort().join(', '))+'</p>':'')+
  '<p class="mnote">These state portals have no automatic listing feed here. Check the buyer’s current notice, attachments and addenda separately.</p>'+
  (missing.length?'<p class="mnote">No verified guide for '+missing.sort().join(', ')+'.</p>':'')+
  guides.sort((a,b)=>a.state.localeCompare(b.state)).map(({state,g,url,index})=>
   '<div class="marketItem"><div><b>'+state+' · '+esc(g.system)+'</b><p>'+esc(g.instructions)+
   '</p><small>Guide reviewed '+esc(g.reviewed)+'</small>'+
   (index?'<p>BidAuthor · mixed buyers · '+esc(index.status==='current'?'checked '+stamp(index.checked):index.status)+'</p>':'')+'</div>'+link(url,'Official guidance')+'</div>').join('')
}

// Load only on expansion. A late response belongs to that disclosure
// alone, never a later tab, and a failed load can be retried.
export function bindManualRoutes(panel){
 const body=panel.querySelector('[data-routes]')
 let pending=false,loaded=false
 panel.ontoggle=async()=>{
  if(!panel.open||pending||loaded)return
  pending=true
  body.textContent='Checking state guidance…'
  try{
   const response=await fetch('/api/jurisdictions',{cache:'no-store'})
   if(!response.ok)throw Error('Unavailable')
   const html=manualRoutes(await response.json())
   if(!panel.isConnected)return
   body.innerHTML=html
   loaded=true
  }catch{
   if(panel.isConnected)body.textContent='State guidance unavailable. Close and reopen to retry.'
  }finally{pending=false}
 }
}
const guidePanel='<details class="queueDrop" data-state-guides><summary>County page changes, university portals and state guidance</summary><div data-routes aria-live="polite"></div></details>'
async function load(key=''){
 const r=await fetch('/api/markets'+(key?'/'+key:''),{cache:'no-store'})
 if(!r.ok)throw Error('Unavailable')
 return r.json()
}
let tab='Review queue',family='',view='All records',buyer='',buyerProduct=''
const filters=['All records','Contract ends','Purchases','Notices','Awards']
export async function mount(root,projects){
 const order=new URLSearchParams(location.hash.split('?')[1]||'').get('order')
 if(order&&/^[a-z0-9_-]{1,60}$/i.test(order)){tab='Price targets';buyer=order;buyerProduct=''}
 const [data,watch,work,boards]=await Promise.all([load(),fetch('/api/market-watch').then(r=>r.ok?r.json():null).catch(()=>null),
  fetch('/api/work/all',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null),
  fetch('/api/coverage',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null)])
 const monitored=watch?.records||[]
 const stale=x=>!x.checked||Date.now()-Date.parse(x.checked)>(x.kind==='listing'?3:6)*3600000
 const changed=monitored.filter(x=>x.changed||x.failed||stale(x))
 const alert=!watch?'<p class="watchAlert">Document checks unavailable</p>':changed.length?'<p class="watchAlert">Source checks need review · '+[...new Set(changed.map(x=>x.id))].map(id=>'<a href="#'+esc(id)+'">'+esc(id)+'</a>').join(' · ')+'</p>':''
 if(!root.isConnected)return
 const {groups,sources,historical,routes}=data
 const total=sources.filter(s=>s.key!=='prices').reduce((n,s)=>n+s.read,0)
 const count=[...sources,...(boards||[{status:'offline'}])].filter(s=>['failed','offline','stale'].includes(s.status)).length
 const initialized=sources.filter(s=>['updated','backup'].includes(s.status)).length
 const assisted=sources.filter(s=>s.status==='backup').length
 const mke=sources.filter(s=>s.key.startsWith('mke'))
 const sum=key=>mke.reduce((n,s)=>n+s[key],0)
 const details=new Map()
 let localData
 function bindLocal(){
  const panel=root.querySelector('[data-local-leads]')
  if(!panel)return
  panel.ontoggle=async()=>{
   if(!panel.open)return
   const body=panel.querySelector('section')
   try{
    localData??=Promise.all([import('./local-leads.js'),fetch('/api/directory',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()})])
    const [{localLeads},directory]=await localData
    const rows=localLeads(directory,projects)
    body.innerHTML=rows.map(r=>'<div class="marketItem"><div><small>'+esc(r.buyer)+' · '+(r.stale?'Stale listing · ':'')+'Listed '+day(r.due)+'</small><b>'+esc(r.label)+'</b></div>'+link(r.url,r.id)+'</div>').join('')||'<p>No dated local matches in this sample.</p>'
   }catch{localData=null;body.textContent='Directory unavailable. Reopen to retry.'}
  }
 }
 let ticket=0
 const tabs=['Review queue','Products','Price targets','Buyer access','Sources']
 const intro='<div class="title"><div><h1>Market research</h1><div class="subtle">Public purchasing history and notice matches · Verify each source before acting</div></div><a class="btn" href="/estimate" target="_blank" rel="noopener">Cost calculator</a></div>'
 function draw(){
  const g=groups.find(x=>x.name===family)
  ticket++
  root.innerHTML=intro+alert+'<div class="marketTabs">'+tabs.map(t=>'<button data-tab="'+t+'" aria-pressed="'+(t===tab)+'">'+t+'</button>').join('')+'<button class="health" data-tab="Sources">'+(count?count+' feeds need attention':assisted?'Daily backup in use':initialized===sources.length?'Source status':initialized+' of '+sources.length+' scheduled checks complete')+'</button></div>'+
  (tab==='Review queue'?review():tab==='Products'?(g?detail(g):list()):tab==='Sources'?health():tab==='Price targets'?'<div id="priceList"><p>Loading prices…</p></div>':access())
  if(tab==='Review queue')bindLocal()
  if(tab==='Sources'||tab==='Buyer access')bindManualRoutes(root.querySelector('[data-state-guides]'))
  if(tab==='Price targets')pricing(++ticket)
  if(g&&tab==='Products')renderRows(g,++ticket)
 }
 async function pricing(t){
  const [priceFeed,va]=await Promise.all(['prices','va'].map(k=>load(k).catch(()=>null)))
  if(!root.isConnected||ticket!==t)return
  const sample=[
   ...(va?.items||[]).map(i=>({...i,city:i.buyer,region:'Virginia'})),
   {id:'6100016239',city:'San Antonio',posted:'2023-01-13',groups:['Pet waste refills'],unit:'case of 2,000',unitPrice:49.77,qty:700,label:'Refill bags · estimated cases',href:historical[0].href},
   {id:'20226',city:'Milwaukee',posted:'2024-04-03',groups:['School supplies & kits'],unit:'kit',unitPrice:5.75,qty:1500,label:'Younger children · estimated kits',href:historical[2].href},
   {id:'20226',city:'Milwaukee',posted:'2024-04-03',groups:['School supplies & kits'],unit:'kit',unitPrice:6,qty:1000,label:'Older children · estimated kits',href:historical[2].href},
   ...(priceFeed?.items||[]).filter(i=>i.qty&&i.unit&&i.unitPrice)
  ]
  const groups=[...new Set(sample.flatMap(i=>i.groups))].sort()
  const host=root.querySelector('#priceList')
  const cash=x=>Number.isFinite(x)?'$'+x.toFixed(2):'—'
  const live=!data.pricing?'<p>Quote checks unavailable.</p>':data.pricing.length?'<h2>Matched factory quotes</h2><section class="sheet">'+data.pricing.map(q=>'<div class="marketItem"><div><a href="#'+esc(q.id)+'">'+esc(q.id)+'</a> · '+esc(q.line)+' · '+esc(q.spec)+' / '+esc(q.unit)+'<p>Target sale '+cash(q.sale)+' · Delivered cost '+cash(q.cost)+' · Factory ceiling '+cash(q.ceiling)+'</p></div><div><b>'+esc(q.status)+'</b><small>Expected '+cash(q.hour)+'/hr</small></div></div>').join('')+'</section>':'<p class="mnote">No matched factory quotes yet. The figures below are planning limits.</p>'
  host.innerHTML=live+'<div class="marketIntro"><b>Maximum delivered cost</b><p>Plan for a sale 20% below the historical reference and a 50% gross margin. Both limits round down to cents. Confirm the product, unit and delivery terms before relying on the comparison.</p></div>'+
   '<div class="marketSub priceSearch"><label>Search orders<input type="search" id="buyerSearch" placeholder="Buyer, item, order or code"></label><label>Location<select id="regionFilter"><option>All locations</option><option>Virginia</option><option>Austin</option><option>Bid tables</option></select></label><label>Product family<select id="priceFilter"><option value="">All families</option>'+groups.map(g=>'<option>'+esc(g)+'</option>').join('')+'</select></label></div>'+
   (!va||!['updated','initial'].includes(va.status)?'<p class="warning">Virginia price refresh unavailable. Verify dates and originals.</p>':'')+
   '<p class="mnote">Virginia eVA · FY 2027 buyer sample across five commodity codes. Up to 240 representative lines with quantity ≥ 50 and unit price $0.01–$250. Totals must reconcile. Freight varies by line. Category matches require a specification check.</p>'+
   (!priceFeed||!['updated','initial'].includes(priceFeed.status)?'<p class="warning">Austin pricing refresh unavailable. Verify dates and originals.</p>':'')+
   '<div id="priceRows"></div>'
  const filter=host.querySelector('#priceFilter'),region=host.querySelector('#regionFilter'),search=host.querySelector('#buyerSearch')
  if(buyer){search.value=buyer;region.value='Virginia'}
  function paint(){
   const term=search.value.toLowerCase().trim()
   const shown=sample.filter(i=>(!filter.value||i.groups.includes(filter.value))&&
    (region.value==='All locations'||region.value===(i.region||(i.city?'Bid tables':'Austin')))&&
    (!buyerProduct||i.label===buyerProduct)&&
    [i.city||'Austin',i.label,i.id,i.code,...i.groups].join(' ').toLowerCase().includes(term))
   host.querySelector('#priceRows').innerHTML='<p class="mnote">'+shown.length+' reference lines'+(buyerProduct?' · '+esc(buyerProduct)+' · <button class="marketBack" data-tab="Price targets">Clear selection</button>':'')+' · Public orders and bid tables, including older records. No open order is implied.</p><section class="sheet">'+shown.map(i=>{
    const plan=pricePlan(i.unitPrice)
    const scenario='/estimate#ref='+encodeURIComponent(i.unitPrice)
    return '<div class="marketItem bench"><div class="productName"><small>'+esc(i.city||'Austin')+' · '+day(i.posted)+' · '+link(i.href,i.id)+(i.line?' · Line '+esc(i.line)+' · <a href="#Markets?order='+encodeURIComponent(i.id)+'">Order lines</a>':'')+'</small><b>'+esc(i.label||i.groups.join(', '))+'</b><p>'+esc(i.qty.toLocaleString('en-US'))+' × '+esc(i.unit)+(i.code?' · Code '+esc(i.code):'')+(i.freight?' · '+esc(i.freight):'')+'</p></div><div class="benchPrices"><span><small>Reference</small>$'+esc(i.unitPrice)+'</span><span><small>Target sale</small>$'+plan.sale.toFixed(2)+'</span><span><small>Max cost</small><b>$'+plan.cost.toFixed(2)+'</b></span></div><a class="sourceLink" rel="noopener" href="'+scenario+'" target="_blank">Model cost</a></div>'
   }).join('')+'</section>'
  }
  search.oninput=region.onchange=filter.onchange=()=>{buyerProduct='';buyer=search.value;paint()}
  paint()
 }
 function workList(){
  if(!work||work.version!==data.version)return '<p class="watchAlert">Work queue unavailable. Check the source listings.</p>'
  const head='<h2 class="marketSection">Work queue · '+work.total+'</h2><p class="mnote">'+work.feeds+' notice feeds · '+work.rows.toLocaleString('en-US')+' rows scanned · Oldest check '+stamp(work.checked)+' · '+work.deferred+' deferred</p>'
  const alert=work.issues.length?'<p class="watchAlert">Incomplete checks · '+esc(work.issues.join(', '))+'</p>':''
  const labels={'check source':'Verify source',prepare:'Bid preparation',deadline:'Due within 72 hours',recheck:'Check revision',missing:'No longer listed · verify',screen:'Screen notice','verify date':'Verify deadline'}
  const rows=work.jobs.map(j=>{
   const p=projects.find(x=>x.id===j.project)
   const prior=j.feed==='tx'&&j.type==='missing'
   const title=prior?'Verify prior Texas listing · Prior date':labels[j.type]
   return '<div class="marketItem"><div><small>'+esc(title)+' · '+day(j.due)+(!prior&&j.feed==='tx'&&esbdTime(j.esbdTime)?' · '+j.esbdTime+' (verify zone)':'')+(j.fit!=null?' · Fit '+j.fit+'/100':'')+'</small><b>'+esc(j.label||p?.name||j.project)+'</b><p>'+esc(j.buyer||p?.agency)+' · '+(p?'<a class="sourceLink" href="#'+esc(p.id)+'">'+esc(p.id)+'</a>':link(j.href,j.id))+'</p>'+(j.note?'<p>'+esc(j.note)+'</p>':'')+deadlineSources(j)+bonfireChecks(j)+washingtonChecks(j)+'</div></div>'
  }).join('')
  const k=work.output
  const score=k?'<div class="marketIntro"><b>Decision-ready today · '+k.ids.length+' / '+k.goal+'</b><p>'+esc(k.day)+' ET · '+k.streak+' / '+k.days+' consecutive completed days at goal · First deliveries only</p>'+k.ids.map(id=>'<a class="sourceLink" href="#'+esc(id)+'">'+esc(id)+'</a>').join(' · ')+'</div>':''
  return score+head+alert+(rows||'<p class="mnote">No pending items in checked sources.</p>')+'<p class="mnote">Fit is a screening score based on product category, lead time and service requirements. Some listings are sampled. Verify deadlines and addenda with the buyer.</p>'
 }
 function review(){
  const r=data.review
  if(!r)return '<p>Review queue unavailable. Check Sources.</p>'
  const listings=monitored.filter(x=>x.kind==='listing').length
  const card=(n,title,sub)=>'<div><strong>'+esc(n)+'</strong><b>'+esc(title)+'</b><small>'+esc(sub)+'</small></div>'
  const notice=i=>'<div class="marketItem"><div><small>'+esc(i.source)+' · '+esc(i.buyer)+'</small><b>'+esc(i.label)+'</b><p>Listed due '+day(i.due)+' · '+link(i.href,i.id)+'</p></div>'+(i.project?'<a class="sourceLink" href="#'+esc(i.project)+'">'+esc(i.project+' · '+i.status)+'</a>':'<b class="researchFlag">'+(i.verifyDate?'Verify conflicting listings':'Verify documents')+'</b>')+'</div>'
  return '<details class="queueDrop" data-local-leads><summary>City, county and local school bids</summary><p class="mnote">Directory matches only. Verify buyer, deadline and amendments. Stale listings appear last.</p><section class="sheet">Reading directory…</section></details>'+workList()+'<section class="activity">'+
    card(work?.feeds??r.feeds,'Notice sources','Six hourly feeds plus rotating boards')+
    card(work?.known??r.known.length,'Already tracked','Matched against the pipeline')+
    card(r.expiry.length,'Contracts ending','Next 180 days · verify extensions')+
    card(r.repeated.length,'Repeat purchases','Virginia buyer and product pairs')+'</section>'+
    (r.unavailable||!r.decisionsAvailable?'<p class="watchAlert">Partial results. Check sources and decisions before acting.</p>':'')+
    (!work&&r.queue.length?'<section class="sheet">'+r.queue.map(notice).join('')+'</section>':'')+
    '<details class="queueDrop"><summary>Already tracked ('+r.known.length+') · Past date ('+r.past+') · Undated ('+r.undated+')</summary>'+r.known.map(notice).join('')+'</details>'+
    (r.updates.length?'<details class="queueDrop"><summary>Notice changes in the last 24 hours</summary>'+r.updates.map(x=>'<p>'+esc(x.source)+' · '+stamp(x.at)+' · '+esc(['added','revised','removed'].filter(k=>x[k].length).map(k=>k+' '+x[k].join(', ')).join(' · '))+'</p>').join('')+'</details>':'')+
    '<div class="marketSub"><h2>Virginia repeat buyers</h2><button class="sourceLink" data-tab="Price targets">All prices →</button></div>'+
    '<p class="mnote">Separate orders on multiple dates in the selected sample. Open a row to compare prices. Repeat orders may be releases under one contract.</p>'+
    (r.repeated.length?'<section class="sheet">'+r.repeated.slice(0,5).map((i,n)=>repeat(i,n)).join('')+
    (r.repeated.length>5?'<details class="queueDrop"><summary>Show '+(r.repeated.length-5)+' more</summary>'+r.repeated.slice(5).map((i,n)=>repeat(i,n+5)).join('')+'</details>':'')+'</section>':'<p>No repeat purchases in the current sample.</p>')+
    '<h2 class="marketSection">Contract dates to check</h2><p class="mnote">Look for extensions or a replacement solicitation before treating these as opportunities.</p><section class="sheet">'+r.expiry.map(i=>'<div class="marketItem"><div><small>'+esc(i.source)+' · '+esc(i.groups.join(', '))+'</small><b>'+esc(i.buyer)+'</b><p>Listed end '+day(i.until)+(i.option&&i.option>i.until?' · Possible extension to '+day(i.option):'')+'</p></div>'+link(i.href,i.id)+'</div>').join('')+'</section>'+
    '<p class="mnote">'+listings+' issuer pages and '+(monitored.length-listings)+' original files monitored · <button data-tab="Sources" class="sourceLink">Check coverage</button></p>'
 }
 function repeat(i,n){
  return '<button data-repeat="'+n+'" class="repeatRow"><span><b>'+esc(i.buyer)+'</b><small>'+esc(i.label)+'</small></span><span>'+i.orders+' orders<small>'+i.days+' dates</small></span><span>Last order<small>'+day(i.last)+'</small></span><span>›</span></button>'
 }
 function list(){
  return '<div class="marketIntro"><b>'+groups.length+' product families</b><p>'+total.toLocaleString('en-US')+' source rows in the latest samples. Groups can overlap. A match identifies a category to check, not an eligible bid.</p></div>'+
   '<section class="sheet"><div class="marketRow marketHead"><span>Product family</span><span>Buying units</span><span>Records¹</span><span>Ends in 180 days</span><span>In pipeline²</span><span></span></div>'+
   groups.map((g,i)=>'<button class="marketRow" data-family="'+i+'"><span><b>'+esc(g.name)+'</b><small>'+(g.notices?'Listed notice dates to check':g.repeats?'Orders on multiple dates':g.nextEnd?'Next listed end · '+day(g.nextEnd):g.examples&&!g.events?'Historical reference only':'Check specifications')+'</small></span>'+
   [g.buyers,g.events,g.ends,g.projects.length].map((n,j)=>'<span><b>'+n+'</b><small>'+['Buyers','Records','Ends soon','Pipeline'][j]+'</small></span>').join('')+'<span class="marketArrow">›</span></button>').join('')+'</section>'+
   '<p class="mnote">¹ Distinct source, buyer and event combinations. A buying unit may be a department. Record types include purchases, awards, contracts and notices. Multiple orders can be releases under one contract.<br>² Includes archived records. No match changes a pipeline decision.</p>'
 }
 function access(){
  return '<div class="marketIntro"><b>Vendor registration and quote invitations</b><p>Use the agency’s current instructions. Registration and eligibility must be verified separately for each event.</p></div>'+guidePanel+'<section class="sheet">'+routes.map(r=>'<div class="marketItem"><div><b>'+esc(r.name)+'</b><p>'+esc(r.action)+'</p></div>'+link(r.href,'Official route')+'</div>').join('')+'</section>'
 }
 function docs(){
  return '<h2 class="marketSection">Public document checks</h2><p class="mnote">Selected issuer pages are checked hourly for changed links and text. Three original files rotate each hour. Unlisted attachments and gated portals need separate review.</p>'+
   (!watch?'<p>Monitor unavailable.</p>':!monitored.length?'<p>Awaiting an eligible file check.</p>':'<section class="sheet">'+monitored.map(x=>'<div class="marketItem"><div><a href="#'+esc(x.id)+'">'+esc(x.id)+'</a> · '+link(x.url,x.kind==='listing'?'Issuer page':x.url.split('/').pop().slice(0,65))+(x.added?.length?'<p>New paths · '+esc(x.added.join(', '))+'</p>':'')+(x.removed?.length?'<p>Removed · '+esc(x.removed.join(', '))+'</p>':'')+'<small>Last attempt '+stamp(x.attempted)+'</small></div><b>'+esc(x.changed?'Changed · review required':x.failed?'Unable to verify':stale(x)?'Awaiting check':x.kind==='listing'?'Listing checked':'File checked')+'</b></div>').join('')+'</section>')
 }
 function directory(){
  if(!boards)return '<p class="watchAlert">Expanded directory unavailable</p>'
  const ordered=boards.slice().sort((a,b)=>Number(a.status==='updated')-Number(b.status==='updated')||b.matches-a.matches||a.name.localeCompare(b.name))
  const live=boards.filter(b=>b.refreshed===b.pages).length
  return '<h2 class="marketSection">Rotating listings · '+boards.length+'</h2><p class="mnote">'+live+' fully refreshed by the worker. Remaining boards show the latest successful sample. Page totals can include duplicates.</p><details class="queueDrop"><summary>Browse all boards and check times</summary>'+
    ordered.map(b=>'<div class="marketItem"><div><b>'+esc(b.name)+'</b><p>'+b.read+' rows · '+b.matches+' product matches'+(b.limited?' · limited listing':'')+'</p><small>'+stamp(b.checked)+'</small></div><div class="feedStatus"><b>'+esc(b.status==='updated'?(b.refreshed===b.pages?'Updated':'Initial sample'):b.status)+'</b>'+link(b.url,'Source')+(b.scopeSource?'<br>'+link(b.scopeSource,'County bidding guidance'):'')+'</div></div>').join('')+'</details>'
 }
 function health(){
  return '<div class="marketIntro"><b>Collection status</b><p>Six core notice feeds check hourly. BidAuthor checks hourly. Bonfire, JAGGAER, other boards and product searches rotate every eight hours. Order, award and contract sources check twice daily. Federal awards also have a daily backup if the direct worker request fails. A failed refresh keeps the last validated sample. Initial data comes from the deployment snapshot.</p></div>'+
   guidePanel+directory()+'<h2 class="marketSection">Core feeds and historical data</h2><section class="sheet">'+sources.map(s=>'<div class="marketItem"><div><b>'+esc(s.name)+'</b><p>'+esc(s.kind)+' · '+s.read.toLocaleString('en-US')+' rows'+(s.limited?' in a capped sample':'')+' · '+s.matched+' matches</p><small>Last valid data '+stamp(s.checked)+' · Last worker attempt '+stamp(s.attempted)+'</small></div><div class="feedStatus"><b class="'+(['updated','initial','backup'].includes(s.status)?'':'warning')+'">'+esc(({initial:'Initial sample',backup:'Daily backup',offline:'Storage unavailable',updated:'Updated',failed:'Check failed',stale:'Stale'})[s.status])+'</b>'+(s.reason?'<small>Worker · '+esc(s.reason)+'</small>':'')+link(s.href,'Source')+'</div></div>').join('')+'</section><h2 class="marketSection">Milwaukee competition labels</h2><p>Across '+sum('awards')+' awarded entries, '+sum('one')+' end with “Only Bidder” and '+sum('singleCompliant')+' with “Only Complying Bidder.” Other labels remain separate. This includes all categories.</p>'+docs()
 }
 function detail(g){
  const links=projects.filter(p=>g.projects.includes(p.id))
  const refs=historical.filter(h=>h.name===g.name)
  return '<button class="marketBack" data-tab="Products">← All products</button><h2 class="familyTitle">'+esc(g.name)+'</h2><p>'+g.buyers+' buying units · '+g.events+' records · '+g.ends+' contract ends in the next 180 days</p>'+
   (links.length?'<h2 class="marketSection">Related pipeline records</h2><div class="marketChips">'+links.map(p=>'<a href="#'+esc(p.id)+'">'+esc(p.id+' · '+p.agency)+'<small>'+esc(p.stage)+'</small></a>').join('')+'</div>':'')+
   (refs.length?'<h2 class="marketSection">Bid tabulations</h2><section class="sheet">'+refs.map(h=>'<div class="marketItem"><div><b>'+esc(h.agency)+' · '+h.year+'</b><p>'+esc(h.detail)+'</p></div>'+link(h.href,h.id)+'</div>').join('')+'</section>':'')+
   '<div class="marketSub"><h2>Source records</h2><select aria-label="Filter source records" id="mkind">'+filters.map(t=>'<option '+(t===view?'selected':'')+'>'+t+'</option>').join('')+'</select></div><div id="mrows" aria-live="polite"><p>Checking sources…</p></div>'
 }
 async function renderRows(g,t){
  const host=root.querySelector('#mrows')
  if(!details.size)for(const s of sources.filter(f=>f.key!=='prices'))details.set(s.key,load(s.key).catch(()=>null))
  const feeds=await Promise.all(details.values())
  if(!root.isConnected||ticket!==t)return
  const rows=feeds.filter(Boolean).flatMap(s=>s.items.filter(i=>i.groups.includes(g.name)).map(i=>({...i,source:s.name,href:i.href||s.href,stale:!['initial','updated','backup'].includes(s.status)||sources.find(x=>x.key===s.key)?.hash!==s.hash})))
  const upcoming=i=>i.kind==='Contract'&&i.until>=data.today&&i.until<=data.horizon
  const sort=i=>i.kind==='Solicitation'&&i.due>=data.today?0:upcoming(i)?1:2
  const filtered=rows.filter(i=>view===filters[0]||view===filters[1]&&upcoming(i)||view===filters[2]&&i.kind==='Purchase'||view===filters[3]&&['Notice','Intent','Solicitation','Rebid'].includes(i.kind)||view===filters[4]&&i.kind==='Award')
  .sort((a,b)=>sort(a)-sort(b)||(sort(a)<2?(a.due||a.until).localeCompare(b.due||b.until):(b.posted||'').localeCompare(a.posted||'')))
  host.innerHTML=(feeds.some(s=>!s)?'<p class="warning">Partial results. Refresh to retry missing feeds.</p>':'')+
   '<p class="mnote">Lines may share an order. Dates and option windows need confirmation. A contract end does not establish a rebid.</p>'+
   (filtered.length?'<section class="sheet">'+filtered.map(i=>{
    const related=i.source==='South Carolina'?projects.find(p=>p.code===i.id&&(p.agency===i.buyer||({'USC Columbia':'University of South Carolina','SC SFAA':'State Fiscal Accountability Authority'})[p.agency]===i.buyer)):null
    const extra=[i.kind,i.label,i.freight,i.method,i.signal,i.posted?day(i.posted):'',i.due?'Listed due '+day(i.due):'',i.until?'Listed end '+day(i.until):'',i.option?'Extension field '+day(i.option):'',i.unit&&i.unitPrice?'$'+i.unitPrice+' per '+i.unit+(i.qty?' × '+i.qty:''):'',i.code?'Code '+i.code:''].filter(Boolean).join(' · ')
    return '<div class="marketItem"><div><small>'+esc(i.source)+(i.stale?' · Recheck source':'')+'</small><b>'+esc(i.buyer)+'</b><p>'+esc(extra)+'</p>'+(related?'<a href="#'+esc(related.id)+'">'+esc(related.id+' · '+related.stage)+'</a>':'')+'</div>'+link(i.href,i.id)+'</div>'
   }).join('')+'</section>':'<p>No matching lines in this sample.</p>')
 }
 root.onclick=e=>{
  const match=e.target.closest('[data-repeat]')
  if(match){
   const pick=data.review.repeated[Number(match.dataset.repeat)]
   buyer=pick.buyer;buyerProduct=pick.label;tab='Price targets';family='';draw();window.scrollTo(0,0);return
  }
  const b=e.target.closest('[data-tab],[data-family]')
  if(!b)return
  buyer='';buyerProduct='';tab=b.dataset.tab||'Products';family=groups[Number(b.dataset.family)]?.name||'';view=filters[0];draw();window.scrollTo(0,0)
 }
 root.onchange=e=>{if(e.target.id==='mkind'){view=e.target.value;renderRows(groups.find(g=>g.name===family),++ticket)}}
 draw()
}
