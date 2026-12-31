import {samples} from './samples.js'
function sampleLabel(p){
 const s=samples(p)
 return '<small class="sampleFlag '+s.status+'">'+esc(s.label)+'</small>'
}
function samplePanel(p){
 const s=samples(p)
 return '<aside class="samplePanel">'+sampleLabel(p)+'<div>'+esc(s.note)+'</div><small>'+esc(s.ref)+'</small></aside>'
}
import {sourcing,compare,baseline} from './sourcing.js'
import icons from './icons.js'
import {beforeCutoff,cutoffClock,easternCutoff,expiredBid} from './cutoff.js'
const snapshot=window.PREVIEW
const $=s=>document.querySelector(s), app=$('#app'),modal=$('#modal')
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const ic=(name,n=17)=>`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icons[name]}</svg>`
// Shared decisions. No uploads, free text, personal details or buyer actions.
const validText=x=>typeof x==='string'&&x.trim().length>0
function eligible(p){
 const r=p.review
 return ['Research hold','Active review'].includes(p.stage)&&!p.relatedProjects?.length&&!p.parked&&!p.blocker&&!p.uncertain&&p.due&&
 r?.complete===true&&r.viable===true&&r.version===p.revision&&
 [p.revision,p.route,p.basis,r.exclusions,r.delivery,r.terms,r.value,r.volume,r.evidence].every(validText)
}

let enabled=false,ledger=new Map(),synced=false
const choice=p=>{
 const c=ledger.get(p.id)
 return eligible(p)&&c&&c.revision===p.revision?c.choice:''
}
const lane=p=>p.relatedProjects?.length?'Research':p.parked?'Parked':p.blocker?'Blockers':!eligible(p)||!beforeCutoff(p.due)?'Research':choice(p)==='pass'?'Passed':['draft','produce'].includes(choice(p))?'Production':'Decide'
const badge=p=>working(p)&&sourcing(p).timing.startsWith('No-go')?'<span class="pill tone7">No-go · rush</span>':choice(p)==='draft'&&!expiredBid(p)?'<span class="pill tone3">Bid draft · verify source</span>':choice(p)==='pass'?'<span class="pill tone7">Passed</span>':expiredBid(p)?'<span class="pill tone7">Expired</span>':['Research hold','Active review'].includes(p.stage)?'<span class="pill '+({Blockers:'tone3',Decide:'tone1',Production:'tone2',Passed:'tone7'}[lane(p)]||'tone0')+'">'+({Decide:'Your call',Blockers:'Needs input',Production:'Bid production'}[lane(p)]||lane(p))+'</span>':dot(p)
async function choices(){
 if(snapshot)return
 try{
  const d=await json('/api/decisions')
  const changed=JSON.stringify([...ledger.values()])!==JSON.stringify(d.choices)||enabled!==d.enabled||!synced
  ledger=new Map(d.choices.map(c=>[c.id,c]));enabled=d.enabled;synced=true
  if(changed&&state.version&&!modal.open)render()
 }catch{
  synced=false;enabled=false
  if(state.version&&!modal.open)render()
 }
}
async function post(body){
 const r=await fetch('/api/decisions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 if(r.status===409){
  const {reason}=await r.json().catch(()=>({}))
  const messages={revision:'Refresh and check the current revision and cutoff.',sequence:'Someone updated this decision. Review the latest choice.',changed:'The issuer listing or document changed. Review the latest version.',unverified:'Source verification is pending. Check the issuer before production.',retryProduction:'The source check updated. Try Bid production again.'}
  throw Object.assign(Error(messages[reason]||'Refresh and review the latest decision.'),{reason})
 }
 if(!r.ok)throw Error('Could not save. Refresh and retry.')
 return r.json()
}
function decision(p){
 if(expiredBid(p))return ''
 if(p.relatedProjects?.length)return section('Duplicate event review',
  '<p>Decisions are paused while the records for this event are reconciled. Compare '+
  p.relatedProjects.map(id=>'<a href="#'+esc(id)+'">'+esc(id)+'</a>').join(', ')+'.</p>')
 if(!working(p)&&choice(p)!=='pass')return ''
 if(p.parked)return section('Parked','<p>No current action.</p>')
 if(p.blocker)return section('Access needed','<h3>'+esc(p.blocker)+'</h3><p>In our Easy Supply chat, mention '+esc(p.id)+' and confirm portal access or attach the public, blank bid documents. Keep passwords and private data out of chat.</p><button class="btn primary" data-do="sub" data-v="Files &amp; links">Open source links</button>')
 if(!['Research hold','Active review'].includes(p.stage))return ''
 if(!eligible(p)||!beforeCutoff(p.due))return section('Research in progress','<p>No decision needed until sources and requirements are verified.</p>')
 const c=choice(p),r=p.id==='ES-071'&&sourcing(p).origin==='Conditional Buy America'?{...p.review,exclusions:p.review.exclusions.replace('required past-contract count or Buy America requirement','or required past-contract count')+' '+sourcing(p).quote}:p.review
 return section('Decision · '+esc(p.revision),'<details><summary>Full terms and evidence</summary><dl>'+[['Base value',r.value],['Value basis',p.basis],['Submission',p.route],['Order pattern',r.volume],['Exclusions & preferences',r.exclusions],['Delivery & samples',r.delivery],['Major terms',r.terms],['Evidence',r.evidence]].map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></details><p>'+(c==='draft'?'In bid production as a draft. Check the issuer and amendments before confirming production.':c==='produce'?'Selected for private bid preparation.':c==='pass'?'Passed.': 'Review terms before choosing.')+' No submission or contact.</p>'+
 (!synced||!enabled?'<p>Decisions unavailable. Refresh to retry.</p>':c==='produce'||c==='pass'?'<button class="btn" data-do="vote" data-v="reset">Reopen decision</button>':'<div class="buttons"><button class="btn primary" data-do="vote" data-v="produce">Bid production</button><button class="btn" data-do="vote" data-v="pass">Pass</button></div>'))
}
let intent
async function control(btn){
 const k=btn.dataset.do
 if(k==='vote'){
  const p=get()
  if(!p||!enabled||!eligible(p)||!synced)return
  const v=btn.dataset.v
  intent={id:p.id,revision:p.revision,version:state.version,previous:ledger.get(p.id)?.sequence||0,choice:v}
  modal.innerHTML='<h2>'+({pass:'Pass on this opportunity?',produce:'Move to bid production?',reset:'Reopen this decision?'})[v]+'</h2><p>'+esc(p.agency)+' · '+esc(p.name)+' · '+esc(p.code)+'</p><p>This saves the decision and changes the public status. No messages, purchases or submissions.</p><div class="buttons"><button class="btn primary" data-do="confirm">Confirm</button><button class="btn" data-do="close">Cancel</button></div>'
  modal.showModal();return
 }
 if(k==='confirm'&&intent){
  const body=intent;intent=null;btn.disabled=true
  try{const c=await post(body);ledger.set(c.id,c);toast('Decision saved')}
  catch(e){
   if(e.reason==='listingDenied'&&body.choice==='produce'&&modal.open&&!intent&&get()?.id===body.id){
    intent={...body,choice:'draft'}
    modal.innerHTML='<h2>Start a bid draft?</h2><p>'+esc(body.id)+' · The issuer blocked the automatic check (HTTP 403). We could not verify the latest amendments.</p><p>You can move this to Bid production as a draft. Source verification will stay open. Nothing will be submitted.</p><div class="buttons"><button class="btn primary" data-do="confirm">Start bid draft</button><button class="btn" data-do="close">Cancel</button></div>'
    return
   }
   toast(e.message)
  }
  modal.close();render();await choices()
 }
}

const production=p=>!p.relatedProjects?.length&&working(p)&&!p.blocker&&!p.parked&&(lane(p)==='Production'||['Sourcing','Preparing'].includes(p.stage))
const stages=['Research hold','Active review','Sourcing','Preparing','Submitted','Won','Lost','No bid','Screened out','RFI only','Canceled','Do not pursue','Expired']
const viewStage=p=>expiredBid(p)&&choice(p)!=='pass'?'Expired':p.stage
const closed=p=>['Won','Lost','No bid','Screened out','RFI only','Canceled','Archived duplicate'].includes(p.stage)||choice(p)==='pass'||expiredBid(p), working=p=>!closed(p)&&p.stage!=='Submitted'
const dates=d=>new Date(d.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
const now=()=>new Date().toLocaleString('sv-SE',{timeZone:'America/New_York'}).replace(' ','T')
const delta=d=>Math.round((Date.parse(d.slice(0,10))-Date.parse(now().slice(0,10)))/86400000)
const deadline=(p,long=false)=>!p.due?'Unconfirmed':easternCutoff(p.due)===null?'Verify Eastern cutoff':`${dates(p.due)}${long?', '+p.due.slice(0,4):''} · ${p.strict?'before ':''}${cutoffClock(p.due)}${long?' ET':''}${p.uncertain?' *':''}`
const dueSoon=p=>working(p)&&!p.parked&&p.due&&beforeCutoff(p.due)&&delta(p.due)<=7
const dot=p=>`<span class="pill tone${p.stage==='Expired'||p.stage==='Do not pursue'?7:stages.indexOf(p.stage)}">${esc(p.stage)}</span>`
const dueBadge=p=>p.due&&working(p)?`<span class="time ${delta(p.due)<8?'hot':''}">${easternCutoff(p.due)===null?'Verify cutoff':!beforeCutoff(p.due)?'Past cutoff':delta(p.due)===0?'Today':delta(p.due)===1?'Tomorrow':delta(p.due)+' days'}</span>`:''
const state={records:[],who:'',q:'',sort:'Priority',tab:'Open',st:'',mode:'list',sub:'Overview'}
let back='',timer,lastArchiveSignature=''
function toast(msg){$('#toast').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('#toast').textContent='',3900)}
const eventRows=()=>state.records.filter(p=>!p.groupedUnder)
function get(){return state.records.find(r=>r.id===location.hash.slice(1))}
function opts(a,v){return a.map(x=>`<option ${x===v?'selected':''}>${esc(x)}</option>`).join('')}
function go(hash){if(location.hash==='#'+hash)render();else location.hash=hash}
let fetching,refreshed=0,etag
const pending=new Map()
async function json(path){
 const isIndex=path==='/api/index'
 const r=await fetch(path,isIndex&&etag?{headers:{'If-None-Match':etag}}:{})
 if(isIndex&&r.status===304&&etag)return null
 if(!r.ok||!r.headers.get('content-type')?.includes('json'))throw Error('Could not refresh. Please retry.')
 const value=await r.json()
 if(isIndex)etag=r.headers.get('etag')
 return value
}
async function load(){
 if(snapshot){Object.assign(state,snapshot);render();return}
 if(fetching)return fetching
 fetching=json('/api/index').then(data=>{
  const changed=data && (data.version!==state.version || data.records.some((p,i)=>p.rank!==state.records[i]?.rank))
  if(changed)Object.assign(state,data)
  if(changed||!refreshed)render()
  refreshed=Date.now()
 }).finally(()=>{fetching=null})
 return fetching
}
function lazyProject(p){
 const version=state.version
 const key=version+':'+p.id
 if(!pending.has(key)){
  const waiting=json('/api/projects/'+encodeURIComponent(p.id)).then(async data=>{
   if(data.version!==version){await load();if(state.version===version)throw Error('Reload to get the latest project.');return}
   if(data.record.id!==p.id)throw Error('Project mismatch')
   Object.assign(p,data.record)
   if(get()===p)render()
  }).catch(err=>{
   if(get()===p)app.querySelector('main').innerHTML='<p>'+esc(err.message)+'</p><button class="btn" data-do="retry">Retry</button>'
  }).finally(()=>pending.delete(key))
  pending.set(key,waiting)
 }
 return '<div class="title"><h1>'+esc(p.name)+'</h1></div><p role="status">Loading project…</p>'
}
if(!snapshot){
 const refresh=()=>{if(!document.hidden && Date.now()-refreshed>55000 && state.version)load().catch(()=>toast('Refresh failed. Showing last loaded data.'))}
 document.addEventListener('visibilitychange',refresh)
 window.addEventListener('online',refresh)
 setInterval(()=>{refresh();if(!document.hidden){choices();if(!modal.open&&archiveSignature()!==lastArchiveSignature)render()}},60000);choices()
}
function top(){return `<header><div class="wrap"><button class="brand" data-do="home"><span class="logo"><svg viewBox="0 0 34 34" fill="none"><path fill="currentColor" d="M3 9 17 2l14 7-14 7zM3 13l14 7 14-7v5l-14 7-14-7zm0 9 14 7 14-7v4l-14 7-14-7z"/></svg></span>Easy Supply</button><nav>${[['Pipeline','layers'],['Deadlines','calendar-days'],['Files','files'],...(!snapshot?[['Markets','search'],['Directory','layout-grid']]:[])].map(([label,i])=>`<button data-do="nav" data-v="${label}" class="${(get()||!location.hash?'Pipeline':location.hash.slice(1).split('?')[0])===label?'on':''}">${ic(i)}${label}</button>`).join('')}</nav><span class="right"></span></div></header>`}
const archiveSignature=()=>state.records.filter(p=>expiredBid(p)).map(p=>p.id).join('|')
function render(){
 lastArchiveSignature=archiveSignature()
 let p=get(),view=location.hash.slice(1)
 if(!snapshot&&view.split('?')[0]==='Directory'){
  app.innerHTML=top()+'<main class="wrap" id="directory"><p role="status">Loading contract directory…</p></main>'
  const root=$('#directory')
  import('./directory.js').then(m=>m.mount(root,state.records)).catch(()=>{root.innerHTML='<h2>Could not load contract directory</h2><button class="btn" data-do="nav" data-v="Directory">Try again</button>'})
  return
 }
 if(!snapshot&&view.split('?')[0]==='Markets'){
  app.innerHTML=top()+'<main class="wrap" id="markets"><p role="status">Loading market records…</p></main>'
  const root=$('#markets')
  import('./markets.js').then(m=>m.mount(root,state.records)).catch(()=>{root.innerHTML='<h2>Could not load market records</h2><button class="btn" data-do="nav" data-v="Markets">Try again</button>'})
  return
 }
 app.innerHTML=top()+'<main class="wrap">'+(p?(p.files?project(p):lazyProject(p)):view==='Deadlines'?agenda():view==='Files'?filesPage():home())+'</main>'
 if($('#results'))results()
 const scan=$('#nationwide')
 if(scan)import('./nationwide.js').then(m=>m.mount(scan)).catch(()=>{scan.textContent='Scan unavailable. Reload to retry.'})
}
function sharedNeeds(records){
 const sets=new Map()
 for(const p of records.filter(p=>working(p)&&lane(p)==='Blockers')){
  const key=[[/Hempstead C8[01]/i,'Blank packets and addenda'],[/KPN line-item/i,'Line-item schedules and terms'],
    [/approved Pasadena eBid/i,'Portal approval and attachments'],[/five distinct government customers/i,'Government customer references']]
    .find(([rx])=>rx.test(p.blocker))?.[1]
  if(!key)continue
  const k=p.agency+'|'+key
  if(!sets.has(k))sets.set(k,{agency:p.agency,key,items:[]})
  sets.get(k).items.push(p)
 }
 const groups=[...sets.values()].filter(s=>s.items.length>1)
 if(!groups.length)return ''
 const sort=(a,b)=>(a.due||'9999').localeCompare(b.due||'9999')
 for(const s of groups)s.items.sort(sort)
 groups.sort((a,b)=>sort(a.items[0],b.items[0]))
 return '<section class="common"><h2>Shared requests</h2><p>'+groups.length+' groups cover '+groups.reduce((n,s)=>n+s.items.length,0)+' bids. Gather common evidence once and verify each event separately.</p>'+
 groups.map(s=>'<details><summary><span>'+esc(s.agency)+' · '+esc(s.key)+'</span><small>First bid due '+esc(dates(s.items[0].due))+'</small></summary>'+
 s.items.map(p=>'<p><a href="#'+esc(p.id)+'">'+esc(p.id+' · '+p.name)+'</a> · '+esc(p.blocker)+'</p>').join('')+'</details>').join('')+'</section>'
}
function bulkWatch(archive=false){
 if(snapshot||(!archive&&now()>='2026-12-30T14:00'))return ''
 return `<section class="sheet"><a class="event" href="/nc-bags/">${ic('folder-open',24)}<div>North Carolina · 1.35 million drawstring bags estimated<small>Research · Samples only upon request (5 calendar days) · Exact-model references required · Dec 30, 2026 at 2 pm ET</small></div><span>Bid + addendum →</span></a></section>`
}
function supplyDetails(p){
 const t=sourcing(p)
 return section('Sourcing & delivery',`<div class="buttons"><span class="pill tone3">${esc(t.origin)}</span><span class="pill ${t.stop?'tone7':'tone1'}">${esc(t.timing)}</span></div>
 <p>${esc(t.quote)}</p><dl><dt>Buyer window</dt><dd>${esc(t.window)}</dd><dt>Planning basis</dt><dd>${baseline} calendar days from order to receipt, including shipping</dd>
 <dt>Evidence</dt><dd>${esc(t.ref)}${p.revision?' · '+esc(p.revision):''}</dd></dl>
 <p>${esc(t.note||'Confirm release size, transit, customs and final delivery with the supplier.')}</p>
 ${p.review?.delivery?'<p>'+esc(p.review.delivery)+'</p>':''}
 <details class="supplyCalc"><summary>Check a factory quote</summary><p>Enter calendar days for one route. These estimates stay on this page.</p>
 <div class="leadInputs">${['Proofs & approvals','Production','Freight & customs','Final delivery & buffer'].map(label=>'<label>'+label+'<input type="number" inputmode="numeric" min="0" max="999" placeholder="Days" data-lead></label>').join('')}</div>
 <p role="status" id="leadResult">${esc(compare(t,[]))}</p></details>`)
}
document.addEventListener('input',e=>{
 if(e.target.hasAttribute('data-lead')&&get()){
  $('#leadResult').textContent=compare(sourcing(get()),Array.from(document.querySelectorAll('[data-lead]'),el=>el.value))
 }
})
function supplyList(rows){
 return '<div class="supplyRows">'+rows.map(p=>{
  const t=sourcing(p)
  return `<a href="#${esc(p.id)}"><span><b>${esc(p.id)} · ${esc(p.name)}</b><small>Bid due ${esc(p.due?dates(p.due):'unconfirmed')}</small>${sampleLabel(p)}</span><span>${esc(t.origin)}<small>${esc(t.window)}</small></span><strong>${esc(t.timing)}</strong></a>`
 }).join('')+'</div>'
}

// Screening estimates, not approvals. Discard on any revision or code change.
// Combined person-hours for sourcing, forms, sample coordination and final checks.
const quickFacts={
'010':['RFB-660-2700000217',8,16,'','VSS · catalog terms and eligibility'],
'013':['18651 Add. 3',12,22,'$1.49M/yr prior pool','eBid · samples and price workbook'],
'015':['General 2027',6,14,'','Registration · missing schedule'],
'016':['Art 2027',6,14,'','Registration · missing schedule'],
'017':['2026-12-18-QA-20b1059d',8,16,'','Licensing and partner approval'],
'018':['2026-12-21-R01',5,8,'$14,966 modeled','PIEE · origin certificate and proof'],
'019':['notice 668879',5,12,'','Sealed · confirm 15-item rule'],
'020':['2026-11-30-R01',10,20,'','Fitting partner and experience'],
'021':['MC81-01077-5447',6,10,'75k/yr est. · $ unknown','Sealed · sample, notary, room receipt'],
'022':['RFB-2191-27',7,14,'','BidNet · sealed bid and workbook'],
'025':['OSC27-1 provisional',8,16,'','Bonfire · 12 documents to verify'],
'028':['000900000089432',2,6,'','Email · missing specs and quantity'],
'029':['27–28 title',6,14,'','Sealed · BidNet packet needed'],
'030':['2611-350-436',6,14,'>$50k/yr district estimate','IonWave · six attachments to check'],
'031':['EQ-27-01501-2042 Add. 1',6,14,'','Euna · verify intent deadline'],
'032':['547-10-22-26',8,16,'','Sealed · release schedule missing'],
'033':['27R-010LM',6,14,'','Vendor approval and attachments'],
'034':['MAIN2729',8,16,'','Confirm fee and activation'],
'036':['27R-011LM',6,14,'','Vendor approval and attachments'],
'045':['27038',10,20,'','OpenGov · local fittings'],
'050':['2026-12-16-R01',5,9,'$43,680 modeled','Sealed · separate sample delivery',43680],
'055':['2026-12-18-A1',1,3,'$3,080 modeled','PHLContracts · stock and photos',3080],
'056':['2026-12-20-R01',10,18,'$325k ceiling','Sealed + USB · sample and experience'],
'057':['2026-12-20-R01',4,8,'$55k prior award','Sealed · depot replenishment'],
'063':['2026-12-20-R01',2,4,'$6,732 modeled','PHLContracts · security hardware',6732],
'073':['2026-12-20-R01',6,12,'','Invitation · size conflict and samples'],
'083':['2026-12-21-R01',8,16,'$112,200 modeled · line 1','Sealed · 72 inside delivery sites',112200],
'084':['2026-12-18-A1',6,12,'$81,470 modeled · headsets','Sealed · seven lines unpriced',81470],
'085':['2026-12-21-R01',8,16,'','IonWave · inside delivery and stock'],
'086':['2026-12-21-R01',4,8,'$39,930 modeled','Sealed · rush releases',39930],
'087':['2026-12-21-R01',3,6,'$20k scenario cap','Electronic · tariff breakdown'],
'088':['2026-12-21-R01',10,16,'$77,862 modeled · all lines','IonWave · 65 samples on 13-line plan',77862]
}
function glance(p){
 const k=p.id.slice(3),x=quickFacts[k],t=sourcing(p)
 const exact=x&&!p.relatedProjects?.length&&x[0]===(p.revision||p.code)&&(!p.review||p.review.version===p.revision)
 const [,lo,hi,value,risk,sale]=exact?x:[]
 const origin=exact&&k==='018'?'Domestic / qualifying rules':t.origin==='Overseas partners permitted'?'Overseas partners · verify country':t.origin
 const delivery=exact&&k==='018'?'≤37 days from close · ≥23 short':t.stop?'No-go · '+t.window:t.days?t.window+(t.gap>0?' · '+t.gap+' short':''):t.window==='Delivery window unconfirmed'?'Delivery unknown':t.window
 const hours=lo?lo+'–'+hi+' h': 'Hours unknown'
 const friction=risk|| (p.blocker?'Access needed':'Verify requirements')
 return {lo,sale:exact&&k==='018'?14966:sale,hours,value:value||'Value unknown',origin,delivery,friction}
}
function nutshell(p){
 const g=glance(p)
 return section('At a glance','<dl>'+[['Value',g.value+' · not guaranteed'],['Bid prep',g.hours+' · estimated team time, excluding waits'],['Manufacturing',g.origin],['Delivery',g.delivery],['Main hurdle',g.friction],['Still needed',p.blocker||p.action||'Check current forms and terms']].map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>')
}
function home(){
 const a=eventRows(),n=f=>a.filter(f).length
 const metrics=[['Open','Open opportunities',n(working),'layers'],['Blockers','Your blockers',n(p=>working(p)&&lane(p)==='Blockers'),'circle-dashed'],['Decide','Ready to decide',n(p=>working(p)&&lane(p)==='Decide'),'circle-dot'],['Production','Bid production',n(production),'files']]
 return `<div class="title"><div><h1>Bid pipeline</h1><div class="subtle">${a.length} opportunities · All times Eastern</div></div><div class="buttons"><span class="snapshot">${ic('calendar-days',16)}${esc(state.asOf)} · v${esc(state.version)}</span>${snapshot?'':'<button class="btn small" data-do="refresh" aria-label="Refresh snapshot">'+ic('refresh-cw')+'</button>'}</div></div>
 ${snapshot?'':'<section id="nationwide" aria-label="Nationwide procurement"></section>'}
 <div class="stats">${metrics.map(([tab,label,count,icon],i)=>`<button class="stat s${i} ${state.tab===tab?'active':''}" data-do="tab" data-v="${tab}"><span class="symbol">${ic(icon,20)}</span><span><b>${count}</b>${label}</span></button>`).join('')}</div>
 <p class="guide">${!snapshot&&!synced?'Checking decision service · use Refresh if unavailable.':({Sourcing:'Manufacturing origin and delivery are separate checks. Local stock can include imported goods.',Blockers:'Open a project for source links. Confirm access or attach public documents in our Easy Supply chat.',Decide:'Check origin and fulfillment before choosing. Open one to review terms, then choose Bid production or Pass.',Production:'Private preparation only. No bids have been submitted by selecting this step.'}[state.tab]||'Estimated team hours · 60-day delivery plan · no guaranteed sales.')} ${!snapshot&&state.tab==='Open'?'<a href="#Directory?status=Supply+leads">Browse supply leads →</a>':''}</p>
 ${state.tab==='Blockers'?sharedNeeds(a):''}
 ${state.tab==='Open'?bulkWatch():''}
 <section class="sheet"><div class="toolbar"><div class="tabs">${[['Open',n(working)],['Sourcing',n(working)],['Due soon',n(dueSoon)],['All',a.length],['Submitted',n(p=>p.stage==='Submitted')],['Archive',n(closed)]].map(([k,v])=>`<button data-do="tab" data-v="${k}" class="${k===state.tab?'selected':''}">${k}<small>${v}</small></button>`).join('')}</div>
 <div class="tools"><label class="search">${ic('search')}<input id="query" type="search" placeholder="Search bids…" aria-label="Search bids" value="${esc(state.q)}"></label>
 <label class="choice">${ic('arrow-up-down')}<select aria-label="Sort opportunities" id="sort">${opts(['Priority','Least work','Modeled value','Samples','Due date','Next step','Size basis','Agency','Stage'],state.sort)}</select></label>
 <button class="btn" aria-label="Filter by stage" data-do="filter">${ic('list-filter')}</button>
 <button class="btn" data-do="mode" aria-label="Switch to ${state.mode==='list'?'board':'list'}">${ic(state.mode==='list'?'columns-3':'rows-3')}</button></div></div><div id="results"></div></section><footer>Register v${esc(state.version)} &nbsp; / &nbsp; * Verify deadline &nbsp; / &nbsp; Rank is review order, not bid approval.</footer>`
}
const sizes=['Annual pool','Partial comparison','Prior benchmark','Other']
const comparators={'Least work':p=>String(glance(p).lo||99).padStart(2,'0'),'Modeled value':p=>String(1e9-(glance(p).sale||0)).padStart(10,'0'),'Samples':p=>samples(p).order,'Size basis':p=>String(sizes.indexOf(p.comparison||'Other')),'Due date':p=>p.due||'Z','Next step':p=>p.next||p.due||'Z','Agency':p=>p.agency,'Stage':p=>viewStage(p)}
function results(){
 const f={Blockers:p=>working(p)&&lane(p)==='Blockers',Decide:p=>working(p)&&lane(p)==='Decide',Production:production,Sourcing:working,Open:working,'Due soon':dueSoon,Archive:closed,All:()=>true}
 const a=eventRows().filter(p=>(f[state.tab]||((x)=>viewStage(x)===state.tab))(p)&&(!state.st||state.st===viewStage(p))&&[p.agency,p.name,viewStage(p),p.stage,p.code,p.owner,p.action,p.blocker,p.basis,p.detail,p.id,...Object.values(glance(p)),samples(p).label,sourcing(p).origin,sourcing(p).timing,sourcing(p).window,...(p.relatedProjects||[]),...(p.screenPeers||[]),...(p.archivedProjects||[])].join(' ').toLowerCase().includes(state.q.trim().toLowerCase()))
 const by=comparators[state.sort]
 a.sort((p,q)=>(by?by(p).localeCompare(by(q)):(p.rank||1e5)-(q.rank||1e5))||(p.due||'Z').localeCompare(q.due||'Z'))
 const marked=state.st||!['All','Open','Archive','Submitted'].includes(state.tab)
 let html=marked||state.q?`<div class="reset">${a.length} results · ${esc(state.st||state.tab)}<button data-do="reset">Clear filters ${ic('x',14)}</button></div>`:''
 if(state.sort==='Modeled value')html+='<div class="reset">Scenarios only. Partial lines are labeled. Pools, ceilings and unknowns sort last.</div>'
 if(state.sort==='Samples')html+='<div class="reset">Physical samples at submission · No bid sample found means none identified in the reviewed documents. Verify any new buyer instructions.</div>'
 if(state.sort==='Size basis')html+='<div class="reset">Annual pools first, then partial comparisons, historical benchmarks and other records. No guaranteed order values.</div>'
 if(!a.length)html+='<div class="empty">No opportunities in this view. <button data-do="reset">Show all</button></div>'
 else if(state.tab==='Sourcing')html+='<div class="reset">60 days from order to receipt. Open a bid to check a faster quote. Unconfirmed origin requires review.</div>'+supplyList(a)
 else if(state.mode==='list')html+=`<div class="grid labels"><span>Rank</span><span>Opportunity</span><span>Stage</span><span>${state.sort==='Size basis'?'Value basis':state.sort==='Next step'?'Next action':'Value · effort · hurdle'}</span><span>Deadline · ET</span><span></span></div>`+a.map(p=>row(p)).join('')
 else html+='<div class="board">'+stages.filter(s=>a.some(p=>viewStage(p)===s)).map(s=>`<div>${dot({stage:s})}${a.filter(p=>viewStage(p)===s).map(p=>row(p,true)).join('')}</div>`).join('')+'</div>'
 $('#results').innerHTML=html
}
const nextAction=p=>expiredBid(p)?'Expired · archived; no current action.':p.relatedProjects?.length?'Reconcile duplicate event records before proceeding.':p.action
function row(p,mini=false){
 if(working(p)&&state.sort!=='Size basis'&&state.sort!=='Next step'){
  const g=glance(p)
  return `<a class="grid row ${mini?'mini':''}" href="#${esc(p.id)}"><span class="rank ${p.rank?'ranked':''}">${p.rank||'–'}</span><div class="name"><b>${esc(p.name)}</b><small>${esc(p.id)} · ${esc(p.agency)}</small><small>${esc(g.origin)}</small></div>${badge(p)}<div class="todo"><b>${esc(g.value)} · ${esc(g.hours)}</b><small>${esc(g.delivery)}</small><small>${esc(g.friction)}</small></div><div class="when">${deadline(p)}${dueBadge(p)}${sampleLabel(p)}</div>${ic('chevron-right')}</a>`
 }
 return `<a class="grid row ${mini?'mini':''}" href="#${p.id}"><span class="rank ${p.rank?'ranked':''}">${p.rank||'–'}</span><div class="name"><b>${esc(p.name)}</b><small>${esc(p.id)} · ${esc(p.agency)}</small>${sampleLabel(p)}</div>${badge(p)}<div class="todo">${esc(state.sort==='Size basis'?p.basis||'Unpriced':choice(p)==='pass'?'Passed':expiredBid(p)?nextAction(p):choice(p)==='produce'?'Private preparation selected':p.blocker||nextAction(p)||'Set next action')}${state.sort==='Size basis'?'<small>'+esc(p.comparison||'Other')+'</small>':'<small>'+esc(p.review?.value||p.basis||'Unpriced')+'</small>'}</div><div class="when">${deadline(p)}${dueBadge(p)}</div>${ic('chevron-right')}</a>`
}

const section=(title,body,extra='')=>`<section class="box"><div class="heading"><h2>${title}</h2>${extra}</div>${body}</section>`
const external=(url,inner)=>`<a class="resource" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${inner}${ic('arrow-up-right')}</a>`
const local=p=>p.local?' · '+esc(p.local):''
const sourceLines=(a,v)=>a.map(([num,s])=>`<article><small>Register v${v} · line ${num}</small>${esc(s)}</article>`).join('')
function packet(p){
 const docs=p.files.filter(f=>(f.revision||f.sourceCopy) && f.revision===(p.revision||'') && f.path.startsWith('/files/'+p.id+'/'))
 if(!docs.length||snapshot)return ''
 const group=(title,items)=>items.length?section(title,items.map(f=>{
  const url=esc(f.path),name=esc(f.name)
  return '<div class="resource">'+ic('file-text',21)+'<a target="_blank" rel="noopener noreferrer" href="'+url+'"><strong>'+name+'</strong><small>'+esc(f.path.split('.').pop().toUpperCase())+' · '+Math.ceil(f.size/1024)+' KB</small></a><a class="btn" style="margin-left:auto" download href="'+url+'" aria-label="Download '+name+'">Download</a></div>'
 }).join('')):''
 return group('Bid documents',docs.filter(f=>!f.sourceCopy))+group('Buyer documents · saved copies',docs.filter(f=>f.sourceCopy))
}
function resources(p){
 let thumbs='',files=''
 for(const f of p.files){
  const path=snapshot?packed[f.path]:f.path
  let content=ic('file-text',21)+'<div>'+esc(f.name)+'<small>'+(f.pages?f.pages+' pp · ':'')+Math.ceil(f.size/1024)+' KB'+'</small></div>'
  files+=path?(/\.(xlsx|docx)$/i.test(f.path)?external(path,content).replace('<a ', '<a download="'+esc(f.path.split('/').pop())+'" '):external(path,content)):'<div class="resource">'+content+'</div>'
  for(let img of (f.images||(/\.(jpe?g|png|webp)$/i.test(f.path)?[f]:[]))){
    thumbs+=`<a href="${esc(img.path)}" target="_blank" rel="noopener" class="pic"><img loading="lazy" alt="${esc(img.name)}" src="${esc(img.path)}"><small>${esc(img.name)}</small></a>`
  }
 }
 const sources=[...p.links,...(p.externalDocuments||[]).map(f=>({name:f.name+' · Issuer link only',url:f.url}))]
 const links=sources.map(l=>external(l.url,ic('link-2')+'<div>'+esc(l.name)+'<small>'+esc(new URL(l.url).hostname)+(l.unavailable?' · Earlier link unavailable':'')+'</small></div>')).join('')
 return `<div class="columns"><div>${section('Documents · '+p.files.length,files||'<p>No local documents. Check source links.</p>')}${thumbs?section('Images & exhibits','<div class="pics">'+thumbs+'</div>'):''}</div>${section('Source links · '+sources.length,links||'<p>No source linked.</p>')}</div>`
}
function historyLinks(p){
 if(p.screenPeers?.length)return section('Other screens for this posting',
  '<p>'+p.screenPeers.map(id=>'<a href="#'+esc(id)+'">'+esc(id)+'</a>').join(', ')+'. Each record keeps its own evidence.</p>')
 const ids=p.archiveOf?[p.archiveOf]:p.archivedProjects
 if(!ids?.length)return ''
 const links=ids.map(id=>'<a href="#'+esc(id)+'">'+esc(id)+'</a>').join(', ')
 return section(p.archiveOf?'Archived duplicate':'Archived copies',
  '<p>'+(p.archiveOf?'Historical files only. Open the current record at ':'View historical files at ')+links+'.</p>')
}
function project(p){
 const tabs=['Overview','Requirements','Files & links']
 const todo=p.tasks.map(t=>`<div class="task">${ic(t.done?'circle-check':'circle-dashed',17)}<span>${esc(t.label)}</span></div>`).join('')
 const checks=section('Checklist · '+p.tasks.filter(t=>t.done).length+'/'+p.tasks.length,todo||'<p>No checks recorded.</p>')
 const review=section('Review notes',`<p>${esc(p.detail||'No details recorded.')}</p><p>${esc(p.check)}</p>${expiredBid(p)&&p.action?'<p><b>Historical next action:</b> '+esc(p.action)+'</p>':''}`)
 const info=section('Bid details',`<dl>${[['Submission',p.route],['Owner',p.owner||'Unassigned'],['Review rank',p.rank||'Unranked'],['Value basis',p.basis||'Unpriced'],['Register',state.asOf+' · v'+state.version]].map(([k,v])=>`<dt>${k}</dt><dd>${esc(v||'Unconfirmed')}</dd>`).join('')}</dl>`+(p.links.length?external(p.links[0].url,'View source'):''))
 let content
 if(state.sub===tabs[0])content=`<div class="columns"><div>${section('Next action',`<h3>${esc(nextAction(p)||'No action recorded')}</h3>${p.next&&working(p)?'<p>'+dates(p.next)+' · '+esc(p.milestone)+'</p>':''}`)}${checks}</div><div>${info}${review}</div></div>`
 if(state.sub===tabs[0])content=working(p)?nutshell(p)+packet(p)+decision(p)+'<details class="box"><summary>Delivery planner, source notes and checklist</summary>'+supplyDetails(p)+content+'</details>':supplyDetails(p)+packet(p)+decision(p)+content
 if(state.sub===tabs[1])content=checks+review+section('Source evidence',sourceLines(p.update||[],23)+`<p>Earlier register entries are historical. Check the latest revision before relying on requirements.</p>`+sourceLines(p.lines,22))
 if(state.sub===tabs[2])content=resources(p)
 return `<div class="crumb"><button data-do="back">${ic('arrow-left',15)}${esc(back||'Pipeline')}</button></div>
 <div class="title detail"><div>${badge(p)}<h1>${esc(p.name)}</h1><div class="subtle">${esc(p.agency)} · ${esc(p.code)}</div></div><div class="dateblock"><small>Bid deadline</small>${deadline(p,true)}${local(p)}${p.uncertain?'<small>* Verify deadline</small>':''}</div></div>
 ${samplePanel(p)}<div class="tabs sub">${tabs.map(t=>`<button class="${state.sub===t?'selected':''}" data-do="sub" data-v="${t}">${t}${t===tabs[2]?'<small>'+p.files.length+'</small>':''}</button>`).join('')}</div>${historyLinks(p)}${content}`
}
function agenda(){
 const entries=[]
 for(let p of eventRows().filter(p=>working(p)&&!p.parked)){
  if(p.next)entries.push([p.next,p,p.milestone||p.action])
  if(p.due)entries.push([p.due,p,'Bid close · '+deadline(p,true)+local(p)])
 }
 return `<div class="title"><div><h1>Deadlines</h1><div class="subtle">Open bids · Eastern time · * Verify deadline</div></div></div><section class="sheet">${entries.sort(([a],[b])=>a.localeCompare(b)).map(([d,p,m])=>`<a class="event" href="#${p.id}"><b>${dates(d)}<small>${d.slice(0,4)}</small></b><div>${esc(p.name)}<small>${esc(p.agency)}</small></div><span>${esc(m)}</span>${ic('chevron-right')}</a>`).join('')||'<p>No deadlines.</p>'}</section>`
}
function filesPage(){
 const count=p=>p.fileCount??p.files.length
 const a=state.records.filter(p=>count(p)).sort((a,b)=>Number(lane(b)==='Decide')-Number(lane(a)==='Decide'))
 return `<div class="title"><div><h1>Project files</h1><div class="subtle">${a.reduce((n,p)=>n+count(p),0)} files across ${a.length} project records</div></div></div>${bulkWatch(true)}<section class="sheet">${a.map(p=>`<a class="event" data-files href="#${p.id}">${ic('folder-open',24)}<div>${esc(p.name)}<small>${esc(p.agency)}</small></div><span>${count(p)} files</span>${ic('chevron-right')}</a>`).join('')}</section>`
}

function filterDialog(){
 modal.innerHTML=`<div class="heading"><h2>Filter by stage</h2><button aria-label="Close" data-do="close">${ic('x')}</button></div><div class="filters">${['All stages',...stages].map(t=>`<button class="btn" data-do="stage" data-v="${t}">${t}${(state.st||'All stages')===t?ic('check'):''}</button>`).join('')}</div>`
 modal.showModal()
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href^="#"]')
 if(a){back=location.hash.slice(1)||'Pipeline';state.sub=a.hasAttribute('data-files')?'Files & links':'Overview';return}
 const btn=e.target.closest('[data-do]');if(!btn)return
 const {do:key,v}=btn.dataset
 if(['vote','confirm'].includes(key)){control(btn);return}
 if(key==='close'){modal.close();return}
 if(key==='retry'){render();return}
 if(key==='refresh'){Promise.all([load(),choices()]).then(()=>toast('Refreshed')).catch(err=>toast(err.message));return}
 if(key==='stage'){state.tab='All';state.st=v==='All stages'?'':v;modal.close();render();return}
 if(key==='home'||key==='nav'||key==='back'){go(key==='back'?back||'Pipeline':v||'Pipeline');return}
 if(key==='sub')state.sub=v
 else if(key==='tab'||key==='reset'){state.st='';state.tab=v||'All';state.q=''}
 else if(key==='mode')state.mode=state.mode==='list'?'board':'list'
 else if(key==='filter'){filterDialog();return}
 render()
})
document.addEventListener('input',e=>{if(e.target.id==='query'){state.q=e.target.value;results()}})
document.addEventListener('change',async e=>{
 const el=e.target
 if(el.id==='sort'){state.sort=el.value;results()}
})
window.addEventListener('hashchange',()=>{modal.close();render();window.scrollTo(0,0)})
load().catch(e=>{app.textContent=e.message})