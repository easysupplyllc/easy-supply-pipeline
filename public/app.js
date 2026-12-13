import icons from './icons.js'
const snapshot=window.PREVIEW
const $=s=>document.querySelector(s), app=$('#app'),modal=$('#modal')
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const ic=(name,n=17)=>`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icons[name]}</svg>`
const stages=['Research hold','Active review','Sourcing','Preparing','Submitted','Won','Lost','No bid','Screened out','RFI only','Canceled']
const closed=p=>stages.indexOf(p.stage)>4, working=p=>!closed(p)&&p.stage!=='Submitted'
const dates=d=>new Date(d.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
const now=()=>new Date().toLocaleString('sv-SE',{timeZone:'America/New_York'}).replace(' ','T')
const delta=d=>Math.round((Date.parse(d.slice(0,10))-Date.parse(now().slice(0,10)))/86400000)
const deadline=(p,long=false)=>!p.due?'Unconfirmed':`${dates(p.due)}${long?', '+p.due.slice(0,4):''} · ${p.strict?'before ':''}${+p.due.slice(11,13)%12||12}${p.due.endsWith(':00')?'':p.due.slice(13)} ${+p.due.slice(11,13)<12?'AM':'PM'}${long?' ET':''}${p.uncertain?' *':''}`
const dueSoon=p=>working(p)&&p.due&&p.due>now()&&delta(p.due)<=7
const dot=p=>`<span class="pill tone${stages.indexOf(p.stage)}">${esc(p.stage)}</span>`
const dueBadge=p=>p.due&&working(p)?`<span class="time ${delta(p.due)<8?'hot':''}">${p.due<=now()?'Past cutoff':delta(p.due)===0?'Today':delta(p.due)===1?'Tomorrow':delta(p.due)+' days'}</span>`:''
const state={records:[],who:'',q:'',sort:'Priority',tab:'Open',st:'',mode:'list',sub:'Overview'}
let back='',timer
function toast(msg){$('#toast').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('#toast').textContent='',3900)}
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
  const changed=data && data.version!==state.version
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
 setInterval(refresh,60000)
}
function top(){return `<header><div class="wrap"><button class="brand" data-do="home"><span class="logo"><svg viewBox="0 0 34 34" fill="none"><path fill="currentColor" d="M3 9 17 2l14 7-14 7zM3 13l14 7 14-7v5l-14 7-14-7zm0 9 14 7 14-7v4l-14 7-14-7z"/></svg></span>Easy Supply</button><nav>${[['Pipeline','layers'],['Deadlines','calendar-days'],['Files','files']].map(([label,i])=>`<button data-do="nav" data-v="${label}" class="${(get()||!location.hash?'Pipeline':location.hash.slice(1))===label?'on':''}">${ic(i)}${label}</button>`).join('')}</nav><div class="right"><span class="subtle">Read only</span><span class="avatar">ES</span></div></div></header>`}
function render(){
 let p=get(),view=location.hash.slice(1)
 app.innerHTML=top()+'<main class="wrap">'+(p?(p.files?project(p):lazyProject(p)):view==='Deadlines'?agenda():view==='Files'?filesPage():home())+'</main>'
 if($('#results'))results()
}
function home(){
 const a=state.records,n=f=>a.filter(f).length
 const metrics=[['Open','Open opportunities',n(working),'layers'],['Active review','Active review',n(p=>p.stage==='Active review'),'circle-dot'],['Due soon','Due in 7 days',n(dueSoon),'calendar-clock'],['Research hold','Research holds',n(p=>p.stage==='Research hold'),'circle-dashed']]
 return `<div class="title"><div><h1>Bid pipeline</h1><div class="subtle">${a.length} opportunities · All times Eastern</div></div><div class="buttons"><span class="snapshot">${ic('calendar-days',16)}${esc(state.asOf)} · v${esc(state.version)}</span>${snapshot?'':'<button class="btn small" data-do="refresh" aria-label="Refresh snapshot">'+ic('refresh-cw')+'</button>'}</div></div>
 <div class="stats">${metrics.map(([tab,label,count,icon],i)=>`<button class="stat s${i} ${state.tab===tab?'active':''}" data-do="tab" data-v="${tab}"><span class="symbol">${ic(icon,20)}</span><span><b>${count}</b>${label}</span></button>`).join('')}</div>
 <section class="sheet"><div class="toolbar"><div class="tabs">${[['Open',n(working)],['All',a.length],['Submitted',n(p=>p.stage==='Submitted')],['Archive',n(closed)]].map(([k,v])=>`<button data-do="tab" data-v="${k}" class="${k===state.tab?'selected':''}">${k}<small>${v}</small></button>`).join('')}</div>
 <div class="tools"><label class="search">${ic('search')}<input id="query" type="search" placeholder="Search bids…" aria-label="Search bids" value="${esc(state.q)}"></label>
 <label class="choice">${ic('arrow-up-down')}<select aria-label="Sort opportunities" id="sort">${opts(['Priority','Due date','Next step','Size basis','Agency','Stage'],state.sort)}</select></label>
 <button class="btn" aria-label="Filter by stage" data-do="filter">${ic('list-filter')}</button>
 <button class="btn" data-do="mode" aria-label="Switch to ${state.mode==='list'?'board':'list'}">${ic(state.mode==='list'?'columns-3':'rows-3')}</button></div></div><div id="results"></div></section><footer>Read only · Register v${esc(state.version)} &nbsp; / &nbsp; * Verify deadline &nbsp; / &nbsp; Rank is review order, not bid approval.</footer>`
}
const sizes=['Annual pool','Partial comparison','Prior benchmark','Other']
const comparators={'Size basis':p=>String(sizes.indexOf(p.comparison||'Other')),'Due date':p=>p.due||'Z','Next step':p=>p.next||p.due||'Z','Agency':p=>p.agency,'Stage':p=>p.stage}
function results(){
 const f={Open:working,'Due soon':dueSoon,Archive:closed,All:()=>true}
 const a=state.records.filter(p=>(f[state.tab]||((x)=>x.stage===state.tab))(p)&&(!state.st||state.st===p.stage)&&[p.agency,p.name,p.stage,p.code,p.owner,p.action,p.detail,p.id].join(' ').toLowerCase().includes(state.q.trim().toLowerCase()))
 const by=comparators[state.sort]
 a.sort((p,q)=>(by?by(p).localeCompare(by(q)):(p.rank||1e5)-(q.rank||1e5))||(p.due||'Z').localeCompare(q.due||'Z'))
 const marked=state.st||!['All','Open','Archive','Submitted'].includes(state.tab)
 let html=marked||state.q?`<div class="reset">${a.length} results · ${esc(state.st||state.tab)}<button data-do="reset">Clear filters ${ic('x',14)}</button></div>`:''
 if(state.sort==='Size basis')html+='<div class="reset">Annual pools first, then partial comparisons, historical benchmarks and other records. No guaranteed order values.</div>'
 if(!a.length)html+='<div class="empty">No opportunities in this view. <button data-do="reset">Show all</button></div>'
 else if(state.mode==='list')html+=`<div class="grid labels"><span>Rank</span><span>Opportunity</span><span>Stage</span><span>${state.sort==='Size basis'?'Value basis':'Next action'}</span><span>Deadline · ET</span><span></span></div>`+a.map(p=>row(p)).join('')
 else html+='<div class="board">'+stages.filter(s=>a.some(p=>p.stage===s)).map(s=>`<div>${dot({stage:s})}${a.filter(p=>p.stage===s).map(p=>row(p,true)).join('')}</div>`).join('')+'</div>'
 $('#results').innerHTML=html
}
function row(p,mini=false){
 return `<a class="grid row ${mini?'mini':''}" href="#${p.id}"><span class="rank ${p.rank?'ranked':''}">${p.rank||'–'}</span><div class="name"><b>${esc(p.name)}</b><small>${esc(p.agency)}</small></div>${dot(p)}<div class="todo">${esc(state.sort==='Size basis'?p.basis||'Unpriced':p.action||'Set next action')}${state.sort==='Size basis'?'<small>'+esc(p.comparison||'Other')+'</small>':p.owner?'<small>'+esc(p.owner)+'</small>':''}</div><div class="when">${deadline(p)}${dueBadge(p)}</div>${ic('chevron-right')}</a>`
}

const section=(title,body,extra='')=>`<section class="box"><div class="heading"><h2>${title}</h2>${extra}</div>${body}</section>`
const external=(url,inner)=>`<a class="resource" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${inner}${ic('arrow-up-right')}</a>`
const local=p=>p.local?' · '+esc(p.local):''
const sourceLines=(a,v)=>a.map(([num,s])=>`<article><small>Register v${v} · line ${num}</small>${esc(s)}</article>`).join('')
function resources(p){
 let thumbs='',files=''
 for(const f of p.files){
  const path=snapshot?packed[f.path]:f.path
  let content=ic('file-text',21)+'<div>'+esc(f.name)+'<small>'+(f.pages?f.pages+' pp · ':'')+Math.ceil(f.size/1024)+' KB'+'</small></div>'
  files+=path?(f.path.endsWith('.xlsx')?external(path,content).replace('<a ', '<a download="'+esc(f.path.split('/').pop())+'" '):external(path,content)):'<div class="resource">'+content+'</div>'
  for(let img of (f.images||(/\.(jpe?g|png|webp)$/i.test(f.path)?[f]:[]))){
    thumbs+=`<a href="${esc(img.path)}" target="_blank" rel="noopener" class="pic"><img loading="lazy" alt="${esc(img.name)}" src="${esc(img.path)}"><small>${esc(img.name)}</small></a>`
  }
 }
 const links=p.links.map(l=>external(l.url,ic('link-2')+'<div>'+esc(l.name)+'<small>'+esc(new URL(l.url).hostname)+(l.unavailable?' · Earlier link unavailable':'')+'</small></div>')).join('')
 return `<div class="columns"><div>${section('Documents · '+p.files.length,files||'<p>No local documents. Check source links.</p>')}${thumbs?section('Images & exhibits','<div class="pics">'+thumbs+'</div>'):''}</div>${section('Source links · '+p.links.length,links||'<p>No source linked.</p>')}</div>`
}
function project(p){
 const tabs=['Overview','Requirements','Files & links']
 const todo=p.tasks.map(t=>`<div class="task">${ic(t.done?'circle-check':'circle-dashed',17)}<span>${esc(t.label)}</span></div>`).join('')
 const checks=section('Checklist · '+p.tasks.filter(t=>t.done).length+'/'+p.tasks.length,todo||'<p>No checks recorded.</p>')
 const review=section('Review notes',`<p>${esc(p.detail||'No details recorded.')}</p><p>${esc(p.check)}</p>`)
 const info=section('Bid details',`<dl>${[['Submission',p.route],['Owner',p.owner||'Unassigned'],['Review rank',p.rank||'Unranked'],['Value basis',p.basis||'Unpriced'],['Register',state.asOf+' · v'+state.version]].map(([k,v])=>`<dt>${k}</dt><dd>${esc(v||'Unconfirmed')}</dd>`).join('')}</dl>`+(p.links.length?external(p.links[0].url,'View source'):''))
 let content
 if(state.sub===tabs[0])content=`<div class="columns"><div>${section('Next action',`<h3>${esc(p.action||'No action recorded')}</h3>${p.next&&working(p)?'<p>'+dates(p.next)+' · '+esc(p.milestone)+'</p>':''}`)}${checks}</div><div>${info}${review}</div></div>`
 if(state.sub===tabs[1])content=checks+review+section('Source evidence',sourceLines(p.update||[],23)+`<p>Earlier register entries are historical. Check the latest revision before relying on requirements.</p>`+sourceLines(p.lines,22))
 if(state.sub===tabs[2])content=resources(p)
 return `<div class="crumb"><button data-do="back">${ic('arrow-left',15)}${esc(back||'Pipeline')}</button></div>
 <div class="title detail"><div>${dot(p)}<h1>${esc(p.name)}</h1><div class="subtle">${esc(p.agency)} · ${esc(p.code)}</div></div><div class="dateblock"><small>Bid deadline</small>${deadline(p,true)}${local(p)}${p.uncertain?'<small>* Verify deadline</small>':''}</div></div>
 <div class="tabs sub">${tabs.map(t=>`<button class="${state.sub===t?'selected':''}" data-do="sub" data-v="${t}">${t}${t===tabs[2]?'<small>'+p.files.length+'</small>':''}</button>`).join('')}</div>${content}`
}
function agenda(){
 const entries=[]
 for(let p of state.records.filter(working)){
  if(p.next)entries.push([p.next,p,p.milestone||p.action])
  if(p.due)entries.push([p.due,p,'Bid close · '+deadline(p,true)+local(p)])
 }
 return `<div class="title"><div><h1>Deadlines</h1><div class="subtle">Open bids · Eastern time · * Verify deadline</div></div></div><section class="sheet">${entries.sort(([a],[b])=>a.localeCompare(b)).map(([d,p,m])=>`<a class="event" href="#${p.id}"><b>${dates(d)}<small>${d.slice(0,4)}</small></b><div>${esc(p.name)}<small>${esc(p.agency)}</small></div><span>${d.length===10?esc(m):m}</span>${ic('chevron-right')}</a>`).join('')||'<p>No deadlines.</p>'}</section>`
}
function filesPage(){
 const count=p=>p.fileCount??p.files.length
 const a=state.records.filter(p=>count(p))
 return `<div class="title"><div><h1>Project files</h1><div class="subtle">${a.reduce((n,p)=>n+count(p),0)} files across ${a.length} opportunities</div></div></div><section class="sheet">${a.map(p=>`<a class="event" data-files href="#${p.id}">${ic('folder-open',24)}<div>${esc(p.name)}<small>${esc(p.agency)}</small></div><span>${count(p)} files</span>${ic('chevron-right')}</a>`).join('')}</section>`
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
 if(key==='close'){modal.close();return}
 if(key==='retry'){render();return}
 if(key==='refresh'){load().then(()=>toast('Refreshed')).catch(err=>toast(err.message));return}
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