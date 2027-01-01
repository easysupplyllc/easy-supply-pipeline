// A link identifies an advertisement. References and even buyer/reference
// pairs can repeat across independently closing ads in the same edition.
const months='January February March April May June July August September October November December'.split(' ')
const requireField=ok=>{if(!ok)throw Error('incomplete SCBO listing')}
const pad=n=>String(n).padStart(2,'0')
function date(value){
 const m=/^([A-Z][a-z]+) ([1-9]|[12]\d|3[01]), (20\d\d)$/.exec(value)
 requireField(m)
 const day=m[3]+'-'+pad(months.indexOf(m[1])+1)+'-'+pad(m[2])
 requireField(Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day))
 return day
}

// Validate the returned category and Eastern edition day, including on
// New Year's Eve. A redirected selector or a clipped next ad is not a
// successful replacement for the last complete listing.
export function edition(html,category,day){
 const selected=[...html.matchAll(/<option value="(\d+)-(\d\d?)-(\d\d?)-(20\d\d)" selected>/g)]
 requireField(selected.length===4&&selected.every(([raw,n,m,d,y])=>
  raw===selected[0][0]&&n===category&&(!day||day===y+'-'+pad(m)+'-'+pad(d))))
 const ads=html.match(/<b>Ad Title:<\/b>/gi)?.length||0
 const projects=html.match(/<b>Project Name:<\/b>/gi)?.length||0
 const count=ads+projects
 requireField(count>0&&!(ads&&projects)&&(category!=='12'||ads)&&
  /<\/html>\s*$/i.test(html)&&html.lastIndexOf('<footer')>html.lastIndexOf('/printad?')&&
  html.split('class="adata_itm dta10 dblu"').length===count+1&&
  html.split('/printad?').length===count+1)
 return projects
}

// Only read labeled fields. Free text may include conference times,
// contact information and unrelated dates. The time has no printed zone.
export function adFields(ad,project=false){
 const links=[...ad.matchAll(/href="\/printad\?a=([1-9]\d{0,11})"/g)]
 const stamps=[...ad.matchAll(/<b>(Ad Publish Date|Bid\/Submittal Due Date|Bid\/Submittal Date & Time|Quote Due Date & Time|Resume Deadline):<\/b><\/div><div class="adata_itm dta15"[^>]*>([^<]+)<\/div>/g)]
 requireField(links.length===1&&stamps.length===2&&stamps[0][1]==='Ad Publish Date'&&
  stamps[1].index<links[0].index&&stamps[1][1]!=='Ad Publish Date'&&
  (stamps[1][1]==='Bid/Submittal Due Date')===!project)
 const posted=date(stamps[0][2])
 const close=/^(.+?) - (1[0-2]|[1-9]):([0-5]\d)(am|pm)$/.exec(stamps[1][2])
 requireField(close)
 const due=date(close[1])
 requireField(posted<=due)
 return {print:links[0][1],posted,due,close:close[2]+':'+close[3]+' '+close[4].toUpperCase()}
}
