import {pricePlan} from './targets.js'
const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[k])
const link=(href,label)=>/^https:\/\//.test(href)?'<a class="sourceLink" href="'+esc(href)+'" rel="noopener noreferrer" target="_blank">'+esc(label)+'</a>':esc(label)
const day=s=>s?new Date(s.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}):'Unknown'
const stamp=s=>s?new Date(s).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET':'Pending'
async function load(key=''){
 const r=await fetch('/api/markets'+(key?'/'+key:''),{cache:'no-store'})
 if(!r.ok)throw Error('Unavailable')
 return r.json()
}
let tab='Products',family='',view='All records'
const filters=['All records','Contract ends','Purchases','Notices','Awards']
export async function mount(root,projects){
 const [data,watch]=await Promise.all([load(),fetch('/api/market-watch').then(r=>r.ok?r.json():null).catch(()=>null)])
 const monitored=watch?.records||[]
 const changed=monitored.filter(x=>x.changed)
 const alert=changed.length?'<p class="watchAlert">Document changes require review · '+changed.map(x=>'<a href="#'+esc(x.id)+'">'+esc(x.id)+'</a>').join(' · ')+'</p>':''
 if(!root.isConnected)return
 const {groups,sources,historical,routes}=data
 const total=sources.filter(s=>s.key!=='prices').reduce((n,s)=>n+s.read,0)
 const count=sources.filter(s=>['failed','offline','stale'].includes(s.status)).length
 const initialized=sources.filter(s=>['updated','backup'].includes(s.status)).length
 const assisted=sources.filter(s=>s.status==='backup').length
 const mke=sources.filter(s=>s.key.startsWith('mke'))
 const sum=key=>mke.reduce((n,s)=>n+s[key],0)
 const details=new Map()
 let ticket=0
 const tabs=['Products','Price targets','Buyer access','Sources']
 const intro='<div class="title"><div><h1>Market research</h1><div class="subtle">Public purchasing history and notice matches · Verify each source before acting</div></div><a class="btn" href="/estimate" target="_blank" rel="noopener">Cost calculator</a></div>'
 function draw(){
  const g=groups.find(x=>x.name===family)
  ticket++
  root.innerHTML=intro+alert+'<div class="marketTabs">'+tabs.map(t=>'<button data-tab="'+t+'" aria-pressed="'+(t===tab)+'">'+t+'</button>').join('')+'<button class="health" data-tab="Sources">'+(count?count+' feeds need attention':assisted?'Daily backup in use':initialized===sources.length?'All feeds checked':initialized+' of '+sources.length+' scheduled checks complete')+'</button></div>'+
  (tab==='Products'?(g?detail(g):list()):tab==='Sources'?health():tab==='Price targets'?'<div id="priceList"><p>Loading prices…</p></div>':access())
  if(tab==='Price targets')pricing(++ticket)
  if(g&&tab==='Products')renderRows(g,++ticket)
 }
 async function pricing(t){
  const priceFeed=await load('prices').catch(()=>null)
  if(!root.isConnected||ticket!==t)return
  const sample=[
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
   '<div class="marketSub"><label for="priceFilter">Product family</label><select id="priceFilter"><option value="">All families</option>'+groups.map(g=>'<option>'+esc(g)+'</option>').join('')+'</select></div>'+
   (!priceFeed||!['updated','initial'].includes(priceFeed.status)?'<p class="warning">Austin pricing refresh unavailable. Verify dates and originals.</p>':'')+
   '<div id="priceRows"></div>'
  const filter=host.querySelector('#priceFilter')
  function paint(){
   const shown=sample.filter(i=>!filter.value||i.groups.includes(filter.value))
   host.querySelector('#priceRows').innerHTML='<p class="mnote">'+shown.length+' reference lines · Public orders and bid tables, including older records. No open order is implied.</p><section class="sheet">'+shown.map(i=>{
    const plan=pricePlan(i.unitPrice)
    const scenario='/estimate#ref='+encodeURIComponent(i.unitPrice)
    return '<div class="marketItem bench"><div class="productName"><small>'+esc(i.city||'Austin')+' · '+day(i.posted)+' · '+link(i.href,i.id)+'</small><b>'+esc(i.label||i.groups.join(', '))+'</b><p>'+esc(i.qty)+' × '+esc(i.unit)+(i.code?' · Code '+esc(i.code):'')+'</p></div><div class="benchPrices"><span><small>Reference</small>$'+esc(i.unitPrice)+'</span><span><small>Target sale</small>$'+plan.sale.toFixed(2)+'</span><span><small>Max cost</small><b>$'+plan.cost.toFixed(2)+'</b></span></div><a class="sourceLink" rel="noopener" href="'+scenario+'" target="_blank">Model cost</a></div>'
   }).join('')+'</section>'
  }
  filter.onchange=paint
  paint()
 }
 function list(){
  return '<div class="marketIntro"><b>'+groups.length+' product families</b><p>'+total.toLocaleString('en-US')+' source rows in the latest samples. Groups can overlap. A match identifies a category to check, not an eligible bid.</p></div>'+
   '<section class="sheet"><div class="marketRow marketHead"><span>Product family</span><span>Buying units</span><span>Records¹</span><span>Ends in 180 days</span><span>In pipeline²</span><span></span></div>'+
   groups.map((g,i)=>'<button class="marketRow" data-family="'+i+'"><span><b>'+esc(g.name)+'</b><small>'+(g.notices?'Listed notice dates to check':g.repeats?'Orders on multiple dates':g.nextEnd?'Next listed end · '+day(g.nextEnd):g.examples&&!g.events?'Historical reference only':'Check specifications')+'</small></span>'+
   [g.buyers,g.events,g.ends,g.projects.length].map((n,j)=>'<span><b>'+n+'</b><small>'+['Buyers','Records','Ends soon','Pipeline'][j]+'</small></span>').join('')+'<span class="marketArrow">›</span></button>').join('')+'</section>'+
   '<p class="mnote">¹ Distinct source, buyer and event combinations. A buying unit may be a department. Record types include purchases, awards, contracts and notices. Multiple orders can be releases under one contract.<br>² Includes archived records. No match changes a pipeline decision.</p>'
 }
 function access(){
  return '<div class="marketIntro"><b>Vendor registration and quote invitations</b><p>Use the agency’s current instructions. Registration and eligibility must be verified separately for each event.</p></div><section class="sheet">'+routes.map(r=>'<div class="marketItem"><div><b>'+esc(r.name)+'</b><p>'+esc(r.action)+'</p></div>'+link(r.href,'Official route')+'</div>').join('')+'</section>'
 }
 function docs(){
  return '<h2 class="marketSection">Public document checks</h2><p class="mnote">Up to three selected files per hour. A matching checksum cannot detect a new attachment or a portal amendment. The full review remains separate.</p>'+
   (!watch?'<p>Monitor unavailable.</p>':!monitored.length?'<p>Awaiting an eligible file check.</p>':'<section class="sheet">'+monitored.map(x=>'<div class="marketItem"><div><a href="#'+esc(x.id)+'">'+esc(x.id)+'</a> · '+link(x.url,'Original file')+'<small>Last attempt '+stamp(x.attempted)+'</small></div><b>'+esc(x.changed?'Changed · review required':x.failed?'Unable to verify':x.checked?'Hash recorded':'Queued')+'</b></div>').join('')+'</section>')
 }
 function health(){
  return '<div class="marketIntro"><b>Collection status</b><p>New York City and South Carolina check hourly. Other sources check twice daily. Federal awards also have a daily backup if the direct worker request fails. A failed refresh keeps the last validated sample. Initial data comes from the deployment snapshot.</p></div>'+
   '<section class="sheet">'+sources.map(s=>'<div class="marketItem"><div><b>'+esc(s.name)+'</b><p>'+esc(s.kind)+' · '+s.read.toLocaleString('en-US')+' rows'+(s.limited?' in a capped sample':'')+' · '+s.matched+' matches</p><small>Last valid data '+stamp(s.checked)+' · Last worker attempt '+stamp(s.attempted)+'</small></div><div class="feedStatus"><b class="'+(['updated','initial','backup'].includes(s.status)?'':'warning')+'">'+esc(({initial:'Initial sample',backup:'Daily backup',offline:'Storage unavailable',updated:'Updated',failed:'Check failed',stale:'Stale'})[s.status])+'</b>'+(s.reason?'<small>Worker · '+esc(s.reason)+'</small>':'')+link(s.href,'Source')+'</div></div>').join('')+'</section><h2 class="marketSection">Milwaukee competition labels</h2><p>Across '+sum('awards')+' awarded entries, '+sum('one')+' end with “Only Bidder” and '+sum('singleCompliant')+' with “Only Complying Bidder.” Other labels remain separate. This includes all categories.</p>'+docs()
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
    const extra=[i.kind,i.label,i.method,i.signal,i.posted?day(i.posted):'',i.due?'Listed due '+day(i.due):'',i.until?'Listed end '+day(i.until):'',i.option?'Extension field '+day(i.option):'',i.unit&&i.unitPrice?'$'+i.unitPrice+' per '+i.unit+(i.qty?' × '+i.qty:''):'',i.code?'Code '+i.code:''].filter(Boolean).join(' · ')
    return '<div class="marketItem"><div><small>'+esc(i.source)+(i.stale?' · Recheck source':'')+'</small><b>'+esc(i.buyer)+'</b><p>'+esc(extra)+'</p>'+(related?'<a href="#'+esc(related.id)+'">'+esc(related.id+' · '+related.stage)+'</a>':'')+'</div>'+link(i.href,i.id)+'</div>'
   }).join('')+'</section>':'<p>No matching lines in this sample.</p>')
 }
 root.onclick=e=>{
  const b=e.target.closest('[data-tab],[data-family]')
  if(!b)return
  tab=b.dataset.tab||'Products';family=groups[Number(b.dataset.family)]?.name||'';view=filters[0];draw();window.scrollTo(0,0)
 }
 root.onchange=e=>{if(e.target.id==='mkind'){view=e.target.value;renderRows(groups.find(g=>g.name===family),++ticket)}}
 draw()
}
