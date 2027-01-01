import {supplyTerms,laundryTumbler,chemicalInputs} from './supply-terms.js'
import {bonfireDetail,statusAlert} from './notice-key.js'
import {iowaDetail,impacs} from './iowa.js'
import {prepare,comparisonAge} from './trades.js'
import {esbdLink as detail,esbdTime,parkedScreens} from './esbd-dates.js'
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const size=25
const unique=a=>[...new Set(a.filter(Boolean))].sort()
const fmt=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
// Use the same literal evidence for the directory and its CSV. Never
// pair a time from one page with a day or filter from another.
// Only a literal SmartBuy detail can become an additional link.
const reviewOrder=(a,b)=>a.page-b.page||a.id.localeCompare(b.id)||a.buyer.localeCompare(b.buyer)||
 String(a.href||'').localeCompare(b.href||'')
function reviewText(row,html){
 if(!row.texasReview)return ''
 // With several notices, a shared card title no longer identifies
 // which page reported it. Only repeat titles scoped by prepare().
 const multiple=row.texasReview.filter(r=>r.changeOrder).length>1
 const routes=new Map()
 return [...row.texasReview].sort(reviewOrder).map(r=>{
  const href=(r.changeOrder||r.statusNotice)&&detail(r.href)&&r.href
  const line=['ESBD p. '+r.page,r.id,r.buyer,(r.due||'Unknown day')+(r.clock?' '+r.clock+' (verify zone)':''),
   r.changeOrder&&'Change order notice',r.statusNotice&&'Verify issuer status',!r.clock&&'Time unavailable',r.outside&&'Outside filter',r.stale&&'Stale',r.timeConflict&&'Conflicting times',
   (r.unlinked||(r.changeOrder||r.statusNotice)&&!href)&&'No detail link',
   r.statusTitle!==row.label&&r.statusTitle!==r.changeTitle&&r.statusTitle,
   (multiple||r.changeTitle!==row.label)&&r.changeTitle,
   r.productTitle&&'Import match · '+r.productTitle,
   ...(r.products||[]).map(p=>'ESBD p. '+p.page+' · '+p.due+(p.clock?' '+p.clock+' (verify zone)':' · Time unavailable')+
    ' · Import match · '+p.label)].filter(Boolean).join(' · ')
  if(!html)return href?line+' · '+href:line
  if(!href)return esc(line)
  if(href===row.url)return esc(line)+' · Title link'
  if(routes.has(href))return esc(line)+' · Same link as p. '+esc(routes.get(href))
  routes.set(href,r.page)
  return esc(line)+' · <a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+(r.changeOrder?'Change':'Status')+' notice p. '+esc(r.page)+' ↗</a>'
 }).join(' / ')
}
export const texasSummary=row=>reviewText(row,false)
export const texasReviewHTML=row=>reviewText(row,true)
export function issuerNoticeHTML(r){
 if(r.screenPeers?.length)return '<small>Other screens · '+r.screenPeers.map(id=>'<a href="#'+esc(id)+'">'+esc(id)+'</a>').join(', ')+'</small>'
 if(r.impacs&&r.state==='IA'&&iowaDetail(r.url)&&!r.project&&!r.stale&&!r.removed)
  return '<small><a href="'+impacs+'" target="_blank" rel="noopener noreferrer">Iowa IMPACS ↗</a> · Match by bid number and verify the receipt deadline.</small>'
 // The county can replace a packet at a different media URL. Preserve
 // the listed file as evidence and offer the current table separately.
 if(r.state==='KS'&&r.buyer==='Sedgwick County, KS · Purchasing'&&
    /^https:\/\/www\.sedgwickcounty\.org\/media\/[1-9]\d{0,8}\/(\d\d-\d{4})_ada(?:pdf\.pdf|\.(?:pdf|docx))$/.exec(r.url)?.[1]===r.id&&r.id)
  return '<small><a href="https://www.sedgwickcounty.org/finance/purchasing/current-bids-and-proposals/" target="_blank" rel="noopener noreferrer">Check current county requests ↗</a> · '+
   (r.removed||r.stale?'The linked file may have been replaced.':'Verify the file and any addenda by request number.')+'</small>'
 if(!/^https:\/\/napervilleparks\.org\/news\/[A-Za-z0-9_-]{3,75}$/.test(r.issuerNotice)||!Number.isFinite(Date.parse(r.issuerChecked)))return ''
 return '<small><a href="'+esc(r.issuerNotice)+'" target="_blank" rel="noopener noreferrer">'+esc(r.issuerBuyer)+' notice ↗</a> · Checked '+esc(fmt.format(new Date(r.issuerChecked)))+' · Verify the index deadline</small>'
}
// Exact SmartBuy paths are case sensitive. Match only a title link
// or a change link exposed in the same review. A shared link may
// identify several cards and never establishes ownership or a date.
export function noticeSearch(value){
 if(value.length>2048)return ()=>false
 // Combine exact links and text on the same card so a buyer or
 // subject can narrow a shared route. Never normalize a link as text.
 const links=[],words=[]
 for(const term of value.trim().split(/\s+/)){
  if(detail(term))links.push(term)
  else if(/^https?:\/\/www\.txsmartbuy\.gov\//i.test(term))return ()=>false
  else words.push(term.toLowerCase().replace(/\bpainters?\b/g,'painting'))
 }
 return r=>links.every(url=>r.url===url||r.texasReview?.some(x=>(x.changeOrder||x.statusNotice)&&x.href===url))&&
  words.every(w=>r.search.includes(w))
}
// Screen directory titles independently of the narrower import flag.
export function supplyLead(r){
 // Retained county changes are searchable evidence only.
 if(r.localChange&&r.stale)return false
 if(!['Other trade','Import match'].includes(r.status))return false
 // Use the same page-scoped subjects as search. A generic amendment
 // can hide a product title. Never scan buyer aliases, unrelated links
 // or the raw register, and apply exclusions to each title separately.
 const matches=(title,fit=false)=>{
  if(!title||laundryTumbler(title)||chemicalInputs(title))return false
  if(/\b(?:citric acid|collection, transportation|lead wool|blanket material|uniform program management|rental services|laundry services|dry cleaning services)\b/i.test(title))return false
  // NYC uses PQL LABEL as a field name on prequalification lists.
  title=title.replace(/^\s*PQL\s+LABEL\s*:\s*/i,'')
  return fit||supplyTerms(title).length>0||/\b(?:bags?|cartons?|packaging|can liners?|bin liners?|paper supplies|instructional and paper|paper towels?|cooling towels?|napkins?|gloves?|decals?|labels?|lanyards?|drinkware|mugs?|tumblers?|bottles?|cutlery|disposable cups?|wipes|notebooks?|stickers?|patches|medals?|plastic containers?|embroidered apparel|sweatshirts?|hoodies?|polo shirts?|socks|hygiene kits?)\b/i.test(title)
 }
 if(matches(r.label,r.status==='Import match'))return true
 return r.phase==='Verify date'&&!!r.texasReview?.some(x=>
  matches(x.changeTitle)||matches(x.productTitle)||x.products?.some(p=>matches(p.label)))
}
// Compare against the saved import flag. This never predicts whether
// a separate work task exists on another source.
const extraTitles='Title matches only'
const boardLeads='Board leads'
// Untagged feeds include state registers and local boards. This is a
// shortcut for fresh listings, never verification of issuer or packet.
const boardPlatforms=new Set([undefined,'Bonfire','IonWave','JAGGAER'])
export function matchesStatus(row,status){
 if(['County notices','County gaps','County supplies'].includes(status))return !!row.county&&
  row.stale===false&&!row.removed&&['Open','Due today'].includes(row.phase)&&
  (status!=='County gaps'||row.countyRoute==='gap')&&
  (status!=='County supplies'||!row.project&&supplyLead(row))
 if(status===boardLeads)return boardPlatforms.has(row.platform)&&row.stale===false&&
  !row.removed&&!row.project&&Number.isFinite(Date.parse(row.checked))&&/^https:\/\//i.test(row.url)&&supplyLead(row)
 if(status===extraTitles)return row.status==='Other trade'&&supplyLead(row)
 return status==='Supply leads'?supplyLead(row):status==='All decisions'||row.status===status
}
function leadNote(r){
 if(r.id==='SRC0000278'&&r.state==='SC'&&r.due==='2027-01-12'&&/egg stock cartons/i.test(r.label))
  return '2×6 foam cartons · one farm · SCPro login · verify quantity, origin and delivery · est. 2–5 h'
 if(r.id==='2141952'&&r.state==='NY'&&r.due==='2027-01-14'&&/cooking bags/i.test(r.label))
  return 'Hot-fill bags · verify model, volume, origin and delivery · est. 3–7 h'
 return ''
}
const printedTime=r=>esbdTime(r.esbdTime)?r.esbdTime+' (verify zone)':''
// This is the register's first missing UTC day, not an issuer
// cancellation or the date of the latest successful refresh.
export function noticeCSV(results){
 const cell=v=>'"'+String(v??'').replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""')+'"'
 const fields=['id','label','buyer','state','tags','due','phase','status','source','checked','url','reportedDates']
 if(results.some(r=>r.issuerNotice))fields.push('issuerBuyer','issuerNotice','issuerChecked')
 if(results.some(r=>r.dateComparison))fields.push('dateComparison')
 if(results.some(r=>r.websNotice))fields.push('websNotice')
 if(results.some(r=>r.responseTime))fields.push('responseTime')
 if(results.some(printedTime))fields.push('esbdTime')
 if(results.some(r=>r.reportedTimes))fields.push('reportedTimes')
 if(results.some(r=>r.texasReview))fields.push('texasReview')
 if(results.some(r=>r.localChange))fields.push('localChange')
 if(results.some(r=>r.indexHistoryGap))fields.push('indexHistoryGap')
 if(results.some(r=>r.removed))fields.push('missingSinceUTC')
 return [fields.join(','),...results.map(r=>fields.map(k=>cell(k==='esbdTime'?printedTime(r):k==='missingSinceUTC'?r.removed:k==='texasReview'?texasSummary(r):k==='reportedDates'?r[k]?.map(d=>d||'Unknown').join(' / '):r[k])).join(','))].join('\r\n')
}
// Compare only, after normal deduplication. A secondary listing can
// repeat both the board's current day (hidden as a mirror) and an
// earlier day (still visible). Neither listing establishes an extension.
const compareDays='Compare listed dates'
const comparisonKey=(state,id)=>JSON.stringify([state,id])
// Input is already filtered and sorted by close. Keep the earliest
// remaining comparison first, with its other dates beside it in CSV too.
export function groupComparisons(rows){
 const groups=new Map()
 for(const r of rows){
  const key=comparisonKey(r.state,r.id)
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(r)
 }
 return [...groups.values()].flat()
}
export function directoryRows(data,now=new Date()){
 // Keep the raw directory and decision audit one-to-one. Only group
 // parked cards in the display, and keep every revision searchable.
 const screens=parkedScreens(data.tracker)
 const rows=prepare(data,now).filter(r=>{
  const other=screens.get(r.project)
  if(!other||r.status!=='Screened out')return true
  if(other.groupedUnder)return false
  r.screenPeers=other.screenPeers
  r.search+=' '+other.screenPeers.join(' ').toLowerCase()
  return true
 })
 const open=r=>!r.stale&&!r.project&&['Open','Due today'].includes(r.phase)
 const groups=new Map()
 const valid=d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
 for(const r of rows){
  const board=r.platform==='Bonfire'&&bonfireDetail(r.url)
  if(!(board||r.platform==='GovernmentContracts.us')||!open(r)||!valid(r.due)||!supplyLead(r)||
     !/^[A-Z]{2}$/.test(r.state)||r.state==='US'||!/^[- A-Za-z0-9.#/]{5,60}$/.test(r.id)||
     r.id.replace(/\D/g,'').length<5||/^(?:GC|BA)-/.test(r.id)||statusAlert(r.label))continue
  const k=comparisonKey(r.state,r.id)
  // Never fall back to index-only advice for a known board. A code
  // alone is insufficient: require the literal title and number.
  if(!board&&(groups.has(k)||!r.label.endsWith(' ('+r.id+')')))continue
  groups.set(k,{board:board?r:null,title:board?r.label+' ('+r.id+')':r.label,
   days:new Map(),links:new Map(),peers:[]})
 }
 if(!groups.size)return rows
 for(const b of data.blocks){
  const board=b.platform==='Bonfire'
  const index=b.platform==='GovernmentContracts.us'
  const age=+now-Date.parse(b.checked)
  const current=b.stale===false&&b.initial===false&&b.omitted===0&&!b.historyGap&&age>=0&&age<=comparisonAge(b)
  for(const [id,label,buyer,due,href,,gone,posted,,state=b.state] of b.rows){
   const g=groups.get(comparisonKey(state,id))
   if(!g||gone)continue
   const r=g.board
   if(!index){
    if(!r){g.ambiguous=true;continue}
    if(!board)continue
    if(href!==r.url||buyer!==r.buyer||label!==r.label||due!==r.due)g.ambiguous=true
    else if(current&&b.checked===r.checked&&b.name===r.source)
     g.confirmed=true
    continue
   }
   if(!r&&label!==g.title)g.ambiguous=true
   if(!current||label!==g.title||!/^.+ · verify issuer$/.test(buyer)||
      !/^https:\/\/www\.governmentcontracts\.us\/government-contracts\/opportunity-details\/[1-9]\d*\.htm$/.test(href)||
      !valid(posted)||!valid(due)||posted>due||posted>b.checked.slice(0,10))continue
   if(g.buyer&&g.buyer!==buyer||g.links.has(href)&&g.links.get(href)!==due)g.ambiguous=true
   g.buyer=buyer
   g.links.set(href,due)
   if(!g.days.has(due))g.days.set(due,new Set())
   g.days.get(due).add(JSON.stringify([href,b.name,b.checked]))
  }
 }
 for(const r of rows){
  if(!open(r)||r.platform!=='GovernmentContracts.us')continue
  const g=groups.get(comparisonKey(r.state,r.id))
  if(!g||g.ambiguous||g.board&&(!g.confirmed||!g.days.has(g.board.due)||r.due===g.board.due)||
     r.buyer!==g.buyer||r.label!==g.title||!g.board&&!supplyLead(r)||
     !g.days.get(r.due)?.has(JSON.stringify([r.url,r.source,r.checked])))continue
  g.peers.push(r)
 }
 for(const {board,peers} of groups.values())if(peers.length){
  const days=unique(peers.map(r=>r.due))
  if(!board){
   if(days.length>1)for(const r of peers)r.dateComparison='Index listings with this code and title show '+
    days.join(', ')+'. Verify the buyer and deadline with the issuer.'
   continue
  }
  const message='Bonfire lists '+board.due+'. The index also lists '+days.join(', ')+
   ' for this code and title. Verify the buyer and deadline.'
  for(const r of [board,...peers])r.dateComparison=message
 }
 return rows
}

export async function mount(root){
 if(!document.querySelector('link[href="/directory.css"]')){
  const style=document.createElement('link')
  style.rel='stylesheet'
  style.href='/directory.css'
  document.head.append(style)
 }
 const response=await fetch('/api/directory')
 if(!response.ok)throw Error()
 const data=await response.json()
 if(!root.isConnected)return
 let rows=directoryRows(data)
 const params=new URLSearchParams(location.hash.split('?')[1])
 const choices={platform:['All platforms',...unique(data.blocks.map(b=>b.platform))],trade:['All trades',...unique(rows.flatMap(r=>r.tags))],state:['All states',...unique([...data.blocks,...rows].map(r=>r.state))],when:['Open','Verify date',compareDays,'ESBD time conflicts','History','All dates'],status:['All decisions','Supply leads','County notices','County gaps','County supplies',boardLeads,extraTitles,'Passed','No bid','Screened out','Tracked','Import match','Other trade']}
 const historyGap=data.blocks.some(b=>b.historyGap)
 const omitted=data.blocks.reduce((n,b)=>n+(b.omitted||0),0)
 root.innerHTML=`<div class="title"><div><h1>Contract directory</h1><p><span id="dirHealth"></span></p></div><button class="btn" id="csv">Export CSV</button></div>
 <form class="filters"><input type="search" name="q" aria-label="Search notices" placeholder="Title, buyer, bid # or ESBD link" maxlength="2049">
 ${Object.entries(choices).map(([k,a])=>'<select name="'+k+'" aria-label="'+k+'">'+a.map(v=>'<option>'+esc(v)+'</option>').join('')+'</select>').join('')}</form>
 <div class="shortcuts"><button>Supply leads</button><button>County supplies</button><button>${boardLeads}</button><button>Import matches</button><button>${compareDays}</button><button>Verify date</button><button>Tracked</button><button>Passed</button><button>Reset</button></div>
 <p class="mnote">Supply leads are title matches, not reviewed bids. Indexes may repeat buyer notices. Combine an exact ESBD link with a buyer or keyword to narrow matching cards. Trade tags use listing titles. Check exact deadlines and amendments with the buyer. History includes expired and removed listings for up to 30 days plus tracked projects. Some sources show a sample.${omitted?' '+omitted+' entries over storage limits.':''}${historyGap?' Earlier BidAuthor history is incomplete.':''}${data.decisions?'':' Decision log unavailable.'}</p>
 <div id="dirCount" aria-live="polite"></div><div id="dirList"></div><div class="shortcuts"><button id="prev">Previous</button><button id="next">Next</button></div>`
 const el=s=>root.querySelector(s),form=el('form'),controls=form.elements
 for(const [k,v] of params)if(k==='q'||(Object.hasOwn(choices,k)&&choices[k].includes(v)))controls.namedItem(k).value=v.slice(0,2049)
 let page=0,results=[]
 function health(){
  const states=unique(data.blocks.map(b=>b.state).filter(s=>s&&s!=='US')).length
  const stale=data.blocks.filter(b=>b.stale).length
  el('#dirHealth').textContent=(data.sources?data.sources+' sources · ':'')+states+' states represented · Partial coverage'+(stale?' · '+stale+' stale pages':'')
 }
 health()
 function draw(){
  const start=page*size
  el('#prev').disabled=!page
  el('#next').disabled=start+size>=results.length
  el('#csv').disabled=!results.length
  el('#dirCount').textContent=results.length?(start+1)+'–'+Math.min(start+size,results.length)+' of '+results.length.toLocaleString()+' notices':'No results. Try All dates or clear a filter.'
  if(controls.status.value.startsWith('County ')){
   const count=route=>new Set(results.filter(r=>r.countyRoute===route).map(r=>r.county)).size
   el('#dirCount').textContent+=' · '+new Set(results.map(r=>r.county)).size+' county areas · '+count('gap')+' without a direct feed. Shared listings are leads only. Verify buyer and deadline.'
  }
  if(controls.status.value===boardLeads)
   el('#dirCount').textContent+=' · Supply leads from current listings outside GovernmentContracts.us and BidAuthor. Verify the buyer and deadline.'
  if(results.length&&controls.status.value===extraTitles)
   el('#dirCount').textContent+=' · These titles matched supply terms outside the saved import filter. Other sources may list the same purchase.'
  el('#dirList').innerHTML=results.slice(start,start+size).map(r=>{
   const dates=r.reportedDates?.map(d=>d||'Unknown').join(' / ')
   const times=r.responseTime?' · '+r.responseTime:r.reportedTimes?' · '+r.reportedTimes.join(' / ')+' (verify zone)':printedTime(r)?' · '+printedTime(r):''
   const review=texasReviewHTML(r)
   const title=esc(r.label)
   const orderTitle=r.texasReview?.some(x=>x.changeOrder&&x.href===r.url)
   const link=(!orderTitle||detail(r.url))&&/^https:\/\//i.test(r.url)?'<a href="'+esc(r.url)+'" target="_blank" rel="noopener noreferrer">'+title+' ↗</a>':title
   return `<article><div><b>${esc((dates||r.due||'Undated')+times)}</b><small>${r.phase}</small>${r.localChange?'<small>'+esc(r.localChange)+'</small>':''}${r.removed?'<small>Missing from sample since '+esc(r.removed)+' UTC</small>':''}</div><div><strong>${link}</strong>${issuerNoticeHTML(r)}${r.websNotice?'<small>'+esc(r.websNotice)+'</small>':''}<small>${esc([r.buyer,r.state,r.id].filter(Boolean).join(' · '))}</small><span>${esc(r.tags.join(' · '))}</span>${leadNote(r)?'<small>'+esc(leadNote(r))+'</small>':''}${r.dateComparison?'<small class="comparison">'+esc(r.dateComparison)+'</small>':''}${review?'<small>'+review+'</small>':''}</div><div><b>${r.status}</b> ${r.project?'<a href="#'+esc(r.project)+'">'+esc(r.project)+'</a>':''}<small>${r.indexHistoryGap?'Index history incomplete · ':''}${r.countyRoute==='direct'?'County board · ':r.countyRoute==='gap'?'Shared · no direct feed · ':r.countyRoute==='shared'?'Shared · ':''}${esc(r.source)}${r.checked?' · '+(r.stale?'Stale · ':'')+'Checked '+fmt.format(new Date(r.checked)):''}</small></div></article>`
  }).join('')
 }
 function filter(){
  const f=Object.fromEntries(new FormData(form)),url=new URLSearchParams()
  for(const [k,v] of Object.entries(f))if(v&&v!==choices[k]?.[0])url.set(k,v.slice(0,2049))
  history.replaceState(null,'','#Directory'+(url.size?'?'+url:''))
  const matches=noticeSearch(f.q)
  const inWindow=r=>{
   if(f.when==='Open')return ['Open','Due today'].includes(r.phase)
   if(f.when===compareDays)return !!r.dateComparison
   if(f.when==='History')return ['Expired','Removed'].includes(r.phase)
   if(f.when==='ESBD time conflicts')return r.texasReview?.some(c=>c.timeConflict)
   return f.when==='All dates'||f.when===r.phase
  }
  results=rows.filter(r=>(f.platform==='All platforms'||f.platform===r.platform)&&(f.trade==='All trades'||r.tags.includes(f.trade))&&(f.state==='All states'||r.state===f.state)&&
   matchesStatus(r,f.status)&&inWindow(r)&&matches(r))
  results.sort((a,b)=>f.when==='History'?(b.removed||b.due||'').localeCompare(a.removed||a.due||''):(a.due||'z').localeCompare(b.due||'z'))
  if(f.status==='Supply leads'||f.status===extraTitles)results.sort((a,b)=>Number(!!a.stale)-Number(!!b.stale))
  if(f.when===compareDays)results=groupComparisons(results)
  page=0
  draw()
 }
 form.onsubmit=e=>e.preventDefault()
 form.oninput=filter
 el('.shortcuts').onclick=e=>{
  if(!e.target.matches('button'))return
  const v=e.target.textContent
  if(v===compareDays){form.reset();controls.when.value=v;filter();return}
  if(v==='Verify date'){
   controls.when.value=v
   filter()
   return
  }
  form.reset()
  if(v==='Passed'){controls.status.value=v;controls.when.value='All dates'}
  else if(v!=='Reset')controls.status.value=v==='Import matches'?'Import match':v
  filter()
 }
 for(const [id,delta] of [['#prev',-1],['#next',1]])el(id).onclick=()=>{page+=delta;draw();el('#dirCount').scrollIntoView({block:'center'})}
 el('#csv').onclick=()=>{
  const csv=noticeCSV(results)
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv'}))
  a.download='easy-supply-notices.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),3000)
 }
 filter()
 let loaded=Date.now()
 const timer=setInterval(async()=>{
  if(!root.isConnected)return clearInterval(timer)
  if(!document.hidden){
   if(Date.now()-loaded>=3600000){try{const res=await fetch('/api/directory');if(res.ok){const next=await res.json();if(next.blocks&&next.decisions===data.decisions){Object.assign(data,next);health();loaded=Date.now()}}}catch{} if(!root.isConnected)return clearInterval(timer)}
   rows=directoryRows(data);const prior=page;filter();page=Math.min(prior,Math.max(0,Math.ceil(results.length/size)-1));draw()}
 },60000)
}
