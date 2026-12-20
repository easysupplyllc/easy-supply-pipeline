// Only explicit US IonWave clock labels. A missing label, DST fold or
// spring gap needs review. Never interpret a buyer's address as a zone.
const zones={ET:['America/New_York',4],CT:['America/Chicago',5],MT:['America/Denver',6],PT:['America/Los_Angeles',7]}
const formatters=new Map()
export function issuerClock(board,item){
 if(board?.format!=='ion'||!item?.due||!/^20\d\d-\d\d-\d\d$/.test(item.due)||
    !/^https:\/\/[a-z0-9-]+\.ionwave\.net\/PublicDetail\.aspx\?bidID=\d+&SourceType=1$/.test(item.href)||
    new URL(item.href).origin!==new URL(board.url).origin)return
 const match=/^(0?[1-9]|1[012]):([0-5]\d)(?::([0-5]\d))? ([AP]M)(?: \((ET|CT|MT|PT)\))?$/.exec(item.close)
 const unresolved={utc:null,verify:true}
 if(!match)return unresolved
 const [,h,m,s,period,zone]=match
 const result={...unresolved,local:item.due+' '+item.close}
 if(!zone||!s)return result
 const [name,offset]=zones[zone]
 const hour=(+h%12+(period==='PM'?12:0)).toString().padStart(2,'0')
 const local=item.due+'T'+hour+':'+m+':'+s
 if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('sv-SE',{timeZone:name,
  year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}))
 const candidates=[offset,offset+1].map(n=>Date.parse(local+'-0'+n+':00')).filter(t=>{
  if(!Number.isFinite(t))return false
  const p=Object.fromEntries(formatters.get(zone).formatToParts(t).map(x=>[x.type,x.value]))
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute+':'+p.second===local
 })
 if(candidates.length===1)result.utc=new Date(candidates[0]).toISOString()
 return result
}
