// Wichita publishes a sample directly in its Purchasing page. Treat
// the project link only as revision evidence. No platform fetches,
// description text or off-site links enter the public register.
const issuer='City of Wichita, KS'
const url='https://www.wichita.gov/429/Purchasing'
const check=ok=>{if(!ok)throw Error('layout')}
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const central=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'2-digit',year:'numeric',
 hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'})
function closing(text){
 const m=/^([A-Z][a-z]{2}) (\d{2}), (20\d\d) ((\d{1,2}):(\d\d) ([AP]M) (C[SD]T))$/.exec(text)
 check(m)
 const [,month,date,year,clock,hour,minute,half,zone]=m
 const mm=months.indexOf(month)+1
 const instant=Date.UTC(+year,mm-1,+date,+hour%12+(half==='PM'?12:0)+(zone==='CST'?6:5),+minute)
 // Round-trip the printed zone as well as the wall clock. Reject
 // impossible dates, skipped hours and incorrect DST designators.
 check(central.format(instant).replace(/\s+/g,' ').replace(year+',',year)===text)
 return {instant,due:year+'-'+String(mm).padStart(2,'0')+'-'+date,clock}
}
const header='<h2 class="headerTitle" data-headertext="Open Public Opportunities">Open Public Opportunities</h2> </div> </header> <div class="widgetBody"> <ol class="semanticList ">'
const footer='</ol> </div> <div class="widgetFooter">'
const card=/^<li class="widgetItem " > <h3 class="widgetTitle"><a href="https:\/\/wichita\.bonfirehub\.com\/opportunities\/([1-9]\d{4,9})" >Reference #: (\d{6})\. Name: ([^<>]+)<\/a><\/h3> <p style="display:inline;" class="widgetDesc"> Description: ([^<>]+) Project closes ([^<>]+)\. <\/p>$/
export function wichita(b,page,add,at,clean,publishable,summaries){
 const now=Date.parse(at)
 check(b.key==='wichitaks'&&b.name===issuer&&b.url===url&&b.state==='KS'&&b.limited===true&&!b.fips&&!b.site&&Number.isFinite(now))
 const html=page.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/\s+/g,' ').trim()
 check(html.endsWith('</html>')&&!/<(?:base|template)\b/i.test(html)&&
  html.includes('<title>Purchasing | Wichita, KS </title>')&&html.includes('<h1 id="versionHeadLine" class="headline"> Purchasing </h1>'))
 const parts=html.split(header)
 check(parts.length===2)
 const grid=parts[1].split(footer)
 check(grid.length===2)
 const rows=grid[0].trim().split('</li>')
 check(rows.pop()===''&&rows.length>0&&rows.length<=100&&rows.length===html.split('Reference #:').length-1&&
  rows.length===html.split('Project closes ').length-1)
 const projects=new Set(),codes=new Set(),open=[]
 for(const row of rows){
  const fields=card.exec(row.trim())
  check(fields)
  const [,project,code,label,summary,stamp]=fields,title=clean(label)
  check(!codes.has(code)&&!projects.has(project)&&publishable(title)&&title.length<=145&&
   /^The City of Wichita is seeking (?:bids|proposals) from firm\(s\) /.test(summary)&&
   !/\b(?:cancel\w*|withdraw\w*|awarded|postpon\w*|rescind\w*|closed|RFI|draft|intent to award)\b/i.test(title+' '+summary))
  projects.add(project)
  codes.add(code)
  const {instant,due,clock}=closing(stamp)
  if(instant<=now)continue
  summaries?.set(code,JSON.stringify([project,summary]))
  open.push([code,label,due,url,issuer,null,clock,clock])
 }
 check(open.length)
 for(const args of open)add(...args)
}

// Never suppress an existing review or display a prior clock after
// a failed refresh. Require this reference's exact revision and route.
export function wichitaClock(s,i,now){
 const h=s.health,age=now-Date.parse(s.checked)
 if(s.key!=='wichitaks'||s.url!==url||s.name!==issuer||i.href!==url||i.buyer!==issuer||
    i.missingSince||!/^\d{6}$/.test(i.id)||!/^20\d\d-\d\d-\d\d$/.test(i.due)||
    !i.rev?.startsWith(i.close+' ')||!/ [a-f0-9]{64}$/.test(i.rev)||i.rev.length!==i.close?.length+65||
    !h||h.host!=='www.wichita.gov'||h.failures!==0||h.manualHold||h.retryAt||
    h.lastAttempt!==s.checked||h.lastSuccess!==s.checked||!(age>=0&&age<=19*3600000))return
 const [year,month,date]=i.due.split('-')
 try{return closing(months[Number(month)-1]+' '+date+', '+year+' '+i.close)}catch{return}
}
