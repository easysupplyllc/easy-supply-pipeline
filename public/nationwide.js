const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const stamp=t=>new Date(t).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET'
export function mount(root){
 root.className='sheet'
 root.innerHTML=`<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
 <strong>Nationwide leads</strong><span role="status" style="flex:1;min-width:170px">Checking last scan…</span>
 <button type="button" class="btn primary" disabled>Run Nationwide Scan</button></div>
 <progress style="width:100%" hidden></progress>
 <details><summary style="cursor:pointer">Coverage</summary><p class="mnote"></p></details>
 <details hidden class="research"><summary style="cursor:pointer"></summary>
 <p>Check the issuer for an active solicitation and deadline. Excluded from new leads.</p>
 <div style="max-height:320px;overflow:auto"></div></details>
 <details hidden><summary style="cursor:pointer;margin:10px 0;font-weight:bold"></summary>
 <input type="search" placeholder="Search buyer, item or bid number" aria-label="Filter nationwide leads" style="padding:8px;width:min(100%,360px)">
 <select aria-label="Review subset"><option value="">All leads</option><option value="fresh">New</option><option value="dateConflict">Check dates</option><option value="stale">Older results</option></select>
 <p>Verify the issuer, amendments and cutoff before bidding. Dates are screening leads only.</p>
 <div style="max-height:460px;overflow:auto"></div></details>`
 const $=s=>root.querySelector(s),button=$('button'),progress=$('progress'),status=$('[role=status]'),list=$('details:last-child'),search=$('input')
 const subset=$('select'),research=$('.research')
 let rows=[],timer
 function filter(){
  const q=search.value.trim().toLowerCase()
  list.querySelector('div').innerHTML=rows.filter(r=>!subset.value||r[subset.value]&&(subset.value!=='fresh'||!r.stale&&!r.dateConflict)).filter(r=>[r.buyer,r.title,r.id,r.source].join(' ').toLowerCase().includes(q)).map(r=>
   `<article style="padding:12px 0;border-top:1px solid #ccc;overflow-wrap:anywhere"><b>${esc(r.due)}</b> · ${r.dateConflict?'<strong>Conflicting dates · verify</strong> · ':r.stale?'Older result · ':r.fresh?'New · ':''}<a href="${esc(r.href)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a>
   <div class="mnote">${esc([r.buyer,r.id,r.source].filter(Boolean).join(' · '))}</div></article>`).join('')||'No matching leads.'
 }
 search.oninput=subset.onchange=filter
 async function update(start=false){
  if(!root.isConnected)return
  clearTimeout(timer)
  button.disabled=true
  try{
   const res=await fetch('/api/nationwide',start?{method:'POST',headers:{'X-Easy-Scan':'1'}}:{cache:'no-store'})
   if(!res.ok)throw Error()
   const j=await res.json(),c=j.counts,t=j.targets
   const sub=j.step===3&&c.details?c.checked/c.details:j.step===4?c.boards/t.boards:0
   progress.hidden=!j.running
   progress.value=(j.step+(sub||0))/j.steps
   status.textContent=j.running?j.stage+(j.step===4?' · '+(c.boards||0)+'/'+t.boards:'')+'…':j.failed?'Scan interrupted. '+j.issues.join(', '):j.finished?(j.issues.length?'Partial · ':'')+stamp(j.finished)+' · '+c.new+' new'+(c.conflictingRows?' · '+c.conflictingRows+' rows with conflicting dates':''):'Ready to search public notices'
   $('p').textContent='Search scope: '+t.states+' states, '+t.counties.toLocaleString()+' counties and '+t.cities.toLocaleString()+' municipalities. Index matches do not mean direct coverage.'+
    (c.directory?' Directory: '+c.directory+' listings, '+c.statePortals+' states with current feeds.':'')+
    (c.cities!=null?' Notices read: '+((c.nationalRead||0)+(c.countyRead||0)).toLocaleString()+'. Index hits: '+c.states+' states, '+c.counties+' counties, '+c.cities+' municipalities.':'')+
    ' Boards screened: '+(c.parsed||0)+'/'+t.boards+(c.screenedPages!=null?' ('+(c.municipalParsed||0)+' municipal, '+(c.countyParsed||0)+' county)':'')+'. Generic pages screened: '+(c.screenedPages??'unknown')+' (matching text only). Missing: '+(c.missed||0)+(c.failures?' ('+Object.entries(c.failures).map(([reason,n])=>reason+' '+n).join(', ')+')':'')+'. Unread notice details: '+(c.unread||0)+'. Undated or conflicting: '+(c.undated||0)+'.'+(j.issues.length?' Gaps: '+j.issues.join(', ')+'.':'')
   if(j.finished&&list.dataset.time!==String(j.finished)){
    const pending=j.research||[]
    research.hidden=!pending.length
    research.querySelector('summary').textContent=pending.length+' notices needing deadline verification'
    research.querySelector('div').innerHTML=pending.map(r=>`<article style="padding:8px 0;overflow-wrap:anywhere"><a href="${esc(r.href)}" target="_blank" rel="noopener noreferrer">${esc(r.title)}</a><div class="mnote">${esc(r.buyer)} · ${esc(r.reason)}</div></article>`).join('')
    rows=j.leads
    list.hidden=false
    list.dataset.time=j.finished
    list.querySelector('summary').textContent=rows.length+' leads to review · '+stamp(j.finished)
    filter()
   }
   const wait=j.next-Date.now()
   button.disabled=j.running||wait>0
   button.textContent=j.running?'Scanning…':wait>0?'Next scan available '+stamp(j.next):'Run Nationwide Scan'
   if(j.running||wait>0)timer=setTimeout(()=>update(),j.running?5000:wait+500)
  }catch{
   status.textContent='Could not check scan. Last results retained.'
   button.textContent='Retry status'
   button.disabled=false
  }
 }
 button.onclick=()=>update(button.textContent!=='Retry status')
 update()
}
