import platforms from './platform-pages.json' with {type:'json'}
// Compare only the display clock already published for a configured
// tenant. A county listing without a zone remains date-unverified.
const tenants=new Map(platforms.filter(b=>b.format==='bonfire'&&b.zone).map(b=>[b.key,b]))
const calendars=new Map()
export function tenantTime(key,at){
 const zone=tenants.get(key)?.zone
 if(!zone)return
 if(!calendars.has(zone))calendars.set(zone,new Intl.DateTimeFormat('sv-SE',{
  timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
 }))
 return calendars.get(zone).format(new Date(at))
}
// Match the directory's minute precision for new screens only. Never
// expire a decision, source check or disappearance on this comparison.
export function pastDisplay(key,local,href,due,clock){
 if(!local||due!==local.slice(0,10)||!tenants.has(key))return false
 const prefix=new URL(tenants.get(key).url).origin+'/opportunities/'
 if(!href?.startsWith(prefix)||!/^[1-9]\d*$/.test(href.slice(prefix.length)))return false
 const m=/^(1[0-2]|[1-9]):([0-5]\d) ([AP])M$/.exec(clock)
 if(!m)return false
 const hour=Number(m[1])%12+(m[3]==='P'?12:0)
 return String(hour).padStart(2,'0')+':'+m[2]<=local.slice(11,16)
}

// DateClose has no offset. Reject calendar rollover before any legacy
// date display. This is not proof of the clock basis or a release gate.
export function closeStamp(value){
 if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d [0-2]\d:[0-5]\d:[0-5]\d$/.test(value))throw Error('layout')
 const iso=value.replace(' ','T')+'Z',d=new Date(iso)
 if(!Number.isFinite(+d)||d.toISOString()!==iso.slice(0,-1)+'.000Z')throw Error('layout')
 return d
}
export const transitUrl='https://transitchicago.bonfirehub.com/PublicPortal/getOpenPublicOpportunitiesSectionData'
export function transitProjects(data){
 const rows=data?.payload?.projects
 if(data?.success!==1||data.message!=='Success'||!rows||typeof rows!=='object'||
    (Array.isArray(rows)?rows.length!==0:!Object.keys(rows).length))throw Error('layout')
 for(const [id,row] of Object.entries(rows)){
  if(!/^[1-9]\d{0,14}$/.test(id)||row?.ProjectID!==id||row.ProjectStatusID!=='2'||
     row.ProjectSubStatusID!=='1'||row.ProjectVisibilityID!=='1'||
     ![row.ReferenceID,row.ProjectName].every(s=>typeof s==='string'&&s.trim()))throw Error('layout')
  closeStamp(row.DateClose)
 }
 return rows
}

// A retained or deferred listing can still have a pending screen. Keep
// its receipt identity and any product warnings. Show a display clock
// only when it agrees with the same tenant's revision and current check.
export function screeningClock(source,item,now){
 const b=tenants.get(source.key)
 if(!b||item.missingSince||!item.due)return
 const h=source.health,origin=new URL(b.url)
 const age=Date.parse(now)-Date.parse(source.checked)
 if(source.url!==b.site||source.name!==b.name||source.status!=='updated'||source.originVerified===false||source.pages!==1||source.refreshed!==1||
    h?.host!==origin.hostname||h.condition!=='current'||h.stale!==false||h.manualHold!==false||
    h.failures!==0||h.retryAt!==null||h.lastSuccess!==source.checked||h.lastAttempt!==source.checked||
    !(age>=0&&age<=((b.every||8)+3)*3600000))return 'Listing not current. Verify status, deadline and addenda on the issuer portal.'
 const prefix=origin.origin+'/opportunities/'
 if(item.buyer!==b.name||!item.href?.startsWith(prefix)||!/^[1-9]\d*$/.test(item.href.slice(prefix.length)))return
 let stamp
 try{stamp=closeStamp(item.rev)}catch{return}
 const local=tenantTime(b.key,stamp)
 const clock=stamp.toLocaleTimeString('en-US',{timeZone:b.zone,hour:'numeric',minute:'2-digit'}).replace(/\s+/g,' ')
 if(item.due!==local.slice(0,10)||item.close!==clock)return
 return 'Listing shows '+clock+'. Verify the time zone and any amendments before relying on this deadline.'
}
